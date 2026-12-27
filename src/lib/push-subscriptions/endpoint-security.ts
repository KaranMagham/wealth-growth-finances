import "server-only";

import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const APPROVED_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

const MAX_ENDPOINT_LENGTH = 2048;
const DNS_TIMEOUT_MS = 1500;

export type ResolvedPushAddress = {
  address: string;
  family: 4 | 6;
};

export type ValidatedPushEndpoint = {
  endpoint: string;
  hostname: string;
  addresses: ResolvedPushAddress[];
};

export type PushEndpointErrorCode =
  | "invalid_endpoint"
  | "unapproved_host"
  | "dns_resolution_failed"
  | "dns_timeout"
  | "unsafe_dns_answer";

export class PushEndpointError extends Error {
  constructor(readonly code: PushEndpointErrorCode) {
    super("Push endpoint validation failed.");
    this.name = "PushEndpointError";
  }
}

type DnsResolver = Pick<Resolver, "resolve4" | "resolve6" | "cancel">;

type EndpointSecurityOptions = {
  createResolver?: () => DnsResolver;
  dnsTimeoutMs?: number;
};

function parsePushEndpoint(value: unknown): URL {
  if (
    typeof value !== "string" ||
    value.length > MAX_ENDPOINT_LENGTH ||
    value.trim() !== value ||
    value.includes("#") ||
    value.includes("\\")
  ) {
    throw new PushEndpointError("invalid_endpoint");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PushEndpointError("invalid_endpoint");
  }

  const hostname = url.hostname.toLowerCase();
  const authority = /^https:\/\/([^/?#]*)/i.exec(value)?.[1] ?? "";
  if (
    url.protocol !== "https:" ||
    (url.port.length > 0 && url.port !== "443") ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    authority.includes("@") ||
    isIP(hostname) !== 0
  ) {
    throw new PushEndpointError("invalid_endpoint");
  }

  if (!APPROVED_PUSH_HOSTS.has(hostname)) {
    throw new PushEndpointError("unapproved_host");
  }

  return url;
}

function getErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return undefined;
}

function isPublicUnicastAddress(value: string): boolean {
  if (isIP(value) === 0) {
    return false;
  }

  try {
    return ipaddr.process(value).range() === "unicast";
  } catch {
    return false;
  }
}

async function resolveAddresses(
  hostname: string,
  createResolver: () => DnsResolver,
  timeoutMs: number
): Promise<ResolvedPushAddress[]> {
  const resolver = createResolver();
  let timer: NodeJS.Timeout | undefined;

  try {
    const lookups = Promise.allSettled([
      resolver.resolve4(hostname),
      resolver.resolve6(hostname),
    ]);
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        resolver.cancel();
        reject(new PushEndpointError("dns_timeout"));
      }, timeoutMs);
    });
    const results = await Promise.race([lookups, timeout]);

    const addresses: ResolvedPushAddress[] = [];
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") {
        const family = index === 0 ? 4 : 6;
        addresses.push(
          ...result.value.map((address) => ({
            address,
            family: family as 4 | 6,
          }))
        );
      } else if (getErrorCode(result.reason) !== "ENODATA") {
        throw new PushEndpointError("dns_resolution_failed");
      }
    }

    if (addresses.length === 0) {
      throw new PushEndpointError("dns_resolution_failed");
    }
    if (!addresses.every(({ address }) => isPublicUnicastAddress(address))) {
      throw new PushEndpointError("unsafe_dns_answer");
    }

    return addresses;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function validatePushEndpoint(
  value: unknown,
  options: EndpointSecurityOptions = {}
): Promise<ValidatedPushEndpoint> {
  const url = parsePushEndpoint(value);
  const hostname = url.hostname.toLowerCase();
  const addresses = await resolveAddresses(
    hostname,
    options.createResolver ?? (() => new Resolver()),
    options.dnsTimeoutMs ?? DNS_TIMEOUT_MS
  );

  return {
    endpoint: url.toString(),
    hostname,
    addresses,
  };
}

export function validatePushActionUrl(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 1000 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    throw new PushEndpointError("invalid_endpoint");
  }

  try {
    const url = new URL(value, "https://wealth-growth.invalid");
    if (url.origin !== "https://wealth-growth.invalid") {
      throw new PushEndpointError("invalid_endpoint");
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch (error: unknown) {
    if (error instanceof PushEndpointError) {
      throw error;
    }
    throw new PushEndpointError("invalid_endpoint");
  }
}

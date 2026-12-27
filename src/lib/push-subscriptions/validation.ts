import { isIP } from "node:net";
import mongoose from "mongoose";

export class PushSubscriptionInputError extends Error {}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceInfo?: {
    label?: string;
    platform?: string;
    userAgent?: string;
  };
  expirationTime: Date | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[]
) {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function validateEndpoint(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) {
    throw new PushSubscriptionInputError("A valid push endpoint is required.");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PushSubscriptionInputError("A valid push endpoint is required.");
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    !hostname.includes(".") ||
    isIP(hostname) !== 0 ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.hash.length > 0 ||
    (url.port.length > 0 && url.port !== "443")
  ) {
    throw new PushSubscriptionInputError("A valid HTTPS push endpoint is required.");
  }

  return url.toString();
}

function validateKey(value: unknown, expectedLength: number): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new PushSubscriptionInputError("Invalid push encryption keys.");
  }

  const decoded = Buffer.from(value, "base64url");
  if (
    decoded.length !== expectedLength ||
    decoded.toString("base64url") !== value
  ) {
    throw new PushSubscriptionInputError("Invalid push encryption keys.");
  }

  return value;
}

function validateDeviceInfo(value: unknown) {
  if (value === undefined) {
    return undefined;
  }

  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["label", "platform", "userAgent"])
  ) {
    throw new PushSubscriptionInputError("Invalid device information.");
  }

  const deviceInfo: NonNullable<PushSubscriptionInput["deviceInfo"]> = {};
  const fields = [
    ["label", 100],
    ["platform", 100],
    ["userAgent", 500],
  ] as const;

  for (const [field, maxLength] of fields) {
    const fieldValue = value[field];
    if (fieldValue === undefined) {
      continue;
    }
    if (
      typeof fieldValue !== "string" ||
      fieldValue.trim().length === 0 ||
      fieldValue.length > maxLength
    ) {
      throw new PushSubscriptionInputError("Invalid device information.");
    }
    deviceInfo[field] = fieldValue.trim();
  }

  return deviceInfo;
}

export function validatePushSubscriptionInput(
  value: unknown
): PushSubscriptionInput {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "deviceInfo",
      "endpoint",
      "expirationTime",
      "keys",
    ])
  ) {
    throw new PushSubscriptionInputError("Invalid subscription payload.");
  }

  if (
    !isRecord(value.keys) ||
    !hasOnlyKeys(value.keys, ["auth", "p256dh"])
  ) {
    throw new PushSubscriptionInputError("Invalid push encryption keys.");
  }

  let expirationTime: Date | null = null;
  if (value.expirationTime !== undefined && value.expirationTime !== null) {
    if (
      typeof value.expirationTime !== "number" ||
      !Number.isSafeInteger(value.expirationTime) ||
      value.expirationTime <= Date.now()
    ) {
      throw new PushSubscriptionInputError("Invalid subscription expiration time.");
    }
    expirationTime = new Date(value.expirationTime);
  }

  const p256dh = validateKey(value.keys.p256dh, 65);
  if (Buffer.from(p256dh, "base64url")[0] !== 4) {
    throw new PushSubscriptionInputError("Invalid push encryption keys.");
  }

  return {
    endpoint: validateEndpoint(value.endpoint),
    keys: {
      p256dh,
      auth: validateKey(value.keys.auth, 16),
    },
    deviceInfo: validateDeviceInfo(value.deviceInfo),
    expirationTime,
  };
}

export function validatePushSubscriptionId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !mongoose.isObjectIdOrHexString(value)
  ) {
    throw new PushSubscriptionInputError("A valid subscription ID is required.");
  }

  return value;
}

export function validatePushSubscriptionRemoval(value: unknown): string {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["subscriptionId"])
  ) {
    throw new PushSubscriptionInputError("Invalid removal payload.");
  }

  return validatePushSubscriptionId(value.subscriptionId);
}

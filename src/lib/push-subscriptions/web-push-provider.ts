import "server-only";

import { generateRequestDetails } from "web-push";
import type {
  PushSubscription as WebPushSubscription,
  RequestDetails,
} from "web-push";

import {
  deleteExpiredPushSubscription,
  getPushSubscriptionsForUser,
} from "./store";
import type { PushSubscriptionSnapshot } from "./store";
import {
  PushEndpointError,
  validatePushActionUrl,
  validatePushEndpoint,
} from "./endpoint-security";
import type {
  PushEndpointErrorCode,
  ValidatedPushEndpoint,
} from "./endpoint-security";
import {
  createSecureHttpsTransport,
  PushTransportError,
} from "./secure-https-transport";
import type {
  PushHttpResponse,
  PushTransportErrorCode,
} from "./secure-https-transport";
import {
  getVapidConfig,
  VapidConfigurationError,
} from "./vapid-config";
import type {
  VapidConfig,
  VapidConfigurationErrorCode,
} from "./vapid-config";

const MAX_CONCURRENT_DELIVERIES = 4;
const MAX_OPERATION_DURATION_MS = 5000;
const MAX_PAYLOAD_BYTES = 2048;

export interface WebPushMessage {
  title: string;
  body: string;
  actionUrl?: string;
}

export type PushDeliveryOutcome =
  | {
      status: "accepted";
      statusCode: number;
    }
  | {
      status: "expired";
      statusCode: 410;
      cleanup: "removed" | "changed" | "failed";
    }
  | {
      status: "retryable";
      reason: "rate_limited" | "provider_unavailable" | "timeout" | "network_error";
      statusCode?: number;
      retryAfterSeconds?: number;
    }
  | {
      status: "rejected";
      reason:
        | "configuration"
        | "unsafe_endpoint"
        | "invalid_payload"
        | "invalid_subscription"
        | "redirect"
        | "invalid_response"
        | "provider_rejected";
      statusCode?: number;
    };

export interface PushDeliveryReport {
  attempted: number;
  accepted: number;
  expired: number;
  retryable: number;
  rejected: number;
  outcomes: PushDeliveryOutcome[];
}

export type PushResponseClassification =
  | Exclude<PushDeliveryOutcome, { status: "expired" }>
  | {
      status: "expired";
      statusCode: 410;
    };

type SafeLogEntry = {
  status: PushDeliveryOutcome["status"];
  reason?: string;
  statusCode?: number;
};

type WebPushProviderDependencies = {
  listSubscriptions(
    userId: string
  ): Promise<PushSubscriptionSnapshot[]>;
  deleteExpiredSubscription(
    snapshot: PushSubscriptionSnapshot
  ): Promise<boolean>;
  validateEndpoint(
    endpoint: string,
    deadlineAt: number
  ): Promise<ValidatedPushEndpoint>;
  sendRequest(
    endpoint: ValidatedPushEndpoint,
    requestDetails: RequestDetails,
    deadlineAt: number
  ): Promise<PushHttpResponse>;
  getVapidConfig(): VapidConfig;
  createRequestDetails: typeof generateRequestDetails;
  log(entry: SafeLogEntry): void;
  now(): number;
  concurrency: number;
  operationTimeoutMs: number;
};

export class WebPushMessageError extends Error {
  constructor() {
    super("Web Push message is invalid.");
    this.name = "WebPushMessageError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasKnownCode<C extends string>(
  value: unknown,
  codes: readonly C[]
): value is { code: C } {
  if (!isRecord(value) || typeof value.code !== "string") {
    return false;
  }
  return codes.some((code) => code === value.code);
}

const endpointErrorCodes: readonly PushEndpointErrorCode[] = [
  "invalid_endpoint",
  "unapproved_host",
  "dns_resolution_failed",
  "dns_timeout",
  "unsafe_dns_answer",
];

const transportErrorCodes: readonly PushTransportErrorCode[] = [
  "timeout",
  "response_too_large",
  "network_error",
  "invalid_request",
];

const vapidErrorCodes: readonly VapidConfigurationErrorCode[] = [
  "missing_public_key",
  "missing_private_key",
  "missing_subject",
  "invalid_key_material",
  "invalid_subject",
];

function isPushEndpointError(
  error: unknown
): error is { code: PushEndpointErrorCode } {
  return (
    error instanceof PushEndpointError ||
    hasKnownCode(error, endpointErrorCodes)
  );
}

function isPushTransportError(
  error: unknown
): error is { code: PushTransportErrorCode } {
  return (
    error instanceof PushTransportError ||
    hasKnownCode(error, transportErrorCodes)
  );
}

function isVapidConfigurationError(
  error: unknown
): error is { code: VapidConfigurationErrorCode } {
  return (
    error instanceof VapidConfigurationError ||
    hasKnownCode(error, vapidErrorCodes)
  );
}

function serializeMessage(value: unknown): string {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !["title", "body", "actionUrl"].includes(key)
    ) ||
    typeof value.title !== "string" ||
    value.title.trim().length === 0 ||
    value.title.length > 100 ||
    typeof value.body !== "string" ||
    value.body.trim().length === 0 ||
    value.body.length > 400
  ) {
    throw new WebPushMessageError();
  }

  let actionUrl: string | undefined;
  try {
    actionUrl = validatePushActionUrl(value.actionUrl);
  } catch {
    throw new WebPushMessageError();
  }

  const message: WebPushMessage = {
    title: value.title.trim(),
    body: value.body.trim(),
    ...(actionUrl ? { actionUrl } : {}),
  };
  const serialized = JSON.stringify(message);
  if (Buffer.byteLength(serialized) > MAX_PAYLOAD_BYTES) {
    throw new WebPushMessageError();
  }

  return serialized;
}

function getRetryAfterSeconds(
  value: string | string[] | undefined,
  now: number
): number | undefined {
  const header = Array.isArray(value) ? value[0] : value;
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.ceil(seconds), 24 * 60 * 60);
  }

  const date = Date.parse(header);
  if (!Number.isFinite(date)) {
    return undefined;
  }
  return Math.min(Math.max(0, Math.ceil((date - now) / 1000)), 24 * 60 * 60);
}

export function classifyPushResponse(
  response: PushHttpResponse,
  now: number
): PushResponseClassification {
  const { statusCode, headers } = response;

  if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode > 599) {
    return { status: "rejected", reason: "invalid_response" };
  }
  if (statusCode >= 200 && statusCode < 300) {
    return { status: "accepted", statusCode };
  }
  if (statusCode === 410) {
    return { status: "expired", statusCode };
  }
  if (statusCode === 429) {
    const retryAfterSeconds = getRetryAfterSeconds(
      headers["retry-after"],
      now
    );
    return {
      status: "retryable",
      reason: "rate_limited",
      statusCode,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    };
  }
  if (statusCode >= 500 && statusCode <= 599) {
    return {
      status: "retryable",
      reason: "provider_unavailable",
      statusCode,
    };
  }
  if (statusCode >= 300 && statusCode < 400) {
    return { status: "rejected", reason: "redirect", statusCode };
  }
  return { status: "rejected", reason: "provider_rejected", statusCode };
}

function mapEndpointError(
  error: { code: PushEndpointErrorCode }
): PushDeliveryOutcome {
  if (error.code === "dns_timeout") {
    return { status: "retryable", reason: "timeout" };
  }
  if (error.code === "dns_resolution_failed") {
    return { status: "retryable", reason: "network_error" };
  }
  return { status: "rejected", reason: "unsafe_endpoint" };
}

function mapTransportError(
  error: { code: PushTransportErrorCode }
): PushDeliveryOutcome {
  if (error.code === "timeout") {
    return { status: "retryable", reason: "timeout" };
  }
  if (error.code === "network_error") {
    return { status: "retryable", reason: "network_error" };
  }
  return { status: "rejected", reason: "invalid_response" };
}

function summarize(outcomes: PushDeliveryOutcome[]): PushDeliveryReport {
  return {
    attempted: outcomes.length,
    accepted: outcomes.filter((outcome) => outcome.status === "accepted").length,
    expired: outcomes.filter((outcome) => outcome.status === "expired").length,
    retryable: outcomes.filter((outcome) => outcome.status === "retryable").length,
    rejected: outcomes.filter((outcome) => outcome.status === "rejected").length,
    outcomes,
  };
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  mapper: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, values.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < values.length) {
        const index = nextIndex++;
        results[index] = await mapper(values[index]);
      }
    })
  );

  return results;
}

function logOutcome(
  log: WebPushProviderDependencies["log"],
  outcome: PushDeliveryOutcome
) {
  if (
    outcome.status === "accepted" ||
    (outcome.status === "expired" && outcome.cleanup !== "failed")
  ) {
    return;
  }

  log({
    status: outcome.status,
    ...("reason" in outcome
      ? { reason: outcome.reason }
      : outcome.status === "expired"
        ? { reason: "cleanup_failed" }
        : {}),
    ...("statusCode" in outcome ? { statusCode: outcome.statusCode } : {}),
  });
}

async function sendToSubscription(
  snapshot: PushSubscriptionSnapshot,
  payload: string,
  vapidConfig: VapidConfig,
  dependencies: WebPushProviderDependencies
): Promise<PushDeliveryOutcome> {
  const deadlineAt =
    dependencies.now() + dependencies.operationTimeoutMs;
  let endpoint: ValidatedPushEndpoint;

  try {
    endpoint = await dependencies.validateEndpoint(
      snapshot.endpoint,
      deadlineAt
    );
  } catch (error: unknown) {
    if (isPushEndpointError(error)) {
      return mapEndpointError(error);
    }
    throw error;
  }

  let requestDetails: RequestDetails;
  try {
    const subscription: WebPushSubscription = {
      endpoint: endpoint.endpoint,
      keys: snapshot.keys,
    };
    requestDetails = dependencies.createRequestDetails(
      subscription,
      payload,
      {
        vapidDetails: vapidConfig,
        TTL: 300,
        urgency: "normal",
      }
    );
  } catch {
    return { status: "rejected", reason: "invalid_subscription" };
  }

  let response: PushHttpResponse;
  try {
    response = await dependencies.sendRequest(
      endpoint,
      requestDetails,
      deadlineAt
    );
  } catch (error: unknown) {
    if (isPushTransportError(error)) {
      return mapTransportError(error);
    }
    throw error;
  }

  const classification = classifyPushResponse(response, dependencies.now());
  if (classification.status !== "expired") {
    return classification;
  }

  try {
    const removed =
      await dependencies.deleteExpiredSubscription(snapshot);
    return {
      ...classification,
      cleanup: removed ? "removed" : "changed",
    };
  } catch {
    return { ...classification, cleanup: "failed" };
  }
}

export function createWebPushProvider(
  overrides: Partial<WebPushProviderDependencies> = {}
) {
  const transport = createSecureHttpsTransport();
  const dependencies: WebPushProviderDependencies = {
    listSubscriptions: getPushSubscriptionsForUser,
    deleteExpiredSubscription: deleteExpiredPushSubscription,
    validateEndpoint: (endpoint, deadlineAt) => {
      const dnsTimeoutMs = Math.min(1500, deadlineAt - Date.now());
      if (dnsTimeoutMs <= 0) {
        throw new PushEndpointError("dns_timeout");
      }
      return validatePushEndpoint(endpoint, { dnsTimeoutMs });
    },
    sendRequest: (endpoint, requestDetails, deadlineAt) =>
      transport.send(endpoint, requestDetails, deadlineAt),
    getVapidConfig,
    createRequestDetails: generateRequestDetails,
    log: (entry) => console.warn("Web Push delivery outcome", entry),
    now: Date.now,
    concurrency: MAX_CONCURRENT_DELIVERIES,
    operationTimeoutMs: MAX_OPERATION_DURATION_MS,
    ...overrides,
  };

  return {
    async sendToUser(
      userId: string,
      message: WebPushMessage
    ): Promise<PushDeliveryReport> {
      const payload = serializeMessage(message);
      const subscriptions =
        await dependencies.listSubscriptions(userId);
      if (subscriptions.length === 0) {
        return summarize([]);
      }

      let vapidConfig: VapidConfig;
      try {
        vapidConfig = dependencies.getVapidConfig();
      } catch (error: unknown) {
        if (!isVapidConfigurationError(error)) {
          throw error;
        }
        const outcomes = subscriptions.map<PushDeliveryOutcome>(() => ({
          status: "rejected",
          reason: "configuration",
        }));
        outcomes.forEach((outcome) => logOutcome(dependencies.log, outcome));
        return summarize(outcomes);
      }

      const outcomes = await mapWithConcurrency(
        subscriptions,
        Math.min(
          MAX_CONCURRENT_DELIVERIES,
          Math.max(
            1,
            Number.isFinite(dependencies.concurrency)
              ? Math.floor(dependencies.concurrency)
              : 1
          )
        ),
        async (subscription) => {
          const outcome = await sendToSubscription(
            subscription,
            payload,
            vapidConfig,
            dependencies
          );
          logOutcome(dependencies.log, outcome);
          return outcome;
        }
      );

      return summarize(outcomes);
    },
  };
}

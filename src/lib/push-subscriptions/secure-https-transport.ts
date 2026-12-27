import "server-only";

import https from "node:https";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { RequestDetails } from "web-push";

import type { ValidatedPushEndpoint } from "./endpoint-security";

const MAX_RESPONSE_BYTES = 8 * 1024;
const MAX_RESPONSE_HEADER_BYTES = 8 * 1024;
const OPERATION_TIMEOUT_MS = 3000;

export type PushHttpResponse = {
  statusCode: number;
  headers: IncomingMessage["headers"];
};

export type PushTransportErrorCode =
  | "timeout"
  | "response_too_large"
  | "network_error"
  | "invalid_request";

export class PushTransportError extends Error {
  constructor(readonly code: PushTransportErrorCode) {
    super("Web Push transport failed.");
    this.name = "PushTransportError";
  }
}

type HttpsRequestFactory = (
  url: URL,
  options: https.RequestOptions,
  callback: (response: IncomingMessage) => void
) => ClientRequest;

type SecureTransportOptions = {
  request?: HttpsRequestFactory;
  now?: () => number;
  maxResponseBytes?: number;
  timeoutMs?: number;
};

function makePinnedLookup(
  endpoint: ValidatedPushEndpoint
): NonNullable<https.RequestOptions["lookup"]> {
  return (hostname, options, callback) => {
    if (hostname.toLowerCase() !== endpoint.hostname) {
      const error: NodeJS.ErrnoException = Object.assign(
        new Error("Pinned hostname mismatch."),
        { code: "EPUSHHOST" }
      );
      callback(error, "", 0);
      return;
    }

    const addresses = options.family
      ? endpoint.addresses.filter(
          (address) => address.family === options.family
        )
      : endpoint.addresses;
    if (addresses.length === 0) {
      const error: NodeJS.ErrnoException = Object.assign(
        new Error("No validated address for requested family."),
        { code: "EPUSHADDR" }
      );
      callback(error, options.all ? [] : "", 0);
      return;
    }

    if (options.all) {
      callback(
        null,
        addresses.map(({ address, family }) => ({ address, family }))
      );
      return;
    }

    callback(null, addresses[0].address, addresses[0].family);
  };
}

export function createSecureHttpsTransport(
  options: SecureTransportOptions = {}
) {
  const requestFactory = options.request ?? https.request;
  const now = options.now ?? Date.now;
  const maxResponseBytes = options.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const timeoutMs = options.timeoutMs ?? OPERATION_TIMEOUT_MS;

  return {
    async send(
      endpoint: ValidatedPushEndpoint,
      requestDetails: RequestDetails,
      deadlineAt = now() + timeoutMs
    ): Promise<PushHttpResponse> {
      let url: URL;
      try {
        url = new URL(endpoint.endpoint);
      } catch {
        throw new PushTransportError("invalid_request");
      }

      if (
        requestDetails.endpoint !== endpoint.endpoint ||
        url.protocol !== "https:" ||
        url.port.length > 0 && url.port !== "443" ||
        endpoint.addresses.length === 0
      ) {
        throw new PushTransportError("invalid_request");
      }

      const remainingMs = deadlineAt - now();
      if (remainingMs <= 0) {
        throw new PushTransportError("timeout");
      }

      return new Promise<PushHttpResponse>((resolve, reject) => {
        let settled = false;
        let responseBytes = 0;
        let activeRequest: ClientRequest | undefined;
        const finish = (
          error: PushTransportError | null,
          response?: PushHttpResponse
        ) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          if (error) {
            reject(error);
          } else if (response) {
            resolve(response);
          } else {
            reject(new PushTransportError("network_error"));
          }
        };

        const timer = setTimeout(() => {
          finish(new PushTransportError("timeout"));
          activeRequest?.destroy();
        }, remainingMs);

        try {
          const createdRequest = requestFactory(
            url,
            {
              method: requestDetails.method,
              headers: requestDetails.headers,
              lookup: makePinnedLookup(endpoint),
              servername: endpoint.hostname,
              rejectUnauthorized: true,
              maxHeaderSize: MAX_RESPONSE_HEADER_BYTES,
              agent: false,
            },
            (response) => {
              response.on("data", (chunk: Buffer | string) => {
                responseBytes += Buffer.isBuffer(chunk)
                  ? chunk.length
                  : Buffer.byteLength(chunk);
                if (responseBytes > maxResponseBytes) {
                  finish(new PushTransportError("response_too_large"));
                  activeRequest?.destroy(
                    new PushTransportError("response_too_large")
                  );
                }
              });
              response.on("aborted", () => {
                finish(new PushTransportError("network_error"));
              });
              response.on("error", () => {
                finish(new PushTransportError("network_error"));
              });
              response.on("end", () => {
                if (typeof response.statusCode !== "number") {
                  finish(new PushTransportError("network_error"));
                  return;
                }
                finish(null, {
                  statusCode: response.statusCode,
                  headers: response.headers,
                });
              });
            }
          );
          activeRequest = createdRequest;

          createdRequest.on("error", (error: Error) => {
            finish(
              error instanceof PushTransportError
                ? error
                : new PushTransportError("network_error")
            );
          });

          createdRequest.end(requestDetails.body ?? undefined);
        } catch {
          finish(new PushTransportError("network_error"));
        }
      });
    },
  };
}

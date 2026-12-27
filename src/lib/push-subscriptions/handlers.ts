import { NextResponse } from "next/server";
import mongoose from "mongoose";

import {
  PushSubscriptionInputError,
  validatePushSubscriptionInput,
  validatePushSubscriptionRemoval,
} from "./validation";
import { isPushSubscriptionConflictError } from "./store";

interface SessionLike {
  user?: {
    id?: string;
  };
}

interface PushSubscriptionHandlersDependencies {
  getSession(headers: Headers): Promise<SessionLike | null>;
  connectDB(): Promise<unknown>;
  validateEndpoint(endpoint: string): Promise<void>;
  register(userId: string, input: ReturnType<typeof validatePushSubscriptionInput>): Promise<string>;
  remove(userId: string, subscriptionId: string): Promise<boolean>;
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

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function logFailure(operation: string, error: unknown) {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error(`${operation} push subscription failed`, { errorName });
}

export function createPushSubscriptionHandlers(
  dependencies: PushSubscriptionHandlersDependencies
) {
  return {
    async POST(request: Request) {
      try {
        const session = await dependencies.getSession(request.headers);
        const userId = session?.user?.id;

        if (!userId || !mongoose.isObjectIdOrHexString(userId)) {
          return errorResponse("Unauthorized", 401);
        }

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return errorResponse("Invalid JSON request body.", 400);
        }

        let input: ReturnType<typeof validatePushSubscriptionInput>;
        try {
          input = validatePushSubscriptionInput(body);
        } catch (error: unknown) {
          if (error instanceof PushSubscriptionInputError) {
            return errorResponse(error.message, 400);
          }
          throw error;
        }

        try {
          await dependencies.validateEndpoint(input.endpoint);
        } catch (error: unknown) {
          const code = getErrorCode(error);
          if (
            code === "invalid_endpoint" ||
            code === "unapproved_host" ||
            code === "unsafe_dns_answer"
          ) {
            return errorResponse(
              "A valid approved HTTPS push endpoint is required.",
              400
            );
          }
          if (code === "dns_resolution_failed" || code === "dns_timeout") {
            logFailure("Validate", error);
            return errorResponse(
              "Unable to verify push endpoint.",
              503
            );
          }
          throw error;
        }

        await dependencies.connectDB();

        try {
          const subscriptionId = await dependencies.register(userId, input);
          return NextResponse.json({
            success: true,
            subscriptionId,
          });
        } catch (error: unknown) {
          if (isPushSubscriptionConflictError(error)) {
            return errorResponse(
              "This push endpoint is already registered.",
              409
            );
          }
          throw error;
        }
      } catch (error: unknown) {
        logFailure("Register", error);
        return errorResponse("Unable to register push subscription.", 500);
      }
    },

    async DELETE(request: Request) {
      try {
        const session = await dependencies.getSession(request.headers);
        const userId = session?.user?.id;

        if (!userId || !mongoose.isObjectIdOrHexString(userId)) {
          return errorResponse("Unauthorized", 401);
        }

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return errorResponse("Invalid JSON request body.", 400);
        }

        let subscriptionId: string;
        try {
          subscriptionId = validatePushSubscriptionRemoval(body);
        } catch (error: unknown) {
          if (error instanceof PushSubscriptionInputError) {
            return errorResponse(error.message, 400);
          }
          throw error;
        }

        await dependencies.connectDB();
        const removed = await dependencies.remove(userId, subscriptionId);

        if (!removed) {
          return errorResponse("Push subscription not found.", 404);
        }

        return NextResponse.json({ success: true });
      } catch (error: unknown) {
        logFailure("Remove", error);
        return errorResponse("Unable to remove push subscription.", 500);
      }
    },
  };
}

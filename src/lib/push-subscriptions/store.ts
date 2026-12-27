import mongoose from "mongoose";

import PushSubscription from "@/models/PushSubscription";
import type { PushSubscriptionInput } from "./validation";

export class PushSubscriptionConflictError extends Error {
  readonly code = "PUSH_SUBSCRIPTION_CONFLICT";

  constructor(message = "Push endpoint is already registered.") {
    super(message);
    this.name = "PushSubscriptionConflictError";
  }
}

export function isPushSubscriptionConflictError(error: unknown) {
  return (
    error instanceof PushSubscriptionConflictError ||
    (error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "PUSH_SUBSCRIPTION_CONFLICT")
  );
}

function isDuplicateKeyError(error: unknown) {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === 11000
  );
}

export async function registerPushSubscription(
  authenticatedUserId: string,
  input: PushSubscriptionInput
): Promise<string> {
  const userId = new mongoose.Types.ObjectId(authenticatedUserId);
  const filter = { endpoint: input.endpoint, userId };
  const fields = {
    keys: input.keys,
    deviceInfo: input.deviceInfo,
    expirationTime: input.expirationTime,
  };

  try {
    const subscription = await PushSubscription.findOneAndUpdate(
      filter,
      {
        $set: fields,
        $setOnInsert: {
          endpoint: input.endpoint,
          userId,
        },
      },
      {
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
        upsert: true,
      }
    );

    if (!subscription) {
      throw new Error("Push subscription upsert returned no document.");
    }

    return subscription._id.toString();
  } catch (error: unknown) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }

    const existingSubscription =
      await PushSubscription.findOneAndUpdate(
        filter,
        { $set: fields },
        { new: true, runValidators: true }
      );

    if (!existingSubscription) {
      throw new PushSubscriptionConflictError();
    }

    return existingSubscription._id.toString();
  }
}

export async function removePushSubscription(
  authenticatedUserId: string,
  subscriptionId: string
): Promise<boolean> {
  const deleted = await PushSubscription.findOneAndDelete({
    _id: new mongoose.Types.ObjectId(subscriptionId),
    userId: new mongoose.Types.ObjectId(authenticatedUserId),
  });

  return deleted !== null;
}

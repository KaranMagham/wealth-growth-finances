import mongoose from "mongoose";

import PushSubscription from "@/models/PushSubscription";
import type { PushSubscriptionInput } from "./validation";

export interface PushSubscriptionSnapshot {
  id: string;
  userId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  updatedAt: Date;
}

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

export async function getPushSubscriptionsForUser(
  userId: string
): Promise<PushSubscriptionSnapshot[]> {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new Error("A valid user ID is required to load push subscriptions.");
  }

  const subscriptions = await PushSubscription.find({
    userId: new mongoose.Types.ObjectId(userId),
  })
    .select({ _id: 1, userId: 1, endpoint: 1, keys: 1, updatedAt: 1 })
    .lean();

  return subscriptions.map((subscription) => ({
    id: subscription._id.toString(),
    userId: subscription.userId.toString(),
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    updatedAt: subscription.updatedAt,
  }));
}

export function buildExpiredSubscriptionFilter(
  snapshot: PushSubscriptionSnapshot
) {
  if (
    !mongoose.isObjectIdOrHexString(snapshot.id) ||
    !mongoose.isObjectIdOrHexString(snapshot.userId)
  ) {
    throw new Error("A valid subscription snapshot is required.");
  }

  return {
    _id: new mongoose.Types.ObjectId(snapshot.id),
    userId: new mongoose.Types.ObjectId(snapshot.userId),
    endpoint: snapshot.endpoint,
    "keys.p256dh": snapshot.keys.p256dh,
    "keys.auth": snapshot.keys.auth,
    updatedAt: snapshot.updatedAt,
  };
}

export async function deleteExpiredPushSubscription(
  snapshot: PushSubscriptionSnapshot
): Promise<boolean> {
  const result = await PushSubscription.deleteOne(
    buildExpiredSubscriptionFilter(snapshot)
  );

  return result.deletedCount === 1;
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

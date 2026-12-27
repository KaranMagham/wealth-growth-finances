import mongoose from "mongoose";

import { connectDB } from "@/lib/mongodb";
import Notification, {
  type NotificationDocument,
} from "@/models/Notification";
import { resolveChannels } from "@/lib/notifications/resolveChannels";
import { deliverNotification } from "./deliverNotification";

import type { NotificationEvent } from "@/lib/notifications/types";

type CreateNotificationInput = Omit<
  NotificationEvent,
  "userId" | "channels"
> & {
  userId: string | mongoose.Types.ObjectId;
  channels?: NotificationEvent["channels"];
};

function toObjectId(
  value: string | mongoose.Types.ObjectId,
  fieldName: string
): mongoose.Types.ObjectId {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }

  if (!mongoose.isValidObjectId(value)) {
    throw new Error(
      `${fieldName} must be a valid MongoDB ObjectId`
    );
  }

  return new mongoose.Types.ObjectId(value);
}

export async function createNotification(
  input: CreateNotificationInput
): Promise<NotificationDocument | null> {
  await connectDB();

  const userId = toObjectId(input.userId, "userId");
  const userIdStr = userId.toString();

  const resolvedChannels = await resolveChannels(
    userIdStr,
    input.category
  );

  if (resolvedChannels.length === 0) {
    return null;
  }

  // Create in-app notification
  let doc: NotificationDocument | null = null;

  try {
    const created = await Notification.create({
      ...input,
      userId,
      channels: resolvedChannels,
      isRead: false,
    });

    // Normalize: Mongoose may type create() as T | T[]
    doc = (Array.isArray(created) ? created[0] : created) as NotificationDocument;
  } catch (error: unknown) {
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
    ) {
      return null;
    }
    throw error;
  }

  void deliverNotification({
    ...input,
    userId: userIdStr,
    channels: resolvedChannels,
  }).catch((error: unknown) => {
    console.error("Notification delivery orchestration failed:", error);
  });

  return doc;
}
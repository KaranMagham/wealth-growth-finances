import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionDeviceInfo {
  label?: string;
  platform?: string;
  userAgent?: string;
}

export interface PushSubscriptionDocument extends Document {
  userId: Types.ObjectId;
  endpoint: string;
  keys: PushSubscriptionKeys;
  deviceInfo?: PushSubscriptionDeviceInfo;
  expirationTime?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const keysSchema = new Schema<PushSubscriptionKeys>(
  {
    p256dh: {
      type: String,
      required: true,
      maxlength: 100,
    },
    auth: {
      type: String,
      required: true,
      maxlength: 100,
    },
  },
  { _id: false }
);

const deviceInfoSchema = new Schema<PushSubscriptionDeviceInfo>(
  {
    label: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    platform: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  { _id: false }
);

const pushSubscriptionSchema = new Schema<PushSubscriptionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    endpoint: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
    },
    keys: {
      type: keysSchema,
      required: true,
    },
    deviceInfo: {
      type: deviceInfoSchema,
    },
    expirationTime: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

pushSubscriptionSchema.index(
  { endpoint: 1 },
  { unique: true, name: "push_subscription_endpoint_unique" }
);
pushSubscriptionSchema.index(
  { userId: 1, createdAt: -1 },
  { name: "push_subscription_user_created" }
);

const PushSubscription: Model<PushSubscriptionDocument> =
  mongoose.models.PushSubscription ||
  mongoose.model<PushSubscriptionDocument>(
    "PushSubscription",
    pushSubscriptionSchema
  );

export default PushSubscription;

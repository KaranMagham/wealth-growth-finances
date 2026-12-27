import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import {
  createPushSubscriptionHandlers,
} from "@/lib/push-subscriptions/handlers";
import {
  registerPushSubscription,
  removePushSubscription,
} from "@/lib/push-subscriptions/store";
import { validatePushEndpoint } from "@/lib/push-subscriptions/endpoint-security";

export const runtime = "nodejs";

const handlers = createPushSubscriptionHandlers({
  getSession: (headers) => auth.api.getSession({ headers }),
  connectDB,
  validateEndpoint: async (endpoint) => {
    await validatePushEndpoint(endpoint);
  },
  register: registerPushSubscription,
  remove: removePushSubscription,
});

export const POST = handlers.POST;
export const DELETE = handlers.DELETE;

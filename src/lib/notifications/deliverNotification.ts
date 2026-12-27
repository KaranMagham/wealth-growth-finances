import { createWebPushProvider } from "@/lib/push-subscriptions/web-push-provider";
import type { PushDeliveryReport } from "@/lib/push-subscriptions/web-push-provider";

import { NovuProvider } from "./providers/NovuProvider";

import type { NotificationEvent } from "./types";

type DeliveryResults = {
  inApp: boolean;
  email: boolean;
  desktop: boolean;
};

type NotificationDeliveryDependencies = {
  sendEmail(notification: NotificationEvent): Promise<void>;
  sendDesktop(
    userId: string,
    message: { title: string; body: string; actionUrl: string }
  ): Promise<Pick<PushDeliveryReport, "accepted">>;
  logFailure(channel: "email" | "desktop", error: unknown): void;
};

const novuProvider = new NovuProvider();
const webPushProvider = createWebPushProvider();

const defaultDependencies: NotificationDeliveryDependencies = {
  sendEmail: (notification) =>
    novuProvider.send({ ...notification, channels: ["EMAIL"] }),
  sendDesktop: (userId, message) =>
    webPushProvider.sendToUser(userId, message),
  logFailure: (channel, error) => {
    console.error(`${channel} notification delivery failed:`, error);
  },
};

const pushContentByCategory: Partial<
  Record<
    NotificationEvent["category"],
    { body: string; actionUrl: string }
  >
> = {
  budget: {
    body: "One of your budgets has reached its limit. Open Wealth Growth to review.",
    actionUrl: "/budgets",
  },
  payment: {
    body: "A payment update is available. Open Wealth Growth to review it.",
    actionUrl: "/transactions",
  },
  transaction: {
    body: "A significant expense was recorded. Open Wealth Growth to review it.",
    actionUrl: "/transactions",
  },
  goal: {
    body: "Your savings goal has made progress. Open Wealth Growth to see the update.",
    actionUrl: "/goals",
  },
  weekly_summary: {
    body: "Your weekly financial summary is ready. Open Wealth Growth to review it.",
    actionUrl: "/analysis",
  },
  monthly_summary: {
    body: "Your monthly financial summary is ready. Open Wealth Growth to review it.",
    actionUrl: "/analysis",
  },
  investment: {
    body: "There's a change in your investment activity. Open Wealth Growth to review.",
    actionUrl: "/investments",
  },
  ai_insight: {
    body: "A new financial insight is available. Open Wealth Growth to review it.",
    actionUrl: "/dashboard",
  },
  security: {
    body: "There's an update to your account security. Open Wealth Growth to review it.",
    actionUrl: "/profile",
  },
  system: {
    body: "There's an update in Wealth Growth. Open Wealth Growth to review it.",
    actionUrl: "/notifications",
  },
};

export async function deliverNotification(
  notification: NotificationEvent,
  dependencies: NotificationDeliveryDependencies = defaultDependencies
): Promise<DeliveryResults> {
  const results: DeliveryResults = {
    inApp: false,
    email: false,
    desktop: false,
  };
  const channels = notification.channels ?? [];

  if (channels.includes("IN_APP")) {
    results.inApp = true;
  }

  const deliveries: Promise<void>[] = [];

  if (channels.includes("EMAIL")) {
    deliveries.push(
      dependencies.sendEmail(notification).then(
        () => {
          results.email = true;
        },
        (error: unknown) => {
          dependencies.logFailure("email", error);
        }
      )
    );
  }

  if (channels.includes("DESKTOP")) {
    const content = pushContentByCategory[notification.category];
    if (content) {
      const body =
        notification.category === "budget" &&
        notification.severity !== "CRITICAL"
          ? "One of your budgets is nearing its limit. Open Wealth Growth to review."
          : content.body;
      deliveries.push(
        dependencies
          .sendDesktop(notification.userId, {
            title: "Wealth Growth",
            body,
            actionUrl: content.actionUrl,
          })
          .then(
            (report) => {
              results.desktop = report.accepted > 0;
            },
            (error: unknown) => {
              dependencies.logFailure("desktop", error);
            }
          )
      );
    }
  }

  await Promise.all(deliveries);
  return results;
}
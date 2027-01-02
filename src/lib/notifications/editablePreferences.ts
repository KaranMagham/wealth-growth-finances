import type { NotificationPreferences } from "@/lib/notifications/types";

export function toEditablePreferences(
  preferences: NotificationPreferences
): NotificationPreferences {
  return {
    enabled: preferences.enabled,
    budget: preferences.budget,
    payment: preferences.payment,
    transaction: preferences.transaction,
    balance: preferences.balance,
    goal: preferences.goal,
    weekly_summary: preferences.weekly_summary,
    monthly_summary: preferences.monthly_summary,
    investment: preferences.investment,
    ai_insight: preferences.ai_insight,
    security: preferences.security,
    system: preferences.system,
  };
}

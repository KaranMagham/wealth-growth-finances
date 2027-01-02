import assert from "node:assert/strict";
import test from "node:test";
import { toEditablePreferences } from "../src/lib/notifications/editablePreferences.ts";

const editablePreferences = {
  enabled: true,
  budget: { inApp: true, desktop: false, email: true },
  payment: { inApp: true, desktop: true, email: false },
  transaction: { inApp: false, desktop: true, email: true },
  balance: { inApp: true, desktop: false, email: false },
  goal: { inApp: true, desktop: true, email: true },
  weekly_summary: { inApp: false, desktop: false, email: true },
  monthly_summary: { inApp: true, desktop: false, email: true },
  investment: { inApp: true, desktop: true, email: false },
  ai_insight: { inApp: false, desktop: true, email: false },
  security: { inApp: true, desktop: true, email: true },
  system: { inApp: false, desktop: false, email: false },
};

test("editable preferences exclude MongoDB document metadata", () => {
  const document = {
    ...editablePreferences,
    _id: "preference-id",
    userId: "user-id",
    __v: 4,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-02T00:00:00.000Z",
  };

  assert.deepEqual(toEditablePreferences(document), editablePreferences);
});

import assert from "node:assert/strict";
import test from "node:test";

import { deliverNotification } from "../src/lib/notifications/deliverNotification.ts";
import { selectPreferenceChannels } from "../src/lib/notifications/resolveChannels.ts";
import { NovuProvider } from "../src/lib/notifications/providers/NovuProvider.ts";

function makeNotification(overrides = {}) {
  return {
    userId: "64b000000000000000000001",
    category: "transaction",
    severity: "WARNING",
    title: "PRIVATE-MERCHANT-AND-AMOUNT",
    message: "PRIVATE-DESCRIPTION-AND-BALANCE",
    ruleKey: "private-rule-key",
    metadata: {
      amount: 12345,
      merchant: "PRIVATE-MERCHANT-AND-AMOUNT",
      description: "PRIVATE-DESCRIPTION-AND-BALANCE",
    },
    actionUrl: "https://attacker.example/private",
    channels: ["IN_APP", "EMAIL", "DESKTOP"],
    ...overrides,
  };
}

function makeDependencies(overrides = {}) {
  return {
    sendEmail: async () => {},
    sendDesktop: async () => ({ accepted: 1 }),
    logFailure: () => {},
    ...overrides,
  };
}

test("desktop preference enables the desktop channel", () => {
  assert.deepEqual(
    selectPreferenceChannels(
      { inApp: true, desktop: true, email: false },
      true
    ),
    ["IN_APP", "DESKTOP"]
  );
});

test("desktop preference disables the desktop channel", () => {
  assert.deepEqual(
    selectPreferenceChannels(
      { inApp: true, desktop: false, email: true },
      true
    ),
    ["IN_APP", "EMAIL"]
  );
});

test("push payload uses fixed privacy-safe copy and a relative category action", async () => {
  let sentMessage;
  const results = await deliverNotification(
    makeNotification(),
    makeDependencies({
      sendDesktop: async (_userId, message) => {
        sentMessage = message;
        return { accepted: 1 };
      },
    })
  );

  assert.deepEqual(sentMessage, {
    title: "Wealth Growth",
    body: "A significant expense was recorded. Open Wealth Growth to review it.",
    actionUrl: "/transactions",
  });
  assert.equal(sentMessage.actionUrl.startsWith("/"), true);
  assert.equal(sentMessage.actionUrl.startsWith("//"), false);
  assert.equal(
    JSON.stringify(sentMessage).includes("PRIVATE-"),
    false
  );
  assert.deepEqual(results, {
    inApp: true,
    email: true,
    desktop: true,
  });
});

test("budget push content distinguishes limit warnings without financial details", async () => {
  const messages = [];
  for (const severity of ["CRITICAL", "WARNING"]) {
    await deliverNotification(
      makeNotification({
        category: "budget",
        severity,
        channels: ["DESKTOP"],
      }),
      makeDependencies({
        sendDesktop: async (_userId, message) => {
          messages.push(message);
          return { accepted: 1 };
        },
      })
    );
  }

  assert.deepEqual(
    messages.map(({ body, actionUrl }) => ({ body, actionUrl })),
    [
      {
        body: "One of your budgets has reached its limit. Open Wealth Growth to review.",
        actionUrl: "/budgets",
      },
      {
        body: "One of your budgets is nearing its limit. Open Wealth Growth to review.",
        actionUrl: "/budgets",
      },
    ]
  );
});

test("push delivery failure does not interrupt in-app or email delivery", async () => {
  const failures = [];
  const results = await deliverNotification(
    makeNotification(),
    makeDependencies({
      sendDesktop: async () => {
        throw new Error("provider unavailable");
      },
      logFailure: (channel) => failures.push(channel),
    })
  );

  assert.deepEqual(results, {
    inApp: true,
    email: true,
    desktop: false,
  });
  assert.deepEqual(failures, ["desktop"]);
});

test("email failure does not interrupt in-app or browser push delivery", async () => {
  const failures = [];
  const results = await deliverNotification(
    makeNotification(),
    makeDependencies({
      sendEmail: async () => {
        throw new Error("Novu unavailable");
      },
      logFailure: (channel) => failures.push(channel),
    })
  );

  assert.deepEqual(results, {
    inApp: true,
    email: false,
    desktop: true,
  });
  assert.deepEqual(failures, ["email"]);
});

test("a provider report without accepted devices is not successful desktop delivery", async () => {
  const results = await deliverNotification(
    makeNotification({ channels: ["DESKTOP"] }),
    makeDependencies({
      sendDesktop: async () => ({ accepted: 0 }),
    })
  );

  assert.equal(results.desktop, false);
});

test("low-balance notifications are not sent through browser push", async () => {
  let pushCount = 0;
  const results = await deliverNotification(
    makeNotification({
      category: "balance",
      channels: ["IN_APP", "DESKTOP"],
    }),
    makeDependencies({
      sendDesktop: async () => {
        pushCount += 1;
        return { accepted: 1 };
      },
    })
  );

  assert.equal(pushCount, 0);
  assert.deepEqual(results, {
    inApp: true,
    email: false,
    desktop: false,
  });
});

test("Novu receives email only and never routes desktop through chat", async (t) => {
  const environment = {
    NOVU_API_KEY: process.env.NOVU_API_KEY,
    NOVU_NOTIFICATION_WORKFLOW_ID:
      process.env.NOVU_NOTIFICATION_WORKFLOW_ID,
    NOVU_API_URL: process.env.NOVU_API_URL,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
  process.env.NOVU_API_KEY = "test-api-key";
  process.env.NOVU_NOTIFICATION_WORKFLOW_ID = "test-workflow";
  process.env.NOVU_API_URL = "https://novu.example/v1";

  let requestPayload;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requestPayload = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ acknowledged: true }),
    };
  });

  await new NovuProvider().send(
    makeNotification({ channels: ["EMAIL", "DESKTOP"] })
  );

  assert.equal(requestPayload.overrides.email.enabled, true);
  assert.equal(requestPayload.overrides.chat.enabled, false);
});

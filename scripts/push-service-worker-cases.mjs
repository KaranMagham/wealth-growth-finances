import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const workerSource = readFileSync(
  "public/service-worker.js",
  "utf8"
);

function createWorkerHarness({ clients = [] } = {}) {
  const listeners = new Map();
  const notifications = [];
  const openedWindows = [];

  const self = {
    location: { origin: "https://wealth-growth.example" },
    addEventListener: (name, handler) => listeners.set(name, handler),
    registration: {
      showNotification: async (title, options) => {
        notifications.push({ title, options });
      },
    },
    clients: {
      matchAll: async () => clients,
      openWindow: async (url) => {
        openedWindows.push(url);
      },
    },
  };

  runInNewContext(workerSource, { self, URL });

  return {
    listeners,
    notifications,
    openedWindows,
  };
}

test("push event shows only whitelisted content and same-origin action data", async () => {
  const harness = createWorkerHarness();
  let waitUntil;

  harness.listeners.get("push")({
    data: {
      json: () => ({
        title: "Wealth Growth",
        body: "A significant expense was recorded.",
        actionUrl: "/transactions",
        metadata: { amount: 500000 },
      }),
    },
    waitUntil: (promise) => {
      waitUntil = promise;
    },
  });
  await waitUntil;

  assert.equal(harness.notifications.length, 1);
  assert.equal(harness.notifications[0].title, "Wealth Growth");
  assert.equal(
    harness.notifications[0].options.body,
    "A significant expense was recorded."
  );
  assert.equal(
    harness.notifications[0].options.data.actionUrl,
    "https://wealth-growth.example/transactions"
  );
  assert.equal(
    JSON.stringify(harness.notifications[0]).includes("amount"),
    false
  );
});

test("notification click opens a safe relative URL and rejects external targets", async () => {
  const harness = createWorkerHarness();
  let waitUntil;
  let closed = false;

  harness.listeners.get("notificationclick")({
    notification: {
      data: { actionUrl: "//attacker.example/private" },
      close: () => {
        closed = true;
      },
    },
    waitUntil: (promise) => {
      waitUntil = promise;
    },
  });
  await waitUntil;

  assert.equal(closed, true);
  assert.deepEqual(harness.openedWindows, [
    "https://wealth-growth.example/notifications",
  ]);
});

test("notification click navigates and focuses an existing same-origin window", async () => {
  const clients = [
    {
      url: "https://wealth-growth.example/dashboard",
      navigate: async (url) => url,
      focus: async () => true,
    },
  ];
  const harness = createWorkerHarness({ clients });
  let waitUntil;
  let navigatedTo;
  let focused = false;
  clients[0].navigate = async (url) => {
    navigatedTo = url;
    return clients[0];
  };
  clients[0].focus = async () => {
    focused = true;
    return clients[0];
  };

  harness.listeners.get("notificationclick")({
    notification: {
      data: { actionUrl: "/budgets?period=current" },
      close: () => {},
    },
    waitUntil: (promise) => {
      waitUntil = promise;
    },
  });
  await waitUntil;

  assert.equal(
    navigatedTo,
    "https://wealth-growth.example/budgets?period=current"
  );
  assert.equal(focused, true);
  assert.deepEqual(harness.openedWindows, []);
});

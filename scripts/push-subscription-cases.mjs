import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";

import {
  createPushSubscriptionHandlers,
} from "../src/lib/push-subscriptions/handlers.ts";
import {
  PushSubscriptionConflictError,
} from "../src/lib/push-subscriptions/store.ts";
import {
  validatePushSubscriptionInput,
} from "../src/lib/push-subscriptions/validation.ts";

const USER_A = "64b000000000000000000001";
const USER_B = "64b000000000000000000002";

function makeKeys() {
  const publicKey = Buffer.alloc(65);
  publicKey[0] = 4;
  const authKey = Buffer.alloc(16, 1);
  return {
    p256dh: publicKey.toString("base64url"),
    auth: authKey.toString("base64url"),
  };
}

function makePayload(endpoint = "https://push.example.test/device/one") {
  return {
    endpoint,
    keys: makeKeys(),
    deviceInfo: {
      label: "Test device",
      platform: "Windows",
      userAgent: "Test browser",
    },
    expirationTime: null,
  };
}

function createStore() {
  const subscriptions = new Map();
  let nextId = 1;

  return {
    subscriptions,
    async register(userId, input) {
      const existing = [...subscriptions.values()].find(
        (subscription) => subscription.endpoint === input.endpoint
      );

      if (existing && existing.userId !== userId) {
        throw new PushSubscriptionConflictError();
      }

      if (existing) {
        existing.keys = input.keys;
        existing.deviceInfo = input.deviceInfo;
        existing.expirationTime = input.expirationTime;
        return existing.id;
      }

      const id = String(nextId++).padStart(24, "0");
      subscriptions.set(id, {
        id,
        userId,
        endpoint: input.endpoint,
        keys: input.keys,
        deviceInfo: input.deviceInfo,
        expirationTime: input.expirationTime,
      });
      return id;
    },
    async remove(userId, id) {
      const subscription = subscriptions.get(id);
      if (!subscription || subscription.userId !== userId) {
        return false;
      }
      return subscriptions.delete(id);
    },
  };
}

function createRequest(method, body) {
  return new Request("https://wealth-growth.example/api/push-subscriptions", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createHandlers({
  userId,
  store = createStore(),
  validateEndpoint = async () => {},
  onConnect = () => {},
}) {
  return {
    store,
    handlers: createPushSubscriptionHandlers({
      getSession: async () => (userId ? { user: { id: userId } } : null),
      connectDB: async () => onConnect(),
      validateEndpoint,
      register: (ownerId, input) => store.register(ownerId, input),
      remove: (ownerId, id) => store.remove(ownerId, id),
    }),
  };
}

test("registration requires an authenticated session", async () => {
  const { handlers, store } = createHandlers({ userId: null });
  const response = await handlers.POST(createRequest("POST", makePayload()));

  assert.equal(response.status, 401);
  assert.equal(store.subscriptions.size, 0);
});

test("removal requires authentication and a strict subscription ID", async () => {
  const { handlers: unauthenticatedHandlers } = createHandlers({
    userId: null,
  });
  const { handlers: authenticatedHandlers, store } = createHandlers({
    userId: USER_A,
  });

  const unauthenticated = await unauthenticatedHandlers.DELETE(
    createRequest("DELETE", { subscriptionId: "64b000000000000000000001" })
  );
  const malformedId = await authenticatedHandlers.DELETE(
    createRequest("DELETE", { subscriptionId: "abcdefghijkl" })
  );

  assert.equal(unauthenticated.status, 401);
  assert.equal(malformedId.status, 400);
  assert.equal(store.subscriptions.size, 0);
});

test("registration rejects client ownership and invalid endpoint or keys", async () => {
  const { handlers, store } = createHandlers({ userId: USER_A });

  const forgedOwner = await handlers.POST(
    createRequest("POST", { ...makePayload(), userId: USER_B })
  );
  const insecureEndpoint = await handlers.POST(
    createRequest("POST", makePayload("http://push.example.test/device"))
  );
  const invalidKeys = await handlers.POST(
    createRequest("POST", {
      ...makePayload(),
      keys: { p256dh: "not-a-key", auth: "not-a-key" },
    })
  );

  assert.equal(forgedOwner.status, 400);
  assert.equal(insecureEndpoint.status, 400);
  assert.equal(invalidKeys.status, 400);
  assert.equal(store.subscriptions.size, 0);
});

test("registration rejects unsafe endpoints before database access", async () => {
  let connectCount = 0;
  const { handlers, store } = createHandlers({
    userId: USER_A,
    validateEndpoint: async () => {
      throw Object.assign(new Error("unsafe"), {
        code: "unsafe_dns_answer",
      });
    },
    onConnect: () => {
      connectCount += 1;
    },
  });
  const response = await handlers.POST(
    createRequest("POST", makePayload())
  );

  assert.equal(response.status, 400);
  assert.equal(connectCount, 0);
  assert.equal(store.subscriptions.size, 0);
});

test("registration reports DNS validation outages as retryable service errors", async () => {
  const { handlers } = createHandlers({
    userId: USER_A,
    validateEndpoint: async () => {
      throw Object.assign(new Error("resolver timeout"), {
        code: "dns_timeout",
      });
    },
  });
  const response = await handlers.POST(
    createRequest("POST", makePayload())
  );

  assert.equal(response.status, 503);
});

test("registering the same endpoint twice for one user updates one record", async () => {
  const { handlers, store } = createHandlers({ userId: USER_A });
  const first = await handlers.POST(createRequest("POST", makePayload()));
  const firstBody = await first.json();
  const second = await handlers.POST(
    createRequest("POST", {
      ...makePayload(),
      deviceInfo: { label: "Renamed device" },
    })
  );
  const secondBody = await second.json();

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(firstBody.subscriptionId, secondBody.subscriptionId);
  assert.deepEqual(Object.keys(firstBody).sort(), [
    "subscriptionId",
    "success",
  ]);
  assert.equal(JSON.stringify(firstBody).includes(makePayload().endpoint), false);
  assert.equal(JSON.stringify(firstBody).includes(makeKeys().p256dh), false);
  assert.equal(store.subscriptions.size, 1);
  assert.equal(
    store.subscriptions.get(firstBody.subscriptionId).deviceInfo.label,
    "Renamed device"
  );
});

test("concurrent registrations for one user keep a single endpoint record", async () => {
  const { handlers, store } = createHandlers({ userId: USER_A });
  const responses = await Promise.all(
    Array.from({ length: 8 }, () =>
      handlers.POST(createRequest("POST", makePayload()))
    )
  );
  const bodies = await Promise.all(responses.map((response) => response.json()));

  assert.ok(responses.every((response) => response.status === 200));
  assert.equal(new Set(bodies.map((body) => body.subscriptionId)).size, 1);
  assert.equal(store.subscriptions.size, 1);
});

test("one user can register multiple device endpoints", async () => {
  const { handlers, store } = createHandlers({ userId: USER_A });

  const first = await handlers.POST(createRequest("POST", makePayload()));
  const second = await handlers.POST(
    createRequest(
      "POST",
      makePayload("https://push.example.test/device/two")
    )
  );

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(store.subscriptions.size, 2);
});

test("an endpoint already owned by another user is not transferred", async () => {
  const store = createStore();
  const firstHandlers = createHandlers({ userId: USER_A, store });
  const secondHandlers = createHandlers({ userId: USER_B, store });

  const first = await firstHandlers.handlers.POST(
    createRequest("POST", makePayload())
  );
  const originalId = (await first.json()).subscriptionId;
  const conflict = await secondHandlers.handlers.POST(
    createRequest("POST", makePayload())
  );

  assert.equal(conflict.status, 409);
  assert.equal(store.subscriptions.size, 1);
  assert.equal(store.subscriptions.get(originalId).userId, USER_A);
});

test("concurrent users cannot claim the same endpoint", async () => {
  const store = createStore();
  const outcomes = await Promise.all(
    [USER_A, USER_B].map(async (userId) => ({
      userId,
      response: await createHandlers({ userId, store }).handlers.POST(
        createRequest("POST", makePayload())
      ),
    }))
  );
  const successful = outcomes.find(({ response }) => response.status === 200);
  const conflict = outcomes.find(({ response }) => response.status === 409);

  assert.ok(successful);
  assert.ok(conflict);
  const { subscriptionId } = await successful.response.json();
  assert.equal(store.subscriptions.size, 1);
  assert.equal(
    store.subscriptions.get(subscriptionId).userId,
    successful.userId
  );
  assert.equal(conflict.response.status, 409);
});

test("removal is authenticated and scoped to the requesting user", async () => {
  const store = createStore();
  const ownerHandlers = createHandlers({ userId: USER_A, store });
  const otherHandlers = createHandlers({ userId: USER_B, store });
  const registration = await ownerHandlers.handlers.POST(
    createRequest("POST", makePayload())
  );
  const subscriptionId = (await registration.json()).subscriptionId;

  const denied = await otherHandlers.handlers.DELETE(
    createRequest("DELETE", { subscriptionId })
  );
  assert.equal(denied.status, 404);
  assert.equal(store.subscriptions.size, 1);

  const removed = await ownerHandlers.handlers.DELETE(
    createRequest("DELETE", { subscriptionId })
  );
  assert.equal(removed.status, 200);
  assert.equal(store.subscriptions.size, 0);
});

test("subscription schema has a global unique endpoint index", () => {
  const endpointIndex = mongoose.models.PushSubscription.schema
    .indexes()
    .find(([keys]) => keys.endpoint === 1);

  assert.ok(endpointIndex);
  assert.equal(endpointIndex[1].unique, true);
});

test("payload validation accepts browser-shaped encryption keys", () => {
  const parsed = validatePushSubscriptionInput(makePayload());

  assert.equal(parsed.keys.p256dh, makeKeys().p256dh);
  assert.equal(parsed.keys.auth, makeKeys().auth);
});

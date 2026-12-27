import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import mongoose from "mongoose";

import {
  createPushSubscriptionHandlers,
} from "../src/lib/push-subscriptions/handlers.ts";
import {
  registerPushSubscription,
  removePushSubscription,
} from "../src/lib/push-subscriptions/store.ts";
import "../src/models/PushSubscription.ts";

const mongoUri = process.env.MONGODB_TEST_URI;
const PushSubscription = mongoose.model("PushSubscription");
const runId = randomUUID();
const endpointPrefix = `https://push.example.test/integration/${runId}`;

function makePayload(endpoint) {
  const publicKey = Buffer.alloc(65);
  publicKey[0] = 4;

  return {
    endpoint,
    keys: {
      p256dh: publicKey.toString("base64url"),
      auth: Buffer.alloc(16, 1).toString("base64url"),
    },
    deviceInfo: { label: "MongoDB integration test" },
    expirationTime: null,
  };
}

function makeHandlers(userId) {
  return createPushSubscriptionHandlers({
    getSession: async () => ({ user: { id: userId } }),
    connectDB: async () => mongoose.connection,
    validateEndpoint: async () => {},
    register: registerPushSubscription,
    remove: removePushSubscription,
  });
}

function request(method, body) {
  return new Request("https://wealth-growth.example/api/push-subscriptions", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

if (!mongoUri) {
  test("live MongoDB push-subscription integration", {
    skip: "Set MONGODB_TEST_URI to run against an isolated MongoDB test database.",
  });
} else {
  test("live MongoDB push-subscription integration", async (suite) => {
    await mongoose.connect(mongoUri, {
      dbName: "wealth_growth_push_sub_test",
    });

    try {
      await PushSubscription.init();

      await suite.test("the actual endpoint index is globally unique", async () => {
        const indexes = await PushSubscription.collection.listIndexes().toArray();
        const endpointIndex = indexes.find(
          (index) => index.name === "push_subscription_endpoint_unique"
        );

        assert.ok(endpointIndex);
        assert.deepEqual(endpointIndex.key, { endpoint: 1 });
        assert.equal(endpointIndex.unique, true);
        assert.equal(endpointIndex.sparse, undefined);
        assert.equal(endpointIndex.partialFilterExpression, undefined);
      });

      await suite.test("concurrent registrations by one user upsert one record", async () => {
        const userId = new mongoose.Types.ObjectId().toString();
        const handlers = makeHandlers(userId);
        const endpoint = `${endpointPrefix}/same-owner`;
        const responses = await Promise.all(
          Array.from({ length: 12 }, () =>
            handlers.POST(request("POST", makePayload(endpoint)))
          )
        );
        const bodies = await Promise.all(
          responses.map((response) => response.json())
        );

        assert.ok(responses.every((response) => response.status === 200));
        assert.equal(
          new Set(bodies.map((body) => body.subscriptionId)).size,
          1
        );
        assert.equal(
          await PushSubscription.countDocuments({ endpoint }),
          1
        );
      });

      await suite.test("concurrent users cannot own the same endpoint", async () => {
        const userIds = [
          new mongoose.Types.ObjectId().toString(),
          new mongoose.Types.ObjectId().toString(),
        ];
        const endpoint = `${endpointPrefix}/cross-owner`;
        const outcomes = await Promise.all(
          userIds.map(async (userId) => ({
            userId,
            response: await makeHandlers(userId).POST(
              request("POST", makePayload(endpoint))
            ),
          }))
        );

        assert.deepEqual(
          outcomes.map(({ response }) => response.status).sort(),
          [200, 409]
        );
        const successful = outcomes.find(
          ({ response }) => response.status === 200
        );
        assert.ok(successful);
        const records = await PushSubscription.find({ endpoint }).lean();
        assert.equal(records.length, 1);
        assert.equal(records[0].userId.toString(), successful.userId);
      });

      await suite.test("deletion only removes the requesting user's record", async () => {
        const ownerId = new mongoose.Types.ObjectId().toString();
        const otherUserId = new mongoose.Types.ObjectId().toString();
        const endpoint = `${endpointPrefix}/delete-scope`;
        const ownerHandlers = makeHandlers(ownerId);
        const registration = await ownerHandlers.POST(
          request("POST", makePayload(endpoint))
        );
        assert.equal(registration.status, 200);
        const { subscriptionId } = await registration.json();

        const denied = await makeHandlers(otherUserId).DELETE(
          request("DELETE", { subscriptionId })
        );
        assert.equal(denied.status, 404);
        assert.equal(
          await PushSubscription.countDocuments({
            _id: subscriptionId,
            userId: ownerId,
          }),
          1
        );

        const removed = await ownerHandlers.DELETE(
          request("DELETE", { subscriptionId })
        );
        assert.equal(removed.status, 200);
        assert.equal(
          await PushSubscription.countDocuments({ _id: subscriptionId }),
          0
        );
      });
    } finally {
      try {
        if (mongoose.connection.readyState === 1) {
          await PushSubscription.deleteMany({
            endpoint: { $regex: `^${endpointPrefix}/` },
          });
        }
      } finally {
        await mongoose.disconnect();
      }
    }
  });
}

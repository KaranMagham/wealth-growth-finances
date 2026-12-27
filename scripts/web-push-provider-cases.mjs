import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import { EventEmitter } from "node:events";
import test from "node:test";

import { generateVAPIDKeys } from "web-push";

import {
  buildExpiredSubscriptionFilter,
} from "../src/lib/push-subscriptions/store.ts";
import {
  PushEndpointError,
  validatePushActionUrl,
  validatePushEndpoint,
} from "../src/lib/push-subscriptions/endpoint-security.ts";
import {
  createSecureHttpsTransport,
  PushTransportError,
} from "../src/lib/push-subscriptions/secure-https-transport.ts";
import {
  classifyPushResponse,
  createWebPushProvider,
  WebPushMessageError,
} from "../src/lib/push-subscriptions/web-push-provider.ts";
import {
  getVapidConfig,
  VapidConfigurationError,
} from "../src/lib/push-subscriptions/vapid-config.ts";

const USER_ID = "64b000000000000000000001";
const ENDPOINT_PREFIX = "https://fcm.googleapis.com/fcm/send/";
const vapidKeys = generateVAPIDKeys();
const validEnvironment = {
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapidKeys.publicKey,
  VAPID_PRIVATE_KEY: vapidKeys.privateKey,
  VAPID_SUBJECT: "mailto:push@example.com",
};

function dnsError(code) {
  return Object.assign(new Error("DNS test failure"), { code });
}

function resolverWith({ ipv4 = ["8.8.8.8"], ipv6Error = "ENODATA", ipv6 = [] } = {}) {
  let cancelled = false;
  return {
    resolver: {
      resolve4: async () => ipv4,
      resolve6: async () => {
        if (ipv6Error) {
          throw dnsError(ipv6Error);
        }
        return ipv6;
      },
      cancel: () => {
        cancelled = true;
      },
    },
    wasCancelled: () => cancelled,
  };
}

function validEndpointOptions(resolver) {
  return {
    createResolver: () => resolver,
    dnsTimeoutMs: 100,
  };
}

function makeSnapshot(index, endpoint = `${ENDPOINT_PREFIX}${index}`) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    id: String(index).padStart(24, "0"),
    userId: USER_ID,
    endpoint,
    keys: {
      p256dh: ecdh.getPublicKey(undefined, "uncompressed").toString("base64url"),
      auth: Buffer.alloc(16, index).toString("base64url"),
    },
    updatedAt: new Date("2026-12-27T00:00:00.000Z"),
  };
}

function makeValidatedEndpoint(endpoint) {
  return {
    endpoint,
    hostname: "fcm.googleapis.com",
    addresses: [{ address: "8.8.8.8", family: 4 }],
  };
}

function makeResponse(statusCode, headers = {}) {
  return { statusCode, headers };
}

function createFakeRequestFactory(responseSetup, onRequest = () => {}) {
  return (url, options, callback) => {
    onRequest(url, options);
    const request = new EventEmitter();
    request.destroy = (error) => {
      if (error) {
        request.emit("error", error);
      }
      return request;
    };
    request.end = () => {
      responseSetup?.(callback, request);
    };
    return request;
  };
}

function emitResponse(callback, { statusCode = 201, headers = {}, chunks = [] }) {
  const response = new EventEmitter();
  response.statusCode = statusCode;
  response.headers = headers;
  callback(response);
  for (const chunk of chunks) {
    response.emit("data", chunk);
  }
  response.emit("end");
}

function createTestProvider({
  subscriptions = [],
  responseForEndpoint = async () => makeResponse(201),
  deleteSubscription = async () => true,
  logger = () => {},
  getConfiguration = () => getVapidConfig(validEnvironment),
  concurrency = 2,
} = {}) {
  const deleted = [];
  const logged = [];
  const provider = createWebPushProvider({
    listSubscriptions: async (userId) => {
      assert.equal(userId, USER_ID);
      return subscriptions;
    },
    deleteExpiredSubscription: async (snapshot) => {
      deleted.push(snapshot);
      return deleteSubscription(snapshot);
    },
    validateEndpoint: async (endpoint) => makeValidatedEndpoint(endpoint),
    sendRequest: async (endpoint) => responseForEndpoint(endpoint),
    getVapidConfig: getConfiguration,
    log: (entry) => {
      logged.push(entry);
      logger(entry);
    },
    concurrency,
  });
  return { provider, deleted, logged };
}

test("VAPID configuration validates required values and a matching P-256 key pair", () => {
  assert.deepEqual(getVapidConfig(validEnvironment), {
    publicKey: vapidKeys.publicKey,
    privateKey: vapidKeys.privateKey,
    subject: "mailto:push@example.com",
  });

  assert.throws(
    () =>
      getVapidConfig({
        ...validEnvironment,
        VAPID_PRIVATE_KEY: "",
      }),
    (error) =>
      error instanceof VapidConfigurationError &&
      error.code === "missing_private_key"
  );
  assert.throws(
    () =>
      getVapidConfig({
        ...validEnvironment,
        VAPID_PRIVATE_KEY: generateVAPIDKeys().privateKey,
      }),
    (error) =>
      error instanceof VapidConfigurationError &&
      error.code === "invalid_key_material"
  );
  assert.throws(
    () =>
      getVapidConfig({
        ...validEnvironment,
        VAPID_SUBJECT: "https://user:password@example.com",
      }),
    (error) =>
      error instanceof VapidConfigurationError &&
      error.code === "invalid_subject"
  );
});

test("endpoint validation accepts approved HTTPS origins and resolves both families", async () => {
  const { resolver } = resolverWith({
    ipv4: ["8.8.8.8"],
    ipv6Error: null,
    ipv6: ["2001:4860:4860::8888"],
  });
  const endpoint = await validatePushEndpoint(
    `${ENDPOINT_PREFIX}subscription-token`,
    validEndpointOptions(resolver)
  );

  assert.equal(endpoint.hostname, "fcm.googleapis.com");
  assert.deepEqual(endpoint.addresses, [
    { address: "8.8.8.8", family: 4 },
    { address: "2001:4860:4860::8888", family: 6 },
  ]);
});

test("endpoint validation rejects unsafe URL forms and unapproved hostnames", async () => {
  const { resolver } = resolverWith();
  const options = validEndpointOptions(resolver);
  const invalidEndpoints = [
    "http://fcm.googleapis.com/fcm/send/token",
    "https://fcm.googleapis.com:8443/fcm/send/token",
    "https://user@fcm.googleapis.com/fcm/send/token",
    "https://@fcm.googleapis.com/fcm/send/token",
    "https://fcm.googleapis.com/fcm/send/token#fragment",
    "https://fcm.googleapis.com/fcm/send/token#",
    "https://127.0.0.1/fcm/send/token",
    "https://fcm.googleapis.com.attacker.example/fcm/send/token",
    "https://evilfcm.googleapis.com/fcm/send/token",
    "https://updates.push.services.mozilla.com./wpush/token",
    " https://fcm.googleapis.com/fcm/send/token",
    "https://fcm.googleapis.com\\fcm\\send\\token",
  ];

  for (const endpoint of invalidEndpoints) {
    await assert.rejects(
      validatePushEndpoint(endpoint, options),
      (error) => error instanceof PushEndpointError
    );
  }
});

test("endpoint validation rejects private, reserved, mixed, and mapped addresses", async () => {
  const blockedAddresses = [
    ["127.0.0.1"],
    ["10.0.0.1"],
    ["169.254.1.1"],
    ["100.64.0.1"],
    ["192.0.2.1"],
    ["::1"],
    ["fd00::1"],
    ["fe80::1"],
    ["::ffff:192.168.1.1"],
    ["8.8.8.8", "192.168.1.1"],
  ];

  for (const ipv4 of blockedAddresses) {
    const { resolver } = resolverWith({
      ipv4,
      ipv6Error: "ENODATA",
    });
    await assert.rejects(
      validatePushEndpoint(
        `${ENDPOINT_PREFIX}blocked`,
        validEndpointOptions(resolver)
      ),
      (error) =>
        error instanceof PushEndpointError &&
        error.code === "unsafe_dns_answer"
    );
  }
});

test("endpoint validation rejects missing DNS records and cancels DNS timeouts", async () => {
  const noRecords = resolverWith({
    ipv4: [],
    ipv6Error: "ENODATA",
  });
  await assert.rejects(
    validatePushEndpoint(
      `${ENDPOINT_PREFIX}missing`,
      validEndpointOptions(noRecords.resolver)
    ),
    (error) =>
      error instanceof PushEndpointError &&
      error.code === "dns_resolution_failed"
  );

  let cancelled = false;
  const resolver = {
    resolve4: () => new Promise(() => {}),
    resolve6: () => new Promise(() => {}),
    cancel: () => {
      cancelled = true;
    },
  };
  await assert.rejects(
    validatePushEndpoint(`${ENDPOINT_PREFIX}timeout`, {
      createResolver: () => resolver,
      dnsTimeoutMs: 5,
    }),
    (error) =>
      error instanceof PushEndpointError &&
      error.code === "dns_timeout"
  );
  assert.equal(cancelled, true);
});

test("endpoint validation rechecks DNS answers to catch rebinding", async () => {
  const answers = [
    resolverWith({ ipv4: ["8.8.8.8"] }).resolver,
    resolverWith({ ipv4: ["127.0.0.1"] }).resolver,
  ];
  const createResolver = () => answers.shift();
  const endpoint = `${ENDPOINT_PREFIX}rebind`;

  await validatePushEndpoint(endpoint, {
    createResolver,
    dnsTimeoutMs: 100,
  });
  await assert.rejects(
    validatePushEndpoint(endpoint, {
      createResolver,
      dnsTimeoutMs: 100,
    }),
    (error) =>
      error instanceof PushEndpointError &&
      error.code === "unsafe_dns_answer"
  );
});

test("action URLs must remain relative and same-origin", () => {
  assert.equal(validatePushActionUrl("/budgets?period=current"), "/budgets?period=current");
  assert.equal(validatePushActionUrl(undefined), undefined);

  for (const actionUrl of [
    "https://attacker.example/",
    "//attacker.example/",
    "/\\attacker.example/",
    "javascript:alert(1)",
  ]) {
    assert.throws(
      () => validatePushActionUrl(actionUrl),
      (error) =>
        error instanceof PushEndpointError &&
        error.code === "invalid_endpoint"
    );
  }
});

test("secure transport pins DNS and retains the endpoint hostname for TLS", async () => {
  let lookupResult;
  let capturedOptions;
  const transport = createSecureHttpsTransport({
    request: createFakeRequestFactory(
      (callback) => emitResponse(callback, { statusCode: 201 }),
      (_url, options) => {
        capturedOptions = options;
        options.lookup(
          "fcm.googleapis.com",
          { all: false },
          (error, address, family) => {
            lookupResult = { error, address, family };
          }
        );
      }
    ),
  });
  const endpoint = makeValidatedEndpoint(`${ENDPOINT_PREFIX}pinned`);
  const response = await transport.send(
    endpoint,
    {
      endpoint: endpoint.endpoint,
      method: "POST",
      headers: { Authorization: "VAPID test-token" },
      body: Buffer.from("encrypted payload"),
    },
    Date.now() + 1000
  );

  assert.equal(response.statusCode, 201);
  assert.equal(lookupResult.address, "8.8.8.8");
  assert.equal(lookupResult.family, 4);
  assert.equal(capturedOptions.servername, "fcm.googleapis.com");
  assert.equal(capturedOptions.rejectUnauthorized, true);
  assert.equal(capturedOptions.agent, false);
});

test("secure transport rejects redirect responses without following them", async () => {
  let requestCount = 0;
  const transport = createSecureHttpsTransport({
    request: createFakeRequestFactory(
      (callback) =>
        emitResponse(callback, {
          statusCode: 302,
          headers: { location: "http://127.0.0.1/" },
        }),
      () => {
        requestCount += 1;
      }
    ),
  });
  const endpoint = makeValidatedEndpoint(`${ENDPOINT_PREFIX}redirect`);
  const response = await transport.send(endpoint, {
    endpoint: endpoint.endpoint,
    method: "POST",
    headers: {},
    body: Buffer.from("payload"),
  });

  assert.equal(response.statusCode, 302);
  assert.equal(requestCount, 1);
  assert.equal(
    classifyPushResponse(response, Date.now()).reason,
    "redirect"
  );
});

test("secure transport enforces absolute request timeout and response size limits", async () => {
  const endpoint = makeValidatedEndpoint(`${ENDPOINT_PREFIX}limits`);
  const timeoutTransport = createSecureHttpsTransport({
    timeoutMs: 5,
    request: createFakeRequestFactory(),
  });
  await assert.rejects(
    timeoutTransport.send(
      endpoint,
      {
        endpoint: endpoint.endpoint,
        method: "POST",
        headers: {},
        body: Buffer.from("payload"),
      },
      Date.now() + 5
    ),
    (error) =>
      error instanceof PushTransportError &&
      error.code === "timeout"
  );

  const largeResponseTransport = createSecureHttpsTransport({
    maxResponseBytes: 4,
    request: createFakeRequestFactory((callback) =>
      emitResponse(callback, {
        statusCode: 201,
        chunks: [Buffer.from("oversized")],
      })
    ),
  });
  await assert.rejects(
    largeResponseTransport.send(endpoint, {
      endpoint: endpoint.endpoint,
      method: "POST",
      headers: {},
      body: Buffer.from("payload"),
    }),
    (error) =>
      error instanceof PushTransportError &&
      error.code === "response_too_large"
  );
});

test("HTTP responses map to accepted, expired, retryable, and rejected outcomes", () => {
  assert.deepEqual(
    classifyPushResponse(makeResponse(201), Date.now()),
    { status: "accepted", statusCode: 201 }
  );
  assert.deepEqual(
    classifyPushResponse(makeResponse(404), Date.now()),
    {
      status: "rejected",
      reason: "provider_rejected",
      statusCode: 404,
    }
  );
  assert.deepEqual(
    classifyPushResponse(makeResponse(410), Date.now()),
    { status: "expired", statusCode: 410 }
  );
  assert.deepEqual(
    classifyPushResponse(
      makeResponse(429, { "retry-after": "30" }),
      Date.now()
    ),
    {
      status: "retryable",
      reason: "rate_limited",
      statusCode: 429,
      retryAfterSeconds: 30,
    }
  );
  assert.deepEqual(
    classifyPushResponse(makeResponse(503), Date.now()),
    {
      status: "retryable",
      reason: "provider_unavailable",
      statusCode: 503,
    }
  );
  assert.deepEqual(
    classifyPushResponse(makeResponse(403), Date.now()),
    {
      status: "rejected",
      reason: "provider_rejected",
      statusCode: 403,
    }
  );
  assert.deepEqual(
    classifyPushResponse(makeResponse(600), Date.now()),
    { status: "rejected", reason: "invalid_response" }
  );
});

test("provider retains 404 subscriptions, expires 410 subscriptions, and reports partial success", async () => {
  const subscriptions = Array.from({ length: 5 }, (_, index) =>
    makeSnapshot(index + 1)
  );
  const responses = new Map([
    ["1", makeResponse(201)],
    ["2", makeResponse(404)],
    ["3", makeResponse(410)],
    ["4", makeResponse(429, { "retry-after": "15" })],
    ["5", makeResponse(503)],
  ]);
  let active = 0;
  let maximumActive = 0;
  const { provider, deleted, logged } = createTestProvider({
    subscriptions,
    concurrency: 99,
    responseForEndpoint: async (endpoint) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      const suffix = endpoint.endpoint.split("/").at(-1);
      return responses.get(suffix);
    },
  });

  const report = await provider.sendToUser(USER_ID, {
    title: "Spending update",
    body: "A significant expense was recorded.",
    actionUrl: "/transactions",
  });

  assert.equal(maximumActive, 4);
  assert.equal(report.attempted, 5);
  assert.equal(report.accepted, 1);
  assert.equal(report.expired, 1);
  assert.equal(report.retryable, 2);
  assert.equal(report.rejected, 1);
  assert.deepEqual(deleted, [subscriptions[2]]);
  assert.deepEqual(report.outcomes[1], {
    status: "rejected",
    reason: "provider_rejected",
    statusCode: 404,
  });
  assert.deepEqual(report.outcomes[2], {
    status: "expired",
    statusCode: 410,
    cleanup: "removed",
  });
  assert.ok(logged.every((entry) => !("endpoint" in entry)));
  assert.equal(
    JSON.stringify(report).includes(subscriptions[0].endpoint),
    false
  );
});

test("provider makes no delivery attempt when the user has no registered subscriptions", async () => {
  let sendCount = 0;
  const { provider } = createTestProvider({
    subscriptions: [],
    responseForEndpoint: async () => {
      sendCount += 1;
      return makeResponse(201);
    },
  });

  const report = await provider.sendToUser(USER_ID, {
    title: "Wealth Growth",
    body: "A significant expense was recorded. Open Wealth Growth to review it.",
    actionUrl: "/transactions",
  });

  assert.deepEqual(report, {
    attempted: 0,
    accepted: 0,
    expired: 0,
    retryable: 0,
    rejected: 0,
    outcomes: [],
  });
  assert.equal(sendCount, 0);
});

test("provider rejects configuration errors and does not send", async () => {
  let sendCount = 0;
  const { provider } = createTestProvider({
    subscriptions: [makeSnapshot(1)],
    responseForEndpoint: async () => {
      sendCount += 1;
      return makeResponse(201);
    },
    getConfiguration: () => {
      throw new VapidConfigurationError("missing_private_key");
    },
  });

  const report = await provider.sendToUser(USER_ID, {
    title: "Budget alert",
    body: "One of your budgets needs attention.",
  });

  assert.equal(sendCount, 0);
  assert.deepEqual(report.outcomes, [
    { status: "rejected", reason: "configuration" },
  ]);
});

test("provider outcomes and logs do not contain endpoints or message content", async () => {
  const secretEndpoint = `${ENDPOINT_PREFIX}opaque-secret-endpoint`;
  const secretMessage = "PRIVATE-MERCHANT-AND-AMOUNT-SENTINEL";
  const { provider, logged } = createTestProvider({
    subscriptions: [makeSnapshot(1, secretEndpoint)],
    responseForEndpoint: async () => makeResponse(503),
  });
  const report = await provider.sendToUser(USER_ID, {
    title: "Sensitive title sentinel",
    body: secretMessage,
  });
  const output = JSON.stringify({ report, logged });

  assert.equal(output.includes(secretEndpoint), false);
  assert.equal(output.includes(secretMessage), false);
  assert.equal(output.includes("Sensitive title sentinel"), false);
  assert.equal(output.includes(vapidKeys.privateKey), false);
});

test("expired cleanup failures are logged without leaking endpoint or error text", async () => {
  const secretEndpoint = `${ENDPOINT_PREFIX}cleanup-secret`;
  const { provider, logged } = createTestProvider({
    subscriptions: [makeSnapshot(1, secretEndpoint)],
    responseForEndpoint: async () => makeResponse(410),
    deleteSubscription: async () => {
      throw new Error(`cleanup failed for ${secretEndpoint}`);
    },
  });
  const report = await provider.sendToUser(USER_ID, {
    title: "Budget alert",
    body: "One of your budgets needs attention.",
  });

  assert.deepEqual(report.outcomes, [
    { status: "expired", statusCode: 410, cleanup: "failed" },
  ]);
  assert.deepEqual(logged, [
    {
      status: "expired",
      reason: "cleanup_failed",
      statusCode: 410,
    },
  ]);
  assert.equal(JSON.stringify(logged).includes(secretEndpoint), false);
});

test("provider rejects metadata and unsafe action URLs", async () => {
  const { provider } = createTestProvider();
  await assert.rejects(
    provider.sendToUser(USER_ID, {
      title: "Budget alert",
      body: "Review your budget.",
      metadata: { balance: 1000 },
    }),
    (error) => error instanceof WebPushMessageError
  );
  await assert.rejects(
    provider.sendToUser(USER_ID, {
      title: "Budget alert",
      body: "Review your budget.",
      actionUrl: "//attacker.example",
    }),
    (error) => error instanceof WebPushMessageError
  );
});

test("expired-subscription cleanup filter matches the exact stored snapshot", () => {
  const snapshot = makeSnapshot(8);
  const filter = buildExpiredSubscriptionFilter(snapshot);

  assert.equal(filter._id.toString(), snapshot.id);
  assert.equal(filter.userId.toString(), snapshot.userId);
  assert.equal(filter.endpoint, snapshot.endpoint);
  assert.equal(filter["keys.p256dh"], snapshot.keys.p256dh);
  assert.equal(filter["keys.auth"], snapshot.keys.auth);
  assert.equal(filter.updatedAt, snapshot.updatedAt);
});

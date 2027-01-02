"use client";

import { useEffect, useState } from "react";

type Availability = "checking" | "ready" | "unsupported";

const vapidPublicKey =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getResponseMessage(value: unknown): string | null {
  if (
    isRecord(value) &&
    typeof value.message === "string"
  ) {
    return value.message;
  }
  return null;
}

function toApplicationServerKey(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(
    base64.length + ((4 - (base64.length % 4)) % 4),
    "="
  );
  const decoded = window.atob(padded);
  const key = new ArrayBuffer(decoded.length);
  const bytes = new Uint8Array(key);

  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }

  return key;
}

function toSubscriptionPayload(subscription: PushSubscription) {
  const serialized = subscription.toJSON();
  if (
    typeof serialized.endpoint !== "string" ||
    !serialized.keys?.p256dh ||
    !serialized.keys.auth
  ) {
    throw new Error("The browser returned an invalid push subscription.");
  }

  return {
    endpoint: serialized.endpoint,
    keys: {
      p256dh: serialized.keys.p256dh,
      auth: serialized.keys.auth,
    },
    expirationTime:
      subscription.expirationTime !== null &&
      subscription.expirationTime <= Date.now()
        ? null
        : subscription.expirationTime,
  };
}

async function readApiResponse(
  response: Response,
  fallbackMessage: string
): Promise<unknown> {
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error(fallbackMessage);
  }

  if (!response.ok) {
    throw new Error(getResponseMessage(result) ?? fallbackMessage);
  }

  return result;
}

async function registerSubscription(
  subscription: PushSubscription
): Promise<string> {
  const response = await fetch("/api/push-subscriptions", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(toSubscriptionPayload(subscription)),
  });
  const result = await readApiResponse(
    response,
    "Unable to register this browser for push notifications."
  );

  if (
    !isRecord(result) ||
    typeof result.subscriptionId !== "string"
  ) {
    throw new Error("The subscription API returned an invalid response.");
  }

  return result.subscriptionId;
}

async function removeRegisteredSubscription(
  subscriptionId: string
): Promise<void> {
  const response = await fetch("/api/push-subscriptions", {
    method: "DELETE",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscriptionId }),
  });
  await readApiResponse(
    response,
    "Unable to remove this browser subscription."
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function BrowserPushSettings() {
  const [availability, setAvailability] =
    useState<Availability>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    "Checking browser notification support..."
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function checkSupport() {
      if (
        !window.isSecureContext ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (!cancelled) {
          setAvailability("unsupported");
          setStatusMessage(
            "Browser push requires a supported browser and a secure HTTPS connection."
          );
        }
        return;
      }

      try {
        await navigator.serviceWorker.register("/service-worker.js");
        const registration = await navigator.serviceWorker.ready;
        const subscription =
          await registration.pushManager.getSubscription();

        if (cancelled) {
          return;
        }

        setAvailability("ready");
        setSubscribed(subscription !== null);
        setStatusMessage(
          subscription
            ? "Browser notifications are enabled on this device."
            : Notification.permission === "denied"
              ? "Notifications are blocked in this browser. Change site permissions to enable them."
              : "Browser notifications are currently off on this device."
        );
      } catch {
        if (!cancelled) {
          setAvailability("unsupported");
          setStatusMessage(
            "The browser service worker could not be registered."
          );
        }
      }
    }

    void checkSupport();
    return () => {
      cancelled = true;
    };
  }, []);

  async function enableBrowserPush() {
    if (!vapidPublicKey) {
      throw new Error(
        "Browser push is not configured for this deployment."
      );
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setStatusMessage(
        permission === "denied"
          ? "Notifications are blocked in this browser. Change site permissions to enable them."
          : "Notification permission was not granted."
      );
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription =
      await registration.pushManager.getSubscription();
    if (
      subscription?.expirationTime !== null &&
      subscription?.expirationTime !== undefined &&
      subscription.expirationTime <= Date.now()
    ) {
      await subscription.unsubscribe();
      subscription = null;
    }
    const createdHere = subscription === null;

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toApplicationServerKey(vapidPublicKey),
      });
    }

    try {
      await registerSubscription(subscription);
    } catch (registrationError: unknown) {
      if (createdHere) {
        try {
          await subscription.unsubscribe();
        } catch {
          throw new Error(
            `${errorMessage(
              registrationError,
              "Unable to register this browser for push notifications."
            )} The new browser subscription could not be cleaned up.`
          );
        }
      }
      throw registrationError;
    }

    setSubscribed(true);
    setStatusMessage(
      "Browser notifications are enabled on this device."
    );
  }

  async function disableBrowserPush() {
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      setSubscribed(false);
      setStatusMessage(
        "Browser notifications are already off on this device."
      );
      return;
    }

    const subscriptionId =
      await registerSubscription(subscription);
    await removeRegisteredSubscription(subscriptionId);
    await subscription.unsubscribe();

    setSubscribed(false);
    setStatusMessage(
      "Browser notifications are disabled on this device."
    );
  }

  async function toggleBrowserPush() {
    setBusy(true);
    setError(null);

    try {
      if (subscribed) {
        await disableBrowserPush();
      } else {
        await enableBrowserPush();
      }
    } catch (error: unknown) {
      setError(
        errorMessage(
          error,
          "Unable to update browser notification settings."
        )
      );
    } finally {
      setBusy(false);
    }
  }

  const actionDisabled =
    busy ||
    availability !== "ready" ||
    (!subscribed && !vapidPublicKey);

  return (
    <section
      aria-labelledby="browser-push-heading"
      className="mt-8 rounded-2xl border border-[#334155] bg-[#111827] p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="browser-push-heading"
            className="text-lg font-semibold text-[#F8FAFC]"
          >
            Browser notifications
          </h2>
          <p
            className="mt-1 text-sm text-[#94A3B8]"
            aria-live="polite"
          >
            {statusMessage}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Category alerts also require the Desktop preference to be enabled.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void toggleBrowserPush()}
          disabled={actionDisabled}
          className="rounded-xl border border-[#10B981]/40 bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#0F172A] transition hover:bg-[#0DA271] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? "Updating..."
            : subscribed
              ? "Disable on this device"
              : "Enable on this device"}
        </button>
      </div>

      {!vapidPublicKey && !subscribed && (
        <p className="mt-3 text-sm text-amber-300">
          Browser push is not configured for this deployment.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-red-950 p-3 text-sm text-red-300"
        >
          {error}
        </p>
      )}
    </section>
  );
}

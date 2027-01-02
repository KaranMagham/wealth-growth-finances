const FALLBACK_ACTION_URL = "/notifications";

function getSameOriginActionUrl(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return new URL(FALLBACK_ACTION_URL, self.location.origin).href;
  }

  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) {
      return new URL(FALLBACK_ACTION_URL, self.location.origin).href;
    }
    return url.href;
  } catch {
    return new URL(FALLBACK_ACTION_URL, self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    typeof payload.title !== "string" ||
    payload.title.trim().length === 0 ||
    typeof payload.body !== "string" ||
    payload.body.trim().length === 0
  ) {
    return;
  }

  const title = payload.title.trim().slice(0, 100);
  const body = payload.body.trim().slice(0, 400);
  const actionUrl = getSameOriginActionUrl(payload.actionUrl);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/favicon-circle.png",
      badge: "/favicon-circle.png",
      data: { actionUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  const actionUrl = getSameOriginActionUrl(
    event.notification.data?.actionUrl
  );
  event.notification.close();

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const sameOriginClient = clients.find(
        (client) => new URL(client.url).origin === self.location.origin
      );

      if (sameOriginClient) {
        await sameOriginClient.navigate(actionUrl);
        await sameOriginClient.focus();
        return;
      }

      await self.clients.openWindow(actionUrl);
    })()
  );
});

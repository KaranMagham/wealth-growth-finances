# 5. API Documentation

## 5.1 Conventions

Unless an endpoint is explicitly public, route handlers authenticate with Better Auth and return `401` when no session exists.

Typical JSON responses:

```json
{ "success": true, "message": "Operation completed" }
```

Error responses use:

```json
{ "success": false, "message": "Human-readable error" }
```

Admin routes additionally return `403` when the authenticated user is not the configured administrator.

## 5.2 Authentication

| Method | Route | Purpose |
|---|---|---|
| `*` | `/api/auth/[...all]` | Better Auth handlers |
| `POST` | `/api/register` | Create a credentials account |
| `POST` | `/api/login` | Start a credentials session |
| `POST` | `/api/logout` | End a session |
| `POST` | `/api/auth/google` | Start Google sign-in |
| `POST` | `/api/auth/github` | Start GitHub sign-in |
| `POST` | `/api/forgot-password` | Request reset email |
| `POST` | `/api/reset-password` | Complete password reset |
| `GET` | `/api/session` | Retrieve session information |

## 5.3 Transactions and Budgets

| Method | Route | Purpose |
|---|---|---|
| `GET`, `POST` | `/api/transactions` | List/create transactions |
| `GET`, `PATCH`, `DELETE` | `/api/transactions/[id]` | Read/update/delete a transaction |
| `POST` | `/api/transactions/scan` | Extract transaction data from a receipt image |
| `GET`, `POST` | `/api/budgets` | List/create budgets |
| `DELETE` | `/api/budgets/[id]` | Delete a budget |

## 5.4 Goals

| Method | Route | Purpose |
|---|---|---|
| `GET`, `POST` | `/api/goals` | List/create goals |
| `DELETE` | `/api/goals/[id]` | Delete a goal |
| `POST` | `/api/goals/[id]/contribute` | Add a contribution |
| `GET` | `/api/goals/[id]/contributions` | Get contribution history |

## 5.5 Investments and Market Data

| Method | Route | Purpose |
|---|---|---|
| `GET`, `POST` | `/api/investments` | List/create investments |
| `PATCH`, `DELETE` | `/api/investments/[id]` | Update/delete an investment |
| `GET`, `POST` | `/api/investments/[id]/transactions` | Read/add buy/sell history |
| `GET` | `/api/investments/[id]/details` | Read investment details |
| `POST` | `/api/investments/[id]/refresh-price` | Refresh one holding |
| `POST` | `/api/investments/refresh-all` | Refresh all supported holdings |
| `GET` | `/api/investments/summary` | Portfolio summary |
| `GET` | `/api/investments/allocation` | Allocation data |
| `GET` | `/api/market/stocks/quote` | Stock quote |
| `GET` | `/api/market/mutual-funds/quote` | Mutual-fund quote |
| `GET` | `/api/market/crypto/quote` | Crypto quote |
| `GET` | `/api/market/gold/quote` | Gold quote |

## 5.6 Analytics and Reports

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/analysis` | Aggregate analysis for a period |
| `GET` | `/api/analysis/report` | Generate or download a report |

The analysis route accepts `period`, `from`, and `to` query parameters.

## 5.7 Notifications and Settings

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/notifications` | List notifications |
| `PATCH` | `/api/notifications/[id]/read` | Mark one notification read |
| `PATCH` | `/api/notifications/read-all` | Mark all notifications read |
| `GET`, `PUT` | `/api/notification-preferences` | Manage preferences |
| `GET`, `PATCH` | `/api/notifications/preferences` | Alternate preference route |
| `GET`, `PUT` | `/api/settings` | Read/update settings |

### Browser push subscriptions

`POST /api/push-subscriptions` registers or updates a device subscription for
the authenticated user. It accepts an HTTPS `endpoint`, Web Push `keys`
(`p256dh` and `auth` as base64url strings), optional `deviceInfo`, and an
optional `expirationTime` in Unix milliseconds. The server derives ownership
from the session; clients must not send `userId`.

Successful registration returns `{ "success": true, "subscriptionId": "..." }`.
Registering the same endpoint for the same user updates that subscription.
An endpoint already owned by another user returns `409`.

`DELETE /api/push-subscriptions` accepts
`{ "subscriptionId": "..." }` and removes only a subscription owned by the
authenticated user. A missing or other-user subscription returns `404`.
Neither endpoint returns subscription encryption keys or the push endpoint.

The authenticated `/notification-preferences` page registers
`/service-worker.js`, requests browser permission after an explicit user action,
and uses these endpoints to enable or remove the current browser subscription.

## 5.8 AI Assistant

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/wealth-assistant/ask` | Ask a question |
| `GET` | `/api/wealth-assistant/context` | Retrieve the assistant context |
| `POST`, `GET` | `/api/wealth-assistant/conversation` | Create/list active conversations |
| `GET` | `/api/wealth-assistant/conversations` | List saved conversations |
| `POST` | `/api/wealth-assistant/conversation/[id]/save` | Save a conversation |
| `DELETE` | `/api/wealth-assistant/conversation/[id]` | Delete a conversation |

## 5.9 Cron and Presence

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/cron/weekly-summary` | Generate weekly summary notifications |
| `GET` | `/api/cron/monthly-summary` | Generate monthly summary notifications |
| `POST` | `/api/presence/heartbeat` | Update presence |

Cron routes require `CRON_API_KEY` as the configured authorization mechanism.

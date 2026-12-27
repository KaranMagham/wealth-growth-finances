# 6. Authentication and Security

## 6.1 Authentication Stack

Better Auth is configured in `src/lib/auth.ts` with:

- Email/password authentication
- Two-factor support
- MongoDB adapter
- Optional Google provider
- Optional GitHub provider
- Password reset email callback

The application should set `BETTER_AUTH_URL` to the exact public origin in deployed environments.

## 6.2 Password Reset

`/api/forgot-password` asks Better Auth to send a reset callback. SMTP delivery uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`.

If SMTP variables are incomplete, the application logs a server-side warning and skips sending instead of exposing credentials.

## 6.3 Session Enforcement

Protected pages and APIs rely on the session returned by Better Auth. An authenticated request is subject to both:

- Session validity
- Resource ownership where `userId` is stored

Routes must not trust a user ID supplied by the browser for financial records.

## 6.4 Administrator Authorization

`requireAdmin` returns:

- `401` if no session exists
- `403` if `ADMIN_USER_ID` is missing or differs from `session.user.id`
- Authorized only if the IDs match exactly

`ADMIN_USER_ID` is a Better Auth/MongoDB user ID, not an email address.

## 6.5 Environment Secret Handling

Server secrets include MongoDB credentials, auth secrets, OAuth secrets, Gemini keys, SMTP credentials, Novu credentials, market data keys, and cron keys.

Only values prefixed with `NEXT_PUBLIC_` should be considered browser-visible. The Novu application identifier is public, while the Novu API key must remain server-side.

## 6.6 Input Validation

API handlers validate or normalize:

- Required text fields
- Numeric ranges
- Transaction enums
- Month/year ranges
- Dates
- Goal target/current amounts
- Investment quantity and price fields

## 6.7 Database and Cross-User Isolation

Mongoose queries use the authenticated ID. For example, transaction, budget, goal, investment, notification, setting, and assistant queries are scoped to `userId`.

Admin routes are the explicit exception and are protected separately.

## 6.8 Browser Push Subscriptions

Push subscription registration and removal require a Better Auth session.
Ownership is derived only from `session.user.id`; request bodies cannot select
an owner. The endpoint has a global unique index so one browser endpoint cannot
be transferred between accounts, and removal queries both the subscription ID
and authenticated user ID. Payloads validate HTTPS endpoints, encryption keys,
and bounded device metadata. Subscription endpoints and encryption keys must
not be written to application logs or returned to clients.

## 6.9 Security Limitations

- AI responses are not a substitute for professional financial advice.
- The application does not currently add a dedicated audit trail to every successful API mutation.
- Secrets and deployment settings must be reviewed before public deployment.
- Cron routes require an authorization key and should use a cryptographically random value.

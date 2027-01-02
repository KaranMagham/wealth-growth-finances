# 10. Deployment Guide

## 10.1 Prerequisites

- Node.js compatible with Next.js 16
- npm
- MongoDB or MongoDB Atlas
- A Next.js-compatible hosting provider
- Optional: Gemini, Novu, SMTP, OAuth, and market-data credentials

## 10.2 Install

```bash
npm install
npm run build
npm start
```

For local development:

```bash
npm run dev
```

## 10.3 Required Environment Variables

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `BETTER_AUTH_URL` | Public application URL |
| `BETTER_AUTH_SECRET` | Better Auth signing secret |
| `ADMIN_USER_ID` | Exact session user ID of the administrator |

## 10.4 Optional Environment Variables

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_SCANNER_MODEL` | Gemini assistant and receipt scanning |
| `AI_ENABLED`, `AI_ENABLE_WEB_SEARCH` | AI feature flags |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Password reset email |
| `NOVU_API_KEY`, `NOVU_NOTIFICATION_WORKFLOW_ID`, `NOVU_API_URL` | Email notifications |
| `NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER` | Browser notification inbox |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Browser push delivery |
| `MARKET_DATA_API_KEY`, `GOLD_PRICE_API_URL` | Market and gold data |
| `CRON_API_KEY` | Scheduled summary authorization |
| `NEXT_PUBLIC_APP_URL` | Public URL used by notifications/layout |

## 10.5 MongoDB Atlas

1. Create a database user and connection string.
2. Set `MONGODB_URI` as a server-side environment variable.
3. Allow the deployment provider's outbound IP range or configure Atlas networking for serverless access.
4. Verify that Better Auth can create its collections.

## 10.6 Admin Configuration

After creating the account that should administer the system:

1. Retrieve that user's MongoDB `_id` or Better Auth session `user.id`.
2. Set `ADMIN_USER_ID` to that exact ID.
3. Redeploy.
4. Sign in and verify `/admin`.

Do not configure `ADMIN_USER_ID` with the user's email.

## 10.7 Cron Setup

Configure an external scheduler to call:

- `/api/cron/weekly-summary`
- `/api/cron/monthly-summary`

Send the configured `CRON_API_KEY` in the authorization mechanism implemented by those routes. Use HTTPS and a random key.

## 10.8 Post-Deployment Checks

- Registration and login
- Session persistence
- MongoDB writes
- Password reset email
- AI mode with and without Gemini
- Notification preferences
- Market refresh
- PDF report
- Admin route
- Cron routes

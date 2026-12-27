# 3. System Architecture

## 3.1 Architecture Pattern

Wealth Growth uses a modular monolith built on Next.js App Router. Server-rendered pages, client components, server route handlers, Mongoose models, and domain helpers share one application deployment.

```text
Browser
  |
  | HTTP / navigation / server actions
  v
Next.js App Router
  +-- Pages and layouts
  +-- API route handlers
  +-- Better Auth routes
  |
  +-- Authentication helpers
  +-- Domain services
  +-- Analysis helpers
  +-- Notification providers
  +-- Gemini integration
  |
  v
MongoDB / Mongoose
```

## 3.2 Request Flow

1. The browser requests a page or API endpoint.
2. Better Auth validates an existing session or credentials.
3. The route obtains the authenticated user ID.
4. Mongoose connects through `src/lib/mongodb.ts`.
5. A model query or mutation is restricted by `userId`.
6. Domain services create activity logs or notifications when relevant.
7. The route returns JSON or a page/redirect.

## 3.3 Major Source Areas

| Area | Responsibility |
|---|---|
| `src/app/` | Public/authenticated pages and `/api` route handlers |
| `src/components/layout/` | Navigation, authenticated shell, footer |
| `src/components/wealth-assistant/` | Floating assistant UI |
| `src/components/notifications/` | Notification bell and Novu inbox |
| `src/lib/auth.ts` | Better Auth configuration |
| `src/lib/mongodb.ts` | Mongoose connection caching |
| `src/lib/analysis/` | Period resolution and financial aggregation |
| `src/lib/wealth-assistant/` | Intent detection, context, affordability, and Gemini calls |
| `src/lib/notifications/` | Channel selection and external delivery |
| `src/models/` | MongoDB schemas and indexes |

## 3.4 Authentication Boundary

Most `/api/*` routes call Better Auth session helpers directly or use `getAuthenticatedUserId`. The admin boundary is centralized in `requireAdmin`, which requires a session and compares `session.user.id` with `ADMIN_USER_ID`.

## 3.5 Data and Integration Boundaries

- **MongoDB:** primary application persistence.
- **Gemini:** optional AI text generation and receipt analysis.
- **Market providers:** stock, mutual-fund, crypto, and gold price routes.
- **Novu:** optional email notification delivery.
- **Web Push:** optional browser notification delivery to registered devices.
- **SMTP:** password-reset email delivery.

## 3.6 Deployment Shape

The application is deployable to a Next.js hosting platform with serverless route support. MongoDB must allow connections from the deployed runtime. Cron routes require `CRON_API_KEY` to authorize scheduled callers.

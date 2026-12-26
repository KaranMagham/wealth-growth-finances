# 1. Project Overview

## 1.1 Product Summary

**Wealth Growth Finance** is a full-stack personal finance platform for recording financial activity, planning budgets and goals, tracking investments, analysing trends, receiving notifications, and asking the AI wealth assistant context-aware questions.

The application is an academic and practical portfolio project built around a single authenticated user experience. Its primary purpose is to help a user move from scattered records to a consolidated view of income, expenditure, budgets, savings, goals, and investments.

## 1.2 Primary Users

- **Registered user:** manages personal transactions, budgets, goals, investments, profile settings, and notifications.
- **Administrator:** accesses cross-user operational views and audit information through the protected `/admin` area.
- **System/scheduled job:** invokes protected cron routes for recurring summary notifications.

## 1.3 Current Product Modules

| Module | Implementation |
|---|---|
| Authentication | Better Auth with credentials and optional Google/GitHub providers |
| Dashboard | Financial summary, recent activity, presence, and notification entry points |
| Transactions | Income and expense records, filtering, editing, deletion, and receipt scanning |
| Budgets | Monthly category limits and budget usage |
| Goals | Target amounts, progress, contributions, and target dates |
| Investments | Stocks, mutual funds, ETF, bonds, fixed deposits, crypto, gold, and other assets |
| Analytics | Period selection, charts, trends, allocation, and PDF reporting |
| Notifications | In-app, desktop, and email preference-aware delivery |
| AI Assistant | Local financial analysis with optional Gemini-generated responses |
| Admin Console | User, goal, investment, notification, audit, activity, and system views |

## 1.4 Project Goals

1. Centralize personal financial records.
2. Make recurring income, spending, and savings patterns visible.
3. Provide practical budget and goal tracking.
4. Support multiple investment types and market-data refreshes.
5. Use the user's own recorded data to answer finance questions.
6. Provide operational security controls for administrative access.

## 1.5 Technology Profile

- Next.js 16 App Router
- React 19
- TypeScript 5
- Tailwind CSS 4
- MongoDB and Mongoose
- Better Auth
- Gemini via `@google/genai`
- Recharts
- PDFKit
- Novu
- Nodemailer

## 1.6 Repository Scope

Most application code is under `src/`:

- `src/app/` contains pages and route handlers.
- `src/components/` contains reusable layout and assistant components.
- `src/lib/` contains authentication, database, analysis, notification, and AI logic.
- `src/models/` contains Mongoose schemas.
- `src/constants/` contains shared enum-like lists.
- `scripts/` contains focused behavioral test scripts.

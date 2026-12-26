# 2. Requirements Specification

## 2.1 Functional Requirements

### FR-01 Authentication
- Users can register and log in with email/password.
- Google and GitHub login are available when corresponding credentials are configured.
- Password-reset links are sent through SMTP.
- Two-factor support is enabled in Better Auth configuration.
- Protected pages and APIs reject unauthenticated requests.

### FR-02 Transactions
- Users can create income or expense transactions.
- A transaction includes type, amount, category, description, payment method, and date.
- Users can list, filter, edit, and delete their own transactions.
- Large-expense, payment, and low-balance events can create notifications.

### FR-03 Budgets
- Users can set one limit per category, month, and year.
- Budget usage is calculated from matching expense transactions.
- Duplicate budget combinations are prevented.
- Budgets can be removed.

### FR-04 Goals
- Users can create a named goal with target amount, starting amount, and target date.
- Users can contribute toward a goal and view contribution history.
- Normal contributions increase the goal total; historical contributions do not double-count.
- Contributions cannot exceed the remaining target.

### FR-05 Investments
- Users can record stocks, mutual funds, ETFs, bonds, fixed deposits, crypto, gold, and other holdings.
- Holdings store quantity, buy price, current price, invested amount, value, profit/loss, and purchase date.
- Supported market routes refresh individual or portfolio prices.
- Investment buy/sell history is tracked separately.

### FR-06 Analytics
- Users can analyse a month, quarter, year, or custom date range.
- Analytics includes income, expenses, savings, budget usage, goal progress, and investment distribution.
- Reports can be downloaded as PDF.

### FR-07 Notifications
- Notifications support in-app, desktop, and email delivery preferences.
- Each notification category can have independent channel settings.
- Notifications can be marked read individually or in bulk.
- Notification delivery failures are stored for diagnosis.

### FR-08 Wealth Assistant
- The assistant uses the authenticated user's financial context.
- It can answer spending, income, savings, budget, goal, investment, and affordability questions.
- Gemini is optional; local logic remains available when AI is disabled or unconfigured.
- Conversations, messages, and save state are persisted per user.

### FR-09 Administration
- Administrative API and UI access require `ADMIN_USER_ID` to match the authenticated session user ID.
- Administrators can inspect users, activities, goals, contributions, investments, notifications, errors, audit logs, and assistant usage.

## 2.2 Non-Functional Requirements

- Financial records must be isolated by authenticated `userId`.
- API responses should use explicit HTTP status codes and JSON error messages.
- MongoDB access should reuse cached connections during hot reload.
- Sensitive credentials must remain server-side.
- Password reset and external notification configuration must fail safely when absent.
- UI should be responsive and usable on desktop and mobile.
- Financial calculations must reject invalid, negative, or non-finite values where applicable.

## 2.3 Out of Scope for the Current Release

- Direct bank-account aggregation
- Automated transaction imports from every provider
- Real-time trading or order execution
- Certified financial advice
- Tax filing or legal bookkeeping
- Multi-currency accounting

# 7. Module Documentation

## 7.1 Dashboard

The dashboard combines the user's financial summary, recent activity, notification state, and presence heartbeat. It should present net savings and activity from the user's persisted records rather than sample data.

Main route: `/dashboard`

## 7.2 Transactions

The transaction page supports:

- Income and expense entry
- Category and payment-method selection
- Search and filtering
- Editing and deleting records
- Optional receipt scanning

Receipt scanning sends an image to a server route that uses Gemini when configured.

Main route: `/transactions`

## 7.3 Budgets

A budget belongs to one user, category, month, and year. The compound unique index prevents duplicate category budgets for the same period.

Budget pages calculate usage from expense transactions in the selected month.

Main route: `/budgets`

## 7.4 Goals

Goals support an initial amount and contributions. Normal contributions increase `currentAmount`; historical contributions are imported entries whose amounts were already included elsewhere.

The goal contribution API rejects unauthorized access and over-target contributions.

Main route: `/goals`

## 7.5 Investments

The implementation supports these types:

- Stocks
- Mutual Funds
- ETF
- Bonds
- Fixed Deposit
- Crypto
- Gold
- Other

Type-specific fields cover symbols, mutual-fund scheme codes, crypto IDs, gold purity, and bond details.

Buy/sell transactions update quantity and weighted valuation fields and remain available as history.

Main route: `/investments`

## 7.6 Analytics

Analytics can use predefined periods or custom date boundaries. It aggregates:

- Income and expenses
- Savings
- Expense breakdown
- Budget use
- Investment distribution
- Goal progress
- Trend data

The report route produces a PDF-oriented response.

Main route: `/analysis`

## 7.7 Notifications

Notifications are grouped by category and severity. Channel selection checks the global enabled flag and per-category in-app, desktop, and email preferences.

In-app notifications and their history are stored in MongoDB. Email delivery uses
Novu, while the desktop preference sends privacy-safe browser push notifications
to registered devices. Push payloads use fixed category copy and relative
same-origin destinations; they do not include notification metadata or financial
details. The low-balance producer is not sent through browser push pending review
of its financial calculation.

Browser push requires VAPID configuration and at least one registered device.
The `/notification-preferences` page registers the root service worker and
supports enabling or disabling push for the current browser. Permission is
requested only after the user selects the enable action.

Main routes: `/notifications`, `/notification-preferences`, `/settings/notifications`

## 7.8 Profile and Settings

The profile module supports profile image and account settings. General settings and notification preferences are persisted separately.

Main routes: `/profile`, `/settings`

## 7.9 Admin Console

The admin console is exposed under `/admin` and contains:

- Overview/dashboard
- Users
- Financial activity
- Goals
- Contributions
- Investments
- Notifications
- Assistant activity
- Audit logs
- Errors
- Analytics
- System status

# 4. Database Design

## 4.1 Database

The application uses MongoDB through Mongoose. `MONGODB_URI` identifies the deployment database. Better Auth also creates and manages its own authentication collections in the same database.

## 4.2 Core Collections

| Model | Key fields | Purpose |
|---|---|---|
| `User` | `fullname`, `email`, `password`, `provider`, `emailVerified` | Application profile |
| `Transaction` | `userId`, `type`, `amount`, `category`, `paymentMethod`, `date` | Income and expenses |
| `Budget` | `userId`, `category`, `limit`, `month`, `year` | Monthly category limits |
| `Goal` | `userId`, `name`, `targetAmount`, `currentAmount`, `targetDate`, `completed` | Savings goals |
| `Contribution` | `goalId`, `userId`, `amount`, `isHistorical`, `includedInGoalTotal` | Goal contribution history |
| `Investment` | `userId`, `name`, `type`, `quantity`, `averageBuyPrice`, `currentPrice`, value/profit fields | Current holdings |
| `InvestmentTransaction` | `userId`, `investmentId`, `type`, `quantity`, `price`, `amount`, `date` | Buy/sell history |
| `Notification` | `userId`, `category`, `severity`, `title`, `channels`, `isRead` | User notifications |
| `NotificationPreference` | `userId`, category/channel switches | Notification settings |
| `NotificationLog` | delivery status and provider details | Delivery audit |
| `ActivityLog` | `userId`, `sessionId`, `action`, `timestamp` | User activity |
| `AdminAuditLog` | `adminId`, `action`, `targetType`, `result` | Administrative audit trail |
| `UserPresence` | user and heartbeat data | Online/presence state |
| `UserSettings` | user preferences | Application settings |
| `WealthAssistantConversation` | `userId`, `title`, `status`, `saveStatus` | Assistant conversations |
| `WealthAssistantMessage` | `conversationId`, `userId`, `role`, `content` | Assistant messages |

## 4.3 Ownership Rules

User-owned records carry `userId`. Queries must include the authenticated user ID; route handlers should never accept a user ID that overrides the session identity.

## 4.4 Important Constraints

- Transactions: type is `Income` or `Expense`; amount is greater than zero.
- Budgets: category and month/year combination is unique for a user.
- Goals: target amount is positive and current amount cannot exceed target on creation.
- Contributions: normal contributions can only raise the goal to its target.
- Investments: quantity and prices must be valid numbers; the type is constrained.
- Investment transactions: type is `BUY` or `SELL`.

## 4.5 Index Strategy

Frequently queried fields are indexed by Mongoose definitions:

- `userId` on financial records
- Budget compound key `(userId, category, month, year)`
- Investment `(userId, createdAt)`
- Investment transaction `(userId, investmentId, date)`
- Contribution `(userId, goalId, createdAt)` and `(goalId, createdAt)`
- Assistant conversation `(userId, updatedAt)`
- Assistant messages `(conversationId, createdAt)` and `(conversationId, userId)`

## 4.6 Calculation Principles

- Balance is calculated as total recorded income minus total recorded expenses.
- Monthly budget usage is calculated from expense transactions within the selected month.
- Goal progress is current amount divided by target amount, capped at 100 percent in UI.
- Investment profit/loss is current value minus total invested.

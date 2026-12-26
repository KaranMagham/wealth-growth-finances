# 8. AI Assistant Documentation

## 8.1 Purpose

The Wealth Assistant answers questions about the authenticated user's recorded finances. It is not a general-purpose chatbot and should not invent financial records when none exist.

## 8.2 Assistant Pipeline

1. Authenticate the user.
2. Detect intent and extract purchase, savings, or timeline facts.
3. Load transaction, budget, goal, and investment data for the selected period.
4. Build a structured financial context.
5. Match question scenarios or compose a local answer.
6. Optionally call Gemini for generated guidance.
7. Persist user/assistant messages in a conversation.
8. Record assistant usage activity.

## 8.3 Supported Question Areas

- Income and earning trends
- Expenses and top categories
- Savings and savings rate
- Budget usage
- Goal progress
- Investment value and profit/loss
- Purchase affordability
- Monthly saving targets
- General financial review

## 8.4 Context Data

The context includes:

- Average monthly income and expenses
- Average monthly savings
- Essential expenses
- Existing budget commitments
- Goal requirements
- Current investments
- Transactions and budgets
- Expense and savings trends
- Investment distribution
- Goal totals

## 8.5 Gemini Behavior

Gemini generation is enabled only when:

- `AI_ENABLED=true`
- `GEMINI_API_KEY` is configured

The default model is `gemini-2.5-flash`. A separate `GEMINI_SCANNER_MODEL` is used for receipt scanning. The assistant should remain available through local deterministic logic if Gemini is unavailable.

## 8.6 Conversation State

The system stores:

- Conversation title
- Active/closed status
- Temporary/saved status
- Ordered user and assistant messages

Follow-up questions retain facts from earlier turns, such as a purchase item, target amount, or timeline.

## 8.7 Safety and Accuracy

- Financial numbers come from MongoDB aggregation, not from unverified model memory.
- The assistant must indicate when no financial data is available.
- It should not present estimates as bank statements.
- Advice should be clearly framed as educational guidance.

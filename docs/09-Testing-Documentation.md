# 9. Testing Documentation

## 9.1 Test Commands

Run the focused test suites with:

```bash
npm run test:wealth-assistant
npm run test:contributions
npm run lint
npm run build
```

The wealth-assistant test command uses `tsx` to execute `scripts/wealth-assistant-cases.mjs`. The contribution test command uses Node's built-in test runner.

## 9.2 Wealth Assistant Coverage

The assistant suite checks:

- Indian currency amount parsing
- Intent detection
- Conversation fact extraction
- Timeline parsing
- Purchase substitutions in follow-ups
- Monthly saving calculations
- Finance relevance
- Conversation titles
- Affordability with unknown balances
- No-data handling
- Question-library uniqueness

## 9.3 Contribution Coverage

The contribution suite checks:

- Normal contributions update totals exactly once
- Historical contributions do not double-count
- Server timestamps are used
- Results are ordered newest first
- Cross-user access is rejected
- Over-target contributions are rejected

## 9.4 Manual Test Areas

Before release, manually verify:

1. Registration, login, logout, and password reset.
2. Google/GitHub sign-in only if providers are configured.
3. Transaction CRUD and transaction filters.
4. Budget uniqueness and monthly usage.
5. Goal creation, contribution, history, and completion.
6. All investment types and buy/sell history.
7. Market refresh success and provider failures.
8. PDF report download.
9. Notification channel preferences.
10. Assistant conversation persistence and follow-ups.
11. Admin authorization with matching and mismatched IDs.
12. Mobile navigation and responsive pages.

## 9.5 Verification by Environment

Run `npm run build` for:

- Next.js compilation
- Server/client boundary issues
- TypeScript integration
- Route-handler compilation

Run `npm run lint` for static code quality checks.

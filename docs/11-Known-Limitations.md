# 11. Known Limitations

## 11.1 Financial Scope

- The system is not connected to banks or card providers.
- Transactions are manually entered or scanned rather than imported in real time.
- Currencies and taxes are not modeled as a multi-currency accounting system.
- Investment and market values depend on configured providers and may be delayed.

## 11.2 Data and Calculation Limitations

- Available account balance is derived or recorded through supported calculations rather than live bank balances.
- Historical transaction imports and category data may reduce the accuracy of trend reports.
- Goal and savings estimates use averages and user-entered data.
- Budget calculations depend on expense category names matching budget categories.

## 11.3 AI Limitations

- Gemini output depends on provider availability and model behavior.
- The assistant can only describe data available to the application.
- It may not understand every conversational phrase.
- AI output is educational and is not a guarantee or regulated financial recommendation.

## 11.4 Market Data Limitations

- API quotas and provider outages can prevent refreshes.
- Exchange symbols and mutual-fund scheme codes must be accurate.
- Gold and crypto route behavior depends on provider configuration.
- Some values may require manual updates.

## 11.5 Notification Limitations

- Email delivery requires Novu configuration; browser push requires VAPID
  configuration and registered subscriptions.
- Push controls manage only the current browser subscription; there is no
  cross-device subscription list.
- SMTP is only used for password reset and external providers must support delivered templates.
- Browser notification permission is controlled by the user and browser.
- Repeated notifications use rule keys or delivery deduplication where implemented.

## 11.6 Security and Operations

- The project requires careful environment-secret management.
- Audit coverage is not complete for every administrative or user action.
- Access depends on correctly configuring public URL and admin IDs.
- A deployed production database requires backup, monitoring, and recovery procedures.

## 11.7 Testing Limitations

- Focused scripts cover selected domain behaviors.
- Automated browser, API integration, and database integration coverage should be expanded before major releases.

# AI AppAdvice: set up

1. Firebase: create the project, turn on Authentication (Email/Password), create Firestore and Storage, then publish `firestore.rules` and `storage.rules`.
2. Put your Firebase config at the top of the script in `index.html`, `admin.html` and `contact.html`.
3. Vercel: upload this folder. Add `api/service-account.json` (Firebase, Project settings, Service accounts, Generate new private key) or the variable FIREBASE_SERVICE_ACCOUNT. Use a PRIVATE repository.
4. Open `/admin.html` (your UID is the admin in `firestore.rules`).

## Plans
Free, Plus (monthly), Pro (every 3 months), Go AI (yearly). Links per month: Free 3, Plus 10, Pro 15.
FREE ACCESS (admin tick box) opens every service to everyone. Untick it when you start charging.
Payments: card through Buy Me a Coffee (webhook https://YOUR-SITE/api/bmc-webhook, secret in api/bmc-webhook.js or BMC_SECRET) and crypto: BTC, ETH, BNB, USDT (Tron), USDC (Ethereum) and USDC (BNB Smart Chain), checked automatically by api/pay.js. Addresses and prices are set on /admin.html. You can also switch a plan on by hand in Activate a plan.

## Go AI (paraphrasing)
Needs an AI key on the server: Vercel variable AI_API_KEY (and AI_MODEL), or `api/ai-key.json` with {"key":"..."}. Each paraphrase is billed by your AI provider.

## Optional
Daily notifications: `functions/` (VAPID keys, Blaze plan). Ads and ads.txt: /admin.html.

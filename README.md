# Kataar — launch waitlist with referrals

Each waitlist gets a page at `/w/<address>` (embeddable in an iframe). People join with their email, see their live place in line, and get a referral link. Every friend who joins with it moves them up a set number of places (5 by default). The owner lets people in from the top. Priced in rupees: Free, Pro ₹249/month, Business ₹699/month.

## Stack (Cloudflare only)
- **Workers** – waitlist and status pages, public join API (CORS, so it works from the owner's own site), dashboard API
- **Workers Static Assets** – landing page, dashboard, waitlist script
- **D1** – database `kataar` (schema in `migrations/`)
- **Housekeeping** – about 1 in 100 requests cleans up sessions and rate-limit rows
- Abuse guards: honeypot field, per-network join limit, no referral credit for sign-ups from the referrer's own network (hashed, never stored raw)

## Join from your own form
```js
fetch("https://YOUR-DEPLOYMENT/api/public/w/<address>/join", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, name, ref })
}).then(r => r.json()); // { position, total, share_link, status_link }
```

## Deploy (Cloudflare Workers Builds)
1. Workers & Pages → Create → Import a repository → this repo, project name `kataar`.
2. Build command `npm install`, deploy command `npx wrangler deploy`.
3. D1 id is in `wrangler.jsonc` and the schema is applied. Fresh database: `npx wrangler d1 migrations apply kataar --remote`.

## Settings (Worker → Settings → Variables and secrets)
| Name | Type | Needed for |
|---|---|---|
| `ADMIN_EMAILS` | secret | Emails that see the Admin page |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secret | Paid plans (`rzp_test_` keys first) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | text / secret | Optional bot check on sign-up |

## Tests
```
npm install && npx wrangler d1 migrations apply kataar --local && npx wrangler dev
node test/smoke.mjs http://localhost:8787
```
46 checks locally (45 live, where referral credit can't be faked): auth, access control, cross-site blocking, list CRUD, embedding, joining with CORS, duplicates, honeypot, referral ranking, self-referral guard, letting people in, closing, plan limits, account deletion.

## Email
Set the `RESEND_API_KEY` secret to switch on emails (sent from alerts@c2cv.com, replies to support.c2cv@gmail.com; `ALERT_FROM` optional).

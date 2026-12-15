# Shop Inventory

Internal stock-management web app for a small shop. Not a public storefront —
the whole app sits behind a login. An admin manages the product catalog from a
dashboard; employees use the main screen to check and adjust stock day to day.

## Roles

| Role     | Can do                                                          |
| -------- | -------------------------------------------------------------- |
| `ADMIN`  | Everything: dashboard (catalog + employees) and the main site. |
| `EDITOR` | Main site; adjust stock with the +/- buttons.                  |
| `VIEWER` | Main site; read-only stock (no +/- buttons).                   |

Access is checked where data is read: every page, server action and API route
calls a helper from `src/lib/rbac.ts` first, which re-reads the user's role and
active flag from the database. Anonymous users land on `/login`, non-admins are
sent away from `/dashboard`. The stock-adjust and presign APIs reject the wrong
role with `403` even though the UI already hides those controls.

There is deliberately no request gate (a Next `proxy`) in front of that. On
Vercel it ran as a separate function, so it added a hop to every request and a
second cold start to the first one after a quiet spell, while only repeating
checks that already happen. Dashboard pages check the role themselves rather
than relying on the dashboard layout, because Next does not re-run a layout on
in-app navigation.

## Stack

- **Next.js 16** (App Router, TypeScript) + **Tailwind CSS v4**
- **Postgres** via **Prisma 6**
- **Auth.js v5** (credentials, JWT sessions — no session table)
- **Cloudflare R2** (S3-compatible) for product images, with in-browser crop
- **zod** validation, **react-hook-form**-friendly forms, **bcryptjs** hashing

## Prerequisites

- Node.js 20+
- Postgres 14+ running locally (or a hosted `DATABASE_URL`)

The reference setup uses Homebrew:

```bash
brew install node postgresql@16
brew services start postgresql@16
createdb shop_inventory
```

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
#    edit DATABASE_URL if needed; generate a secret:
#    openssl rand -base64 32   ->   AUTH_SECRET

# 3. Create the schema and seed demo data
npx prisma migrate dev
npm run db:seed

# 4. Run
npm run dev        # http://localhost:3000
```

### Seeded accounts

All use the password from `SEED_PASSWORD` (default `password123`):

| Username | Role   |
| -------- | ------ |
| `admin`  | ADMIN  |
| `editor` | EDITOR |
| `viewer` | VIEWER |

Plus a few demo categories, a "Clothing Sizes" variant template, and sample
products.

## Data model

`User`, `Category`, `VariantTemplate`, `Product`, `ProductVariant`,
`StockAdjustment` — see `prisma/schema.prisma`. Every successful +/- writes a
`StockAdjustment` row (who changed what, the delta, and the resulting quantity)
as a lightweight audit trail.

## Images (Cloudflare R2)

Image upload is **optional and isolated**. With the `R2_*` env vars unset, the
presign endpoint returns `503` and the product form lets you save without a
picture — everything else works. To enable it, set `R2_ACCOUNT_ID`,
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and (to serve the
images) `R2_PUBLIC_BASE_URL`. Uploads are cropped client-side and sent straight
to R2 with a presigned URL.

## Scripts

| Script            | Purpose                              |
| ----------------- | ------------------------------------ |
| `npm run dev`     | Dev server                           |
| `npm run build`   | Production build                     |
| `npm run start`   | Serve the production build           |
| `npm run db:seed` | Seed accounts + demo data            |
| `npm run db:reset`| Drop, re-migrate, and re-seed the DB |
| `npm run test:e2e`| Playwright end-to-end tests          |

## Deployment (Vercel + Neon)

1. **Database** — create a Neon project. Copy two connection strings:
   - the **pooled** URL (host contains `-pooler`) → `DATABASE_URL`
   - the **direct** URL (no `-pooler`) → `DIRECT_URL`
2. **Vercel** — import the GitHub repo. No build config needed: `postinstall`
   runs `prisma generate`, and `build` runs `prisma migrate deploy` (applies
   migrations to Neon) then `next build`.
3. **Environment variables** (Vercel → Project → Settings → Environment
   Variables):
   - `DATABASE_URL`, `DIRECT_URL` (from Neon)
   - `AUTH_SECRET` (generate: `openssl rand -base64 32`), `AUTH_TRUST_HOST=true`
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`,
     `R2_PUBLIC_BASE_URL`
   - `SEED_PASSWORD` (only if you plan to run the seed)
4. **First deploy** applies the schema automatically. To create the initial
   accounts, run the seed once against the production DB (locally, with
   `DATABASE_URL`/`DIRECT_URL` pointed at Neon): `npm run db:seed` — then change
   the seeded passwords.
5. **R2 CORS** — add your Vercel URL (e.g. `https://your-app.vercel.app`) to the
   bucket's CORS `AllowedOrigins`, alongside `http://localhost:3000`.

## Notes

- There is no `src/proxy.ts` on purpose; see the access notes above.
- Auth config is split: `src/auth.config.ts` holds the callbacks with no
  Node-only imports; `src/auth.ts` adds the Prisma/bcrypt credentials provider.
- Product photos go through Next's image optimizer, but only from the R2
  bucket's `products/` prefix (`R2_PUBLIC_BASE_URL`, read at build time). Any
  other image URL is shown as-is.

## Orders

`/orders` (admins and editors) is the one place every order passes through.

| Where it comes from | How it arrives | Stock |
| --- | --- | --- |
| gymhood.cc checkout | saved as **New**, stock taken at checkout | taken |
| Telegram orders channel | saved as a **draft** by `/api/telegram/webhook` | untouched |
| Pasted by staff | saved as a **draft** | untouched |

A draft is only a reading of a message. A person compares it with the message,
picks the real product and size, and presses Confirm; that single step takes the
stock. Cancelling or returning an order puts its stock back, once. Nothing is
ever confirmed automatically.

Layout of the code:

- `src/lib/order-parser/` reads a message into fields and lists what it is unsure of. Pure.
- `src/lib/orders/rules.ts` what a valid order is (price, phone, province, address, items). Pure.
- `src/lib/orders/stock.ts` taking and returning stock inside a transaction.
- `src/lib/orders/service.ts` every change to an order: draft, confirm, status, and edits after confirming (each edit is written to `OrderChange`).
- `src/lib/orders/days.ts` the shop's calendar day (Iraq time), used to show orders one day at a time.
- `src/lib/orders/export.ts` the delivery company's file (Prime). One `DeliveryFormat` per company. Pure.
- `src/lib/orders/telegram.ts` reading Telegram updates and setting the emoji.
- `src/lib/actions/orders.ts`, `src/app/api/**` thin callers: permission check, then the service.

The delivery file leaves out any order with a missing price, phone, province or
address and says which. An exported order is not exported again; "Download the
last file again" re-creates a lost file.

### Telegram

The emoji on a channel message shows what happened to it:
👀 received, 🤔 received but something needs a look, 👍 confirmed, 👎 cancelled.
No emoji means the message was not read as an order.

Setup (once):

1. Create a bot with @BotFather and save its token in `~/gymhood-sync/telegram-bot-token.txt`.
2. Add the bot to the orders channel as an admin.
3. Post a message in the channel, then `node scripts/telegram-setup.mjs find-chat`.
4. `node scripts/telegram-setup.mjs connect https://storage-gh.vercel.app`
5. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CHAT_ID` in Vercel and redeploy.

Until all three are set the webhook answers 503 and reads nothing.

### Tests

```bash
npx tsx tests/orders/stress.ts            # 1,000 random order scenarios, local database only
npx tsx tests/orders/telegram-webhook.ts  # webhook end to end, see the file's header
```

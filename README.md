# Unified Store: Website + POS + Back Office

One Next.js (App Router) + Prisma + PostgreSQL application serving:

| Path | Who | What |
|---|---|---|
| `/`, `/products`, `/about`, `/contact` | Public | Storefront, public catalogue (price + availability only), contact form |
| `/login` | Staff | Signs in and routes by role: cashiers to `/app/pos`, managers and admins to `/app/back-office` |
| `/app/pos` | Cashiers | Touch/keyboard POS, shift guard, holds, discounts, split payments, offline queue, 80mm receipt |
| `/app/back-office` | Managers, admins | Dashboard, inventory, stock ledger, sales and refunds, shifts, reports (CSV/PDF), customers and suppliers, staff and settings |
| `/api/v1/*` | All clients | JSON API with role checks on every route |

## Quick start (local, Docker)

1. Copy the environment template and edit it:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `POSTGRES_PASSWORD`, `JWT_SECRET` (32+ characters), and the seed passwords.

2. Start everything:

   ```powershell
   docker compose up -d --build
   ```

3. Open `http://localhost` (set `DOMAIN=localhost` in `.env`). Caddy serves HTTPS automatically when `DOMAIN` is a public hostname.

On first start the app runs `prisma migrate deploy`, then the seed script, which creates one business, one branch, an admin, a cashier, three categories and ten products.

## Development without Docker

Requires Node 22+ and a running PostgreSQL.

```powershell
npm install
$env:DATABASE_URL = "postgresql://pos:pw@localhost:5432/pos?schema=public"
$env:JWT_SECRET   = "a-random-string-of-at-least-32-characters"
npx prisma migrate deploy
npm run db:seed
npm run dev
```

## Architecture

- **Money** is stored as integer cents. Tax is computed per line; cart discounts are allocated pro rata so the parts sum exactly.
- **Stock** is an audit ledger (`stock_ledger`). The cached `product_stock` quantity changes only in the same transaction that writes a ledger row.
- **Sales, refunds, voids and stock adjustments** each run in a single `prisma.$transaction`.
- **Idempotency:** every sale carries a client-generated `clientSaleUuid`. Re-sending the same sale (for example after a dropped connection) returns the original record.
- **Offline POS:** sales are written to an IndexedDB queue (Dexie) when the server is unreachable. A connection probe flushes the queue oldest-first to `POST /api/v1/pos/sync`. Offline sales use the price the cashier charged; server prices apply to online sales.
- **Auth:** a 15-minute signed (HS256) access token in an HTTP-only cookie, plus an opaque refresh token (14 days). The refresh token is stored only as a SHA-256 hash and is rotated on every use; reusing a rotated token is rejected. `/app/*` is gated by `middleware.ts`; every API route checks the role.
- **RBAC:** the permission map lives in `lib/rbac.ts`. Cashiers never receive `costPrice` (stripped in `lib/dto.ts`), cannot adjust stock, and cannot refund or void.

## Branding and printing

Admins set these under **Staff & settings**:

- **Logo** (PNG, JPEG, WebP or GIF, up to 300 KB). Shown in the website header, the POS header and on receipts.
- **Currency symbol**. Used on the POS, receipts, website and back office.
- **Website & POS font** and **receipt font**. Only system font stacks are used, so nothing is downloaded and the look is the same offline.
- **Paper width** (58 mm or 80 mm), receipt header and footer. The receipt and print page size follow the width you choose.
- **Auto-print**. Opens the print dialog after each sale, including offline sales.

**Choosing a printer:** a web page cannot pick a printer silently. When the print dialog opens, the cashier chooses the receipt printer, sets the paper size to match the width, and sets margins to none. Browsers usually remember these per printer. Direct ESC/POS printing to a USB or network thermal printer needs a small print agent on the till computer; it is not included.

## Business rules

- **Refunds** need a manager or admin, an open shift and a reason of at least 3 characters. Quantities cannot exceed what is still unrefunded. Money is rounded on the cumulative total, so refunding every unit returns exactly the amount paid. A refund to `CREDIT` reduces the customer's balance.
- **Voids** need a manager or admin, a reason, and the sale's own open shift. A sale can only be voided before anything is refunded. Remaining stock is returned to the shelf and any credit is reversed.
- **Reports** (`lib/reporting.ts`, shared by the dashboard and reports): revenue is net of tax and after refunds; takings = revenue + tax after refunds; gross profit = revenue minus the cost price recorded when each sale was made. Payment methods are shown before refunds.
- **Cash-up:** expected cash = opening float + cash sales − cash refunds + cash received on customer accounts during the shift. Variance = counted − expected.
- **Customer accounts:** a customer with a credit limit of 0 cannot buy on account. A payment on account cannot exceed the balance owed and needs an open shift.
- **Time zones** must be valid IANA names (for example `Africa/Lagos`); reports group days in the business time zone.

## Known limits (read before going live)

- **Offline PIN switching is not supported.** Cashier switch needs the server.
- **Offline receipts** show a provisional `OFF-…` number. The server assigns the permanent receipt number on sync.
- **Negative stock** is allowed on sales so trading never stops; adjustments cannot push stock below zero. Use the low-stock alerts to catch this.
- **Login throttling is per instance.** The limit (10 failures per 15 minutes) lives in memory, so it is not shared between multiple app replicas.
- **Multi-branch:** the schema is multi-branch ready, but there is no screen to create branches yet (the seed creates one), and the UI works on the signed-in user's branch.
- **Customers and suppliers cannot be deleted**, so their sales and payment history stays intact. They can be edited.
- **Credit sales** require a customer whose remaining limit covers the credit portion. The check is repeated on the server.

## Testing

`scripts/api-test.mjs` runs an end-to-end check of the API against a running app: login and refresh rotation, role permissions, shift guard, sales and split tender, idempotent resend, offline sync, refunds, voids, stock, customer accounts, reports and staff management.

It creates real sales, refunds, customers and staff, so run it only against a freshly seeded database, never a live till:

```powershell
$env:BASE = "http://localhost:3000"
node scripts/api-test.mjs
```

## Backups

```powershell
docker compose exec db pg_dump -U pos pos > backup.sql
```

# Unified Store: Website + POS + Back Office

The staff system (POS, back office and API): one Next.js (App Router) + Prisma + PostgreSQL application. The
website is a separate project (`website/`), or the business's existing site can embed the store widget. Both use
the public API below and never touch the database.

| Path | Who | What |
|---|---|---|
| `/` | Anyone | Redirects to staff sign-in |
| `/login` | Staff | Signs in and routes by role: cashiers to `/app/pos`, managers and admins to `/app/back-office` |
| `/app/pos` | Cashiers | Touch/keyboard POS, shift guard, holds, discounts, split payments, offline queue, 80mm receipt, receipt by email |
| `/app/back-office` | Managers, admins | Dashboard, inventory, purchasing (orders, stocktakes, transfers), stock ledger, sales and refunds, shifts, reports (CSV/PDF), customers and suppliers, staff and settings |
| `/api/v1/public/*`, `/api/v1/inquiries` | Anyone | Public catalogue, business profile and contact form. Read-only data, CORS-enabled for other sites |
| `/embed.js` | Existing websites | Drop-in store widget (products and contact form) for any page |
| `/api/v1/*` | Staff | JSON API with role checks on every route |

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
- **Discounts** are either a percentage (stored in hundredths of a percent, so 10% is 1000) or an amount in cents. They can be set on a line, on the whole cart (after line discounts), or as a customer's default. A line's own discount replaces the customer's default. A customer default is a percentage of the line or an amount off each unit. The shared arithmetic is in `lib/discounts.ts`, which both the server and the till import. Online, the server applies the customer default. Offline, the till writes the discount it charged into the line, and the server keeps it. Quotes keep the discounts they were offered with.
- **Stock** is an audit ledger (`stock_ledger`). The cached `product_stock` quantity changes only in the same transaction that writes a ledger row.
- **Sales, refunds, voids and stock adjustments** each run in a single `prisma.$transaction`.
- **Idempotency:** every sale carries a client-generated `clientSaleUuid`. Re-sending the same sale (for example after a dropped connection) returns the original record.
- **Offline POS:** sales are written to an IndexedDB queue (Dexie) when the server is unreachable. A connection probe flushes the queue oldest-first to `POST /api/v1/pos/sync`. Offline sales use the price the cashier charged; server prices apply to online sales.
- **Auth:** a 15-minute signed (HS256) access token in an HTTP-only cookie, plus an opaque refresh token (14 days). The refresh token is stored only as a SHA-256 hash and is rotated on every use; reusing a rotated token is rejected. `/app/*` is gated by `middleware.ts`; every API route checks the role.
- **RBAC:** the permission map lives in `lib/rbac.ts`. Cashiers never receive `costPrice` (stripped in `lib/dto.ts`), cannot adjust stock, and cannot refund or void.

## Branding and printing

Admins set these under **Staff & settings**:

- **Brand colour**. One colour drives the POS, the back office, the website and the store widget. Buttons use white text, so the app refuses colours too light for that to read. Changes show on the next page load.
- **Logo** (PNG, JPEG, WebP or GIF, up to 300 KB). Shown in the website header, the POS header and on receipts.
- **Currency symbol**. Used on the POS, receipts, website and back office.
- **Website & POS font** and **receipt font**. Only system font stacks are used, so nothing is downloaded and the look is the same offline.
- **Paper width** (58 mm or 80 mm), receipt header and footer. The receipt and print page size follow the width you choose.
- **Auto-print**. Opens the print dialog after each sale, including offline sales.

**Choosing a printer:** a web page cannot pick a printer silently. When the print dialog opens, the cashier chooses the receipt printer, sets the paper size to match the width, and sets margins to none. Browsers usually remember these per printer. Direct ESC/POS printing to a USB or network thermal printer needs a small print agent on the till computer; it is not included.

## Email

Email is set up in `.env`, not in the app, so the SMTP password is never stored in the database or sent to a browser:

```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=orders@example.com
SMTP_PASS=your-app-password
SMTP_FROM="Your Shop <orders@example.com>"
```

Restart the app after changing `.env`. Leave `SMTP_HOST` empty to switch email off. For Gmail or Microsoft 365, use an app password. Email is used for:

- **Website enquiries.** The business email is notified and can reply straight to the customer. The message is saved first, so a mail failure never loses it.
- **Receipts.** On the till, after a sale, the cashier can email the receipt to a customer. The receipt shows the same totals the till shows.

Admins check the set-up under **Staff & settings → Email**, which also sends a test message. Without SMTP, enquiries are still saved in the back office, and receipts cannot be emailed.

## Website and existing sites

The storefront and any existing website read the same public API. Nothing in them needs the database.

- **Separate website.** Run the `website/` project on the same server (see `website/README.md`). It reads the catalogue and profile from the ERP over the API.
- **Existing website.** Add two lines to any page, and the products and contact form appear, styled in the business's brand colour:

  ```html
  <div id="shop"></div>
  <script src="https://YOUR-ERP-DOMAIN/embed.js" data-target="#shop" data-view="both"></script>
  ```

  `data-view` is `products`, `contact` or `both`. The widget draws inside a shadow root, so the host site's CSS cannot change it.
- **Build your own.** The public endpoints are `GET /api/v1/public/business`, `GET /api/v1/public/products?q=` and `POST /api/v1/inquiries`. They send `Access-Control-Allow-Origin: *`, use no cookies, and never return cost prices, tax IDs or exact stock counts.

## Business rules

- **Refunds** need a manager or admin, an open shift and a reason of at least 3 characters. Quantities cannot exceed what is still unrefunded. Money is rounded on the cumulative total, so refunding every unit returns exactly the amount paid. A refund to `CREDIT` reduces the customer's balance.
- **Voids** need a manager or admin, a reason, and the sale's own open shift. A sale can only be voided before anything is refunded. Remaining stock is returned to the shelf and any credit is reversed.
- **Reports** (`lib/reporting.ts`, shared by the dashboard and reports): revenue is net of tax and after refunds; takings = revenue + tax after refunds; gross profit = revenue minus the cost price recorded when each sale was made. Payment methods are shown before refunds.
- **Cash-up:** expected cash = opening float + cash sales − cash refunds + cash received on customer accounts + paid in − paid out during the shift. Variance = counted − expected.
- **Cash in and out** (paid in / paid out) needs an open shift and a reason of at least 2 characters. Each movement is recorded with the cashier who made it.
- **X report** is the open shift so far. Managers and admins see expected cash and the cash breakdown. Cashiers see sales counts and totals and their cash movements, but not expected cash, so the blind count at close stays blind.
- **Z report** is the closed shift's final figures, with expected cash, counted cash and variance. Managers and admins read it from *Shift cash-up history*. Once a shift is closed nothing can be added to it, so the Z report does not change afterwards.
- **Customer accounts:** a customer with a credit limit of 0 cannot buy on account. A payment on account cannot exceed the balance owed and needs an open shift.
- **Time zones** must be valid IANA names (for example `Africa/Lagos`); reports group days in the business time zone.
- **Purchase orders** go from draft to sent to supplier, then partly or fully received. Each order is numbered per branch (`PO-MAIN-000001`). Receiving adds stock at the order's unit cost and sets the product's cost price to it. Nothing can be received beyond what is still outstanding. An order can be cancelled only before anything arrives; a partly received order is closed short instead.
- **Stocktakes** allow one open count per branch. Starting one records the stock shown at that moment. Expected quantities are hidden while counting unless the counter ticks *Show expected*. Completing sets each counted product to its count, with one ADJUSTMENT ledger row per change. Products not counted are left as they were.
- **Transfers** (`TR-MAIN-000001`) take stock out of the sending branch straight away. The receiving branch adds the full quantities when it receives the transfer. A transfer cannot send more than is on hand, and the sender can cancel it until it is received.
- **Held carts** are parked on the server, per branch, and take no stock. Picking one up removes it, so it can be sold only once. Holding, picking up and discarding need a connection.
- **Quotes** (`QT-MAIN-000001`) price a cart the way a sale is priced, but move no stock and reserve nothing. A quote is sold as it was offered: its lines and agreed unit prices, with tax worked out at the current rate. A quote converts to one sale only, and a cancelled or converted quote cannot be sold again. Quotes are paid online only.
- **Invoices** (`INV-MAIN-000001`) are numbered the first time a completed sale is printed as an invoice, and later prints show the same number. Voided sales cannot be invoiced. A partly refunded sale is invoiced as it was sold.
- **Expenses** record what the shop spends, by category, with the tax part recorded separately. Managers and admins record them. Cashiers cannot see them, and only admins can delete one.

## Known limits (read before going live)

- **Offline PIN switching is off by default.** Turn it on under *Stock and tills*. Tills then keep a slow PBKDF2 check of each cashier's PIN, so a till that holds them can try PIN guesses offline. Use 6-digit PINs with it on. A till can only switch offline after it has been online once, and PINs set before the option was turned on must be entered again.
- **Offline receipt numbers** come from a block of 25 numbers the till reserves while online (for example `MAIN-000123`). The server keeps the printed number when it is valid. When a block runs out offline, the till prints a provisional `OFF-…` number and the server assigns the real one on sync. Unused numbers in a block show as gaps.
- **Stock below zero** is controlled by *Keep selling when stock on hand runs out* (on by default, so trading never stops). When it is off, online sales that would go below zero are refused. Offline sales are always kept, so stock can go negative after sync and the ledger notes them. Stock adjustments still cannot push stock below zero.
- **Throttling** (10 failures per 15 minutes, per sign-in email or per till PIN, and client address) is stored in the database, so every app instance shares the same limit and a restart does not clear it.
- **Branches** are created under *Staff & business*. Each staff member sells from their own branch, and reports can show all branches or one.
- **Customers and suppliers are archived, not deleted.** Their sales and payments stay. A customer who still owes money cannot be archived until the balance is paid, and archived customers cannot take new sales.
- **Credit sales** need a customer whose remaining limit covers the credit part. The check is repeated on the server.
- **Cash in/out and the X report need a connection.** The till disables them while offline. Closing a shift also still needs the server.
- **Stocktake adjustments use the stock on hand at completion.** Sales made while a count is open show up as variance, so finish counts in a quiet period.
- **Transfers are received in full.** A shortfall found at the destination is handled with a stocktake there.
- **Costs are per product, not per batch.** Gross profit uses the cost price in force when each sale was made, so a receipt at a new cost changes later sales only.
- **Quotes do not reserve stock.** Two quotes can ask for the same last unit. Whichever is paid first gets it, and the other is refused at payment when stock runs out (the same stock rule as any online sale).
- **Customer default discounts reach offline tills only when they are online.** An offline till uses the customer settings it last loaded. A change made in the back office applies to offline sales from the next time that till connects.
- **Not built:** product variants (sizes, colours) and IMEI or serial tracking.

## Testing

Two suites run against a running app. Both create real sales, customers, staff and shifts, so run them only against a freshly seeded database, never a live till.

- `scripts/api-test.mjs` (89 checks) covers login and refresh rotation, role permissions, the shift guard, sales and split tender, idempotent resend, offline sync, refunds, voids, stock, customer accounts, reports and staff management.
- `scripts/scenario-test.mjs` (231 checks) plays out small-business days: a café taking cash, card and split payments, with cash paid out for a delivery and put back from the safe, then X and Z reads; a regular on account with a credit limit; archiving a customer who has paid off their tab; a shop that stops selling below zero stock; a second branch with its own staff and receipt numbers; purchasing (orders sent, part and short deliveries, costs updated, a stocktake that finds a surplus and a shortage, and transfers received and cancelled between branches); a till that goes offline and syncs numbered receipts; PIN switching while offline; PIN lockout; and a cash-up that must balance to the cent. It also covers held carts, quotes (paid at their quoted prices, refused when used or cancelled, and refused offline), invoices, voids and expenses. It covers discounts too: customer defaults (percentage and amount), a line's own discount replacing the default, percentages on lines and the cart shared across lines, refusal of a line or cart with both a percentage and an amount, a quote keeping its discount after the default is removed, and an offline sale keeping the discount the till charged. It also checks the brand colour (refused when too light, staff only), the public profile and its CORS headers, website enquiries (saved, and bad input answered cleanly), and the email set-up (refused with SMTP unset; checks that send mail are skipped when SMTP is configured).

Both suites assume a fresh seed. The login and PIN throttles are stored in the database for 15 minutes, and the API suite triggers them on purpose, so reseed between the two suites:

```powershell
npx prisma migrate reset --force
$env:BASE = "http://localhost:3000"
node scripts/api-test.mjs
npx prisma migrate reset --force
node scripts/scenario-test.mjs
```

`migrate reset --force` drops the database, reapplies the migrations and runs the seed. Both scripts exit with code 1 if any check fails.

## Backups

```powershell
docker compose exec db pg_dump -U pos pos > backup.sql
```

# Feature parity with OpenSourcePOS

This is a gap list, not a copy. The features below are described from OpenSourcePOS's public README and wiki (3.4 line). Nothing was copied from its code. Each gap is to be rebuilt in this project's own code, following the behaviour described, not the source.

Licence note: OpenSourcePOS is MIT with an added condition. Any reuse of its code or substantial parts must keep its copyright and permission notice, and keep its footer signature visible and unmodified on every page. This project does not copy its code, so those conditions do not apply to the rebuild.

Status key: **Built** = works in this app today. **Partial** = some of it exists. **Missing** = not in this app.

## Sales and register

| Feature | Status | Notes |
| --- | --- | --- |
| Register with cart, barcode lookup, multiple payments per sale | Built | `SalePayment` holds each tender. |
| Receipts, print and email | Built | Till print and email receipt. |
| Void and refund (returns) | Built | `sales/[id]/void`, `sales/[id]/refund`. |
| Suspended sales (park and recall) | Built | `HeldSale`; held on the server per branch, picked up once. Needs a connection. |
| Quotes | Built | `Quote`, `QT-` numbers. Priced like a sale, no stock reserved, sold at the quoted prices once. |
| Invoices (numbering, print) | Built | `INV-` numbers on first print; printed from the till or the Sales screen. Email not yet. |
| Discounts and price rules | Partial | Line, cart and customer-default discounts, each a percentage or an amount. Quotes keep theirs. No discount report yet, and no separate price-rule module. |
| Item kits (bundles sold together) | Missing | No model. |
| Gift cards as a payment method and rewards | Missing | No model. |
| Restaurant tables and kitchen printing | Missing | Out of scope for retail; large. |

## Items and stock

| Feature | Status | Notes |
| --- | --- | --- |
| Items with categories, images, barcode, SKU | Built | |
| Stock per location | Built | Branches act as stock locations. |
| Stock adjustments, stocktake (cycle count), transfers | Built | |
| Immutable stock ledger | Built | `StockLedger`. |
| Product CSV import and export | Built | `lib/csv.ts`, Inventory screen. |
| Shelf label printing (Code 128) | Built | JsBarcode on the Inventory screen. |
| Weighted (scale) barcodes | Missing | |

## Purchasing and suppliers

| Feature | Status | Notes |
| --- | --- | --- |
| Supplier records | Built | |
| Purchase orders (order, receive, close, cancel) | Built | |
| Receivings | Built | Receiving against a purchase order. |

## Customers

| Feature | Status | Notes |
| --- | --- | --- |
| Customer profiles with sales history | Partial | Shows recent sales on account; full history not confirmed. |
| Credit limit and customer payments | Built | "0 = cash only" in the customer form. |
| Customer CSV import and export | Missing | Products and ledger have CSV; customers do not. |
| Consent recording (GDPR) | Missing | |
| Email and SMS marketing, Mailchimp | Missing | |

## Expenses

| Feature | Status | Notes |
| --- | --- | --- |
| Expense logging and summaries | Built | `Expense` by category, tax split out, date range totals. Managers and admins record; admins delete. |

## Taxes

| Feature | Status | Notes |
| --- | --- | --- |
| Tax rate per product, business default | Built | Single rate per item. |
| Up to two rates per item, added or included | Missing | |
| Customer tax codes and destination-based tax | Missing | |
| India GST (CGST/SGST/IGST) | Missing | |

## Staff and permissions

| Feature | Status | Notes |
| --- | --- | --- |
| Staff logins with roles | Built | ADMIN, MANAGER, CASHIER. |
| PIN switch for shared tills | Built | |
| Per-module permissions | Partial | Three fixed roles only. |

## Reports

| Feature | Status | Notes |
| --- | --- | --- |
| Sales summary and transactions | Built | Transactions CSV. |
| Stock ledger | Built | CSV export. |
| Dashboard | Built | |
| Shifts: X and Z reports, cash in and out | Built | |
| Expense, customer, supplier and tax reports | Partial | Expense totals by category on the Expenses screen. No customer, supplier or tax report yet. |

## Configuration and other

| Feature | Status | Notes |
| --- | --- | --- |
| Business profile, brand colour, email settings | Built | |
| Languages (multilingual UI) | Missing | English only. |
| reCAPTCHA on login | Missing | |
| Backup | Not in the OpenSourcePOS pages read | Not compared. |
| Alternate currency | Not checked | OpenSourcePOS wiki page not read. |

## From the pasted spec

| Item | Status | Notes |
| --- | --- | --- |
| Public website filtered by `is_public` | Built | `isPublicOnWebsite`, public products endpoint. |
| Website order or reserve cart that becomes a pending back-office order | Missing | Website sends enquiries only. |
| Offline POS queue with `client_sale_uuid` sync | Built | `pos/sync`, offline store. |
| Immutable stock ledger | Built | |
| Cost price snapshot on sale items | Built | `costPriceAtSale`. |
| business_id and branch_id on core tables | Partial | Not audited table by table. |
| Stack: Laravel, React, MySQL | Not adopted | This app stays on Next.js and PostgreSQL. |

## Proposed build order

Phase 1 (suspended sales, quotes, invoices and expenses) and phase 2 (customer default discounts, line and cart percentages) are built. The CRM pipeline, accounting, HR and projects modules from the feature map are built too (see `docs/feature-map.md`). What remains from the retail list, in order:

1. Discount reports, and price rules if still wanted (OSPOS has summary and per-customer discount reports).
2. Item kits.
3. Gift cards.
4. Tax rules: two rates, customer tax codes, destination tax.
5. Per-module permissions.
6. Customer CSV, consent recording, marketing (email, SMS).
7. Remaining reports (expense, customer, supplier and tax), weighted barcodes, multilingual UI, reCAPTCHA.
8. Restaurant tables and kitchen printing, if still wanted.
9. Invoice email, quote email and quote PDFs.

# Feature map and phases

This maps the features of four reference projects onto this app. Each was read for behaviour only.
No code was copied, and everything here is built in this project's own code.

| Reference | Licence | What it was read for |
| --- | --- | --- |
| aryadwiputra/point-of-sales (Dikasir) | AGPL-3.0 | POS and F&B features, promotions, stock, purchasing, CRM |
| rezadrian01/Kasirku | MIT | café POS, digital menu, order tracking |
| Posnic/POS | AGPL-3.0 | retail POS, stock, customers, till security, backups |
| odoo/odoo (addons: point_of_sale, crm, sale, account, hr, hr_attendance, hr_holidays, project, calendar, purchase, stock, contacts, website, hr_expense) | LGPL-3.0 | ERP modules: CRM, accounting, HR, projects, calendar |

Status key: **Built** = works in this app. **Partial** = some of it exists. **Phase** = built in the
phase named. **Later** = not in this round, listed in *Not in this round*.

## Point of sale and retail

| Feature | Seen in | Status |
| --- | --- | --- |
| Register, barcode lookup, split payment, receipts | all POS repos | Built |
| Shifts, cash in and out, X and Z reports | Aryadwiputra, Posnic | Built |
| Offline queue and sync | Aryadwiputra, Posnic | Built |
| Customer default and percentage discounts | Aryadwiputra | Built (phase 2 of the earlier work) |
| Quotes, invoices, held carts | Odoo, Aryadwiputra | Built |
| Item kits (sold as a bundle) | Aryadwiputra, Odoo | Later |
| Loyalty points, tiers, vouchers | Aryadwiputra | Later |
| Promotions (quantity break, buy X get Y) | Aryadwiputra | Later |
| Modifiers (size, sugar, topping) | Aryadwiputra, Kasirku | Later |
| Multi-unit items (box, carton) | Aryadwiputra | Later |
| Batch and expiry tracking (first expiry first out) | Aryadwiputra | Later |
| Reorder points and suggested purchase orders | Aryadwiputra | Later |
| Dine-in tables, QR menu, kitchen display | Aryadwiputra, Kasirku | Out of scope (restaurant operations) |
| Payment gateways (Midtrans, Xendit, QRIS) | Aryadwiputra, Kasirku | Out of scope (needs merchant accounts) |
| WhatsApp messages | Aryadwiputra | Out of scope (needs a gateway service) |

## Customers and sales pipeline

| Feature | Seen in | Status |
| --- | --- | --- |
| Customer records, credit limit, payments on account | all | Built |
| Leads and opportunities, pipeline stages, won and lost | Odoo CRM | Built (Pipeline) |
| Activities (calls, meetings, to-dos) with due dates | Odoo CRM | Built (Pipeline, Activities view) |
| Converting a won opportunity into a customer | Odoo CRM | Built (lead panel) |
| Sales orders | Odoo sale | Partial (quotes and sales exist; no separate order stage) |

## Accounting

| Feature | Seen in | Status |
| --- | --- | --- |
| Chart of accounts (asset, liability, equity, income, expense) | Odoo account | Built (standard chart of 15 accounts) |
| Journal entries with debit and credit that must balance | Odoo account | Built (reversal creates a mirror entry) |
| General ledger per account, with running balance | Odoo account | Built (Reports) |
| Trial balance | Odoo account | Built (Reports) |
| Profit and loss | Odoo account | Built (Reports) |
| Balance sheet | Odoo account | Built (Reports, shows whether it balances) |
| Receivables and payables ageing | Aryadwiputra, Odoo | Later |
| Automatic journal entries from sales and expenses | Odoo account | Later (POS sales are not posted to the ledger yet) |
| Tax rules (two rates, customer tax codes) | Odoo, Aryadwiputra | Later |

## Purchasing and stock

| Feature | Seen in | Status |
| --- | --- | --- |
| Purchase orders, receiving, supplier returns | all | Built (returns: Later) |
| Stock per branch, transfers, stocktakes, ledger | all | Built |
| Stock adjustments and cost tracking | all | Built |

## People

| Feature | Seen in | Status |
| --- | --- | --- |
| Employees: departments, job titles, start date, status | Odoo hr | Built (HR, Employees; a login can be linked) |
| Attendance: check in, check out, hours worked | Odoo hr_attendance | Built (HR, Attendance) |
| Leave types, balances, requests, approve and refuse | Odoo hr_holidays | Built (HR, Leave; refusals need a reason) |
| Payroll | Odoo hr | Out of scope (depends on local tax rules) |
| Expense claims by employees | Odoo hr_expense | Later (shop expenses are Built) |

## Projects and planning

| Feature | Seen in | Status |
| --- | --- | --- |
| Projects with tasks in stages, assignee, due date, priority | Odoo project | Built (Projects) |
| Kanban board: move tasks between stages | Odoo project | Built (stage control on each card; drag is not used) |
| Calendar of events | Odoo calendar | Later |

## Admin and platform

| Feature | Seen in | Status |
| --- | --- | --- |
| Staff roles (admin, manager, cashier) | all | Built |
| Per-module permissions | Aryadwiputra | Partial (three fixed roles) |
| Audit log with before and after snapshots | Aryadwiputra | Missing (no audit table) |
| In-app backup | Posnic | Missing (documented `pg_dump` only) |
| Multi-language interface | Odoo, Posnic | Later |
| Website builder, eCommerce, manufacturing, marketing automation | Odoo | Out of scope |

## Design and responsiveness (phase 3, built)

Shared tokens, a grouped rail on desktop, icon rail on tablet, drawer on phone, tables that stack on
phones, touch targets, dark mode, and reduced motion. See `docs/design-system.md`.

## Phases in this round

1. Design tokens and responsive shell. **Built.**
2. This feature map. **Built.**
3. CRM: leads, pipeline, activities, convert to customer. **Built.**
4. Accounting: chart of accounts, journal entries, ledger, trial balance, profit and loss, balance sheet. **Built.**
5. HR: employees, attendance, leave with approval. **Built.**
6. Projects: projects, tasks, kanban board. **Built.**
7. POS gaps (item kits, loyalty, vouchers). **Not done.** The request was for the features that are not POS, so these stay under *Later*.
8. Tests for every new module, typecheck, build, browser checks at three widths. **Built**, with the checks listed in the commit message.

## Known limits

- Accounting is entered by hand. POS sales, purchases and expenses do not post journal entries yet.
- Payroll and expense claims by employees are not built.
- Calendar is not built.

## Not in this round

Everything marked *Later* or *Out of scope* above. The app is not a full Odoo replacement. It covers the
retail features already built plus the CRM, accounting, HR and projects modules from phases 3 to 6.

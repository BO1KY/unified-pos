# Design system

The staff app (POS, back office, all the modules) is built from one set of tokens in `app/globals.css`
and a small set of shared components in `components/back-office/shared.tsx`. This file says what each
token is for and what the design choices were, so later screens stay consistent.

## Design plan

**Subject and job.** A shop or café owner runs stock, money and people from one system. Staff use it at
a counter on a tablet, at a desk on a laptop, and on a phone to check a figure. The main job is to find
a product, customer or number and act on it quickly and correctly. Money and counts are the content.

**Palette.** A cool ledger grey, not cream or near-black, with the brand colour set per business.

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| paper | `#f1f4f7` | `#0d141b` | page background |
| card | `#ffffff` | `#151f29` | panels, tables, inputs |
| card-2 | `#e6ecf1` | `#1d2a36` | table headers, hover, quiet fills |
| ink | `#14202b` | `#e6edf3` | primary text (15:1 on card in light) |
| ink-muted | `#556475` | `#9aa8b6` | secondary text, captions (5:1 or better) |
| brand | business colour | business colour | primary buttons, active nav, links |

Success, warning and danger have their own roles (`--success`, `--warning`, `--danger`) and are used for
status only. Brand is used sparingly: primary buttons, the active nav marker, and links.

**Type.** Two families, clearly different: a serif for figures and headings (Georgia, which reads like
a ledger), and the system sans for everything else. Only system stacks are used, so nothing is
downloaded and the app looks the same offline. Money and counts use tabular numerals so columns line up.

| Use | Class | Size |
| --- | --- | --- |
| Caption, table header | `text-xs` | 12px |
| Body, tables, buttons | `text-sm` | 14px |
| Panel heading | `font-display text-xl` | 20px serif |
| Figure (stat) | `font-display text-2xl sm:text-3xl` | 24px / 30px serif |

Labels are sentence case. All-caps labels were removed, since they read as template chrome.

**Layout.** Desktop: a left rail with grouped navigation and a content column. Tablet: the rail
collapses to icons. Phone: a top bar with a menu button that opens a drawer. Panels are flat, with a
hairline border and no shadow. Figures sit in a ruled strip, where the hairlines are the gaps between
cells. Text aligns left and numbers align right. Tables become stacked, labelled rows on phones.

**Principles.**
- Flat before decorated: hierarchy comes from type size, weight and spacing, not shadows or gradients.
- One memorable thing: the serif figures in the ruled strip. Everything around it stays quiet.
- Keyboard and touch both work: visible focus in the brand colour, 44px targets on touch screens.
- Motion is limited to colour and transform changes of 150ms or less. Reduced motion turns it off.

**Choices deliberately not made.** No warm cream with a terracotta accent, no near-black with an acid
accent, no grid of identical rounded cards with the same soft shadow, no gradient washes, no
middle-dot meta strings, no arrows on links, no all-caps eyebrow labels.

## Tokens

Defined in `app/globals.css`. Use the Tailwind names in components, never raw hex.

| Token | Tailwind | Notes |
| --- | --- | --- |
| `--paper`, `--card`, `--card-2` | `bg-paper`, `bg-card`, `bg-card-2` | surfaces |
| `--line`, `--line-strong` | `border-line`, `border-line-strong` | hairlines; control borders need 3:1 |
| `--ink`, `--ink-muted` | `text-ink`, `text-muted` | text |
| `--brand`, `--brand-dark` | `bg-brand`, `text-brand-dark` | set on `<html>` from the business colour |
| `--success`, `--warning`, `--danger` | `text-danger`, `bg-danger/10` | status |
| `--serif`, `--sans` | `font-display`, `font-sans` | families |
| `--r-control` (6px), `--r-panel` (8px) | `rounded-control`, `rounded-panel` | radius |
| `--shadow-pop` | `shadow-pop` | the only elevation: popovers and modals |

**Breakpoints** (Tailwind defaults, set explicitly in `@theme`):

| Name | Width | Device |
| --- | --- | --- |
| phone | under 640px (`max-sm`) | phones |
| tablet | 640px to 1023px (`sm`, `md`) | tablets, small laptops |
| desktop | 1024px and up (`lg`) | desktops |

**Dark mode.** The theme follows the device by default. `data-theme="light"` or `data-theme="dark"` on
`<html>` overrides it. The brand colour is set by the business and is the same in both themes.

**Touch.** On coarse pointers, buttons, links and text inputs are at least 44px high. Checkboxes and
radios keep their native size.

**Tables on phones.** Add `table-stack` to the `<table>` and `data-label` to each `<td>` (the shared
`Table` component does this). On screens under 640px each row becomes labelled lines.

**Printed documents.** The receipt (`components/pos/Receipt.tsx`) and the invoice document
(`components/documents/DocumentView.tsx`) keep white paper and black ink in both themes. They are not
themed.

## Shared components

`components/back-office/shared.tsx`: `Card`, `Stat`, `StatStrip`, `Table`, and the classes `input`,
`btn`, `btnGhost`. Use these before writing new markup.

## Adding a screen

1. Build it from the shared components and tokens.
2. Give each table column a `data-label` if it is not using `Table`, so it stacks on phones.
3. Check it at 375px, 768px and 1280px, in light and dark.

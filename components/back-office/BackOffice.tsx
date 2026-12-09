"use client";

import { useEffect, useState } from "react";
import { Calculator, ChartColumn, ClipboardList, Clock, Kanban, LayoutDashboard, Menu, Moon, Package, Receipt, Settings, Sun, Target, Truck, UserRound, Users, Wallet, X, type LucideIcon } from "lucide-react";
import { api } from "../../lib/api-client";
import { can } from "../../lib/rbac";
import { setDefaultCurrency, btnGhost } from "./shared";
import { Dashboard } from "./Dashboard";
import { Inventory } from "./Inventory";
import { Purchasing } from "./Purchasing";
import { Ledger } from "./Ledger";
import { SalesPanel } from "./SalesPanel";
import { Expenses } from "./Expenses";
import { ShiftsPanel, ReportsPanel } from "./ReportsPanel";
import { StaffSettings } from "./StaffSettings";
import { Parties } from "./Parties";
import { Crm } from "./Crm";
import { Accounting } from "./Accounting";
import { HR } from "./HR";
import { Projects } from "./Projects";

type Me = { id: string; name: string; role: "ADMIN" | "MANAGER" | "CASHIER" };
type Role = Me["role"];

type TabKey = "dashboard" | "sales" | "shifts" | "inventory" | "purchasing" | "ledger" | "expenses" | "accounting" | "reports" | "parties" | "crm" | "hr" | "projects" | "settings";

// Grouped the way a shop owner thinks about the day: sell, stock, money, people, then admin.
const GROUPS: { label: string; items: { key: TabKey; label: string; icon: LucideIcon }[] }[] = [
  { label: "Overview", items: [{ key: "dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  { label: "Sell", items: [
    { key: "sales", label: "Sales", icon: Receipt },
    { key: "shifts", label: "Shifts", icon: Clock },
  ] },
  { label: "Stock", items: [
    { key: "inventory", label: "Inventory", icon: Package },
    { key: "purchasing", label: "Purchasing", icon: Truck },
    { key: "ledger", label: "Stock ledger", icon: ClipboardList },
  ] },
  { label: "Money", items: [
    { key: "expenses", label: "Expenses", icon: Wallet },
    { key: "accounting", label: "Accounting", icon: Calculator },
    { key: "reports", label: "Reports", icon: ChartColumn },
  ] },
  { label: "People", items: [
    { key: "parties", label: "Customers & suppliers", icon: Users },
    { key: "crm", label: "Pipeline", icon: Target },
    { key: "hr", label: "HR", icon: UserRound },
    { key: "projects", label: "Projects", icon: Kanban },
  ] },
  { label: "Admin", items: [{ key: "settings", label: "Staff & settings", icon: Settings }] },
];
const ITEMS = GROUPS.flatMap((g) => g.items);

// Which role may open each module. It mirrors the API gates in lib/rbac.ts, so a module never
// appears for a role whose requests would be refused. Modules not listed are open to every staff role
// (sales, inventory, HR with its own-records view, and the dashboard without profit).
const ALLOWED: Partial<Record<TabKey, (role: Role) => boolean>> = {
  shifts: (r) => r !== "CASHIER",
  purchasing: (r) => can.managePurchasing(r),
  ledger: (r) => can.adjustStock(r),
  expenses: (r) => can.recordExpenses(r),
  accounting: (r) => can.manageAccounts(r),
  reports: (r) => can.seeProfitReports(r),
  parties: (r) => can.manageCustomers(r),
  crm: (r) => can.manageCrm(r),
  projects: (r) => can.manageProjects(r),
  settings: (r) => r !== "CASHIER",
};

function visibleGroups(role: Role) {
  return GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => (ALLOWED[i.key] ? ALLOWED[i.key]!(role) : true)) }))
    .filter((g) => g.items.length > 0);
}

// `rail` is the desktop and tablet sidebar: icons only up to 1024px, labels from 1024px.
// The phone drawer always shows labels.
function NavList({ tab, onPick, rail, role }: { tab: TabKey; onPick: (k: TabKey) => void; rail: boolean; role: Role }) {
  const groups = visibleGroups(role);
  return (
    <nav aria-label="Back office" className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.label}>
          <div className={`mb-1 px-3 text-xs font-medium text-muted ${rail ? "hidden lg:block" : ""}`}>{g.label}</div>
          <ul className="flex flex-col gap-0.5">
            {g.items.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onPick(key)}
                    aria-current={active ? "page" : undefined}
                    aria-label={label}
                    title={label}
                    className={`relative flex w-full items-center gap-3 rounded-control px-3 py-2 text-left text-sm font-medium ${
                      active ? "bg-card-2 text-ink" : "text-muted hover:bg-card-2 hover:text-ink"
                    } ${rail ? "justify-center lg:justify-start" : ""}`}
                  >
                    {active && <span aria-hidden className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-brand" />}
                    <Icon aria-hidden size={18} className="shrink-0" />
                    <span className={rail ? "hidden lg:inline" : ""}>{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    // A saved choice wins. Otherwise the page follows the device, through the CSS media query.
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
    const isDark = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(isDark);
  }, []);

  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
    setDark(!dark);
  }

  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className="rounded-control border border-line-strong bg-card p-2 text-ink hover:bg-card-2">
      {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </button>
  );
}

export function BackOffice() {
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    // Load the signed-in user and the business currency before any screen renders money.
    Promise.all([api<Me>("/api/v1/auth/me"), api<{ currencySymbol: string }>("/api/v1/business")])
      .then(([who, biz]) => {
        setDefaultCurrency(biz.currencySymbol);
        setMe(who);
      })
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawerOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  if (!me) return <div className="p-8 text-muted">Loading…</div>;
  const current = ITEMS.find((i) => i.key === tab) ?? ITEMS[0];

  async function signOut() {
    await api("/api/v1/auth/logout", { body: {} });
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-16 shrink-0 flex-col overflow-y-auto border-r border-line bg-card p-2 md:flex lg:w-60 lg:p-3">
        <div className="mb-4 hidden px-3 font-display text-lg text-ink lg:block">Back office</div>
        <NavList tab={tab} onPick={setTab} rail role={me.role} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-card px-3 py-2.5 sm:gap-3 sm:px-5">
          <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open menu" className="rounded-control p-2 text-ink hover:bg-card-2 md:hidden">
            <Menu size={22} aria-hidden />
          </button>
          <h1 className="min-w-0 flex-1 truncate font-display text-xl text-ink">{current.label}</h1>
          <span className="hidden text-sm text-muted sm:inline">{me.name} · {me.role.toLowerCase()}</span>
          <ThemeToggle />
          <button type="button" onClick={signOut} className={btnGhost}>Sign out</button>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
          {tab === "dashboard" && <Dashboard />}
          {tab === "inventory" && <Inventory role={me.role} />}
          {tab === "purchasing" && <Purchasing />}
          {tab === "ledger" && <Ledger />}
          {tab === "sales" && <SalesPanel role={me.role} />}
          {tab === "expenses" && <Expenses role={me.role} />}
          {tab === "shifts" && <ShiftsPanel />}
          {tab === "reports" && <ReportsPanel />}
          {tab === "parties" && <Parties />}
          {tab === "crm" && <Crm />}
          {tab === "accounting" && <Accounting />}
          {tab === "hr" && <HR me={me} />}
          {tab === "projects" && <Projects meId={me.id} />}
          {tab === "settings" && <StaffSettings role={me.role} />}
        </main>
      </div>

      {drawerOpen && (
        <>
          <div aria-hidden className="fixed inset-0 z-40 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-card p-3 shadow-pop">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-display text-lg text-ink">Back office</span>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu" className="rounded-control p-2 text-ink hover:bg-card-2">
                <X size={20} aria-hidden />
              </button>
            </div>
            <NavList tab={tab} onPick={(k) => { setTab(k); setDrawerOpen(false); }} rail={false} role={me.role} />
          </div>
        </>
      )}
    </div>
  );
}

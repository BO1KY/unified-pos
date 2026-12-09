"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { STAGE_PROBABILITY } from "../../lib/crm-rules";
import { btn, btnGhost, Card, input, money, Segmented, StatStrip, Stat, Table, toCentsInput } from "./shared";

type Stage = "NEW" | "QUALIFIED" | "PROPOSITION" | "WON" | "LOST";
type ActivityType = "CALL" | "MEETING" | "EMAIL" | "TODO";

const STAGES: { key: Stage; label: string }[] = [
  { key: "NEW", label: "New" },
  { key: "QUALIFIED", label: "Qualified" },
  { key: "PROPOSITION", label: "Proposition" },
  { key: "WON", label: "Won" },
  { key: "LOST", label: "Lost" },
];
const ACTIVITY_LABEL: Record<ActivityType, string> = { CALL: "Call", MEETING: "Meeting", EMAIL: "Email", TODO: "To do" };

type Owner = { id: string; name: string; role: string };
type Activity = {
  id: string;
  type: ActivityType;
  summary: string;
  dueAt: string;
  done: boolean;
  assignee: { id: string; name: string } | null;
};
type Lead = {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  title: string;
  source: string | null;
  expectedRevenue: number;
  probability: number;
  stage: Stage;
  ownerId: string | null;
  expectedCloseAt: string | null;
  notes: string | null;
  customerId: string | null;
  owner: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  openActivities: number;
  nextDueAt: string | null;
};
type LeadDetail = Omit<Lead, "openActivities" | "nextDueAt"> & { activities: Activity[] };
type OpenActivity = Activity & { lead: { id: string; name: string; company: string | null; title: string } };

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const dayOnly = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const isPast = (iso: string) => new Date(iso).getTime() < Date.now();

export function Crm() {
  const [view, setView] = useState<"pipeline" | "activities">("pipeline");
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [panel, setPanel] = useState<{ leadId: string | null } | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setLeads(await api<Lead[]>("/api/v1/crm/leads"));
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load();
    api<Owner[]>("/api/v1/crm/owners").then(setOwners).catch(() => setOwners([]));
  }, []);

  const all = leads ?? [];
  const open = all.filter((l) => l.stage !== "WON" && l.stage !== "LOST");
  const openValue = open.reduce((s, l) => s + l.expectedRevenue, 0);
  const weighted = open.reduce((s, l) => s + Math.round((l.expectedRevenue * l.probability) / 100), 0);
  const wonCount = all.filter((l) => l.stage === "WON").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          options={[{ key: "pipeline", label: "Pipeline" }, { key: "activities", label: "Activities" }]}
          value={view}
          onChange={setView}
        />
        <button type="button" onClick={() => setPanel({ leadId: null })} className={btn}>New lead</button>
      </div>

      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}

      {view === "pipeline" && (
        <>
          <StatStrip>
            <Stat label="Open leads" value={String(open.length)} />
            <Stat label="Open value" value={money(openValue)} />
            <Stat label="Weighted forecast" value={money(weighted)} />
            <Stat label="Won" value={String(wonCount)} />
          </StatStrip>

          {/* On phones the stages scroll sideways; from 1024px they sit side by side. */}
          <div className="-mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-2 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
            {STAGES.map((s) => {
              const items = all.filter((l) => l.stage === s.key);
              const total = items.reduce((sum, l) => sum + l.expectedRevenue, 0);
              return (
                <section key={s.key} aria-label={s.label} className="flex w-64 shrink-0 snap-start flex-col gap-2 rounded-panel border border-line bg-card-2 p-2 lg:w-auto">
                  <div className="flex items-baseline justify-between gap-2 px-1 pt-1">
                    <h2 className="min-w-0 truncate font-display text-lg text-ink">{s.label}</h2>
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted">{items.length} · {money(total)}</span>
                  </div>
                  {items.length === 0 && <p className="px-1 py-6 text-center text-sm text-muted">No leads here</p>}
                  {items.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setPanel({ leadId: l.id })}
                      className="flex flex-col gap-1 rounded-control border border-line bg-card p-3 text-left hover:border-line-strong"
                    >
                      <span className="font-medium text-ink">{l.title}</span>
                      <span className="text-sm text-muted">{l.company ? `${l.name}, ${l.company}` : l.name}</span>
                      <span className="flex flex-wrap items-baseline justify-between gap-2 pt-1 text-sm">
                        <span className="font-display text-base text-ink tabular-nums">{money(l.expectedRevenue)}</span>
                        <span className="text-muted">{l.stage === "LOST" ? "Lost" : `${l.probability}%`}</span>
                      </span>
                      {l.nextDueAt && (
                        <span className={`text-xs ${isPast(l.nextDueAt) ? "font-semibold text-danger" : "text-muted"}`}>
                          Next: {when(l.nextDueAt)}
                        </span>
                      )}
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        </>
      )}

      {view === "activities" && <ActivityList onChanged={load} />}

      {panel && (
        <LeadPanel
          leadId={panel.leadId}
          owners={owners}
          onClose={() => setPanel(null)}
          onSaved={() => { setPanel(null); load(); }}
        />
      )}
    </div>
  );
}

// Side panel to create or edit a lead, with its activities and the convert-to-customer step.
function LeadPanel({ leadId, owners, onClose, onSaved }: { leadId: string | null; owners: Owner[]; onClose: () => void; onSaved: () => void }) {
  const [detail, setDetail] = useState<LeadDetail | null>(null);
  const [loading, setLoading] = useState(leadId !== null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "", company: "", email: "", phone: "", title: "", source: "", expectedRevenue: "0",
    probability: "10", stage: "NEW" as Stage, ownerId: "", expectedCloseAt: "", notes: "",
  });
  const [probabilityEdited, setProbabilityEdited] = useState(false);
  const [act, setAct] = useState({ type: "CALL" as ActivityType, summary: "", dueAt: "" });

  useEffect(() => {
    if (!leadId) return;
    api<LeadDetail>(`/api/v1/crm/leads/${leadId}`)
      .then((d) => {
        setDetail(d);
        setForm({
          name: d.name, company: d.company ?? "", email: d.email ?? "", phone: d.phone ?? "", title: d.title,
          source: d.source ?? "", expectedRevenue: String(d.expectedRevenue / 100), probability: String(d.probability),
          stage: d.stage, ownerId: d.ownerId ?? "", expectedCloseAt: d.expectedCloseAt ? d.expectedCloseAt.slice(0, 10) : "",
          notes: d.notes ?? "",
        });
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [leadId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Typing a probability makes it the value that is saved, even if the stage changes later.
  const set = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key === "probability") setProbabilityEdited(true);
  };

  // Changing the stage shows that stage's default, unless the user already set a probability.
  function changeStage(next: Stage) {
    setForm((f) => ({ ...f, stage: next, probability: probabilityEdited ? f.probability : String(STAGE_PROBABILITY[next]) }));
  }

  async function save() {
    setError("");
    if (form.name.trim().length < 2 || form.title.trim().length < 2) {
      setError("Enter the contact name and what is being sold.");
      return;
    }
    const body = {
      name: form.name.trim(),
      company: form.company.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      title: form.title.trim(),
      source: form.source.trim() || null,
      expectedRevenue: toCentsInput(form.expectedRevenue),
      stage: form.stage,
      ownerId: form.ownerId || null,
      expectedCloseAt: form.expectedCloseAt ? new Date(`${form.expectedCloseAt}T12:00:00`).toISOString() : null,
      notes: form.notes.trim() || null,
      ...(probabilityEdited ? { probability: Number(form.probability) } : {}),
    };
    try {
      if (leadId) await api(`/api/v1/crm/leads/${leadId}`, { method: "PATCH", body });
      else await api("/api/v1/crm/leads", { body });
      onSaved();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function addActivity() {
    setError("");
    if (!leadId) return;
    if (act.summary.trim().length < 2 || !act.dueAt) {
      setError("Add a summary and a due time for the activity.");
      return;
    }
    try {
      await api("/api/v1/crm/activities", {
        body: { leadId, type: act.type, summary: act.summary.trim(), dueAt: new Date(act.dueAt).toISOString() },
      });
      setAct({ type: act.type, summary: "", dueAt: "" });
      const fresh = await api<LeadDetail>(`/api/v1/crm/leads/${leadId}`);
      setDetail(fresh);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function toggleActivity(a: Activity) {
    setError("");
    try {
      await api(`/api/v1/crm/activities/${a.id}`, { method: "PATCH", body: { done: !a.done } });
      if (leadId) setDetail(await api<LeadDetail>(`/api/v1/crm/leads/${leadId}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function removeActivity(a: Activity) {
    setError("");
    try {
      await api(`/api/v1/crm/activities/${a.id}`, { method: "DELETE" });
      if (leadId) setDetail(await api<LeadDetail>(`/api/v1/crm/leads/${leadId}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function convert() {
    if (!leadId) return;
    setError("");
    try {
      await api(`/api/v1/crm/leads/${leadId}/convert`, { body: {} });
      setDetail(await api<LeadDetail>(`/api/v1/crm/leads/${leadId}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  const field = (label: string, key: keyof typeof form, type = "text") => (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <input type={type} value={form[key]} onChange={(e) => set(key, e.target.value)} className={input} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={leadId ? "Edit lead" : "New lead"}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col gap-5 overflow-y-auto bg-card p-4 shadow-pop sm:p-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl text-ink">{leadId ? "Edit lead" : "New lead"}</h2>
          <button type="button" onClick={onClose} className={btnGhost}>Close</button>
        </div>

        {loading && <p className="text-muted">Loading…</p>}
        {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}

        {!loading && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {field("Contact name", "name")}
              {field("Company", "company")}
              <div className="sm:col-span-2">{field("What is being sold", "title")}</div>
              {field("Email", "email", "email")}
              {field("Phone", "phone", "tel")}
              {field("Expected value", "expectedRevenue", "number")}
              {field("Chance of winning (%)", "probability", "number")}
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Stage</span>
                <select value={form.stage} onChange={(e) => changeStage(e.target.value as Stage)} className={input}>
                  {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Owner</span>
                <select value={form.ownerId} onChange={(e) => set("ownerId", e.target.value)} className={input}>
                  <option value="">No owner</option>
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
              {field("Expected close date", "expectedCloseAt", "date")}
              {field("Source", "source")}
            </div>
            <label className="block text-sm">
              <span className="mb-1 block text-muted">Notes</span>
              <textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} className={input} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={save} className={btn}>Save lead</button>
            </div>

            {leadId && detail && (
              <>
                <Card title="Customer">
                  {detail.customer ? (
                    <p className="text-sm">This lead is the customer <span className="font-semibold">{detail.customer.name}</span>.</p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm text-muted">Create a customer account to sell to this lead on account.</p>
                      <button type="button" onClick={convert} className={btnGhost}>Create customer</button>
                    </div>
                  )}
                </Card>

                <Card title="Activities">
                  {detail.activities.length === 0 && <p className="text-sm text-muted">No activities yet.</p>}
                  <ul className="flex flex-col divide-y divide-line">
                    {detail.activities.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                        <label className="flex min-w-0 flex-1 items-start gap-3 text-sm">
                          <input type="checkbox" checked={a.done} onChange={() => toggleActivity(a)} className="mt-1" />
                          <span className="min-w-0">
                            <span className={`block font-medium ${a.done ? "text-muted line-through" : "text-ink"}`}>{a.summary}</span>
                            <span className={`block text-xs ${!a.done && isPast(a.dueAt) ? "font-semibold text-danger" : "text-muted"}`}>
                              {ACTIVITY_LABEL[a.type]} · {when(a.dueAt)}{a.assignee ? ` · ${a.assignee.name}` : ""}
                            </span>
                          </span>
                        </label>
                        <button type="button" onClick={() => removeActivity(a)} className="text-sm text-muted underline hover:text-danger">Remove</button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted">Type</span>
                      <select value={act.type} onChange={(e) => setAct({ ...act, type: e.target.value as ActivityType })} className={input}>
                        {(Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((t) => <option key={t} value={t}>{ACTIVITY_LABEL[t]}</option>)}
                      </select>
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted">Due</span>
                      <input type="datetime-local" value={act.dueAt} onChange={(e) => setAct({ ...act, dueAt: e.target.value })} className={input} />
                    </label>
                    <div className="sm:col-span-2">
                      <label className="block text-sm">
                        <span className="mb-1 block text-muted">Summary</span>
                        <input value={act.summary} onChange={(e) => setAct({ ...act, summary: e.target.value })} placeholder="For example: send the tasting menu" className={input} />
                      </label>
                    </div>
                    <div className="sm:col-span-2">
                      <button type="button" onClick={addActivity} className={btnGhost}>Add activity</button>
                    </div>
                  </div>
                </Card>
              </>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

// Every open activity across leads, or only the overdue ones. Marking one done removes it from the list.
function ActivityList({ onChanged }: { onChanged: () => void }) {
  const [scope, setScope] = useState<"open" | "overdue">("open");
  const [items, setItems] = useState<OpenActivity[] | null>(null);
  const [error, setError] = useState("");

  async function load(s: "open" | "overdue") {
    try {
      setItems(await api<OpenActivity[]>(`/api/v1/crm/activities?scope=${s}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => { load(scope); }, [scope]);

  async function markDone(a: OpenActivity) {
    setError("");
    try {
      await api(`/api/v1/crm/activities/${a.id}`, { method: "PATCH", body: { done: true } });
      await load(scope);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card
      title="Activities"
      action={
        <Segmented
          options={[{ key: "open", label: "All open" }, { key: "overdue", label: "Overdue" }]}
          value={scope}
          onChange={setScope}
        />
      }
    >
      {error && <p role="alert" className="mb-3 rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {items === null ? (
        <p className="text-muted">Loading…</p>
      ) : (
        <Table
          head={["Due", "Type", "Activity", "Lead", "Assigned to", ""]}
          rows={items.map((a) => [
            <span key="d" className={isPast(a.dueAt) ? "font-semibold text-danger" : ""}>{dayOnly(a.dueAt)}</span>,
            ACTIVITY_LABEL[a.type],
            a.summary,
            a.lead.company ? `${a.lead.name}, ${a.lead.company}` : a.lead.name,
            a.assignee?.name ?? "Unassigned",
            <button key="m" type="button" onClick={() => markDone(a)} className="text-brand underline">Mark done</button>,
          ])}
        />
      )}
    </Card>
  );
}

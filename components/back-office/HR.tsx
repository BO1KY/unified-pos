"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { btn, btnGhost, Card, input, Segmented, Table } from "./shared";

type Role = "ADMIN" | "MANAGER" | "CASHIER";
type Me = { id: string; name: string; role: Role };
type Tab = "attendance" | "leave" | "employees";

type Employee = {
  id: string; name: string; email: string | null; phone: string | null; jobTitle: string | null;
  department: string | null; startDate: string | null; isActive: boolean; userId: string | null;
  user: { id: string; name: string } | null;
};
type LeaveType = { id: string; name: string; daysPerYear: number; isArchived: boolean };
type LeaveRequest = {
  id: string; startDate: string; endDate: string; days: number; reason: string | null;
  status: "PENDING" | "APPROVED" | "REFUSED" | "CANCELLED"; decisionNote: string | null;
  employee: { id: string; name: string }; leaveType: { id: string; name: string }; decidedBy: { name: string } | null;
};
type Attendance = { id: string; date: string; checkIn: string; checkOut: string | null; employee: { id: string; name: string } };
type Balance = {
  employeeId: string; employeeName: string; leaveTypeId: string; leaveTypeName: string; year: string;
  allowance: number; taken: number; pending: number; remaining: number;
};
type Owner = { id: string; name: string; role: string };
type Summary = { today: string; employee: { id: string; name: string } | null; attendance: { checkIn: string; checkOut: string | null } | null };

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymdOf(d); };
const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const timeText = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: "short" });
const hoursOf = (checkIn: string, checkOut: string | null) =>
  checkOut ? ((Date.parse(checkOut) - Date.parse(checkIn)) / 3_600_000).toFixed(2) : "—";
const STATUS: Record<LeaveRequest["status"], string> = { PENDING: "Pending", APPROVED: "Approved", REFUSED: "Refused", CANCELLED: "Cancelled" };

export function HR({ me }: { me: Me }) {
  const manager = me.role !== "CASHIER";
  const [tab, setTab] = useState<Tab>("attendance");
  const options: { key: Tab; label: string }[] = [
    { key: "attendance", label: "Attendance" },
    { key: "leave", label: "Leave" },
    ...(manager ? [{ key: "employees" as Tab, label: "Employees" }] : []),
  ];
  return (
    <div className="space-y-6">
      <Segmented label="HR view" options={options} value={tab} onChange={setTab} />
      {tab === "attendance" && <AttendanceTab manager={manager} />}
      {tab === "leave" && <LeaveTab manager={manager} />}
      {tab === "employees" && manager && <EmployeesTab />}
    </div>
  );
}

// ---------- Attendance ----------

function AttendanceTab({ manager }: { manager: boolean }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(daysAgo(0));
  const [rows, setRows] = useState<Attendance[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadSummary() {
    setSummary(await api<Summary>("/api/v1/hr/me"));
  }
  async function loadRows() {
    try {
      setRows(await api<Attendance[]>(`/api/v1/hr/attendance?from=${from}&to=${to}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    loadSummary().catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => { loadRows(); }, [from, to]);

  async function punch(kind: "check-in" | "check-out") {
    setError("");
    setBusy(true);
    try {
      await api(`/api/v1/hr/attendance/${kind}`, { body: {} });
      await loadSummary();
      await loadRows();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const checkedIn = !!summary?.attendance;
  const checkedOut = !!summary?.attendance?.checkOut;

  return (
    <div className="space-y-6">
      <Card title="Your day">
        {summary === null ? (
          <p className="text-muted">Loading…</p>
        ) : !summary.employee ? (
          <p className="text-sm text-muted">Your login is not linked to an employee record yet. A manager can link it under Employees.</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm">
              <p className="font-semibold text-ink">{summary.employee.name}</p>
              <p className="text-muted">
                {!checkedIn && "Not checked in today."}
                {checkedIn && !checkedOut && `Checked in at ${timeText(summary.attendance!.checkIn)}.`}
                {checkedOut && `Worked ${hoursOf(summary.attendance!.checkIn, summary.attendance!.checkOut)} hours today.`}
              </p>
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => punch("check-in")} disabled={busy || checkedIn} className={btn}>Check in</button>
              <button type="button" onClick={() => punch("check-out")} disabled={busy || !checkedIn || checkedOut} className={btnGhost}>Check out</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      </Card>

      <Card title={manager ? "Attendance" : "Your attendance"}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} />
          </label>
        </div>
        {rows === null ? (
          <p className="text-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted">No attendance in these dates.</p>
        ) : (
          <Table
            head={["Date", "Person", "In", "Out", "Hours"]}
            rows={rows.map((r) => [
              dateText(r.date),
              r.employee.name,
              timeText(r.checkIn),
              r.checkOut ? timeText(r.checkOut) : "—",
              hoursOf(r.checkIn, r.checkOut),
            ])}
          />
        )}
      </Card>
    </div>
  );
}

// ---------- Leave ----------

function LeaveTab({ manager }: { manager: boolean }) {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[] | null>(null);
  const [balances, setBalances] = useState<Balance[] | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING">("ALL");
  const [ownId, setOwnId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadAll() {
    try {
      const [t, r, b] = await Promise.all([
        api<LeaveType[]>(`/api/v1/hr/leave-types${manager ? "?includeArchived=1" : ""}`),
        api<LeaveRequest[]>(`/api/v1/hr/leave-requests${statusFilter === "PENDING" ? "?status=PENDING" : ""}`),
        api<Balance[]>(`/api/v1/hr/leave-balances?year=${year}`),
      ]);
      setTypes(t);
      setRequests(r);
      setBalances(b);
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    api<Summary>("/api/v1/hr/me").then((s) => setOwnId(s.employee?.id ?? null)).catch(() => setOwnId(null));
    if (manager) api<Employee[]>("/api/v1/hr/employees").then((e) => setEmployees(e.filter((x) => x.isActive))).catch(() => setEmployees([]));
  }, [manager]);

  useEffect(() => { loadAll(); }, [year, statusFilter]);

  async function decide(r: LeaveRequest, decision: "APPROVE" | "REFUSE" | "CANCEL") {
    setError("");
    setNotice("");
    let note: string | undefined;
    if (decision === "APPROVE" && !window.confirm(`Approve ${r.days} day(s) of ${r.leaveType.name} for ${r.employee.name}?`)) return;
    if (decision === "CANCEL" && !window.confirm(`Cancel this leave for ${r.employee.name}?`)) return;
    if (decision === "REFUSE") {
      note = window.prompt("Why is this leave refused? The person will see this reason.") ?? undefined;
      if (!note || note.trim().length < 2) return;
    }
    try {
      await api(`/api/v1/hr/leave-requests/${r.id}`, { method: "PATCH", body: { decision, note: note?.trim() } });
      setNotice(decision === "APPROVE" ? "Leave approved." : decision === "REFUSE" ? "Leave refused." : "Leave cancelled.");
      loadAll();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="space-y-6">
      <RequestForm types={types} employees={manager ? employees : []} onSaved={() => { setNotice("Leave request sent."); loadAll(); }} onError={setError} />

      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-control bg-success/10 p-3 text-sm text-success">{notice}</p>}

      <Card title="Requests" action={
        <Segmented label="Show" options={[{ key: "ALL" as const, label: "All" }, { key: "PENDING" as const, label: "Pending" }]} value={statusFilter} onChange={setStatusFilter} />
      }>
        {requests === null ? (
          <p className="text-muted">Loading…</p>
        ) : requests.length === 0 ? (
          <p className="text-sm text-muted">No requests here.</p>
        ) : (
          <Table
            head={["Dates", "Person", "Type", "Days", "Status", ""]}
            rows={requests.map((r) => [
              `${dateText(r.startDate)} – ${dateText(r.endDate)}`,
              r.employee.name,
              r.leaveType.name,
              String(r.days),
              <span key="s">
                {STATUS[r.status]}
                {r.decidedBy && <span className="block text-xs text-muted">by {r.decidedBy.name}</span>}
                {r.decisionNote && <span className="block text-xs text-muted">“{r.decisionNote}”</span>}
              </span>,
              <span key="a" className="flex flex-wrap gap-3">
                {manager && r.status === "PENDING" && (
                  <>
                    <button type="button" onClick={() => decide(r, "APPROVE")} className="text-brand underline">Approve</button>
                    <button type="button" onClick={() => decide(r, "REFUSE")} className="text-danger underline">Refuse</button>
                  </>
                )}
                {((manager && r.status === "APPROVED") || (r.status === "PENDING" && r.employee.id === ownId)) && (
                  <button type="button" onClick={() => decide(r, "CANCEL")} className="text-muted underline">Cancel</button>
                )}
              </span>,
            ])}
          />
        )}
      </Card>

      <Card title="Leave left" action={
        <label className="flex items-center gap-2 text-sm text-muted">
          Year
          <input type="number" min="2000" max="2100" value={year} onChange={(e) => setYear(e.target.value)} className={`${input} w-28`} />
        </label>
      }>
        {balances === null ? (
          <p className="text-muted">Loading…</p>
        ) : balances.length === 0 ? (
          <p className="text-sm text-muted">No leave types to show. {manager ? "Add one below." : ""}</p>
        ) : (
          <Table
            head={["Person", "Leave", "Allowed", "Taken", "Pending", "Left"]}
            rows={balances.map((b) => [b.employeeName, b.leaveTypeName, String(b.allowance), String(b.taken), String(b.pending), <span key="l" className={b.remaining < 0 ? "font-semibold text-danger" : ""}>{b.remaining}</span>])}
          />
        )}
      </Card>

      {manager && <LeaveTypes types={types} onChanged={loadAll} onError={setError} />}
    </div>
  );
}

function RequestForm({ types, employees, onSaved, onError }: { types: LeaveType[]; employees: Employee[]; onSaved: () => void; onError: (m: string) => void }) {
  const active = types.filter((t) => !t.isArchived);
  const [form, setForm] = useState({ leaveTypeId: "", startDate: "", endDate: "", reason: "", employeeId: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function send() {
    setBusy(true);
    onError("");
    try {
      await api("/api/v1/hr/leave-requests", {
        body: {
          leaveTypeId: form.leaveTypeId,
          startDate: form.startDate,
          endDate: form.endDate,
          reason: form.reason.trim() || null,
          ...(form.employeeId ? { employeeId: form.employeeId } : {}),
        },
      });
      setForm({ leaveTypeId: "", startDate: "", endDate: "", reason: "", employeeId: "" });
      onSaved();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = form.leaveTypeId && form.startDate && form.endDate && form.endDate >= form.startDate;
  return (
    <Card title="Request leave">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {employees.length > 0 && (
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-muted">For</span>
            <select value={form.employeeId} onChange={(e) => set("employeeId", e.target.value)} className={input}>
              <option value="">Me</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
        )}
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Leave type</span>
          <select value={form.leaveTypeId} onChange={(e) => set("leaveTypeId", e.target.value)} className={input}>
            <option value="">Choose a type</option>
            {active.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Reason (optional)</span>
          <input value={form.reason} onChange={(e) => set("reason", e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">First day</span>
          <input type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Last day</span>
          <input type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} className={input} />
        </label>
      </div>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={send} disabled={!ready || busy} className={btn}>Send request</button>
      </div>
    </Card>
  );
}

function LeaveTypes({ types, onChanged, onError }: { types: LeaveType[]; onChanged: () => void; onError: (m: string) => void }) {
  const [form, setForm] = useState({ name: "", daysPerYear: "10" });
  async function run(action: () => Promise<unknown>) {
    onError("");
    try {
      await action();
      onChanged();
    } catch (e) {
      onError(errorText(e));
    }
  }
  return (
    <Card title="Leave types">
      <Table
        head={["Name", "Days a year", "Status", ""]}
        rows={types.map((t) => [
          t.name,
          String(t.daysPerYear),
          t.isArchived ? "Archived" : "Active",
          <button key="a" type="button" className="text-brand underline" onClick={() => run(() => api(`/api/v1/hr/leave-types/${t.id}`, { method: "PATCH", body: { isArchived: !t.isArchived } }))}>
            {t.isArchived ? "Restore" : "Archive"}
          </button>,
        ])}
      />
      <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sick leave" className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Days a year</span>
          <input type="number" min="0" value={form.daysPerYear} onChange={(e) => setForm({ ...form, daysPerYear: e.target.value })} className={input} />
        </label>
        <button
          type="button"
          disabled={form.name.trim().length < 2}
          onClick={() => run(async () => {
            await api("/api/v1/hr/leave-types", { body: { name: form.name.trim(), daysPerYear: Number(form.daysPerYear) || 0 } });
            setForm({ name: "", daysPerYear: "10" });
          })}
          className={btn}
        >
          Add type
        </button>
      </div>
    </Card>
  );
}

// ---------- Employees ----------

const blankEmployee = { name: "", email: "", phone: "", jobTitle: "", department: "", startDate: "", userId: "" };

function EmployeesTab() {
  const [rows, setRows] = useState<Employee[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [editing, setEditing] = useState<Employee | "new" | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setRows(await api<Employee[]>("/api/v1/hr/employees"));
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => {
    load();
    api<Owner[]>("/api/v1/crm/owners").then(setOwners).catch(() => setOwners([]));
  }, []);

  async function toggleActive(e: Employee) {
    setError("");
    try {
      await api(`/api/v1/hr/employees/${e.id}`, { method: "PATCH", body: { isActive: !e.isActive } });
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button type="button" onClick={() => setEditing("new")} className={btn}>Add employee</button>
      </div>
      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {editing && (
        <EmployeeForm
          employee={editing === "new" ? null : editing}
          owners={owners}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
          onError={setError}
        />
      )}
      <Card title="Employees">
        {rows === null ? (
          <p className="text-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted">No employees yet. Add the people who work here.</p>
        ) : (
          <Table
            head={["Name", "Job", "Department", "Login", "Status", ""]}
            rows={rows.map((e) => [
              e.name,
              e.jobTitle ?? "—",
              e.department ?? "—",
              e.user?.name ?? "Not linked",
              e.isActive ? "Active" : "Inactive",
              <span key="a" className="flex flex-wrap gap-3">
                <button type="button" onClick={() => setEditing(e)} className="text-brand underline">Edit</button>
                <button type="button" onClick={() => toggleActive(e)} className="text-muted underline">{e.isActive ? "Deactivate" : "Reactivate"}</button>
              </span>,
            ])}
          />
        )}
      </Card>
    </div>
  );
}

function EmployeeForm({ employee, owners, onCancel, onSaved, onError }: {
  employee: Employee | null; owners: Owner[]; onCancel: () => void; onSaved: () => void; onError: (m: string) => void;
}) {
  const [form, setForm] = useState(
    employee
      ? {
          name: employee.name, email: employee.email ?? "", phone: employee.phone ?? "", jobTitle: employee.jobTitle ?? "",
          department: employee.department ?? "", startDate: employee.startDate ? employee.startDate.slice(0, 10) : "", userId: employee.userId ?? "",
        }
      : blankEmployee,
  );
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setBusy(true);
    onError("");
    const body = {
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      jobTitle: form.jobTitle.trim() || null,
      department: form.department.trim() || null,
      startDate: form.startDate || null,
      userId: form.userId || null,
    };
    try {
      if (employee) await api(`/api/v1/hr/employees/${employee.id}`, { method: "PATCH", body });
      else await api("/api/v1/hr/employees", { body });
      onSaved();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={employee ? `Edit ${employee.name}` : "New employee"}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-muted">Full name</span><input value={form.name} onChange={(e) => set("name", e.target.value)} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Email</span><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Phone</span><input type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Job title</span><input value={form.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Department</span><input value={form.department} onChange={(e) => set("department", e.target.value)} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Start date</span><input type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} className={input} /></label>
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1 block text-muted">Login (for check-in and leave requests)</span>
          <select value={form.userId} onChange={(e) => set("userId", e.target.value)} className={input}>
            <option value="">No login</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.role.toLowerCase()})</option>)}
          </select>
        </label>
      </div>
      <div className="mt-4 flex justify-end gap-3">
        <button type="button" onClick={onCancel} className={btnGhost}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || form.name.trim().length < 2} className={btn}>Save employee</button>
      </div>
    </Card>
  );
}

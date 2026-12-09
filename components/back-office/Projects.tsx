"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { STAGE_LABEL, TASK_PRIORITIES, TASK_STAGES, isOverdue } from "../../lib/projects";
import { btn, btnGhost, Card, input } from "./shared";

type Stage = (typeof TASK_STAGES)[number];
type Priority = (typeof TASK_PRIORITIES)[number];
type Project = { id: string; name: string; description: string | null; isArchived: boolean; openTasks: number; doneTasks: number };
type Task = {
  id: string; projectId: string; title: string; description: string | null; stage: Stage; priority: Priority;
  assigneeId: string | null; dueDate: string | null; completedAt: string | null;
  assignee: { id: string; name: string } | null;
};
type Owner = { id: string; name: string; role: string };

const PRIORITY_LABEL: Record<Priority, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const pad = (n: number) => String(n).padStart(2, "0");
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// Due dates are stored at noon UTC, so the first ten characters are the calendar day.
const dueYmd = (iso: string | null) => (iso ? iso.slice(0, 10) : null);
const dueText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : null);

export function Projects({ meId }: { meId: string }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState<string>("");
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [assignee, setAssignee] = useState<string>("");
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");

  async function loadProjects() {
    try {
      const list = await api<Project[]>(`/api/v1/projects${showArchived ? "?includeArchived=1" : ""}`);
      setProjects(list);
      if (!list.some((p) => p.id === projectId)) setProjectId(list[0]?.id ?? "");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function loadTasks() {
    if (!projectId) {
      setTasks([]);
      return;
    }
    try {
      setTasks(await api<Task[]>(`/api/v1/tasks?projectId=${projectId}${assignee ? `&assigneeId=${assignee}` : ""}`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    api<Owner[]>("/api/v1/crm/owners").then(setOwners).catch(() => setOwners([]));
  }, []);
  useEffect(() => { loadProjects(); }, [showArchived]);
  useEffect(() => { loadTasks(); }, [projectId, assignee]);

  const project = projects?.find((p) => p.id === projectId) ?? null;
  const today = todayYmd();

  async function mutate(action: () => Promise<unknown>, after?: () => void) {
    setError("");
    try {
      await action();
      after?.();
      loadTasks();
      loadProjects();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Project</span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={input}>
            {(projects ?? []).length === 0 && <option value="">No projects yet</option>}
            {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.isArchived ? " (archived)" : ""}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-muted">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>

      <NewProject onCreated={(id) => { setProjectId(id); loadProjects(); }} onError={setError} />

      {project && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">{project.openTasks} open · {project.doneTasks} done{project.description ? ` · ${project.description}` : ""}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted">
              Show
              <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={`${input} w-auto`}>
                <option value="">Everyone</option>
                <option value={meId}>Assigned to me</option>
                {owners.filter((o) => o.id !== meId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <button
              type="button"
              onClick={() => mutate(() => api(`/api/v1/projects/${project.id}`, { method: "PATCH", body: { isArchived: !project.isArchived } }))}
              className={btnGhost}
            >
              {project.isArchived ? "Restore project" : "Archive project"}
            </button>
          </div>
        </div>
      )}

      {project && !project.isArchived && (
        <NewTask projectId={project.id} owners={owners} onCreated={() => mutate(async () => {})} onError={setError} />
      )}

      {/* Below 1280px the stages scroll sideways so each column stays readable; from 1280px they sit side by side. */}
      {project && (
        <div className="-mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-2 xl:mx-0 xl:grid xl:grid-cols-4 xl:overflow-visible xl:px-0">
          {TASK_STAGES.map((stage) => {
            const items = (tasks ?? []).filter((t) => t.stage === stage);
            return (
              <section key={stage} aria-label={STAGE_LABEL[stage]} className="flex w-72 shrink-0 snap-start flex-col gap-2 rounded-panel border border-line bg-card-2 p-2 xl:w-auto">
                <div className="flex items-baseline justify-between gap-2 px-1 pt-1">
                  <h2 className="min-w-0 truncate font-display text-lg text-ink">{STAGE_LABEL[stage]}</h2>
                  <span className="shrink-0 whitespace-nowrap text-xs text-muted">{items.length}</span>
                </div>
                {tasks === null && <p className="px-1 py-4 text-sm text-muted">Loading…</p>}
                {tasks !== null && items.length === 0 && <p className="px-1 py-6 text-center text-sm text-muted">Nothing here</p>}
                {items.map((t) => {
                  const late = isOverdue(t.stage, dueYmd(t.dueDate), today);
                  return (
                    <article key={t.id} className="flex flex-col gap-2 rounded-control border border-line bg-card p-3">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-medium text-ink">{t.title}</h3>
                        <span className={`shrink-0 rounded-control px-2 py-0.5 text-xs font-semibold ${t.priority === "URGENT" || t.priority === "HIGH" ? "bg-danger/10 text-danger" : "bg-card-2 text-muted"}`}>
                          {PRIORITY_LABEL[t.priority]}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
                        {t.assignee ? t.assignee.name : "Unassigned"}
                        {t.dueDate && <span className={late ? " font-semibold text-danger" : ""}> · Due {dueText(t.dueDate)}{late ? " (late)" : ""}</span>}
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        <select aria-label="Move to stage" value={t.stage} onChange={(e) => mutate(() => api(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { stage: e.target.value } }))} className={input}>
                          {TASK_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                        </select>
                        <select aria-label="Priority" value={t.priority} onChange={(e) => mutate(() => api(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { priority: e.target.value } }))} className={input}>
                          {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                        </select>
                        <select aria-label="Assignee" value={t.assigneeId ?? ""} onChange={(e) => mutate(() => api(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { assigneeId: e.target.value || null } }))} className={input}>
                          <option value="">Unassigned</option>
                          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </select>
                      </div>
                      <div className="flex justify-end">
                        <button type="button" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) mutate(() => api(`/api/v1/tasks/${t.id}`, { method: "DELETE" })); }} className="text-sm text-muted underline hover:text-danger">Delete</button>
                      </div>
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NewProject({ onCreated, onError }: { onCreated: (id: string) => void; onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    onError("");
    try {
      const p = await api<Project>("/api/v1/projects", { body: { name: form.name.trim(), description: form.description.trim() || null } });
      setForm({ name: "", description: "" });
      setOpen(false);
      onCreated(p.id);
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (!open) return <div className="flex justify-end"><button type="button" onClick={() => setOpen(true)} className={btnGhost}>New project</button></div>;
  return (
    <Card title="New project">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-muted">Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Description (optional)</span><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={input} /></label>
      </div>
      <div className="mt-4 flex justify-end gap-3">
        <button type="button" onClick={() => setOpen(false)} className={btnGhost}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || form.name.trim().length < 2} className={btn}>Create project</button>
      </div>
    </Card>
  );
}

function NewTask({ projectId, owners, onCreated, onError }: { projectId: string; owners: Owner[]; onCreated: () => void; onError: (m: string) => void }) {
  const [form, setForm] = useState({ title: "", priority: "NORMAL" as Priority, assigneeId: "", dueDate: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    onError("");
    try {
      await api("/api/v1/tasks", {
        body: {
          projectId,
          title: form.title.trim(),
          priority: form.priority,
          assigneeId: form.assigneeId || null,
          dueDate: form.dueDate || null,
        },
      });
      setForm({ title: "", priority: "NORMAL", assigneeId: "", dueDate: "" });
      onCreated();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Add a task">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto] xl:items-end">
        <label className="block text-sm sm:col-span-2 xl:col-span-1"><span className="mb-1 block text-muted">Task</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Write the menu copy" className={input} /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Priority</span>
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })} className={input}>
            {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
        </label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Assignee</span>
          <select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })} className={input}>
            <option value="">Unassigned</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Due</span><input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={input} /></label>
        <button type="button" onClick={save} disabled={busy || form.title.trim().length < 2} className={btn}>Add task</button>
      </div>
    </Card>
  );
}

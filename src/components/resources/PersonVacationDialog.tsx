"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { summarizeVacationRanges, summarizeVacationTotal, type VacationSpan } from "@/lib/planner/personCapacity";
import type { Config } from "@/lib/scheduler/types";

type Props = {
  name: string;
  accountId: string;
  vacations: VacationSpan[];
  canEdit: boolean;
  config: Config;
  squadHeaders: Record<string, string>;
  onClose: () => void;
  onSaved: () => void;
};

const formatDay = (value: string) => {
  const parsed = parseISO(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return format(parsed, "EEE d MMM yyyy");
};

/**
 * One person's days off: the saved list, an add form that clears after save, and edit on each row.
 */
export function PersonVacationDialog({
  name,
  accountId,
  vacations,
  canEdit,
  config,
  squadHeaders,
  onClose,
  onSaved,
}: Props) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizeVacationRanges(config, vacations);
  const total = summarizeVacationTotal(config, vacations);
  const ordered = [...vacations].sort((a, b) => a.startDate.localeCompare(b.startDate));

  const postJson = async (method: "POST" | "PATCH" | "DELETE", url: string, body?: object) => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        setError(payload.error ?? "Could not save days off");
        return false;
      }
      return true;
    } finally {
      setSaving(false);
    }
  };

  const addVacation = async () => {
    if (!start || !end) {
      setError("Enter a start date and an end date.");
      return;
    }
    const ok = await postJson("POST", "/api/people/vacations", { accountId, startDate: start, endDate: end });
    if (!ok) return;
    setStart("");
    setEnd("");
    onSaved();
  };

  const saveEdit = async (id: string) => {
    if (!editStart || !editEnd) {
      setError("Enter a start date and an end date.");
      return;
    }
    const ok = await postJson("PATCH", "/api/people/vacations", {
      id,
      accountId,
      startDate: editStart,
      endDate: editEnd,
    });
    if (!ok) return;
    setEditingId(null);
    onSaved();
  };

  const removeVacation = async (id: string) => {
    const ok = await postJson("DELETE", `/api/people/vacations?id=${encodeURIComponent(id)}`);
    if (!ok) return;
    if (editingId === id) setEditingId(null);
    onSaved();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="person-vacation-title"
      >
        <header className="shrink-0 border-b border-slate-200 px-4 py-3">
          <h3 id="person-vacation-title" className="text-base font-semibold text-slate-900">
            {name}
          </h3>
          <p className="mt-0.5 text-sm text-slate-500">
            {summary.workingDayKeys.length === 0
              ? "No working days off in this sprint."
              : `${summary.workingDayKeys.length} working ${summary.workingDayKeys.length === 1 ? "day" : "days"} off in this sprint · ${summary.hoursOff}h`}
            {total.workingDayKeys.length > summary.workingDayKeys.length
              ? ` · ${total.workingDayKeys.length} working days in total`
              : ""}
          </p>
          <p className="mt-0.5 text-[12px] text-slate-400">
            Weekends and public holidays are not counted; the planning day is. A day off also drops that day&apos;s meetings
            on the Capacity page.
          </p>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {ordered.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">
              No days off yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {ordered.map((row) => {
                const rowSummary = summarizeVacationRanges(config, [row]);
                const rowTotal = summarizeVacationTotal(config, [row]).workingDayKeys.length;
                const editing = editingId === row.id;
                return (
                  <li key={row.id} className="rounded-xl border border-slate-200 px-3 py-2">
                    {editing ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="min-w-[9rem] flex-1 space-y-1">
                          <span className="text-xs font-medium text-slate-600">Start</span>
                          <input
                            type="date"
                            className="field-input"
                            value={editStart}
                            onChange={(event) => setEditStart(event.target.value)}
                          />
                        </label>
                        <label className="min-w-[9rem] flex-1 space-y-1">
                          <span className="text-xs font-medium text-slate-600">End</span>
                          <input
                            type="date"
                            className="field-input"
                            value={editEnd}
                            onChange={(event) => setEditEnd(event.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn-primary px-3 py-2 text-xs disabled:opacity-60"
                          disabled={saving}
                          onClick={() => void saveEdit(row.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn-secondary px-3 py-2 text-xs"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {formatDay(row.startDate)} – {formatDay(row.endDate)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {rowTotal} working {rowTotal === 1 ? "day" : "days"} · {rowSummary.workingDayKeys.length} in this
                            sprint ({rowSummary.hoursOff}h)
                          </p>
                        </div>
                        {canEdit ? (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="btn-secondary px-2.5 py-1 text-xs"
                              onClick={() => {
                                setEditingId(row.id);
                                setEditStart(row.startDate);
                                setEditEnd(row.endDate);
                                setError(null);
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-danger px-2.5 py-1 text-xs disabled:opacity-60"
                              disabled={saving}
                              onClick={() => void removeVacation(row.id)}
                            >
                              Remove
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit ? (
            <form
              className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
              onSubmit={(event) => {
                event.preventDefault();
                void addVacation();
              }}
            >
              <p className="text-sm font-medium text-slate-800">Add days off</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[9rem] flex-1 space-y-1">
                  <span className="text-xs font-medium text-slate-600">Start</span>
                  <input
                    type="date"
                    className="field-input"
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </label>
                <label className="min-w-[9rem] flex-1 space-y-1">
                  <span className="text-xs font-medium text-slate-600">End</span>
                  <input
                    type="date"
                    className="field-input"
                    value={end}
                    onChange={(event) => setEnd(event.target.value)}
                  />
                </label>
                <button type="submit" className="btn-primary px-3 py-2 text-xs disabled:opacity-60" disabled={saving}>
                  {saving ? "Saving…" : "Add"}
                </button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-slate-500">
              An editor can change their own days off. An engineering manager can change anyone on this squad.
            </p>
          )}

          {error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>
          ) : null}
        </div>
        <footer className="flex shrink-0 justify-end border-t border-slate-200 px-4 py-3">
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}

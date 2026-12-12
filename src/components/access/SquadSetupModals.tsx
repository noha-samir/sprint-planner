"use client";

import { useEffect, useState, type ReactNode } from "react";
import { todayDateKey } from "@/lib/scheduler/calendar";

type ShellProps = {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
};

function ModalShell({ title, busy, onClose, children }: ShellProps) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {children}
      </div>
    </div>
  );
}

export type NewSquadInput = { name: string; emEmail: string; pmEmails: string[] };

type SquadFormProps = {
  open: boolean;
  mode: "create" | "edit";
  initial?: NewSquadInput | null;
  onClose: () => void;
  /** Resolves to an error message, or null when saved. */
  onSave: (input: NewSquadInput) => Promise<string | null>;
};

/** Name, EM email, and PM emails for create or edit. */
export function SquadFormModal({ open, mode, initial, onClose, onSave }: SquadFormProps) {
  const [name, setName] = useState("");
  const [emEmail, setEmEmail] = useState("");
  const [pmText, setPmText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setEmEmail(initial?.emEmail ?? "");
    setPmText(initial?.pmEmails?.join(", ") ?? "");
    setError(null);
  }, [open, initial]);

  if (!open) return null;

  const pmEmails = [...new Set(pmText.split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const ready = Boolean(name.trim()) && emEmail.includes("@") && pmEmails.length > 0 && pmEmails.every((email) => email.includes("@"));

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const failure = await onSave({ name: name.trim(), emEmail: emEmail.trim().toLowerCase(), pmEmails });
      if (failure) setError(failure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={mode === "edit" ? "Edit squad" : "Add squad"} busy={saving} onClose={onClose}>
      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-800">Name</span>
        <input className="field-input mt-1 w-full" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-800">EM email</span>
        <input
          className="field-input mt-1 w-full"
          type="email"
          placeholder="em@example.com"
          value={emEmail}
          onChange={(event) => setEmEmail(event.target.value)}
        />
      </label>
      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-800">PM emails</span>
        <input
          className="field-input mt-1 w-full"
          placeholder="pm@example.com, pm2@example.com"
          value={pmText}
          onChange={(event) => setPmText(event.target.value)}
        />
      </label>
      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">{error}</p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" disabled={saving} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary px-3 py-1.5 text-[13px] disabled:opacity-60"
          disabled={!ready || saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : mode === "edit" ? "Save squad" : "Create squad"}
        </button>
      </div>
    </ModalShell>
  );
}

/** Name, EM email, and PM emails for a new squad. */
export function NewSquadModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (input: NewSquadInput) => Promise<string | null>;
}) {
  return <SquadFormModal open={open} mode="create" onClose={onClose} onSave={onCreate} />;
}

export type SprintDefaults = { sprintStartDate: string; hoursPerDay: number; workdayStartHour: number };

type SprintDefaultsProps = {
  squadName: string | null;
  onClose: () => void;
  /** Resolves to an error message, or null when the defaults were saved. */
  onSave: (defaults: SprintDefaults) => Promise<string | null>;
};

/** Sprint start, hours per day, and workday start for a squad that was just created. */
export function SprintDefaultsModal({ squadName, onClose, onSave }: SprintDefaultsProps) {
  const [sprintStartDate, setSprintStartDate] = useState(todayDateKey());
  const [hoursPerDay, setHoursPerDay] = useState(6);
  const [workdayStartHour, setWorkdayStartHour] = useState(11);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!squadName) return;
    setSprintStartDate(todayDateKey());
    setHoursPerDay(6);
    setWorkdayStartHour(11);
    setError(null);
  }, [squadName]);

  if (!squadName) return null;

  const ready = /^\d{4}-\d{2}-\d{2}$/.test(sprintStartDate) && hoursPerDay >= 1 && hoursPerDay <= 12;

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const failure = await onSave({ sprintStartDate, hoursPerDay, workdayStartHour });
      if (failure) setError(failure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Sprint defaults for ${squadName}`} busy={saving} onClose={onClose}>
      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-800">Sprint start date</span>
        <input
          className="field-input mt-1 w-full"
          type="date"
          value={sprintStartDate}
          onChange={(event) => setSprintStartDate(event.target.value)}
        />
      </label>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <label className="block">
          <span className="font-medium text-slate-800">Hours per day</span>
          <input
            className="field-input mt-1 w-full"
            type="number"
            min={1}
            max={12}
            value={hoursPerDay}
            onChange={(event) => setHoursPerDay(Number(event.target.value) || 0)}
          />
        </label>
        <label className="block">
          <span className="font-medium text-slate-800">Workday start (0–23)</span>
          <input
            className="field-input mt-1 w-full"
            type="number"
            min={0}
            max={23}
            value={workdayStartHour}
            onChange={(event) => setWorkdayStartHour(Math.max(0, Math.min(23, Math.trunc(Number(event.target.value)) || 0)))}
          />
        </label>
      </div>
      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">{error}</p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" disabled={saving} onClick={onClose}>
          Later
        </button>
        <button
          type="button"
          className="btn-primary px-3 py-1.5 text-[13px] disabled:opacity-60"
          disabled={!ready || saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save defaults"}
        </button>
      </div>
    </ModalShell>
  );
}

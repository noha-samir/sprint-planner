"use client";

/** Modals to create or edit a squad and to set its first sprint start. */
import { useState, type ReactNode } from "react";
import { todayDateKey } from "@/lib/scheduler/calendar";
import { SQUAD_GROUP_AVATAR, SQUAD_ICON_GROUPS } from "@/lib/ui/squadIcon";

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

/** icon: one of SQUAD_ICON_CHOICES, or null for the automatic icon. */
export type NewSquadInput = { name: string; emEmail: string; pmEmails: string[]; icon: string | null };

type SquadFormProps = {
  open: boolean;
  mode: "create" | "edit";
  initial?: NewSquadInput | null;
  /** Icons other squads already use, with the squad's name; they can't be picked here. */
  takenIcons?: Record<string, string>;
  onClose: () => void;
  /** Resolves to an error message, or null when saved. */
  onSave: (input: NewSquadInput) => Promise<string | null>;
};

/** Name, icon, EM email, and PM emails for create or edit. */
export function SquadFormModal({ open, mode, initial, takenIcons = {}, onClose, onSave }: SquadFormProps) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [emEmail, setEmEmail] = useState("");
  const [pmText, setPmText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the form each time the modal opens or gets another squad (during render, not in an effect).
  const [shownFor, setShownFor] = useState<{ open: boolean; initial: typeof initial } | null>(null);
  if (shownFor?.open !== open || shownFor.initial !== initial) {
    setShownFor({ open, initial });
    if (open) {
      setName(initial?.name ?? "");
      setIcon(initial?.icon ?? null);
      setEmEmail(initial?.emEmail ?? "");
      setPmText(initial?.pmEmails?.join(", ") ?? "");
      setError(null);
    }
  }

  if (!open) return null;

  const pmEmails = [...new Set(pmText.split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const ready = Boolean(name.trim()) && emEmail.includes("@") && pmEmails.length > 0 && pmEmails.every((email) => email.includes("@"));

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const failure = await onSave({ name: name.trim(), emEmail: emEmail.trim().toLowerCase(), pmEmails, icon });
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
      <fieldset className="mt-3 text-sm">
        <legend className="font-medium text-slate-800">Icon</legend>
        <p className="text-[11px] text-slate-500">
          Each icon belongs to one squad; greyed-out icons are taken. No icon = the group avatar {SQUAD_GROUP_AVATAR}.
        </p>
        <div className="mt-1.5" role="radiogroup" aria-label="Squad icon">
          <button
            type="button"
            role="radio"
            aria-checked={icon === null}
            aria-label="No icon (group avatar)"
            title="No icon: show the group avatar"
            className={`squad-icon-choice mb-1 w-full gap-2 text-[12px] font-medium text-slate-700 ${icon === null ? "squad-icon-choice-on" : ""}`}
            onClick={() => setIcon(null)}
          >
            <span className="text-lg">{SQUAD_GROUP_AVATAR}</span> No icon (group avatar)
          </button>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {SQUAD_ICON_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{group.label}</div>
                <div className="grid grid-cols-4 gap-1">
                  {group.icons.map(({ icon: choice, name: choiceName }) => {
                    const takenBy = takenIcons[choice];
                    return (
                      <button
                        key={choice}
                        type="button"
                        role="radio"
                        aria-checked={icon === choice}
                        aria-label={takenBy ? `${choiceName} (used by ${takenBy})` : choiceName}
                        title={takenBy ? `${choiceName}: used by ${takenBy}` : choiceName}
                        disabled={Boolean(takenBy)}
                        className={`squad-icon-choice ${icon === choice ? "squad-icon-choice-on" : ""}`}
                        onClick={() => setIcon(choice)}
                      >
                        {choice}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </fieldset>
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
  takenIcons,
  onClose,
  onCreate,
}: {
  open: boolean;
  takenIcons?: Record<string, string>;
  onClose: () => void;
  onCreate: (input: NewSquadInput) => Promise<string | null>;
}) {
  return <SquadFormModal open={open} mode="create" takenIcons={takenIcons} onClose={onClose} onSave={onCreate} />;
}

export type SprintDefaults = { sprintStartDate: string };

type SprintDefaultsProps = {
  squadName: string | null;
  onClose: () => void;
  /** Resolves to an error message, or null when the first sprint was saved. */
  onSave: (defaults: SprintDefaults) => Promise<string | null>;
};

/**
 * First sprint start for a squad that was just created. Hours, workday start, sprint length
 * and holidays come from the shared sprint settings.
 */
export function SprintDefaultsModal({ squadName, onClose, onSave }: SprintDefaultsProps) {
  const [sprintStartDate, setSprintStartDate] = useState(todayDateKey());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start from today each time the modal opens for a squad (during render, not in an effect).
  const [shownFor, setShownFor] = useState<string | null | undefined>(undefined);
  if (shownFor !== squadName) {
    setShownFor(squadName);
    if (squadName) {
      setSprintStartDate(todayDateKey());
      setError(null);
    }
  }

  if (!squadName) return null;

  const ready = /^\d{4}-\d{2}-\d{2}$/.test(sprintStartDate);

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      const failure = await onSave({ sprintStartDate });
      if (failure) setError(failure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`First sprint for ${squadName}`} busy={saving} onClose={onClose}>
      <label className="mt-3 block text-sm">
        <span className="font-medium text-slate-800">Sprint start date</span>
        <input
          className="field-input mt-1 w-full"
          type="date"
          value={sprintStartDate}
          onChange={(event) => setSprintStartDate(event.target.value)}
        />
      </label>
      <p className="mt-2 text-xs text-slate-500">
        Hours per day, workday start, sprint length and holidays come from the shared sprint settings (Squad → Sprint settings).
      </p>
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
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </ModalShell>
  );
}

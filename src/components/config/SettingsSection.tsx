"use client";

/**
 * Squad → Sprint settings: one collapsible section. Every section starts hidden and shows a one-line summary,
 * whether it is for this squad or all squads, and whether the signed-in person can edit it. The content stays
 * mounted while hidden, so unsaved edits are kept (the header says "Unsaved").
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type SectionsState = {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  setAll: (open: boolean) => void;
};

const SectionsContext = createContext<SectionsState | null>(null);

/**
 * Holds which sections are open (all hidden at first), for Show all / Hide all.
 * @param ids - Every section id on the page.
 */
export function SettingsSectionsProvider({ ids, children }: { ids: readonly string[]; children: ReactNode }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback(
    (id: string) =>
      setOpen((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const setAll = useCallback((value: boolean) => setOpen(value ? new Set(ids) : new Set()), [ids]);
  const value = useMemo(() => ({ isOpen: (id: string) => open.has(id), toggle, setAll }), [open, toggle, setAll]);
  return <SectionsContext.Provider value={value}>{children}</SectionsContext.Provider>;
}

/** Show all / Hide all buttons for the sections inside the provider. */
export function SettingsSectionsToolbar({ count }: { count: number }) {
  const sections = useContext(SectionsContext);
  if (!sections) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[13px] text-slate-500">
        {count} sections · open one to see or change it.{" "}
        <span className="whitespace-nowrap">
          <AccessTag canEdit /> <AccessTag canEdit={false} />
        </span>
      </p>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary px-3 py-1 text-[13px]" onClick={() => sections.setAll(true)}>
          Show all
        </button>
        <button type="button" className="btn-secondary px-3 py-1 text-[13px]" onClick={() => sections.setAll(false)}>
          Hide all
        </button>
      </div>
    </div>
  );
}

function AccessTag({ canEdit }: { canEdit: boolean }) {
  return canEdit ? (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
      You can edit
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
      View only
    </span>
  );
}

type SectionProps = {
  id: string;
  icon: string;
  title: string;
  /** Key facts shown under the title, also while hidden. */
  summary?: ReactNode;
  /** Whether the section is about the open squad or shared by every squad. */
  scope: "squad" | "all";
  canEdit: boolean;
  /** Who may edit, shown when the person cannot (e.g. "Only a super admin can change these."). */
  editNote?: string;
  /** Unsaved edits inside the section. */
  dirty?: boolean;
  children: ReactNode;
};

/** One collapsible settings section (hidden by default). */
export function SettingsSection({ id, icon, title, summary, scope, canEdit, editNote, dirty = false, children }: SectionProps) {
  const sections = useContext(SectionsContext);
  const [localOpen, setLocalOpen] = useState(false);
  const open = sections ? sections.isOpen(id) : localOpen;
  const toggle = () => (sections ? sections.toggle(id) : setLocalOpen((value) => !value));
  const bodyId = `settings-section-${id}`;
  const titleId = `${bodyId}-title`;
  return (
    <section className="squad-panel overflow-hidden shadow-sm" aria-labelledby={titleId}>
      <div className="flex items-start gap-3 px-4 py-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg"
          aria-hidden
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
              {title}
            </h3>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                scope === "all" ? "border-sky-200 bg-sky-50 text-sky-800" : "border-violet-200 bg-violet-50 text-violet-800"
              }`}
            >
              {scope === "all" ? "All squads" : "This squad"}
            </span>
            <AccessTag canEdit={canEdit} />
            {dirty ? (
              <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                Unsaved
              </span>
            ) : null}
          </div>
          {summary ? <p className="mt-0.5 text-[13px] text-slate-500">{summary}</p> : null}
        </div>
        <button
          type="button"
          className="btn-secondary shrink-0 px-3 py-1 text-[13px]"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${open ? "Hide" : "Show"} ${title}`}
          onClick={toggle}
        >
          {open ? "Hide ▴" : "Show ▾"}
        </button>
      </div>
      <div id={bodyId} hidden={!open} className="space-y-4 border-t border-slate-200 px-4 py-4">
        {!canEdit && editNote ? <p className="text-[12px] text-slate-500">{editNote}</p> : null}
        {children}
      </div>
    </section>
  );
}

/** A labelled group of fields inside a section. */
export function FieldGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <legend className="sr-only">{title}</legend>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500" aria-hidden>
          {title}
        </p>
        {hint ? <p className="text-[12px] text-slate-500">{hint}</p> : null}
      </div>
      {children}
    </fieldset>
  );
}

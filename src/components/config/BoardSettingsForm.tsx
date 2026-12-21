"use client";

/** Squad → Sprint settings: board settings every squad shares (mobile apps). Everyone sees them; a super admin edits. */
import { useState } from "react";
import { mobileAppIdFromName, mobileAppsErrors, type BoardSettings, type MobileApp } from "@/lib/settings/boardSettings";
import { saveBoardSettings, useBoardSettingsState } from "@/lib/settings/boardSettingsClient";
import { MessageToast } from "@/components/layout/FloatingToast";
import { SettingsSection } from "@/components/config/SettingsSection";

const sameSettings = (a: BoardSettings, b: BoardSettings) => JSON.stringify(a) === JSON.stringify(b);

/** Mobile apps editor: rename, hide or add apps. Stored ids never change, and apps are hidden, never removed. */
export function BoardSettingsForm({ canEdit }: { canEdit: boolean }) {
  const { settings, error: loadError } = useBoardSettingsState();
  /** Unsaved edits; null shows the saved settings. */
  const [edits, setEdits] = useState<BoardSettings | null>(null);
  const [newAppName, setNewAppName] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const draft = edits ?? settings;
  const dirty = Boolean(draft && settings && !sameSettings(draft, settings));
  const savedIds = settings?.mobileApps.map((app) => app.id) ?? [];
  const problems = draft ? mobileAppsErrors(draft.mobileApps, savedIds) : [];

  const updateApp = (id: string, patch: Partial<MobileApp>) => {
    if (!draft) return;
    setEdits({ ...draft, mobileApps: draft.mobileApps.map((app) => (app.id === id ? { ...app, ...patch } : app)) });
  };

  const addApp = () => {
    const name = newAppName.trim();
    if (!draft || !name) return;
    const id = mobileAppIdFromName(name, draft.mobileApps.map((app) => app.id));
    setEdits({ ...draft, mobileApps: [...draft.mobileApps, { id, name, hidden: false }] });
    setNewAppName("");
  };

  /** A new app that is not saved yet may still be dropped. */
  const dropUnsavedApp = (id: string) => {
    if (!draft) return;
    setEdits({ ...draft, mobileApps: draft.mobileApps.filter((app) => app.id !== id) });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setMessage(null);
    const { error } = await saveBoardSettings({ mobileApps: draft.mobileApps });
    if (!error) setEdits(null);
    setSaving(false);
    setMessage(error ? { tone: "error", text: error } : { tone: "success", text: "Saved. Every squad uses these apps." });
  };

  return (
    <SettingsSection
      id="mobile-apps"
      icon="📱"
      title="Mobile apps"
      scope="all"
      canEdit={canEdit}
      editNote="Set by a super admin."
      dirty={dirty}
      summary={
        draft
          ? `${draft.mobileApps.filter((app) => !app.hidden).length} shown${
              draft.mobileApps.some((app) => app.hidden) ? ` · ${draft.mobileApps.filter((app) => app.hidden).length} hidden` : ""
            }: ${draft.mobileApps.filter((app) => !app.hidden).map((app) => app.name).join(", ") || "none"}`
          : "Loading…"
      }
    >
      <p className="text-[13px] text-slate-600">
        Names show on the board and in Jira mobile sub-task titles. Hide an app to stop offering it; stories that already
        use it keep it.
      </p>
      {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}
      {draft ? (
        <div className="max-w-xl space-y-2">
          {draft.mobileApps.map((app) => {
            const saved = savedIds.includes(app.id);
            return (
              <div key={app.id} className="flex items-center gap-3">
                <input
                  className="field-input flex-1"
                  aria-label={`Name of app ${app.id}`}
                  disabled={!canEdit}
                  maxLength={40}
                  value={app.name}
                  onChange={(event) => updateApp(app.id, { name: event.target.value })}
                />
                <span className="w-28 truncate text-[12px] text-slate-500" title="Stored id (never changes)">
                  {app.id}
                </span>
                <label className="flex items-center gap-1 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={app.hidden}
                    onChange={(event) => updateApp(app.id, { hidden: event.target.checked })}
                  />
                  Hidden
                </label>
                {canEdit && !saved ? (
                  <button type="button" className="btn-secondary px-2 py-1 text-[13px]" onClick={() => dropUnsavedApp(app.id)}>
                    Remove
                  </button>
                ) : null}
              </div>
            );
          })}
          {canEdit ? (
            <div className="flex items-center gap-3 pt-1">
              <input
                className="field-input flex-1"
                placeholder="New app name"
                aria-label="New app name"
                maxLength={40}
                value={newAppName}
                onChange={(event) => setNewAppName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addApp();
                }}
              />
              <button type="button" className="btn-secondary" disabled={!newAppName.trim()} onClick={addApp}>
                Add app
              </button>
            </div>
          ) : null}
          {dirty && problems.length > 0 ? <p className="text-sm text-rose-700">{problems.join(" ")}</p> : null}
        </div>
      ) : loadError ? null : (
        <p className="text-sm text-slate-500">Loading…</p>
      )}
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="btn-primary disabled:opacity-50"
            disabled={!dirty || saving || problems.length > 0}
            onClick={() => void save()}
          >
            Save mobile apps
          </button>
          {dirty ? (
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setEdits(null)}>
              Discard
            </button>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <MessageToast
          key={message.text}
          tone={message.tone === "error" ? "error" : "success"}
          text={message.text}
          onDismiss={() => setMessage(null)}
          autoHideMs={message.tone === "error" ? undefined : 4000}
        />
      ) : null}
    </SettingsSection>
  );
}

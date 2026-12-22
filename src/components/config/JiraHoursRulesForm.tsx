"use client";

/**
 * Squad → Sprint settings (J-1, J-2): the Jira hours fields, shared by every squad. For each field, the statuses Jira
 * won't move an issue into while it is empty; Push asks for those hours first. The actual and review fields take their
 * Jira field id here (Delivery reads the actual hours from them); the estimates use each squad's own ids (Squad → Jira
 * fields). The expected review time is a share of the development estimate. Everyone sees it; a super admin edits it.
 */
import { useEffect, useState } from "react";
import {
  EMPTY_JIRA_HOURS_RULES,
  JIRA_HOURS_FIELDS,
  JIRA_HOURS_OWN_FIELD_KEYS,
  jiraHoursRulesErrors,
  normalizeJiraHoursRules,
  type JiraHoursFieldKey,
  type JiraHoursOwnFieldKey,
  type JiraHoursRules,
} from "@/lib/settings/jiraHoursRules";
import { useBoardSettingsState } from "@/lib/settings/boardSettingsClient";
import { MessageToast } from "@/components/layout/FloatingToast";
import { SettingsSection } from "@/components/config/SettingsSection";

const isOwnField = (key: JiraHoursFieldKey): key is JiraHoursOwnFieldKey =>
  (JIRA_HOURS_OWN_FIELD_KEYS as readonly string[]).includes(key);

const sameName = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/** Sub-tasks close as Done on a Production push, so Done is always offered even when the board has no such status. */
const SUBTASK_DONE = "Done";

/** Reads the shared rules from the server. */
const loadRules = async (): Promise<JiraHoursRules> => {
  const response = await fetch("/api/settings/jira-hours", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load the Jira hours settings.");
  return normalizeJiraHoursRules(await response.json());
};

/** The Jira hours settings section. */
export function JiraHoursRulesForm({ canEdit }: { canEdit: boolean }) {
  const { settings } = useBoardSettingsState();
  const [saved, setSaved] = useState<JiraHoursRules | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Unsaved rules; null shows the saved ones. */
  const [edits, setEdits] = useState<JiraHoursRules | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadRules()
      .then((rules) => {
        if (!cancelled) setSaved(rules);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Could not load the Jira hours settings.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rules = edits ?? saved;
  const dirty = edits !== null;
  const problems = rules ? jiraHoursRulesErrors(rules) : [];
  const boardStatuses = settings?.storyStatuses.map((status) => status.name) ?? [];
  if (!boardStatuses.some((status) => sameName(status, SUBTASK_DONE))) boardStatuses.push(SUBTASK_DONE);
  const ruleCount = rules ? JIRA_HOURS_FIELDS.filter((field) => rules.neededFor[field.key].length > 0).length : 0;

  const setFieldId = (key: JiraHoursOwnFieldKey, value: string) => {
    const base = rules ?? EMPTY_JIRA_HOURS_RULES;
    setEdits({ ...base, fieldIds: { ...base.fieldIds, [key]: value } });
  };
  const toggleStatus = (key: JiraHoursFieldKey, status: string) => {
    const base = rules ?? EMPTY_JIRA_HOURS_RULES;
    const current = base.neededFor[key];
    const next = current.some((name) => sameName(name, status))
      ? current.filter((name) => !sameName(name, status))
      : [...current, status];
    setEdits({ ...base, neededFor: { ...base.neededFor, [key]: next } });
  };
  const setReviewPercent = (value: string) => {
    const base = rules ?? EMPTY_JIRA_HOURS_RULES;
    const percent = value.trim() === "" ? Number.NaN : Number(value);
    setEdits({ ...base, reviewEstimatePercent: Number.isFinite(percent) ? percent : -1 });
  };

  const save = async () => {
    if (!rules) return;
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings/jira-hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rules),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save the Jira hours settings.");
      setSaved(normalizeJiraHoursRules(body));
      setEdits(null);
      setMessage({ tone: "success", text: "Saved. Every squad's next Push and Delivery report use these." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Could not save the Jira hours settings." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      id="jira-hours"
      icon="⏱️"
      title="Jira hours fields"
      scope="all"
      canEdit={canEdit}
      editNote="Set by a super admin."
      dirty={dirty}
      summary={
        rules
          ? `${ruleCount > 0 ? `${ruleCount} of ${JIRA_HOURS_FIELDS.length} fields needed on status changes` : "Push doesn't ask for hours"} · review ${rules.reviewEstimatePercent}% of dev`
          : "Loading…"
      }
    >
      <p className="text-[13px] text-slate-600">
        Jira won&apos;t move a story or sub-task into some statuses while an hours field is empty. Tick those statuses
        here: before a Push, the planner asks for the empty hours and sends them with the status change. A story&apos;s
        actual and review hours are the sum of its sub-tasks. The estimate fields use each squad&apos;s own Jira field
        ids (Squad → Jira fields). The Delivery report reads the actual and review hours from the same fields.
      </p>
      {loadError ? <p className="text-sm text-rose-700">{loadError}</p> : null}
      {rules ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-100">
              <tr className="text-left text-[12px] text-slate-600">
                <th className="px-2 py-1 font-medium">Field</th>
                <th className="px-2 py-1 font-medium">Jira field id</th>
                <th className="px-2 py-1 font-medium">Needed when moving to</th>
              </tr>
            </thead>
            <tbody>
              {JIRA_HOURS_FIELDS.map((field) => {
                const picked = rules.neededFor[field.key];
                const choices = [
                  ...boardStatuses,
                  ...picked.filter((name) => !boardStatuses.some((status) => sameName(status, name))),
                ];
                return (
                  <tr key={field.key} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-2 font-medium text-slate-800">
                      {field.label}
                      {field.summed ? <p className="text-[12px] font-normal text-slate-500">Story = sum of its sub-tasks</p> : null}
                    </td>
                    <td className="px-2 py-2">
                      {isOwnField(field.key) ? (
                        <input
                          className="field-input w-44"
                          aria-label={`${field.label} Jira field id`}
                          placeholder="customfield_…"
                          disabled={!canEdit}
                          maxLength={30}
                          value={rules.fieldIds[field.key]}
                          onChange={(event) => setFieldId(field.key as JiraHoursOwnFieldKey, event.target.value)}
                        />
                      ) : (
                        <span className="text-[12px] text-slate-500">Each squad&apos;s Jira fields</span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Statuses that need ${field.label}`}>
                        {choices.map((status) => {
                          const on = picked.some((name) => sameName(name, status));
                          return (
                            <button
                              key={status}
                              type="button"
                              aria-pressed={on}
                              title={sameName(status, SUBTASK_DONE) ? "Sub-tasks close as Done when a story goes to Production" : undefined}
                              disabled={!canEdit}
                              onClick={() => toggleStatus(field.key, status)}
                              className={`rounded-full border px-2 py-0.5 text-[12px] font-medium transition disabled:cursor-default ${
                                on
                                  ? "border-sky-300 bg-sky-50 text-sky-800"
                                  : "border-slate-200 bg-white text-slate-500 enabled:hover:border-slate-300"
                              }`}
                            >
                              {on ? "✓ " : ""}
                              {status}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <label className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-2 py-2 text-sm text-slate-700">
            <span className="font-medium text-slate-800">Expected review time</span>
            <input
              type="number"
              className="field-input w-20"
              aria-label="Expected review time, percent of the development estimate"
              min={0}
              max={100}
              step={1}
              disabled={!canEdit}
              value={rules.reviewEstimatePercent < 0 ? "" : rules.reviewEstimatePercent}
              onChange={(event) => setReviewPercent(event.target.value)}
            />
            <span>% of the development estimate</span>
            <span className="text-[12px] text-slate-500">
              Jira has no review estimate field, so the Delivery report expects this share of each ticket&apos;s
              Development Estimate.
            </span>
          </label>
          {dirty && problems.length > 0 ? <p className="px-2 py-2 text-sm text-rose-700">{problems.join(" ")}</p> : null}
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
            Save Jira hours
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

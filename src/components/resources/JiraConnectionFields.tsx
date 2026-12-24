"use client";

/** Jira settings panel for a squad: site, project and field ids (hours fields: estimate and actual, side by side). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { defaultSquadJiraConfig, type SquadJiraConfig } from "@/lib/tracker/shared";
import { MessageToast } from "@/components/layout/FloatingToast";

interface JiraStatus {
  configured: boolean;
  connected: boolean;
  siteUrl: string | null;
  signedInJiraEmail: string | null;
  displayName: string | null;
}

type ParentField = { key: keyof SquadJiraConfig["parentStoryFields"]; label: string; hint: string };

/** Estimate hours: Push writes them on the story. */
const estimateFieldLabels: ParentField[] = [
  {
    key: "developmentEstimateHours",
    label: "Development estimate field",
    hint: "Development Estimate in Hours: total FE + BE + Android + iOS hours on the story",
  },
  {
    key: "testingEstimateHours",
    label: "Testing estimate field",
    hint: "Testing Estimate in Hours: QC hours on the story",
  },
];

/** Actual hours (J-2): Delivery shows them beside the estimates; Push asks for them when a status needs them. */
const actualFieldLabels: ParentField[] = [
  {
    key: "developmentActualHours",
    label: "Development actual field",
    hint: "Development Actual in Hours (a story's value is the sum of its sub-tasks)",
  },
  {
    key: "testingActualHours",
    label: "Testing actual field",
    hint: "Testing Actual in Hours (a story's value is the sum of its sub-tasks)",
  },
  {
    key: "reviewTimeHours",
    label: "Review time field",
    hint: "Review Time in Hours (a story's value is the sum of its sub-tasks)",
  },
];

/** Other story fields Push fills. */
const storyFieldLabels: ParentField[] = [
  {
    key: "qcEngineer",
    label: "QC Engineer field",
    hint: "Filled from the first QC assignee on the planner row",
  },
  {
    key: "productManager",
    label: "Product Manager field",
    hint: "Filled from the first Product Manager assignee on the planner row",
  },
  {
    key: "branchName",
    label: "Branch name field",
    hint: "Story title + Jira issue number",
  },
];

type Props = {
  squadHeaders: Record<string, string>;
  readOnly?: boolean;
  /** Sit inside the Squad page instead of drawing a second card. */
  plain?: boolean;
};

/**
 * Super-admin panel: Jira site/project/field settings with a single Save.
 * Designed as a full scrollable page section (not a cramped accordion).
 */
export function JiraConnectionFields({ squadHeaders, readOnly = false, plain = false }: Props) {
  const [status, setStatus] = useState<JiraStatus | null>(null);
  const [config, setConfig] = useState<SquadJiraConfig>(() => defaultSquadJiraConfig());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [excludedTypesText, setExcludedTypesText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setConfig(defaultSquadJiraConfig());
    setStatus(null);
    setMessage(null);
    try {
      const [statusRes, configRes] = await Promise.all([
        fetch("/api/tracker/status", { cache: "no-store", headers: squadHeaders }),
        fetch("/api/tracker/config", { cache: "no-store", headers: squadHeaders }),
      ]);
      if (statusRes.ok) {
        setStatus((await statusRes.json()) as JiraStatus);
      }
      if (configRes.ok) {
        const next = (await configRes.json()) as SquadJiraConfig;
        const excluded = next.excludedDeliveryIssueTypes ?? [];
        setConfig({ ...next, excludedDeliveryIssueTypes: excluded });
        setExcludedTypesText(excluded.join("\n"));
      }
    } finally {
      setLoading(false);
    }
  }, [squadHeaders]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load when squad headers change
    void load();
  }, [load]);

  const headerHint = useMemo(() => {
    if (status?.connected) {
      return `Connected as ${status.signedInJiraEmail ?? status.displayName ?? "Jira"}`;
    }
    if (status?.configured) return "Site saved — sign in with a Jira API key";
    return "Not connected";
  }, [status]);

  const saveConfig = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/tracker/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: JSON.stringify({
          siteUrl: config.siteUrl,
          projectKey: config.projectKey,
          issueTypeSubTask: config.issueTypeSubTask,
          parentStoryFields: config.parentStoryFields,
          qcEngineerFieldIsUser: config.qcEngineerFieldIsUser,
          productManagerFieldIsUser: config.productManagerFieldIsUser,
          subtaskSquadFieldId: config.subtaskSquadFieldId,
          subtaskSquadOptionId: config.subtaskSquadOptionId,
          excludedDeliveryIssueTypes: excludedTypesText
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        setMessage(body.error ?? "Failed to save Jira settings");
        return;
      }
      setConfig((await response.json()) as SquadJiraConfig);
      setMessage("Jira settings saved.");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const fieldInput = (field: ParentField) => (
    <label key={field.key} className="block text-sm">
      <span className="font-medium text-slate-800">{field.label}</span>
      <span className="mt-0.5 block text-xs text-slate-500">{field.hint}</span>
      <input
        className="field-input mt-1 font-mono text-xs"
        value={config.parentStoryFields[field.key] ?? ""}
        onChange={(event) =>
          setConfig((current) => ({
            ...current,
            parentStoryFields: {
              ...current.parentStoryFields,
              [field.key]: event.target.value,
            },
          }))
        }
        placeholder="customfield_…"
      />
    </label>
  );

  const shellClass = plain
    ? "flex min-h-0 flex-1 flex-col overflow-hidden"
    : "flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm";

  return (
    <section id="jira-connection" className={shellClass}>
      {plain ? null : (
        <header className="shrink-0 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Jira connection & fields</h2>
          <p className="text-[11px] text-slate-500">{headerHint}</p>
        </header>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin]">
        {loading ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <fieldset disabled={readOnly} className="mx-auto max-w-5xl space-y-4 pb-6 disabled:opacity-80">
            {message ? <MessageToast key={message} tone="info" text={message} onDismiss={() => setMessage(null)} /> : null}

            <section className="squad-panel space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Connection</h3>
                <p
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    status?.connected ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {headerHint}
                </p>
              </div>
              <label className="block text-sm">
                <span className="font-medium text-slate-800">Jira site URL</span>
                <input
                  className="field-input mt-1"
                  value={config.siteUrl}
                  onChange={(event) =>
                    setConfig((current) => ({ ...current, siteUrl: event.target.value }))
                  }
                  placeholder="https://your-company.atlassian.net"
                />
              </label>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-slate-800">Project key</span>
                  <input
                    className="field-input mt-1"
                    value={config.projectKey}
                    onChange={(event) =>
                      setConfig((current) => ({ ...current, projectKey: event.target.value }))
                    }
                    placeholder="PROJ"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-slate-800">Sub-task issue type</span>
                  <input
                    className="field-input mt-1"
                    value={config.issueTypeSubTask}
                    onChange={(event) =>
                      setConfig((current) => ({ ...current, issueTypeSubTask: event.target.value }))
                    }
                    placeholder="Sub-task"
                  />
                </label>
              </div>
            </section>

            <section className="squad-panel space-y-3 p-4" aria-labelledby="jira-hours-fields-title">
              <div>
                <h3 id="jira-hours-fields-title" className="text-sm font-semibold text-slate-900">
                  Hours fields
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Push writes the estimates on each story. The Delivery report shows the actual hours beside them, and
                  Push asks for empty actual hours when a status needs them (Sprint settings → Jira hours fields).
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Estimate</p>
                  {estimateFieldLabels.map(fieldInput)}
                </div>
                <div className="space-y-3 rounded-xl border border-violet-200 bg-violet-500/5 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">Actual</p>
                  {actualFieldLabels.map(fieldInput)}
                </div>
              </div>
            </section>

            <section className="squad-panel space-y-3 p-4">
              <h3 className="text-sm font-semibold text-slate-900">Story fields</h3>
              <div className="grid gap-3 md:grid-cols-2">{storyFieldLabels.map(fieldInput)}</div>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.qcEngineerFieldIsUser}
                    onChange={(event) =>
                      setConfig((current) => ({
                        ...current,
                        qcEngineerFieldIsUser: event.target.checked,
                      }))
                    }
                  />
                  QC Engineer is a Jira user field
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.productManagerFieldIsUser}
                    onChange={(event) =>
                      setConfig((current) => ({
                        ...current,
                        productManagerFieldIsUser: event.target.checked,
                      }))
                    }
                  />
                  Product Manager is a Jira user field
                </label>
              </div>
            </section>

            <section className="squad-panel space-y-3 p-4">
              <h3 className="text-sm font-semibold text-slate-900">Squad field</h3>
              <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-slate-800">Sub-task Squad field id</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Required for Pull discovery. Must match the Squad custom field on parent stories.
                </span>
                <input
                  className="field-input mt-1 font-mono text-xs"
                  value={config.subtaskSquadFieldId}
                  onChange={(event) =>
                    setConfig((current) => ({ ...current, subtaskSquadFieldId: event.target.value }))
                  }
                  placeholder="customfield_10001"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-slate-800">Squad option id</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  The Squad option id for the squad that is open. Required for Pull.
                </span>
                <input
                  className="field-input mt-1 font-mono text-xs"
                  value={config.subtaskSquadOptionId}
                  onChange={(event) =>
                    setConfig((current) => ({ ...current, subtaskSquadOptionId: event.target.value }))
                  }
                  placeholder="10001"
                />
              </label>
              </div>
            </section>

            <section className="squad-panel p-4">
            <label className="block text-sm">
              <span className="font-medium text-slate-800">Issue types left out of Delivery</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                One Jira issue type per line. Tickets of these types stay off the Delivery report.
              </span>
              <textarea
                className="field-input mt-1 min-h-28"
                value={excludedTypesText}
                onChange={(event) => setExcludedTypesText(event.target.value)}
                placeholder={"Infra Request\nDesign Task"}
              />
            </label>
            </section>

            {readOnly ? (
              <p className="text-xs text-slate-500">View only. A super admin can edit these fields.</p>
            ) : (
              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn-primary px-4 py-2 text-sm disabled:opacity-60"
                  disabled={saving}
                  onClick={() => void saveConfig()}
                >
                  {saving ? "Saving…" : "Save Jira settings"}
                </button>
              </div>
            )}
          </fieldset>
        )}
      </div>
    </section>
  );
}

"use client";

/** Delivery report view for the open squad. */
import { useEffect, useMemo, useRef, useState } from "react";
import { buildJiraIssueBrowseUrl, parseJiraIssueKey } from "@/lib/integrations/jira/issueKey";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";
import { usePlannerStore } from "@/store/usePlannerStore";
import {
  applyDeliveryDetails,
  addHours,
  DELIVERY_DURATION_NOTE,
  DELIVERY_ESTIMATE_NOTE,
  compareDeliveryList,
  compareDeliveryRecords,
  PRODUCTION_ROLLOUT_LABEL,
  settleDeliveryRows,
  formatDeliveryReleaseDate,
  shareOfTotal,
  scheduleShareCounts,
  sprintScheduleLabel,
  summarizeDeliveryRecords,
  type DeliveryDetailPatch,
  type DeliveryPreset,
  type DeliveryRecord,
  type DeliveryReport,
} from "@/lib/integrations/jira/deliveryReport";
import { DETAIL_BATCH_GUESS_MS, deliveryRemaining, formatClock, formatRemaining, listEstimateMs } from "./deliveryLoadClock";

const PRESETS: Array<{ id: DeliveryPreset; label: string; hint: string }> = [
  { id: "last-month", label: "Last Month", hint: "From one month ago through today." },
  { id: "last-3-months", label: "Last 3 Months", hint: "From three months ago through today." },
  { id: "last-6-months", label: "Last 6 Months", hint: "From six months ago through today." },
  { id: "last-year", label: "Last Year", hint: "From one year ago through today." },
  { id: "custom", label: "Custom", hint: "Pick a start and an end. The span can be at most one year." },
];

const DETAIL_BATCH = 40;

type SortKey = "name" | "epic" | "type" | "status" | "rollout" | "hours" | "sprints" | "schedule" | "release";

type SummaryFilter = "total" | "worked" | "released" | "in-progress" | "blocked" | "cancelled";

const hoursText = (value: number | null, pending: boolean): string =>
  pending ? "" : value == null ? "-" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });

const customSpanError = (from: string, to: string): string | null => {
  if (!from || !to) return "Choose a start date and an end date.";
  if (from > to) return "The start date has to be on or before the end date.";
  const days = Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000);
  if (days > 366) return "A custom range can be at most 1 year.";
  return null;
};

const LOAD_STEPS = ["Read tickets", "Load flags and dates"] as const;

const Spinner = () => (
  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" aria-label="Loading" />
);

/**
 * Squad delivery report. Nothing is read from Jira until Get report is clicked.
 */
export function DeliveryReportView() {
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const [infoOpen, setInfoOpen] = useState(false);
  const [preset, setPreset] = useState<DeliveryPreset>("last-month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [busySince, setBusySince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [detailProgress, setDetailProgress] = useState<{
    done: number;
    total: number;
    batchesDone: number;
    batchesTotal: number;
    batchMs: number;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("release");
  const [sortAsc, setSortAsc] = useState(false);
  const [summaryFilter, setSummaryFilter] = useState<SummaryFilter>("total");
  const [replacePreset, setReplacePreset] = useState<DeliveryPreset | null>(null);
  const reportSquadRef = useRef(activeSquadId);

  const listUrl = (chosen: DeliveryPreset) => {
    const params = new URLSearchParams({ preset: chosen, phase: "list" });
    if (activeSquadId) params.set("squadId", activeSquadId);
    if (chosen === "custom") {
      params.set("from", customFrom);
      params.set("to", customTo);
    }
    return `/api/integrations/jira/delivery?${params.toString()}`;
  };

  const receiving = loadingList || detailProgress != null;

  useEffect(() => {
    reportSquadRef.current = activeSquadId;
  }, [activeSquadId]);

  // Another squad's report starts empty (reset during render, not in an effect).
  const [shownSquadId, setShownSquadId] = useState(activeSquadId);
  if (shownSquadId !== activeSquadId) {
    setShownSquadId(activeSquadId);
    setReport(null);
    setError(null);
    setDetailProgress(null);
    setLoadingList(false);
    setBusySince(null);
    setReplacePreset(null);
  }

  useEffect(() => {
    if (!receiving) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [receiving]);

  const loadReport = async (chosen: DeliveryPreset = preset) => {
    if (receiving) return;
    if (chosen === "custom") {
      const rangeError = customSpanError(customFrom, customTo);
      if (rangeError) {
        setError(rangeError);
        return;
      }
    }
    setReplacePreset(null);
    if (chosen !== preset) setPreset(chosen);
    const started = Date.now();
    setBusySince(started);
    setNow(started);
    setLoadingList(true);
    setError(null);
    setDetailProgress(null);
    setSummaryFilter("total");
    setReport(null);
    const squadAtStart = activeSquadId;
    try {
      const response = await fetch(listUrl(chosen), { cache: "no-store" });
      const data = (await response.json()) as DeliveryReport & { error?: string };
      if (reportSquadRef.current !== squadAtStart) return;
      if (!response.ok) {
        setError(data.error || "Could not load the delivery report.");
        return;
      }
      setReport(data);
      const keys = [
        ...new Set(
          [...data.records, ...(data.stillWorking ?? [])].flatMap((record) => [
            record.key,
            ...record.children.map((child) => child.key),
          ]),
        ),
      ];
      if (keys.length === 0) return;
      const batchesTotal = Math.ceil(keys.length / DETAIL_BATCH);
      const samples: number[] = [];
      setDetailProgress({ done: 0, total: keys.length, batchesDone: 0, batchesTotal, batchMs: DETAIL_BATCH_GUESS_MS });
      for (let index = 0; index < keys.length; index += DETAIL_BATCH) {
        const batch = keys.slice(index, index + DETAIL_BATCH);
        const params = new URLSearchParams({
          phase: "details",
          from: data.from,
          to: data.to,
          keys: batch.join(","),
        });
        if ((data.overlappingSprintIds ?? []).length > 0) params.set("sprintIds", data.overlappingSprintIds.join(","));
        if (activeSquadId) params.set("squadId", activeSquadId);
        const batchStarted = Date.now();
        const detailResponse = await fetch(`/api/integrations/jira/delivery?${params.toString()}`, { cache: "no-store" });
        const detail = (await detailResponse.json()) as { patches?: DeliveryDetailPatch[]; error?: string };
        if (reportSquadRef.current !== squadAtStart) return;
        if (!detailResponse.ok) {
          setError(detail.error || "Some hours could not be loaded.");
          break;
        }
        samples.push(Date.now() - batchStarted);
        const batchMs = samples.reduce((sum, sample) => sum + sample, 0) / samples.length;
        setReport((current) => {
          if (!current) return current;
          const applied = applyDeliveryDetails(current.records, detail.patches ?? []);
          const appliedStill = applyDeliveryDetails(current.stillWorking ?? [], detail.patches ?? []);
          return { ...current, records: applied.records, stillWorking: appliedStill.records, summary: applied.summary };
        });
        setDetailProgress({
          done: Math.min(index + batch.length, keys.length),
          total: keys.length,
          batchesDone: samples.length,
          batchesTotal,
          batchMs,
        });
      }
      if (reportSquadRef.current !== squadAtStart) return;
      setReport((current) => {
        if (!current) return current;
        const stillKeys = new Set((current.stillWorking ?? []).map((row) => row.key));
        const settled = settleDeliveryRows([...(current.records ?? []), ...(current.stillWorking ?? [])], stillKeys);
        return {
          ...current,
          records: settled.records,
          stillWorking: settled.stillWorking,
          summary: summarizeDeliveryRecords(settled.records, settled.stillWorking.length),
        };
      });
    } catch {
      if (reportSquadRef.current === squadAtStart) {
        setError("Could not load the delivery report.");
      }
    } finally {
      if (reportSquadRef.current === squadAtStart) {
        setLoadingList(false);
        setDetailProgress(null);
        setBusySince(null);
      }
    }
  };

  const rows = useMemo(() => {
    const source = report?.records ?? [];
    const filtered = source.filter((record) => {
      if (summaryFilter === "worked") return record.workedInPeriod === true;
      if (summaryFilter === "released") return record.releasedInPeriod === true;
      if (summaryFilter === "in-progress") return record.inProgressAtPeriodEnd === true;
      if (summaryFilter === "blocked") return record.deliveryStatus === "blocked";
      if (summaryFilter === "cancelled") return record.deliveryStatus === "cancelled";
      return true;
    });
    const direction = sortAsc ? 1 : -1;
    const value = (record: DeliveryRecord): string | number => {
      if (sortKey === "name") return record.name.toLowerCase();
      if (sortKey === "epic") {
        const key = record.parentEpicKey ?? "";
        const title = record.parentEpicName ?? "";
        return `${key} ${title}`.trim().toLowerCase();
      }
      if (sortKey === "type") return record.recordType;
      if (sortKey === "status") return record.jiraStatus.toLowerCase();
      if (sortKey === "rollout") return record.productionRollout ?? "";
      if (sortKey === "hours") return addHours(record.estimatedDevelopmentHours, record.estimatedTestingHours) ?? -1;
      if (sortKey === "sprints") return record.sprintCount;
      if (sortKey === "schedule") {
        const label = sprintScheduleLabel(record.sprintCount, record.productionRollout === "fully");
        if (label === "On time") return 0;
        if (label === "Carried over") return 1;
        if (label === "Not on production") return 2;
        return 3;
      }
      return record.productionReleaseDate ?? "";
    };
    return filtered.slice().sort((left, right) => {
      if (sortKey === "type") {
        const byType = compareDeliveryRecords(left, right) * direction;
        return byType === 0 ? left.key.localeCompare(right.key) : byType;
      }
      if (sortKey === "release") return compareDeliveryList(left, right, !sortAsc);
      const a = value(left);
      const b = value(right);
      const compared = typeof a === "number" && typeof b === "number" ? (a - b) * direction : String(a).localeCompare(String(b)) * direction;
      return compared === 0 ? left.key.localeCompare(right.key) : compared;
    });
  }, [report, sortAsc, sortKey, summaryFilter]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((current) => !current);
      return;
    }
    setSortKey(key);
    setSortAsc(key !== "release");
  };

  const exportReport = async () => {
    if (!report) return;
    setExporting(true);
    setError(null);
    try {
      const response = await fetch("/api/integrations/jira/delivery", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(activeSquadId ? { "x-squad-id": activeSquadId } : {}),
        },
        body: JSON.stringify({
          ...report,
          records: rows,
          stillWorking: [],
          summary: summarizeDeliveryRecords(rows, 0),
          cards: {
            total: summary?.recordCount ?? rows.length,
            worked: summary?.workedInPeriod ?? 0,
            released: summary?.releasedInPeriod ?? 0,
            inProgress: summary?.inProgressAtPeriodEnd ?? 0,
            blocked: report.records.filter((record) => record.deliveryStatus === "blocked").length,
            cancelled: report.records.filter((record) => record.deliveryStatus === "cancelled").length,
            ...scheduleShareCounts(report.records),
            sprints: summary?.sprintCount ?? 0,
            estimatedDevHours: visibleDevHours,
            estimatedTestHours: visibleTestHours,
            totalEstimatedHours: addHours(visibleDevHours, visibleTestHours),
          },
        }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error || "Could not export the report.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `delivery-${report.from}-to-${report.to}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not export the report.");
    } finally {
      setExporting(false);
    }
  };

  const askForReport = (chosen: DeliveryPreset) => {
    if (receiving) return;
    if (chosen === "custom") {
      const rangeError = customSpanError(customFrom, customTo);
      if (rangeError) {
        setPreset("custom");
        setError(rangeError);
        return;
      }
    }
    if (report) {
      setReplacePreset(chosen);
      return;
    }
    if (chosen !== preset) setPreset(chosen);
    void loadReport(chosen);
  };

  const summary = report?.summary;
  const hoursPending = detailProgress != null;
  const countsPending = loadingList;
  const elapsedMs = busySince == null ? 0 : Math.max(0, now - busySince);
  const { remainingMs, listOverrun } = deliveryRemaining(
    elapsedMs,
    listEstimateMs(preset, customFrom, customTo),
    detailProgress,
  );
  const detailPercent =
    detailProgress && detailProgress.total > 0 ? Math.round((detailProgress.done / detailProgress.total) * 100) : 0;

  const visibleKeys = new Set(rows.map((record) => record.key.trim().toUpperCase()));
  const hourRows = rows.filter((record) => {
    const parentKey = (record.parentKey ?? record.parentEpicKey)?.trim().toUpperCase() ?? "";
    return !parentKey || !visibleKeys.has(parentKey);
  });
  const visibleDevHours = hourRows.reduce<number | null>((total, record) => addHours(total, record.estimatedDevelopmentHours), null);
  const visibleTestHours = hourRows.reduce<number | null>((total, record) => addHours(total, record.estimatedTestingHours), null);
  const count = (value: number | undefined): string => (summary ? String(value ?? 0) : "0");
  const statusCount = (status: "blocked" | "cancelled"): string =>
    report ? String(report.records.filter((record) => record.deliveryStatus === status).length) : "0";
  const filters: Array<{ id: SummaryFilter; label: string; tip: string; value: string; pending: boolean }> = [
    { id: "total", label: "Total", tip: "How many different tickets the squad worked, finished, or released in these dates. Each ticket counts once. Click to show every ticket.", value: count(summary?.recordCount), pending: countsPending },
    { id: "worked", label: "Worked", tip: "Tickets the squad actually worked on in these dates. Click to show only these.", value: count(summary?.workedInPeriod), pending: countsPending || hoursPending },
    { id: "released", label: "Released", tip: "Tickets that reached Production, Released, or Closed in these dates. A Bug, Production Bug, Task, Technical Task, or Spike that moved to Done counts here. Click to show only these.", value: count(summary?.releasedInPeriod), pending: countsPending || hoursPending },
    { id: "in-progress", label: "In progress", tip: "Tickets still being worked on at the end of these dates. Click to show only these.", value: count(summary?.inProgressAtPeriodEnd), pending: countsPending || hoursPending },
    { id: "blocked", label: "Blocked", tip: "Tickets whose status is Blocked. Click to show only these.", value: statusCount("blocked"), pending: countsPending || hoursPending },
    { id: "cancelled", label: "Cancelled", tip: "Tickets whose status is Cancelled or Discoped. Click to show only these.", value: statusCount("cancelled"), pending: countsPending || hoursPending },
  ];
  const schedule = scheduleShareCounts(report?.records ?? []);
  const scheduleShares: Array<{ label: string; tip: string; count: number }> = [
    { label: "Carried over", tip: "Share of the total tickets that were in more than one sprint.", count: schedule.carriedOver },
    { label: "On time", tip: "Share of the total tickets with one sprint that are fully on production.", count: schedule.onTime },
    { label: "Not on production", tip: "Share of the total tickets with one sprint that are not fully on production.", count: schedule.notOnProduction },
    { label: "No sprint", tip: "Share of the total tickets that Jira has in no sprint.", count: schedule.noSprint },
  ];
  const totals: Array<{ label: string; tip: string; value: string; pending: boolean }> = [
    { label: "Dev hours", tip: "Development estimate for the rows you are looking at. An empty field is skipped.", value: summary ? hoursText(visibleDevHours, false) : "-", pending: countsPending },
    { label: "Test hours", tip: "Testing estimate for the rows you are looking at. An empty field is skipped.", value: summary ? hoursText(visibleTestHours, false) : "-", pending: countsPending },
    { label: "Total hours", tip: "Development estimate plus testing estimate for the rows you are looking at.", value: summary ? hoursText(addHours(visibleDevHours, visibleTestHours), false) : "-", pending: countsPending },
  ];
  const summaryButton = (card: (typeof filters)[number]) => {
    const selected = summary != null && summaryFilter === card.id;
    return (
      <button
        key={card.id}
        type="button"
        className={`block h-full w-full min-w-0 overflow-hidden rounded-xl border px-3 py-1.5 text-left shadow-sm ${
          selected ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white hover:border-slate-500"
        } ${summary ? "cursor-pointer" : "cursor-default"}`}
        data-hover-hint={card.tip}
        onClick={() => {
          if (!summary) return;
          setSummaryFilter((current) => (current === card.id ? "total" : card.id));
        }}
      >
        <div className={`flex h-7 items-center text-2xl font-bold tabular-nums leading-none ${selected ? "text-white" : "text-slate-900"}`}>
          {card.pending ? <Spinner /> : card.value}
        </div>
        <div className={`mt-1 truncate text-[11px] font-semibold uppercase tracking-wide ${selected ? "text-slate-200" : "text-slate-500"}`}>
          {card.label}
        </div>
        {card.id === "total" ? (
          <div className="mt-1 space-y-0">
            {scheduleShares.map((share) => (
              <div key={share.label} className="flex items-baseline justify-between gap-2 text-[11px] leading-4" data-hover-hint={share.tip}>
                <span className={selected ? "text-slate-300" : "text-slate-500"}>{share.label}</span>
                <span className={`shrink-0 font-semibold tabular-nums ${selected ? "text-white" : "text-slate-800"}`}>
                  {countsPending || hoursPending ? "" : shareOfTotal(share.count, summary?.recordCount ?? 0)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className={`text-[11px] tabular-nums ${selected ? "text-slate-300" : "text-slate-400"}`}>
            {card.pending ? "" : shareOfTotal(Number(card.value), summary?.recordCount ?? 0)}
          </div>
        )}
      </button>
    );
  };
  const totalCard = filters.find((card) => card.id === "total");

  return (
    <main className="relative mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 overflow-hidden">
      {replacePreset ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setReplacePreset(null)}
          role="presentation"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-replace-title"
          >
            <h2 id="delivery-replace-title" className="text-base font-semibold text-slate-900">
              Get another report?
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              This reads Jira again for {PRESETS.find((item) => item.id === replacePreset)?.label ?? "these dates"}
              {replacePreset === "custom" && customFrom && customTo ? ` (${customFrom} to ${customTo})` : ""}. The report
              on screen will be replaced.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm text-slate-700"
                data-hover-hint="Keep the report that is already on screen."
                onClick={() => setReplacePreset(null)}
              >
                Keep this report
              </button>
              <button
                type="button"
                className="btn-primary px-3 py-1.5 text-sm"
                data-hover-hint="Read Jira again and replace the report on screen."
                onClick={() => void loadReport(replacePreset)}
              >
                Get report
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {receiving ? (
        <div className="jira-sync-loading-backdrop" role="presentation">
          <div
            className="jira-sync-loading-card"
            role="dialog"
            aria-modal="true"
            aria-busy="true"
            aria-labelledby="delivery-loading-title"
          >
            <div className="flex items-center gap-3">
              <span className="jira-sync-loading-spinner" aria-hidden />
              <h2 id="delivery-loading-title" className="min-w-0 flex-1 text-base font-semibold leading-snug">
                Getting the report
              </h2>
            </div>
            <div className="jira-sync-banner-bar mt-3" aria-hidden>
              {detailProgress ? (
                <div className="jira-sync-banner-bar-fill" style={{ width: `${detailPercent}%` }} />
              ) : (
                <div className="jira-sync-banner-bar-indeterminate" />
              )}
            </div>
            <ol className="mt-3 space-y-2" aria-live="polite">
              {LOAD_STEPS.map((label, index) => {
                const current = detailProgress ? index === 1 : index === 0;
                const done = detailProgress != null && index === 0;
                return (
                  <li
                    key={label}
                    className={`flex items-center gap-2 text-[13px] leading-snug ${current ? "font-semibold text-slate-900" : done ? "text-slate-600" : "text-slate-400"}`}
                    aria-current={current ? "step" : undefined}
                  >
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px]">
                      {done ? "✓" : index + 1}
                    </span>
                    <span className="min-w-0 flex-1">{label}</span>
                    {index === 1 && detailProgress ? (
                      <span className="shrink-0 tabular-nums">{detailProgress.done} of {detailProgress.total}</span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 text-[13px] font-semibold tabular-nums text-slate-800">
              Elapsed {formatClock(elapsedMs)}
              {listOverrun ? " · past the first estimate" : remainingMs > 0 ? ` · about ${formatRemaining(remainingMs)} left` : " · finishing"}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="section-title" data-hover-hint="Delivery report for the squad selected in the sidebar. The dates decide which tickets are listed.">
            Delivery
          </h1>
          <button
            type="button"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-xs font-bold text-slate-600"
            aria-label="About this report"
            data-hover-hint="Open a short explanation of the dates, the columns, and the summary cards."
            onClick={() => setInfoOpen(true)}
          >
            i
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            disabled={receiving}
            data-hover-hint={report ? "Ask before reading Jira again for the dates you picked." : "Load this squad's tickets for the dates you picked. The page stays locked until the list is ready."}
            onClick={() => askForReport(preset)}
          >
            Get report
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!report || loadingList || hoursPending || exporting}
            data-hover-hint={hoursPending ? "Wait until the status dates have loaded, then download the rows on screen." : "Download the rows on screen as an Excel file."}
            onClick={() => void exportReport()}
          >
            {exporting ? "Exporting…" : "Export Excel"}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-end gap-2">
        {PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`rounded-xl border px-3 py-1.5 text-sm ${
              preset === item.id ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"
            }`}
            data-hover-hint={report ? `${item.hint} You confirm before a new report replaces this one.` : item.hint}
            onClick={() => {
              if (receiving || item.id === preset) return;
              if (!report) {
                setPreset(item.id);
                setError(null);
                return;
              }
              if (item.id === "custom" && customSpanError(customFrom, customTo)) {
                setPreset("custom");
                return;
              }
              setReplacePreset(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
        {preset === "custom" ? (
          <>
            <label className="text-sm text-slate-600" data-hover-hint="First day of the custom range, included.">
              From
              <input type="date" className="field-input mt-1 block px-2 py-1 text-sm" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
            </label>
            <label className="text-sm text-slate-600" data-hover-hint="Last day of the custom range, included. At most one year after the start.">
              To
              <input type="date" className="field-input mt-1 block px-2 py-1 text-sm" value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
            </label>
          </>
        ) : null}
      </div>

      {error ? <p className="shrink-0 text-sm text-red-600">{error}</p> : null}
      {report ? (
        <p className="flex shrink-0 flex-wrap items-baseline gap-x-4 text-sm text-slate-500">
          <span data-hover-hint="The dates this report used. Changing the period asks before Jira is read again.">
            {report.from} to {report.to}
          </span>
          <span data-hover-hint="How many different sprints those tickets were in.">
            <span className="font-semibold tabular-nums text-slate-800">{countsPending ? "…" : summary?.sprintCount ?? 0}</span> sprints
          </span>
        </p>
      ) : (
        <p className="shrink-0 text-sm text-slate-500" data-hover-hint="Pick a period, then Get report. The squad is the one selected in the sidebar.">
          Choose the dates, then click Get report. The squad is the one selected in the sidebar.
        </p>
      )}
      {report?.warnings.map((warning) => (
        <p key={warning} className="shrink-0 text-sm text-amber-700" data-hover-hint={warning}>
          {warning}
        </p>
      ))}

      <div
        className="grid shrink-0 gap-2"
        style={{
          gridTemplateColumns: "18rem repeat(15, minmax(0, 1fr))",
          gridTemplateRows: "5rem 3.75rem",
        }}
      >
        <div className="h-full min-h-0 w-full min-w-0" style={{ gridColumn: "1", gridRow: "1 / span 2" }}>
          {totalCard ? summaryButton(totalCard) : null}
        </div>
        {filters
          .filter((card) => card.id !== "total")
          .map((card, index) => (
            <div key={card.id} className="h-full min-h-0 w-full min-w-0" style={{ gridColumn: `${2 + index * 3} / span 3`, gridRow: "1" }}>
              {summaryButton(card)}
            </div>
          ))}
        {totals.map((card, index) => (
          <div
            key={card.label}
            className="flex h-full min-h-0 w-full min-w-0 flex-col justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5"
            style={{ gridColumn: `${2 + index * 5} / span 5`, gridRow: "2" }}
            data-hover-hint={card.tip}
          >
            <div className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">{card.label}</div>
            <div className="mt-0.5 flex h-5 items-center text-sm font-semibold tabular-nums text-slate-700">
              {card.pending ? <Spinner /> : card.value}
            </div>
          </div>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto rounded-2xl border border-slate-200 bg-white" style={{ scrollbarGutter: "stable" }}>
        <table className="w-full table-fixed text-left text-[13px]">
          <colgroup>
            <col className="w-[4%]" />
            <col className="w-[22%]" />
            <col className="w-[18%]" />
            <col className="w-[8%]" />
            <col className="w-[9%]" />
            <col className="w-[10%]" />
            <col className="w-[9%]" />
            <col className="w-[5%]" />
            <col className="w-[9%]" />
            <col className="w-[6%]" />
          </colgroup>
          <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th className="w-12 px-3 py-2" data-hover-hint="Row number in the current sort.">#</th>
              {(
                [
                  ["name", "Ticket", "Ticket key and title. Opens the ticket in Jira."],
                  ["epic", "Epic", "Epic key and title. Opens the epic in Jira."],
                  ["type", "Type", "Story, bug, task, technical task, or subtask."],
                  ["status", "Status", "The status Jira has on this ticket now."],
                  ["rollout", "On production", "Fully when this ticket is in Production, Released, or Closed. A Bug, Production Bug, Task, Technical Task, or Spike is fully on production when it is Done. A subtask is not listed when its parent is in this squad."],
                  ["hours", "Hours", DELIVERY_ESTIMATE_NOTE],
                  ["sprints", "Sprints", "Every sprint Jira still has on this ticket."],
                  ["schedule", "Schedule", "No sprint when Jira has none. Not on production when there is one sprint and the ticket is not fully on production. On time when there is one sprint and it is fully on production. Carried over when there is more than one sprint."],
                  ["release", "Release date", "The day it moved to Production, Released, or Closed. A Done Bug, Production Bug, Task, Technical Task, or Spike uses the day it moved to Done. Closing after that keeps the earlier day. A subtask kept because its parent is another squad uses the parent's release day."],
                ] as Array<[SortKey, string, string]>
              ).map(([key, label, tip]) => (
                <th key={key} className="px-3 py-2" data-hover-hint={`${tip} Click to sort.`}>
                  <button type="button" className="flex w-full cursor-pointer items-center gap-1 text-left font-semibold" onClick={() => toggleSort(key)}>
                    {label}
                    <span className={sortKey === key ? "text-slate-900" : "text-slate-300"}>{sortKey === key ? (sortAsc ? "↑" : "↓") : "↕"}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((record, index) => (
              <RecordRows key={record.key} record={record} hoursPending={hoursPending} siteUrl={report?.siteUrl} number={index + 1} />
            ))}
            {!loadingList && rows.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-3 py-6 text-sm text-slate-500"
                  data-hover-hint={
                    report
                      ? "Nothing in this group matched the dates. Click another summary card."
                      : "The table fills in after Get report."
                  }
                >
                  {report
                    ? "Nothing in this group. Click Total to see every ticket that was worked or released."
                    : "The list appears after Get report."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {infoOpen ? <ReportInfo onClose={() => setInfoOpen(false)} /> : null}
    </main>
  );
}

const ReportInfo = ({ onClose }: { onClose: () => void }) => (
  <div
    className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
    onClick={onClose}
    role="presentation"
  >
    <div
      className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delivery-info-title"
    >
      <h2 id="delivery-info-title" className="text-base font-semibold text-slate-900">
        About this report
      </h2>
      <div className="mt-3 space-y-3 text-sm text-slate-700">
        <p>
          A ticket stays when the squad worked it or released it inside the dates. One ticket can be
          more than one of those. Created during the dates is not enough on its own. Done is completed. A Bug, Production Bug, Task,
          Technical Task, or Spike ends at Done, so that Done day is its release. A subtask is not listed when its parent
          is in this squad. When the parent is another squad, our subtask stays and its release date is the parent&apos;s.
          Production is released for every other type. The flags use the status history, not only the status the ticket has today.
        </p>
        <div>
          <p className="font-semibold text-slate-900">Hours</p>
          <p className="mt-1">{DELIVERY_ESTIMATE_NOTE}</p>
        </div>
        <p>{DELIVERY_DURATION_NOTE}</p>
      </div>
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" data-hover-hint="Close this explanation." onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  </div>
);

const ticketHref = (siteUrl: string | undefined, key: string): string => {
  const issueKey = parseJiraIssueKey(key);
  if (!issueKey || !siteUrl?.trim()) return "";
  return safeStoryHref(buildJiraIssueBrowseUrl(siteUrl, issueKey));
};

const RecordRows = ({
  record,
  hoursPending,
  siteUrl,
  number,
}: {
  record: DeliveryRecord;
  hoursPending: boolean;
  siteUrl?: string;
  number: number;
}) => {
  const href = ticketHref(siteUrl, record.key);
  const name = record.name.trim();
  const title = (
    <>
      <span className="font-semibold text-slate-900">{record.key}</span>
      {name && name.toUpperCase() !== record.key.toUpperCase() ? <span className="text-slate-700"> {name}</span> : null}
    </>
  );
  const epicKey = record.parentEpicKey?.trim() ?? "";
  const epicName = record.parentEpicName?.trim() ?? "";
  const epicHref = epicKey ? ticketHref(siteUrl, epicKey) : "";
  const epicTitle = epicKey ? (
    <>
      <span className="font-semibold text-slate-900">{epicKey}</span>
      {epicName && epicName.toUpperCase() !== epicKey.toUpperCase() ? <span className="text-slate-700"> {epicName}</span> : null}
    </>
  ) : null;
  return (
  <tr>
    <td className="px-3 py-2 tabular-nums text-slate-500" data-hover-hint={`Row ${number} in the current sort.`}>
      {number}
    </td>
    <td className="max-w-0 px-3 py-2">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="block cursor-pointer truncate hover:underline"
          data-hover-hint={`Open ${record.key} in Jira.`}
        >
          {title}
        </a>
      ) : (
        <div className="truncate" data-hover-hint={`${record.name} (${record.key}).`}>{title}</div>
      )}
    </td>
    <td className="max-w-0 px-3 py-2">
      {epicTitle && epicHref ? (
        <a
          href={epicHref}
          target="_blank"
          rel="noopener noreferrer"
          className="block cursor-pointer truncate hover:underline"
          data-hover-hint={`Open ${epicKey} in Jira.`}
        >
          {epicTitle}
        </a>
      ) : epicTitle ? (
        <div className="truncate" data-hover-hint={`${epicName || epicKey}.`}>{epicTitle}</div>
      ) : (
        <span data-hover-hint="This ticket has no epic.">-</span>
      )}
    </td>
    <td className="px-3 py-2" data-hover-hint={`Jira issue type: ${record.recordType}.`}>
      {record.recordType}
    </td>
    <td className="px-3 py-2" data-hover-hint={`Jira status now: ${record.jiraStatus || "unknown"}.`}>
      {record.jiraStatus || "-"}
    </td>
    <td
      className="px-3 py-2"
      data-hover-hint="Fully when this ticket is in Production, Released, or Closed. A Done Bug, Production Bug, Task, Technical Task, or Spike counts as fully on production."
    >
      {hoursPending || !record.productionRollout ? <Spinner /> : PRODUCTION_ROLLOUT_LABEL[record.productionRollout]}
    </td>
    <td
      className="px-3 py-2"
      data-hover-hint={`Development estimate ${hoursText(record.estimatedDevelopmentHours, false)}. Testing estimate ${hoursText(record.estimatedTestingHours, false)}. When this ticket's own field is empty, the number is the sum of its children in this squad. An empty field is -.`}
    >
      {hoursPending ? (
        <Spinner />
      ) : (
        <>
          <div>Dev {hoursText(record.estimatedDevelopmentHours, false)}</div>
          <div>Test {hoursText(record.estimatedTestingHours, false)}</div>
          <div className="font-semibold">
            Total {hoursText(addHours(record.estimatedDevelopmentHours, record.estimatedTestingHours), false)}
          </div>
        </>
      )}
    </td>
    <td
      className="px-3 py-2"
      data-hover-hint={
        record.sprintNames.length > 0
          ? `${record.sprintCount} sprint${record.sprintCount === 1 ? "" : "s"}: ${record.sprintNames.join(", ")}.`
          : "Jira has no sprint on this ticket."
      }
    >
      {hoursPending ? <Spinner /> : record.sprintCount}
    </td>
    <td
      className="px-3 py-2"
      data-hover-hint={
        record.sprintCount <= 0
          ? "No sprint on this ticket."
          : record.sprintCount > 1
            ? `Carried over ${record.sprintCount} sprints: ${record.sprintNames.join(", ")}.`
            : record.productionRollout === "fully"
              ? `On time. One sprint and fully on production: ${record.sprintNames.join(", ") || "unnamed"}.`
              : "Not on production. One sprint, and this ticket is not fully on production."
      }
    >
      {hoursPending ? <Spinner /> : sprintScheduleLabel(record.sprintCount, record.productionRollout === "fully")}
    </td>
    <td className="px-3 py-2" data-hover-hint="The day this ticket moved to Production, Released, or Closed. A Done Bug, Production Bug, Task, Technical Task, or Spike uses its Done day. Closing later keeps that earlier day. A subtask whose parent is another squad uses the parent's release day.">
      {hoursPending ? <Spinner /> : formatDeliveryReleaseDate(record.productionReleaseDate)}
    </td>
  </tr>
  );
};

/** Shared capacity pieces: hour formatting, the usage bar, its legend, and one person's capacity box. */
import type { HomeCapacityRow } from "@/lib/capacity/squadCapacity";

export const formatHours = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`;

/** One bar: reserved, days off and Jira hours against the sprint's available hours; green is what is left, labelled above. */
export function UsageBar({ row }: { row: HomeCapacityRow }) {
  const capacity = row.capacity;
  if (!capacity || capacity.available <= 0) return null;
  const parts = [
    { key: "reserved", hours: capacity.reserved, className: "bg-slate-400", label: "Reserved" },
    { key: "vacation", hours: capacity.vacation, className: "bg-amber-400", label: "Days off" },
    { key: "jira", hours: capacity.jira, className: "bg-sky-500", label: "Jira" },
  ];
  const used = parts.reduce((sum, part) => sum + part.hours, 0);
  const scale = Math.max(capacity.available, used);
  const free =
    capacity.overCapacity > 0
      ? { text: `${formatHours(capacity.overCapacity)} over`, className: "text-rose-700" }
      : capacity.remaining > 0
        ? { text: `${formatHours(capacity.remaining)} free`, className: "text-emerald-700" }
        : { text: "No time free", className: "text-rose-700" };
  return (
    <div className="flex w-full flex-col gap-0.5">
      <span className={`self-end text-[11px] font-semibold leading-none ${free.className}`}>{free.text}</span>
      <div
        className="flex h-2 w-full overflow-hidden rounded-full bg-emerald-100"
        role="img"
        aria-label={`Reserved ${capacity.reserved} h, days off ${capacity.vacation} h, Jira ${capacity.jira} h, left ${capacity.remaining} h of ${capacity.available} h`}
      >
        {parts.map((part) =>
          part.hours > 0 ? (
            <span
              key={part.key}
              className={part.className}
              style={{ width: `${(part.hours / scale) * 100}%` }}
              title={`${part.label}: ${formatHours(part.hours)}`}
            />
          ) : null,
        )}
      </div>
    </div>
  );
}

/** Colour key for the usage bar. */
export function UsageLegend() {
  return (
    <span className="flex flex-wrap items-center gap-3 text-[12px] text-slate-500">
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-slate-400" /> Reserved</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-amber-400" /> Days off</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-sky-500" /> Jira</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded bg-emerald-100 ring-1 ring-emerald-300" /> Left</span>
    </span>
  );
}

function Stat({ label, value, tone = "plain" }: { label: string; value: string; tone?: "plain" | "good" | "danger" }) {
  const valueClass = tone === "good" ? "text-emerald-700" : tone === "danger" ? "text-rose-700" : "text-slate-900";
  return (
    <div className="min-w-0 rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
      <div className="truncate text-[9px] font-semibold text-slate-600">{label}</div>
      <div className={`text-[12px] font-bold tabular-nums ${valueClass}`}>{value}</div>
    </div>
  );
}

/**
 * One person's sprint capacity: the usage bar, then reserved, days off, Jira and what is left, with the red flag and
 * over-capacity hours. People without a level show a "needs a level" note instead.
 * @param onHow - Opens the explanation of the numbers.
 */
export function PersonCapacityBox({ row, onHow }: { row: HomeCapacityRow | null | undefined; onHow?: () => void }) {
  const how = onHow ? (
    <button
      type="button"
      className="text-[10px] font-semibold text-blue-800 underline"
      onClick={(event) => {
        event.stopPropagation();
        onHow();
      }}
    >
      How?
    </button>
  ) : null;
  if (!row) {
    return <p className="text-[11px] text-slate-500">Capacity loading…</p>;
  }
  const capacity = row.capacity;
  if (!capacity) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span
          className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-medium text-amber-800"
          title="Not counted until a level is set in Access Control"
        >
          Needs a level
        </span>
        {how}
      </div>
    );
  }
  const lentTotal = row.lent.reduce((sum, item) => sum + item.hours, 0);
  return (
    <div className="space-y-1" aria-label={capacity.flagged ? `${row.name}: no hours left` : undefined}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={`font-semibold ${capacity.flagged ? "text-rose-700" : "text-emerald-700"}`}>
          {capacity.flagged ? <span title="No hours left">🚩 </span> : null}
          {formatHours(capacity.remaining)} left
          <span className="font-normal text-slate-500"> of {formatHours(capacity.available)}</span>
        </span>
        <span className="flex items-center gap-2">
          {capacity.overCapacity > 0 ? (
            <span className="tag bg-rose-100 text-[10px] font-semibold text-rose-800">
              Over +{formatHours(capacity.overCapacity)}
            </span>
          ) : null}
          {how}
        </span>
      </div>
      <UsageBar row={row} />
      <div className="grid grid-cols-3 gap-1">
        <Stat label="Reserved" value={formatHours(capacity.reserved)} />
        <Stat label="Days off" value={formatHours(capacity.vacation)} />
        {row.jiraIgnored ? (
          <Stat label="Jira" value="Not counted" />
        ) : (
          <Stat label={lentTotal > 0 ? `Jira (lent ${formatHours(lentTotal)})` : "Jira"} value={formatHours(capacity.jira)} />
        )}
      </div>
    </div>
  );
}

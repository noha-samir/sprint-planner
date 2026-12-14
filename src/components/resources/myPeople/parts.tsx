/** Presentational pieces of the My People tab: the Removed tag, the duplicate home-squad notice, and the capacity explainer. */
import { capacityDayBreakdownCopy, sprintCapacityBreakdown } from "@/lib/scheduler/capacityBreakdown";
import {
  refreshSquadPeople,
  setSquadPeopleDuplicates,
  type SquadPeopleBody,
  type SquadPersonRecord,
} from "@/lib/planner/squadPeopleClient";
import type { Config } from "@/lib/scheduler/types";

/** "Removed" tag for a person no longer in Access; renders nothing otherwise. */
export function RemovedTag({ person }: { person: SquadPersonRecord }) {
  if (!person.removed) return null;
  return (
    <span className="tag shrink-0 bg-rose-100 text-[10px] font-semibold text-rose-800" title="Removed from Access">
      Removed
    </span>
  );
}

/** Super-admin notice listing people on several squads, each with a picker that saves their home squad. */
export function DuplicateHomesNotice({
  duplicates,
  squadHeaders,
  activeSquadId,
  setBanner,
}: {
  duplicates: SquadPeopleBody["duplicates"];
  squadHeaders: Record<string, string>;
  activeSquadId: string | null;
  setBanner: (banner: { text: string; tone: "info" | "error" }) => void;
}) {
  return (
    <div className="shrink-0 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Pick a home squad before these people can be added again.</p>
      {duplicates.map((row) => (
        <label key={row.accountId} className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{row.resourceName}</span>
          <select
            className="field-input px-2 py-1 text-xs"
            defaultValue=""
            onChange={(event) => {
              const squadId = event.target.value;
              if (!squadId) return;
              void (async () => {
                const response = await fetch("/api/people", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json", ...squadHeaders },
                  body: JSON.stringify({ accountId: row.accountId, squadId }),
                });
                const body = (await response.json().catch(() => null)) as {
                  error?: string;
                  duplicates?: SquadPeopleBody["duplicates"];
                } | null;
                if (!response.ok) {
                  setBanner({ text: body?.error || "Could not save the home squad.", tone: "error" });
                  return;
                }
                if (activeSquadId && body?.duplicates) setSquadPeopleDuplicates(activeSquadId, body.duplicates);
                setBanner({ text: `${row.resourceName} now belongs to that squad.`, tone: "info" });
                if (activeSquadId) void refreshSquadPeople(activeSquadId, true);
              })();
            }}
          >
            <option value="">Choose home squad…</option>
            {row.squads.map((squad) => (
              <option key={squad.squadId} value={squad.squadId}>
                {squad.squadName}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

/** The "How?" explainer for the capacity and utilization numbers on a person card. */
export function CapacityCalcDialog({
  config,
  capacityBreakdown,
  sprintWorkingDays,
  totalWorkingHours,
  devHoursPerDay,
  onClose,
}: {
  config: Config;
  capacityBreakdown: ReturnType<typeof sprintCapacityBreakdown>;
  sprintWorkingDays: number;
  totalWorkingHours: number;
  devHoursPerDay: number;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h3 className="text-base font-semibold text-slate-900">Capacity & utilization</h3>
        <div className="mt-2 space-y-1 text-[12px] text-slate-700">
          <p>
            Working days: <span className="font-bold">{sprintWorkingDays}</span>
          </p>
          <p>
            Total: <span className="font-bold">{Math.round(totalWorkingHours)}h</span> ({sprintWorkingDays} × {config.hoursPerDay}h/day)
          </p>
          <p>
            Dev: <span className="font-bold">{capacityBreakdown.devHours}h</span> · Preparations:{" "}
            <span className="font-bold">{capacityBreakdown.prepHours}h</span>
          </p>
          <p className="text-slate-600">{capacityDayBreakdownCopy(config.hoursPerDay, devHoursPerDay)}</p>
          <p className="text-slate-600">Taken / Rem uses dev capacity only. UAT and Production stories are excluded from Taken.</p>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" className="btn-primary px-3 py-1.5 text-[12px]" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

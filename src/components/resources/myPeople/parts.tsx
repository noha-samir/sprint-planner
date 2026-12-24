/** Presentational pieces of the My People tab: the Removed tag, the duplicate home-squad notice, and the capacity explainer. */
import Link from "next/link";
import type { CapacitySprint } from "@/lib/capacity/capacity";
import {
  refreshSquadPeople,
  setSquadPeopleDuplicates,
  type SquadPeopleBody,
  type SquadPersonRecord,
} from "@/lib/planner/squadPeopleClient";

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

/** The "How?" explainer for the capacity numbers on a person card (the same numbers as the Capacity page). */
export function CapacityCalcDialog({ sprint, onClose }: { sprint: CapacitySprint; onClose: () => void }) {
  const days = sprint.workingDays.length;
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
        aria-labelledby="capacity-calc-title"
      >
        <h3 id="capacity-calc-title" className="text-base font-semibold text-slate-900">
          How capacity is counted
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-[12px] text-slate-700">
          <li>
            <span className="font-semibold">Sprint hours:</span> {days} working days × {sprint.hoursPerDay} h ={" "}
            <span className="font-bold">{days * sprint.hoursPerDay} h</span>. Public holidays are left out; the planning
            day (one per sprint) counts, but what its meetings leave is not free for tasks (the board books no story work on it).
          </li>
          <li>
            <span className="font-semibold">Reserved:</span> meetings and other shared activities for the person&apos;s
            level and track (set by a super admin under Config).
          </li>
          <li>
            <span className="font-semibold">Days off:</span> working days off in the sprint × {sprint.hoursPerDay} h. A day
            off also drops that day&apos;s meetings, so the day counts once.
          </li>
          <li>
            <span className="font-semibold">Planner:</span> the hours estimated in the planner for stories Jira does not
            count yet: each part&apos;s hours shared by its developers, QC hours by the QC engineers (remaining hours after
            Mark progress). Integration and buffer hours are not counted.
          </li>
          <li>
            <span className="font-semibold">Jira:</span> development estimates (else Original Estimate) for the assignee and
            testing estimates for the QC engineer, on every issue in the open sprint except epics, on this squad and on
            squads that borrow the person. Once a story has Jira hours of a kind, those come from Jira, not the planner,
            so a story is never counted twice.
          </li>
          <li>
            <span className="font-semibold">Managers:</span> engineering managers and senior EMs count reserved
            activities only, not planner or Jira hours.
          </li>
          <li>
            <span className="font-semibold">Left:</span> sprint hours − reserved − days off − planning-day hours − planner −
            Jira, never below 0.
            Anything beyond is <span className="font-semibold">over capacity</span>; 🚩 means nothing is left (not shown
            for someone off the whole sprint).
          </li>
          <li>People without a level in Access Control are not counted.</li>
        </ul>
        <div className="mt-3 flex justify-end gap-2">
          <Link href="/capacity" className="btn-secondary px-3 py-1.5 text-[12px]" onClick={onClose}>
            Open Capacity
          </Link>
          <button type="button" className="btn-primary px-3 py-1.5 text-[12px]" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

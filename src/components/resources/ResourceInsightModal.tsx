"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { sessionCapabilities } from "@/lib/access/control";
import { personTitleOrNull, type PersonTitle } from "@/lib/access/personTitle";
import { formatHours, PersonCapacityBox } from "@/components/capacity/capacityParts";
import { useSquadCapacity } from "@/components/capacity/useSquadCapacity";
import { CapacityCalcDialog } from "@/components/resources/myPeople/parts";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { useSquadPeople } from "@/components/resources/useSquadPeople";
import { carriedHoursPatch, summarizeVacationRanges } from "@/lib/planner/personCapacity";
import {
  personCardResource,
  resolvePersonCard,
  TITLE_BY_RESOURCE_TYPE,
} from "@/lib/planner/personCard";
import { resourceDisplayName } from "@/lib/planner/resourceIdentity";
import {
  buildResourceInsightTaskRows,
  sumResourceInsightHoursByOrigin,
  type ResourceInsightTaskRow,
} from "@/lib/planner/resourceInsightTasks";
import { statusChipClass } from "@/lib/scheduler/taskStatus";
import type { Resource } from "@/lib/scheduler/types";
import { useSession } from "next-auth/react";
import { usePlannerStore } from "@/store/usePlannerStore";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";

type Props = {
  /** Assignee label clicked on the dashboard. */
  resourceName?: string | null;
  /** Person key (Jira account id) when opened from a profile, e.g. My People. */
  accountId?: string | null;
  onClose: () => void;
  /** Hide the People & Jira link (My People). */
  hideResourcesLink?: boolean;
};

const phaseCardClass = (resource: Resource | null) => {
  if (!resource) return "phase-int";
  if (resource.type === "BE") return "phase-be";
  if (resource.type === "FE") return "phase-fe";
  if (resource.type === "MO") return "phase-mo";
  if (resource.type === "QC") return "phase-qc";
  if (resource.type === "PM") return "phase-pm";
  return "phase-int";
};

const isLinksOnlyTitle = (title: PersonTitle | null | undefined): boolean =>
  title === "Engineering Manager" ||
  title === "Senior Engineering Manager" ||
  title === "Product Manager";

const isLinksOnlyResource = (resource: Resource | null, personTitle?: PersonTitle | null): boolean => {
  const known = personTitleOrNull(personTitle) ?? personTitle ?? null;
  if (isLinksOnlyTitle(known)) return true;
  if (!resource) return false;
  return resource.type === "PM" || resource.type === "OtherSquad";
};

const renderTaskSection = (
  title: string,
  rows: ResourceInsightTaskRow[],
  options?: {
    onCarryHours?: (taskId: string, hours: number) => void;
    linksOnly?: boolean;
  },
) => {
  if (rows.length === 0) {
    return null;
  }
  const linksOnly = Boolean(options?.linksOnly);
  const onCarryHours = options?.onCarryHours;
  return (
    <div className="space-y-1">
      <div className="sticky top-0 z-[1] bg-white/90 px-0.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600 backdrop-blur-sm">
        {title} · {rows.length}
      </div>
      {rows.map((entry) => {
        const href = safeStoryHref(entry.storyLink);
        return (
          <div key={entry.taskId} className="rounded border border-white/50 bg-white/70 p-1.5">
            <div className="flex items-start justify-between gap-2">
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="line-clamp-2 text-[12px] font-semibold text-blue-700 underline"
                >
                  {entry.storyLabel}
                </a>
              ) : (
                <span className="line-clamp-2 text-[12px] font-semibold text-slate-800">{entry.storyLabel}</span>
              )}
              <div className="flex shrink-0 flex-col items-end gap-0.5">
                {!linksOnly && entry.origin === "carry" && onCarryHours ? (
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    className="field-input w-16 px-1 py-0.5 text-right text-[12px] font-bold tabular-nums"
                    aria-label={`Carried hours for ${entry.storyLabel}`}
                    defaultValue={Math.round(entry.totalHours * 10) / 10}
                    onClick={(event) => event.stopPropagation()}
                    onBlur={(event) => onCarryHours(entry.taskId, Number(event.target.value))}
                  />
                ) : null}
                {!linksOnly && !(entry.origin === "carry" && onCarryHours) ? (
                  <span className="text-[12px] font-bold tabular-nums text-slate-900">
                    {Math.round(entry.totalHours)}h
                  </span>
                ) : null}
                <span className={`tag ${statusChipClass(entry.status)}`} title="Jira status">
                  {entry.status}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** Person card: profile, utilization and the stories assigned to one person. */
export function ResourceInsightModal({ resourceName = null, accountId = null, onClose, hideResourcesLink }: Props) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const canEditHours = Boolean(sessionCapabilities(session, activeSquadId)?.canWrite);
  const { resources, tasks, config, updateTask } = usePlannerStore();
  const peopleBody = useSquadPeople();
  const { sprint, capacity } = useSquadCapacity();
  const [calcInfoOpen, setCalcInfoOpen] = useState(false);

  // The person profile (title, squad, days off, lent hours) is the source of truth; the board row only
  // carries utilization. A profile with no board row still gets a full card.
  const { person, resource: boardResource } = resolvePersonCard(
    { accountId, label: resourceName },
    peopleBody?.people ?? [],
    resources,
  );
  const resource = personCardResource(person, boardResource);
  const personTitle: PersonTitle | null =
    person?.accessTitle ?? (resource ? TITLE_BY_RESOURCE_TYPE[resource.type] ?? null : null);
  const resolvedResourceName = resource?.name ?? resourceName ?? "";
  const displayTitle = boardResource
    ? resourceDisplayName(boardResource)
    : person?.name ?? resolvedResourceName;
  const linksOnly = isLinksOnlyResource(resource, personTitle);

  const assignedTasks: ResourceInsightTaskRow[] = resource
    ? buildResourceInsightTaskRows(tasks, resource, resources).sort((a, b) => {
        if (a.origin !== b.origin) {
          return a.origin === "new" ? -1 : 1;
        }
        return b.totalHours - a.totalHours;
      })
    : [];
  const activeTasks = assignedTasks.filter((row) => !row.pastDev);
  const pastDevTasks = assignedTasks.filter((row) => row.pastDev);

  const activeSplit = sumResourceInsightHoursByOrigin(activeTasks);

  const borrowed = person
    ? person.borrowed
    : (config.borrowedPeople ?? []).some(
        (name) => name.trim().toLowerCase() === resolvedResourceName.trim().toLowerCase(),
      );
  const vacations = person?.vacations ?? [];
  const daysOff = summarizeVacationRanges(config, vacations).workingDayKeys.length;

  // Same numbers as the Capacity page and the My People card.
  const capacityAccountId = person?.accountId ?? boardResource?.jiraAccountId?.trim() ?? "";
  const homeCapacityRow = capacityAccountId ? capacity?.rows.find((row) => row.accountId === capacityAccountId) : undefined;
  const borrowedCapacityRow = capacityAccountId
    ? capacity?.borrowed.find((row) => row.accountId === capacityAccountId)
    : undefined;
  const capacityLoading = !capacity && Boolean(person) && !person?.borrowed && !person?.headerOnly && !linksOnly;
  const hourSplit = activeSplit;
  const newTasks = activeTasks.filter((row) => row.origin === "new");
  const carryTasks = activeTasks.filter((row) => row.origin === "carry");

  if (!resourceName && !accountId) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-300 bg-white p-3 shadow-sm"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="resource-insight-title"
      >
        <div className={`flex min-h-0 flex-col rounded-xl border p-2 ${phaseCardClass(resource)}`}>
          <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <div
              id="resource-insight-title"
              className="field-input min-w-0 flex-1 cursor-default bg-white/70 py-2 text-sm font-semibold text-slate-900"
            >
              {displayTitle}
            </div>
            <button
              type="button"
              className="btn-secondary shrink-0 self-start px-2 py-1 text-[13px] sm:self-center"
              title="Close this person's details"
              onClick={onClose}
            >
              Close
            </button>
          </div>
          {person ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
              <PersonTitleTag title={personTitle} />
              <span className="font-medium">
                {person.borrowed
                  ? `Borrowed from ${person.homeSquadName}`
                  : person.headerOnly
                    ? "Follow-up"
                    : `Home: ${person.homeSquadName}`}
              </span>
              {person.borrowed || person.headerOnly ? null : (
                <span>{daysOff === 1 ? "1 working day off" : `${daysOff} working days off`}</span>
              )}
              {person.removed ? <span className="tag bg-slate-200 text-slate-600">Removed</span> : null}
              {person.jiraSynced ? null : (
                <span className="tag bg-amber-100 text-amber-800" title={person.jiraSyncError ?? undefined}>
                  Needs Jira sync
                </span>
              )}
            </div>
          ) : null}
          {resource ? (
            <>
              {homeCapacityRow || borrowedCapacityRow || capacityLoading ? (
                <section className="mt-1.5 rounded-lg border border-white/40 bg-white/50 p-2" aria-label="Sprint capacity">
                  <p className="mb-1 text-[11px] font-semibold text-slate-800">Sprint capacity</p>
                  {borrowedCapacityRow && borrowed ? (
                    <p className="text-[12px] text-slate-700">
                      <span className="font-semibold">{formatHours(borrowedCapacityRow.jiraHere)}</span> in Jira on this
                      squad. Reserved hours and days off count on {borrowedCapacityRow.homeSquadName || "the home squad"}.
                    </p>
                  ) : (
                    <PersonCapacityBox row={homeCapacityRow} onHow={() => setCalcInfoOpen(true)} />
                  )}
                </section>
              ) : null}

              <div className="mt-2 rounded-lg border border-white/40 bg-white/50 p-2">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold text-slate-800"
                    title={
                      linksOnly
                        ? `${assignedTasks.length} linked stories`
                        : `${activeTasks.length} counted in Taken + ${pastDevTasks.length} past development`
                    }
                  >
                    {linksOnly
                      ? `Stories (${assignedTasks.length})`
                      : `Utilization stories (${activeTasks.length}${
                          pastDevTasks.length > 0 ? ` + ${pastDevTasks.length} past dev` : ""
                        })`}
                  </span>
                  {linksOnly ? null : (
                    <span className="text-[10px] font-medium text-slate-600">
                      New {Math.round(hourSplit.newHours)}h · Carry {Math.round(hourSplit.carryHours)}h
                    </span>
                  )}
                </div>
                <p className="mb-2 text-[10px] text-slate-600">
                  {linksOnly
                    ? "Stories linked to this person as Jira assignee or on a related task. Open a link to view it in Jira."
                    : "Includes Technical Tasks where this person is the Jira assignee or on a dev subtask. UAT, STAGING and Ready for Production stories are under Past development: their development is done, so the plan books no more hours for them (Production stories are not listed). The capacity numbers above still count their Jira estimate, because that work was done in this sprint."}
                </p>
                <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {assignedTasks.length === 0 ? (
                    <p className="text-[12px] text-slate-600">
                      {linksOnly ? "No linked stories for this person." : "No utilization stories for this resource."}
                    </p>
                  ) : (
                    <>
                      {renderTaskSection("New this sprint", newTasks, { linksOnly })}
                      {renderTaskSection("Carried from last sprint", carryTasks, {
                        linksOnly,
                        onCarryHours:
                          !linksOnly && canEditHours && resource
                            ? (taskId, hours) => {
                                const task = tasks.find((row) => row.id === taskId);
                                if (!task) return;
                                const patch = carriedHoursPatch(task, resource, resources, hours);
                                if (patch) updateTask(taskId, patch);
                              }
                            : undefined,
                      })}
                      {renderTaskSection(
                        linksOnly ? "Past development" : "Past development — no hours left to plan",
                        pastDevTasks,
                        { linksOnly },
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="mt-2 rounded-lg border border-white/40 bg-white/50 px-2 py-2 text-[13px] text-slate-600">
              {peopleBody
                ? "No person profile on this squad matches this name (e.g. Unassigned). Add the person under Squad → Access Control to track them here."
                : "Loading people…"}
            </p>
          )}

          {calcInfoOpen ? <CapacityCalcDialog sprint={sprint} onClose={() => setCalcInfoOpen(false)} /> : null}

          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {hideResourcesLink || pathname === "/squad" ? null : (
              <Link href="/squad" className="btn-primary px-2 py-1 text-[13px]" onClick={onClose}>
                Open My People
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

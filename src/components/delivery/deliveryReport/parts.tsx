/** Delivery report table pieces: the loading spinner and the row for one ticket. */
import {
  addHours,
  formatDeliveryReleaseDate,
  PRODUCTION_ROLLOUT_LABEL,
  sprintScheduleLabel,
  type DeliveryRecord,
} from "@/lib/tracker/shared";
import { hoursText, ticketHref } from "./helpers";

/** Small inline loading spinner. */
export const Spinner = () => (
  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" aria-label="Loading" />
);

/** One delivery table row: ticket, epic, type, status, rollout, hours, sprints, schedule and release date. */
export const RecordRows = ({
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
      data-hover-hint={`Estimated hours, not hours worked. Development estimate ${hoursText(record.estimatedDevelopmentHours, false)}. Testing estimate ${hoursText(record.estimatedTestingHours, false)}. When this ticket's own field is empty, the number is the sum of its children in this squad. An empty field is -.`}
    >
      {hoursPending ? (
        <Spinner />
      ) : (
        <>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Estimated</div>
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

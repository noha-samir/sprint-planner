/** Starting hours for a story found by Jira discovery, before its first Pull. */

type ResourceRef = { name: string; type: string };

/**
 * Hours (and empty assignee arrays) for a discovered Jira story/task/bug before Pull.
 * Uses the issue estimate only — never auto-assigns FE/BE/QC/MO from the Jira assignee.
 * Role assignees come later from Pull ([FE]/[BE]/QC fields) or manual edit.
 */
export const resolveHoursForDiscoveredTask = (
  _assigneeAccountId: string | null,
  estimateSeconds: number | null,
  _assigneeMap: Record<string, string>,
  _resources: ResourceRef[],
): {
  feHours: number; beHours: number; qcHours: number; androidHours: number; iosHours: number;
  feDevs: string[]; beDevs: string[]; qcs: string[]; androidDevs: string[]; iosDevs: string[];
} => {
  const hours = estimateSeconds != null && estimateSeconds > 0
    ? Math.round((estimateSeconds / 3600) * 10) / 10
    : 0;

  return {
    feHours: hours,
    beHours: 0,
    qcHours: 0,
    androidHours: 0,
    iosHours: 0,
    feDevs: [],
    beDevs: [],
    qcs: [],
    androidDevs: [],
    iosDevs: [],
  };
};

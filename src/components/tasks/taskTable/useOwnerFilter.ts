/** Dashboard Owner filter: EM / Team / PM buckets and the people picked inside Team and PM. */
import { useMemo, useState } from "react";
import { buildOwnerPeopleMatchSet, isOwnerPeopleMatch, listOwnerPeopleGroups, type OwnerBucket } from "@/lib/planner/ownerPeopleFilter";
import type { Resource } from "@/lib/scheduler/types";

/**
 * Owner filter state, its summary and hint for the toolbar, and the match sets the board filter uses.
 * @param resources - The squad's people (picks no longer on the roster are ignored).
 */
export const useOwnerFilter = (resources: Resource[]) => {
  const [ownerBuckets, setOwnerBuckets] = useState<OwnerBucket[]>([]);
  const [ownerPeople, setOwnerPeople] = useState<string[]>([]);

  const teamPeopleGroups = useMemo(() => listOwnerPeopleGroups("team", resources), [resources]);
  const pmPeopleGroups = useMemo(() => listOwnerPeopleGroups("pm", resources), [resources]);
  const teamRosterNames = useMemo(
    () => new Set(teamPeopleGroups.flatMap((group) => group.names)),
    [teamPeopleGroups],
  );
  const pmRosterNames = useMemo(
    () => new Set(pmPeopleGroups.flatMap((group) => group.names)),
    [pmPeopleGroups],
  );
  // Ignore picks that are no longer on this squad's roster (renamed, removed, or squad switched).
  const pickedTeamPeople = useMemo(
    () => (ownerBuckets.includes("team") ? ownerPeople.filter((name) => teamRosterNames.has(name)) : []),
    [ownerBuckets, ownerPeople, teamRosterNames],
  );
  const pickedPmPeople = useMemo(
    () => (ownerBuckets.includes("pm") ? ownerPeople.filter((name) => pmRosterNames.has(name)) : []),
    [ownerBuckets, ownerPeople, pmRosterNames],
  );
  const pickedOwnerPeople = useMemo(
    () => [...pickedTeamPeople, ...pickedPmPeople],
    [pickedTeamPeople, pickedPmPeople],
  );
  const teamPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedTeamPeople, resources),
    [pickedTeamPeople, resources],
  );
  const pmPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedPmPeople, resources),
    [pickedPmPeople, resources],
  );
  const ownerPeopleMatchSet = useMemo(
    () => buildOwnerPeopleMatchSet(pickedOwnerPeople, resources),
    [pickedOwnerPeople, resources],
  );
  const ownerBucketSet = useMemo(() => new Set(ownerBuckets), [ownerBuckets]);
  const ownerBucketLabel = (["em", "team", "pm"] as const)
    .filter((bucket) => ownerBuckets.includes(bucket))
    .map((bucket) => (bucket === "em" ? "EM" : bucket === "team" ? "Team" : "PM"))
    .join("·");
  const ownerFilterSummary =
    ownerBuckets.length === 0
      ? ""
      : pickedOwnerPeople.length === 1
        ? pickedOwnerPeople[0].split(/\s+/)[0]
        : pickedOwnerPeople.length > 1
          ? `${ownerBucketLabel}·${pickedOwnerPeople.length}`
          : ownerBucketLabel;
  const ownerFilterHint =
    ownerBuckets.length === 0
      ? "Tick EM, Team, and PM together. All clears them."
      : pickedOwnerPeople.length > 0
        ? `Jira work assigned to:\n${pickedOwnerPeople.join("\n")}`
        : `Owner: ${ownerBucketLabel}`;
  const clearOwnerFilter = () => {
    setOwnerBuckets([]);
    setOwnerPeople([]);
  };
  const toggleOwnerBucket = (bucket: OwnerBucket) => {
    if (ownerBuckets.includes(bucket)) {
      setOwnerBuckets(ownerBuckets.filter((item) => item !== bucket));
      const roster = bucket === "team" ? teamRosterNames : bucket === "pm" ? pmRosterNames : null;
      if (roster) setOwnerPeople((people) => people.filter((name) => !roster.has(name)));
      return;
    }
    const next = [...ownerBuckets, bucket];
    if (next.length === 3 && pickedOwnerPeople.length === 0) {
      clearOwnerFilter();
      return;
    }
    setOwnerBuckets(next);
  };
  const clearScopePeople = (bucket: "team" | "pm") => {
    const roster = bucket === "team" ? teamRosterNames : pmRosterNames;
    setOwnerPeople((people) => people.filter((name) => !roster.has(name)));
  };
  const toggleOwnerPerson = (name: string) =>
    setOwnerPeople((current) =>
      current.includes(name) ? current.filter((picked) => picked !== name) : [...current, name],
    );
  const assigneeTagClass = (name: string) =>
    isOwnerPeopleMatch(name, ownerPeopleMatchSet)
      ? "assignee-selected-tag assignee-selected-tag-match"
      : "assignee-selected-tag";

  return {
    ownerBuckets,
    setOwnerBuckets,
    ownerPeople,
    setOwnerPeople,
    teamPeopleGroups,
    pmPeopleGroups,
    pickedTeamPeople,
    pickedPmPeople,
    teamPeopleMatchSet,
    pmPeopleMatchSet,
    ownerPeopleMatchSet,
    ownerBucketSet,
    ownerFilterSummary,
    ownerFilterHint,
    clearOwnerFilter,
    toggleOwnerBucket,
    clearScopePeople,
    toggleOwnerPerson,
    assigneeTagClass,
  };
};

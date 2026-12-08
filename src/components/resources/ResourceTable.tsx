"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { personTitleOrNull, type PersonTitle } from "@/lib/access/personTitle";
import { personPlacementSquadOptions, personPlacementTitleOptions, placementCanSave } from "@/lib/planner/personPlacement";
import { ChoiceMenu } from "@/components/common/ChoiceMenu";
import { getSprintWorkingDayCountInWindow, totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import {
  capacityDayBreakdownCopy,
  devCapacityFromAssignedHours,
  sprintCapacityBreakdown,
} from "@/lib/scheduler/capacityBreakdown";
import { capacityHoursAfterVacation, expandDateRange, summarizeVacationRanges } from "@/lib/planner/personCapacity";
import { canEditPersonVacation } from "@/lib/planner/vacationAccess";
import {
  getSquadPeople,
  getSquadPeopleServer,
  notePersonTitle,
  refreshSquadPeople,
  refreshSquadPeopleDuplicates,
  setSquadPeopleDuplicates,
  subscribeSquadPeople,
  type SquadPeopleBody,
} from "@/lib/planner/squadPeopleClient";
import { PersonVacationDialog } from "@/components/resources/PersonVacationDialog";
import { VacationCalendarModal } from "@/components/resources/VacationCalendarModal";
import { SQUAD_CAPACITY_HOURS_MAX, type Resource, type ResourceType } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";
import { ResourceInsightModal } from "@/components/resources/ResourceInsightModal";
import { AddJiraPersonModal } from "@/components/resources/AddJiraPersonModal";
import type { SquadJiraConfig } from "@/lib/integrations/jira/types";

type RosterPerson = {
  accountId: string;
  name: string;
  borrowed: boolean;
  homeSquadId: string;
  homeSquadName: string;
  onSquadAccess: boolean;
  accessSquadName: string | null;
  accessSquadId: string | null;
  accessRole: string | null;
  hasAccessProfile: boolean;
  accessTitle: PersonTitle | null;
  jiraSynced?: boolean;
  jiraSyncError?: string | null;
  lentHours: number;
  vacations: Array<{ id: string; startDate: string; endDate: string }>;
};

const mainTeamSections: Array<{ type: ResourceType; title: string; short: string; phaseClass: string }> = [
  { type: "BE", title: "Backend", short: "Backend team", phaseClass: "phase-be" },
  { type: "FE", title: "Frontend", short: "Frontend team", phaseClass: "phase-fe" },
  { type: "MO", title: "Mobile", short: "Mobile team", phaseClass: "phase-mo" },
  { type: "QC", title: "Quality Control", short: "QC team", phaseClass: "phase-qc" },
];

const TEAM_GROUP_ORDER = ["Backend", "Frontend", "Mobile", "Quality Control"] as const;

const OTHER_SQUAD_GROUP_ORDER = [
  "Backend",
  "Frontend",
  "Mobile",
  "Quality Control",
  "Product Manager",
  "Engineering Manager",
  "Senior Engineering Manager",
  "none",
] as const;

const isManagerTitle = (title: PersonTitle | null): title is "Engineering Manager" | "Senior Engineering Manager" =>
  title === "Engineering Manager" || title === "Senior Engineering Manager";

const productManagerSection = {
  type: "PM" as const,
  title: "Product Manager",
  short: "Product Manager team",
  phaseClass: "phase-pm",
};

export function ResourceTable({ view = "people" }: { view?: "people" | "vacation" }) {
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const role = session?.user?.role;
  const caps = sessionCapabilities(session, activeSquadId);
  const isSuperAdmin = Boolean(caps?.canManageUsers);
  const canEditPeople = Boolean(caps?.canManageSprintLifecycle);
  const resources = usePlannerStore((state) => state.resources);
  const boardSquadId = usePlannerStore((state) => state.boardSquadId);
  const config = usePlannerStore((state) => state.config);
  const addMappedResource = usePlannerStore((state) => state.addMappedResource);
  const updateResource = usePlannerStore((state) => state.updateResource);
  const removeResource = usePlannerStore((state) => state.removeResource);
  const sprintUtilization = usePlannerStore((state) => state.sprintUtilization);
  const applyJiraResourceRenames = usePlannerStore((state) => state.applyJiraResourceRenames);

  const [isCalcInfoOpen, setIsCalcInfoOpen] = useState(false);
  const [insightResourceName, setInsightResourceName] = useState<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<{ type: ResourceType; index: number } | null>(null);
  const [addTeamType, setAddTeamType] = useState<ResourceType | null>(null);
  const [assigneeMap, setAssigneeMap] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [syncingJiraNames, setSyncingJiraNames] = useState<string[]>([]);
  const [banner, setBanner] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [vacationAccountId, setVacationAccountId] = useState<string | null>(null);
  const [placementBusyAccountId, setPlacementBusyAccountId] = useState<string | null>(null);
  const [squadChoices, setSquadChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [accessSquadOverride, setAccessSquadOverride] = useState<Record<string, string>>({});
  const [titleDraft, setTitleDraft] = useState<Record<string, string>>({});
  const [squadDraft, setSquadDraft] = useState<Record<string, string>>({});
  const [seenSquadId, setSeenSquadId] = useState(activeSquadId);
  if (seenSquadId !== activeSquadId) {
    setSeenSquadId(activeSquadId);
    setVacationAccountId(null);
    setAccessSquadOverride({});
    setTitleDraft({});
    setSquadDraft({});
  }
  const scrollerRef = useRef<HTMLDivElement>(null);
  const removingRef = useRef(false);
  const syncingJiraRef = useRef(new Set<string>());
  const titleMoveSectionId = useRef<string | null>(null);
  const applyPeopleSchedule = usePlannerStore((state) => state.applyPeopleSchedule);

  const sprintWorkingDays = getSprintWorkingDayCountInWindow(config);
  const totalWorkingHours = Math.min(SQUAD_CAPACITY_HOURS_MAX, totalWorkingHoursForSprint(config));
  const capacityBreakdown = sprintCapacityBreakdown(config, sprintWorkingDays, totalWorkingHours);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const myAccountId = session?.user?.jiraAccountId?.trim() ?? "";
  const canEditVacationFor = (person: RosterPerson | undefined) => {
    if (!person || person.borrowed || !person.accountId) return false;
    return canEditPersonVacation(
      {
        role: role ?? "",
        globalAdmin: isSuperAdmin,
        squadRole: role === "em" || role === "editor" || role === "reviewer" ? role : null,
        canWrite: Boolean(caps?.canWrite),
        accountId: myAccountId || null,
      },
      person.accountId,
    );
  };

  const squadHeaders = useMemo((): Record<string, string> => {
    if (!activeSquadId) return {};
    return { "x-squad-id": activeSquadId };
  }, [activeSquadId]);

  const peopleSnapshot = useSyncExternalStore(subscribeSquadPeople, getSquadPeople, getSquadPeopleServer);
  const peopleBody = activeSquadId && peopleSnapshot.squadId === activeSquadId ? peopleSnapshot.body : null;
  const roster = peopleBody?.people ?? [];
  const duplicates = peopleBody?.duplicates ?? [];

  const loadRoster = () => {
    if (!activeSquadId) return;
    void refreshSquadPeople(activeSquadId, true);
  };

  const savePersonPlacement = async (
    accountId: string,
    name: string,
    titleValue: string,
    squadValue: string,
    titleChanged: boolean,
    squadChanged: boolean,
  ) => {
    if (!accountId || !activeSquadId || placementBusyAccountId) return;
    if (!titleValue || !squadValue || (!titleChanged && !squadChanged)) return;
    const chosen = titleChanged ? personTitleOrNull(titleValue) : null;
    if (titleChanged && !chosen) {
      showBanner("Choose a title.", "error");
      return;
    }
    if (squadChanged && !squadValue) {
      showBanner("Choose a squad.", "error");
      return;
    }
    setPlacementBusyAccountId(accountId);
    try {
      if (chosen) {
        const response = await fetch("/api/people/title", {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...squadHeaders },
          body: JSON.stringify({ accountId, title: chosen }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          showBanner(body?.error || "Could not save the title.", "error");
          return;
        }
        notePersonTitle(accountId, chosen);
        setTitleDraft((current) => {
          if (!(accountId in current)) return current;
          const next = { ...current };
          delete next[accountId];
          return next;
        });
      }
      let jiraName = name;
      if (squadChanged) {
        const response = await fetch("/api/people/access", {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...squadHeaders },
          body: JSON.stringify({ accountId, squadId: squadValue }),
        });
        const body = (await response.json().catch(() => null)) as {
          error?: string;
          jiraName?: string;
          renames?: Array<{ squadId: string; from: string; to: string }>;
        } | null;
        if (!response.ok) {
          showBanner(body?.error || "Could not save the squad.", "error");
          return;
        }
        jiraName = body?.jiraName?.trim() || name;
        const openRenames = (body?.renames ?? [])
          .filter((row) => row.squadId === activeSquadId)
          .map((row) => ({ from: row.from, to: row.to }));
        if (openRenames.length > 0) applyJiraResourceRenames(openRenames);
        setAccessSquadOverride((current) => ({ ...current, [accountId]: squadValue }));
        setSquadDraft((current) => {
          if (!(accountId in current)) return current;
          const next = { ...current };
          delete next[accountId];
          return next;
        });
      }
      const placedTitle = chosen ?? roster.find((person) => person.accountId === accountId)?.accessTitle ?? null;
      const placedSquadId = squadChanged
        ? squadValue
        : accessSquadOverride[accountId] ?? roster.find((person) => person.accountId === accountId)?.accessSquadId ?? "";
      if (placedTitle && placedSquadId) {
        titleMoveSectionId.current = placedSquadId === activeSquadId
          ? isManagerTitle(placedTitle)
            ? "people-group-leads"
            : `member-${placedTitle}`
          : `borrowed-${placedTitle}`;
        showBanner(
          placedSquadId === activeSquadId
            ? `${jiraName} is under ${placedTitle}.`
            : `${jiraName} is under ${placedTitle} in Other squads.`,
        );
      } else if (placedTitle) {
        showBanner(`${jiraName} is ${placedTitle}. Choose a squad to place them.`);
      } else {
        const squadName = squadChoices.find((squad) => squad.id === placedSquadId)?.name || "that squad";
        showBanner(`${jiraName} is on ${squadName}. Choose a title to place them.`);
      }
      window.dispatchEvent(new CustomEvent("access-registry-updated"));
      void refreshSquadPeople(activeSquadId, true);
    } finally {
      setPlacementBusyAccountId(null);
    }
  };

  useEffect(() => {
    if (!peopleBody) return;
    const personOffDays: Record<string, string[]> = {};
    const personLentHours: Record<string, number> = {};
    const borrowedPeople: string[] = [];
    for (const person of peopleBody.people) {
      if (person.borrowed) {
        borrowedPeople.push(person.name);
        continue;
      }
      personOffDays[person.name] = person.vacations.flatMap((row) => expandDateRange(row.startDate, row.endDate));
      personLentHours[person.name] = person.lentHours;
    }
    applyPeopleSchedule({ personOffDays, personLentHours, borrowedPeople });
  }, [peopleBody, applyPeopleSchedule]);

  useEffect(() => {
    if (!activeSquadId) return;
    void refreshSquadPeople(activeSquadId);
  }, [activeSquadId]);

  useEffect(() => {
    if (!activeSquadId || !isSuperAdmin) return;
    void refreshSquadPeopleDuplicates(activeSquadId);
  }, [activeSquadId, isSuperAdmin]);

  useEffect(() => {
    const onAccessUpdated = () => {
      if (!activeSquadId) return;
      void refreshSquadPeople(activeSquadId, true);
    };
    window.addEventListener("access-registry-updated", onAccessUpdated);
    window.addEventListener("people-roster-refresh", onAccessUpdated);
    return () => {
      window.removeEventListener("access-registry-updated", onAccessUpdated);
      window.removeEventListener("people-roster-refresh", onAccessUpdated);
    };
  }, [activeSquadId]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const controller = new AbortController();
    void (async () => {
      const response = await fetch("/api/squads", { cache: "no-store", signal: controller.signal });
      if (!response.ok) return;
      const body = (await response.json()) as { squads?: Array<{ id: string; name: string }> };
      setSquadChoices(body.squads ?? []);
    })().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
    });
    return () => controller.abort();
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!canEditPeople || !activeSquadId) {
      setAssigneeMap({});
      return;
    }
    const controller = new AbortController();
    void (async () => {
      const response = await fetch("/api/integrations/jira/config", {
        cache: "no-store",
        headers: squadHeaders,
        signal: controller.signal,
      });
      if (!response.ok) return;
      const body = (await response.json()) as SquadJiraConfig;
      setAssigneeMap(body.assigneeMap ?? {});
    })().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
    });
    return () => controller.abort();
  }, [canEditPeople, activeSquadId, squadHeaders]);

  useEffect(() => {
    if (!pendingFocus) return;
    const root = scrollerRef.current;
    if (!root) return;
    const card = root.querySelector<HTMLElement>(
      `[data-resource-card][data-resource-index="${pendingFocus.index}"]`,
    );
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setPendingFocus(null);
  }, [pendingFocus, resources]);

  const clearBanner = () => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    setBanner(null);
  };

  const showBanner = (message: string, tone: "info" | "error" = "info") => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
    }
    setBanner({ text: message, tone });
    bannerTimerRef.current = setTimeout(() => {
      setBanner(null);
      bannerTimerRef.current = null;
    }, 10_000);
  };

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const handleAddClick = (type: ResourceType) => {
    if (!canEditPeople) {
      showBanner("Only an engineering manager or a super admin can add people.", "error");
      return;
    }
    setAddTeamType(type);
  };

  const handleCreated = (resource: Resource, nextMap?: Record<string, string>) => {
    addMappedResource(resource);
    if (nextMap) setAssigneeMap(nextMap);
    const newIndex = usePlannerStore.getState().resources.findIndex((row) => row.name === resource.name);
    if (newIndex >= 0) {
      setPendingFocus({ type: resource.type, index: newIndex });
    }
    showBanner(`Added ${resource.name} from Jira.`);
    void loadRoster();
    if (!nextMap) {
      void fetch("/api/integrations/jira/config", { cache: "no-store", headers: squadHeaders })
        .then((res) => (res.ok ? res.json() : null))
        .then((body: SquadJiraConfig | null) => {
          if (body?.assigneeMap) setAssigneeMap(body.assigneeMap);
        });
    }
  };

  const handleRemove = async (name: string) => {
    const removedName = name.trim();
    const index = resources.findIndex((resource) => resource.name === removedName);
    if (!removedName || !activeSquadId || removingRef.current) return;
    removingRef.current = true;
    try {
      const response = await fetch("/api/integrations/jira/assignees/prune", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: JSON.stringify({ dropNames: [removedName] }),
      });
      const body = (await response.json().catch(() => null)) as { config?: SquadJiraConfig; error?: string } | null;
      if (!response.ok) {
        showBanner(body?.error || "Could not remove this person.", "error");
        return;
      }
      if (body?.config?.assigneeMap) setAssigneeMap(body.config.assigneeMap);
      if (index >= 0) removeResource(index);
      showBanner(`${removedName} removed.`);
      void refreshSquadPeople(activeSquadId, true);
    } finally {
      removingRef.current = false;
    }
  };

  const refreshFromJira = async () => {
    setRefreshing(true);
    clearBanner();
    try {
      const response = await fetch("/api/integrations/jira/assignees/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        showBanner(body.error ?? "Failed to refresh from Jira", "error");
        return;
      }
      const body = (await response.json()) as {
        config: SquadJiraConfig;
        renames?: Array<{ from: string; to: string }>;
      };
      setAssigneeMap(body.config.assigneeMap ?? {});
      if ((body.renames?.length ?? 0) > 0) {
        applyJiraResourceRenames(body.renames ?? []);
        showBanner(
          `Refreshed from Jira — renamed: ${(body.renames ?? []).map((row) => `${row.from} → ${row.to}`).join(", ")}`,
        );
      } else {
        showBanner("Refreshed from Jira — names already up to date.");
      }
    } finally {
      setRefreshing(false);
    }
  };

  const syncPersonToJira = async (name: string) => {
    if (!canEditPeople || !activeSquadId || syncingJiraRef.current.has(name)) return;
    syncingJiraRef.current.add(name);
    setSyncingJiraNames([...syncingJiraRef.current]);
    clearBanner();
    try {
      const response = await fetch("/api/integrations/jira/assignees/sync-person", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...squadHeaders },
        body: JSON.stringify({ name }),
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        config?: SquadJiraConfig;
        displayName?: string;
        jiraSynced?: boolean;
        renames?: Array<{ from: string; to: string }>;
      } | null;
      if (!response.ok) {
        showBanner(body?.error || `Could not sync ${name} from Jira.`, "error");
      } else {
        if (body?.config?.assigneeMap) setAssigneeMap(body.config.assigneeMap);
        const renames = body?.renames ?? [];
        if (renames.length > 0) applyJiraResourceRenames(renames);
        const linked = body?.displayName?.trim() || name;
        showBanner(
          body?.jiraSynced
            ? `Synced ${linked}. Jira name and email are saved.`
            : body?.error
              ? `${body.error.replace(/\.$/, "")} for ${linked}.`
              : `Jira did not return an email for ${linked}.`,
          body?.jiraSynced ? "info" : "error",
        );
        window.dispatchEvent(new CustomEvent("access-registry-updated"));
      }
      void refreshSquadPeople(activeSquadId, true);
    } finally {
      syncingJiraRef.current.delete(name);
      setSyncingJiraNames([...syncingJiraRef.current]);
    }
  };

  const rosterPersonFor = (item: Resource) => {
    const name = item.name.trim().toLowerCase();
    const accountId =
      assigneeMap[item.name]?.trim() ||
      Object.entries(assigneeMap).find(
        ([key, id]) => key.trim().toLowerCase() === name && Boolean(id?.trim()),
      )?.[1]?.trim();
    return roster.find((person) => {
      if (person.name.trim().toLowerCase() === name) return true;
      return Boolean(accountId) && person.accountId === accountId;
    });
  };

  useEffect(() => {
    const sectionId = titleMoveSectionId.current;
    if (!sectionId || !peopleBody) return;
    const node = document.getElementById(sectionId);
    if (!node) return;
    titleMoveSectionId.current = null;
    node.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [peopleBody]);

  const renderMemberCard = (
    item: Resource,
    index: number,
    phaseClass: string,
    variant: "full" | "lead" | "pm" | "header" = "full",
    allowDaysOff = true,
  ) => {
    const sprintUtil = sprintUtilization.perMember.find(
      (entry) => entry.name === item.name && entry.type === item.type,
    );
    const originUtil = sprintUtilization.perMemberByOrigin.find(
      (entry) => entry.name === item.name && entry.type === item.type,
    );
    const takenHours = sprintUtil ? sprintUtil.takenHours : 0;
    const newSprintTaken = originUtil?.newSprintTakenHours ?? 0;
    const carryOverTaken = originUtil?.carryOverTakenHours ?? 0;
    const person = rosterPersonFor(item);
    const borrowed = Boolean(person?.borrowed);
    const otherHome = Boolean(person && !borrowed && person.onSquadAccess === false && person.accessSquadName);
    const vacationDates = (person?.vacations ?? []).flatMap((row) => expandDateRange(row.startDate, row.endDate));
    const vacationSummary = summarizeVacationRanges(config, person?.vacations ?? []);
    const joinHours = Math.max(0, Math.min(totalWorkingHours, item.ourSquadHours ?? item.capacityHours ?? 0));
    const homeCapacity = borrowed ? joinHours : capacityHoursAfterVacation(config, vacationDates);
    const loadHours = takenHours + (borrowed ? 0 : (person?.lentHours ?? 0));
    const hoursLeft = Math.max(0, homeCapacity - loadHours);
    const devCapacityHours = devCapacityFromAssignedHours(homeCapacity, config.hoursPerDay);
    const remainingHours = hoursLeft;
    const overloadHours = Math.max(0, loadHours - homeCapacity);
    const utilizationPct =
      devCapacityHours > 0 ? Math.min(999, Math.round((takenHours / devCapacityHours) * 100)) : 0;
    const otherSquad = Boolean(
      person &&
        (borrowed || (activeSquadId && person.homeSquadId && person.homeSquadId !== activeSquadId)),
    );
    const showDaysOff =
      allowDaysOff &&
      !otherSquad &&
      variant !== "pm" &&
      item.type !== "PM" &&
      Boolean(person?.accountId) &&
      Boolean(person?.accessTitle);
    const removeHint =
      otherSquad || borrowed
        ? `Remove ${item.name} from this squad only`
        : `Remove ${item.name} from this squad`;
    const dayCount = vacationSummary.workingDayKeys.length;
    const canEditDays = Boolean(person && canEditVacationFor(person));
    const daysOffHint =
      dayCount === 0
        ? canEditDays
          ? `Add days off for ${item.name}`
          : `${item.name} has no days off`
        : canEditDays
          ? `Edit ${dayCount} working ${dayCount === 1 ? "day" : "days"} off for ${item.name}`
          : `${item.name} has ${dayCount} working ${dayCount === 1 ? "day" : "days"} off`;
    const daysOff =
      showDaysOff && person ? (
        <button
          type="button"
          className={`people-days-off${dayCount > 0 ? " people-days-off-set" : ""}`}
          aria-label={daysOffHint}
          title={daysOffHint}
          onClick={(event) => {
            event.stopPropagation();
            setVacationAccountId(person.accountId);
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="2" y="3" width="12" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M2 6.5h12M5 2v2.5M11 2v2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span>{dayCount === 0 ? "Days off" : dayCount === 1 ? "1 day" : `${dayCount} days`}</span>
        </button>
      ) : null;
    const savedTitle = person?.accessTitle ?? "";
    const savedSquad = person
      ? accessSquadOverride[person.accountId] ?? person.accessSquadId ?? ""
      : "";
    const placementAccountId = person?.accountId ?? "";
    const titleValue = placementAccountId ? titleDraft[placementAccountId] ?? savedTitle : "";
    const squadValue = placementAccountId ? squadDraft[placementAccountId] ?? savedSquad : "";
    const titleChanged = Boolean(placementAccountId && titleValue !== savedTitle);
    const squadChanged = Boolean(placementAccountId && squadValue !== savedSquad);
    const placementDirty = placementCanSave(titleValue, squadValue, savedTitle, savedSquad);
    const placementBusy = placementBusyAccountId === placementAccountId && Boolean(placementAccountId);
    const confirmRemove = (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      const confirmed = window.confirm(
        otherSquad || borrowed
          ? `Remove ${item.name} from this squad only?`
          : `Remove ${item.name} from this squad?`,
      );
      if (!confirmed) return;
      void handleRemove(item.name);
    };
    const syncingThis = syncingJiraNames.includes(item.name);
    const syncHint = person?.jiraSyncError?.trim() || `Look up ${item.name} in Jira and save the name and email.`;
    const jiraStatus = person?.jiraSynced ? (
      <span className="people-jira-synced" title="Jira name and email saved">
        Jira synced
      </span>
    ) : canEditPeople ? (
      <button
        type="button"
        className="people-jira-needs"
        aria-label={`Needs sync. ${syncHint}`}
        title={syncHint}
        disabled={syncingThis}
        onClick={(event) => {
          event.stopPropagation();
          void syncPersonToJira(item.name);
        }}
      >
        {syncingThis ? "…" : "?"}
      </button>
    ) : (
      <span className="people-jira-needs" title={syncHint}>
        ?
      </span>
    );
    const squadPick =
      isSuperAdmin && placementAccountId ? (
        <label className="people-squad-pick" onClick={(event) => event.stopPropagation()}>
          <span>Squad</span>
          <ChoiceMenu
            ariaLabel={`Squad for ${item.name}`}
            value={squadValue}
            placeholder="Squad"
            disabled={placementBusy}
            options={personPlacementSquadOptions(squadChoices)}
            onChange={(squadId) => {
              if (!squadId || squadId === savedSquad) {
                setSquadDraft((current) => {
                  if (!(placementAccountId in current)) return current;
                  const next = { ...current };
                  delete next[placementAccountId];
                  return next;
                });
                return;
              }
              setSquadDraft((current) => ({ ...current, [placementAccountId]: squadId }));
            }}
          />
        </label>
      ) : null;
    const titlePick =
      peopleBody && isSuperAdmin && placementAccountId ? (
        <label className="people-squad-pick" onClick={(event) => event.stopPropagation()}>
          <span>Title</span>
          <ChoiceMenu
            ariaLabel={`Title for ${item.name}`}
            value={titleValue}
            placeholder="Title"
            disabled={placementBusy}
            options={personPlacementTitleOptions()}
            onChange={(title) => {
              if (!title) return;
              setTitleDraft((current) => ({ ...current, [placementAccountId]: title }));
            }}
          />
        </label>
      ) : null;
    const picks =
      titlePick || squadPick ? (
        <div className="people-picks-row" onClick={(event) => event.stopPropagation()}>
          <div className={`people-picks${titlePick && squadPick ? " people-picks-pair" : ""}`}>
            {titlePick}
            {squadPick}
          </div>
          <button
            type="button"
            className="people-picks-save"
            disabled={!placementDirty || placementBusy}
            onClick={(event) => {
              event.stopPropagation();
              void savePersonPlacement(placementAccountId, item.name, titleValue, squadValue, titleChanged, squadChanged);
            }}
          >
            {placementBusy ? "Saving…" : "Save"}
          </button>
        </div>
      ) : null;

    if (variant === "lead" || variant === "header") {
      return (
        <div
          key={`${item.name}-${index}`}
          data-resource-card
          data-resource-index={index}
          role="button"
          tabIndex={0}
          className={variant === "header" ? "people-role-card people-role-header" : "people-role-card people-role-card-em"}
          title="Click to view assigned tasks"
          onClick={() => setInsightResourceName(item.name)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setInsightResourceName(item.name);
            }
          }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-semibold" title={item.name}>
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {borrowed || otherHome ? (
                <span className="max-w-[8rem] shrink truncate text-[10px] font-medium opacity-70">
                  {borrowed ? person?.homeSquadName ?? "other squad" : person?.accessSquadName ?? "other squad"}
                </span>
              ) : null}
            </div>
            {daysOff}
            {jiraStatus}
            {canEditPeople ? (
              <button
                type="button"
                className="people-remove"
                aria-label={removeHint}
                title={removeHint}
                onClick={confirmRemove}
              >
                ×
              </button>
            ) : null}
          </div>
          {picks}
        </div>
      );
    }

    return (
      <div
        key={`${item.name}-${index}`}
        data-resource-card
        data-resource-index={index}
        role="button"
        tabIndex={0}
        className={`flex w-72 max-w-full shrink-0 cursor-pointer flex-col rounded-xl border p-1.5 ${phaseClass}`}
        title="Click to view assigned tasks"
        onClick={() => setInsightResourceName(item.name)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setInsightResourceName(item.name);
          }
        }}
      >
        <div className="flex min-w-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
            <div
              className="field-input flex min-w-0 flex-1 items-center gap-2 bg-white/80 px-1.5 py-1 text-[12px] font-semibold text-slate-900"
              title={item.name}
            >
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {borrowed || otherHome ? (
                <span
                  className="max-w-[9rem] shrink truncate text-[10px] font-medium text-slate-600"
                  title={borrowed ? person?.homeSquadName ?? "other squad" : person?.accessSquadName ?? "other squad"}
                >
                  {borrowed ? person?.homeSquadName ?? "other squad" : person?.accessSquadName ?? "other squad"}
                </span>
              ) : null}
            </div>
          {jiraStatus}
          {daysOff}
          {canEditPeople ? (
            <button
              type="button"
              className="people-remove"
              aria-label={removeHint}
              title={removeHint}
              onClick={confirmRemove}
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="mt-1 space-y-1 rounded-lg border border-white/40 bg-white/50 p-1.5">
          <>
          {borrowed ? (
            <label
              className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-800"
              onClick={(event) => event.stopPropagation()}
            >
              <span className="min-w-0 truncate" title={`Borrowed from ${person?.homeSquadName ?? "another squad"}`}>
                Borrowed from {person?.homeSquadName ?? "another squad"}
              </span>
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={totalWorkingHours}
                  disabled={!canEditPeople}
                  className="field-input w-14 px-1 py-0.5 text-center text-[11px] font-semibold tabular-nums"
                  value={Math.round(joinHours)}
                  onChange={(event) => {
                    const hours = Math.max(0, Math.min(totalWorkingHours, Number(event.target.value) || 0));
                    updateResource(index, {
                      ...item,
                      ownershipMode: "shared",
                      ourSquadHours: hours,
                      capacityHours: hours,
                    });
                  }}
                />
                <span>h with us</span>
              </span>
            </label>
          ) : null}
          <div className="grid min-w-0 grid-cols-3 gap-1 text-[9px]">
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">{borrowed ? "Taken / Left" : "Carried / New / Left"}</div>
              <div className="font-bold tabular-nums text-slate-900">
                {borrowed
                  ? `${Math.round(takenHours)} / ${Math.round(hoursLeft)}`
                  : `${Math.round(carryOverTaken)} / ${Math.round(newSprintTaken)} / ${Math.round(remainingHours)}`}
              </div>
              <div className="mt-0.5 text-[8px] leading-tight text-slate-600">
                {borrowed
                  ? `Home: ${person?.homeSquadName ?? "other squad"}`
                  : `Lent ${Math.round(person?.lentHours ?? 0)}h`}
              </div>
            </div>
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">Util %</div>
              <div className="font-bold tabular-nums text-slate-900">{utilizationPct}%</div>
            </div>
            <div className="rounded-md border border-white/50 bg-white/70 px-1.5 py-1">
              <div className="font-semibold text-slate-700">Total</div>
              <div className="font-bold tabular-nums text-slate-900">{Math.round(totalWorkingHours)}h</div>
              <button
                type="button"
                className="mt-0.5 block w-full text-center text-[8px] font-semibold text-blue-800 underline"
                onClick={(event) => {
                  event.stopPropagation();
                  setIsCalcInfoOpen(true);
                }}
              >
                How?
              </button>
            </div>
          </div>
          {picks}
          {loadHours > homeCapacity ? (
            <div className="flex justify-end">
              <span className="tag bg-yellow-100 text-[9px] text-yellow-700">
                Overload +{Math.round(overloadHours)}h
              </span>
            </div>
          ) : null}
          </>
        </div>
      </div>
    );
  };

  const boardReady = !activeSquadId || boardSquadId === activeSquadId;
  const squadRows = (boardReady
    ? resources.map((resource, index) => ({ resource, index }))
    : (peopleBody?.people ?? []).map((person, index) => ({
        resource: {
          name: person.name,
          type: "BE" as ResourceType,
          ownershipMode: person.borrowed ? ("shared" as const) : ("fullyMine" as const),
        },
        index,
      }))
  ).sort((a, b) => a.resource.name.localeCompare(b.resource.name));
  const phaseForTitle = (title: PersonTitle | null) => {
    if (title === "Backend") return "phase-be";
    if (title === "Frontend") return "phase-fe";
    if (title === "Mobile") return "phase-mo";
    if (title === "Product Manager") return "phase-pm";
    if (title === "Quality Control") return "phase-qc";
    return "phase-int";
  };
  const peopleGroups = (() => {
    type PersonRow = (typeof squadRows)[number];
    type Subgroup = { id: string; title: string; phaseClass: string; rows: PersonRow[] };
    const members = new Map<string, PersonRow[]>();
    const borrowed = new Map<string, PersonRow[]>();
    const leads: PersonRow[] = [];
    const push = (bucket: Map<string, PersonRow[]>, title: PersonTitle | null, row: PersonRow) => {
      const key = title ?? "none";
      const list = bucket.get(key) ?? [];
      list.push(row);
      bucket.set(key, list);
    };
    for (const row of squadRows) {
      const member = rosterPersonFor(row.resource);
      const storedTitle = member?.accessTitle || null;
      const fallbackTitle = personTitleOrNull(row.resource.type);
      const chosenSquadId = member
        ? accessSquadOverride[member.accountId] ?? member.accessSquadId ?? ""
        : "";
      const tracked = Boolean(storedTitle && chosenSquadId);
      const homeElsewhere = Boolean(
        member && activeSquadId && member.homeSquadId && member.homeSquadId !== activeSquadId,
      );
      const accessElsewhere = Boolean(tracked && activeSquadId && chosenSquadId !== activeSquadId);
      const otherSquad = Boolean(member && (member.borrowed || homeElsewhere || accessElsewhere));
      const title =
        !tracked && !member?.borrowed && !homeElsewhere
          ? null
          : otherSquad
            ? (storedTitle ?? fallbackTitle)
            : storedTitle;
      if (!otherSquad && isManagerTitle(title)) {
        leads.push(row);
        continue;
      }
      push(otherSquad ? borrowed : members, title, row);
    }
    leads.sort((a, b) => {
      const titleOf = (row: PersonRow) => rosterPersonFor(row.resource)?.accessTitle;
      const rank = (title: PersonTitle | null | undefined) => (title === "Senior Engineering Manager" ? 1 : 0);
      return rank(titleOf(a)) - rank(titleOf(b)) || a.resource.name.localeCompare(b.resource.name);
    });
    const asGroups = (
      bucket: Map<string, PersonRow[]>,
      prefix: string,
      order: readonly (PersonTitle | "none")[],
      keepEmpty = false,
    ): Subgroup[] =>
      order.flatMap((key) => {
        const rows = bucket.get(key) ?? [];
        if (rows.length === 0 && !keepEmpty) return [];
        const title = key === "none" ? "Not tracked persons" : key;
        return [{ id: `${prefix}-${key}`, title, phaseClass: phaseForTitle(key === "none" ? null : key), rows }];
      });
    const withSubgroups = (group: Subgroup) => ({ ...group, subgroups: [] as Subgroup[] });
    const teamGroups = asGroups(members, "member", TEAM_GROUP_ORDER, true).map(withSubgroups);
    const extraGroups = asGroups(members, "member", ["Product Manager", "none"]).map(withSubgroups);
    const productManagers = extraGroups.find((group) => group.id === "member-Product Manager") ?? null;
    const otherMembers = [...teamGroups, ...extraGroups.filter((group) => group.id !== "member-Product Manager")];
    const borrowedGroups = asGroups(borrowed, "borrowed", OTHER_SQUAD_GROUP_ORDER);
    const groups = borrowedGroups.length === 0
      ? otherMembers
      : [
          ...otherMembers,
          {
            id: "other-squads",
            title: "Other squads",
            phaseClass: "phase-int",
            rows: [] as PersonRow[],
            subgroups: borrowedGroups,
          },
        ];
    return { leads, productManagers, groups };
  })();
  const onSquadCount = peopleBody
    ? peopleGroups.leads.length +
      (peopleGroups.productManagers?.rows.length ?? 0) +
      peopleGroups.groups.reduce((sum, group) => {
        if (group.id === "other-squads" || group.title === "Not tracked persons") return sum;
        return sum + group.rows.length;
      }, 0)
    : resources.length;
  const cardVariant = (title: string): "full" | "lead" | "pm" => {
    if (title === "Product Manager" || isManagerTitle(personTitleOrNull(title))) return "lead";
    return "full";
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
        {view === "people" ? (
        <>
          {isSuperAdmin && duplicates.length > 0 ? (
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
                          showBanner(body?.error || "Could not save the home squad.", "error");
                          return;
                        }
                        if (activeSquadId && body?.duplicates) setSquadPeopleDuplicates(activeSquadId, body.duplicates);
                        showBanner(`${row.resourceName} now belongs to that squad.`);
                        loadRoster();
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
          ) : null}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">
              {peopleBody
                ? `${onSquadCount} ${onSquadCount === 1 ? "person" : "people"} on this squad.`
                : "Loading people…"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
            {canEditPeople ? (
              <>
                <button type="button" className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => handleAddClick("BE")}>
                  Add
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1.5 text-xs"
                  onClick={() => handleAddClick("OtherSquad")}
                >
                  Borrow
                </button>
              </>
            ) : null}
            {canEditPeople ? (
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5 text-xs disabled:opacity-60"
                disabled={refreshing}
                title="Updates names on this squad to the current Jira display name. Does not change Title, Squad, sign-in access, or Jira synced."
                aria-label="Refresh names from Jira. Updates names on this squad to the current Jira display name. Does not change Title, Squad, sign-in access, or Jira synced."
                onClick={() => void refreshFromJira()}
              >
                {refreshing ? "Refreshing names…" : "Refresh names from Jira"}
              </button>
            ) : null}
            </div>
          </div>

          {banner ? (
            <div
              className={
                banner.tone === "error"
                  ? "flex shrink-0 items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900"
                  : "flex shrink-0 items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
              }
              role={banner.tone === "error" ? "alert" : "status"}
            >
              <p className="min-w-0 flex-1">{banner.text}</p>
              <button
                type="button"
                className={
                  banner.tone === "error"
                    ? "shrink-0 rounded-md px-1.5 py-0.5 text-base leading-none text-rose-800 hover:bg-rose-100"
                    : "shrink-0 rounded-md px-1.5 py-0.5 text-base leading-none text-blue-800 hover:bg-blue-100"
                }
                aria-label="Dismiss notification"
                onClick={clearBanner}
              >
                ×
              </button>
            </div>
          ) : null}

          {peopleBody && (peopleGroups.leads.length > 0 || peopleGroups.productManagers) ? (
            <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-2">
              <section id="people-group-leads" className="people-lead-panel phase-int">
                <h3 className="text-sm font-semibold">
                  Engineering Manager
                  <span className="ml-2 font-normal">{peopleGroups.leads.length}</span>
                </h3>
                {peopleGroups.leads.length === 0 ? (
                  <p className="mt-1 text-sm font-normal opacity-70">None</p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {peopleGroups.leads.map(({ resource, index }) =>
                      renderMemberCard(resource, index, "phase-int", "header"),
                    )}
                  </div>
                )}
              </section>
              <section id="member-Product Manager" className="people-lead-panel phase-pm">
                <h3 className="text-sm font-semibold">
                  Product Manager
                  <span className="ml-2 font-normal">{peopleGroups.productManagers?.rows.length ?? 0}</span>
                </h3>
                {(peopleGroups.productManagers?.rows.length ?? 0) === 0 ? (
                  <p className="mt-1 text-sm font-normal opacity-70">None</p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {peopleGroups.productManagers?.rows.map(({ resource, index }) =>
                      renderMemberCard(resource, index, "phase-pm", "header", false),
                    )}
                  </div>
                )}
              </section>
            </div>
          ) : null}

          <div ref={scrollerRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto [scrollbar-width:thin]">
            {!peopleBody ? (
              <p className="squad-panel px-3 py-8 text-center text-sm text-slate-500">Loading people…</p>
            ) : squadRows.length === 0 ? (
              <p className="squad-panel px-3 py-8 text-center text-sm text-slate-500">
                No one on this squad yet. {canEditPeople ? "Add a person from Jira." : ""}
              </p>
            ) : (
              peopleGroups.groups.map((group) => (
                <section key={group.id} id={group.id} className="squad-panel overflow-hidden">
                  <header className={`border-b border-black/10 px-3 py-2 ${group.phaseClass}`}>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {group.title}
                      <span className="ml-2 font-normal text-slate-600">{group.rows.length}</span>
                    </h3>
                  </header>
                  {group.subgroups.length > 0 ? (
                    <div className="space-y-3 p-3">
                      {group.subgroups.map((subgroup) => (
                        <div key={subgroup.id} id={subgroup.id}>
                          <h4 className="mb-2 text-xs font-semibold text-slate-800">
                            {subgroup.title}
                            <span className="ml-2 font-normal text-slate-600">{subgroup.rows.length}</span>
                          </h4>
                          <div className="flex flex-wrap gap-2">
                            {subgroup.rows.map(({ resource, index }) =>
                              renderMemberCard(resource, index, subgroup.phaseClass, cardVariant(subgroup.title), false),
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : group.rows.length === 0 ? (
                    <p className="px-3 py-3 text-sm text-slate-500">None</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 p-3">
                      {group.rows.map(({ resource, index }) =>
                        renderMemberCard(
                          resource,
                          index,
                          group.phaseClass,
                          cardVariant(group.title),
                          group.title !== "Not tracked persons",
                        ),
                      )}
                    </div>
                  )}
                </section>
              ))
            )}
          </div>
        </>
        ) : (
          <VacationCalendarModal
            embedded
            squadId={activeSquadId}
            config={config}
            people={roster.flatMap((person) => {
              if (person.borrowed || person.homeSquadId !== activeSquadId) return [];
              const resource = resources.find(
                (row) => row.name.trim().toLowerCase() === person.name.trim().toLowerCase(),
              );
              if (person.accessTitle === "Product Manager" || resource?.type === "PM") return [];
              const team = resource
                ? [...mainTeamSections, productManagerSection].find((section) => section.type === resource.type)?.title ??
                  resource.type
                : "Squad";
              return [
                {
                  accountId: person.accountId,
                  name: person.name,
                  team,
                  vacations: person.vacations,
                },
              ];
            })}
            onOpenPerson={(accountId) => {
              if (roster.some((row) => row.accountId === accountId)) setVacationAccountId(accountId);
            }}
          />
        )}

      <AddJiraPersonModal
        open={addTeamType != null}
        teamType={addTeamType}
        intent={addTeamType === "OtherSquad" ? "borrow" : "home"}
        squadHeaders={squadHeaders}
        capacityHours={totalWorkingHours}
        onClose={() => setAddTeamType(null)}
        onCreated={handleCreated}
      />

      {isCalcInfoOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setIsCalcInfoOpen(false)}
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
                Total: <span className="font-bold">{Math.round(totalWorkingHours)}h</span> (
                {sprintWorkingDays} × {config.hoursPerDay}h/day)
              </p>
              <p>
                Dev: <span className="font-bold">{capacityBreakdown.devHours}h</span> · Preparations:{" "}
                <span className="font-bold">{capacityBreakdown.prepHours}h</span>
              </p>
              <p className="text-slate-600">{capacityDayBreakdownCopy(config.hoursPerDay)}</p>
              <p className="text-slate-600">
                Taken / Rem uses dev capacity only. UAT and Production stories are excluded from Taken.
              </p>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                className="btn-primary px-3 py-1.5 text-[12px]"
                onClick={() => setIsCalcInfoOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {(() => {
        const openPerson = roster.find((row) => row.accountId === vacationAccountId);
        if (!openPerson) return null;
        return (
          <PersonVacationDialog
            name={openPerson.name}
            accountId={openPerson.accountId}
            vacations={openPerson.vacations}
            canEdit={canEditVacationFor(openPerson)}
            config={config}
            squadHeaders={squadHeaders}
            onClose={() => setVacationAccountId(null)}
            onSaved={() => void loadRoster()}
          />
        );
      })()}

      <ResourceInsightModal
        resourceName={insightResourceName}
        onClose={() => setInsightResourceName(null)}
      />
    </div>
  );
}

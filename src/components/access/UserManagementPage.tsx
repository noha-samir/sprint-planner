"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchSharedSprintSettings } from "@/lib/planner/sharedSprintSettingsClient";
import type { SharedSprintSettings } from "@/lib/scheduler/sharedSprintSettings";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { AccessPersonModal, type AccessPersonDraft, type AccessPersonResult } from "@/components/access/AccessPersonModal";
import {
  NewSquadModal,
  SquadFormModal,
  SprintDefaultsModal,
  type NewSquadInput,
  type SprintDefaults,
} from "@/components/access/SquadSetupModals";
import { PersonTitleTag } from "@/components/common/PersonTitleTag";
import { compareUsersByTitle } from "@/lib/access/accessUserOrder";
import { sessionCapabilities } from "@/lib/access/control";
import { personTitleOrNull } from "@/lib/access/personTitle";
import type { AccessRegistry, Squad, UserAccount } from "@/lib/access/registry";
import {
  REMOVED_USER_FILTER,
  SUPER_ADMIN_USER_FILTER,
  userMatchesSquadFilter,
  type UserSquadFilter,
} from "@/lib/access/userManagementScope";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";
import { getSquadIcon } from "@/lib/ui/squadIcon";
import { usePlannerStore } from "@/store/usePlannerStore";

type AccessUserRow = UserAccount & { jiraName?: string | null; homeSquadId?: string | null };
type UserManagementPayload = Omit<AccessRegistry, "users"> & { users: AccessUserRow[] };
type StatusMessage = { tone: "success" | "error" | "info"; text: string };

const emptyRegistry: UserManagementPayload = { squads: [], users: [], squadAccounts: [] };

const emptyDraft = (homeSquadId: string): AccessPersonDraft => ({
  email: "",
  jiraDisplayName: "",
  title: "",
  homeSquadId,
  followSquadIds: [],
  noHome: false,
  superAdmin: false,
  plannerAccess: true,
});

const nextSquadId = (squads: Squad[]): string => {
  const used = new Set(
    squads.flatMap((item) => {
      const match = /^squad-(\d+)$/.exec(item.id.trim().toLowerCase());
      return match ? [Number(match[1])] : [];
    }),
  );
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return `squad-${candidate}`;
};

/** A new squad's first sprint: its start date plus the shared sprint settings. */
const firstSprintConfig = (defaults: SprintDefaults, shared: SharedSprintSettings) => ({
  sprintStartDate: defaults.sprintStartDate,
  planningSunday: defaults.sprintStartDate,
  extraHolidays: [...shared.holidays],
  hoursPerDay: shared.hoursPerDay,
  sprintWorkingDays: shared.sprintWorkingDays,
  sprintEndDate: null,
  theme: "ocean",
  releaseStrategy: shared.defaultReleaseStrategy,
  workdayStartHour: shared.workdayStartHour,
  replanAsOf: null,
});

const readError = async (response: Response, fallback: string): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? fallback;
};

export default function UserManagementPage({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const caps = sessionCapabilities(session, activeSquadId);
  const canManageUsers = Boolean(caps?.canManageUsers);
  const canViewUserManagement = Boolean(caps?.canViewUserManagement);
  const [registry, setRegistry] = useState<UserManagementPayload>(emptyRegistry);
  const [userSquadFilter, setUserSquadFilter] = useState<UserSquadFilter>("all");
  const [expandedSquadId, setExpandedSquadId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const [signInDomain, setSignInDomain] = useState("");
  const [signInDomainLocked, setSignInDomainLocked] = useState(false);
  const [personForm, setPersonForm] = useState<{ editing: boolean; draft: AccessPersonDraft } | null>(null);
  const [newSquadOpen, setNewSquadOpen] = useState(false);
  const [editSquad, setEditSquad] = useState<Squad | null>(null);
  const [sprintDefaultsSquad, setSprintDefaultsSquad] = useState<{ id: string; name: string } | null>(null);
  const defaultedOpenSquad = useRef(false);

  const notifySquadRegistryUpdated = () => {
    window.dispatchEvent(new CustomEvent("squad-registry-updated"));
  };

  const fetchRegistry = async (): Promise<UserManagementPayload | null> => {
    const response = await fetch("/api/user-management", { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as UserManagementPayload;
  };

  const load = async (mode: "initial" | "refresh" = "refresh") => {
    if (mode === "initial") setLoading(true);
    else setRefreshing(true);
    const domainTask = fetch("/api/app-config", { cache: "no-store" })
      .then(async (domainResponse) => {
        if (!domainResponse.ok) return;
        const domainBody = (await domainResponse.json()) as {
          storedEmailDomain?: string;
          allowedEmailDomain?: string;
          lockedByEnv?: boolean;
        };
        setSignInDomain(domainBody.storedEmailDomain || domainBody.allowedEmailDomain || "");
        setSignInDomainLocked(Boolean(domainBody.lockedByEnv));
      })
      .catch(() => undefined);
    try {
      const payload = await fetchRegistry();
      if (payload) {
        setRegistry(payload);
        notifySquadRegistryUpdated();
      } else if (mode === "initial") {
        setStatusMessage({ tone: "error", text: "Could not load user management data." });
      }
    } finally {
      if (mode === "initial") setLoading(false);
      else setRefreshing(false);
      void domainTask;
    }
  };

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const onAccessUpdated = () => {
      void loadRef.current("refresh");
    };
    window.addEventListener("access-registry-updated", onAccessUpdated);
    return () => window.removeEventListener("access-registry-updated", onAccessUpdated);
  }, []);

  useEffect(() => {
    if (pathname === "/user-management") router.replace("/squad?tab=access");
  }, [pathname, router]);

  useEffect(() => {
    if (status === "loading" || pathname === "/user-management") return;
    if (!canViewUserManagement) router.replace("/");
  }, [canViewUserManagement, pathname, router, status]);

  useEffect(() => {
    if (!canViewUserManagement) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial remote load on mount
    void load("initial");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only after access confirmed
  }, [canViewUserManagement]);

  useEffect(() => {
    if (!statusMessage || statusMessage.tone !== "success") return;
    const timer = window.setTimeout(() => setStatusMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const squadNameById = useMemo(() => new Map(registry.squads.map((squad) => [squad.id, squad.name.trim() || squad.id])), [registry.squads]);
  const orderedSquads = useMemo(() => {
    const open = activeSquadId?.trim() ?? "";
    if (!open) return registry.squads;
    const first = registry.squads.find((squad) => squad.id === open);
    if (!first) return registry.squads;
    return [first, ...registry.squads.filter((squad) => squad.id !== open)];
  }, [registry.squads, activeSquadId]);
  const activeSquads = useMemo(() => orderedSquads.filter((squad) => !squad.hidden), [orderedSquads]);
  const visibleSquadIds = useMemo(() => activeSquads.map((squad) => squad.id), [activeSquads]);
  const followSquadsByEmail = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of registry.squadAccounts) {
      const email = row.email.trim().toLowerCase();
      map.set(email, [...(map.get(email) ?? []), row.squadId ?? ""]);
    }
    return map;
  }, [registry.squadAccounts]);

  useEffect(() => {
    if (defaultedOpenSquad.current || !activeSquadId) return;
    if (!registry.squads.some((squad) => squad.id === activeSquadId)) return;
    defaultedOpenSquad.current = true;
    setUserSquadFilter(activeSquadId);
  }, [activeSquadId, registry.squads]);

  const sortUsers = (users: AccessUserRow[]) => [...users].sort(compareUsersByTitle);

  const displayedUsers = useMemo(
    () => sortUsers(registry.users.filter((user) => userMatchesSquadFilter(user, userSquadFilter, registry))),
    [registry, userSquadFilter],
  );

  const usersForSquad = (squadId: string) =>
    sortUsers(registry.users.filter((user) => userMatchesSquadFilter(user, squadId, registry)));

  const removedCount = useMemo(
    () => registry.users.filter((user) => Boolean(user.deletedAt)).length,
    [registry.users],
  );

  const personLabel = (user: AccessUserRow) => user.jiraDisplayName?.trim() || user.jiraName?.trim() || user.email;

  const rightPanelTitle =
    userSquadFilter === SUPER_ADMIN_USER_FILTER
      ? "Super admins"
      : userSquadFilter === REMOVED_USER_FILTER
        ? "Removed"
        : userSquadFilter === "all"
          ? "All people"
          : `People · ${squadNameById.get(userSquadFilter) ?? userSquadFilter}`;

  const saveSignInDomain = async () => {
    setBusyKey("sign-in-domain");
    try {
      const response = await fetch("/api/app-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowedEmailDomain: signInDomain }),
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        storedEmailDomain?: string;
        lockedByEnv?: boolean;
      } | null;
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: body?.error ?? "Could not save the sign-in domain." });
        return;
      }
      setSignInDomain(body?.storedEmailDomain || signInDomain.trim().toLowerCase());
      setSignInDomainLocked(Boolean(body?.lockedByEnv));
      setStatusMessage({
        tone: "success",
        text: body?.lockedByEnv
          ? "Sign-in domain saved. The server environment still overrides it."
          : "Sign-in domain saved.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const savePlannerAccess = async (user: AccessUserRow, plannerAccess: boolean) => {
    const email = user.email.trim().toLowerCase();
    const setAccess = (value: boolean) =>
      setRegistry((current) => ({
        ...current,
        users: current.users.map((item) => (item.email === user.email ? { ...item, plannerAccess: value } : item)),
      }));
    setAccess(plannerAccess);
    setBusyKey(`user-access-${email}`);
    try {
      const response = await fetch("/api/user-management", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, plannerAccess }),
      });
      if (!response.ok) {
        setAccess(!plannerAccess);
        setStatusMessage({ tone: "error", text: await readError(response, "Could not update Sprint Planner access.") });
        return;
      }
      invalidateSquadPeopleCache();
      window.dispatchEvent(new CustomEvent("people-roster-refresh"));
    } finally {
      setBusyKey(null);
    }
  };

  const openAddPerson = () => {
    setPersonForm({ editing: false, draft: emptyDraft(activeSquadId ?? "") });
  };

  const openEditPerson = (user: AccessUserRow) => {
    setPersonForm({
      editing: true,
      draft: {
        email: user.email,
        jiraDisplayName: personLabel(user) === user.email ? "" : personLabel(user),
        title: personTitleOrNull(user.title) ?? "",
        homeSquadId: user.homeSquadId ?? user.squadId ?? "",
        followSquadIds: followSquadsByEmail.get(user.email.trim().toLowerCase()) ?? [],
        noHome: Boolean(user.noHome),
        superAdmin: user.role === "super_admin",
        plannerAccess: user.plannerAccess !== false,
      },
    });
  };

  const onPersonSaved = (result: AccessPersonResult) => {
    setPersonForm(null);
    if (result.resource && result.homeSquadId === activeSquadId) {
      usePlannerStore.getState().addMappedResource(result.resource);
    }
    invalidateSquadPeopleCache();
    window.dispatchEvent(new CustomEvent("people-roster-refresh"));
    setStatusMessage({ tone: "success", text: `${result.displayName} saved.` });
    void load("refresh");
  };

  const removePerson = async (user: AccessUserRow) => {
    const email = user.email.trim().toLowerCase();
    const otherSuperAdmins = registry.users.filter((item) => item.role === "super_admin" && !item.deletedAt && item.email !== user.email);
    if (user.role === "super_admin" && otherSuperAdmins.length === 0) {
      setStatusMessage({ tone: "error", text: "At least one Super Admin must remain." });
      return;
    }
    if (!window.confirm(`Remove ${personLabel(user)}?\n\nThey stay listed under Removed and leave assignee lists.`)) {
      return;
    }
    setBusyKey(`user-remove-${email}`);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/user-management/person", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, softDelete: true }),
      });
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: await readError(response, "Could not remove this person.") });
        return;
      }
      invalidateSquadPeopleCache();
      window.dispatchEvent(new CustomEvent("people-roster-refresh"));
      setUserSquadFilter(REMOVED_USER_FILTER);
      setStatusMessage({ tone: "success", text: `${personLabel(user)} moved to Removed.` });
      void load("refresh");
    } finally {
      setBusyKey(null);
    }
  };

  const permanentlyDeletePerson = async (user: AccessUserRow) => {
    const email = user.email.trim().toLowerCase();
    if (!user.deletedAt) {
      setStatusMessage({ tone: "error", text: "Remove them first, then delete permanently from Removed." });
      return;
    }
    const otherSuperAdmins = registry.users.filter((item) => item.role === "super_admin" && !item.deletedAt && item.email !== user.email);
    if (user.role === "super_admin" && otherSuperAdmins.length === 0) {
      setStatusMessage({ tone: "error", text: "At least one Super Admin must remain." });
      return;
    }
    if (
      !window.confirm(
        `Permanently delete ${personLabel(user)}?\n\nThis removes them from Access Control. It cannot be undone.`,
      )
    ) {
      return;
    }
    setBusyKey(`user-hard-delete-${email}`);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/user-management/person", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, permanent: true }),
      });
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: await readError(response, "Could not permanently delete this person.") });
        return;
      }
      invalidateSquadPeopleCache();
      window.dispatchEvent(new CustomEvent("people-roster-refresh"));
      setStatusMessage({ tone: "success", text: `${personLabel(user)} permanently deleted.` });
      void load("refresh");
    } finally {
      setBusyKey(null);
    }
  };

  const putRegistry = async (
    mutate: (fresh: UserManagementPayload) => Pick<AccessRegistry, "squads"> | string,
  ): Promise<{ error: string } | { jiraNote: string }> => {
    const fresh = await fetchRegistry();
    if (!fresh) return { error: "Could not load user management data." };
    const changed = mutate(fresh);
    if (typeof changed === "string") return { error: changed };
    const response = await fetch("/api/user-management", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ squads: changed.squads, users: fresh.users, squadAccounts: fresh.squadAccounts }),
    });
    if (!response.ok) return { error: await readError(response, "Save failed. Please try again.") };
    const saved = (await response.json().catch(() => null)) as { jiraMessages?: string[] } | null;
    return { jiraNote: (saved?.jiraMessages ?? []).filter(Boolean).join(" ") };
  };

  const createSquad = async (input: NewSquadInput): Promise<string | null> => {
    const draft: { squad: Squad | null } = { squad: null };
    const result = await putRegistry((fresh) => {
      const squad: Squad = { id: nextSquadId(fresh.squads), name: input.name, emEmail: input.emEmail, pmEmails: input.pmEmails };
      draft.squad = squad;
      return { squads: [...fresh.squads, squad] };
    });
    const squad = draft.squad;
    if ("error" in result || !squad) return "error" in result ? result.error : "Could not create the squad.";
    setNewSquadOpen(false);
    setSprintDefaultsSquad({ id: squad.id, name: squad.name });
    setStatusMessage({
      tone: "success",
      text: result.jiraNote ? `Squad "${squad.name}" created. ${result.jiraNote}` : `Squad "${squad.name}" created.`,
    });
    notifySquadRegistryUpdated();
    void load("refresh");
    return null;
  };

  const saveEditedSquad = async (input: NewSquadInput): Promise<string | null> => {
    if (!editSquad) return null;
    const squadId = editSquad.id;
    const result = await putRegistry((fresh) => ({
      squads: fresh.squads.map((item) =>
        item.id === squadId
          ? { ...item, name: input.name, emEmail: input.emEmail, pmEmails: input.pmEmails }
          : item,
      ),
    }));
    if ("error" in result) return result.error;
    setEditSquad(null);
    setStatusMessage({
      tone: "success",
      text: result.jiraNote ? `Squad "${input.name}" updated. ${result.jiraNote}` : `Squad "${input.name}" updated.`,
    });
    notifySquadRegistryUpdated();
    void load("refresh");
    return null;
  };

  const saveSprintDefaults = async (defaults: SprintDefaults): Promise<string | null> => {
    if (!sprintDefaultsSquad) return null;
    const shared = await fetchSharedSprintSettings();
    if (!shared) return "Could not load the shared sprint settings.";
    const response = await fetch("/api/planner-state", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-squad-id": sprintDefaultsSquad.id },
      body: JSON.stringify({
        config: firstSprintConfig(defaults, shared),
        tasks: [],
        resources: [],
        plannerMeta: null,
        timelineStartDate: null,
      }),
    });
    if (!response.ok) return readError(response, "Could not save the sprint defaults.");
    setStatusMessage({ tone: "success", text: `Sprint defaults saved for "${sprintDefaultsSquad.name}".` });
    setSprintDefaultsSquad(null);
    return null;
  };

  const toggleSquadHidden = async (squad: Squad) => {
    const hide = !squad.hidden;
    if (!window.confirm(hide ? `Hide squad "${squad.name}"?` : `Restore squad "${squad.name}"?`)) return;
    setBusyKey(`squad-hide-${squad.id}`);
    setStatusMessage(null);
    try {
      const result = await putRegistry((fresh) => {
        if (hide && fresh.squads.filter((item) => item.id !== squad.id && !item.hidden).length === 0) {
          return "At least one active squad must remain.";
        }
        return { squads: fresh.squads.map((item) => (item.id === squad.id ? { ...item, hidden: hide } : item)) };
      });
      if ("error" in result) {
        setStatusMessage({ tone: "error", text: result.error });
        return;
      }
      setStatusMessage({ tone: "success", text: `Squad "${squad.name}" ${hide ? "hidden" : "restored"}.` });
      notifySquadRegistryUpdated();
      void load("refresh");
    } finally {
      setBusyKey(null);
    }
  };

  const deleteSquad = async (squad: Squad) => {
    if (
      !window.confirm(
        `Permanently delete squad "${squad.name}"?\n\nThis cannot be undone. Users on this squad move to another squad. Hide it instead to keep its data.`,
      )
    ) {
      return;
    }
    setBusyKey(`squad-delete-${squad.id}`);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/user-management?squadId=${encodeURIComponent(squad.id)}`, { method: "DELETE" });
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: await readError(response, "Failed to delete squad.") });
        return;
      }
      setStatusMessage({ tone: "success", text: `Squad "${squad.name}" deleted.` });
      notifySquadRegistryUpdated();
      void load("refresh");
    } finally {
      setBusyKey(null);
    }
  };

  if (status === "loading" || !canViewUserManagement) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <p className="text-sm text-slate-500">Loading…</p>
      </div>
    );
  }

  const panelClass = embedded
    ? "squad-panel flex min-h-0 min-w-0 flex-col overflow-hidden"
    : "page-card flex min-h-0 min-w-0 flex-col overflow-hidden";
  const busy = busyKey != null;

  return (
    <div
      className={
        embedded
          ? "flex min-h-0 flex-1 flex-col gap-3 overflow-hidden"
          : "mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 overflow-hidden"
      }
    >
      {embedded ? null : (
        <header className="shrink-0">
          <h1 className="section-title">Access Control</h1>
          <p className="mt-1 text-sm text-slate-500">
            {canManageUsers
              ? "Add or remove people and create squads."
              : "View only — only super admins can change users and squads."}
          </p>
        </header>
      )}

      <div className="relative flex shrink-0 items-start">
        {canManageUsers ? (
          <form
            className="squad-panel flex w-1/2 min-w-[9rem] flex-col gap-1 px-3 py-2"
            onSubmit={(event) => {
              event.preventDefault();
              void saveSignInDomain();
            }}
          >
            <label className="min-w-0 space-y-0.5">
              <span className="text-sm font-medium text-slate-800">Allowed sign-in domain</span>
              <span className="flex items-center gap-2">
                <input
                  className="field-input min-w-0 flex-1 px-2 py-1 text-[13px]"
                  placeholder="example.com"
                  value={signInDomain}
                  onChange={(event) => setSignInDomain(event.target.value)}
                  disabled={busy}
                />
                <button type="submit" className="btn-primary shrink-0 px-3 py-1.5 text-xs" disabled={busy}>
                  {busyKey === "sign-in-domain" ? "Saving…" : "Save domain"}
                </button>
              </span>
            </label>
            {signInDomainLocked ? (
              <p className="text-[11px] text-slate-500">
                The server environment sets the domain used at sign-in. This value is kept for when that is unset.
              </p>
            ) : null}
          </form>
        ) : (
          <p className="text-sm text-slate-500">View only — only super admins can change users and squads.</p>
        )}
        <div className="absolute right-0 top-0">
          <button
            type="button"
            className="btn-primary inline-flex min-w-[7.5rem] items-center justify-center gap-2 px-3 py-1.5 text-xs disabled:opacity-60"
            title="Reloads squads and users from the server."
            onClick={() => void load("refresh")}
            disabled={loading || refreshing || busy}
            aria-busy={refreshing}
          >
            {refreshing ? (
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                aria-hidden
              />
            ) : null}
            {refreshing ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {statusMessage ? (
        <div
          className={`w-full rounded-xl border px-3 py-2 text-sm font-medium ${
            statusMessage.tone === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : statusMessage.tone === "error"
                ? "border-rose-300 bg-rose-50 text-rose-900"
                : "border-slate-300 bg-slate-50 text-slate-800"
          }`}
          role="status"
        >
          {statusMessage.text}
        </div>
      ) : null}

      <div
        className={`grid min-h-0 flex-1 grid-cols-1 grid-rows-2 gap-3 overflow-hidden transition-opacity lg:grid-cols-2 lg:grid-rows-1 ${
          refreshing ? "pointer-events-none opacity-60" : ""
        }`}
        aria-busy={refreshing}
      >
        {loading ? (
          <div className={`${panelClass} items-center justify-center lg:col-span-2`}>
            <p className="text-sm text-slate-500">Loading…</p>
          </div>
        ) : (
          <>
            <section className={panelClass}>
              <div className="squad-accent-header flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold">Squads ({registry.squads.length})</h2>
                {canManageUsers ? (
                  <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => setNewSquadOpen(true)}>
                    Add squad
                  </button>
                ) : null}
              </div>
              <div className="user-mgmt-squad-list">
                {orderedSquads.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                    No squads yet. Add one to get started.
                  </p>
                ) : null}
                {orderedSquads.map((squad) => {
                  const expanded = expandedSquadId === squad.id;
                  const squadUsers = expanded ? usersForSquad(squad.id) : [];
                  return (
                    <article
                      key={squad.id}
                      id={`user-mgmt-squad-${squad.id}`}
                      className={`user-mgmt-squad-card cursor-pointer ${
                        expanded
                          ? "border-violet-400 ring-2 ring-violet-200"
                          : squad.id === activeSquadId
                            ? "border-blue-400 ring-2 ring-blue-300"
                            : squad.hidden
                              ? "border-slate-400 bg-slate-100"
                              : "border-slate-200"
                      }`}
                      onClick={() => setExpandedSquadId((current) => (current === squad.id ? null : squad.id))}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[11px]"
                            aria-hidden
                          >
                            {getSquadIcon(squad.id, visibleSquadIds.length ? visibleSquadIds : registry.squads.map((item) => item.id))}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold leading-tight text-slate-900">
                              {squad.name}
                              {squad.id === activeSquadId ? (
                                <span className="ml-1.5 rounded bg-blue-600 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
                                  Open
                                </span>
                              ) : null}
                              {squad.hidden ? (
                                <span className="ml-1.5 rounded bg-slate-700 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
                                  Hidden
                                </span>
                              ) : null}
                            </p>
                            <p
                              className="truncate text-[10px] leading-tight text-slate-500"
                              title={`EM ${squad.emEmail || "—"} · PM ${squad.pmEmails.join(", ") || "—"}`}
                            >
                              EM {squad.emEmail || "—"} · PM{" "}
                              {squad.pmEmails.length > 0 ? squad.pmEmails.join(", ") : "—"}
                            </p>
                          </div>
                        </div>
                        {canManageUsers ? (
                          <div className="flex shrink-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-[11px]"
                              disabled={busy}
                              onClick={() => setEditSquad(squad)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-[11px]"
                              disabled={busy}
                              onClick={() => void toggleSquadHidden(squad)}
                            >
                              {squad.hidden ? "Restore" : "Hide"}
                            </button>
                            <button
                              type="button"
                              className="btn-danger px-2 py-1 text-[11px]"
                              disabled={busy}
                              onClick={() => void deleteSquad(squad)}
                            >
                              {busyKey === `squad-delete-${squad.id}` ? "…" : "Delete"}
                            </button>
                          </div>
                        ) : null}
                      </div>
                      {expanded ? (
                        <div className="user-mgmt-squad-card-users" onClick={(event) => event.stopPropagation()}>
                          {squadUsers.length === 0 ? (
                            <p className="px-1 py-1 text-[11px] text-slate-500">No people on this squad.</p>
                          ) : (
                            squadUsers.map((user) => {
                              const removed = Boolean(user.deletedAt);
                              return (
                                <div
                                  key={user.email}
                                  className={`user-mgmt-squad-user-row ${removed ? "border-rose-200 bg-rose-50/70" : ""}`}
                                >
                                  <div className="flex min-w-0 items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="flex min-w-0 items-center gap-1 truncate text-[12px] font-semibold text-slate-900">
                                        <PersonTitleTag title={user.title} />
                                        <span className="min-w-0 truncate">{personLabel(user)}</span>
                                        {user.role === "super_admin" ? (
                                          <span className="shrink-0 rounded bg-violet-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                                            Super admin
                                          </span>
                                        ) : null}
                                        {removed ? (
                                          <span className="shrink-0 rounded bg-rose-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                                            Removed
                                          </span>
                                        ) : null}
                                        {user.noHome && !removed ? (
                                          <span className="shrink-0 rounded bg-slate-600 px-1 py-px text-[9px] font-bold uppercase text-white">
                                            No home
                                          </span>
                                        ) : null}
                                      </p>
                                      <p className="truncate text-[10px] text-slate-500">{user.email}</p>
                                    </div>
                                    {canManageUsers ? (
                                      <button
                                        type="button"
                                        className="btn-secondary shrink-0 px-2 py-1 text-[11px]"
                                        disabled={busy}
                                        onClick={() => openEditPerson(user)}
                                      >
                                        {removed ? "Restore" : "Edit"}
                                      </button>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>

            <section className={panelClass}>
              <div className="squad-accent-header flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold">
                  {rightPanelTitle} ({displayedUsers.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        userSquadFilter === "all" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
                      }`}
                      onClick={() => setUserSquadFilter("all")}
                    >
                      All squads
                    </button>
                    {canManageUsers ? (
                      <button
                        type="button"
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          userSquadFilter === SUPER_ADMIN_USER_FILTER
                            ? "bg-slate-900 text-white"
                            : "text-slate-700 hover:bg-slate-100"
                        }`}
                        onClick={() => setUserSquadFilter(SUPER_ADMIN_USER_FILTER)}
                      >
                        Super admins
                      </button>
                    ) : null}
                    {activeSquadId ? (
                      <button
                        type="button"
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          userSquadFilter === activeSquadId
                            ? "bg-slate-900 text-white"
                            : "text-slate-700 hover:bg-slate-100"
                        }`}
                        onClick={() => setUserSquadFilter(activeSquadId)}
                      >
                        Open squad
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        userSquadFilter === REMOVED_USER_FILTER
                          ? "bg-rose-700 text-white"
                          : "text-rose-800 hover:bg-rose-50"
                      }`}
                      onClick={() => setUserSquadFilter(REMOVED_USER_FILTER)}
                    >
                      Removed{removedCount > 0 ? ` (${removedCount})` : ""}
                    </button>
                  </div>
                  {canManageUsers ? (
                    <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={openAddPerson}>
                      Add person
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="user-mgmt-user-list">
                {displayedUsers.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                    {registry.users.length === 0 ? "No people yet. Add someone to give them access." : "No people match this filter."}
                  </p>
                ) : null}
                {displayedUsers.map((user) => {
                  const removed = Boolean(user.deletedAt);
                  const follows = (followSquadsByEmail.get(user.email.trim().toLowerCase()) ?? []).map(
                    (squadId) => squadNameById.get(squadId) ?? squadId,
                  );
                  return (
                    <article
                      key={user.email}
                      id={`user-mgmt-user-${user.email}`}
                      className={`user-mgmt-user-card ${removed ? "border-rose-200 bg-rose-50/50" : "border-slate-200"}`}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex min-w-0 items-center gap-1.5 truncate text-[13px] font-semibold leading-tight text-slate-900">
                            <PersonTitleTag title={user.title} />
                            <span className="min-w-0 truncate">{personLabel(user)}</span>
                          </p>
                          <p className="truncate text-[11px] text-slate-500">{user.email}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {user.role === "super_admin" ? (
                            <span className="rounded bg-violet-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              Super admin
                            </span>
                          ) : null}
                          {removed ? (
                            <span className="rounded bg-rose-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              Removed
                            </span>
                          ) : null}
                          {user.noHome && !removed ? (
                            <span className="rounded bg-slate-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              No home
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-[11px] text-slate-600">
                        <span>
                          {user.noHome
                            ? "No home"
                            : (user.homeSquadId ?? user.squadId)
                              ? squadNameById.get(user.homeSquadId ?? user.squadId ?? "") ??
                                (user.homeSquadId ?? user.squadId)
                              : "No home squad"}
                        </span>
                        {follows.length > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Follows {follows.join(", ")}</span>
                          </>
                        ) : null}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-800">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 rounded border-slate-300"
                            checked={user.plannerAccess !== false}
                            disabled={!canManageUsers || removed || busy}
                            onChange={(event) => void savePlannerAccess(user, event.target.checked)}
                          />
                          Sprint Planner access
                        </label>
                        {canManageUsers ? (
                          <div className="flex gap-2">
                            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => openEditPerson(user)}>
                              {removed ? "Restore" : "Edit"}
                            </button>
                            {removed ? (
                              <button
                                type="button"
                                className="btn-danger px-3 py-1.5 text-xs"
                                disabled={busy}
                                onClick={() => void permanentlyDeletePerson(user)}
                              >
                                {busyKey === `user-hard-delete-${user.email.trim().toLowerCase()}`
                                  ? "Deleting…"
                                  : "Remove permanently"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn-danger px-3 py-1.5 text-xs"
                                disabled={busy}
                                onClick={() => void removePerson(user)}
                              >
                                {busyKey === `user-remove-${user.email.trim().toLowerCase()}` ? "Removing…" : "Remove"}
                              </button>
                            )}
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>

      <AccessPersonModal
        open={personForm != null}
        editing={personForm?.editing ?? false}
        initial={personForm?.draft ?? emptyDraft("")}
        squads={activeSquads.map((squad) => ({ id: squad.id, name: squad.name }))}
        credentialSquadId={activeSquadId}
        onClose={() => setPersonForm(null)}
        onSaved={onPersonSaved}
      />
      <NewSquadModal open={newSquadOpen} onClose={() => setNewSquadOpen(false)} onCreate={createSquad} />
      <SquadFormModal
        open={Boolean(editSquad)}
        mode="edit"
        initial={
          editSquad
            ? { name: editSquad.name, emEmail: editSquad.emEmail, pmEmails: editSquad.pmEmails }
            : null
        }
        onClose={() => setEditSquad(null)}
        onSave={saveEditedSquad}
      />
      <SprintDefaultsModal
        squadName={sprintDefaultsSquad?.name ?? null}
        onClose={() => setSprintDefaultsSquad(null)}
        onSave={saveSprintDefaults}
      />
    </div>
  );
}

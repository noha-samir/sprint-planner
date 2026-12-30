"use client";

import { squadIdFromName } from "@/lib/access/squadId";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchSharedSprintSettings } from "@/lib/planner/sharedSprintSettingsClient";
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
import { compareUsersByTitle } from "@/lib/access/accessUserOrder";
import { sessionCapabilities } from "@/lib/access/control";
import { CAPACITY_LEVEL_LABELS, type CapacityLevel } from "@/lib/capacity/activities";
import { personTitleOrNull } from "@/lib/access/personTitle";
import type { AccessRegistry, Squad } from "@/lib/access/registry";
import {
  REMOVED_USER_FILTER,
  SUPER_ADMIN_USER_FILTER,
  userMatchesSquadFilter,
  type UserSquadFilter,
} from "@/lib/access/userManagementScope";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";
import { usePlannerStore } from "@/store/usePlannerStore";
import { SquadCard, UserCard } from "./userManagement/cards";
import {
  emptyDraft,
  emptyRegistry,
  firstSprintConfig,
  personLabel,
  readError,
  type AccessUserRow,
  type StatusMessage,
  type UserManagementPayload,
} from "./userManagement/helpers";
import { SignInDomainForm, StatusBanner, UserFilterButtons } from "./userManagement/parts";
import { showConfirm } from "@/lib/ui/appDialog";

/** Access Control: people, titles and squads. Shown alone or inside the Squad page when `embedded` is set. */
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
  /** The user filter starts on the open squad once; after that it is the user's choice. */
  const [defaultedOpenSquad, setDefaultedOpenSquad] = useState(false);

  const notifySquadRegistryUpdated = () => {
    window.dispatchEvent(new CustomEvent("squad-registry-updated"));
  };

  const fetchRegistry = async (): Promise<UserManagementPayload | null> => {
    const response = await fetch("/api/access", { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as UserManagementPayload;
  };

  const load = async (mode: "initial" | "refresh" = "refresh") => {
    if (mode === "initial") setLoading(true);
    else setRefreshing(true);
    const domainTask = fetch("/api/settings/app", { cache: "no-store" })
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
  useEffect(() => {
    loadRef.current = load;
  });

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
  const followSquadsByEmail = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of registry.squadAccounts) {
      const email = row.email.trim().toLowerCase();
      map.set(email, [...(map.get(email) ?? []), row.squadId ?? ""]);
    }
    return map;
  }, [registry.squadAccounts]);

  if (!defaultedOpenSquad && activeSquadId && registry.squads.some((squad) => squad.id === activeSquadId)) {
    setDefaultedOpenSquad(true);
    setUserSquadFilter(activeSquadId);
  }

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
      const response = await fetch("/api/settings/app", {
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

  /** Super admin: anyone. EM: people whose home squad is the squad they signed into. */
  const canEditLevel = (user: AccessUserRow): boolean =>
    canManageUsers ||
    (Boolean(caps?.canManageSprintLifecycle) &&
      !user.noHome &&
      Boolean(activeSquadId) &&
      (user.homeSquadId ?? user.squadId) === activeSquadId);

  const saveLevel = async (user: AccessUserRow, level: CapacityLevel | null) => {
    const email = user.email.trim().toLowerCase();
    const previous = user.level ?? null;
    const setLevel = (value: CapacityLevel | null) =>
      setRegistry((current) => ({
        ...current,
        users: current.users.map((item) => (item.email === user.email ? { ...item, level: value } : item)),
      }));
    setLevel(level);
    setBusyKey(`user-level-${email}`);
    try {
      const response = await fetch("/api/access/level", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, level }),
      });
      if (!response.ok) {
        setLevel(previous);
        setStatusMessage({ tone: "error", text: await readError(response, "Could not save the level.") });
        return;
      }
      invalidateSquadPeopleCache();
      setStatusMessage({
        tone: "success",
        text: `${personLabel(user)}: ${level ? CAPACITY_LEVEL_LABELS[level] : "needs a level"}.`,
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
      const response = await fetch("/api/access", {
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
    const confirmed = await showConfirm({
      title: `Remove ${personLabel(user)}?`,
      message: "They stay listed under Removed and leave assignee lists.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setBusyKey(`user-remove-${email}`);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/access/people", {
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

  const putRegistry = async (
    mutate: (fresh: UserManagementPayload) => Pick<AccessRegistry, "squads"> | string,
  ): Promise<{ error: string } | { jiraNote: string }> => {
    const fresh = await fetchRegistry();
    if (!fresh) return { error: "Could not load user management data." };
    const changed = mutate(fresh);
    if (typeof changed === "string") return { error: changed };
    const response = await fetch("/api/access", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        squads: changed.squads,
        users: fresh.users,
        squadAccounts: fresh.squadAccounts,
        baseVersion: fresh.registryVersion,
      }),
    });
    if (!response.ok) return { error: await readError(response, "Save failed. Please try again.") };
    const saved = (await response.json().catch(() => null)) as { jiraMessages?: string[] } | null;
    return { jiraNote: (saved?.jiraMessages ?? []).filter(Boolean).join(" ") };
  };

  const createSquad = async (input: NewSquadInput): Promise<string | null> => {
    const draft: { squad: Squad | null } = { squad: null };
    const result = await putRegistry((fresh) => {
      const squad: Squad = { id: squadIdFromName(input.name, fresh.squads.map((item) => item.id)), name: input.name, emEmail: input.emEmail, pmEmails: input.pmEmails, icon: input.icon };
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

  /** Icons other squads (hidden ones too) already use, with their names. */
  const takenSquadIcons = (exceptSquadId: string | null): Record<string, string> =>
    Object.fromEntries(
      registry.squads
        .filter((squad) => squad.id !== exceptSquadId && squad.icon)
        .map((squad) => [squad.icon as string, squad.name]),
    );

  const saveEditedSquad = async (input: NewSquadInput): Promise<string | null> => {
    if (!editSquad) return null;
    const squadId = editSquad.id;
    const result = await putRegistry((fresh) => ({
      squads: fresh.squads.map((item) =>
        item.id === squadId
          ? { ...item, name: input.name, emEmail: input.emEmail, pmEmails: input.pmEmails, icon: input.icon }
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
    const response = await fetch("/api/board", {
      method: "PUT",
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
    const confirmed = await showConfirm({
      title: hide ? `Hide squad "${squad.name}"?` : `Restore squad "${squad.name}"?`,
      confirmLabel: hide ? "Hide squad" : "Restore squad",
      tone: hide ? "danger" : "default",
    });
    if (!confirmed) return;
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
          <SignInDomainForm
            signInDomain={signInDomain}
            setSignInDomain={setSignInDomain}
            signInDomainLocked={signInDomainLocked}
            busy={busy}
            busyKey={busyKey}
            saveSignInDomain={saveSignInDomain}
          />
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
        <StatusBanner statusMessage={statusMessage} onDismiss={() => setStatusMessage(null)} />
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
                {orderedSquads.map((squad) => (
                  <SquadCard
                    key={squad.id}
                    squad={squad}
                    expandedSquadId={expandedSquadId}
                    setExpandedSquadId={setExpandedSquadId}
                    usersForSquad={usersForSquad}
                    activeSquadId={activeSquadId}
                    canManageUsers={canManageUsers}
                    busy={busy}
                    setEditSquad={setEditSquad}
                    toggleSquadHidden={toggleSquadHidden}
                    openEditPerson={openEditPerson}
                  />
                ))}
              </div>
            </section>

            <section className={panelClass}>
              <div className="squad-accent-header flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold">
                  {rightPanelTitle} ({displayedUsers.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <UserFilterButtons
                    userSquadFilter={userSquadFilter}
                    setUserSquadFilter={setUserSquadFilter}
                    canManageUsers={canManageUsers}
                    activeSquadId={activeSquadId}
                    removedCount={removedCount}
                  />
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
                {displayedUsers.map((user) => (
                  <UserCard
                    key={user.email}
                    user={user}
                    followSquadsByEmail={followSquadsByEmail}
                    squadNameById={squadNameById}
                    canManageUsers={canManageUsers}
                    canEditLevel={canEditLevel(user)}
                    busy={busy}
                    busyKey={busyKey}
                    savePlannerAccess={savePlannerAccess}
                    saveLevel={saveLevel}
                    openEditPerson={openEditPerson}
                    removePerson={removePerson}
                  />
                ))}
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
      <NewSquadModal
        open={newSquadOpen}
        takenIcons={takenSquadIcons(null)}
        onClose={() => setNewSquadOpen(false)}
        onCreate={createSquad}
      />
      <SquadFormModal
        open={Boolean(editSquad)}
        mode="edit"
        initial={
          editSquad
            ? { name: editSquad.name, emEmail: editSquad.emEmail, pmEmails: editSquad.pmEmails, icon: editSquad.icon ?? null }
            : null
        }
        takenIcons={takenSquadIcons(editSquad?.id ?? null)}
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

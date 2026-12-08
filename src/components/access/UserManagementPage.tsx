"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signOutAndClearJiraToken } from "@/lib/authz/signOutClient";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import type { AccessRegistry, Squad, UserAccount } from "@/lib/access/registry";
import { sessionCapabilities } from "@/lib/access/control";
import {
  SUPER_ADMIN_USER_FILTER,
  userMatchesSquadFilter,
  type UserSquadFilter,
} from "@/lib/access/userManagementScope";
import { compareUsersByTitle } from "@/lib/access/accessUserOrder";
import { PERSON_TITLES, personTitleOrNull } from "@/lib/access/personTitle";
import { ChoiceMenu } from "@/components/common/ChoiceMenu";
import { getSquadIcon } from "@/lib/ui/squadIcon";
import { invalidateSquadPeopleCache } from "@/lib/planner/squadPeopleClient";
import { usePlannerStore } from "@/store/usePlannerStore";

const emptyRegistry: AccessRegistry = { squads: [], users: [], squadAccounts: [] };
const roleOptions: Array<{ value: UserAccount["role"]; label: string }> = [
  { value: "em", label: "Engineering Manager" },
  { value: "editor", label: "Editor" },
  { value: "reviewer", label: "Reviewer" },
  { value: "super_admin", label: "Super Admin" },
];

type DraftSquad = Squad;

type AccessUserRow = UserAccount & {
  jiraLinked?: boolean;
  jiraName?: string | null;
  jiraSynced?: boolean;
  jiraSyncError?: string | null;
  tracked?: boolean;
};

type UserManagementPayload = Omit<AccessRegistry, "users"> & { users: AccessUserRow[] };

type DraftUser = UserAccount & {
  /** Stable client id for the row (not persisted). */
  draftId: string;
  /** Email as last saved on server; null = never saved. */
  savedEmail: string | null;
  /** True when this email already has a Jira account id. */
  jiraLinked?: boolean;
  /** Jira display name synced from the People roster. */
  jiraName?: string | null;
  jiraSynced?: boolean;
  jiraSyncError?: string | null;
  tracked?: boolean;
};

const normalizePmEmails = (emails: string[] | undefined): string[] => {
  const normalized = (emails ?? [])
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  return normalized.filter((email, index, arr) => arr.indexOf(email) === index);
};

const pmEmailsEqual = (a: string[] | undefined, b: string[] | undefined) => {
  const left = normalizePmEmails(a);
  const right = normalizePmEmails(b);
  if (left.length !== right.length) return false;
  return left.every((email, index) => email === right[index]);
};

const toDraftSquad = (squad: Squad): DraftSquad => ({
  ...squad,
  pmEmails: normalizePmEmails(squad.pmEmails),
});

const toAccessSquad = (squad: DraftSquad): Squad => ({
  id: squad.id,
  name: squad.name,
  emEmail: squad.emEmail,
  pmEmails: normalizePmEmails(squad.pmEmails),
  ...(squad.hidden !== undefined ? { hidden: squad.hidden } : {}),
});

const cloneRegistry = (value: AccessRegistry): AccessRegistry =>
  JSON.parse(JSON.stringify(value)) as AccessRegistry;

const newDraftId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const toDraftUsers = (users: AccessUserRow[], previous: DraftUser[] = []): DraftUser[] => {
  const previousByEmail = new Map(
    previous
      .filter((user) => user.savedEmail || user.email.trim())
      .map((user) => [user.savedEmail ?? user.email.trim().toLowerCase(), user.draftId]),
  );
  return users.map((user) => {
    const email = user.email.trim().toLowerCase();
    return {
      ...user,
      title: personTitleOrNull(user.title),
      draftId: previousByEmail.get(email) ?? newDraftId(),
      savedEmail: email || null,
      jiraLinked: Boolean(user.jiraLinked),
      jiraName: user.jiraName?.trim() || null,
      jiraSynced: user.jiraSynced === true,
      jiraSyncError: user.jiraSyncError ?? null,
      tracked: user.tracked === true,
    };
  });
};

const nextSquadId = (squads: DraftSquad[]): string => {
  const used = new Set(
    squads
      .map((item) => {
        const match = /^squad-(\d+)$/.exec(item.id.trim().toLowerCase());
        return match ? Number(match[1]) : null;
      })
      .filter((value): value is number => value != null),
  );
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return `squad-${candidate}`;
};

const squadEqual = (a: DraftSquad, b: DraftSquad) =>
  a.name.trim() === b.name.trim() &&
  a.emEmail.trim().toLowerCase() === b.emEmail.trim().toLowerCase() &&
  pmEmailsEqual(a.pmEmails, b.pmEmails) &&
  Boolean(a.hidden) === Boolean(b.hidden);

const userEqual = (a: Pick<UserAccount, "email" | "role" | "squadId" | "title" | "plannerAccess">, b: Pick<UserAccount, "email" | "role" | "squadId" | "title" | "plannerAccess">) =>
  a.email.trim().toLowerCase() === b.email.trim().toLowerCase() &&
  a.role === b.role &&
  (a.squadId ?? "") === (b.squadId ?? "") &&
  (a.title ?? "") === (b.title ?? "") &&
  (a.plannerAccess !== false) === (b.plannerAccess !== false);

export default function UserManagementPage({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const caps = sessionCapabilities(session, activeSquadId);
  const canManageUsers = Boolean(caps?.canManageUsers);
  const canViewUserManagement = Boolean(caps?.canViewUserManagement);
  const [savedRegistry, setSavedRegistry] = useState<AccessRegistry>(emptyRegistry);
  const [savedSquads, setSavedSquads] = useState<DraftSquad[]>([]);
  const [squads, setSquads] = useState<DraftSquad[]>([]);
  const [users, setUsers] = useState<DraftUser[]>([]);
  const [userSquadFilter, setUserSquadFilter] = useState<UserSquadFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(
    null,
  );
  const [signInDomain, setSignInDomain] = useState("");
  const [signInDomainLocked, setSignInDomainLocked] = useState(false);
  const [jiraLinks, setJiraLinks] = useState<Record<string, string>>({});
  const [focusDraftId, setFocusDraftId] = useState<string | null>(null);
  const usersRef = useRef<DraftUser[]>([]);

  useEffect(() => {
    if (!activeSquadId) return;
    document.getElementById(`user-mgmt-squad-${activeSquadId}`)?.scrollIntoView({ block: "nearest" });
  }, [activeSquadId, squads.length]);

  useEffect(() => {
    if (pathname === "/user-management") {
      router.replace("/squad?tab=access");
    }
  }, [pathname, router]);

  useEffect(() => {
    if (status === "loading") return;
    if (pathname === "/user-management") return;
    if (!canViewUserManagement) {
      router.replace("/");
    }
  }, [canViewUserManagement, pathname, router, status]);

  useEffect(() => {
    usersRef.current = users;
  }, [users]);

  const notifySquadRegistryUpdated = () => {
    window.dispatchEvent(new CustomEvent("squad-registry-updated"));
  };

  const applyLoadedRegistry = useCallback((payload: UserManagementPayload) => {
    const next: AccessRegistry = {
      squads: payload.squads,
      users: payload.users,
      squadAccounts: payload.squadAccounts,
    };
    const cloned = cloneRegistry(next);
    const nextDraftSquads = cloned.squads.map((squad) => toDraftSquad(squad));

    setSavedRegistry(cloned);
    setSavedSquads(nextDraftSquads);
    setSquads(nextDraftSquads);

    setUsers((previous) => {
      const drafted = toDraftUsers(cloned.users, previous);
      const previousComparable = previous.map((user) => ({
        email: user.email,
        role: user.role,
        squadId: user.squadId,
        title: user.title ?? null,
        plannerAccess: user.plannerAccess !== false,
        savedEmail: user.savedEmail,
        jiraLinked: Boolean(user.jiraLinked),
        jiraName: user.jiraName ?? null,
        jiraSynced: user.jiraSynced === true,
        jiraSyncError: user.jiraSyncError ?? null,
        tracked: user.tracked === true,
      }));
      const nextComparable = drafted.map((user) => ({
        email: user.email,
        role: user.role,
        squadId: user.squadId,
        title: user.title ?? null,
        plannerAccess: user.plannerAccess !== false,
        savedEmail: user.savedEmail,
        jiraLinked: Boolean(user.jiraLinked),
        jiraName: user.jiraName ?? null,
        jiraSynced: user.jiraSynced === true,
        jiraSyncError: user.jiraSyncError ?? null,
        tracked: user.tracked === true,
      }));
      if (JSON.stringify(previousComparable) === JSON.stringify(nextComparable)) {
        return previous;
      }
      return drafted;
    });
  }, []);

  const persistRegistry = async (nextRegistry: AccessRegistry): Promise<string | null> => {
    const response = await fetch("/api/user-management", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextRegistry),
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => null)) as { error?: string } | null;
      setStatusMessage({ tone: "error", text: error?.error ?? "Save failed. Please try again." });
      return null;
    }
    const saved = (await response.json().catch(() => null)) as { jiraMessages?: string[] } | null;
    const jiraNote = (saved?.jiraMessages ?? []).filter(Boolean).join(" ");
    setSavedRegistry(cloneRegistry(nextRegistry));
    setSavedSquads(nextRegistry.squads.map((squad) => toDraftSquad(squad)));
    notifySquadRegistryUpdated();
    invalidateSquadPeopleCache();
    window.dispatchEvent(new CustomEvent("people-roster-refresh"));

    const me = session?.user?.email?.trim().toLowerCase() ?? "";
    const myNext = nextRegistry.users.find((user) => user.email === me);
    const myPrev = savedRegistry.users.find((user) => user.email === me);
    const selfAccessChanged =
      Boolean(me) &&
      Boolean(myPrev) &&
      (!myNext ||
        myPrev!.role !== myNext.role ||
        (myPrev!.squadId ?? "") !== (myNext.squadId ?? ""));
    if (selfAccessChanged) {
      await signOutAndClearJiraToken("/sign-in");
    }
    return jiraNote;
  };

  const load = async (mode: "initial" | "refresh" = "refresh") => {
    if (mode === "initial") {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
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
      const response = await fetch("/api/user-management", { cache: "no-store" });
      if (response.ok) {
        applyLoadedRegistry((await response.json()) as UserManagementPayload);
        notifySquadRegistryUpdated();
      } else if (mode === "initial") {
        setStatusMessage({ tone: "error", text: "Could not load user management data." });
      }
    } finally {
      if (mode === "initial") {
        setLoading(false);
      } else {
        setRefreshing(false);
      }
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

  const savedSquadById = useMemo(() => {
    const map = new Map<string, DraftSquad>();
    savedSquads.forEach((squad) => map.set(squad.id, squad));
    return map;
  }, [savedSquads]);

  const isSquadDirty = (squad: DraftSquad) => {
    const saved = savedSquadById.get(squad.id);
    if (!saved) return true;
    return !squadEqual(squad, saved);
  };

  const isUserDirty = (user: DraftUser) => {
    if (!user.savedEmail) return true;
    const saved = savedRegistry.users.find((item) => item.email === user.savedEmail);
    if (!saved) return true;
    return !userEqual(user, saved);
  };

  const visibleSquadIds = useMemo(
    () => squads.filter((item) => !item.hidden).map((item) => item.id),
    [squads],
  );

  const squadLabelById = useMemo(() => {
    const map = new Map<string, string>();
    squads.forEach((squad) => map.set(squad.id, squad.name.trim() || squad.id));
    return map;
  }, [squads]);

  const displayedUsers = useMemo(() => {
    return users
      .filter((user) => {
        if (!canManageUsers && caps && user.savedEmail) {
          const inOwnSquads = squads.some(
            (squad) =>
              caps.canAccessSquad(squad.id) && userMatchesSquadFilter(user, squad.id, savedRegistry),
          );
          if (!inOwnSquads) {
            return false;
          }
        }
        return userMatchesSquadFilter(user, userSquadFilter, savedRegistry);
      })
      .slice()
      .sort(compareUsersByTitle);
  }, [users, canManageUsers, caps, squads, savedRegistry, userSquadFilter]);

  const showUserSquadFilter = canManageUsers || visibleSquadIds.length > 1;

  const updateSquad = (squadId: string, patch: Partial<DraftSquad>) => {
    setSquads((current) => current.map((item) => (item.id === squadId ? { ...item, ...patch } : item)));
    setStatusMessage(null);
  };

  const updateUser = (draftId: string, patch: Partial<UserAccount>) => {
    setUsers((current) =>
      current.map((item) => (item.draftId === draftId ? { ...item, ...patch } : item)),
    );
    setStatusMessage(null);
  };

  const savePlannerAccess = async (draftId: string, plannerAccess: boolean) => {
    const user = usersRef.current.find((item) => item.draftId === draftId);
    updateUser(draftId, { plannerAccess });
    const email = user?.savedEmail?.trim().toLowerCase() ?? "";
    if (!email) return;
    setBusyKey(`user-access-${draftId}`);
    try {
      const response = await fetch("/api/user-management", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, plannerAccess }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        updateUser(draftId, { plannerAccess: !plannerAccess });
        setStatusMessage({ tone: "error", text: body?.error ?? "Could not update Sprint Planner access." });
        return;
      }
      setSavedRegistry((current) => ({
        ...current,
        users: current.users.map((item) => (item.email === email ? { ...item, plannerAccess } : item)),
      }));
      invalidateSquadPeopleCache();
      window.dispatchEvent(new CustomEvent("people-roster-refresh"));
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    if (userSquadFilter === "all" || userSquadFilter === SUPER_ADMIN_USER_FILTER) return;
    if (!squads.some((squad) => squad.id === userSquadFilter)) {
      setUserSquadFilter("all");
      return;
    }
    document.getElementById(`user-mgmt-squad-${userSquadFilter}`)?.scrollIntoView({ block: "nearest" });
  }, [squads, userSquadFilter]);

  useEffect(() => {
    if (!focusDraftId) return;
    document.getElementById(`user-mgmt-user-${focusDraftId}`)?.scrollIntoView({ block: "nearest" });
    setFocusDraftId(null);
  }, [focusDraftId, displayedUsers]);

  const saveSquad = async (squadId: string) => {
    const squad = squads.find((item) => item.id === squadId);
    if (!squad) return;
    if (!squad.name.trim() || !squad.emEmail.trim() || normalizePmEmails(squad.pmEmails).length === 0) {
      setStatusMessage({
        tone: "error",
        text: "Squad name, EM email, and at least one PM email are required before saving.",
      });
      return;
    }
    if (!isSquadDirty(squad)) return;
    const wasHidden = Boolean(savedSquadById.get(squadId)?.hidden);
    const willHide = Boolean(squad.hidden);
    if (!wasHidden && willHide) {
      const otherVisible = savedRegistry.squads.filter(
        (item) => item.id !== squadId && !item.hidden,
      ).length;
      if (otherVisible === 0) {
        setStatusMessage({
          tone: "error",
          text: "At least one active squad must remain. Uncheck Hidden or add another squad first.",
        });
        return;
      }
    }
    const confirmText =
      !wasHidden && willHide
        ? `Hide squad "${squad.name.trim()}"?\n\nIt will move under Hidden. Uncheck Hidden and Save to restore.`
        : wasHidden && !willHide
          ? `Restore squad "${squad.name.trim()}" to Active?`
          : `Save squad "${squad.name.trim()}"?\n\nOnly this squad will be written.`;
    const confirmed = window.confirm(confirmText);
    if (!confirmed) return;

    setBusyKey(`squad-save-${squadId}`);
    setStatusMessage(null);
    try {
      const accessSquad = toAccessSquad(squad);
      const exists = savedRegistry.squads.some((item) => item.id === squadId);
      const nextSaved: AccessRegistry = {
        ...savedRegistry,
        squads: exists
          ? savedRegistry.squads.map((item) => (item.id === squadId ? accessSquad : item))
          : [...savedRegistry.squads, accessSquad],
      };
      const jiraNote = await persistRegistry(nextSaved);
      if (jiraNote !== null) {
        setSquads((current) =>
          current.map((item) => (item.id === squadId ? { ...squad } : item)),
        );
        setSavedSquads((current) => {
          const existsSaved = current.some((item) => item.id === squadId);
          return existsSaved
            ? current.map((item) => (item.id === squadId ? { ...squad } : item))
            : [...current, { ...squad }];
        });
        const successText =
          !wasHidden && willHide
            ? `Squad "${squad.name.trim()}" hidden.`
            : wasHidden && !willHide
              ? `Squad "${squad.name.trim()}" restored.`
              : `Squad "${squad.name.trim()}" saved.`;
        setStatusMessage({ tone: "success", text: jiraNote ? `${successText} ${jiraNote}` : successText });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const discardSquad = (squadId: string) => {
    const saved = savedSquadById.get(squadId);
    if (!saved) {
      const confirmed = window.confirm("Discard this new squad? It was never saved.");
      if (!confirmed) return;
      setSquads((current) => current.filter((item) => item.id !== squadId));
      setStatusMessage({ tone: "info", text: "New squad discarded." });
      return;
    }
    const confirmed = window.confirm(`Discard edits to "${saved.name.trim() || squadId}"?`);
    if (!confirmed) return;
    setSquads((current) => current.map((item) => (item.id === squadId ? { ...saved } : item)));
    setStatusMessage({ tone: "info", text: "Squad edits discarded." });
  };

  const deleteSquad = async (squadId: string) => {
    const squad = squads.find((item) => item.id === squadId);
    const saved = savedSquadById.get(squadId);

    // Never persisted — remove locally only.
    if (!saved) {
      const confirmed = window.confirm(
        `Remove unsaved squad "${squad?.name.trim() || squadId}"?`,
      );
      if (!confirmed) return;
      setSquads((current) => current.filter((item) => item.id !== squadId));
      setStatusMessage({ tone: "success", text: "Unsaved squad removed." });
      return;
    }

    const confirmed = window.confirm(
      `Permanently delete squad "${saved.name.trim() || squadId}"?\n\nThis cannot be undone. Users on this squad will move to another squad. Use Hidden + Save to soft-hide instead.`,
    );
    if (!confirmed) return;

    setBusyKey(`squad-delete-${squadId}`);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/user-management?squadId=${encodeURIComponent(squadId)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const error = (await response.json().catch(() => null)) as { error?: string } | null;
        setStatusMessage({ tone: "error", text: error?.error ?? "Failed to delete squad." });
        return;
      }
      notifySquadRegistryUpdated();

      const fallbackSquadId =
        savedRegistry.squads.find((item) => item.id !== squadId && !item.hidden)?.id ??
        savedRegistry.squads.find((item) => item.id !== squadId)?.id ??
        "ventures";
      setSavedRegistry((current) => ({
        ...current,
        squads: current.squads.filter((item) => item.id !== squadId),
        users: current.users.map((item) =>
          item.squadId === squadId ? { ...item, squadId: fallbackSquadId } : item,
        ),
      }));
      setSavedSquads((current) => current.filter((item) => item.id !== squadId));
      setSquads((current) => current.filter((item) => item.id !== squadId));
      setUsers((current) =>
        current.map((item) =>
          item.squadId === squadId ? { ...item, squadId: fallbackSquadId } : item,
        ),
      );
      setStatusMessage({
        tone: "success",
        text: `Squad "${saved.name.trim()}" deleted permanently.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const saveUser = async (draftId: string) => {
    const user = users.find((item) => item.draftId === draftId);
    if (!user) return;
    if (!user.email.trim() || !user.role) {
      setStatusMessage({
        tone: "error",
        text: "User email and role are required before saving.",
      });
      return;
    }
    if (!isUserDirty(user)) return;

    const email = user.email.trim().toLowerCase();
    const duplicate = savedRegistry.users.some(
      (item) => item.email === email && item.email !== user.savedEmail,
    );
    if (duplicate) {
      setStatusMessage({ tone: "error", text: `Another saved user already uses ${email}.` });
      return;
    }

    const confirmed = window.confirm(
      `Save user "${email}"?\n\nOnly this user will be written. Changing role or squad signs them out immediately.`,
    );
    if (!confirmed) return;

    setBusyKey(`user-save-${draftId}`);
    setStatusMessage(null);
    try {
      const payload: UserAccount = {
        email,
        role: user.role,
        squadId: user.squadId,
        title: user.title ?? null,
        plannerAccess: user.plannerAccess !== false,
      };
      let nextUsers: UserAccount[];
      if (user.savedEmail) {
        nextUsers = savedRegistry.users.map((item) =>
          item.email === user.savedEmail ? payload : item,
        );
      } else {
        nextUsers = [...savedRegistry.users, payload];
      }
      const nextSaved: AccessRegistry = { ...savedRegistry, users: nextUsers };
      const jiraNote = await persistRegistry(nextSaved);
      if (jiraNote !== null) {
        setUsers((current) =>
          current.map((item) =>
            item.draftId === draftId
              ? {
                  ...payload,
                  draftId: item.draftId,
                  savedEmail: payload.email,
                  jiraLinked: item.email.trim().toLowerCase() === payload.email ? item.jiraLinked : false,
                  jiraName: item.email.trim().toLowerCase() === payload.email ? item.jiraName ?? null : null,
                }
              : item,
          ),
        );
        setStatusMessage({
          tone: "success",
          text: jiraNote ? `User "${email}" saved. ${jiraNote}` : `User "${email}" saved.`,
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const syncUserFromJira = async (draftId: string) => {
    const user = users.find((item) => item.draftId === draftId);
    const email = user?.email.trim().toLowerCase() ?? "";
    const name = user?.jiraName?.trim() ?? "";
    if (!user || !name) {
      setStatusMessage({
        tone: "error",
        text: "This user has no name to search in Jira. Sync them from People.",
      });
      return;
    }
    if (!activeSquadId) {
      setStatusMessage({ tone: "error", text: "Open a squad before syncing from Jira." });
      return;
    }
    setBusyKey(`user-sync-${draftId}`);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/integrations/jira/assignees/sync-person", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-squad-id": activeSquadId },
        body: JSON.stringify({ name, ...(email.includes("@") ? { email } : {}) }),
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        displayName?: string;
        email?: string | null;
        accessLinked?: boolean;
        jiraSynced?: boolean;
      } | null;
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: body?.error ?? "Could not sync this person from Jira." });
        void load("refresh");
        return;
      }
      const displayName = body?.displayName?.trim() || name;
      setUsers((current) =>
        current.map((item) =>
          item.draftId === draftId
            ? {
                ...item,
                jiraLinked: Boolean(body?.accessLinked),
                jiraName: displayName,
                jiraSynced: body?.jiraSynced === true,
                jiraSyncError: body?.jiraSynced
                  ? null
                  : body?.error || "Jira did not return an email.",
              }
            : item,
        ),
      );
      setStatusMessage({
        tone: body?.jiraSynced ? "success" : "error",
        text: body?.jiraSynced
          ? `Synced ${displayName}. Jira name and email are saved.`
          : body?.error || `Jira did not return an email for ${displayName}.`,
      });
      void load("refresh");
    } finally {
      setBusyKey(null);
    }
  };

  const linkUserJira = async (draftId: string) => {
    const user = users.find((item) => item.draftId === draftId);
    const email = user?.email.trim().toLowerCase() ?? "";
    if (!user || !email.includes("@")) {
      setStatusMessage({ tone: "error", text: "Enter an email before linking Jira." });
      return;
    }
    if (!activeSquadId) {
      setStatusMessage({ tone: "error", text: "Open a squad before linking Jira." });
      return;
    }
    setBusyKey(`user-jira-${draftId}`);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/user-management/jira-link", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-squad-id": activeSquadId },
        body: JSON.stringify({ email, jiraLink: jiraLinks[draftId] ?? "" }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string; displayName?: string } | null;
      if (!response.ok) {
        setStatusMessage({ tone: "error", text: body?.error ?? "Could not link the Jira account." });
        return;
      }
      setUsers((current) =>
        current.map((item) =>
          item.draftId === draftId
            ? {
                ...item,
                jiraLinked: true,
                jiraSynced: true,
                jiraSyncError: null,
                jiraName: body?.displayName?.trim() || item.jiraName,
              }
            : item,
        ),
      );
      setJiraLinks((current) => ({ ...current, [draftId]: "" }));
      window.dispatchEvent(new CustomEvent("people-roster-refresh"));
      setStatusMessage({
        tone: "success",
        text: body?.displayName
          ? `${email} is linked to ${body.displayName}. Jira synced. Sprint Planner access can be turned on.`
          : `${email} is linked to Jira. Jira synced. Sprint Planner access can be turned on.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const discardUser = (draftId: string) => {
    const user = users.find((item) => item.draftId === draftId);
    if (!user) return;

    if (!user.savedEmail) {
      const confirmed = window.confirm("Discard this new user? It was never saved.");
      if (!confirmed) return;
      setUsers((current) => current.filter((item) => item.draftId !== draftId));
      setStatusMessage({ tone: "info", text: "New user discarded." });
      return;
    }

    const saved = savedRegistry.users.find((item) => item.email === user.savedEmail);
    if (!saved) return;
    const confirmed = window.confirm(`Discard edits to "${saved.email}"?`);
    if (!confirmed) return;
    setUsers((current) =>
      current.map((item) =>
        item.draftId === draftId
          ? { ...saved, draftId: item.draftId, savedEmail: saved.email }
          : item,
      ),
    );
    setStatusMessage({ tone: "info", text: "User edits discarded." });
  };

  const deleteUser = async (draftId: string) => {
    const user = users.find((item) => item.draftId === draftId);
    if (!user) return;

    if (!user.savedEmail) {
      const confirmed = window.confirm(
        `Remove unsaved user "${user.email.trim() || "new user"}"?`,
      );
      if (!confirmed) return;
      setUsers((current) => current.filter((item) => item.draftId !== draftId));
      setStatusMessage({ tone: "success", text: "Unsaved user removed." });
      return;
    }

    const confirmed = window.confirm(
      `Delete user "${user.savedEmail}"?\n\nThis applies immediately.`,
    );
    if (!confirmed) return;

    setBusyKey(`user-delete-${draftId}`);
    setStatusMessage(null);
    try {
      const nextSaved: AccessRegistry = {
        ...savedRegistry,
        users: savedRegistry.users.filter((item) => item.email !== user.savedEmail),
      };
      const jiraNote = await persistRegistry(nextSaved);
      if (jiraNote !== null) {
        setUsers((current) => current.filter((item) => item.draftId !== draftId));
        setStatusMessage({
          tone: "success",
          text: jiraNote
            ? `User "${user.savedEmail}" deleted. ${jiraNote}`
            : `User "${user.savedEmail}" deleted.`,
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const rowActions = (
    dirty: boolean,
    busy: boolean,
    onSave: () => void,
    onDiscard: () => void,
    onDelete: () => void,
  ) =>
    canManageUsers ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        className="btn-secondary px-3 py-1.5 text-xs"
        onClick={onDiscard}
        disabled={!dirty || busy}
      >
        Discard
      </button>
      <button
        type="button"
        className="btn-danger px-3 py-1.5 text-xs"
        onClick={onDelete}
        disabled={busy}
      >
        Delete
      </button>
      <button
        type="button"
        className="btn-primary px-3 py-1.5 text-xs"
        onClick={onSave}
        disabled={!dirty || busy}
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
    ) : null;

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

  return (
    <div className={embedded
      ? "flex min-h-0 flex-1 flex-col gap-3 overflow-hidden"
      : "mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 overflow-hidden"}>
      {embedded ? null : (
        <header className="shrink-0">
          <h1 className="section-title">User Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            {canManageUsers
              ? "Save, discard, or delete each squad and user independently."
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
                disabled={busyKey != null}
              />
              <button type="submit" className="btn-primary shrink-0 px-3 py-1.5 text-xs" disabled={busyKey != null}>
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
        <div className="group absolute right-0 top-0">
          <button
            type="button"
            className="btn-primary inline-flex min-w-[7.5rem] items-center justify-center gap-2 px-3 py-1.5 text-xs disabled:opacity-60"
            onClick={() => void load("refresh")}
            disabled={loading || refreshing || busyKey != null}
            aria-busy={refreshing}
            aria-describedby="access-refresh-hint"
          >
            {refreshing ? (
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                aria-hidden
              />
            ) : null}
            {refreshing ? "Loading…" : "Refresh"}
          </button>
          <p
            id="access-refresh-hint"
            className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden w-64 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] leading-snug text-slate-700 shadow-md group-hover:block"
          >
            Reloads squads, users, titles, and the sign-in domain from the server. Unsaved changes on this page are replaced.
          </p>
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
        ) : null}

        {!loading ? (
          <>
        <section className={panelClass}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Squads</h2>
            {canManageUsers ? (
            <button
              type="button"
              className="btn-secondary px-3 py-1.5 text-xs"
              onClick={() => {
                setSquads((current) => [
                  ...current,
                  {
                    id: nextSquadId(current),
                    name: "",
                    emEmail: "",
                    pmEmails: [],
                  },
                ]);
                setStatusMessage({ tone: "info", text: "New squad added — fill details, then Save on that card." });
              }}
            >
              Add squad
            </button>
            ) : null}
          </div>

          <div className="user-mgmt-squad-list">
            {squads.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                No squads yet. Add one to get started.
              </p>
            ) : null}
            {(() => {
              const activeSquads = squads.filter((squad) => !squad.hidden);
              const hiddenSquads = squads.filter((squad) => squad.hidden);
              const renderSquadCard = (squad: DraftSquad) => {
                const dirty = isSquadDirty(squad);
                const filtered = userSquadFilter === squad.id;
                const busy =
                  busyKey === `squad-save-${squad.id}` || busyKey === `squad-delete-${squad.id}`;
                return (
                  <article
                    key={squad.id}
                    id={`user-mgmt-squad-${squad.id}`}
                    className={`user-mgmt-squad-card ${
                      filtered
                        ? "user-mgmt-squad-filtered border-violet-500 ring-2 ring-violet-300"
                        : squad.id === activeSquadId
                          ? "border-blue-400 ring-2 ring-blue-300"
                          : squad.hidden
                            ? "border-slate-400 bg-slate-100"
                            : dirty
                              ? "border-amber-400 ring-1 ring-amber-200"
                              : "border-slate-200"
                    }`}
                  >
                    <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[11px]"
                            aria-hidden
                          >
                            {getSquadIcon(
                              squad.id,
                              visibleSquadIds.length ? visibleSquadIds : squads.map((s) => s.id),
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold leading-tight text-slate-900">
                              {squad.name.trim() || "New squad"}
                            </p>
                            <p className="truncate text-[10px] leading-tight text-slate-500">{squad.id}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                          {filtered ? (
                            <span className="rounded bg-violet-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              Filter
                            </span>
                          ) : null}
                          {squad.id === activeSquadId ? (
                            <span className="rounded bg-blue-600 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              Open
                            </span>
                          ) : null}
                          {squad.hidden ? (
                            <span className="rounded bg-slate-700 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
                              Hidden
                            </span>
                          ) : null}
                          {dirty ? (
                            <span className="rounded bg-amber-100 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-amber-900">
                              Not saved
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="min-w-0 space-y-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Name
                          </span>
                          <input
                            className="field-input px-2 py-1 text-[13px]"
                            placeholder="Squad name"
                            value={squad.name}
                            disabled={!canManageUsers}
                            onChange={(event) => updateSquad(squad.id, { name: event.target.value })}
                          />
                        </label>
                        <label className="min-w-0 space-y-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            EM email
                          </span>
                          <input
                            className="field-input px-2 py-1 text-[13px]"
                            placeholder="em@example.com"
                            value={squad.emEmail}
                            disabled={!canManageUsers}
                            onChange={(event) =>
                              updateSquad(squad.id, { emEmail: event.target.value.toLowerCase() })
                            }
                          />
                        </label>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Squad PMs
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {(squad.pmEmails ?? []).map((email) => (
                            <span
                              key={email}
                              className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                            >
                              <span className="truncate">{email}</span>
                              {canManageUsers ? (
                                <button
                                  type="button"
                                  className="shrink-0 text-slate-400 hover:text-slate-700"
                                  aria-label={`Remove ${email}`}
                                  onClick={() =>
                                    updateSquad(squad.id, {
                                      pmEmails: (squad.pmEmails ?? []).filter((item) => item !== email),
                                    })
                                  }
                                >
                                  ×
                                </button>
                              ) : null}
                            </span>
                          ))}
                        </div>
                        {canManageUsers ? (
                          <form
                            className="flex gap-1"
                            onSubmit={(event) => {
                              event.preventDefault();
                              const form = event.currentTarget;
                              const input = form.elements.namedItem("pmEmail") as HTMLInputElement | null;
                              const next = (input?.value ?? "").trim().toLowerCase();
                              if (!next || !next.includes("@")) {
                                setStatusMessage({
                                  tone: "error",
                                  text: "Enter a valid PM email before adding.",
                                });
                                return;
                              }
                              if ((squad.pmEmails ?? []).includes(next)) {
                                input!.value = "";
                                return;
                              }
                              if ((squad.pmEmails ?? []).length >= 20) {
                                setStatusMessage({
                                  tone: "error",
                                  text: "A squad can have at most 20 PM emails.",
                                });
                                return;
                              }
                              updateSquad(squad.id, {
                                pmEmails: [...(squad.pmEmails ?? []), next],
                              });
                              input!.value = "";
                            }}
                          >
                            <input
                              name="pmEmail"
                              type="email"
                              className="field-input min-w-0 flex-1 px-2 py-1 text-[13px]"
                              placeholder="pm@example.com"
                              disabled={!canManageUsers}
                            />
                            <button type="submit" className="btn-secondary shrink-0 px-2 py-1 text-[11px]">
                              Add
                            </button>
                          </form>
                        ) : null}
                        {(squad.pmEmails ?? []).length === 0 ? (
                          <p className="text-[10px] text-amber-700">At least one PM email is required.</p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[12px] text-slate-800">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 rounded border-slate-300"
                            checked={Boolean(squad.hidden)}
                            disabled={!canManageUsers}
                            onChange={(event) => updateSquad(squad.id, { hidden: event.target.checked })}
                          />
                          <span className="font-medium">Hidden</span>
                        </label>
                        {rowActions(
                          dirty,
                          busy,
                          () => void saveSquad(squad.id),
                          () => discardSquad(squad.id),
                          () => void deleteSquad(squad.id),
                        )}
                      </div>
                    </div>
                  </article>
                );
              };

              return (
                <>
                  {activeSquads.length > 0 ? (
                    <div className="user-mgmt-squad-group">
                      <p className="user-mgmt-squad-group-title">Active ({activeSquads.length})</p>
                      {activeSquads.map(renderSquadCard)}
                    </div>
                  ) : null}
                  {hiddenSquads.length > 0 ? (
                    <div className="user-mgmt-squad-group">
                      <p className="user-mgmt-squad-group-title">
                        Hidden ({hiddenSquads.length})
                      </p>
                      {hiddenSquads.map(renderSquadCard)}
                    </div>
                  ) : null}
                </>
              );
            })()}
          </div>
        </section>

        <section className={panelClass}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Users</h2>
            <div className="flex flex-wrap items-center gap-2">
              {showUserSquadFilter ? (
                <label className="flex min-w-[11rem] items-center gap-2">
                  <span className="text-sm font-medium text-slate-800">Filter</span>
                  <div className="squad-select-shell min-w-0 flex-1">
                    <select
                      className="squad-select py-1 text-[13px]"
                      value={userSquadFilter}
                      aria-label="Filter users"
                      onChange={(event) =>
                        setUserSquadFilter((event.target.value || "all") as UserSquadFilter)
                      }
                    >
                      <option value="all">{canManageUsers ? "All squads" : "My squads"}</option>
                      {canManageUsers ? <option value={SUPER_ADMIN_USER_FILTER}>Super admins</option> : null}
                      {squads
                        .filter((squad) => !squad.hidden || squad.id === userSquadFilter)
                        .map((squad) => (
                          <option key={squad.id} value={squad.id}>
                            {squadLabelById.get(squad.id) ?? squad.id}
                            {squad.hidden ? " (hidden)" : ""}
                          </option>
                        ))}
                    </select>
                  </div>
                </label>
              ) : null}
              {canManageUsers ? (
            <button
              type="button"
              className="btn-secondary px-3 py-1.5 text-xs"
              onClick={() => {
                const draftId = newDraftId();
                setUsers((current) => [
                  ...current,
                  {
                    draftId,
                    savedEmail: null,
                    email: "",
                    role: userSquadFilter === SUPER_ADMIN_USER_FILTER ? "super_admin" : "reviewer",
                    title: null,
                    plannerAccess: true,
                    jiraLinked: false,
                    squadId:
                      userSquadFilter === "all" || userSquadFilter === SUPER_ADMIN_USER_FILTER
                        ? null
                        : userSquadFilter,
                  },
                ]);
                setFocusDraftId(draftId);
                setStatusMessage({ tone: "info", text: "New user added — fill details, then Save on that card." });
              }}
            >
              Add user
            </button>
            ) : null}
            </div>
          </div>

          <div className="user-mgmt-user-list">
            {displayedUsers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                {users.length === 0
                  ? "No users yet. Add someone to assign a role and squad."
                  : userSquadFilter === SUPER_ADMIN_USER_FILTER
                    ? "No super admins."
                    : "No users in this squad."}
              </p>
            ) : null}
            {displayedUsers.map((user) => {
              const dirty = isUserDirty(user);
              const busy = busyKey === `user-save-${user.draftId}` || busyKey === `user-delete-${user.draftId}`;
              return (
                <article
                  key={user.draftId}
                  id={`user-mgmt-user-${user.draftId}`}
                  className={`user-mgmt-user-card ${
                    dirty ? "border-amber-400 ring-1 ring-amber-200" : "border-slate-200"
                  }`}
                >
                  <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-[13px] font-semibold leading-tight text-slate-900">
                        {user.jiraName?.trim() || user.email.trim() || "New user"}
                      </p>
                      <p className="flex min-w-0 flex-wrap items-center gap-1 text-[11px] text-slate-600">
                        <span>{user.title || "No title"}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {user.squadId
                            ? squadLabelById.get(user.squadId) ?? user.squadId
                            : user.role === "super_admin"
                              ? "All squads"
                              : "No squad"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{user.tracked ? "Tracked" : "Not tracked"}</span>
                      </p>
                      {dirty ? (
                        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-amber-900">
                          Not saved
                        </span>
                      ) : null}
                    </div>

                    <label className="min-w-0 space-y-0.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Email
                      </span>
                      <input
                        className="field-input px-2 py-1 text-[13px]"
                        placeholder="name@example.com"
                        value={user.email}
                        disabled={!canManageUsers}
                        onChange={(event) =>
                          updateUser(user.draftId, { email: event.target.value.toLowerCase() })
                        }
                      />
                    </label>

                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="min-w-0 space-y-0.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Role
                        </span>
                        <ChoiceMenu
                          ariaLabel={`Role for ${user.email || "new user"}`}
                          value={user.role}
                          disabled={!canManageUsers}
                          options={roleOptions}
                          onChange={(role) =>
                            updateUser(user.draftId, {
                              role: role as UserAccount["role"],
                            })
                          }
                        />
                      </label>
                      <label className="min-w-0 space-y-0.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Title
                        </span>
                        <ChoiceMenu
                          ariaLabel={`Title for ${user.email || "new user"}`}
                          value={user.title ?? ""}
                          placeholder="No title"
                          disabled={!canManageUsers}
                          options={[
                            { value: "", label: "No title" },
                            ...PERSON_TITLES.map((title) => ({ value: title, label: title })),
                          ]}
                          onChange={(title) => updateUser(user.draftId, { title: personTitleOrNull(title) })}
                        />
                      </label>
                      <div className="min-w-0 space-y-0.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Squad
                        </span>
                        <div className="squad-select-shell">
                          <select
                            className="squad-select py-1 text-[13px]"
                            value={user.role === "super_admin" ? "" : user.squadId ?? ""}
                            disabled={!canManageUsers || user.role === "super_admin"}
                            onChange={(event) =>
                              updateUser(user.draftId, { squadId: event.target.value || null })
                            }
                          >
                            <option value="">{user.role === "super_admin" ? "All squads" : "Select squad"}</option>
                            {user.role === "super_admin"
                              ? null
                              : squads
                              .filter((squad) => !squad.hidden || squad.id === user.squadId)
                              .map((squad) => (
                                <option key={squad.id} value={squad.id}>
                                  {getSquadIcon(
                                    squad.id,
                                    visibleSquadIds.length ? visibleSquadIds : squads.map((s) => s.id),
                                  )}{" "}
                                  {squadLabelById.get(squad.id) ?? squad.id}
                                  {squad.hidden ? " (hidden)" : ""}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-800">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-slate-300"
                        checked={user.plannerAccess !== false}
                        disabled={!canManageUsers}
                        onChange={(event) => void savePlannerAccess(user.draftId, event.target.checked)}
                      />
                      Sprint Planner access
                    </label>
                    {canManageUsers ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1">
                          <input
                            className="field-input min-w-0 flex-1 px-2 py-1 text-[12px]"
                            placeholder="Jira profile link or account id"
                            value={jiraLinks[user.draftId] ?? ""}
                            disabled={busy}
                            onChange={(event) =>
                              setJiraLinks((current) => ({ ...current, [user.draftId]: event.target.value }))
                            }
                          />
                          {user.jiraSynced ? (
                            <span className="people-jira-synced shrink-0" title="Jira name and email saved">
                              Jira synced
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="people-jira-needs shrink-0"
                              disabled={busy || busyKey === `user-sync-${user.draftId}` || !user.jiraName?.trim()}
                              title={
                                user.jiraSyncError?.trim() ||
                                (user.jiraName?.trim()
                                  ? `Look up ${user.jiraName.trim()} in Jira and save the name and email.`
                                  : "This user has no name to search in Jira. Sync them from People.")
                              }
                              onClick={() => void syncUserFromJira(user.draftId)}
                            >
                              {busyKey === `user-sync-${user.draftId}` ? "…" : "Needs sync"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-secondary shrink-0 px-2 py-1 text-[11px] disabled:opacity-60"
                            disabled={busy || !user.email.trim().includes("@")}
                            onClick={() => void linkUserJira(user.draftId)}
                          >
                            {busyKey === `user-jira-${user.draftId}` ? "Linking…" : "Link Jira"}
                          </button>
                        </div>
                        <p className={`text-[10px] ${user.jiraSynced ? "text-emerald-700" : "text-amber-700"}`}>
                          {user.jiraSynced
                            ? "Jira name and email are saved."
                            : user.jiraSyncError?.trim() ||
                              (user.jiraName?.trim()
                                ? "Needs sync. Look this person up in Jira to save the name and email."
                                : "Needs sync. Sync them from People by name, or paste a profile link.")}
                        </p>
                      </div>
                    ) : null}
                    <div className="flex justify-end">
                      {rowActions(
                        dirty,
                        busy,
                        () => void saveUser(user.draftId),
                        () => discardUser(user.draftId),
                        () => void deleteUser(user.draftId),
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

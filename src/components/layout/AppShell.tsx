"use client";

/** App frame: sidebar with squad picker, navigation and user panel. */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { signOutAndClearJiraToken } from "@/lib/authz/signOutClient";
import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { AppearanceToggle } from "@/components/config/AppearanceToggle";
import { PeopleScheduleSync } from "@/components/capacity/PeopleScheduleSync";
import { SquadSwitchDialog, SquadSwitchLoading } from "@/components/layout/SquadSwitchDialog";
import { getSquadIcon } from "@/lib/ui/squadIcon";
import { flushPlannerStateToServer, loadSquadBoard, reloadPlannerFromServer } from "@/lib/planner/flushPlannerState";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import { usePlannerSaveStore } from "@/store/usePlannerSaveStore";
import { usePlannerStore } from "@/store/usePlannerStore";
import { FloatingToast, ToastHost } from "@/components/layout/FloatingToast";
import { AppDialogHost } from "@/components/layout/AppDialogHost";
import { showConfirm } from "@/lib/ui/appDialog";
import {
  getActiveSquadSection,
  getActiveSquadSectionServer,
  openSquadSection,
  SQUAD_SECTIONS,
  squadSectionHref,
  subscribeSquadSection,
  type SquadSectionId,
} from "@/lib/ui/squadSection";

const tabs = [
  { href: "/", label: "Dashboard", icon: "📊" },
  { href: "/capacity", label: "Capacity", icon: "🔋" },
  { href: "/timeline", label: "Timeline", icon: "📅" },
  { href: "/history", label: "History", icon: "🗂️" },
  { href: "/delivery", label: "Delivery", icon: "📦" },
  { href: "/docs", label: "Help", icon: "📖" },
  { href: "/squad", label: "Squad", icon: "⚙️" },
];

function PlannerSaveStatusChip() {
  const status = usePlannerSaveStore((state) => state.status);
  const message = usePlannerSaveStore((state) => state.message);
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const [isReloading, setIsReloading] = useState(false);
  if (status === "idle" || !message) {
    return null;
  }

  const reloadSavedPlanner = async () => {
    const confirmed = await showConfirm({
      title: "Load the saved planner?",
      message: "Changes on this screen that were not saved will be replaced. Jira data can be pulled again.",
      confirmLabel: "Load saved planner",
    });
    if (!confirmed) return;
    setIsReloading(true);
    const loaded = await reloadPlannerFromServer(activeSquadId);
    setIsReloading(false);
    if (loaded) {
      usePlannerSaveStore.getState().clear();
    } else {
      usePlannerSaveStore.getState().markError("Could not load the saved planner");
    }
  };

  return (
    <FloatingToast>
      <div
        className={`planner-save-chip planner-save-chip-${status === "conflict" ? "error" : status}`}
        role="status"
        aria-live="polite"
        aria-busy={status === "saving" || isReloading}
      >
        {status === "saving" || isReloading ? (
          <span className="planner-save-chip-spinner" aria-hidden />
        ) : null}
        <span>{message}</span>
        {status === "conflict" ? (
          <button
            type="button"
            className="planner-save-chip-action"
            disabled={isReloading}
            title="Someone saved this planner after you opened it. Load their saved copy."
            onClick={() => void reloadSavedPlanner()}
          >
            Reload
          </button>
        ) : null}
      </div>
    </FloatingToast>
  );
}

/** Sidebar and main area around each page. The sign-in page gets no sidebar. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const onSquadPage = pathname === "/squad";
  const [squadDropsOpen, setSquadDropsOpen] = useState(onSquadPage);
  const [seenSquadPage, setSeenSquadPage] = useState(onSquadPage);
  if (seenSquadPage !== onSquadPage) {
    setSeenSquadPage(onSquadPage);
    setSquadDropsOpen(onSquadPage);
  }
  const squadSection = useSyncExternalStore(subscribeSquadSection, getActiveSquadSection, getActiveSquadSectionServer);
  const theme = "ocean";
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const setActiveSquadId = usePlannerStore((state) => state.setActiveSquadId);
  const [squadIds, setSquadIds] = useState<string[]>([]);
  const [squadNamesById, setSquadNamesById] = useState<Record<string, string>>({});
  const [squadIconsById, setSquadIconsById] = useState<Record<string, string | null>>({});
  const [pendingSquadId, setPendingSquadId] = useState<string | null>(null);
  const [switchingSquad, setSwitchingSquad] = useState(false);
  const email = session?.user?.email ?? "";
  const role = session?.user?.role;
  const sessionEnded = Boolean(session?.error === "SessionRevoked" || (email && !role));
  const capabilities = useMemo(
    () => sessionCapabilities(session, activeSquadId),
    [session, activeSquadId],
  );
  const canManageUsers = capabilities?.canManageUsers ?? false;
  const canAccessOpsTabs = capabilities?.canAccessOpsTabs ?? false;
  const canAccessDelivery = capabilities?.canAccessDelivery ?? false;
  const navTabs = useMemo(
    () => [
      ...tabs.filter((tab) => {
        if (tab.href === "/docs") return true;
        if (tab.href === "/squad") return canAccessOpsTabs;
        if (tab.href === "/delivery") return canAccessDelivery;
        return true;
      }),
    ],
    [canAccessOpsTabs, canAccessDelivery],
  );
  const initial = email.trim().charAt(0).toUpperCase() || "?";

  const contextualRoleLabel = useMemo(() => {
    if (sessionEnded) return "Signing out…";
    if (!role) return null;
    if (role === "super_admin") return "Super Admin";
    const sid = activeSquadId ?? session?.user?.squadId ?? "";
    const sr = sid ? session?.user?.squadRoles?.[sid] : undefined;
    if (sr === "em") return "Engineering Manager";
    if (sr === "editor") return "Editor";
    if (sr === "reviewer") return "Viewer";
    if (role === "em") return "Engineering Manager";
    if (role === "editor") return "Editor";
    if (role === "reviewer") return "Viewer";
    return null;
  }, [role, sessionEnded, activeSquadId, session?.user?.squadId, session?.user?.squadRoles]);

  useEffect(() => {
    const applySquads = (squads: Array<{ id: string; name: string; icon?: string | null }>) => {
      const nextIds = squads.map((item) => item.id);
      const nextNames = Object.fromEntries(squads.map((item) => [item.id, item.name || item.id]));
      setSquadIds(nextIds);
      setSquadNamesById(nextNames);
      setSquadIconsById(Object.fromEntries(squads.map((item) => [item.id, item.icon ?? null])));
    };
    const loadSquads = async () => {
      const response = await fetch("/api/squads", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { squads?: { id: string; name: string; icon?: string | null }[] };
      applySquads(data.squads ?? []);
    };
    const onRegistryUpdated = () => {
      void loadSquads();
    };
    void loadSquads();
    window.addEventListener("squad-registry-updated", onRegistryUpdated as EventListener);
    return () => {
      window.removeEventListener("squad-registry-updated", onRegistryUpdated as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!canManageUsers || squadIds.length === 0) return;
    // A saved squad that is no longer in Access would now be refused (403), so pick a known one instead.
    if (activeSquadId && squadIds.includes(activeSquadId)) return;
    const sessionSquad = session?.user?.squadId ?? "";
    const next = squadIds.includes(sessionSquad) ? sessionSquad : squadIds[0];
    if (next) setActiveSquadId(next);
  }, [canManageUsers, activeSquadId, squadIds, session?.user?.squadId, setActiveSquadId]);

  const activeSquadLabel =
    (activeSquadId && squadNamesById[activeSquadId]) ||
    (session?.user?.squadId && squadNamesById[session.user.squadId]) ||
    activeSquadId ||
    session?.user?.squadId ||
    "Squad";
  const pendingSquadLabel =
    (pendingSquadId && squadNamesById[pendingSquadId]) || pendingSquadId || "Squad";

  const requestSquadSwitch = (nextSquadId: string) => {
    if (!nextSquadId || nextSquadId === activeSquadId) return;
    if (useJiraSyncStore.getState().active) {
      usePlannerSaveStore.getState().markError("Wait until the Jira action finishes before switching squads");
      return;
    }
    setPendingSquadId(nextSquadId);
  };

  const confirmSquadSwitch = async (confirmed: boolean) => {
    if (!confirmed) {
      if (!switchingSquad) setPendingSquadId(null);
      return;
    }
    if (!pendingSquadId || !activeSquadId || switchingSquad) return;
    if (useJiraSyncStore.getState().active) {
      usePlannerSaveStore.getState().markError("Wait until the Jira action finishes before switching squads");
      setPendingSquadId(null);
      return;
    }
    setSwitchingSquad(true);
    useJiraSyncStore.getState().clearSummary();
    window.dispatchEvent(new Event("squad-switch-started"));
    const planner = usePlannerStore.getState();
    const boardBelongsHere = planner.boardSquadId != null && planner.boardSquadId === activeSquadId;
    if (boardBelongsHere && planner.lastLocalMutationAt) {
      const saveStore = usePlannerSaveStore.getState();
      saveStore.markSaving();
      const result = await flushPlannerStateToServer(activeSquadId);
      if (useJiraSyncStore.getState().active) {
        saveStore.clear();
        setSwitchingSquad(false);
        setPendingSquadId(null);
        return;
      }
      if (result === "conflict") {
        saveStore.markConflict();
        setSwitchingSquad(false);
        setPendingSquadId(null);
        return;
      }
      if (result === "failed") {
        saveStore.markError("Could not save planner");
        setSwitchingSquad(false);
        setPendingSquadId(null);
        return;
      }
      saveStore.markSaved();
    } else if (usePlannerSaveStore.getState().status === "error") {
      usePlannerSaveStore.getState().clear();
    }
    const loaded = await loadSquadBoard(pendingSquadId);
    if (loaded.status === "failed") {
      usePlannerSaveStore.getState().markError("Could not open that squad");
      setSwitchingSquad(false);
      setPendingSquadId(null);
      return;
    }
    usePlannerStore.getState().openSquadBoard(pendingSquadId, loaded.status === "ready" ? loaded.snapshot : null);
    setPendingSquadId(null);
    setSwitchingSquad(false);
  };

  if (pathname === "/sign-in") {
    return (
      <div className="h-full min-h-0 overflow-auto">
        <ToastHost />
        {children}
        <AppDialogHost />
      </div>
    );
  }

  return (
    <>
    <div className={`app-shell theme-${theme}`}>
      <ToastHost />
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <h1 className="sidebar-title">Sprint Planner</h1>
          <p className="sidebar-subtitle">Parallel FE/BE/QC scheduling</p>
        </div>
        <PlannerSaveStatusChip />
        {email && role && activeSquadId ? <PeopleScheduleSync /> : null}
        <nav className="sidebar-nav">
          {canManageUsers ? (
            <div className="sidebar-squad">
              <label className="sidebar-squad-label">Squad</label>
              <div className="squad-select-shell">
                <select
                  className="squad-select squad-select-dark w-full"
                  value={activeSquadId ?? squadIds[0] ?? ""}
                  onChange={(event) => requestSquadSwitch(event.target.value)}
                  disabled={switchingSquad}
                  title="Super admin: choose the squad"
                >
                  {squadIds.map((id) => (
                    <option key={id} value={id}>
                      {getSquadIcon(id, squadIconsById)} {squadNamesById[id] || id}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="sidebar-squad-static">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-300">Your squad</span>
              <p className="mt-0.5 truncate text-[13px] font-semibold text-white">{activeSquadLabel}</p>
            </div>
          )}
          {[...navTabs].map((tab) => {
            const active = pathname === tab.href;
            if (tab.href === "/squad") {
              const openSection = (section: SquadSectionId) => {
                if (pathname === "/squad") {
                  openSquadSection(section);
                  return;
                }
                router.push(squadSectionHref(section));
              };
              const squadSections = SQUAD_SECTIONS.filter((section) => section.id !== "access" || canManageUsers);
              return (
                <div
                  key={tab.href}
                  className="sidebar-squad-branch flex flex-col"
                  data-open={squadDropsOpen ? "true" : "false"}
                >
                  {/* Opening the list only shows the sections; nothing opens until one is chosen. */}
                  <button
                    type="button"
                    className={`sidebar-nav-link sidebar-squad-parent min-w-0 transition ${
                      active ? "sidebar-link-active" : "sidebar-link"
                    }`}
                    aria-expanded={squadDropsOpen}
                    onClick={() => setSquadDropsOpen((open) => !open)}
                  >
                    <span className="sidebar-nav-icon" aria-hidden>
                      {tab.icon}
                    </span>
                    <span className="truncate">{tab.label}</span>
                    <span className={`sidebar-squad-chevron${squadDropsOpen ? " is-open" : ""}`} aria-hidden />
                  </button>
                  <div
                    className="sidebar-squad-drops"
                    data-open={squadDropsOpen ? "true" : "false"}
                    aria-hidden={squadDropsOpen ? undefined : true}
                  >
                    <div className="sidebar-squad-drops-inner">
                      {squadSections.map((section) => (
                        <button
                          key={section.id}
                          type="button"
                          className={`sidebar-nav-link sidebar-squad-drop ${
                            active && squadSection === section.id ? "sidebar-link-active" : "sidebar-link"
                          }`}
                          style={{ "--squad-accent": section.accent } as CSSProperties}
                          tabIndex={squadDropsOpen ? 0 : -1}
                          onClick={() => openSection(section.id)}
                        >
                          <span className="sidebar-squad-drop-icon" aria-hidden>
                            {section.icon}
                          </span>
                          <span className="truncate">{section.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            }
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`sidebar-nav-link min-w-0 transition ${
                  active ? "sidebar-link-active" : "sidebar-link"
                }`}
              >
                <span className="sidebar-nav-icon" aria-hidden>
                  {tab.icon}
                </span>
                <span className="truncate">{tab.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-footer">
        <AppearanceToggle />
        <div className="sidebar-user-panel">
          <div className="sidebar-user-row">
            <div
              className="sidebar-avatar flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
              aria-hidden
            >
              {initial}
            </div>
            <div className="sidebar-user-copy">
              <p className="sidebar-user-email" title={email}>
                {email || "Signed in"}
              </p>
              {contextualRoleLabel ? <p className="sidebar-user-meta">{contextualRoleLabel}</p> : null}
            </div>
          </div>
          <button
            type="button"
            className="sidebar-signout"
            title="Sign out and clear your Jira token from this browser"
            onClick={() => void signOutAndClearJiraToken("/sign-in")}
          >
            Sign out
          </button>
        </div>
        </div>
      </aside>
      <div className="app-main">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
    {pendingSquadId && !switchingSquad ? (
      <SquadSwitchDialog
        fromName={activeSquadLabel}
        toName={pendingSquadLabel}
        busy={false}
        onChoose={(confirmed) => void confirmSquadSwitch(confirmed)}
      />
    ) : null}
    {switchingSquad ? <SquadSwitchLoading toName={pendingSquadLabel} /> : null}
    <AppDialogHost />
    </>
  );
}

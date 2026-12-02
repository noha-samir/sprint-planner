"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { signOutAndClearJiraToken } from "@/lib/authz/signOutClient";
import { useSession } from "next-auth/react";
import { sessionCapabilities } from "@/lib/access/control";
import { AppearanceToggle } from "@/components/config/AppearanceToggle";
import { getSquadIcon } from "@/lib/ui/squadIcon";
import { reloadPlannerFromServer } from "@/lib/planner/flushPlannerState";
import { usePlannerSaveStore } from "@/store/usePlannerSaveStore";
import { usePlannerStore } from "@/store/usePlannerStore";

const tabs = [
  { href: "/", label: "Dashboard", icon: "📊" },
  { href: "/timeline", label: "Timeline", icon: "🕒" },
  { href: "/history", label: "History", icon: "🗂️" },
  { href: "/delivery", label: "Delivery", icon: "📦" },
  { href: "/resources", label: "People & Jira", icon: "👥" },
  { href: "/config", label: "Sprint Settings", icon: "⚙️" },
  { href: "/docs", label: "Help", icon: "📖" },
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
    if (
      !window.confirm(
        "Load the saved planner? Changes on this screen that were not saved will be replaced. Jira data can be pulled again.",
      )
    ) {
      return;
    }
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
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const theme = "ocean";
  const { data: session } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const setActiveSquadId = usePlannerStore((state) => state.setActiveSquadId);
  const [squadIds, setSquadIds] = useState<string[]>([]);
  const [squadNamesById, setSquadNamesById] = useState<Record<string, string>>({});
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
  const canViewUserManagement = capabilities?.canViewUserManagement ?? false;
  const navTabs = useMemo(
    () => [
      ...tabs.filter((tab) => {
        if (tab.href === "/docs") return true;
        if (tab.href === "/config" || tab.href === "/resources") return canAccessOpsTabs;
        if (tab.href === "/delivery") return canAccessDelivery;
        return true;
      }),
      ...(canViewUserManagement
        ? [{ href: "/user-management", label: "User Management", icon: "🔐" }]
        : []),
    ],
    [canViewUserManagement, canAccessOpsTabs, canAccessDelivery],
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
    const applySquads = (squads: Array<{ id: string; name: string }>) => {
      const nextIds = squads.map((item) => item.id);
      const nextNames = Object.fromEntries(squads.map((item) => [item.id, item.name || item.id]));
      setSquadIds(nextIds);
      setSquadNamesById(nextNames);
    };
    const loadSquads = async () => {
      const response = await fetch("/api/squads", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { squads?: { id: string; name: string }[] };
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

  const activeSquadLabel =
    (activeSquadId && squadNamesById[activeSquadId]) ||
    (session?.user?.squadId && squadNamesById[session.user.squadId]) ||
    activeSquadId ||
    session?.user?.squadId ||
    "Squad";

  if (pathname === "/sign-in") {
    return <div className="h-full min-h-0 overflow-auto">{children}</div>;
  }

  return (
    <div className={`app-shell theme-${theme}`}>
      <aside className="app-sidebar flex h-full min-h-0 flex-col">
        <div className="mb-2 shrink-0">
          <h1 className="sidebar-title text-base font-bold leading-tight">Sprint Planner</h1>
          <p className="sidebar-subtitle mt-0.5 text-[12px] leading-tight">Parallel FE/BE/QC scheduling</p>
        </div>
        <div className="mb-1 shrink-0">
          <PlannerSaveStatusChip />
        </div>
        <nav className="shrink-0 space-y-0.5 overflow-visible pb-1">
          {[...navTabs].map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`block min-w-0 rounded-lg px-2.5 py-1 text-[13px] font-medium leading-tight transition ${
                  active ? "sidebar-link-active shadow-sm" : "sidebar-link"
                }`}
              >
                <span className="mr-1.5">{tab.icon}</span>
                {tab.label}
              </Link>
            );
          })}
          {canManageUsers ? (
            <div className="mt-2 rounded-lg border border-white/20 bg-white/10 p-2">
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-200">
                Squad
              </label>
              <div className="squad-select-shell">
                <select
                  className="squad-select squad-select-dark w-full text-xs"
                  value={activeSquadId ?? squadIds[0] ?? ""}
                  onChange={(event) => setActiveSquadId(event.target.value || null)}
                  title="Super admin: choose the squad"
                >
                  {squadIds.map((id) => (
                    <option key={id} value={id}>
                      {getSquadIcon(id, squadIds)} {squadNamesById[id] || id}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="mt-2 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-center text-[11px] font-medium text-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-300">Your squad</span>
              <p className="mt-0.5 text-xs text-white">{activeSquadLabel}</p>
            </div>
          )}
        </nav>
        <div className="mt-auto flex w-full shrink-0 flex-col gap-1 pt-2">
        <AppearanceToggle />
        <div className="sidebar-user-panel shrink-0">
          <div className="flex w-full min-w-0 flex-col items-center gap-1 text-center">
            <div
              className="sidebar-avatar flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-md ring-2 ring-white/25"
              aria-hidden
            >
              {initial}
            </div>
            <p
              className="w-full min-w-0 break-words px-0.5 text-[12px] font-medium leading-snug"
              style={{ color: "var(--sidebar-text)", wordBreak: "break-word" }}
              title={email}
            >
              {email || "Signed in"}
            </p>
            <p
              className="w-full min-w-0 px-0.5 text-[11px] font-medium leading-snug text-slate-300/95"
              title={activeSquadLabel}
            >
              {activeSquadLabel}
            </p>
            {contextualRoleLabel ? (
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  capabilities?.canWrite
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-100"
                    : "border-white/20 bg-white/10 text-slate-200"
                }`}
              >
                {contextualRoleLabel}
              </span>
            ) : null}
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
  );
}

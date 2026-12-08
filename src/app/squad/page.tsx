"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ConfigForm } from "@/components/config/ConfigForm";
import { JiraConnectionFields } from "@/components/resources/JiraConnectionFields";
import { ResourceTable } from "@/components/resources/ResourceTable";
import UserManagementPage from "@/components/access/UserManagementPage";
import { sessionCapabilities } from "@/lib/access/control";
import { setActiveSquadSection, squadSectionHref, type SquadSectionId } from "@/lib/ui/squadSection";
import { usePlannerStore } from "@/store/usePlannerStore";

const tabs: Array<{ id: SquadSectionId; label: string; description: string }> = [
  { id: "people", label: "People", description: "Squad members grouped by the titles stored in Access. Borrowed people are listed under Other squads." },
  { id: "vacation", label: "Vacations", description: "Days off for the squad that is open. Adding days off uses the same vacation dialog as People." },
  { id: "sprint", label: "Sprint", description: "This sprint’s window and the fields that set its start, hours, and holiday dates." },
  { id: "jira", label: "Jira fields", description: "Site, project, and field ids for the squad that is open." },
  { id: "access", label: "Access management", description: "Who can sign in, their title, squad, and role." },
];

function sectionFromQuery(requested: string | null, canManageUsers: boolean): SquadSectionId {
  const match = tabs.find((tab) => tab.id === requested);
  if (!match || (match.id === "access" && !canManageUsers)) return "people";
  return match.id;
}

function SquadPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const caps = sessionCapabilities(session, activeSquadId);
  const canOpen = Boolean(caps?.canAccessOpsTabs);
  const canManageUsers = Boolean(caps?.canManageUsers);
  const [current, setCurrent] = useState<SquadSectionId>(() => sectionFromQuery(searchParams.get("tab"), canManageUsers));
  const [opened, setOpened] = useState<Set<SquadSectionId>>(() => new Set([current]));
  const visibleTabs = tabs.filter((tab) => tab.id !== "access" || canManageUsers);

  useEffect(() => {
    if (status === "loading") return;
    if (!canOpen) router.replace("/");
  }, [canOpen, router, status]);

  useEffect(() => {
    setActiveSquadSection(current);
  }, [current]);

  useEffect(() => {
    const onSection = (event: Event) => {
      const section = (event as CustomEvent<SquadSectionId>).detail;
      if (!tabs.some((tab) => tab.id === section)) return;
      if (section === "access" && !canManageUsers) return;
      setCurrent(section);
      setOpened((previous) => {
        if (previous.has(section)) return previous;
        const next = new Set(previous);
        next.add(section);
        return next;
      });
      window.history.replaceState(null, "", squadSectionHref(section));
    };
    window.addEventListener("squad-section", onSection);
    return () => window.removeEventListener("squad-section", onSection);
  }, [canManageUsers]);

  if (status === "loading" || !canOpen) {
    return (
      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 items-center justify-center">
        <p className="text-sm text-slate-500">Loading…</p>
      </main>
    );
  }

  const squadHeaders: Record<string, string> = activeSquadId ? { "x-squad-id": activeSquadId } : {};

  const currentTab = visibleTabs.find((tab) => tab.id === current) ?? visibleTabs[0];

  return (
    <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-4 overflow-hidden">
      <div className="shrink-0">
        <h1 className="section-title">{currentTab.label}</h1>
        <p className="mt-1 text-sm text-slate-500">{currentTab.description}</p>
      </div>
      <section className="page-card flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className={current === "people" || current === "vacation" ? "flex min-h-0 flex-1 flex-col overflow-hidden p-4 md:p-5" : "hidden"}>
          <ResourceTable view={current === "vacation" ? "vacation" : "people"} />
        </div>
        <div className={current === "sprint" ? "min-h-0 flex-1 overflow-y-auto p-4 md:p-5" : "hidden"}>
          {opened.has("sprint") ? <ConfigForm /> : null}
        </div>
        <div className={current === "jira" ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "hidden"}>
          {opened.has("jira") ? (
            <JiraConnectionFields squadHeaders={squadHeaders} readOnly={!canManageUsers} plain />
          ) : null}
        </div>
        {canManageUsers ? (
          <div className={current === "access" ? "flex min-h-0 flex-1 flex-col overflow-hidden p-4 md:p-5" : "hidden"}>
            {opened.has("access") ? <UserManagementPage embedded /> : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}

export default function SquadPageRoute() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-0 w-full flex-1 items-center justify-center">
          <p className="text-sm text-slate-500">Loading…</p>
        </main>
      }
    >
      <SquadPage />
    </Suspense>
  );
}

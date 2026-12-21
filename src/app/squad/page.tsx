"use client";

/** Squad page with tabs for people, vacation, sprint settings, Jira and access. */
import { Suspense, useEffect, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ConfigForm } from "@/components/config/ConfigForm";
import { JiraConnectionFields } from "@/components/resources/JiraConnectionFields";
import { MyPeoplePage } from "@/components/resources/MyPeoplePage";
import { ResourceTable } from "@/components/resources/ResourceTable";
import UserManagementPage from "@/components/access/UserManagementPage";
import { sessionCapabilities } from "@/lib/access/control";
import { SQUAD_SECTIONS, setActiveSquadSection, squadSectionHref, type SquadSectionId } from "@/lib/ui/squadSection";
import { usePlannerStore } from "@/store/usePlannerStore";

const SECTION_DESCRIPTIONS: Record<SquadSectionId, string> = {
  people: "Squad members by title. Titles and squads are managed in Access Control. Borrowed people are listed at the bottom.",
  vacation: "Days off for the squad that is open. Adding days off uses the same vacation dialog as My People.",
  sprint: "This squad’s sprint and the settings every squad shares, in sections. Open a section to see or change it.",
  jira: "Site, project, and field ids for the squad that is open.",
  access: "Add or remove people, set titles and squads, and create squads.",
};

const tabs = SQUAD_SECTIONS.map((section) => ({
  id: section.id,
  label: section.label,
  accent: section.accent,
  description: SECTION_DESCRIPTIONS[section.id],
}));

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
      <div className="squad-accent-head shrink-0" style={{ "--squad-accent": currentTab.accent } as CSSProperties}>
        <h1 className="section-title">{currentTab.label}</h1>
        <p className="mt-1 text-sm text-slate-600">{currentTab.description}</p>
      </div>
      <section
        className="page-card squad-accent-panel flex min-h-0 flex-1 flex-col overflow-hidden"
        style={{ "--squad-accent": currentTab.accent } as CSSProperties}
      >
        <div className={current === "people" ? "flex min-h-0 flex-1 flex-col overflow-hidden p-4 md:p-5" : "hidden"}>
          <MyPeoplePage />
        </div>
        <div className={current === "vacation" ? "flex min-h-0 flex-1 flex-col overflow-hidden p-4 md:p-5" : "hidden"}>
          {opened.has("vacation") ? <ResourceTable /> : null}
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

/** Squad page wrapped in Suspense, with a loading message as fallback. */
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

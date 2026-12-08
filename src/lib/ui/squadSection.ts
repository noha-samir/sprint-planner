export const SQUAD_SECTIONS = [
  { id: "people", label: "People", icon: "👥" },
  { id: "vacation", label: "Vacations", icon: "🏖️" },
  { id: "sprint", label: "Sprint", icon: "🏁" },
  { id: "jira", label: "Jira fields", icon: "🔧" },
  { id: "access", label: "Access management", icon: "🔐" },
] as const;

export type SquadSectionId = (typeof SQUAD_SECTIONS)[number]["id"];

const listeners = new Set<() => void>();
let activeSection: SquadSectionId = "people";

/** Section currently open on Squad settings. */
export const getActiveSquadSection = (): SquadSectionId => activeSection;

/** Stable value for the server render. */
export const getActiveSquadSectionServer = (): SquadSectionId => "people";

/**
 * Subscribe to the open Squad settings section.
 * @param listener - Called when the section changes.
 */
export const subscribeSquadSection = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Remember which Squad settings section is open so the left banner can highlight it.
 * @param section - People, vacation, sprint, Jira, or access.
 */
export const setActiveSquadSection = (section: SquadSectionId) => {
  if (activeSection === section) return;
  activeSection = section;
  listeners.forEach((listener) => listener());
};

/** Address for a Squad settings section. People stays on /squad. */
export const squadSectionHref = (section: SquadSectionId): string =>
  section === "people" ? "/squad" : `/squad?tab=${section}`;

/**
 * Switch the section already open on Squad settings without loading the page again.
 * @param section - People, vacation, sprint, Jira, or access.
 */
export const openSquadSection = (section: SquadSectionId) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("squad-section", { detail: section }));
};

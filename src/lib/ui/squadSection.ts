export const SQUAD_SECTIONS = [
  { id: "people", label: "My People", icon: "👥", accent: "#D8F3F0" },
  { id: "vacation", label: "Vacations", icon: "🏖️", accent: "#FDECC8" },
  { id: "sprint", label: "Sprint", icon: "🏁", accent: "#DCECFA" },
  { id: "jira", label: "Jira fields", icon: "🔧", accent: "#E8E0F7" },
  { id: "access", label: "Access Control", icon: "🔐", accent: "#F8DDE4" },
] as const;

export type SquadSectionId = (typeof SQUAD_SECTIONS)[number]["id"];

/** Pastel accent for a Squad settings section. */
export const squadSectionAccent = (section: SquadSectionId): string =>
  SQUAD_SECTIONS.find((item) => item.id === section)?.accent ?? "#E2E8F0";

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
 * @param section - My People, vacation, sprint, Jira, or access.
 */
export const setActiveSquadSection = (section: SquadSectionId) => {
  if (activeSection === section) return;
  activeSection = section;
  listeners.forEach((listener) => listener());
};

/** Address for a Squad settings section. My People stays on /squad. */
export const squadSectionHref = (section: SquadSectionId): string =>
  section === "people" ? "/squad" : `/squad?tab=${section}`;

/**
 * Switch the section already open on Squad settings without loading the page again.
 * @param section - My People, vacation, sprint, Jira, or access.
 */
export const openSquadSection = (section: SquadSectionId) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("squad-section", { detail: section }));
};

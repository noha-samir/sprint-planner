/** Display / sort order: BE → FE → Mobile → QC → Product, then managers. */
export const PERSON_TITLES = [
  "Backend",
  "Frontend",
  "Mobile",
  "Quality Control",
  "Product Manager",
  "Engineering Manager",
  "Senior Engineering Manager",
] as const;

export type PersonTitle = (typeof PERSON_TITLES)[number];

/** Resource type used on the open-squad roster for a People title. */
export const resourceTypeFromPersonTitle = (
  title: PersonTitle,
): "FE" | "BE" | "MO" | "QC" | "PM" | "OtherSquad" => {
  switch (title) {
    case "Frontend":
      return "FE";
    case "Backend":
      return "BE";
    case "Mobile":
      return "MO";
    case "Quality Control":
      return "QC";
    case "Product Manager":
      return "PM";
    case "Engineering Manager":
    case "Senior Engineering Manager":
      return "OtherSquad";
    default:
      return "OtherSquad";
  }
};

/** Short tag label for lists (BE, FE, MOBILE, QC, PRODUCT, EM, SEM). */
export const personTitleShortTag = (title: PersonTitle | null | undefined): string | null => {
  switch (title) {
    case "Backend":
      return "BE";
    case "Frontend":
      return "FE";
    case "Mobile":
      return "MOBILE";
    case "Quality Control":
      return "QC";
    case "Product Manager":
      return "PRODUCT";
    case "Engineering Manager":
      return "EM";
    case "Senior Engineering Manager":
      return "SEM";
    default:
      return null;
  }
};

/** Phase chip class for a people title tag. */
export const personTitlePhaseClass = (title: PersonTitle | null | undefined): string => {
  switch (title) {
    case "Backend":
      return "phase-be";
    case "Frontend":
      return "phase-fe";
    case "Mobile":
      return "phase-mo";
    case "Quality Control":
      return "phase-qc";
    case "Product Manager":
      return "phase-pm";
    case "Engineering Manager":
    case "Senior Engineering Manager":
      return "phase-int";
    default:
      return "phase-int";
  }
};

/** Senior EM has follow-up squads only — never a home squad. */
export const titleHasNoHomeSquad = (title: PersonTitle | null | undefined): boolean =>
  title === "Senior Engineering Manager";

const PERSON_TITLE_FROM_ALIAS: Record<string, PersonTitle> = {
  BE: "Backend",
  BACKEND: "Backend",
  FE: "Frontend",
  FRONTEND: "Frontend",
  MO: "Mobile",
  MOBILE: "Mobile",
  EM: "Engineering Manager",
  "ENGINEERING MANAGER": "Engineering Manager",
  SEM: "Senior Engineering Manager",
  "SENIOR EM": "Senior Engineering Manager",
  "SENIOR ENGINEERING MANAGER": "Senior Engineering Manager",
  PM: "Product Manager",
  "PRODUCT MANAGER": "Product Manager",
  QC: "Quality Control",
  "QUALITY CONTROL": "Quality Control",
};

/**
 * Keep a known people title, including the older short codes.
 * @param value - Title from Access or a form.
 * @returns The full title, or null when it is not one of the allowed titles.
 */
export const personTitleOrNull = (value: unknown): PersonTitle | null => {
  if (typeof value !== "string") return null;
  const key = value.trim().toUpperCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return PERSON_TITLE_FROM_ALIAS[key] ?? null;
};

export const PERSON_TITLES = [
  "Backend",
  "Frontend",
  "Mobile",
  "Engineering Manager",
  "Senior Engineering Manager",
  "Product Manager",
  "Quality Control",
] as const;

export type PersonTitle = (typeof PERSON_TITLES)[number];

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

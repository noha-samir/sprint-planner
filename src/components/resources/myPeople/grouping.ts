/** My People grouping: the fixed title sections, sort orders, and borrowed people grouped by home squad. */
import { PERSON_TITLES, type PersonTitle } from "@/lib/access/personTitle";
import type { SquadPersonRecord } from "@/lib/planner/squadPeopleClient";

/** A My People section: one person title, or untitled. */
export type SectionKey = PersonTitle | "untitled";

/** The team sections shown below the lead panels, with their phase colour. */
export const TEAM_SECTIONS: Array<{ title: PersonTitle; phaseClass: string }> = [
  { title: "Backend", phaseClass: "phase-be" },
  { title: "Frontend", phaseClass: "phase-fe" },
  { title: "Mobile", phaseClass: "phase-mo" },
  { title: "Quality Control", phaseClass: "phase-qc" },
];

/** Sorts people by name. */
export const byName = (a: SquadPersonRecord, b: SquadPersonRecord) => a.name.localeCompare(b.name);

const titleRank = (title: PersonTitle | null | undefined): number => {
  if (!title) return PERSON_TITLES.length;
  const index = PERSON_TITLES.indexOf(title);
  return index < 0 ? PERSON_TITLES.length : index;
};

const byTitleThenName = (a: SquadPersonRecord, b: SquadPersonRecord) => {
  const byTitle = titleRank(a.accessTitle) - titleRank(b.accessTitle);
  if (byTitle !== 0) return byTitle;
  return byName(a, b);
};

/** Borrowed people from one home squad. */
export type BorrowedSquadGroup = {
  squadKey: string;
  squadLabel: string;
  people: SquadPersonRecord[];
};

/** Groups borrowed people by home squad (No home last), each sorted by title then name. */
export const groupBorrowedBySquadAndTitle = (borrowed: SquadPersonRecord[]): BorrowedSquadGroup[] => {
  const bySquad = new Map<string, SquadPersonRecord[]>();
  for (const person of borrowed) {
    const squadKey =
      !person.homeSquadId || person.homeSquadName === "No home" ? "__no_home__" : person.homeSquadId;
    const list = bySquad.get(squadKey) ?? [];
    list.push(person);
    bySquad.set(squadKey, list);
  }
  const groups: BorrowedSquadGroup[] = [...bySquad.entries()].map(([squadKey, people]) => {
    const sample = people[0];
    const squadLabel =
      squadKey === "__no_home__"
        ? "No home"
        : sample?.homeSquadName?.trim() || sample?.homeSquadId || squadKey;
    return {
      squadKey,
      squadLabel,
      people: [...people].sort(byTitleThenName),
    };
  });
  groups.sort((a, b) => {
    if (a.squadKey === "__no_home__") return 1;
    if (b.squadKey === "__no_home__") return -1;
    return a.squadLabel.localeCompare(b.squadLabel);
  });
  return groups;
};

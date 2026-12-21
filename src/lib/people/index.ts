import "server-only";

/**
 * The person service: every way a person joins, moves between or leaves squads, and their days
 * off. Routes use this module instead of the individual flows. Each flow keeps its own rules;
 * the PersonHome row itself is written only by personHomeStore.ts.
 */
export { AccessPersonError, createOrUpdateAccessPerson } from "@/lib/access/createAccessPerson";
export type { CreateAccessPersonInput } from "@/lib/access/createAccessPerson";
export {
  PersonMembershipError,
  addPersonVacation,
  choosePersonHome,
  deletePersonVacation,
  listDuplicateHomes,
  loadSquadPeople,
  loadVacationOwner,
  recordMembershipOnAdd,
  setPersonOneToOneDay,
  updatePersonVacation,
} from "@/lib/planner/personRoster";
export { SetPersonHomeError, setPersonHomeSquad } from "@/lib/planner/setPersonHomeSquad";
export type { SetPersonHomeInput, SetPersonHomeMode, SetPersonHomeResult } from "@/lib/planner/setPersonHomeSquad";
/** Add a tracker account to a squad's roster (borrow or home), mapped to the tracker. */
export { createMappedResource } from "@/lib/tracker";
export { createPersonHome, upsertPersonHome } from "./personHomeStore";
export type { PeopleDb, PersonHomeRow } from "./personHomeStore";

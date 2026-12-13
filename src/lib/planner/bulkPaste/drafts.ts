/** Factories for empty bulk draft rows. */
import type { BulkTaskDraftRow } from "./types";

/** A bulk draft row with every cell empty. */
export const emptyBulkDraftRow = (): BulkTaskDraftRow => ({
  storyName: "",
  storyLink: "",
  beDevsRaw: "",
  feDevsRaw: "",
  androidDevsRaw: "",
  iosDevsRaw: "",
  qcsRaw: "",
  productManagersRaw: "",
  beHoursRaw: "",
  feHoursRaw: "",
  androidHoursRaw: "",
  iosHoursRaw: "",
  mobileAppRaw: "",
  qcHoursRaw: "",
});

/** `count` new empty bulk draft rows. */
export const createEmptyBulkDraftRows = (count: number): BulkTaskDraftRow[] =>
  Array.from({ length: count }, () => emptyBulkDraftRow());

/**
 * Row-to-task mapping: detect the column layout of a pasted row, resolve assignees and hours,
 * and build validated bulk task rows from clipboard text, a clipboard grid or a draft row.
 */
import type { Resource, ResourceType } from "@/lib/scheduler/types";
import type { BulkPasteParseResult, BulkPasteRow, BulkTaskDraftRow, ClipboardCell } from "./types";
import { buildResourceSets, parseEstimationHours, resolveAssignees } from "./cellValues";
import { parseClipboardTable } from "./clipboardTable";
import { DEFAULT_MOBILE_APPS, findMobileAppByText, NO_MOBILE_APP, type MobileApp } from "@/lib/settings/boardSettings";

const HEADER_FIRST_CELL =
  /^(story\s*name|story\s*link|name|link|be(\s*devs?)?|fe(\s*devs?)?|mo(\s*devs?)?|qc(\s*engineers?)?)$/i;

const isHeaderRow = (cells: string[]): boolean => HEADER_FIRST_CELL.test(cells[0]?.trim() ?? "");

const looksLikeMoStartDate = (raw: string): boolean => /^\d{4}-\d{2}-\d{2}/.test(raw.trim());

const looksLikeMobileAppCell = (raw: string, apps: readonly MobileApp[]): boolean =>
  raw.trim() === "" || findMobileAppByText(raw, apps) !== null;

const isCurrentBulkGridPasteRow = (cells: string[], apps: readonly MobileApp[]): boolean => {
  if (cells.length < 14) {
    return false;
  }
  if (looksLikeMoStartDate(cells[11] ?? "")) {
    return false;
  }
  return looksLikeMobileAppCell(cells[8] ?? "", apps);
};

const clipboardCellsToStrings = (table: ClipboardCell[][]): string[][] =>
  table.map((row) => row.map((cell) => cell.text));

const parseMobileAppFlag = (raw: string, apps: readonly MobileApp[]): string =>
  findMobileAppByText(raw, apps)?.id ?? NO_MOBILE_APP;

const parseRowCells = (
  cells: string[],
  resourceSets: Map<ResourceType, Set<string>>,
  apps: readonly MobileApp[],
): BulkPasteRow => {
  const colCount = cells.length;
  const storyName = (colCount >= 1 ? cells[0] : "").trim();
  const storyLink = (colCount >= 2 ? cells[1] : "").trim();

  // Current grid (14): Story, Link, BE, BE h, FE, FE h, Android, And h, App, IOS, IOS h, QC, QC h, PM
  // Legacy 13: … QC, QC h (no PM)
  // Legacy 15: … App, Needs iOS, IOS, IOS h, MO start, QC, QC h
  // Legacy 14: … Needs iOS, IOS, IOS h, MO start, QC, QC h
  // Legacy 12: Story, Link, BE, BE h, FE, FE h, Android, And h, IOS, IOS h, QC, QC h
  // 11 cols (legacy MO): Story, Link, BE, BE h, FE, FE h, MO, MO h, MO start, QC, QC h
  // 10 cols (legacy MO): Story, Link, BE, BE h, FE, FE h, MO, MO h, QC, QC h
  // 8 cols: Story, Link, BE, BE h, FE, FE h, QC, QC h
  // 6 cols: Story, Link, BE, FE, MO, QC
  // 5 cols: Story, Link, BE, FE, QC
  const legacyWithFlagAndStart = colCount >= 15;
  const legacyWithFlagStartNoApp = colCount === 14;
  const withAndroidIosApp = colCount === 13;
  const withAndroidIos = colCount === 12;
  const withMoStart = colCount === 11;
  const withMoHours = colCount === 10;
  const interleavedHours = colCount >= 8 && colCount < 10;
  const assigneesWithMo = colCount === 6;

  const beRaw = colCount >= 5 ? cells[2] ?? "" : "";
  let feRaw = "";
  let androidRaw = "";
  let iosRaw = "";
  let qcRaw = "";
  let pmRaw = "";
  let beHours = 0;
  let feHours = 0;
  let androidHours = 0;
  let iosHours = 0;
  let mobileApp: string = NO_MOBILE_APP;
  let qcHours = 0;

  if (legacyWithFlagAndStart) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    mobileApp = parseMobileAppFlag(cells[8] ?? "", apps);
    iosRaw = cells[10] ?? "";
    qcRaw = cells[13] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    iosHours = parseEstimationHours(cells[11] ?? "");
    qcHours = parseEstimationHours(cells[14] ?? "");
  } else if (colCount >= 14 && isCurrentBulkGridPasteRow(cells, apps)) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    mobileApp = parseMobileAppFlag(cells[8] ?? "", apps);
    iosRaw = cells[9] ?? "";
    qcRaw = cells[11] ?? "";
    pmRaw = cells[13] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    iosHours = parseEstimationHours(cells[10] ?? "");
    qcHours = parseEstimationHours(cells[12] ?? "");
  } else if (legacyWithFlagStartNoApp) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    iosRaw = cells[9] ?? "";
    qcRaw = cells[12] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    iosHours = parseEstimationHours(cells[10] ?? "");
    qcHours = parseEstimationHours(cells[13] ?? "");
  } else if (withAndroidIosApp) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    mobileApp = parseMobileAppFlag(cells[8] ?? "", apps);
    iosRaw = cells[9] ?? "";
    qcRaw = cells[11] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    iosHours = parseEstimationHours(cells[10] ?? "");
    qcHours = parseEstimationHours(cells[12] ?? "");
  } else if (withAndroidIos) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    iosRaw = cells[8] ?? "";
    qcRaw = cells[10] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    iosHours = parseEstimationHours(cells[9] ?? "");
    qcHours = parseEstimationHours(cells[11] ?? "");
  } else if (withMoStart) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    qcRaw = cells[9] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    qcHours = parseEstimationHours(cells[10] ?? "");
  } else if (withMoHours) {
    feRaw = cells[4] ?? "";
    androidRaw = cells[6] ?? "";
    qcRaw = cells[8] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    androidHours = parseEstimationHours(cells[7] ?? "");
    qcHours = parseEstimationHours(cells[9] ?? "");
  } else if (interleavedHours) {
    feRaw = cells[4] ?? "";
    qcRaw = cells[6] ?? "";
    beHours = parseEstimationHours(cells[3] ?? "");
    feHours = parseEstimationHours(cells[5] ?? "");
    qcHours = parseEstimationHours(cells[7] ?? "");
  } else if (assigneesWithMo) {
    feRaw = cells[3] ?? "";
    androidRaw = cells[4] ?? "";
    qcRaw = cells[5] ?? "";
  } else if (colCount >= 5) {
    feRaw = cells[3] ?? "";
    qcRaw = cells[4] ?? "";
  }

  const beKnown = resourceSets.get("BE") ?? new Set<string>();
  const feKnown = resourceSets.get("FE") ?? new Set<string>();
  const moKnown = resourceSets.get("MO") ?? new Set<string>();
  const qcKnown = resourceSets.get("QC") ?? new Set<string>();
  const pmKnown = resourceSets.get("PM") ?? new Set<string>();

  const be = resolveAssignees(beRaw, "BE", beKnown);
  const fe = resolveAssignees(feRaw, "FE", feKnown);
  const android = resolveAssignees(androidRaw, "MO", moKnown);
  const ios = resolveAssignees(iosRaw, "MO", moKnown);
  const qc = resolveAssignees(qcRaw, "QC", qcKnown);
  const pm = resolveAssignees(pmRaw, "PM", pmKnown);

  // IOS cell data (assignees and/or hours) implies Needs iOS — no separate flag column.
  const needsIos = ios.names.length > 0 || iosHours > 0;

  const warnings = [
    ...be.warnings,
    ...fe.warnings,
    ...android.warnings,
    ...ios.warnings,
    ...qc.warnings,
    ...pm.warnings,
  ];
  const isValid = storyName.length > 0 || storyLink.length > 0;

  return {
    storyName,
    storyLink,
    beDevs: be.names,
    feDevs: fe.names,
    androidDevs: android.names,
    iosDevs: needsIos ? ios.names : [],
    qcs: qc.names,
    productManagers: pm.names,
    beHours,
    feHours,
    androidHours,
    iosHours: needsIos ? iosHours : 0,
    needsIos,
    mobileApp,
    // Bulk never sets MO start — dashboard Start overrides; otherwise scheduler uses squad sprint start.
    moStartDate: null,
    qcHours,
    warnings,
    isValid,
  };
};

/**
 * Parse clipboard text copied from Excel or Google Sheets into bulk task rows.
 * Supports 1, 2, 5/6 (assignees), or 8/10/11 (name then hours per role) tab-separated columns per row.
 */
export const parseBulkTaskPaste = (
  text: string,
  resources: Resource[],
  apps: readonly MobileApp[] = DEFAULT_MOBILE_APPS,
): BulkPasteParseResult => parseBulkTaskPasteFromTable(parseClipboardTable("", text), resources, apps);

/**
 * Turn a clipboard grid into bulk task rows. Skips a header first row; counts empty and invalid rows
 * in `skippedEmpty`. A link on the first or second cell becomes the story link.
 */
export const parseBulkTaskPasteFromTable = (
  table: ClipboardCell[][],
  resources: Resource[],
  apps: readonly MobileApp[] = DEFAULT_MOBILE_APPS,
): BulkPasteParseResult => {
  if (table.length === 0) {
    return { rows: [], skippedEmpty: 0 };
  }

  const resourceSets = buildResourceSets(resources);
  const lineRows = clipboardCellsToStrings(table);
  let skippedEmpty = 0;
  const rows: BulkPasteRow[] = [];

  lineRows.forEach((cells, index) => {
    const allEmpty = cells.every((cell) => !cell.trim());
    if (allEmpty) {
      skippedEmpty += 1;
      return;
    }

    if (index === 0 && isHeaderRow(cells)) {
      return;
    }

    const clipboardRow = table[index] ?? [];
    const parsed = parseRowCells(cells, resourceSets, apps);
    if (clipboardRow[0]?.href) {
      parsed.storyLink = clipboardRow[0].href;
      if (!parsed.storyName && clipboardRow[0].text) {
        parsed.storyName = clipboardRow[0].text;
      }
    }
    if (clipboardRow[1]?.href) {
      parsed.storyLink = clipboardRow[1].href;
    }

    if (!parsed.isValid) {
      skippedEmpty += 1;
      return;
    }

    rows.push(parsed);
  });

  return { rows, skippedEmpty };
};

/**
 * Resolve a single editable spreadsheet row into a validated bulk task row.
 */
export const resolveBulkTaskRow = (
  draft: BulkTaskDraftRow,
  resources: Resource[],
  apps: readonly MobileApp[] = DEFAULT_MOBILE_APPS,
): BulkPasteRow => {
  const resourceSets = buildResourceSets(resources);
  const parsed = parseRowCells(
    [
      draft.storyName,
      draft.storyLink,
      draft.beDevsRaw,
      draft.beHoursRaw,
      draft.feDevsRaw,
      draft.feHoursRaw,
      draft.androidDevsRaw,
      draft.androidHoursRaw,
      draft.mobileAppRaw,
      draft.iosDevsRaw,
      draft.iosHoursRaw,
      draft.qcsRaw,
      draft.qcHoursRaw,
    ],
    resourceSets,
    apps,
  );
  const pmKnown = resourceSets.get("PM") ?? new Set<string>();
  const pm = resolveAssignees(draft.productManagersRaw ?? "", "PM", pmKnown);
  return {
    ...parsed,
    productManagers: pm.names,
    warnings: [...parsed.warnings, ...pm.warnings],
  };
};

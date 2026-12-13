/**
 * Public entry for bulk task paste. The code lives in `./bulkPaste/`; this file re-exports
 * the same names it always has so callers keep importing from here.
 */
export type {
  BulkGridAnchor,
  BulkGridSelection,
  BulkPasteParseResult,
  BulkPasteRow,
  BulkTaskDraftRow,
  ClipboardCell,
} from "./bulkPaste/types";
export { createEmptyBulkDraftRows, emptyBulkDraftRow } from "./bulkPaste/drafts";
export { buildResourceSets, parseEstimationHours, resolveAssignees } from "./bulkPaste/cellValues";
export {
  clipboardContainsLinks,
  clipboardHtmlContainsLinks,
  clipboardPlainTextContainsLinks,
  decodeClipboardHtml,
  readClipboardPayload,
} from "./bulkPaste/clipboardLinks";
export { countClipboardRowsMissingLinks, parseClipboardTable } from "./bulkPaste/clipboardTable";
export {
  applyClipboardPasteToDrafts,
  bulkDraftFieldOrderForGrid,
  bulkGridSelectionSize,
  clearBulkGridSelection,
  isBulkAssigneeDraftField,
  isBulkGridCellSelected,
  normalizeBulkGridSelection,
  pasteTableIntoGridRange,
  shouldInterceptBulkGridPaste,
} from "./bulkPaste/gridEdit";
export { parseBulkTaskPaste, parseBulkTaskPasteFromTable, resolveBulkTaskRow } from "./bulkPaste/rowParsing";

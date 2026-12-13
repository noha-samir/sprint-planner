/**
 * Bulk grid editing: column order, paste interception, cell selection, and applying a pasted
 * clipboard table onto draft rows.
 */
import type { BulkGridAnchor, BulkGridSelection, BulkTaskDraftRow, ClipboardCell } from "./types";
import { createEmptyBulkDraftRows } from "./drafts";
import { clipboardContainsLinks, looksLikeUrl } from "./clipboardLinks";

const bulkDraftFieldOrder: (keyof BulkTaskDraftRow)[] = [
  "storyName",
  "storyLink",
  "beDevsRaw",
  "beHoursRaw",
  "feDevsRaw",
  "feHoursRaw",
  "androidDevsRaw",
  "androidHoursRaw",
  "mobileAppRaw",
  "iosDevsRaw",
  "iosHoursRaw",
  "qcsRaw",
  "qcHoursRaw",
  "productManagersRaw",
];

export const bulkDraftFieldOrderForGrid = bulkDraftFieldOrder;

/** Whether the draft field is one of the assignee columns (devs, QCs or PMs). */
export const isBulkAssigneeDraftField = (field: keyof BulkTaskDraftRow | undefined): boolean =>
  field === "beDevsRaw" ||
  field === "feDevsRaw" ||
  field === "androidDevsRaw" ||
  field === "iosDevsRaw" ||
  field === "qcsRaw" ||
  field === "productManagersRaw";

/**
 * Whether the bulk grid should handle a paste itself instead of the browser:
 * a multi-cell selection, an assignee cell, spreadsheet-shaped text, or content with links.
 */
export const shouldInterceptBulkGridPaste = (
  html: string,
  plainText: string,
  table: ClipboardCell[][],
  selectionSize: number,
  rtf = "",
  focusedField?: keyof BulkTaskDraftRow,
): boolean => {
  if (selectionSize > 1) {
    return true;
  }

  if (isBulkAssigneeDraftField(focusedField) && table.length > 0) {
    return true;
  }

  const hasTabs = plainText.includes("\t");
  const hasNewlines = plainText.includes("\n") || plainText.includes("\r");
  const isSpreadsheetPaste =
    hasTabs || hasNewlines || table.length > 1 || table.some((row) => row.length > 1);
  const hasHyperlink =
    clipboardContainsLinks(html, plainText, rtf) || table.some((row) => row.some((cell) => cell.href));

  return isSpreadsheetPaste || hasHyperlink;
};

/** Reorder a selection so start is the top-left corner and end is the bottom-right. */
export const normalizeBulkGridSelection = (selection: BulkGridSelection): BulkGridSelection => ({
  startRow: Math.min(selection.startRow, selection.endRow),
  startCol: Math.min(selection.startCol, selection.endCol),
  endRow: Math.max(selection.startRow, selection.endRow),
  endCol: Math.max(selection.startCol, selection.endCol),
});

/** Number of cells in the selection. */
export const bulkGridSelectionSize = (selection: BulkGridSelection): number => {
  const normalized = normalizeBulkGridSelection(selection);
  return (
    (normalized.endRow - normalized.startRow + 1) * (normalized.endCol - normalized.startCol + 1)
  );
};

/** Whether the cell is inside the selection. False when there is no selection. */
export const isBulkGridCellSelected = (
  rowIndex: number,
  colIndex: number,
  selection: BulkGridSelection | null,
): boolean => {
  if (!selection) {
    return false;
  }
  const normalized = normalizeBulkGridSelection(selection);
  return (
    rowIndex >= normalized.startRow &&
    rowIndex <= normalized.endRow &&
    colIndex >= normalized.startCol &&
    colIndex <= normalized.endCol
  );
};

/**
 * Clear all editable cell values inside a grid selection.
 */
export const clearBulkGridSelection = (
  current: BulkTaskDraftRow[],
  selection: BulkGridSelection,
): BulkTaskDraftRow[] => {
  const sel = normalizeBulkGridSelection(selection);

  return current.map((row, rowIndex) => {
    if (rowIndex < sel.startRow || rowIndex > sel.endRow) {
      return row;
    }

    const draft = { ...row };
    for (let colIndex = sel.startCol; colIndex <= sel.endCol; colIndex += 1) {
      const field = bulkDraftFieldOrder[colIndex];
      if (field) {
        draft[field] = "";
      }
    }
    return draft;
  });
};

const applyClipboardCell = (draft: BulkTaskDraftRow, field: keyof BulkTaskDraftRow, cell: ClipboardCell) => {
  if (field === "storyName") {
    draft.storyName = cell.text;
    if (cell.href) {
      draft.storyLink = cell.href;
    }
    return;
  }

  if (field === "storyLink") {
    draft.storyLink = cell.href ?? (looksLikeUrl(cell.text) ? cell.text.trim() : cell.text);
    return;
  }

  draft[field] = cell.text;
};

const applyHyperlinkToStoryFields = (draft: BulkTaskDraftRow, cell: ClipboardCell) => {
  if (!cell.href) {
    return;
  }

  if (cell.text) {
    draft.storyName = cell.text;
  }
  draft.storyLink = cell.href;
};

const ensureRowCount = (rows: BulkTaskDraftRow[], needed: number): BulkTaskDraftRow[] => {
  if (rows.length >= needed) {
    return rows;
  }
  return [...rows, ...createEmptyBulkDraftRows(needed - rows.length)];
};

const isEmptyBulkDraftRow = (row: BulkTaskDraftRow): boolean =>
  !row.storyName &&
  !row.storyLink &&
  !row.beDevsRaw &&
  !row.feDevsRaw &&
  !row.androidDevsRaw &&
  !row.iosDevsRaw &&
  !row.qcsRaw &&
  !row.beHoursRaw &&
  !row.feHoursRaw &&
  !row.androidHoursRaw &&
  !row.iosHoursRaw &&
  !row.mobileAppRaw &&
  !row.qcHoursRaw &&
  !row.productManagersRaw;

const ensureTrailingEmptyRows = (rows: BulkTaskDraftRow[], minEmpty = 2): BulkTaskDraftRow[] => {
  let trailingEmpty = 0;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (!isEmptyBulkDraftRow(rows[index])) {
      break;
    }
    trailingEmpty += 1;
  }

  if (trailingEmpty >= minEmpty) {
    return rows;
  }

  return [...rows, ...createEmptyBulkDraftRows(minEmpty - trailingEmpty)];
};

/**
 * Excel-style range paste shared by the bulk grids: the clipboard table repeats to fill the
 * selected range (one copied value fills every selected cell). Rows outside `rows` are skipped.
 * @param rows - Current grid rows (not mutated).
 * @param table - Parsed clipboard cells.
 * @param range - Selected grid range (any corner order).
 * @param applyCell - Returns the updated row for one target column and clipboard cell.
 * @returns New rows array with the range filled.
 */
export const pasteTableIntoGridRange = <Row>(
  rows: Row[],
  table: ClipboardCell[][],
  range: BulkGridSelection,
  applyCell: (row: Row, colIndex: number, cell: ClipboardCell) => Row,
): Row[] => {
  const sel = normalizeBulkGridSelection(range);
  const selRows = sel.endRow - sel.startRow + 1;
  const selCols = sel.endCol - sel.startCol + 1;
  const clipRows = Math.max(table.length, 1);
  const clipCols = Math.max(...table.map((row) => row.length), 1);
  const next = [...rows];

  for (let rowOffset = 0; rowOffset < selRows; rowOffset += 1) {
    const targetRowIndex = sel.startRow + rowOffset;
    if (targetRowIndex >= next.length) {
      break;
    }
    for (let colOffset = 0; colOffset < selCols; colOffset += 1) {
      const clipboardRow = table[rowOffset % clipRows] ?? [];
      const cell = clipboardRow[colOffset % clipCols];
      if (!cell) {
        continue;
      }
      next[targetRowIndex] = applyCell(next[targetRowIndex], sel.startCol + colOffset, cell);
    }
  }

  return next;
};

const applyPasteToSelection = (
  current: BulkTaskDraftRow[],
  table: ClipboardCell[][],
  selection: BulkGridSelection,
): BulkTaskDraftRow[] =>
  pasteTableIntoGridRange(
    ensureRowCount([...current], normalizeBulkGridSelection(selection).endRow + 1),
    table,
    selection,
    (row, colIndex, cell) => {
      const field = bulkDraftFieldOrder[colIndex];
      if (!field) {
        return row;
      }
      const draft = { ...row };
      applyClipboardCell(draft, field, cell);
      if (cell.href && field !== "storyLink" && !draft.storyLink) {
        applyHyperlinkToStoryFields(draft, cell);
      }
      return draft;
    },
  );

/**
 * Apply a parsed clipboard table onto draft rows starting at the focused cell.
 * When multiple cells are selected, paste fills only that range (Excel-style).
 */
export const applyClipboardPasteToDrafts = (
  current: BulkTaskDraftRow[],
  table: ClipboardCell[][],
  anchor: BulkGridAnchor,
  selection?: BulkGridSelection | null,
): BulkTaskDraftRow[] => {
  if (table.length === 0) {
    return current;
  }

  const anchorField = bulkDraftFieldOrder[anchor.colIndex];
  if (!anchorField) {
    return current;
  }

  if (selection && bulkGridSelectionSize(selection) > 1) {
    return applyPasteToSelection(current, table, selection);
  }

  const neededRows = anchor.rowIndex + table.length;
  const next = ensureRowCount([...current], neededRows);

  table.forEach((clipboardRow, rowOffset) => {
    const targetRowIndex = anchor.rowIndex + rowOffset;
    const draft = { ...next[targetRowIndex] };

    clipboardRow.forEach((cell, colOffset) => {
      const field = bulkDraftFieldOrder[anchor.colIndex + colOffset];
      if (!field) {
        return;
      }
      applyClipboardCell(draft, field, cell);
    });

    const linkedStoryCell = clipboardRow.find((cell) => cell.href);
    if (linkedStoryCell && !draft.storyLink) {
      applyHyperlinkToStoryFields(draft, linkedStoryCell);
    }

    next[targetRowIndex] = draft;
  });

  return ensureTrailingEmptyRows(next);
};

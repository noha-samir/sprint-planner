/** Shared types for bulk task paste: parsed rows, editable draft rows, clipboard cells and grid selections. */

export interface BulkPasteRow {
  storyName: string;
  storyLink: string;
  beDevs: string[];
  feDevs: string[];
  androidDevs: string[];
  iosDevs: string[];
  qcs: string[];
  productManagers: string[];
  beHours?: number;
  feHours?: number;
  androidHours?: number;
  iosHours?: number;
  needsIos?: boolean;
  /** App id (see board settings) or "none". */
  mobileApp?: string;
  moStartDate?: string | null;
  qcHours?: number;
  tags?: string[];
  issueType?: string;
  /** Set when Jira discover marks the story assignee as the squad EM. */
  isEmStory?: boolean;
  /** Set when Jira discover marks the story assignee as a squad PM. */
  isPmStory?: boolean;
  warnings: string[];
  isValid: boolean;
}

export interface BulkTaskDraftRow {
  storyName: string;
  storyLink: string;
  beDevsRaw: string;
  feDevsRaw: string;
  androidDevsRaw: string;
  iosDevsRaw: string;
  qcsRaw: string;
  productManagersRaw: string;
  beHoursRaw: string;
  feHoursRaw: string;
  androidHoursRaw: string;
  iosHoursRaw: string;
  mobileAppRaw: string;
  qcHoursRaw: string;
}

export interface BulkPasteParseResult {
  rows: BulkPasteRow[];
  skippedEmpty: number;
}

export interface ClipboardCell {
  text: string;
  href: string | null;
}

export interface BulkGridAnchor {
  rowIndex: number;
  colIndex: number;
}

export interface BulkGridSelection {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

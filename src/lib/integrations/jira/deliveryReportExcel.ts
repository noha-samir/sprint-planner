/**
 * Build the delivery report Excel workbook for download.
 */
import ExcelJS from "exceljs";
import { buildJiraIssueBrowseUrl, parseJiraIssueKey } from "./issueKey";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";
import {
  addHours,
  PRODUCTION_ROLLOUT_LABEL,
  compareDeliveryList,
  formatDeliveryReleaseDate,
  shareOfTotal,
  scheduleShareCounts,
  deliveryCardNumbers,
  sprintScheduleLabel,
  type DeliveryCardNumbers,
  type DeliveryRecord,
  type DeliveryReport,
} from "./deliveryReport";

const HEADERS = [
  "Ticket",
  "Epic",
  "Type",
  "Status",
  "On production",
  "Est. dev hours",
  "Est. test hours",
  "Est. total hours",
  "Sprints",
  "Sprint names",
  "Schedule",
  "Release date",
] as const;

const hourCell = (value: number | null): number | string => (value == null ? "-" : value);

const ticketHref = (siteUrl: string | undefined, key: string): string => {
  const issueKey = parseJiraIssueKey(key);
  if (!issueKey || !siteUrl?.trim()) return "";
  return safeStoryHref(buildJiraIssueBrowseUrl(siteUrl, issueKey));
};

/**
 * Ticket key and title in one cell. The key alone is enough when the title repeats it.
 * @param record - Main report row.
 */
const ticketLabel = (record: DeliveryRecord): string => {
  const name = record.name.trim();
  if (!name || name.toUpperCase() === record.key.toUpperCase()) return record.key;
  return `${record.key} ${name}`;
};

/**
 * Epic key and title in one cell. Empty when the ticket has no epic.
 * @param record - Main report row.
 */
const epicLabel = (record: DeliveryRecord): string => {
  const key = record.parentEpicKey?.trim() ?? "";
  if (!key) return "-";
  const name = record.parentEpicName?.trim() ?? "";
  if (!name || name.toUpperCase() === key.toUpperCase()) return key;
  return `${key} ${name}`;
};

/**
 * One spreadsheet row for a ticket already shown in the delivery table.
 * @param record - Main report row.
 */
const recordRow = (record: DeliveryRecord): Array<string | number> => [
  ticketLabel(record),
  epicLabel(record),
  record.recordType,
  record.jiraStatus || "-",
  record.productionRollout ? PRODUCTION_ROLLOUT_LABEL[record.productionRollout] : "-",
  hourCell(record.estimatedDevelopmentHours),
  hourCell(record.estimatedTestingHours),
  hourCell(addHours(record.estimatedDevelopmentHours, record.estimatedTestingHours)),
  record.sprintCount,
  record.sprintNames.length > 0 ? record.sprintNames.join(", ") : "-",
  sprintScheduleLabel(record.sprintCount, record.productionRollout === "fully"),
  formatDeliveryReleaseDate(record.productionReleaseDate),
];

/**
 * Build the workbook from the rows on screen.
 * The summary cards sit above the ticket list. Rows run newest release date, then on production, then status, then type.
 * @param report - Report of individual engineering issues.
 */
export const buildDeliveryWorkbook = async (report: DeliveryReport & { cards?: DeliveryCardNumbers }): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Sprint Planner";
  const sheet = workbook.addWorksheet("Delivery");
  const summary = report.summary;
  const cards = report.cards ?? deliveryCardNumbers(report.records, summary);
  const schedule = scheduleShareCounts(report.records);
  const dates = sheet.addRow([`${report.from} to ${report.to}`]);
  dates.font = { bold: true };
  const cardTitle = sheet.addRow(["Summary cards"]);
  cardTitle.font = { bold: true };
  const cardHeader = sheet.addRow(["Card", "Number", "Share of total tickets"]);
  cardHeader.font = { bold: true };
  /**
   * One summary line. The number and its share of the total are bold.
   * @param label - Card name.
   * @param value - Count or hour total.
   * @param share - Share of the ticket total, when this card has one.
   */
  const summaryLine = (label: string, value: number | string, share = ""): void => {
    const row = sheet.addRow([label, value, share]);
    row.getCell(2).font = { bold: true };
    if (share !== "") row.getCell(3).font = { bold: true };
  };
  summaryLine("Total", cards.total, shareOfTotal(cards.total, cards.total));
  const scheduleRows: Array<[string, number]> = [
    ["Carried over", cards.carriedOver ?? schedule.carriedOver],
    ["On time", cards.onTime ?? schedule.onTime],
    ["Not on production", cards.notOnProduction ?? schedule.notOnProduction],
    ["No sprint", cards.noSprint ?? schedule.noSprint],
  ];
  for (const [label, value] of scheduleRows) {
    summaryLine(label, value, shareOfTotal(value, cards.total));
  }
  const ticketCards: Array<[string, number]> = [
    ["Worked", cards.worked],
    ["Released", cards.released],
    ["In progress", cards.inProgress],
    ["Blocked", cards.blocked],
    ["Cancelled", cards.cancelled],
  ];
  for (const [label, value] of ticketCards) {
    summaryLine(label, value, shareOfTotal(value, cards.total));
  }
  summaryLine("Sprints", cards.sprints);
  summaryLine("Est. dev hours", hourCell(cards.estimatedDevHours));
  summaryLine("Est. test hours", hourCell(cards.estimatedTestHours));
  summaryLine("Est. total hours", hourCell(cards.totalEstimatedHours));
  sheet.addRow([]);
  const header = sheet.addRow([...HEADERS]);
  header.font = { bold: true };
  header.alignment = { wrapText: true, vertical: "middle" };
  const headerRow = header.number;
  for (const record of report.records.slice().sort((left, right) => compareDeliveryList(left, right))) {
    const row = sheet.addRow(recordRow(record));
    const href = ticketHref(report.siteUrl, record.key);
    if (href) {
      const ticket = row.getCell(1);
      ticket.value = { text: ticketLabel(record), hyperlink: href };
      ticket.font = { color: { argb: "FF1D4ED8" }, underline: true };
    }
    const epicHref = ticketHref(report.siteUrl, record.parentEpicKey ?? "");
    if (!epicHref) continue;
    const epic = row.getCell(2);
    epic.value = { text: epicLabel(record), hyperlink: epicHref };
    epic.font = { color: { argb: "FF1D4ED8" }, underline: true };
  }
  sheet.addRow([]);
  const total = sheet.addRow([
    "Grand total",
    summary.recordCount,
    "",
    "",
    "",
    hourCell(summary.totalEstimatedDevelopmentHours),
    hourCell(summary.totalEstimatedTestingHours),
    hourCell(addHours(summary.totalEstimatedDevelopmentHours, summary.totalEstimatedTestingHours)),
    "",
    "",
    "",
    "",
  ]);
  total.font = { bold: true };
  sheet.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow + Math.max(report.records.length, 1), column: HEADERS.length },
  };
  sheet.columns.forEach((column, index) => {
    const headerText = HEADERS[index] ?? "";
    column.width = index === 0 || index === 1 ? 42 : Math.min(42, Math.max(14, headerText.length + 2));
  });
  const bytes = await workbook.xlsx.writeBuffer();
  return Buffer.from(bytes);
};

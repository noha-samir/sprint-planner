import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { assembleDeliveryReport, type DeliveryIssueInput } from "./deliveryReport";
import { buildDeliveryWorkbook } from "./deliveryReportExcel";

/** Node's Buffer<ArrayBufferLike> vs ExcelJS's Buffer typing only; the bytes are the same. */
const loadable = (buffer: Awaited<ReturnType<typeof buildDeliveryWorkbook>>) =>
  buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0];

const story = (key: string, seconds: number): DeliveryIssueInput => ({
  key,
  summary: key,
  issueType: "Story",
  status: "Done",
  statusCategoryChangeDate: null,
  parentKey: null,
  parentType: null,
  parentSummary: null,
  estimatedDevelopmentHours: 4,
  estimatedTestingHours: null,
  ownWorklogSeconds: seconds,
  subtasks: [],
  changelog: [{ created: "2026-05-02T00:00:00.000Z", toStatus: "Done" }],
  activityAt: ["2026-05-02T00:00:00.000Z"],
  sprints: [],
  comment: null,
});

describe("delivery workbook", () => {
  it("writes one row per record and a grand total under them", async () => {
    const worked = story("VEN-1", 0);
    worked.subtasks = [{ key: "VEN-1-1", summary: "[FE] Pay", bucket: "development", seconds: 2 * 3600 }];
    const report = assembleDeliveryReport({
      mode: "released",
      from: "2026-05-01",
      to: "2026-05-31",
      issues: [worked, story("VEN-2", 3600)],
      overlappingSprintIds: [],
      truncated: false,
      warnings: [],
      nowIso: "2026-05-31T00:00:00.000Z",
    });
    const workbook = new ExcelJS.Workbook();
    const named = report.records.find((record) => record.key === "VEN-1");
    if (named) {
      named.name = "Pay screen";
      named.parentEpicKey = "VEN-100";
      named.parentEpicName = "Checkout";
    }
    await workbook.xlsx.load(loadable(await buildDeliveryWorkbook({ ...report, siteUrl: "https://example.atlassian.net" })));
    const sheet = workbook.getWorksheet("Delivery");
    expect(sheet?.getRow(1).getCell(1).value).toBe("2026-05-01 to 2026-05-31");
    expect(sheet?.getRow(1).getCell(1).font?.bold).toBe(true);
    expect(sheet?.getRow(2).getCell(1).value).toBe("Summary cards");
    expect(sheet?.getRow(3).getCell(1).value).toBe("Card");
    expect(sheet?.getRow(4).getCell(1).value).toBe("Total");
    expect(sheet?.getRow(4).getCell(2).value).toBe(2);
    expect(sheet?.getRow(4).getCell(2).font?.bold).toBe(true);
    expect(sheet?.getRow(4).getCell(3).value).toBe("100%");
    expect(sheet?.getRow(4).getCell(3).font?.bold).toBe(true);
    expect(sheet?.getRow(5).getCell(1).value).toBe("Carried over");
    expect(sheet?.getRow(5).getCell(2).value).toBe(0);
    expect(sheet?.getRow(5).getCell(3).value).toBe("0%");
    expect(sheet?.getRow(6).getCell(1).value).toBe("On time");
    expect(sheet?.getRow(6).getCell(3).value).toBe("0%");
    expect(sheet?.getRow(7).getCell(1).value).toBe("Not on production");
    expect(sheet?.getRow(7).getCell(3).value).toBe("0%");
    expect(sheet?.getRow(8).getCell(1).value).toBe("No sprint");
    expect(sheet?.getRow(8).getCell(2).value).toBe(2);
    expect(sheet?.getRow(8).getCell(3).value).toBe("100%");
    expect(sheet?.getRow(9).getCell(1).value).toBe("Worked");
    expect(sheet?.getRow(9).getCell(3).value).toBe("100%");
    expect(sheet?.getRow(10).getCell(1).value).toBe("Released");
    expect(sheet?.getRow(10).getCell(2).value).toBe(0);
    expect(sheet?.getRow(10).getCell(3).value).toBe("0%");
    expect(sheet?.getRow(14).getCell(1).value).toBe("Sprints");
    expect(sheet?.getRow(14).getCell(2).font?.bold).toBe(true);
    expect(sheet?.getRow(15).getCell(1).value).toBe("Dev hours");
    expect(sheet?.getRow(15).getCell(2).value).toBe(8);
    expect(sheet?.getRow(19).getCell(1).value).toBe("Ticket");
    expect(sheet?.getRow(19).getCell(2).value).toBe("Epic");
    expect(sheet?.getRow(19).getCell(3).value).toBe("Type");
    expect(sheet?.getRow(19).getCell(4).value).toBe("Status");
    expect(sheet?.getRow(19).getCell(5).value).toBe("On production");
    expect(sheet?.getRow(19).getCell(8).value).toBe("Total hours");
    expect(sheet?.getRow(19).getCell(11).value).toBe("Schedule");
    expect(sheet?.getRow(19).getCell(12).value).toBe("Release date");
    expect(sheet?.getRow(20).getCell(4).value).toBe("Done");
    expect(sheet?.getRow(20).getCell(5).value).toBe("Not on production");
    expect(sheet?.getRow(20).getCell(6).value).toBe(4);
    expect(sheet?.getRow(20).getCell(8).value).toBe(4);
    expect(sheet?.getRow(20).getCell(11).value).toBe("No sprint");
    expect(sheet?.getRow(20).getCell(12).value).toBe("-");
    expect(sheet?.getRow(21).getCell(2).value).toBe("-");
    expect(sheet?.getRow(21).getCell(6).value).toBe(4);
    expect(sheet?.getRow(23).getCell(1).value).toBe("Grand total");
    expect(sheet?.getRow(23).getCell(2).value).toBe(2);
    expect(sheet?.getRow(23).getCell(8).value).toBe(8);
    const ticket = sheet?.getRow(20).getCell(1).value as { text?: string; hyperlink?: string } | string;
    expect(ticket).toMatchObject({ text: "VEN-1 Pay screen", hyperlink: "https://example.atlassian.net/browse/VEN-1" });
    const epic = sheet?.getRow(20).getCell(2).value as { text?: string; hyperlink?: string } | string;
    expect(epic).toMatchObject({ text: "VEN-100 Checkout", hyperlink: "https://example.atlassian.net/browse/VEN-100" });
  });

  it("writes the newest release date first", async () => {
    const report = assembleDeliveryReport({
      mode: "worked",
      from: "2026-05-01",
      to: "2026-05-31",
      issues: [story("VEN-1", 0), story("VEN-2", 0)],
      overlappingSprintIds: [],
      truncated: false,
      warnings: [],
      nowIso: "2026-05-31T00:00:00.000Z",
    });
    const older = report.records.find((record) => record.key === "VEN-1");
    const newer = report.records.find((record) => record.key === "VEN-2");
    if (older) older.productionReleaseDate = "2026-05-02T00:00:00.000Z";
    if (newer) newer.productionReleaseDate = "2026-05-20T00:00:00.000Z";
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(loadable(await buildDeliveryWorkbook(report)));
    const sheet = workbook.getWorksheet("Delivery");
    expect(sheet?.getRow(19).getCell(13).value).toBeNull();
    expect(sheet?.getRow(20).getCell(1).value).toBe("VEN-2");
    expect(sheet?.getRow(20).getCell(12).value).toBe("20 May 2026");
    expect(sheet?.getRow(21).getCell(1).value).toBe("VEN-1");
    expect(sheet?.getRow(21).getCell(12).value).toBe("02 May 2026");
  });
});

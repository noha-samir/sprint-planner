import { z } from "zod";
import { LARGE_JSON_BODY_LIMIT, readJsonBody } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getCapabilities } from "@/lib/access/control";
import { forbidden, type SessionAccess } from "@/lib/access/server";
import { normalizeJiraSiteUrl } from "@/lib/integrations/jira/credentials";
import { requireReadAccess } from "@/lib/integrations/jira/apiAuth";
import { toErrorResponse } from "@/lib/http/apiError";
import { readSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { loadDeliveryDetails, loadDeliveryReport } from "@/lib/integrations/jira/deliveryReportFetch";
import type { DeliveryMode, DeliveryPreset, DeliveryReport } from "@/lib/integrations/jira/deliveryReport";
import { withRoute } from "@/lib/http/apiError";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const PRESETS = new Set<DeliveryPreset>([
  "last-month",
  "last-3-months",
  "last-6-months",
  "last-year",
  "custom",
]);

const MODES = new Set<DeliveryMode>(["worked", "released"]);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Delivery is limited to super admins and engineering managers.
 * @param access - Signed-in user.
 * @param squadId - Squad the report is for.
 */
const deliveryForbidden = (access: SessionAccess, squadId: string) => {
  const caps = getCapabilities({
    email: access.email,
    role: access.role,
    squadId: access.squadId,
    activeSquadId: squadId,
    squadRoles: access.squadRoles,
    allowedSquads: access.allowedSquads,
    globalAdmin: access.globalAdmin,
  });
  return caps.canAccessDelivery ? null : forbidden();
};

/**
 * Delivery report for the active squad, read from Jira.
 * `format=xlsx` downloads the same rows. The page does not call that unless Export is clicked.
 */
/** Only plain Jira issue keys (e.g. ABC-123) are put into a JQL search. */
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const MAX_DETAIL_KEYS = 200;

async function handleGET(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }
  const denied = deliveryForbidden(authResult.access, authResult.squadId);
  if (denied) return denied;

  const url = new URL(request.url);
  const modeValue = url.searchParams.get("mode") ?? "worked";
  const presetValue = url.searchParams.get("preset") ?? "last-month";
  if (!MODES.has(modeValue as DeliveryMode) || !PRESETS.has(presetValue as DeliveryPreset)) {
    return NextResponse.json({ error: "Unknown delivery period." }, { status: 400 });
  }
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) {
    return NextResponse.json({ error: "Dates must be yyyy-MM-dd." }, { status: 400 });
  }
  const phase = url.searchParams.get("phase") ?? "list";

  try {
    const credentials = await requireJiraApiCredentials(authResult.squadId, authResult.access.email);
    const config = await readSquadJiraConfig(authResult.squadId);
    if (phase === "details") {
      const keys = (url.searchParams.get("keys") ?? "")
        .split(",")
        .map((key) => key.trim().toUpperCase())
        .filter((key) => ISSUE_KEY.test(key));
      if (!from || !to || keys.length === 0 || keys.length > MAX_DETAIL_KEYS) {
        return NextResponse.json({ error: "Details need a date range and issue keys." }, { status: 400 });
      }
      const sprintIds = (url.searchParams.get("sprintIds") ?? "")
        .split(",")
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0);
      const patches = await loadDeliveryDetails(credentials, config, keys, from, to, sprintIds);
      return NextResponse.json({ patches });
    }
    const report = await loadDeliveryReport(credentials, config, {
      mode: modeValue as DeliveryMode,
      preset: presetValue as DeliveryPreset,
      from,
      to,
      listOnly: url.searchParams.get("format") !== "xlsx",
    });
    if (url.searchParams.get("format") === "xlsx") {
      const { buildDeliveryWorkbook } = await import("@/lib/integrations/jira/deliveryReportExcel");
      const body = await buildDeliveryWorkbook(report);
      const filename = `delivery-${report.from}-to-${report.to}.xlsx`;
      return new NextResponse(new Uint8Array(body), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return NextResponse.json({ ...report, siteUrl: normalizeJiraSiteUrl(credentials.siteUrl) });
  } catch (error) {
    return toErrorResponse(error, "Failed to build the delivery report.", "api.jira");
  }
}

/** Shape check for the export body: the report already shown on screen (rows are built into Excel as is). */
const exportBodySchema = z
  .object({
    from: z.string().regex(DATE),
    to: z.string().regex(DATE),
    records: z.array(z.record(z.string(), z.unknown())).max(50_000),
    summary: z.record(z.string(), z.unknown()),
  })
  .passthrough();

/**
 * Excel file from the rows already on screen, so export does not call Jira again.
 */
async function handlePOST(request: Request) {
  const authResult = await requireReadAccess(request);
  if ("error" in authResult) {
    return authResult.error;
  }
  const denied = deliveryForbidden(authResult.access, authResult.squadId);
  if (denied) return denied;
  const raw = await readJsonBody(request, LARGE_JSON_BODY_LIMIT).catch(() => null);
  const parsed = exportBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "The report to export is missing." }, { status: 400 });
  }
  const body = parsed.data as unknown as DeliveryReport;
  try {
    const { buildDeliveryWorkbook } = await import("@/lib/integrations/jira/deliveryReportExcel");
    const file = await buildDeliveryWorkbook(body);
    // Dates are checked as YYYY-MM-DD above, so the filename cannot carry quotes or paths.
    const filename = `delivery-${parsed.data.from}-to-${parsed.data.to}.xlsx`;
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return toErrorResponse(error, "Failed to export the delivery report.", "api.jira");
  }
}

export const GET = withRoute("api.integrations.jira.delivery.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.integrations.jira.delivery.post", "Something went wrong. Please try again.", handlePOST);

import { readJsonBody, unreadableBodyResponse } from "@/lib/http/readJsonBody";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getSessionAccess } from "@/lib/access/server";
import { readEmailDomainSettings, writeAllowedEmailDomain } from "@/lib/config/appConfig";

export const dynamic = "force-dynamic";

/**
 * Effective sign-in domain. Public so the sign-in page can show the saved domain.
 */
export async function GET() {
  const settings = await readEmailDomainSettings();
  return NextResponse.json(settings);
}

/**
 * Super admin saves the sign-in domain. An environment variable still wins at sign-in.
 */
export async function PUT(request: Request) {
  const session = await auth();
  const access = getSessionAccess(session);
  if (!access || (access.role !== "super_admin" && !access.globalAdmin)) {
    return NextResponse.json({ error: "Only a super admin can change the sign-in domain." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return unreadableBodyResponse(error);
  }
  const raw =
    body && typeof body === "object" && "allowedEmailDomain" in body
      ? (body as { allowedEmailDomain?: unknown }).allowedEmailDomain
      : "";
  if (typeof raw !== "string") {
    return NextResponse.json({ error: "Enter a domain such as example.com." }, { status: 400 });
  }
  const stored = await writeAllowedEmailDomain(raw);
  if (!stored) {
    return NextResponse.json({ error: "Enter a domain such as example.com." }, { status: 400 });
  }
  const settings = await readEmailDomainSettings();
  return NextResponse.json(settings);
}

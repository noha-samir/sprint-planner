import { readJsonBody } from "@/lib/http/readJsonBody";
import { publicErrorMessage } from "@/lib/http/publicErrorResponse";
import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { resourceTypeFromPersonTitle, personTitleOrNull } from "@/lib/access/personTitle";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { prisma } from "@/lib/db/prisma";
import { requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
import { createMappedResource } from "@/lib/integrations/jira/createMappedResource";
import {
  borrowedHomeSquadLabel,
  filterNoHomeBorrowPeople,
  NO_HOME_BORROW_SOURCE,
} from "@/lib/planner/noHomeBorrow";
import { PersonMembershipError } from "@/lib/planner/personRoster";
import { withRoute } from "@/lib/http/apiError";
import { trackBoardVersions } from "@/lib/planner/boardVersion";

const borrowSchema = z.object({
  accountId: z.string().trim().min(1).max(128),
  displayName: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().email().max(320).optional(),
});

/**
 * Squads a person can be borrowed from, and Access people on one of them.
 * Use homeSquadId=no-home for borrow-only floats. Without homeSquadId only the squads are returned.
 * Removed people are left out.
 */
async function handleGET(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  const { access, squadId } = authResult;
  if (access.role !== "super_admin" && access.role !== "em" && !access.globalAdmin) {
    return NextResponse.json({ error: "Only an EM or super admin can borrow people." }, { status: 403 });
  }
  try {
    const rawHome = new URL(request.url).searchParams.get("homeSquadId")?.trim().toLowerCase() ?? "";
    const noHomeSource = rawHome === NO_HOME_BORROW_SOURCE;
    const homeSquadId = noHomeSource ? null : sanitizeSquadKey(rawHome);
    const squadRows = await prisma.squad.findMany({
      where: { hidden: false, id: { not: squadId } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    if (!rawHome) return NextResponse.json({ squads: squadRows, people: [] });
    if (!noHomeSource && !homeSquadId) {
      return NextResponse.json({ error: "Pick a home squad or No home." }, { status: 400 });
    }
    if (homeSquadId && homeSquadId === squadId) {
      return NextResponse.json({ error: "Pick a squad other than the one that is open." }, { status: 400 });
    }
    const homes = await prisma.personHome.findMany({
      where: noHomeSource ? { squadId: null } : { squadId: homeSquadId! },
      select: { jiraAccountId: true, resourceName: true, squadId: true },
    });
    const links = await prisma.jiraAccount.findMany({
      where: { accountId: { in: homes.map((home) => home.jiraAccountId) } },
      select: { accountId: true, email: true },
    });
    const emailByAccount = new Map(links.map((link) => [link.accountId, link.email.trim().toLowerCase()]));
    const users = await prisma.user.findMany({
      where: {
        email: { in: [...emailByAccount.values()] },
        deletedAt: null,
        ...(noHomeSource ? { noHome: true } : {}),
      },
      select: { email: true, title: true, noHome: true, deletedAt: true },
    });
    const userByEmail = new Map(users.map((user) => [user.email.trim().toLowerCase(), user]));
    const people = noHomeSource
      ? filterNoHomeBorrowPeople(
          homes,
          new Map(
            homes.flatMap((home) => {
              const email = emailByAccount.get(home.jiraAccountId);
              const user = email ? userByEmail.get(email) : undefined;
              if (!email || !user) return [];
              return [[
                home.jiraAccountId,
                {
                  email,
                  title: personTitleOrNull(user.title),
                  noHome: Boolean(user.noHome),
                  deletedAt: user.deletedAt,
                },
              ] as const];
            }),
          ),
        )
      : homes.flatMap((home) => {
          const email = emailByAccount.get(home.jiraAccountId);
          const user = email ? userByEmail.get(email) : undefined;
          if (!email || !user) return [];
          return [{
            accountId: home.jiraAccountId,
            displayName: home.resourceName,
            email,
            title: personTitleOrNull(user.title),
          }];
        });
    return NextResponse.json({ squads: squadRows, people });
  } catch (error) {
    const message = publicErrorMessage(error, "Could not load people to borrow.");
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

/**
 * Borrow a person onto the open squad by name only (no join hours).
 * Super admin or EM (write access on the squad).
 */
async function handlePOST(request: Request) {
  const authResult = await requireWriteAccess(request);
  if ("error" in authResult) return authResult.error;
  const { access, squadId } = authResult;
  if (access.role !== "super_admin" && access.role !== "em" && !access.globalAdmin) {
    return NextResponse.json({ error: "Only an EM or super admin can borrow people." }, { status: 403 });
  }
  try {
    const body = borrowSchema.parse(await readJsonBody(request));
    const home = await prisma.personHome.findUnique({
      where: { jiraAccountId: body.accountId },
      include: { squad: { select: { id: true, name: true } } },
    });
    if (!home) {
      return NextResponse.json({ error: "That person has no home squad yet." }, { status: 400 });
    }
    if (home.squadId === squadId) {
      return NextResponse.json(
        { error: `"${body.displayName}" already belongs to this squad. Pick someone from another squad.` },
        { status: 400 },
      );
    }
    const accessUser = body.email
      ? await prisma.user.findUnique({ where: { email: body.email }, select: { title: true, deletedAt: true } })
      : null;
    if (accessUser?.deletedAt) {
      return NextResponse.json({ error: "That person was removed from Access." }, { status: 400 });
    }
    const title = personTitleOrNull(accessUser?.title) ?? "Backend";
    const { result, boardVersions } = await trackBoardVersions(() => createMappedResource(squadId, {
      type: resourceTypeFromPersonTitle(title) === "OtherSquad" ? "OtherSquad" : resourceTypeFromPersonTitle(title),
      accountId: body.accountId,
      displayName: body.displayName.trim() || home.resourceName,
      capacityHours: 0,
      intent: "borrow",
      email: body.email ?? null,
    }));
    return NextResponse.json({
      ...result,
      homeSquadName: borrowedHomeSquadLabel(home.squad?.name),
      boardVersions,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Pick a person to borrow." }, { status: 400 });
    }
    if (error instanceof PersonMembershipError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const status = typeof (error as { status?: number }).status === "number" ? (error as { status: number }).status : 503;
    const message = publicErrorMessage(error, "Could not borrow this person.");
    return NextResponse.json({ error: message }, { status });
  }
}

export const GET = withRoute("api.people.borrow.get", "Something went wrong. Please try again.", handleGET);
export const POST = withRoute("api.people.borrow.post", "Something went wrong. Please try again.", handlePOST);

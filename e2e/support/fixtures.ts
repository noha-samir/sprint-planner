/**
 * Test data for the end-to-end run. Everything created here uses the `e2e-` squad prefix and
 * `e2e-…@example.com` emails, and cleanup removes only those rows (deleting a squad cascades to
 * its board, people and history). The shared settings rows are saved before the run and written
 * back after it, so a test that edits them leaves nothing behind.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import type { E2ERole } from "./state";

export const SQUAD_PREFIX = "e2e-";
const EMAIL_PREFIX = "e2e-";
const EMAIL_DOMAIN = "@example.com";

type SettingsSnapshot = {
  board: Array<Record<string, unknown>>;
  sprint: Array<Record<string, unknown>>;
  capacity: Array<Record<string, unknown>>;
};

/** Remove every row an end-to-end run may have created (also leftovers of a stopped run). */
export const removeTestData = async (prisma: PrismaClient): Promise<void> => {
  const emails = { startsWith: EMAIL_PREFIX, endsWith: EMAIL_DOMAIN };
  // Home people keep their row when the squad goes (squadId is set to null), so remove them first.
  await prisma.personHome.deleteMany({ where: { jiraAccountId: { startsWith: SQUAD_PREFIX } } });
  await prisma.squadAccount.deleteMany({ where: { OR: [{ email: emails }, { squadId: { startsWith: SQUAD_PREFIX } }] } });
  await prisma.user.deleteMany({ where: { OR: [{ email: emails }, { squadId: { startsWith: SQUAD_PREFIX } }] } });
  await prisma.sessionVersion.deleteMany({ where: { email: emails } });
  await prisma.jiraAccount.deleteMany({ where: { email: emails } });
  await prisma.squad.deleteMany({ where: { id: { startsWith: SQUAD_PREFIX } } });
};

/** Save the shared settings rows (board, sprint and capacity settings). */
export const snapshotSettings = async (prisma: PrismaClient): Promise<SettingsSnapshot> => ({
  board: (await prisma.boardSettings.findMany()) as Array<Record<string, unknown>>,
  sprint: (await prisma.sprintSettings.findMany()) as Array<Record<string, unknown>>,
  capacity: (await prisma.capacitySettings.findMany()) as Array<Record<string, unknown>>,
});

const withoutTimestamps = (row: Record<string, unknown>) => {
  const copy = { ...row };
  delete copy.updatedAt;
  delete copy.createdAt;
  return copy;
};

/** Write the saved settings rows back as they were. */
export const restoreSettings = async (prisma: PrismaClient, snapshot: SettingsSnapshot): Promise<void> => {
  // A row the run created (none existed before) is removed again.
  await prisma.boardSettings.deleteMany({ where: { id: { notIn: snapshot.board.map((row) => row.id as number) } } });
  await prisma.sprintSettings.deleteMany({ where: { id: { notIn: snapshot.sprint.map((row) => row.id as number) } } });
  await prisma.capacitySettings.deleteMany({ where: { id: { notIn: snapshot.capacity.map((row) => row.id as number) } } });
  for (const row of snapshot.capacity) {
    await prisma.capacitySettings.update({
      where: { id: row.id as number },
      data: { reservedActivities: (row.reservedActivities as Prisma.InputJsonValue | null) ?? Prisma.DbNull },
    });
  }
  for (const row of snapshot.board) {
    const data = withoutTimestamps(row);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are written back exactly as read
    await prisma.boardSettings.update({ where: { id: row.id as number }, data: data as any });
  }
  for (const row of snapshot.sprint) {
    const data = withoutTimestamps(row);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are written back exactly as read
    await prisma.sprintSettings.update({ where: { id: row.id as number }, data: data as any });
  }
};

/**
 * Create the run's two squads and its users (one per role, plus one whose access gets turned off), and one Backend
 * developer at home on the north squad (no sign-in) for the Capacity tests.
 */
export const createTestData = async (prisma: PrismaClient, run: string) => {
  const north = `${SQUAD_PREFIX}${run}-north`;
  const south = `${SQUAD_PREFIX}${run}-south`;
  const email = (who: string) => `${EMAIL_PREFIX}${run}-${who}${EMAIL_DOMAIN}`;
  const emails: Record<E2ERole, string> = {
    admin: email("admin"),
    em: email("em"),
    editor: email("editor"),
    reviewer: email("reviewer"),
    otherEm: email("other-em"),
    revoked: email("revoked"),
  };
  await prisma.squad.create({ data: { id: north, name: `E2E North ${run}`, emEmail: emails.em } });
  await prisma.squad.create({ data: { id: south, name: `E2E South ${run}`, emEmail: emails.otherEm } });
  const users: Array<{ email: string; role: "super_admin" | "em" | "editor" | "reviewer"; squadId: string | null }> = [
    { email: emails.admin, role: "super_admin", squadId: null },
    { email: emails.em, role: "em", squadId: north },
    { email: emails.editor, role: "editor", squadId: north },
    { email: emails.reviewer, role: "reviewer", squadId: north },
    { email: emails.otherEm, role: "em", squadId: south },
    { email: emails.revoked, role: "editor", squadId: north },
  ];
  for (const user of users) {
    await prisma.user.create({ data: { ...user, title: "E2E", noHome: true } });
  }
  const developer = { email: email("dev"), accountId: `${SQUAD_PREFIX}${run}-dev`, name: `E2E Dev ${run}` };
  await prisma.user.create({
    data: { email: developer.email, role: "editor", squadId: north, title: "Backend", jiraAccountId: developer.accountId },
  });
  await prisma.jiraAccount.create({ data: { email: developer.email, accountId: developer.accountId } });
  await prisma.personHome.create({ data: { jiraAccountId: developer.accountId, squadId: north, resourceName: developer.name } });
  const realSquad = await prisma.squad.findFirst({
    where: { hidden: false, id: { not: { startsWith: SQUAD_PREFIX } } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  return { squads: { north, south, realSquadId: realSquad?.id ?? null }, emails, developer };
};

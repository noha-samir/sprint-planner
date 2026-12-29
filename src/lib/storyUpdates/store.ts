/**
 * Reads and writes the Updates log (`StoryUpdate`, soft delete) and the EM's "No" to "Make story Blocked?"
 * (`StoryBlockedAck`). Permission checks for who may write live in the routes; hiding an update checks the writer here.
 */
import "server-only";

import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { STORY_UPDATE_MAX_LENGTH, type StoryUpdateRow, type StoryUpdatesPayload } from "./shared";

/** Most updates one read returns (newest first). */
const READ_LIMIT = 5000;

const toRow = (row: {
  id: string;
  taskId: string;
  text: string;
  authorEmail: string;
  authorName: string;
  createdAt: Date;
}): StoryUpdateRow => ({
  id: row.id,
  taskId: row.taskId,
  text: row.text,
  authorEmail: row.authorEmail,
  authorName: row.authorName,
  createdAt: row.createdAt.toISOString(),
});

/** The squad's visible updates (newest first) and the EM's blocked answers. */
export const listStoryUpdates = async (squadId: string): Promise<StoryUpdatesPayload> => {
  const [updates, acks] = await Promise.all([
    prisma.storyUpdate.findMany({
      where: { squadId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: READ_LIMIT,
      select: { id: true, taskId: true, text: true, authorEmail: true, authorName: true, createdAt: true },
    }),
    prisma.storyBlockedAck.findMany({ where: { squadId }, select: { taskId: true, subtaskKeys: true } }),
  ]);
  return {
    updates: updates.map(toRow),
    blockedAcks: Object.fromEntries(acks.map((ack) => [ack.taskId, ack.subtaskKeys])),
  };
};

/** Refuse a story id that is not on this squad's board. */
const requireSquadTask = async (squadId: string, taskId: string): Promise<void> => {
  const task = await prisma.task.findFirst({ where: { squadId, id: taskId }, select: { id: true } });
  if (!task) throw new PublicError("This story is not on the board any more. Reload the page.", 404);
};

/**
 * Add an update to a story; the writer's name comes from Access Control.
 * @throws PublicError 400 for empty or too long text, 404 when the story is not on the board.
 */
export const addStoryUpdate = async (
  squadId: string,
  taskId: string,
  rawText: string,
  authorEmail: string,
): Promise<StoryUpdateRow> => {
  const text = rawText.trim();
  if (!text) throw new PublicError("Write something first.", 400);
  if (text.length > STORY_UPDATE_MAX_LENGTH) {
    throw new PublicError(`Keep it to ${STORY_UPDATE_MAX_LENGTH} characters.`, 400);
  }
  await requireSquadTask(squadId, taskId);
  const user = await prisma.user.findUnique({ where: { email: authorEmail }, select: { jiraDisplayName: true } });
  const row = await prisma.storyUpdate.create({
    data: { squadId, taskId, text, authorEmail, authorName: user?.jiraDisplayName?.trim() ?? "" },
  });
  return toRow(row);
};

/**
 * Hide an update (soft delete).
 * @param canModerate - The squad's EM or a super admin: may hide anyone's update; others only their own.
 * @throws PublicError 404 when the update is gone, 403 when it is someone else's.
 */
export const hideStoryUpdate = async (
  squadId: string,
  id: string,
  byEmail: string,
  canModerate: boolean,
): Promise<void> => {
  const row = await prisma.storyUpdate.findFirst({ where: { id, squadId, deletedAt: null }, select: { authorEmail: true } });
  if (!row) throw new PublicError("This update is already gone. Reload the page.", 404);
  if (!canModerate && row.authorEmail.toLowerCase() !== byEmail.toLowerCase()) {
    throw new PublicError("Only the writer, the squad's EM or a super admin can delete this update.", 403);
  }
  await prisma.storyUpdate.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: byEmail } });
};

/** Save the EM's "No" to "Make story Blocked?" for the blocked sub-tasks it covered. */
export const saveBlockedAck = async (
  squadId: string,
  taskId: string,
  subtaskKeys: string[],
  byEmail: string,
): Promise<void> => {
  await requireSquadTask(squadId, taskId);
  const keys = [...new Set(subtaskKeys.map((key) => key.trim()).filter(Boolean))].slice(0, 200);
  await prisma.storyBlockedAck.upsert({
    where: { squadId_taskId: { squadId, taskId } },
    create: { squadId, taskId, subtaskKeys: keys, ackBy: byEmail },
    update: { subtaskKeys: keys, ackBy: byEmail, ackAt: new Date() },
  });
};

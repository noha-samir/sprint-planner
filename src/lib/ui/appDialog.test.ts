/** Unit tests for the in-app message boxes that replace the browser's alert, confirm and prompt. */
import { describe, expect, it } from "vitest";
import { answerAppDialog, getActiveAppDialog, showAlert, showConfirm, showPrompt, subscribeAppDialogs } from "./appDialog";

const active = () => {
  const request = getActiveAppDialog();
  if (!request) throw new Error("no dialog on screen");
  return request;
};

describe("appDialog", () => {
  it("shows boxes one at a time, oldest first, and resolves each answer", async () => {
    const seen: number[] = [];
    const unsubscribe = subscribeAppDialogs(() => seen.push(getActiveAppDialog()?.id ?? 0));
    const confirmed = showConfirm({ title: "Remove?", tone: "danger" });
    const alerted = showAlert("Saved");
    expect(active()).toMatchObject({ kind: "confirm", title: "Remove?", tone: "danger" });

    answerAppDialog(active().id, true);
    await expect(confirmed).resolves.toBe(true);
    expect(active()).toMatchObject({ kind: "alert", message: "Saved" });

    answerAppDialog(active().id, null);
    await expect(alerted).resolves.toBeUndefined();
    expect(getActiveAppDialog()).toBeNull();
    expect(seen.length).toBeGreaterThanOrEqual(3);
    unsubscribe();
  });

  it("treats a cancelled question as No and a cancelled prompt as null", async () => {
    const question = showConfirm("Go on?");
    answerAppDialog(active().id, false);
    await expect(question).resolves.toBe(false);

    const typed = showPrompt({ title: "Tag", defaultValue: "a" });
    expect(active()).toMatchObject({ kind: "prompt", defaultValue: "a" });
    answerAppDialog(active().id, "backend");
    await expect(typed).resolves.toBe("backend");

    const cancelled = showPrompt("Tag");
    answerAppDialog(active().id, null);
    await expect(cancelled).resolves.toBeNull();
  });

  it("ignores an answer for a box that is not waiting", () => {
    expect(() => answerAppDialog(-1, true)).not.toThrow();
    expect(getActiveAppDialog()).toBeNull();
  });
});

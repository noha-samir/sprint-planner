/** Dashboard push dialogs: the push-conflict choice and the push confirm, each awaited as a promise. */
import { useRef, useState } from "react";
import type { listBulkSyncLeftOutStories } from "@/lib/tracker/shared";
import type { JiraPushConflictChoice, JiraPushConflictStory } from "@/components/sync/JiraPushConflictDialog";

/** What the push-conflict dialog shows. */
export type PushConflictModel = {
  eligibleCount: number;
  changed: JiraPushConflictStory[];
  leftOut: ReturnType<typeof listBulkSyncLeftOutStories>;
  statusJump: string | null;
};

/** State of the two push dialogs, with openers that resolve when the user answers. */
export const useJiraPushPrompts = () => {
  const [pushConflict, setPushConflict] = useState<PushConflictModel | null>(null);
  const pushConflictResolveRef = useRef<((choice: JiraPushConflictChoice) => void) | null>(null);
  const [pushConfirm, setPushConfirm] = useState<{ message: string; statusJump: string | null } | null>(null);
  const pushConfirmResolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  /** Open the push-conflict dialog and wait for Pull first / Push anyway / Cancel. */
  const askPushConflict = (
    eligibleCount: number,
    changed: JiraPushConflictStory[],
    leftOut: ReturnType<typeof listBulkSyncLeftOutStories>,
    statusJump: string | null,
  ): Promise<JiraPushConflictChoice> =>
    new Promise((resolve) => {
      pushConflictResolveRef.current = resolve;
      setPushConflict({ eligibleCount, changed, leftOut, statusJump });
    });

  const resolvePushConflict = (choice: JiraPushConflictChoice) => {
    pushConflictResolveRef.current?.(choice);
    pushConflictResolveRef.current = null;
    setPushConflict(null);
  };

  /** One confirm for the push and any status walk. */
  const askPushConfirm = (message: string, statusJump: string | null): Promise<boolean> =>
    new Promise((resolve) => {
      pushConfirmResolveRef.current = resolve;
      setPushConfirm({ message, statusJump });
    });

  const resolvePushConfirm = (confirmed: boolean) => {
    pushConfirmResolveRef.current?.(confirmed);
    pushConfirmResolveRef.current = null;
    setPushConfirm(null);
  };

  return { pushConflict, pushConfirm, askPushConflict, resolvePushConflict, askPushConfirm, resolvePushConfirm };
};

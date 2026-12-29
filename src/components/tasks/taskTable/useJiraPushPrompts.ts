/**
 * Dashboard push dialogs: the push-conflict choice, the push confirm and the J-1 hours Jira needs for status changes,
 * each awaited as a promise.
 */
import { useRef, useState } from "react";
import type { listBulkSyncLeftOutStories } from "@/lib/tracker/shared";
import type { JiraPushConflictChoice, JiraPushConflictStory } from "@/components/sync/JiraPushConflictDialog";
import type {
  PushProblemView,
  TransitionHoursChoice,
  TransitionHoursStoryView,
} from "@/components/sync/JiraTransitionHoursDialog";

/** What the push-conflict dialog shows. */
export type PushConflictModel = {
  eligibleCount: number;
  changed: JiraPushConflictStory[];
  leftOut: ReturnType<typeof listBulkSyncLeftOutStories>;
  statusJump: string | null;
};

/** State of the push dialogs, with openers that resolve when the user answers. */
export const useJiraPushPrompts = () => {
  const [pushConflict, setPushConflict] = useState<PushConflictModel | null>(null);
  const pushConflictResolveRef = useRef<((choice: JiraPushConflictChoice) => void) | null>(null);
  const [pushConfirm, setPushConfirm] = useState<{ message: string; statusJump: string | null } | null>(null);
  const pushConfirmResolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [transitionHours, setTransitionHours] = useState<{
    stories: TransitionHoursStoryView[];
    problems: PushProblemView[];
  } | null>(null);
  const transitionHoursResolveRef = useRef<((choice: TransitionHoursChoice) => void) | null>(null);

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

  /** The check before Push: show what stops it, or ask for the empty hours Jira needs (J-1). */
  const askTransitionHours = (
    stories: TransitionHoursStoryView[],
    problems: PushProblemView[],
  ): Promise<TransitionHoursChoice> =>
    new Promise((resolve) => {
      transitionHoursResolveRef.current = resolve;
      setTransitionHours({ stories, problems });
    });

  const resolveTransitionHours = (choice: TransitionHoursChoice) => {
    transitionHoursResolveRef.current?.(choice);
    transitionHoursResolveRef.current = null;
    setTransitionHours(null);
  };

  return {
    pushConflict,
    pushConfirm,
    transitionHours,
    askPushConflict,
    resolvePushConflict,
    askPushConfirm,
    resolvePushConfirm,
    askTransitionHours,
    resolveTransitionHours,
  };
};

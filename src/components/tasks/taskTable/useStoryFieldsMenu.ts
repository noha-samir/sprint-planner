/** Dashboard story-fields popover (story name and Jira link): draft, position, and save on close. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Task } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";

/**
 * The open story-fields popover, its draft and position. A click outside saves and closes it; Escape closes it
 * without saving; it follows its trigger on scroll and resize and closes when the trigger goes away.
 * @param updateTask - Store action that saves the edited fields.
 */
export const useStoryFieldsMenu = (updateTask: (id: string, patch: Partial<Task>) => void) => {
  const [storyFieldsOpen, setStoryFieldsOpen] = useState<{ taskId: string; trigger: HTMLElement } | null>(null);
  const [storyFieldsDraft, setStoryFieldsDraft] = useState({ storyName: "", storyLink: "" });
  const storyFieldsDraftRef = useRef(storyFieldsDraft);
  useLayoutEffect(() => {
    storyFieldsDraftRef.current = storyFieldsDraft;
  });
  const storyFieldsMenuRef = useRef<HTMLFormElement | null>(null);
  const [storyFieldsMenuPos, setStoryFieldsMenuPos] = useState({ top: 0, left: 0, width: 248 });

  const commitOpenStoryFields = useCallback(
    (close: boolean) => {
      const openId = storyFieldsOpen?.taskId;
      if (!openId) return;
      const task = usePlannerStore.getState().tasks.find((item) => item.id === openId);
      const draft = storyFieldsDraftRef.current;
      if (task) {
        const patch: Partial<Task> = {};
        if ((task.storyName ?? "") !== draft.storyName) {
          patch.storyName = draft.storyName;
        }
        if (task.storyLink !== draft.storyLink) {
          patch.storyLink = draft.storyLink;
        }
        if (Object.keys(patch).length > 0) {
          updateTask(task.id, patch);
        }
      }
      if (close) {
        setStoryFieldsOpen(null);
      }
    },
    [storyFieldsOpen, updateTask],
  );

  useEffect(() => {
    if (!storyFieldsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (storyFieldsMenuRef.current?.contains(target)) {
        return;
      }
      if (storyFieldsOpen.trigger?.isConnected && storyFieldsOpen.trigger.contains(target)) {
        return;
      }
      commitOpenStoryFields(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStoryFieldsOpen(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [storyFieldsOpen, commitOpenStoryFields]);

  useEffect(() => {
    if (!storyFieldsOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = storyFieldsOpen.trigger;
      if (!trigger?.isConnected) {
        setStoryFieldsOpen(null);
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 220), Math.min(248, window.innerWidth - 16));
      const menuHeight = storyFieldsMenuRef.current?.offsetHeight || 210;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const placeBelow = spaceBelow >= 96 || spaceBelow >= spaceAbove;
      const top = placeBelow
        ? rect.bottom + 2
        : Math.max(8, rect.top - Math.min(menuHeight, spaceAbove) - 2);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      setStoryFieldsMenuPos({ top, left, width });
    };
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [storyFieldsOpen]);

  return {
    storyFieldsOpen,
    setStoryFieldsOpen,
    storyFieldsDraft,
    setStoryFieldsDraft,
    storyFieldsMenuRef,
    storyFieldsMenuPos,
    commitOpenStoryFields,
  };
};

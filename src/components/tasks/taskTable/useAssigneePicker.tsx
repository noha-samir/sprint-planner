/** Dashboard table pickers (people, status) shown in a portal next to the cell that opened them. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AssigneePickerKind, AssigneePickerOpen } from "./helpers";

/**
 * The open table picker, its position, and the portal that renders it. A click outside closes it; it follows its
 * trigger on scroll and resize and closes when the trigger goes away.
 */
export const useAssigneePicker = () => {
  const assigneePickerRef = useRef<HTMLDivElement | null>(null);
  const [assigneePickerOpen, setAssigneePickerOpen] = useState<AssigneePickerOpen>(null);
  const [assigneePickerPos, setAssigneePickerPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 0,
    width: 180,
    maxHeight: 240,
  });

  useEffect(() => {
    if (!assigneePickerOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (assigneePickerRef.current?.contains(target)) {
        return;
      }
      if (assigneePickerOpen.trigger?.contains(target)) {
        return;
      }
      setAssigneePickerOpen(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [assigneePickerOpen]);

  /** Place the picker below its trigger, or above when there is more room there. */
  const positionAssigneePicker = (trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(
      Math.max(rect.width, 152),
      Math.min(220, Math.max(152, window.innerWidth - 16)),
    );
    const gap = 2;
    const viewportPad = 8;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPad;
    const spaceAbove = rect.top - viewportPad;
    const placeBelow = spaceBelow >= 96 || spaceBelow >= spaceAbove;
    const available = placeBelow ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(72, Math.min(280, available));
    const left = Math.min(Math.max(viewportPad, rect.left), window.innerWidth - width - viewportPad);

    // Anchor above with `bottom` so short menus sit against the trigger (not maxHeight above it).
    if (placeBelow) {
      setAssigneePickerPos({
        top: rect.bottom + gap,
        bottom: undefined,
        left,
        width,
        maxHeight,
      });
      return;
    }
    setAssigneePickerPos({
      top: undefined,
      bottom: window.innerHeight - rect.top + gap,
      left,
      width,
      maxHeight,
    });
  };

  // Keep the open picker next to its trigger while the page scrolls or resizes.
  useEffect(() => {
    if (!assigneePickerOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = assigneePickerOpen.trigger;
      if (!trigger?.isConnected) {
        setAssigneePickerOpen(null);
        return;
      }
      positionAssigneePicker(trigger);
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
  }, [assigneePickerOpen]);

  /** The picker for this cell when it is the open one, rendered in a portal; otherwise null. */
  const renderTablePickerPortal = (
    taskId: string,
    kind: AssigneePickerKind,
    content: ReactNode,
    options?: { multiselectable?: boolean; ariaLabel?: string; statusPanel?: boolean },
  ) => {
    if (!assigneePickerOpen || assigneePickerOpen.taskId !== taskId || assigneePickerOpen.kind !== kind) {
      return null;
    }
    if (typeof document === "undefined") {
      return null;
    }
    return createPortal(
      <div
        ref={assigneePickerRef}
        className={
          options?.statusPanel
            ? "task-status-picker-panel task-status-picker-panel-portal"
            : "assignee-picker-panel assignee-picker-panel-portal"
        }
        role="listbox"
        aria-multiselectable={options?.multiselectable ? true : undefined}
        aria-label={options?.ariaLabel}
        style={{
          position: "fixed",
          top: assigneePickerPos.top,
          bottom: assigneePickerPos.bottom,
          left: assigneePickerPos.left,
          width: assigneePickerPos.width,
          maxHeight: assigneePickerPos.maxHeight,
          zIndex: 1000,
        }}
      >
        {content}
      </div>,
      document.body,
    );
  };

  return { assigneePickerOpen, setAssigneePickerOpen, positionAssigneePicker, renderTablePickerPortal };
};

/** Dashboard mobile-app options popover: open state, position, and closing on outside click. */
import { useEffect, useRef, useState } from "react";

/**
 * The open mobile options popover and its position. A click outside closes it; it follows its trigger on scroll
 * and resize and closes when the trigger goes away.
 */
export const useMobileOptionsMenu = () => {
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState<{
    taskId: string;
    trigger: HTMLElement;
  } | null>(null);
  const mobileOptionsPanelRef = useRef<HTMLDivElement | null>(null);
  const [mobileOptionsPos, setMobileOptionsPos] = useState({ top: 0, left: 0, width: 260 });

  useEffect(() => {
    if (!mobileOptionsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (mobileOptionsPanelRef.current?.contains(target)) {
        return;
      }
      if (mobileOptionsOpen.trigger?.contains(target)) {
        return;
      }
      setMobileOptionsOpen(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [mobileOptionsOpen]);

  /** Place the popover under its trigger, right-aligned, inside the window. */
  const positionMobileOptions = (trigger: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(Math.max(280, rect.width), Math.min(320, window.innerWidth - 16));
    const top = Math.min(rect.bottom + 4, window.innerHeight - 140);
    const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    setMobileOptionsPos({ top, left, width });
  };

  // Keep the open popover next to its trigger while the page scrolls or resizes.
  useEffect(() => {
    if (!mobileOptionsOpen?.trigger) {
      return;
    }
    const updatePosition = () => {
      const trigger = mobileOptionsOpen.trigger;
      if (!trigger?.isConnected) {
        setMobileOptionsOpen(null);
        return;
      }
      positionMobileOptions(trigger);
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
  }, [mobileOptionsOpen]);

  return { mobileOptionsOpen, setMobileOptionsOpen, mobileOptionsPanelRef, mobileOptionsPos, positionMobileOptions };
};

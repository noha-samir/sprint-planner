/**
 * localStorage wrapper for Zustand `persist` that writes at most once per `delayMs`.
 * Typing in the board changes the store on every key press; writing the whole board to
 * localStorage each time made typing stutter. Reads see the pending value, and pending
 * writes are flushed when the page is hidden or closed, so nothing is lost on reload.
 */
import type { StateStorage } from "zustand/middleware";

/**
 * Build a throttled storage over a real one.
 * @param target - Underlying storage (localStorage in the browser).
 * @param delayMs - Longest wait before a write reaches the target.
 */
export const createThrottledStorage = (target: () => StateStorage, delayMs: number): StateStorage => {
  const pending = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const [name, value] of pending) target().setItem(name, value);
    pending.clear();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    getItem: (name) => pending.get(name) ?? target().getItem(name),
    setItem: (name, value) => {
      pending.set(name, value);
      if (!timer) timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      pending.delete(name);
      target().removeItem(name);
    },
  };
};

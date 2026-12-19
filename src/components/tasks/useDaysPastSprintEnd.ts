"use client";

import { useEffect, useState } from "react";
import { daysPastSprintWindowEnd } from "@/lib/scheduler/calendar";
import { usePlannerStore } from "@/store/usePlannerStore";

const SPRINT_ENDED_RECHECK_MS = 60_000;

/**
 * Days since the open squad's sprint window ended, re-checked every minute so a tab left open overnight updates.
 * @returns 0 until the planner store has hydrated or while the sprint is still running.
 */
export function useDaysPastSprintEnd(): number {
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const config = usePlannerStore((state) => state.config);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), SPRINT_ENDED_RECHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return hasHydrated ? daysPastSprintWindowEnd(config, now) : 0;
}

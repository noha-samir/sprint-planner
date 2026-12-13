"use client";

/**
 * React helpers to apply the light/dark color scheme and read or change the user's preference.
 */
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import {
  bindSystemColorScheme,
  commitColorSchemePreference,
  persistColorSchemePreference,
  readStoredColorSchemePreference,
  subscribeColorSchemePreference,
  type ColorSchemePreference,
} from "@/lib/ui/colorScheme";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Renders nothing. Applies the stored scheme on mount and keeps it in sync with the OS and other tabs. */
export function ColorSchemeBoot() {
  useIsoLayoutEffect(() => bindSystemColorScheme(), []);
  return null;
}

/** Current color scheme preference, and a setter that saves and applies a new one. */
export function useColorScheme(): {
  preference: ColorSchemePreference;
  setPreference: (preference: ColorSchemePreference) => void;
} {
  const [preference, setPreferenceState] = useState<ColorSchemePreference>("system");

  useIsoLayoutEffect(() => {
    setPreferenceState(readStoredColorSchemePreference());
    return subscribeColorSchemePreference(setPreferenceState);
  }, []);

  const setPreference = useCallback((next: ColorSchemePreference) => {
    persistColorSchemePreference(next);
    commitColorSchemePreference(next);
  }, []);

  return { preference, setPreference };
}

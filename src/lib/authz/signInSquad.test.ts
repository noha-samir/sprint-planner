import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberSignInSquad, takeSignInSquad } from "./signInSquad";

const fakeStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
};

describe("sign-in squad hand-off", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hands the picked squad over once", () => {
    vi.stubGlobal("sessionStorage", fakeStorage());
    rememberSignInSquad("north");
    expect(takeSignInSquad()).toBe("north");
    expect(takeSignInSquad()).toBeNull();
  });

  it("returns nothing when storage is blocked", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => rememberSignInSquad("north")).not.toThrow();
    expect(takeSignInSquad()).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { sanitizeSquadKey } from "@/lib/authz/permissions";
import { squadIdBaseFromName, squadIdFromName } from "./squadId";

describe("squad ids from names", () => {
  it("turns a name into a lower-case id with dashes", () => {
    expect(squadIdBaseFromName("Payment App")).toBe("payment-app");
    expect(squadIdBaseFromName("  R&D / Core  ")).toBe("r-d-core");
    expect(squadIdBaseFromName("Squad 2")).toBe("squad-2");
  });

  it("adds a number when the id is taken", () => {
    expect(squadIdFromName("North", ["north"])).toBe("north-2");
    expect(squadIdFromName("North", ["north", "north-2"])).toBe("north-3");
    expect(squadIdFromName("North", ["NORTH "])).toBe("north-2");
  });

  it("falls back to the lowest free squad-N for a name without letters or digits", () => {
    expect(squadIdFromName("—", ["squad-1"])).toBe("squad-2");
    expect(squadIdFromName("مدفوعات", [])).toBe("squad-1");
  });

  it("always gives an id the app accepts", () => {
    for (const name of ["A".repeat(200), "x-".repeat(50), "Team #1!", "ab"]) {
      expect(sanitizeSquadKey(squadIdFromName(name, []))).not.toBeNull();
    }
  });
});

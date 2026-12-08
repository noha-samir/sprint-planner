import { describe, expect, it } from "vitest";
import { personTitleOrNull } from "./personTitle";

describe("personTitleOrNull", () => {
  it("keeps the full title and the older short code", () => {
    expect(personTitleOrNull("Backend")).toBe("Backend");
    expect(personTitleOrNull("be")).toBe("Backend");
    expect(personTitleOrNull("QC")).toBe("Quality Control");
    expect(personTitleOrNull("EM")).toBe("Engineering Manager");
    expect(personTitleOrNull("Senior EM")).toBe("Senior Engineering Manager");
    expect(personTitleOrNull("senior_em")).toBe("Senior Engineering Manager");
  });

  it("drops a title that is not on the list", () => {
    expect(personTitleOrNull("")).toBeNull();
    expect(personTitleOrNull("Designer")).toBeNull();
    expect(personTitleOrNull(null)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { PERSON_TITLES, personTitleShortTag } from "./personTitle";

describe("personTitleShortTag", () => {
  it("maps titles to BE FE MOBILE QC PRODUCT tags", () => {
    expect(personTitleShortTag("Backend")).toBe("BE");
    expect(personTitleShortTag("Frontend")).toBe("FE");
    expect(personTitleShortTag("Mobile")).toBe("MOBILE");
    expect(personTitleShortTag("Quality Control")).toBe("QC");
    expect(personTitleShortTag("Product Manager")).toBe("PRODUCT");
    expect(personTitleShortTag("Engineering Manager")).toBe("EM");
    expect(personTitleShortTag("Senior Engineering Manager")).toBe("SEM");
  });

  it("lists titles in BE → FE → Mobile → QC → Product order first", () => {
    expect([...PERSON_TITLES].slice(0, 5)).toEqual([
      "Backend",
      "Frontend",
      "Mobile",
      "Quality Control",
      "Product Manager",
    ]);
  });
});

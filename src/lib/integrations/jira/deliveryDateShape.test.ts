import { describe, expect, it } from "vitest";
import { formatDeliveryDate } from "./deliveryDateShape";

describe("delivery date shape", () => {
  const stamp = "2026-12-02T14:15:16.811+0200";

  it("writes the calendar day in each shape and leaves an empty day as N/A", () => {
    expect(formatDeliveryDate(stamp, "iso")).toBe("2026-12-02");
    expect(formatDeliveryDate(stamp, "d-mon-y")).toBe("02 Dec 2026");
    expect(formatDeliveryDate(stamp, "mon-d-y")).toBe("Dec 02, 2026");
    expect(formatDeliveryDate(stamp, "dmy")).toBe("02/12/2026");
    expect(formatDeliveryDate(stamp, "mdy")).toBe("12/02/2026");
    expect(formatDeliveryDate(null, "d-mon-y")).toBe("-");
  });
});

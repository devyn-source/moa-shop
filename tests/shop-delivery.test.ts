import { describe, expect, it } from "vitest";
import { deliveryEstimate, productionNotice, shopDay } from "@/lib/delivery";

describe("Shop delivery estimates", () => {
  it.each([
    ["2026-12-13", 42, 0, "2027-01-24"],
    ["2026-12-14", 42, 35, "2027-03-01"],
    ["2026-12-29", 42, 35, "2027-03-16"],
    ["2026-12-29", 70, 35, "2027-04-13"],
    ["2027-01-25", 42, 35, "2027-04-12"],
    ["2027-02-06", 42, 23, "2027-04-12"],
    ["2027-02-28", 42, 1, "2027-04-12"],
    ["2027-03-01", 42, 0, "2027-04-12"],
    ["2027-03-02", 42, 0, "2027-04-13"],
  ] as const)("accounts for an approval on %s and %i regular days", (start, base, pause, date) => {
    expect(deliveryEstimate(base, start)).toMatchObject({ date, days: base + pause, pauseDays: pause });
    expect(Boolean(productionNotice(start, base))).toBe(pause > 0);
  });

  it("uses the studio date across midnight and the daylight saving change", () => {
    expect(shopDay(new Date("2027-03-01T07:59:59Z"))).toBe("2027-02-28");
    expect(shopDay(new Date("2027-03-01T08:00:00Z"))).toBe("2027-03-01");
    expect(shopDay(new Date("2027-03-16T07:00:00Z"))).toBe("2027-03-16");
    expect(deliveryEstimate(42, "2026-12-29").label).toBe("Mar 16");
  });

  it("never lists an arrival within the factory pause", () => {
    for (let i = 0; i < 185; i++) {
      const approval = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
      for (const days of [30, 38, 42, 45, 50, 52, 56, 60, 70]) {
        const eta = deliveryEstimate(days, approval).date;
        expect(eta < "2027-01-25" || eta >= "2027-03-01").toBe(true);
      }
    }
  });
});

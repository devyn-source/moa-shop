import { expect, it } from "vitest";
import { savedMix, sizeRun } from "@/lib/size-run";

const sizes = ["XS", "S", "M", "L", "XL", "XXL"];

it("keeps an exact count across size presets and incomplete totals", () => {
  for (const mix of ["curve", "even", "custom"] as const) {
    for (const qty of [0, 1, 2, 5, 10, 49, 50, 51, 99, 250, 1000, 100000]) {
      const pieces = Object.values(sizeRun(sizes, qty, mix, { M: 7, L: 13, XL: 4 }));
      expect(pieces.every(n => Number.isInteger(n) && n >= 0)).toBe(true);
      expect(pieces.reduce((sum, n) => sum + n, 0)).toBe(qty);
    }
  }
});

it("keeps excluded sizes at zero without rounding away the custom ratio", () => {
  const run = { M: 15, XL: 35 };
  expect(savedMix(sizes, run)).toBe("custom");
  expect(sizeRun(sizes, 250, "custom", run)).toEqual({ XS: 0, S: 0, M: 75, L: 0, XL: 175, XXL: 0 });
  expect(sizeRun(["OS"], 100, "custom", {})).toEqual({ OS: 100 });
});

it("recognises a saved preset, even if the total is indivisible", () => {
  for (const mix of ["curve", "even"] as const) {
    const run = sizeRun(sizes, 101, mix);
    expect(savedMix(sizes, run)).toBe(mix);
  }
});

export type SizeRun = Record<string, number>;
export type SizeMix = "curve" | "even" | "custom";

const popular: SizeRun = { XS: 5, S: 15, M: 30, L: 30, XL: 15, XXL: 5, "2XL": 5, "3XL": 3 };

// Allocate whole pieces by largest remainder. Keep the original custom
// weights while the buyer types a new total, even when it passes through 0.
export function sizeRun(sizes: string[], total: number, mix: SizeMix, custom?: SizeRun): SizeRun {
  if (!sizes.length) return {};
  const count = Math.max(0, Math.round(total));
  const useCustom = mix === "custom" && sizes.some(s => custom?.[s]);
  const weights = sizes.map(s => useCustom ? (custom?.[s] ?? 0) : mix === "even" ? 1 : (popular[s] ?? 100 / sizes.length));
  const sum = weights.reduce((a, b) => a + b, 0);
  const result: SizeRun = {};
  let remaining = count;
  const parts = sizes.map((s, i) => {
    const raw = weights[i] * count;
    result[s] = Math.floor(raw / sum);
    remaining -= result[s];
    return { size: s, fraction: raw % sum };
  });
  parts.sort((a,b) => b.fraction - a.fraction);
  for (const part of parts.slice(0, remaining)) result[part.size]++;
  return result;
}

export function savedMix(sizes: string[], run: SizeRun): SizeMix {
  const total = sizes.reduce((sum, s) => sum + (run[s] ?? 0), 0);
  for (const mix of ["curve", "even"] as const) {
    const preset = sizeRun(sizes, total, mix);
    if (sizes.every(s => preset[s] === (run[s] ?? 0))) return mix;
  }
  return "custom";
}

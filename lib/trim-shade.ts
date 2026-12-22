// The collar fabric: a slight contrast with the body. Darker on light and mid colours,
// a touch lighter on near-black, same hue.
export function trimShade(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : mx === r ? (((g - b) / d) % 6 + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const L = l < 0.2 ? l + 0.06 : l < 0.45 ? l - 0.06 : l - 0.12;
  const C = (1 - Math.abs(2 * L - 1)) * sat * 0.92, X = C * (1 - Math.abs((h % 2) - 1)), m0 = L - C / 2;
  const [a, bb, cc] = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X] : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
  return "#" + [a, bb, cc].map((v) => Math.round(Math.min(1, Math.max(0, v + m0)) * 255).toString(16).padStart(2, "0")).join("");
}

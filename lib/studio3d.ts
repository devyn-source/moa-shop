// The 3D stage: which styles have a studio model, what cloth they are cut from and
// how they are framed. Models are built at size M in real inches by
// ~/projects/moa-express-render/studio3d (prep.py), so a placement in inches lands
// where the factory puts it. Bump `v` when a model or texture file changes.
export type Fabric = "jersey" | "fleece" | "canvas" | "twill" | "nylon" | "wool";
export type Studio3DStyle = {
  model: string;
  fabric: Fabric;
  weave?: string; // material-specific map when two styles have different grain
  tileIn: number; // inches one texture tile covers
  relief: number; // how strongly the weave catches light
  roughness: number;
  sheen: number; // soft fibre glow at grazing angles
  backdropShadow?: boolean; // hanging against a studio sweep
  hang?: boolean; // garments float, accessories stand on the floor
  trimMask?: string; // second fabric (the work jacket's corduroy collar)
  detail: { url: string; halfW: number; bottom: number; top: number }; // sewing detail map and the inches it covers
  polar?: number; // resting camera tilt in degrees from straight up
};

const V = "10";
const modelVersion = (slug: string) => slug === "work-jacket" || slug === "track-jacket" ? "11" : V;
const url = (slug: string) => `/studio3d/models/${slug}.glb?v=${modelVersion(slug)}`;
// Written by ~/projects/moa-express-render/studio3d/detail.py; the numbers are the box it prints.
const sewn = (slug: string, halfW: number, bottom: number, top: number) => ({ url: `/studio3d/detail/${slug}.webp?v=${slug === "work-jacket" ? "12" : V}`, halfW, bottom, top });
export const fabricUrl = (style: Studio3DStyle) => style.weave ?? `/studio3d/${style.fabric}.webp?v=${V}`;

export const STUDIO_3D: Record<string, Studio3DStyle> = {
  "heavyweight-tee": { model: url("heavyweight-tee"), detail: sewn("heavyweight-tee", 18, -1, 29), fabric: "jersey", tileIn: 0.42, relief: 0.55, roughness: 0.92, sheen: 0.35, hang: true },
  "vintage-cut-tee": { model: url("vintage-cut-tee"), detail: sewn("vintage-cut-tee", 17, -1, 27), fabric: "jersey", tileIn: 0.46, relief: 0.6, roughness: 0.94, sheen: 0.35, hang: true },
  "heavyweight-hoodie": { model: url("heavyweight-hoodie"), detail: sewn("heavyweight-hoodie", 19, -2, 33), fabric: "fleece", tileIn: 0.5, relief: 0.6, roughness: 0.95, sheen: 0.45, hang: true },
  "work-jacket": { model: url("work-jacket"), detail: sewn("work-jacket", 18, -3, 29), fabric: "canvas", weave: "/studio3d/jacket-canvas.webp?v=1", tileIn: 1, relief: 0.94, roughness: 0.87, sheen: 0.38, backdropShadow: true, hang: true, trimMask: `/studio3d/work-jacket-collar.png?v=${V}` },
  "track-jacket": { model: url("track-jacket"), detail: sewn("track-jacket", 15, -5, 29), fabric: "nylon", tileIn: 0.9, relief: 0.48, roughness: 0.72, sheen: 0.16, backdropShadow: true, hang: true },
  "dad-hat": { model: url("dad-hat"), detail: sewn("dad-hat", 4, -1, 6), fabric: "twill", tileIn: 0.42, relief: 0.6, roughness: 0.88, sheen: 0.2, polar: 74 },
  "rib-knit-beanie": { model: url("rib-knit-beanie"), detail: sewn("rib-knit-beanie", 6, -1, 10), fabric: "wool", tileIn: 0.55, relief: 0.8, roughness: 0.96, sheen: 0.6, polar: 84 },
  "standard-tote": { model: url("standard-tote"), detail: sewn("standard-tote", 10, -1, 29), fabric: "canvas", tileIn: 0.62, relief: 0.9, roughness: 0.92, sheen: 0.15, polar: 82 },
};

export const studioStyle = (slug: string): Studio3DStyle | null => STUDIO_3D[slug] ?? null;

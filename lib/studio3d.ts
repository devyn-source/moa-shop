// The 3D stage: which styles have a studio model, what cloth they are cut from and
// how they are framed. Models are built at size M in real inches by
// ~/projects/moa-express-render/studio3d (prep.py), so a placement in inches lands
// where the factory puts it. Bump `v` when a model or texture file changes.
export type Fabric = "jersey" | "fleece" | "canvas" | "twill" | "nylon" | "wool";
export type Studio3DStyle = {
  model: string;
  fabric: Fabric;
  tileIn: number; // inches one texture tile covers
  relief: number; // how strongly the weave catches light
  roughness: number;
  sheen: number; // soft fibre glow at grazing angles
  hang?: boolean; // garments float, accessories stand on the floor
  trimMask?: string; // second fabric (the work jacket's corduroy collar)
  polar?: number; // resting camera tilt in degrees from straight up
};

const V = "7";
const url = (slug: string) => `/studio3d/models/${slug}.glb?v=${V}`;
export const fabricUrl = (f: Fabric) => `/studio3d/${f}.webp?v=${V}`;

export const STUDIO_3D: Record<string, Studio3DStyle> = {
  "heavyweight-tee": { model: url("heavyweight-tee"), fabric: "jersey", tileIn: 0.42, relief: 0.55, roughness: 0.92, sheen: 0.35, hang: true },
  "vintage-cut-tee": { model: url("vintage-cut-tee"), fabric: "jersey", tileIn: 0.46, relief: 0.6, roughness: 0.94, sheen: 0.35, hang: true },
  "heavyweight-hoodie": { model: url("heavyweight-hoodie"), fabric: "fleece", tileIn: 0.5, relief: 0.6, roughness: 0.95, sheen: 0.45, hang: true },
  "work-jacket": { model: url("work-jacket"), fabric: "canvas", tileIn: 0.5, relief: 0.75, roughness: 0.88, sheen: 0.15, hang: true, trimMask: `/studio3d/work-jacket-collar.png?v=${V}` },
  "track-jacket": { model: url("track-jacket"), fabric: "nylon", tileIn: 0.9, relief: 0.5, roughness: 0.58, sheen: 0.1, hang: true },
  "dad-hat": { model: url("dad-hat"), fabric: "twill", tileIn: 0.42, relief: 0.6, roughness: 0.88, sheen: 0.2, polar: 66 },
  "rib-knit-beanie": { model: url("rib-knit-beanie"), fabric: "wool", tileIn: 0.55, relief: 0.8, roughness: 0.96, sheen: 0.6, polar: 84 },
  "standard-tote": { model: url("standard-tote"), fabric: "canvas", tileIn: 0.62, relief: 0.9, roughness: 0.92, sheen: 0.15, polar: 82 },
};

export const studioStyle = (slug: string): Studio3DStyle | null => STUDIO_3D[slug] ?? null;

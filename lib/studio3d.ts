// Model coordinates are in inches. See scripts/build-studio.py for the
// ten review styles. Keep each camera and print origin registered to its
// size M or one-size mesh. Bump the version after a geometry change.
export type Fabric = "jersey" | "fleece" | "canvas" | "twill" | "nylon" | "wool";
// Lens targets in the existing mesh's inch space. Each detail has a
// minimum visible width and height, so narrow and wide views fit alike.
export type StudioDetail = {
  label: string;
  target: readonly [number, number, number];
  az: number;
  elevation: number;
  width: number;
  height: number;
};
const shot = (label: string, target: StudioDetail["target"], az: number, elevation: number, width: number, height: number): StudioDetail =>
  ({label, target, az, elevation, width, height});

const closeUps = {
  "heavyweight-tee": [
    shot("Collar", [0,26.45,1.15], 12,11, 12.6,9),
    shot("Sleeve", [11.8,20.75,1.05], 24,9, 12.7,13.2),
    shot("Hem", [-4.3,2.45,2.6], -13,0, 12,8)
  ],
  "vintage-cut-tee": [
    shot("Collar", [0,24.2,3.5], 12,10, 12.9,9.8),
    shot("Sleeve", [10,17,3.3], 31,3, 11.7,12.6),
    shot("Hem", [4.2,2.6,4.2], 16,2, 11,8)
  ],
  "heavyweight-hoodie": [
    shot("Hood", [0,25.92,-1.25], 22,12, 17.9,14.4),
    shot("Pocket", [0,6.25,3.22], -14,6, 22,14.6),
    shot("Cuff", [13.4,2.8,1.8], 25,6, 12,12.8)
  ],
  "work-jacket": [
    shot("Collar", [0,24.7,1.62], 19,7, 12.8,11.7),
    shot("Shoulder", [8.82,23.82,1.14], 40,12, 10.85,10.65),
    shot("Gusset", [-9.27,21.34,-2.56], -159,4, 12.1,12.6),
    shot("Chest zip", [4.9,17.91,3.67], 16,3, 9.6,8.6),
    shot("Cuff", [-12.6,1.23,.85], -164,-4, 12.9,10.7)
  ],
  "track-jacket": [
    shot("Collar", [0,24.87,-.4], 23,14, 13,10.5),
    shot("Zip", [0,24.7,2.18], -16,4, 6.4,6.8),
    shot("Drawcord", [7.3,-1.27,1.2], 24,1, 10.5,10),
    shot("Cuff", [11.83,-1.56,1.54], 19,-13, 9,8.7)
  ],
  "dad-hat": [
    shot("Crown", [0,3.08,2.36], -18,15, 4.65,3.45),
    shot("Brim", [0,.62,4.8], 24,28, 7.55,4.6),
    shot("Strap", [0,1.33,-3.44], 161,5, 5.6,3.53)
  ],
  "rib-knit-beanie": [
    shot("Crown", [0,7.47,.3], 25,19, 7.2,5.45),
    shot("Knit", [1.65,4.72,2.32], 28,3, 3.5,3.6),
    shot("Cuff", [-.86,1.94,2.4], -22,9, 6.1,5)
  ],
  "standard-tote": [
    shot("Handles", [0,20.45,.7], 19,6, 12.8,10.5),
    shot("Pocket", [0,9.3,2.1], -9,4, 12,10.5),
    shot("Base", [5.42,3.45,1.95], 32,6, 11,8.6)
  ]
};

export type Studio3DStyle = {
  details: StudioDetail[];
  model: string;
  fabric: Fabric;
  weave?: string; // material-specific map when two styles have different grain
  tileIn: number; // inches one texture tile covers
  relief: number; // how strongly the weave catches light
  roughness: number;
  sheen: number; // soft fibre glow at grazing angles
  backdropShadow?: boolean; // hanging against a studio sweep
  hang?: boolean; // garments float, accessories stand on the floor
  sample?: boolean; // Development preview only
  boxTee?: boolean; // Developed jersey panels with sewn edge coordinates
  cordCollar?: boolean; // second fabric (the work jacket's corduroy collar)
  detail?: { url: string; halfW: number; bottom: number; top: number }; // sewing detail map and the inches it covers
  polar?: number; // resting camera tilt in degrees from straight up
};

const modelVersion = (slug: string) => slug === "dad-hat" ? 15 : slug === "standard-tote" ? 20 : 23;
const url = (slug: string) => `/studio3d/models/${slug}.glb?v=${modelVersion(slug)}`;
// Written by ~/projects/moa-express-render/studio3d/detail.py; the numbers are the box it prints.
const sewn = (slug: string, halfW: number, bottom: number, top: number) => ({ url: `/studio3d/detail/${slug}.webp?v=${modelVersion(slug)}`, halfW, bottom, top });
// The second texture slot holds either a flat sewing map or the
// repeating loop structure of binding, cuffs and hem, in linear colour.
export const trimUrl = (s: Studio3DStyle) => s.cordCollar ? "/studio3d/corduroy.webp?v=1" :
  s.boxTee || s.fabric === "fleece" ||
  (s.sample && s.fabric === "canvas") ? "/studio3d/trim-rib.webp?v=1" : undefined;
export function liningUrl(style: Studio3DStyle) {
  if (style.cordCollar) return "/studio3d/blanket.webp?v=1";
  if (!style.sample) return undefined;
  if (style.fabric === "fleece") return "/studio3d/thermal.webp?v=1";
  if (style.fabric === "canvas") return "/studio3d/blanket.webp?v=1";
  return undefined;
}

export const fabricUrl = (style: Studio3DStyle) => style.weave ?? `/studio3d/${style.fabric}.webp?v=${style.fabric === "twill" ? 17 : 20}`;

export const pulloverFinish = {
  tileIn: 1.18, relief: 0.79, roughness: 0.95, sheen: 0.45, hang: true,
} as const;

export const STUDIO_3D: Record<string, Studio3DStyle> = {
  "heavyweight-tee": { details: closeUps["heavyweight-tee"], model: url("heavyweight-tee"), boxTee: true, polar: 90, fabric: "jersey", tileIn: 1.06, relief: 0.62, roughness: 0.92, sheen: 0.35, backdropShadow: true, hang: true },
  "vintage-cut-tee": { details: closeUps["vintage-cut-tee"], model: url("vintage-cut-tee"), boxTee: true, polar: 90, fabric: "jersey", tileIn: 1.06, relief: 0.62, roughness: 0.92, sheen: 0.35, backdropShadow: true, hang: true },
  "heavyweight-hoodie": { details: closeUps["heavyweight-hoodie"], model: url("heavyweight-hoodie"), fabric: "fleece", polar: 90, ...pulloverFinish, backdropShadow: true },
  "work-jacket": { details: closeUps["work-jacket"], model: url("work-jacket"), fabric: "canvas", weave: "/studio3d/jacket-canvas.webp?v=5", tileIn: 1.26, relief: 0.91, roughness: 0.88, sheen: 0.47, backdropShadow: true, hang: true, cordCollar: true, polar: 90 },
  "track-jacket": { details: closeUps["track-jacket"], model: url("track-jacket"), fabric: "nylon", tileIn: 1.32, relief: 0.49, roughness: 0.93, sheen: 0.027, polar: 90, backdropShadow: true, hang: true },
  "dad-hat": { details: closeUps["dad-hat"], model: url("dad-hat"), detail: sewn("dad-hat", 4, -1, 6), fabric: "twill", tileIn: 1.28, relief: 0.86, roughness: 0.88, sheen: 0.2, polar: 74 },
  "rib-knit-beanie": { details: closeUps["rib-knit-beanie"], model: url("rib-knit-beanie"), fabric: "wool", tileIn: .91, relief: 0.69, roughness: 0.96, sheen: 0.6, polar: 84 },
  "standard-tote": { details: closeUps["standard-tote"], model: url("standard-tote"), fabric: "canvas", tileIn: 2.31, relief: 0.78, roughness: 0.94, sheen: 0.24, polar: 90 },
};

export const studioStyle = (slug: string): Studio3DStyle | null => STUDIO_3D[slug] ?? null;

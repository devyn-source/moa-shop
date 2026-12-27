import { readFile } from "node:fs/promises";
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import specs from "@/lib/garment-specs.generated.json";
import manifests from "@/lib/plates.generated.json";
import { STUDIO_3D } from "@/lib/studio3d";

it.each(["heavyweight-tee", "vintage-cut-tee"] as const)("fits %s, artwork and proof views to the M pattern", async (slug) => {
  const style = STUDIO_3D[slug];
  expect(style.boxTee).toBe(true);
  expect(style.fabric).toBe("jersey");
  const bytes = await readFile("public" + style.model.split("?")[0]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByProperty("isMesh", true) as Mesh;
  const { position, uv, color } = mesh.geometry.attributes;
  const medium = (name: string) => specs[slug].sizeChart.poms.find(p => p.name === name && !p._assumed)!.bySize.M;
  const points = Array.from({ length: position.count }, (_, i) => ({
    p: new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
    u: (uv.getX(i) - .5) * 64, v: (uv.getY(i) - .5) * 64,
    part: Math.round(color.getY(i) * 255), front: color.getZ(i) > .5, back: color.getW(i) > .5,
  }));
  const box = new Box3().setFromPoints(points.map(q => q.p));
  const mid = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
  const length = medium("BODY LENGTH");
  expect(size.y).toBeCloseTo(length, 0);
  // Both cuts hang on the same form, even though the vintage has a wider chest.
  expect(size.z).toBeGreaterThan(6);
  expect(size.z).toBeLessThan(7);
  expect(size.x / size.y).toBeCloseTo(slug === "vintage-cut-tee" ? .99 : 1.06, 2);
  expect(points.every(q => q.part === 0 ? q.front !== q.back : !q.front && !q.back)).toBe(true);
  const neck = points.filter(q => q.part === 64);
  expect(Math.max(...neck.map(q => Math.abs(q.p.x))) * 2).toBeCloseTo(medium("NECK WIDTH"), 2);
  expect(Math.min(...neck.map(q => q.p.y))).toBeCloseTo(length - medium("FRONT NECK DROP"), 2);
  expect(Math.max(...neck.map(q => q.v))).toBeCloseTo(medium("COLLAR HEIGHT"), 2);
  mesh.material = new MeshBasicMaterial({ side: DoubleSide });
  for (const sign of [-1, 1]) {
    const cuff = points.filter(q => q.part === 32 && q.p.x * sign > 0 && q.v < .005);
    cuff.sort((a,b) => a.u - b.u);
    const tip = cuff[cuff.length - 1], underarm = cuff[0].p;
    expect(tip.u).toBeCloseTo(medium("SLEEVE OPENING"), 2);
    // The cuffs keep their different girths but hang at a common angle.
    // Both mouths stay open, and their inner edges just clear the side seam.
    const pitch = Math.atan2(sign * (tip.p.x - underarm.x), tip.p.y - underarm.y);
    expect(Math.abs(56 - pitch * 180 / Math.PI)).toBeLessThan(2);
    const depth = cuff.map(q => q.p.z);
    expect(Math.max(...depth) - Math.min(...depth)).toBeGreaterThan(1.8);
    const panel = points.filter(q => q.part === 0 && Math.abs(q.p.y - underarm.y) < .12);
    const clearance = sign * underarm.x - Math.max(...panel.map(q => sign * q.p.x));
    expect(clearance).toBeGreaterThan(0);
    expect(clearance).toBeLessThan(.12);

    // Looking into the mouth of each sleeve must reveal the inside of
    // its nearest fold. An inverted layer here shows a bright triangle.
    for (const h of [.75, 1.4, 2.15]) {
      const eye = new Vector3(20 * sign, underarm.y + h, underarm.z);
      const ray = new Raycaster(eye, new Vector3(-sign, 0, 0), 0, 16);
      const [hit] = ray.intersectObject(mesh);
      expect(hit.face!.normal.x * sign).toBeLessThan(-.5);
      expect(Math.round(color.getY(hit.face!.a) * 255)).toBe(32);
    }
  }
  const inseam = points.filter(q => q.part === 32 && q.u < .005 && q.p.x > 0);
  const chestY = inseam.reduce((a,b) => a.v > b.v ? a : b).p.y - 1;
  for (const side of ["front", "back"] as const) {
    const panel = points.filter(q => q[side]);
    // Measure along the sewn row, including the folded side return.
    const level = panel.reduce((a,b) => Math.abs(a.p.y - chestY) < Math.abs(b.p.y - chestY) ? a : b).p.y;
    const row = panel.filter(q => Math.abs(q.p.y - level) < .004).sort((a,b) => a.u - b.u);
    const measured = row.slice(1).reduce((s,q,i) => s + q.p.distanceTo(row[i].p), 0);
    expect(measured).toBeCloseTo(medium("CHEST, 1 IN BELOW ARMHOLE"), 2);
    expect(panel.every(q => Math.abs(q.p.y + q.v - length) < .005)).toBe(true);
    const centre = panel.filter(q => Math.abs(q.u) <= 6 && q.v > 6 && q.v < 20);
    expect(centre.length).toBeGreaterThan(1000);
    // A tape travels farther over the slub jersey folds than the camera
    // projection. Check the direction too, so a stretched print fails.
    const maxTakeUp = slug === "vintage-cut-tee" ? .19 : .1;
    for (const q of centre) {
      const along = side === "front" ? q.u : -q.u;
      const takeUp = (along - q.p.x) * Math.sign(along);
      if (takeUp < -.005 || takeUp > maxTakeUp) throw Error("Print no longer follows the developed panel");
    }
    const lens = manifests[slug].views[side];
    const scale = lens.w / Math.max(size.x, size.y * .8) / 1.12;
    expect(lens.pxPerIn).toBeCloseTo(scale, 4);
    expect(lens.hpsY).toBeCloseTo(lens.h / 2 - (length - mid.y) * scale, 3);
    expect(lens.cfX).toBeCloseTo(lens.w / 2 + (side === "front" ? -1 : 1) * mid.x * scale, 3);
  }
});

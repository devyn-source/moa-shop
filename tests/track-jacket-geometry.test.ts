import { readFile } from "node:fs/promises";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import specs from "@/lib/garment-specs.generated.json";
import manifests from "@/lib/plates.generated.json";
import { STUDIO_3D } from "@/lib/studio3d";

it("keeps the finished nylon mesh, print inches and proof lens in register", async () => {
  const slug = "track-jacket";
  const style = STUDIO_3D[slug];
  expect(style.fabric).toBe("nylon");
  expect(style.polar).toBe(90);
  const bytes = await readFile("public" + style.model.split("?")[0]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const parts = scene.getObjectsByProperty("isMesh", true) as Mesh[];
  const cloth = parts.find(p => !Array.isArray(p.material) && p.material.name === "fabric")!;
  const { position, uv, color } = cloth.geometry.attributes;
  const chart = specs[slug].sizeChart.poms;
  const medium = (name: string) => chart.find(row => row.name === name && !row._assumed)!.bySize.M;
  const points = Array.from({length: position.count}, (_, i) => ({
    p: new Vector3().fromBufferAttribute(position, i).applyMatrix4(cloth.matrixWorld),
    u: (uv.getX(i) - .5) * 64, v: (uv.getY(i) - .5) * 64,
    part: Math.round(255 * color.getY(i)), front: color.getZ(i) > .5, back: color.getW(i) > .5,
  }));
  function tape(rows: typeof points, axis: "u" | "v") {
    rows.sort((a,b) => a[axis]-b[axis]);
    return rows.slice(1).reduce((sum, row, i) => sum+row.p.distanceTo(rows[i].p), 0);
  }
  const hps = medium("FRONT BODY LENGTH");
  const chestY = hps-medium("ARMHOLE DROP")-1;
  const box = new Box3().setFromPoints(points.map(q=>q.p));
  const mid = box.getCenter(new Vector3()), span = box.getSize(new Vector3());
  // Front photo silhouette, measured from the outside of each sleeve.
  // These proportions constrain the pose only. Tape checks use the size chart.
  expect(Math.abs(span.x/span.y - .845)).toBeLessThan(.018);
  expect(Math.abs(mid.x)).toBeLessThan(.03);
  for (const side of ["front","back"] as const) {
    const panel = points.filter(q => q[side]);
    const centre = panel.filter(q => Math.abs(q.p.x)<.003);
    const target = side === "front" ? hps-medium("FRONT NECK DROP") : medium("BACK BODY LENGTH");
    expect(Math.abs(tape(centre,"v")-target)).toBeLessThan(.01);
    expect(Math.abs(centre.at(-1)!.v-centre[0].v)).toBeCloseTo(target,2);
    const row = panel.filter(q => Math.abs(q.p.y-chestY)<.003);
    expect(tape(row,"u")).toBeCloseTo(medium("CHEST, 1 IN BELOW ARMHOLE"),2);
    expect(row.at(-1)!.u-row[0].u).toBeCloseTo(medium("CHEST, 1 IN BELOW ARMHOLE"),2);
    const lens = manifests[slug].views[side];
    const scale = lens.h/(Math.max(span.x*1.25,span.y)*1.12);
    expect(lens.pxPerIn).toBeCloseTo(scale,4);
    expect(lens.hpsY).toBeCloseTo(lens.h/2-(hps-mid.y)*scale,3);
    expect(lens.cfX).toBeCloseTo(lens.w/2+(side==="front"?-1:1)*mid.x*scale,3);
  }
  for (const sign of [-1,1]) {
    const half = points.filter(q=>sign*q.p.x>0);
    const arm = half.filter(q=>q.part===32);
    const bottom = Math.min(...arm.map(q=>q.p.y));
    const wrist = arm.filter(q=>Math.abs(q.v)<.003);
    expect(bottom).toBeLessThan(0);
    expect(tape(wrist,"u")/2).toBeCloseTo(medium("SLEEVE OPENING RELAX"),2);
    expect(tape(arm.filter(q=>Math.abs(q.p.y-chestY)<.003),"u")/2).toBeCloseTo(medium("BICEP"),2);
    const welt = half.filter(q=>q.part===112 && Math.abs(q.u)<.003);
    expect(Math.abs(tape(welt,"v")-medium("POCKET OPENING"))).toBeLessThan(.025);
    expect(arm.concat(welt).every(q=>!q.front && !q.back)).toBe(true);
  }
});

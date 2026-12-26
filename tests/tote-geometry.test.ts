import { readFile } from "node:fs/promises";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import specs from "@/lib/garment-specs.generated.json";
import manifests from "@/lib/plates.generated.json";
import { STUDIO_3D } from "@/lib/studio3d";

it("registers the two tote pockets to the rim and masks both straps, the base and the gusset floor", async () => {
  const slug = "standard-tote";
  const bytes = await readFile("public" + STUDIO_3D[slug].model.split("?")[0]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByProperty("isMesh", true) as Mesh;
  const {position, color, uv} = mesh.geometry.attributes;
  const bodyHeight = specs[slug].sizeChart.poms.find(p => p.name === "BODY HEIGHT")!.bySize.ONE;
  const points = Array.from({length:position.count}, (_,i) => ({
    p: new Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld),
    u: (uv.getX(i) - .5)*64, v: (uv.getY(i) - .5)*64,
    part: Math.round(color.getY(i)*255), front: color.getZ(i) > .5, back: color.getW(i) > .5,
  }));
  const box = new Box3().setFromPoints(points.map(q => q.p));
  const centre = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
  const straps = points.filter(q => q.part === 64 && q.p.y < 15);
  expect(straps.length).toBeGreaterThan(1000);
  expect(Math.min(...straps.map(q => Math.abs(q.p.x)))).toBeCloseTo(3.38,1);
  expect(points.every(q => q.part === 0 || q.part === 48 ? q.front !== q.back : !q.front && !q.back)).toBe(true);
  // Above the rim the back loop should show inside the front one.
  // Check both edges to catch accidental strap narrowing in projection.
  const lifted = points.filter(q => q.part === 64 && q.p.y > bodyHeight);
  expect(lifted.every(q => Math.abs(q.p.z) > .025)).toBe(true);
  const band = lifted.filter(q => q.p.x > 0 && Math.abs(q.p.y - bodyHeight - .82) < .074);
  const near = band.filter(q => q.p.z > 0).map(q => q.p.x);
  const far = band.filter(q => q.p.z < 0).map(q => q.p.x);
  expect(near.length).toBeGreaterThan(10);
  expect(far.length).toBeGreaterThan(10);
  expect(Math.min(...near) - Math.min(...far)).toBeGreaterThan(.34);
  expect(Math.max(...near) - Math.max(...far)).toBeGreaterThan(.28);
  for (const side of ["front","back"] as const) {
    const pocket = points.filter(q => q[side] && q.part === 48);
    expect(pocket.length).toBeGreaterThan(1000);
    expect(pocket.every(q => Math.abs(q.p.y + q.v - bodyHeight) < .005)).toBe(true);
    expect(pocket.every(q => Math.abs(q.p.x - (side === "front" ? q.u : -q.u)) < .005)).toBe(true);
    const lens = manifests[slug].views[side];
    const scale = lens.w / Math.max(size.x, size.y * .8) / 1.12;
    expect(lens.pxPerIn).toBeCloseTo(scale, 4);
    expect(lens.hpsY).toBeCloseTo(lens.h / 2 - (bodyHeight - centre.y) * scale, 3);
    expect(lens.cfX).toBeCloseTo(lens.w / 2 + (side === "front" ? -1 : 1) * centre.x * scale, 3);
  }
});

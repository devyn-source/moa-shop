import { cutPoint } from "./garment-cut";
import { readFile } from "node:fs/promises";
import { Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { developments, previewConfig } from "@/lib/development-styles";
import { STUDIO_3D } from "@/lib/studio3d";

async function loadCloth(url: string) {
  const glb = await readFile("public" + url.split("?")[0]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(glb).buffer, "");
  scene.updateMatrixWorld(true);
  const cloth = scene.getObjectsByProperty("isMesh", true)
    .find(m => (m as Mesh).geometry.hasAttribute("_scatter")) as Mesh;
  const { position, color } = cloth.geometry.attributes;
  const points = new Map<number, Vector3[]>();
  for (let i = 0; i < position.count; i++) {
    const part = Math.round(color.getY(i) * 255);
    if (!points.has(part)) points.set(part, []);
    points.get(part)!.push(cutPoint(cloth, i));
  }
  return points;
}

it("uses the same rest pattern before posing the fleece panels for both pullovers", async () => {
  const hoodie = STUDIO_3D["heavyweight-hoodie"];
  const quarter = previewConfig(developments.find(x => x.code === "QZP101")!);
  for (const prop of ["fabric", "tileIn", "roughness", "relief", "sheen", "polar"] as const)
    expect(quarter[prop]).toBe(hoodie[prop]);

  const [a, b] = await Promise.all([loadCloth(hoodie.model), loadCloth(quarter.model)]);
  // Body, rib, cuff turn and sleeve. Meshopt can reorder or weld a few
  // vertices, so compare in garment space, independent of index order.
  for (const part of [0, 12, 13, 32]) {
    const source = a.get(part)!, target = b.get(part)!;
    expect(source.length).toBeGreaterThan(10000);
    expect(Math.abs(source.length - target.length) / source.length).toBeLessThan(.001);
    // Bin along height. Adjacent bins cover rounding at a bin boundary.
    const rows = new Map<number, Vector3[]>();
    for (const point of target) {
      const y = Math.floor(point.y * 100);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push(point);
    }
    let maxDistance = 0;
    for (let i = 0; i < source.length; i += 37) {
      const sample = source[i], y = Math.floor(sample.y * 100);
      let nearest = Infinity;
      for (let row = y - 1; row <= y + 1; row++)
        for (const p of rows.get(row) ?? []) nearest = Math.min(nearest, sample.distanceToSquared(p));
      maxDistance = Math.max(maxDistance, Math.sqrt(nearest));
    }
    expect(maxDistance, "panel " + part).toBeLessThan(.003);
  }
  expect(a.has(48) && a.has(64)).toBe(true); // Pouch and hood
  expect(b.has(48) || b.has(64)).toBe(false);
  expect(b.has(52) && b.has(56)).toBe(true); // Stand and zip facing
});

it("keeps the nylon shell matte under the studio lights", () => {
  const track = STUDIO_3D["track-jacket"];
  expect(track.fabric).toBe("nylon");
  expect(track.roughness).toBeGreaterThan(.9);
  expect(track.sheen).toBeLessThan(.05);
});

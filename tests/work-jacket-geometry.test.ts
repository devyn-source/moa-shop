import { readFile } from "node:fs/promises";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import specs from "@/lib/garment-specs.generated.json";
import manifests from "@/lib/plates.generated.json";

it("keeps the shipped jacket at size M and in register with its tech pack", async () => {
  const bytes = await readFile("public/studio3d/models/work-jacket.glb");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const parts = scene.getObjectsByProperty("isMesh", true) as Mesh[];
  const byMaterial = (name: string) => parts.find(m => !Array.isArray(m.material) && m.material.name === name);
  expect(byMaterial("metal")).toBeDefined();
  const fabric = byMaterial("fabric")!;
  const { position, color } = fabric.geometry.attributes;
  const triangles = fabric.geometry.index!.array;
  const points = Array.from({ length: position.count }, (_, i) =>
    new Vector3().fromBufferAttribute(position, i).applyMatrix4(fabric.matrixWorld));

  // Sum the segments cut by a horizontal tape through the outer torso.
  // Sleeve, facing and trim triangles have neither front nor back print flags.
  function circumference(y: number) {
    let length = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const first = triangles[i];
      if (color.getZ(first) <= .5 && color.getW(first) <= .5) continue;
      let hit: Vector3 | undefined;
      for (let j = 0; j < 3; j++) {
        const a = points[triangles[i + j]], b = points[triangles[i + (j + 1) % 3]];
        if ((a.y < y) === (b.y < y)) continue;
        const p = a.clone().lerp(b, (y - a.y) / (b.y - a.y));
        if (hit) length += hit.distanceTo(p);
        hit = p;
      }
    }
    return length;
  }

  const chart = specs["work-jacket"].sizeChart.poms;
  const medium = (name: string) => chart.find(row => row.name === name)!.bySize.M;
  const shoulder = medium("FRONT BODY LENGTH, FROM HPS");
  const underarm = shoulder - medium("ARMHOLE");
  // Stay just above the turn of the hem to avoid quantized boundary vertices.
  expect(Math.abs(circumference(.005) - medium("SWEEP"))).toBeLessThan(.015);
  expect(Math.abs(circumference(underarm - 7) - medium("WAIST, 7 IN BELOW ARMHOLE"))).toBeLessThan(.015);
  expect(Math.abs(circumference(underarm - 1) - medium("CHEST, 1 IN BELOW ARMHOLE"))).toBeLessThan(.015);

  const box = new Box3().setFromPoints(points);
  const mid = box.getCenter(new Vector3());
  for (const side of ["front", "back"] as const) {
    const plate = manifests["work-jacket"].views[side];
    const scale = plate.w / (box.getSize(new Vector3()).x * 1.12);
    expect(plate.pxPerIn).toBeCloseTo(scale, 3);
    expect(plate.cfX).toBeCloseTo(plate.w / 2 + (side === "front" ? -1 : 1) * mid.x * scale, 2);
    expect(plate.hpsY).toBeCloseTo(plate.h / 2 - (shoulder - mid.y) * scale, 2);
  }
});

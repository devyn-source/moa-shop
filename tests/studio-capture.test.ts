import { readFile } from "node:fs/promises";
import { Mesh, Texture } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { developments, previewConfig } from "@/lib/development-styles";
import { STUDIO_3D } from "@/lib/studio3d";
import { captureUrls } from "@/components/studio3d/study";
import { garmentUniforms, makeGarmentMaterial } from "@/components/studio3d/material";

const shots = [
  ["heavyweight-tee", "TEE101"], ["vintage-cut-tee", "TEE102"],
  ["heavyweight-hoodie", "HDY101", "HDYprofile"], ["quarter-zip", "QZP101", "QZPprofile"],
  ["work-jacket", "JKT101", "JKTprofile"], ["track-jacket", "TKJ101", "TKJprofile"],
  ["hooded-petrol-jacket", "HJK101", "HJKprofile"], ["rib-knit-beanie", "BNI101"],
];
const style = (slug: string) => STUDIO_3D[slug] ?? previewConfig(developments.find(s => s.slug === slug)!);

it.each(shots)("registers the generated views on the cloth for %s", async (slug, front, side) => {
  const config = style(slug);
  const sources = captureUrls(config);
  expect(sources).toEqual([front, side].filter(Boolean).map(name => "/studio3d/captures/" + name + ".png"));
  for (const src of sources) {
    const data = await readFile("public" + src);
    expect(data.toString("ascii", 1, 4)).toBe("PNG");
    expect(Math.min(data.readUInt32BE(16), data.readUInt32BE(20))).toBeGreaterThanOrEqual(1024);
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const glb = await readFile("public" + config.model.split("?")[0]);
  const { scene } = await loader.parseAsync(new Uint8Array(glb).buffer, "");
  const meshes = scene.getObjectsByProperty("isMesh", true) as Mesh[];
  const cloth = meshes.find(m => m.geometry.hasAttribute("_scatter"))!;
  const { position, color, _cut, _angle, _photo, _profile, uv } = cloth.geometry.attributes;
  expect(_cut.count).toBe(position.count);
  expect(!!_angle).toBe(!!side);
  if (side) expect(_angle.count).toBe(position.count);
  expect(_photo.count).toBe(position.count);
  expect(uv.count).toBe(position.count);
  expect(!!_profile).toBe(!!side);
  for (const m of meshes) if (m !== cloth) expect(m.geometry.hasAttribute("_photo")).toBe(false);
  let coverage = 0, left = 0, right = 0, spill = 0;
  for (let i = 0; i < position.count; i++) {
    if (_photo.getZ(i) > .5) coverage++;
    if (!_profile || _profile.getZ(i) <= .5) continue;
    if (Math.round(color.getY(i) * 255) !== (slug === "track-jacket" ? 8 : 32)) spill++;
    if (position.getX(i) < 0) left++;
    else right++;
  }
  expect(coverage).toBeGreaterThan(.1 * position.count);
  expect(spill).toBe(0);
  if (side) expect(Math.min(left, right)).toBeGreaterThan(1000);
  const u = garmentUniforms(new Texture(), config, new Texture(), side ? new Texture() : undefined);
  const mat = makeGarmentMaterial(u, config);
  expect(mat.defines?.USE_PHOTO).toBe(1);
  expect(!!mat.defines?.USE_PROFILE).toBe(!!side);
  mat.dispose();
});

it("retains the regular materials for accessories without a study", () => {
  for (const slug of ["five-panel-snapback", "standard-tote", "dad-hat"]) {
    const config = style(slug);
    expect(captureUrls(config)).toEqual([]);
    const mat = makeGarmentMaterial(garmentUniforms(new Texture(), config), config);
    expect(mat.defines?.USE_PHOTO).toBeUndefined();
    mat.dispose();
  }
});

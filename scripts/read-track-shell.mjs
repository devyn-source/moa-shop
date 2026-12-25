// Read the fitted MOA shell, before the raglan experiment. Preserve its
// original index buffer, linear vertex shading and unfolded print inches.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Matrix3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const revision = "97a5402bf715ff87e5324aa299bb7b4186c54b61";
const bytes = execFileSync("git", ["show", revision + ":public/studio3d/models/track-jacket.glb"], { maxBuffer: 4e6 });
const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, "");
scene.updateMatrixWorld(true);
const shell = scene.getObjectsByProperty("isMesh", true).find(o => o.material.name === "fabric");
const { position, normal, color, uv } = shell.geometry.attributes;
const normals = new Matrix3().getNormalMatrix(shell.matrixWorld);
const data = new Float32Array(12 * position.count);
const v = new Vector3();
for (let i = 0; i < position.count; i++) {
  v.fromBufferAttribute(position, i).applyMatrix4(shell.matrixWorld).toArray(data, i * 12);
  v.fromBufferAttribute(normal, i).applyMatrix3(normals).normalize().toArray(data, i * 12 + 3);
  data.set([64 * (uv.getX(i) - .5), 64 * (uv.getY(i) - .5),
    color.getX(i), color.getY(i), color.getZ(i), color.getW(i)], i * 12 + 6);
}
writeFileSync(join(process.argv[2], "fabric.bin"), data);
writeFileSync(join(process.argv[2], "fabric.idx"), new Uint32Array(shell.geometry.index.array));

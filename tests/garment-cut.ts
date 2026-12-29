import { BufferAttribute, Mesh, Vector3 } from "three";

// The artwork coordinates refer to the original panels, before the garment
// is posed for the camera. _CUT stores signed 1/1024" offsets from y=14".
export function cutPoint(mesh: Mesh, index: number) {
  const p = new Vector3().fromBufferAttribute(mesh.geometry.getAttribute("_cut"), index);
  p.multiplyScalar(32767 / 1024);
  p.y += 14;
  return p;
}

export function restoreCutForRaycast(mesh: Mesh) {
  const count = mesh.geometry.attributes.position.count;
  const rest = new Float32Array(count * 3);
  const inv = mesh.matrixWorld.clone().invert();
  for (let i = 0; i < count; i++) cutPoint(mesh, i).applyMatrix4(inv).toArray(rest, i * 3);
  mesh.geometry.setAttribute("position", new BufferAttribute(rest, 3));
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
}

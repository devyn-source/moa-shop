import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { setStudioDepth, studioDepthRadius } from "@/components/studio3d/sample-studio";

describe("Shop camera depth", () => {
  it("keeps two layers of a pressed tee hem distinct in the full product view", () => {
    const size = new Vector3(30, 28, 6);
    const radius = studioDepthRadius(size, false);
    // At long focal lengths, adjacent layers used to resolve to the
    // same depth and the inside of the facing showed through the front.
    for (const aspect of [.5, .8, 1.4, 2]) {
      const lens = new PerspectiveCamera(3, aspect);
      const d = Math.max(size.x / aspect, size.y) * 1.12 / (2 * Math.tan(Math.PI / 120));
      setStudioDepth(lens, d, radius);
      lens.updateProjectionMatrix();
      const depth = (z: number) => {
        const p = new Vector3(0, 0, -z).applyMatrix4(lens.projectionMatrix);
        return Math.round((p.z + 1) * .5 * 65535);
      };
      // A .024 inch return is the thinnest seam at the side of the vintage tee.
      expect(depth(d + .024) - depth(d)).toBeGreaterThan(10);
      expect(depth(d - radius + 1)).toBeGreaterThan(0);
      expect(depth(d + radius - 1)).toBeLessThan(65535);
    }
  });

  it("keeps the floor and crown inside the frame when inspecting the snap", () => {
    const camera = new PerspectiveCamera(3, .75);
    const size = new Vector3(8, 5, 11);
    const radius = studioDepthRadius(size, true);
    const target = new Vector3(0, -2, -3.5);
    const d = 42;
    setStudioDepth(camera, d, radius + target.length());
    const floorCorner = new Vector3(7, -2.506, 8.5);
    for (const point of [floorCorner, new Vector3(0, 2.5, 0)]) {
      expect(camera.near).toBeLessThan(d - point.distanceTo(target));
      expect(camera.far).toBeGreaterThan(d + point.distanceTo(target));
    }
    setStudioDepth(camera, 11, radius + target.length());
    expect(camera.near).toBeGreaterThan(0);
    expect(camera.far).toBeGreaterThan(camera.near);
  });
});

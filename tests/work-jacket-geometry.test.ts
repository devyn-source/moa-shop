import { cutPoint, restoreCutForRaycast } from "./garment-cut";
import { readFile } from "node:fs/promises";
import { Box3, DoubleSide, Mesh, Raycaster, Vector3 } from "three";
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
  const metal = byMaterial("metal")!.geometry.attributes.color;
  const shade = Array.from({ length: metal.count }, (_, i) => metal.getX(i));
  expect(shade.some(v => v < .18)).toBe(true);
  expect(shade.some(v => v > .93)).toBe(true);
  expect(shade.every((v,i) =>
    v === metal.getY(i) && v === metal.getZ(i) && metal.getW(i) === 1)).toBe(true);
  const fabric = byMaterial("fabric")!;
  const { position, color } = fabric.geometry.attributes;
  const triangles = fabric.geometry.index!.array;
  const points = Array.from({ length: position.count }, (_, i) =>
    cutPoint(fabric, i));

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

  // A grazing lining used to leave a dark patch below the back collar.
  // Shoot from behind the cloth, with both faces visible as in the studio.
  const box = new Box3().setFromObject(fabric, true);
  restoreCutForRaycast(fabric);
  if (Array.isArray(fabric.material)) throw Error("Expected one cloth material");
  fabric.material.side = DoubleSide;
  for (const x of [-1.2, 0, 1.2]) {
    for (const y of [26.45, 26.98]) {
      const ray = new Raycaster(new Vector3(x, y, -15), new Vector3(0, 0, 1));
      const hit = ray.intersectObject(fabric, false)[0];
      expect(color.getW(hit.face!.a)).toBeGreaterThan(.5);
    }
  }

  // UVs on the sleeve measure around the tube and along its outside.
  // Exclude the turned-in return, whose UVs are all zero.
  const uv = fabric.geometry.attributes.uv;
  const along = (i: number) => 64 * (uv.getY(i) - .5);
  const around = (i: number) => 64 * (uv.getX(i) - .5);
  const sleeve = new Set<number>();
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i], b = triangles[i+1], c = triangles[i+2];
    if (Math.round(color.getY(a)*255) !== 32) continue;
    if (Math.max(along(a), along(b), along(c)) > .01) sleeve.add(a).add(b).add(c);
  }
  for (const sign of [-1, 1]) {
    const arm = [...sleeve].filter(i => points[i].x*sign > 0);
    // Each pleat is a continuous strip sewn between the central body
    // and sleeve. Check both edges after compression, not just the
    // outside silhouette. Panel 48 is the folded back gusset.
    const join = new Set(arm.map(i => points[i].toArray().join(",")));
    for (const face of [1,-1]) {
      const part = face === 1 ? 16 : 48;
      const panel = points.filter((p,i) => p.x*sign > 0 && Math.round(color.getY(i)*255) === part);
      const body = new Set(points.filter((p,i) =>
        (face === 1 ? color.getZ(i) : color.getW(i)) > .5 && p.x*sign > 0
      ).map(p => p.toArray().join(",")));
      for (const edge of [body,join]) {
        const shared = panel.filter(p => p.y > 19.6 && p.z*face > 0 && edge.has(p.toArray().join(",")));
        const ys = shared.map(p => p.y);
        expect(Math.min(...ys)).toBeLessThan(20);
        expect(Math.max(...ys)).toBeGreaterThan(25);
        expect(new Set(ys).size).toBeGreaterThan(20);
      }
      // Cast through the top lip and return. An underarm poking
      // through the pleat used to break the line at the bicep.
      const probes = [[17.6,9.49],[18.8,9.45],[19.6,9.4],[21,9.3],[23,9.1],[24,9.01]];
      // On the back, check the narrow return at both ends of the
      // gusset as well. A visible outer face can conceal a crossed fold.
      if (part === 48) probes.push([16.6,9.56], [22,9.31], [24.6,8.98], [25,8.82]);
      for (const [y,x] of probes) {
        const ray = new Raycaster(new Vector3(sign*x,y,face*15),new Vector3(0,0,-face));
        const hits = ray.intersectObject(fabric,false);
        const layers = hits.map(h => Math.round(color.getY(h.face!.a)*255));
        expect(layers[0], `face ${face} at ${x}, ${y}`).toBe(part);
        if (part === 48) {
          expect(layers.slice(0,3)).toEqual([part,part,32]);
          expect(hits[1].distance - hits[0].distance).toBeGreaterThan(.06);
          expect(hits[2].distance - hits[1].distance).toBeGreaterThan(.06);
        }
      }
    }

    // Visual check of the studio pose only. The wrist sits forward
    // of the upper arm with an open cuff in side view.
    const zRange = (height: number) => {
      const zs = arm.filter(i => Math.abs(along(i)-height) < .003).map(i => points[i].z);
      const lo = Math.min(...zs), hi = Math.max(...zs);
      return { centre: (lo+hi)*.5, depth: hi-lo };
    };
    const bicep = medium("SLEEVE LENGTH") - 2*1.37 - 1;
    const wrist = zRange(0);
    expect(wrist.depth).toBeGreaterThan(2);
    expect(wrist.centre - zRange(bicep).centre).toBeGreaterThan(2);

    function ring(height: number) {
      const row = arm.filter(i => Math.abs(along(i)-height) < .003).sort((a,b) => around(a)-around(b));
      expect(points[row[0]].distanceTo(points[row.at(-1)!])).toBeLessThan(.003);
      return row.slice(1).reduce((sum, i, k) => sum + points[i].distanceTo(points[row[k]]), 0);
    }
    expect(ring(0)).toBeCloseTo(medium("SLEEVE OPENING, CLOSED"), 2);
    expect(ring(bicep)).toBeCloseTo(medium("BICEP, 1 IN BELOW ARMHOLE"), 2);
    const outer = arm.filter(i => Math.abs(around(i)) < .003).sort((a,b) => along(a)-along(b));
    // Studio pose only. Sample both upper arms against the outline
    // traced from the front and back at the same collar-to-hem scale.
    // Hold the attachment high even if sleeve length still passes.
    function edgeAt(value: number, axis: (i: number) => number) {
      const k = outer.findIndex(i => axis(i) >= value);
      const a = outer[k-1], b = outer[k];
      return points[a].clone().lerp(points[b], (value-axis(a))/(axis(b)-axis(a)));
    }
    expect(edgeAt(medium("SLEEVE LENGTH"), along).y).toBeCloseTo(22.36, 1);
    for (const [y, halfWidth] of [[0,17.48], [8,15.45], [14,13.74], [19.5,12.14],
      [22.75,11.06], [24,10.14], [25.5,8.82]]) {
      const x = edgeAt(y, i => points[i].y).x * sign;
      expect(Math.abs(x-halfWidth)).toBeLessThan(.12);
    }

    // Follow the seam at the cuff mark around the tube. It dips
    // over the front of the wrist and rises to the rear vent.
    const cuffAt = (angle: number) => {
      const face = arm.filter(i => Math.abs(around(i)-angle*2.2) < .003)
        .sort((a,b) => along(a)-along(b));
      const stop = medium("SLEEVE CUFF HEIGHT");
      const above = face.findIndex(i => along(i) >= stop);
      expect(above).toBeGreaterThan(0);
      const a = face[above-1], b = face[above];
      return points[a].clone().lerp(points[b],(stop-along(a))/(along(b)-along(a))).y;
    };
    const back = cuffAt(3*Math.PI/2);
    expect(cuffAt(Math.PI/2)).toBeLessThan(.32);
    // The front rolls under the wrist before it meets the return.
    const dip = cuffAt(2*Math.PI*22/76);
    expect(dip).toBeLessThan(cuffAt(2*Math.PI*12/76)-.33);
    expect(dip).toBeLessThan(cuffAt(2*Math.PI*34/76)-.26);
    expect(back).toBeGreaterThan(cuffAt(2*Math.PI*66/76) + .25);
    expect(cuffAt(2*Math.PI*51/76)).toBeGreaterThan(back + .4);

    for (const datum of ["SLEEVE CUFF HEIGHT", "SLEEVE LENGTH"]) {
      const stop = medium(datum);
      let run = 0;
      for (let k = 1; k < outer.length; k++) {
        const a = outer[k-1], b = outer[k];
        const fraction = Math.min(1, (stop-along(a))/(along(b)-along(a)));
        run += points[a].distanceTo(points[b])*fraction;
        if (along(b) >= stop) break;
      }
      expect(run).toBeCloseTo(stop, 2);
    }
  }

  // Follow triangle edges between the midpoints of the two end tacks.
  // The shortest path in this uniform grid stays on the centre row.
  for (const sign of [-1, 1]) {
    const next = new Map<number, Set<number>>();
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i];
      if (Math.round(color.getY(a)*255) !== 128 || points[a].y > 12 || points[a].x*sign <= 0) continue;
      for (let k = 0; k < 3; k++) {
        const v = triangles[i+k];
        if (!next.has(v)) next.set(v, new Set());
        next.get(v)!.add(triangles[i+(k+1)%3]).add(triangles[i+(k+2)%3]);
      }
    }
    const sorted = [...next.keys()].sort((a,b) => around(a)-around(b));
    // Group a whole end before finding its middle. Several adjacent
    // vertices can tie for the extremum after UV quantization.
    const midpoint = (end: number) => {
      const row = sorted.filter(i => Math.abs(around(i)-around(end)) < .045)
        .sort((a,b) => points[a].y-points[b].y);
      return row[Math.floor(row.length/2)];
    };
    const start = midpoint(sorted[0]), stop = midpoint(sorted.at(-1)!);
    const queue = [start], lengths = new Map([[start, 0]]);
    for (const i of queue) {
      if (i === stop) break;
      for (const j of next.get(i)!) {
        if (lengths.has(j)) continue;
        lengths.set(j, lengths.get(i)! + points[i].distanceTo(points[j]));
        queue.push(j);
      }
    }
    expect(lengths.get(stop)).toBeCloseTo(medium("BOTTOM POCKET LENGTH"), 1);
  }

  // A missing channel would mute the jacket's moving light on WebGL.
  const bend = fabric.geometry.getAttribute("_bend");
  expect(bend.count).toBe(position.count);
  expect(bend.normalized).toBe(true);
  expect(points.some((_,i) => bend.getX(i) > .6)).toBe(true);
  expect(points.some((_,i) => bend.getX(i) < .4)).toBe(true);

  const mid = box.getCenter(new Vector3());
  for (const side of ["front", "back"] as const) {
    const plate = manifests["work-jacket"].views[side];
    const scale = plate.w / (box.getSize(new Vector3()).x * 1.12);
    expect(plate.pxPerIn).toBeCloseTo(scale, 3);
    expect(plate.cfX).toBeCloseTo(plate.w / 2 + (side === "front" ? -1 : 1) * mid.x * scale, 2);
    expect(plate.hpsY).toBeCloseTo(plate.h / 2 - (shoulder - mid.y) * scale, 2);
  }
});

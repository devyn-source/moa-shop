import { cutPoint } from "./garment-cut";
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
    p: cutPoint(cloth, i),
    u: (uv.getX(i) - .5) * 64, v: (uv.getY(i) - .5) * 64,
    part: Math.round(255 * color.getY(i)), front: color.getZ(i) > .5, back: color.getW(i) > .5,
  }));
  const hps = medium("FRONT BODY LENGTH");
  const box = new Box3().setFromPoints(points.map(q=>q.p));
  const size = box.getSize(new Vector3());
  const posed = new Box3().setFromObject(cloth, true);
  const mid = posed.getCenter(new Vector3()), span = posed.getSize(new Vector3());
  expect(Math.abs(size.x/size.y - .845)).toBeLessThan(.018);
  expect(Math.abs(mid.x)).toBeLessThan(.03);

  const index = cloth.geometry.index!;
  // A single vertex with an active flag can put part of a graphic
  // on the outer sleeve as the UVs interpolate through the chest.
  let wraps = 0, leaks = 0;
  for (let i = 0; i < index.count; i += 3) {
    const tri = [0,1,2].map(j => points[index.getX(i+j)]);
    if (tri.some((a,j) => {
      const b = tri[(j+1)%3];
      return Math.abs(a.u-b.u) > 2*a.p.distanceTo(b.p)+.1;
    })) {
      wraps++;
      if (tri.some(p => p.front || p.back)) leaks++;
    }
  }
  expect(wraps).toBeGreaterThan(0);
  expect(leaks).toBe(0);

  // The recovered shell is triangulated, with no regular rows at the
  // placement coordinates. Interpolate the actual triangle under each
  // corner just as the shader does, including the reversed back side.
  function onSurface(side: "front" | "back", u: number, v: number) {
    for (let i = 0; i < index.count; i += 3) {
      const a = points[index.getX(i)], b = points[index.getX(i+1)], c = points[index.getX(i+2)];
      if (!a[side] || !b[side] || !c[side]) continue;
      const wa = (b.u-u)*(c.v-v)-(c.u-u)*(b.v-v);
      const wb = (c.u-u)*(a.v-v)-(a.u-u)*(c.v-v);
      const wc = (a.u-u)*(b.v-v)-(b.u-u)*(a.v-v);
      const sum = wa+wb+wc;
      if (Math.abs(sum)<1e-8 || Math.min(wa/sum,wb/sum,wc/sum)<-1e-6) continue;
      return a.p.clone().multiplyScalar(wa/sum).addScaledVector(b.p,wb/sum).addScaledVector(c.p,wc/sum);
    }
    throw Error("Missing print surface at " + [side,u,v].join(" "));
  }
  for (const side of ["front","back"] as const) {
    const sign = side === "front" ? 1 : -1;
    for (const x of [-4.5,4.5]) {
      const centre = onSurface(side,x,7.5);
      const left = onSurface(side,x-1.75,7.5), right = onSurface(side,x+1.75,7.5);
      expect(sign*centre.z).toBeGreaterThan(3);
      expect(Math.abs(centre.x - x*sign)).toBeLessThan(.08);
      expect(Math.abs(centre.y - (hps-7.5))).toBeLessThan(.25);
      expect(left.distanceTo(right)).toBeCloseTo(3.5,1);
      expect(centre.distanceTo(onSurface(side,x,11))).toBeCloseTo(3.5,1);
    }
    const lens = manifests[slug].views[side];
    const scale = lens.h/(Math.max(span.x*1.25,span.y)*1.12);
    expect(lens.pxPerIn).toBeCloseTo(scale,4);
    expect(lens.hpsY).toBeCloseTo(lens.h/2-(hps-mid.y)*scale,3);
    expect(lens.cfX).toBeCloseTo(lens.w/2+(side==="front"?-1:1)*mid.x*scale,3);
  }
  for (const sign of [-1,1]) {
    const half = points.filter(q=>sign*q.p.x>0);
    const band = half.filter(q=>q.part===32);
    const cord = half.filter(q=>q.part===80);
    expect(cord.length).toBeGreaterThan(0);
    expect(Math.min(...cord.map(q=>q.p.y))).toBeLessThan(-4);
    expect(Math.max(...cord.map(q=>q.p.y))).toBeGreaterThan(0);
    expect(band.length).toBeGreaterThan(0);
    // In the tilted cuff plane, integrate projected widths over half
    // a turn to get the perimeter of a taut measuring tape (Cauchy).
    const k = .157, scale = Math.hypot(1,k);
    const along = band.map(({p})=>(sign*p.x+k*p.y)/scale);
    const up = band.map(({p})=>(p.y-k*sign*p.x)/scale);
    const range = (q: number[]) => Math.max(...q)-Math.min(...q);
    expect(range(up)).toBeCloseTo(medium("CUFF HEIGHT"),2);
    let perimeter = 0;
    for (let j=0; j<180; j++) {
      const angle = Math.PI*j/180;
      const c = Math.cos(angle), s = Math.sin(angle);
      perimeter += range(band.map(({p},i)=>along[i]*c+p.z*s))*Math.PI/180;
    }
    expect(perimeter/2).toBeCloseTo(medium("SLEEVE OPENING RELAX"),2);
  }
  expect(points.filter(q=>q.part!==0).every(q=>!q.front && !q.back)).toBe(true);
  const tape = points.filter(q=>q.part===96);
  expect(Math.min(...tape.map(q=>q.p.y))).toBeLessThan(.2);
  expect(Math.max(...tape.map(q=>q.p.y))).toBeGreaterThan(hps);
  const metal = parts.find(p=>!Array.isArray(p.material) && p.material.name==="metal")!;
  const pos = metal.geometry.attributes.position;
  const trim = Array.from({length:pos.count},(_,i)=>new Vector3().fromBufferAttribute(pos,i).applyMatrix4(metal.matrixWorld));
  // Check both slider tabs separately from the narrower teeth.
  const tabs = trim.filter(p=>Math.abs(p.x)>.1 && Math.abs(p.x)<.17);
  expect(tabs.some(p=>p.y<-.5)).toBe(true);
  expect(tabs.some(p=>p.y>hps-.6)).toBe(true);
});

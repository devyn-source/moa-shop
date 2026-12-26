"use client";

// The 3D stage: the garment at true size, turned by dragging, with the artwork on
// the cloth. In placement mode the artwork itself can be dragged and resized; it
// reports inches, the same numbers the photo mockup and the factory sheet use.
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF, useTexture } from "@react-three/drei";
import { MeshBVH, acceleratedRaycast } from "three-mesh-bvh";
import * as THREE from "three";
import type { PlatePlacement, PlateView } from "@/lib/plates";
import { fabricUrl, type Studio3DStyle, type StudioDetail } from "@/lib/studio3d";
import { trimShade } from "@/lib/trim-shade";
import { capBounds, capContact, capElevation, capOutline, lightSamples, toteContact } from "./sample-studio";
import { artTextures, garmentUniforms, makeGarmentMaterial, MAX_ART } from "./material";

type MoveCamera = (factor: number, fit?: PlateView, detailView?: StudioDetail) => void;
export type StageHandle = { inspectArt: (side: PlateView) => void; exportPng: () => Promise<Blob>; snapshot: (view: PlateView, closeUp?: boolean) => Promise<Blob>; zoom: (factor: number) => void; fit: (side: PlateView) => void; inspect: (view: StudioDetail) => void };
export type GarmentStageProps = {
  config: Studio3DStyle;
  hex: string;
  heather?: boolean;
  placements: PlatePlacement[];
  view: PlateView;
  editable?: boolean;
  selectedId?: string | null;
  badIds?: string[];
  onChange?: (next: PlatePlacement[]) => void;
  onSelect?: (id: string) => void;
  onFacing?: (view: PlateView) => void; // the shopper turned the garment to its other side
  onReady?: () => void;
  onError?: () => void;
  handleRef?: Ref<StageHandle>;
  label?: string;
  expanded?: boolean;
  onDetail?: (detail: boolean) => void;
  spin?: boolean; // turn slowly until someone takes hold of it
};

const METHOD: Record<string, number> = { screen_print: 0, embroidery: 1, rubber_applique: 2 };
const clothTextures = (s: Studio3DStyle) => s.detail ? [fabricUrl(s), s.detail.url] : [fabricUrl(s)];
const fieldOfView = (style: Studio3DStyle) => style.sample ? 3 : style.fabric === "nylon" || style.boxTee || (style.fabric === "canvas" && !style.cordCollar) ? 10 : style.cordCollar ? 14 : 22;
const still = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const round8 = (n: number) => Math.round(n * 8) / 8;

type Parts = { cloth: THREE.BufferGeometry; metal: THREE.BufferGeometry | null; box: THREE.Box3 };

// Compressed model -> plain buffers in inches, with print coordinates in `uv`.
function useParts(url: string): Parts {
  const { scene } = useGLTF(url, false, true);
  return useMemo(() => {
    scene.updateMatrixWorld(true);
    let cloth: THREE.BufferGeometry | null = null, metal: THREE.BufferGeometry | null = null;
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
      const src = mesh.geometry, g = new THREE.BufferGeometry(), n = src.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), data = new Float32Array(n * 4);
      const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
      const P = src.attributes.position, N = src.attributes.normal, U = src.attributes.uv, C = src.attributes.color;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, i * 3);
        uv[i * 2] = (U.getX(i) - 0.5) * 64; uv[i * 2 + 1] = (U.getY(i) - 0.5) * 64;
        data[i * 4] = C.getX(i); data[i * 4 + 1] = C.getY(i); data[i * 4 + 2] = C.getZ(i); data[i * 4 + 3] = C.getW(i);
      }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("aData", new THREE.BufferAttribute(data, 4));
      // Preserve the packed, normalized angular visibility from Blender.
      if (src.attributes._bend) g.setAttribute("aBend", src.attributes._bend);
      g.setIndex(src.index ? new THREE.BufferAttribute(new Uint32Array(src.index.array), 1) : null);
      if ((mesh.material as THREE.Material).name === "metal") {
        g.setAttribute("color", g.attributes.aData);
        metal = g;
      } else cloth = g;
    });
    const c = cloth! as THREE.BufferGeometry; c.computeBoundingBox();

    return { cloth: c, metal, box: c.boundingBox!.clone() };
  }, [scene]);
}

type Drag = { id: string; mode: "move" | "size"; du: number; dv: number };

function Garment(props: GarmentStageProps & { controls: React.RefObject<{ enabled: boolean } | null>; parts: Parts }) {
  const { config, hex, heather, placements, editable, selectedId, badIds, onChange, onSelect, onReady, parts, controls } = props;
  const { gl, camera, invalidate, raycaster } = useThree();
  const [fabric, sewn] = useTexture(clothTextures(config));
  const uniforms = useMemo(() => {
    fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping; fabric.colorSpace = THREE.NoColorSpace; fabric.anisotropy = 8; fabric.needsUpdate = true;
    const u = garmentUniforms(fabric, config), d = config.detail;
    if (d && sewn) {
      sewn.colorSpace = THREE.NoColorSpace; sewn.anisotropy = 8; sewn.needsUpdate = true;
      u.uDetail.value = sewn; u.uBox.value.set(d.halfW, d.bottom, d.top, 1);
    }
    return u;
  }, [fabric, sewn, config]);
  const material = useMemo(() => makeGarmentMaterial(uniforms, config), [uniforms, config]);
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh>(null);
  // Colour change: a short dye fade rather than a hard cut.
  const target = useMemo(() => new THREE.Color(hex), [hex]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current || still()) { material.color.copy(target); first.current = false; }
    const lum = config.sample ? target.g : 0.2126 * target.r + 0.7152 * target.g + 0.0722 * target.b;
    material.sheenColor.copy(target).lerp(new THREE.Color("#ffffff"), 0.18).multiplyScalar(lum < 0.06 ? (config.fabric === "twill" && !config.sample ? .97 : .68) : .35);
    uniforms.uHeather.value = heather ? 1 : 0;
    uniforms.uTrimColor.value.set(trimShade(hex));
    invalidate();
  }, [target, hex, heather, material, uniforms, invalidate, config.fabric, config.sample]);
  useFrame((_, dt) => {
    const c = material.color; if (c.equals(target)) return;
    c.lerp(target, 1 - Math.exp(-Math.min(dt, 0.05) * 11));
    if (Math.abs(c.r - target.r) + Math.abs(c.g - target.g) + Math.abs(c.b - target.b) < 0.002) c.copy(target);
    invalidate();
  });

  // Artwork textures, kept by URL.
  const arts = useRef(new Map<string, ReturnType<typeof artTextures>>());
  const [loaded, setLoaded] = useState(0);
  const urls = placements.map((p) => p.artUrl).join("|");
  useEffect(() => {
    let dead = false;
    const want = new Set(urls ? urls.split("|") : []);
    arts.current.forEach((t, u) => { if (!want.has(u)) { t.color.dispose(); t.mask.dispose(); arts.current.delete(u); } });
    want.forEach((u) => {
      if (arts.current.has(u)) return;
      const img = new Image(); img.crossOrigin = "anonymous";
      img.onerror = () => { if (!dead) props.onError?.(); };
      img.onload = () => { if (dead) return; try { arts.current.set(u, artTextures(img, Math.min(8, gl.capabilities.getMaxAnisotropy()))); setLoaded((n) => n + 1); } catch { props.onError?.(); } };
      img.src = u;
    });
    return () => { dead = true; };
  }, [urls, gl]);
  useEffect(() => { const m = arts.current; return () => { m.forEach((t) => { t.color.dispose(); t.mask.dispose(); }); m.clear(); }; }, []);

  const [drag, setDrag] = useState<Drag | null>(null);
  const rectOf = useCallback((p: PlatePlacement) => {
    const a = arts.current.get(p.artUrl); if (!a) return null;
    return { u: (p.piece === 2 ? -1 : 1) * p.fromCfIn, v: p.belowHpsIn, w: p.widthIn, h: p.widthIn / a.aspect, side: p.piece === 2 ? 2 : 1 };
  }, []);
  useEffect(() => {
    for (let i = 0; i < MAX_ART; i++) {
      const p = placements[i], r = p && rectOf(p), m = uniforms.uMeta.value[i];
      if (!p || !r) { m.set(0, 0, 0, 0); continue; }
      const a = arts.current.get(p.artUrl)!;
      uniforms.uArt.value[i] = a.color; uniforms.uMask.value[i] = a.mask;
      uniforms.uRect.value[i].set(r.u, r.v, r.w, r.h);
      const bad = badIds?.includes(p.id);
      m.set(r.side, METHOD[p.method ?? "screen_print"] ?? 0, bad ? 2 : editable && p.id === selectedId ? 1 : 0, ((p.rotDeg ?? 0) * Math.PI) / 180);
    }
    const d = drag && placements.find((p) => p.id === drag.id);
    uniforms.uGuide.value = d ? (d.piece === 2 ? 2 : 1) : 0;
    invalidate();
  }, [placements, loaded, badIds, editable, selectedId, drag, uniforms, rectOf, invalidate]);

  // What is under the pointer: the artwork, one of its corners, or plain cloth.
  const pick = useCallback((uv: THREE.Vector2, side: number, tol: number): Drag | null => {
    for (let i = placements.length - 1; i >= 0; i--) {
      const p = placements[i], r = rectOf(p); if (!r || r.side !== side) continue;
      const dx = Math.abs(uv.x - r.u) - r.w / 2, dy = Math.max(r.v - uv.y, uv.y - r.v - r.h);
      if (p.id === selectedId && Math.abs(dx) < tol && Math.abs(dy) < tol) return { id: p.id, mode: "size", du: 0, dv: 0 };
      if (dx <= 0 && dy <= 0) return { id: p.id, mode: "move", du: uv.x - r.u, dv: uv.y - r.v };
    }
    return null;
  }, [placements, rectOf, selectedId]);
  const sideAt = (e: { face?: THREE.Face | null }) => {
    const d = parts.cloth.attributes.aData; const f = e.face; if (!f) return 0;
    return d.getZ(f.a) > 0.5 ? 1 : d.getW(f.a) > 0.5 ? 2 : 0;
  };
  const inchPerPx = () => { const cam = camera as THREE.PerspectiveCamera; return (2 * cam.position.length() * Math.tan((cam.fov * Math.PI) / 360)) / gl.domElement.clientHeight; };

  const live = useRef({ placements, onChange }); live.current = { placements, onChange };
  useEffect(() => {
    if (!drag) return;
    const el = gl.domElement, p2 = new THREE.Vector2();
    const move = (e: PointerEvent) => {
      const b = el.getBoundingClientRect(); p2.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      raycaster.setFromCamera(p2, camera); const hit = mesh.current && raycaster.intersectObject(mesh.current, false)[0]; if (!hit?.uv) return;
      const now = live.current.placements.find((p) => p.id === drag.id); if (!now || sideAt(hit) !== (now.piece === 2 ? 2 : 1)) return;
      const sign = now.piece === 2 ? -1 : 1;
      const next = drag.mode === "size"
        ? { ...now, widthIn: Math.min(14, Math.max(0.5, round8(2 * Math.abs(hit.uv.x - sign * now.fromCfIn)))) }
        : (() => { const u = (hit.uv!.x - drag.du) * sign; return { ...now, fromCfIn: Math.abs(u) < 0.3 ? 0 : round8(u), belowHpsIn: Math.max(0, round8(hit.uv!.y - drag.dv)) }; })();
      if (next.widthIn !== now.widthIn || next.fromCfIn !== now.fromCfIn || next.belowHpsIn !== now.belowHpsIn) live.current.onChange?.(live.current.placements.map((p) => (p.id === now.id ? next : p)));
    };
    const up = () => { setDrag(null); if (controls.current) controls.current.enabled = true; el.style.cursor = ""; };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, gl, camera, raycaster]);

  // Defer the acceleration structure until it can help with artwork.
  useEffect(() => {
    if (editable && placements.length && !parts.cloth.boundsTree) parts.cloth.boundsTree = new MeshBVH(parts.cloth);
  }, [editable, placements.length, parts]);
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (!editable || !onChange || !e.uv) return;
    const d = pick(e.uv, sideAt(e), inchPerPx() * (e.pointerType === "touch" ? 22 : 11)); if (!d) return;
    e.stopPropagation(); if (controls.current) controls.current.enabled = false;
    onSelect?.(d.id); setDrag(d); gl.domElement.style.cursor = d.mode === "size" ? "nwse-resize" : "grabbing";
  };
  const onHover = (e: ThreeEvent<PointerEvent>) => {
    if (drag || !e.uv) return;
    const d = editable ? pick(e.uv, sideAt(e), inchPerPx() * 11) : null;
    gl.domElement.style.cursor = d ? (d.mode === "size" ? "nwse-resize" : "move") : "";
  };

  const told = useRef(false);
  const artReady = placements.every(p => arts.current.has(p.artUrl));
  useEffect(() => { told.current = false; invalidate(); }, [urls, artReady, invalidate]);
  useFrame(() => { if (artReady && !told.current) { told.current = true; onReady?.(); } });

  return (
    <group>
      <mesh name="studio-cloth" ref={(m) => { mesh.current = m; if (m) m.raycast = acceleratedRaycast; }} geometry={parts.cloth} material={material} onPointerDown={editable && placements.length ? onDown : undefined} onPointerMove={editable && placements.length ? onHover : undefined} onPointerOut={editable && placements.length ? () => { if (!drag) gl.domElement.style.cursor = ""; } : undefined} />
      {parts.metal ? <mesh geometry={parts.metal} castShadow>
        <meshStandardMaterial color={config.sample ? (config.fabric === "canvas" ? "#d9ab6e" : "#dedddb") : config.cordCollar ? "#ceb48c" : config.fabric === "nylon" ? "#e3e1da" : "#a9a6a0"} vertexColors={!!config.sample || !!config.cordCollar || config.fabric === "nylon"}
          metalness={config.sample ? .87 : 1} roughness={config.cordCollar ? .30 : config.fabric === "nylon" ? .25 : .34} envMapIntensity={config.cordCollar ? 1.12 : 1} side={THREE.DoubleSide} />
      </mesh> : null}
    </group>
  );
}

const canvasTote = (s: Studio3DStyle) => s.fabric === "canvas" && !s.sample && !s.cordCollar;

function FloorContact({ floor, tote }: { floor:number; tote:boolean }) {
  const shadow = useMemo(() => tote ? toteContact(floor) : capContact(floor), [floor,tote]);
  useEffect(() => () => {
    shadow.geometry.dispose();
    shadow.material.dispose();
  }, [shadow]);
  return <primitive object={shadow} />;
}

// Light rig and camera. The rig turns with the camera, so the garment reads as
// turning on a stand under fixed studio light and the back is lit like the front.
function Rig({ config, box, cap, view, controls, onFacing, zoomRef, spin, expanded, onDetail }: Pick<GarmentStageProps,"expanded"|"onDetail"> & { spin?: boolean; config: Studio3DStyle; cap?: THREE.BufferGeometry; box: THREE.Box3; view: PlateView; controls: React.RefObject<any>; onFacing?: (v: PlateView) => void; zoomRef: React.RefObject<MoveCamera> }) {
  const { camera, size, scene, invalidate, gl } = useThree();
  const rig = useRef<THREE.Group>(null);
  const bag = canvasTote(config);
  const softLight = config.sample || bag;
  useLayoutEffect(() => {
    if (softLight && rig.current) return lightSamples(gl,scene,rig.current);
  }, [softLight, gl, scene]);

  const outline = useMemo(() => cap && capOutline(cap,box.getCenter(new THREE.Vector3())), [cap,box]);
  const { centre, dist } = useMemo(() => {
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), t = Math.tan((fieldOfView(config) * Math.PI) / 360), aspect = size.width / Math.max(1, size.height);
    if (config.sample) {
      const bounds = outline && capBounds(outline,0,THREE.MathUtils.degToRad(90-(config.polar ?? 90)));
      const height = Math.max(bounds?.height ?? s.y, (bounds?.width ?? s.x) / aspect);
      return { centre:c, dist: height*1.12/(2*t) };
    }
    const m = config.hang ? 1.16 : config.fabric === "canvas" ? 1.19 : 1.3;
    const pol = ((config.polar ?? 87) * Math.PI) / 180, tall = s.y * Math.sin(pol) + s.z * Math.cos(pol); // height as the camera sees it, looking down
    return { centre: c, dist: Math.max((tall * m) / 2 / t, (Math.max(s.x, s.z * 0.9) * m) / 2 / (t * aspect)) + s.z / 2 };
  }, [box, size.width, size.height, config, outline]);
  // A small logo needs the same close framing on a long sleeve and a cap.
  const nearest = Math.min(dist * .22, 2.5 / Math.tan(THREE.MathUtils.degToRad(fieldOfView(config) / 2)));
  const restAngle = (side: PlateView) => THREE.MathUtils.degToRad(
    outline ? 90 - capElevation(side === "back" ? Math.PI : 0) : config.polar ?? 87
  );
  const anim = useRef<{ az: number; pol: number; d: number } | null>(null);
  const held = useRef(false);
  useEffect(() => { if (spin) invalidate(); }, [spin, invalidate]);
  const facing = useRef<PlateView>(view), booted = useRef(false);
  const sph = useMemo(() => new THREE.Spherical(), []), off = useMemo(() => new THREE.Vector3(), []);
  const focus = () => (controls.current?.target as THREE.Vector3 | undefined) ?? centre;
  const put = (r: number, pol: number, az: number) => {
    off.setFromSphericalCoords(r, pol, az);
    camera.position.copy(focus()).add(off);
    camera.lookAt(focus());
  };
  const detail = useRef(false);
  // A tap can arrive before the expanded canvas has had its first
  // ResizeObserver callback. Keep its target through the size change.
  const shot = useRef<StudioDetail | null>(null);
  const frameShot = (q: StudioDetail) => {
    const height = Math.max(q.height, q.width * size.height / size.width);
    const radius = height / (2 * Math.tan(THREE.MathUtils.degToRad(fieldOfView(config) / 2)));
    anim.current = null;
    refocus(new THREE.Vector3(...q.target));
    put(THREE.MathUtils.clamp(radius, nearest, dist*.9),
      THREE.MathUtils.degToRad(90-q.elevation), THREE.MathUtils.degToRad(q.az));
    controls.current?.update();
    invalidate();
  };
  const shift = useMemo(() => new THREE.Vector3(), []);
  const refocus = (point: THREE.Vector3) => {
    const target = focus();
    if (target === centre) return;
    camera.position.add(shift.subVectors(point, target));
    target.copy(point);
  };

  useEffect(() => {
    const az = view === "back" ? Math.PI : 0, polar = restAngle(view);
    if (!booted.current) { controls.current?.target.copy(centre); booted.current = true; facing.current = view; put(dist, polar, az - (still() || config.sample ? 0 : 0.75)); anim.current = { az, pol: polar, d: dist }; invalidate(); return; }
    if (facing.current !== view) { facing.current = view; anim.current = { az, pol: polar, d: dist }; invalidate(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  useEffect(() => {
    if (!booted.current) return;
    if (expanded && shot.current) { frameShot(shot.current); return; }
    shot.current = null;
    off.copy(camera.position).sub(focus()); sph.setFromVector3(off);
    refocus(centre);
    if (anim.current && !expanded) anim.current.d = dist;
    put(dist, sph.phi, sph.theta); controls.current?.update(); invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist, expanded, size.width, size.height]);

  useImperativeHandle(zoomRef, () => (f, fit, detailView) => {
    shot.current = detailView ?? null;
    if (detailView) {
      const side = Math.abs(detailView.az) > 90 ? "back" : "front";
      facing.current = side;
      frameShot(detailView);
      onFacing?.(side);
      return;
    }
    off.copy(camera.position).sub(focus()); sph.setFromVector3(off);
    if (fit) {
      refocus(centre);
      facing.current = fit;
      anim.current = { az: fit === "back" ? Math.PI : 0, pol: restAngle(fit), d: dist };
    } else {
      const d = (anim.current?.d ?? sph.radius) * f;
      anim.current = { az: anim.current?.az ?? sph.theta, pol: anim.current?.pol ?? sph.phi,
        d: THREE.MathUtils.clamp(d, nearest, dist * 1.15) };
    }
    invalidate();
  });

  useFrame((_, dt) => {
    off.copy(camera.position).sub(focus()); sph.setFromVector3(off);
    const orbit = controls.current;
    const close = !!expanded && sph.radius < dist * .96;
    if (orbit && close !== detail.current) {
      detail.current = close;
      orbit.mouseButtons.LEFT = close ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      orbit.touches.ONE = close ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      onDetail?.(close);
    }
    // Keep pan local to the garment. The zoomed-out camera is always centred.
    if (orbit && !shot.current && !focus().equals(centre)) {
      const limit = Math.min(1, Math.max(0, 1 - sph.radius / dist) * 1.5) * dist * Math.tan(THREE.MathUtils.degToRad(fieldOfView(config)/2));
      const delta = shift.subVectors(focus(), centre);
      // The cuff is in a corner. A circular limit cuts it off on a
      // desktop, so allow each axis to reach its own edge of the model.
      const radius = Math.max(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z));
      if (!close || radius > limit) {
        delta.multiplyScalar(close && radius > 0 ? limit / radius : 0).add(centre);
        camera.position.copy(off).add(delta);
        focus().copy(delta);
      }
    }
    const a = anim.current;
    if (a) {
      const k = still() ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 5.2);
      let da = a.az - sph.theta; da = Math.atan2(Math.sin(da), Math.cos(da));
      put(sph.radius + (a.d - sph.radius) * k, sph.phi + (a.pol - sph.phi) * k, sph.theta + da * k);
      if (Math.abs(da) < 0.002 && Math.abs(a.d - sph.radius) < 0.05 && Math.abs(a.pol - sph.phi) < 0.002) anim.current = null;
      controls.current?.update(); invalidate(); off.copy(camera.position).sub(focus()); sph.setFromVector3(off);
    }
    else if (spin && !held.current && !still()) { put(sph.radius, sph.phi, sph.theta - Math.min(dt, 0.05) * 0.32); controls.current?.update(); invalidate(); off.copy(camera.position).sub(focus()); sph.setFromVector3(off); }
    scene.environmentRotation.set(0, sph.theta, 0);
    if (rig.current) {
      if (config.sample) rig.current.rotation.set(sph.phi-Math.PI/2, sph.theta, 0, "YXZ");
      else rig.current.rotation.y = sph.theta;
    }
    if (outline && camera instanceof THREE.PerspectiveCamera && size.width && size.height) {
      if (shot.current) {
        camera.zoom = 1;
        camera.clearViewOffset();
      } else {
        const bounds = capBounds(outline,sph.theta,Math.PI/2-sph.phi);
        const height = 1.12*Math.max(bounds.height,bounds.width*size.height/size.width);
        camera.zoom = 2*dist*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/height;
        const pixels = size.height / height * dist / sph.radius;
        camera.setViewOffset(size.width,size.height,bounds.x*pixels,-bounds.y*pixels,size.width,size.height);
      }
    }
  });

  // The page keeps scrolling over the stage; pinch (or ctrl + wheel) zooms.
  useEffect(() => {
    const el = gl.domElement.parentElement; if (!el || expanded) return;
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); };
    el.addEventListener("wheel", wheel, { capture: true, passive: true }); return () => el.removeEventListener("wheel", wheel, { capture: true });
  }, [gl, expanded]);

  const darkShell = config.fabric === "nylon";
  const span = box.getSize(new THREE.Vector3()).length() * 0.6;
  return (
    <>
      {softLight ? <group ref={rig} name="studio-lights" scale-x={bag ? -1 : 1} /> : <>
      <group position={centre}><group ref={rig} name="studio-lights">
        <directionalLight position={[-span*1.42, span*(config.cordCollar ? .81 : .86), span*(config.cordCollar ? .49 : .73)]}
          intensity={config.cordCollar ? 3.66 : darkShell ? 2.85 : 3.12} color="#fffaf2" />
        <directionalLight position={[span*1.4,span*.48,-span*.54]}
          intensity={config.cordCollar ? 2.87 : darkShell ? 2.1 : 2.12} color="#f7f8ff" />
        {config.cordCollar && <directionalLight position={[.72*span,-.63*span,span]} intensity={.45} color="#f8f7ff" />}
      </group></group>
      <Environment resolution={256} frames={1} environmentIntensity={config.cordCollar ? .235 : darkShell ? .52 : .48}>
        <color attach="background" args={["#686665"]} />
        <Lightformer form="rect" intensity={1.65} color="#fffaf3" position={[-4, 3.5, 5]} scale={[6, 5, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.76} color="#ffffff" position={[5, 1, 4]} scale={[3, 6, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.6} color="#ffffff" position={[6, 2, -4]} scale={[2, 7, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.0} color="#ffffff" position={[-6, 2, -4]} scale={[2, 7, 1]} target={[0, 0, 0]} />
        {(config.cordCollar || darkShell) && <>
          <Lightformer form="rect" intensity={6.4} color="#fffdf8" position={[-1.35, 1.2, 6]} scale={[.65, 5.4, 1]} target={[0, 0, 0]} />
          <Lightformer form="rect" intensity={4.3} color="#f3f6ff" position={[3, -.9, 5]} scale={[.42, 6.2, 1]} target={[0, 0, 0]} />
        </>}
        <Lightformer form="rect" intensity={1.15} color="#ffffff" position={[0, 7, 0]} scale={[8, 8, 1]} target={[0, 0, 0]} />
      </Environment>
      </>}
      <OrbitControls ref={controls} enablePan={!!expanded} screenSpacePanning enableDamping dampingFactor={0.07} rotateSpeed={0.75} minDistance={nearest} maxDistance={dist * 1.15}
        minPolarAngle={Math.PI * 0.26} maxPolarAngle={Math.PI * 0.62}
        onStart={() => { shot.current = null; anim.current = null; held.current = true; }}
        onEnd={() => { off.copy(camera.position).sub(focus()); sph.setFromVector3(off); const v: PlateView = Math.abs(sph.theta) > Math.PI / 2 ? "back" : "front"; if (v !== facing.current) { facing.current = v; onFacing?.(v); } }} />
    </>
  );
}

function Scene(props: GarmentStageProps & { zoomRef: React.RefObject<MoveCamera> }) {
  const parts = useParts(props.config.model);
  const controls = useRef<any>(null);
  const s = parts.box.getSize(new THREE.Vector3());
  const bag = canvasTote(props.config);
  return (
    <>
      <Garment {...props} parts={parts} controls={controls} />
      {(bag || (props.config.sample && props.config.fabric === "twill")) && <FloorContact floor={parts.box.min.y} tote={bag} />}
      <Rig config={props.config} box={parts.box} cap={props.config.sample && props.config.fabric === "twill" ? parts.cloth : undefined} view={props.view} controls={controls} onFacing={props.onFacing} zoomRef={props.zoomRef} spin={props.spin} expanded={props.expanded} onDetail={props.onDetail} />
      {!bag && !props.config.backdropShadow && <ContactShadows frames={1} position={[parts.box.getCenter(new THREE.Vector3()).x, parts.box.min.y - (props.config.hang ? 1.6 : 0.02), 0]} opacity={0.32} scale={Math.max(s.x, s.z) * 1.7} blur={2.55} far={Math.min(s.y*.5,3.2)} resolution={512} color="#2a221a" />}
    </>
  );
}

function Capture({ handleRef, zoomRef, config, hex, placements }: Pick<GarmentStageProps,"config"|"hex"|"placements"> & { handleRef?: Ref<StageHandle>; zoomRef: React.RefObject<MoveCamera> }) {
  const { gl, scene, camera, invalidate } = useThree();
  // The same print-space lookup drives the buyer's live close-up and
  // the fixed review camera. Neither depends on the current orbit.
  const artworkFrame = useCallback((view: PlateView) => {
    const mesh = scene.getObjectByName("studio-cloth") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
    const u = mesh.material.userData.cloth as ReturnType<typeof garmentUniforms>;
    const side = view === "front" ? 1 : 2;
    const r = u.uRect.value[placements.findIndex(p => p.piece === side)];
    if (!r) throw Error("No artwork on this side.");
    const { uv, aData, position } = mesh.geometry.attributes;
    let nearest = Infinity, vertex = -1;
    for (let i = 0; i < uv.count; i++) {
      if ((side === 1 ? aData.getZ(i) : aData.getW(i)) < .5) continue;
      const d = (uv.getX(i) - r.x)**2 + (uv.getY(i) - r.y - r.w / 2)**2;
      if (d < nearest) { nearest = d; vertex = i; }
    }
    if (vertex === -1) throw Error("No print area on this side.");
    return { centre: new THREE.Vector3().fromBufferAttribute(position,vertex), width:r.z, height:r.w };
  }, [scene, placements]);
  // A proof has its own head-on camera. A PNG keeps the buyer's current angle.
  // Both borrow the renderer synchronously and restore it before encoding.
  const capture = useCallback(async (view?: PlateView, closeUp = false) => {
    const mesh = scene.getObjectByName("studio-cloth") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
    const rig = scene.getObjectByName("studio-lights"), box = mesh?.geometry.boundingBox;
    const u = mesh?.material.userData.cloth as ReturnType<typeof garmentUniforms>;
    if (!box || !rig || !u ||
        placements.some((p,i) => u.uMeta.value[i].x !== p.piece)) throw Error("Wait for the 3D preview.");
    const ratio = gl.getPixelRatio(), size = gl.getSize(new THREE.Vector2());
    const old = rig.rotation.y, env = scene.environmentRotation.y;
    const selected = u.uMeta.value.map(m => m.z), guide = u.uGuide.value, colour = mesh.material.color.clone();
    const out = document.createElement("canvas");
    const scale = Math.min(2.5, 3200 / Math.max(size.x, size.y));
    out.width = view ? 1600 : Math.round(size.x * scale);
    out.height = view ? 2000 : Math.round(size.y * scale);
    const x = out.getContext("2d")!;
    try {
      let lens: THREE.Camera = camera;
      if (view) {
        const mid = box.getCenter(new THREE.Vector3()), span = box.getSize(new THREE.Vector3());
        const polar = THREE.MathUtils.degToRad(config.polar ?? 90), az = view === "front" ? 0 : Math.PI;
        let height = Math.max(span.x * 1.25, span.y * Math.sin(polar) + span.z * Math.cos(polar)) * 1.12;
        if (closeUp) {
          // Re-render at native resolution around the artwork on the mesh.
          // A front/back plate crop cannot account for the drape or camera tilt.
          const area = artworkFrame(view);
          mid.copy(area.centre);
          height = Math.max(area.width * 1.25, area.height) * 1.58;
        }
        lens = new THREE.OrthographicCamera(-height*.4, height*.4, height*.5, -height*.5, .1, 300);
        lens.position.setFromSphericalCoords(90, polar, az).add(mid);
        lens.lookAt(mid);
        rig.rotation.y = scene.environmentRotation.y = az;
      } else {
        const g = x.createRadialGradient(out.width / 2, out.height * .35, 0, out.width / 2, out.height * .35, out.height * .8);
        g.addColorStop(0, "#f8f5ee"); g.addColorStop(.6, "#ece6dc"); g.addColorStop(1, "#e2dad0");
        x.fillStyle = g; x.fillRect(0, 0, out.width, out.height);
      }
      u.uMeta.value.forEach(m => { m.z = 0; }); u.uGuide.value = 0;
      mesh.material.color.set(hex);
      gl.setDrawingBufferSize(out.width, out.height, 1); gl.render(scene, lens);
      if (!view && config.backdropShadow) {
        const offset = Math.min(out.width, out.height) * .009;
        x.shadowColor = "rgba(37,26,19,.24)";
        x.shadowBlur = offset * 2;
        x.shadowOffsetX = offset * .6;
        x.shadowOffsetY = offset;
      }
      x.drawImage(gl.domElement, 0, 0);
      if (gl.getContext().isContextLost()) throw Error("Reload the 3D preview.");
    } finally {
      rig.rotation.y = old; scene.environmentRotation.y = env;
      u.uMeta.value.forEach((m,i) => { m.z = selected[i]; }); u.uGuide.value = guide;
      mesh.material.color.copy(colour); gl.setDrawingBufferSize(size.x, size.y, ratio); invalidate();
    }
    const quality = placements.length || config.boxTee || config.fabric === "nylon" || (config.fabric === "canvas" && !config.cordCollar) ? .95 : config.cordCollar ? .91 : .87;
    return new Promise<Blob>((ok, no) => out.toBlob((b) => b ? ok(b) : no(new Error("Could not render this view.")), view ? "image/webp" : "image/png", quality));
  }, [gl, scene, camera, invalidate, config, hex, placements, artworkFrame]);

  useImperativeHandle(handleRef, () => ({
    zoom: (f) => zoomRef.current?.(f),
    fit: (side) => zoomRef.current?.(1, side),
    inspect: (view) => zoomRef.current?.(1, undefined, view),
    inspectArt: (view) => {
      const a = artworkFrame(view);
      zoomRef.current?.(1, undefined, {
        label: "Artwork", target: a.centre.toArray(), az: view === "front" ? 5 : 175,
        elevation: 90 - (config.polar ?? 90), width: a.width * 1.5, height: a.height * 1.7,
      });
    },
    snapshot: capture,
    exportPng: () => capture(),
  }), [capture, zoomRef, artworkFrame, config.polar]);
  return null;
}

// A model or texture that will not load must cost the 3D view only, never the page around it.
class StageGuard extends Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error("[studio3d]", error); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function GarmentStage(props: GarmentStageProps) {
  const zoomRef = useRef<MoveCamera>(() => {});
  const lost = useRef(props.onError); lost.current = props.onError;
  return (
    <div className={`stage3d${props.config.backdropShadow ? " has-backdrop" : ""}${props.editable && props.placements.length ? " is-editing" : ""}`} role="img" aria-label={`${props.label ?? "Garment"} in 3D. Drag to turn it.`}>
      <StageGuard key={props.config.model} onError={() => { useGLTF.clear(props.config.model); useTexture.clear(clothTextures(props.config)); lost.current?.(); }}><Canvas
        flat frameloop="demand" dpr={[1, 2]} camera={{ fov: fieldOfView(props.config), near: 1, far: props.config.sample ? 4096 : 600, position: [0, 0, 90] }} gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost.current?.(); });
          // The page offers a 3D retry if the device cannot compile the cloth.
          gl.debug.onShaderError = (g, program, vs, fs) => { console.error("[studio3d]", g.getShaderInfoLog(fs) || g.getShaderInfoLog(vs) || g.getProgramInfoLog(program)); lost.current?.(); };
        }}>
        <Suspense fallback={null}><Scene {...props} zoomRef={zoomRef} /></Suspense>
        <Capture config={props.config} hex={props.hex} placements={props.placements} handleRef={props.handleRef} zoomRef={zoomRef} />
      </Canvas></StageGuard>
    </div>
  );
}

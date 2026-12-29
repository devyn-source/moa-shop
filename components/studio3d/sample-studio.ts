import * as THREE from "three";
import type { Studio3DStyle } from "@/lib/studio3d";

// Reflections are deliberately simple. An uninterrupted white card
// gives a zipper a long edge highlight as it rolls away from the lens.
function studioReflection(generator: THREE.PMREMGenerator) {
  const room = new THREE.Scene();
  room.background = new THREE.Color("#75736f");
  const plane = new THREE.PlaneGeometry();
  const strips: THREE.MeshBasicMaterial[] = [];
  function card(x: number, y: number, z: number, width: number, height: number, power: number, tint: number) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power) });
    strips.push(mat);
    const patch = new THREE.Mesh(plane, mat);
    patch.position.set(x,y,z);
    patch.scale.set(width,height,1);
    patch.lookAt(0,0,0);
    room.add(patch);
  }
  card(-5.8,4.6,5.1,5.7,7.2,2.6,0xfffaf2);
  card(5.1,2.,5.8,3.42,7.82,1.2,0xf4f7ff);
  card(5.2,2.52,-5.1,1.85,7.8,5.1,0xf7f8ff);
  card(-6.8,1.82,-4.3,2.2,7.,3.3,0xfff9f2);
  card(.3,7.,.87,7.4,5.6,1.65,0xfffcf7);
  card(-1.7,1.8,6.42,.61,5.95,9.5,0xfffcf7);
  card(2.7,-1.2,6.05,.46,5.8,7.25,0xf4f7ff);
  const light = generator.fromScene(room,.035);
  plane.dispose();
  strips.forEach(mat=>mat.dispose());
  return light;
}

// Scattered scratches follow the direction the tab was pressed in.
// Both the die grain and the shorter pits live in object inches, so
// neither the highlights nor the fine scratches are screen-space noise.
function satinMetal(shader: Parameters<THREE.Material["onBeforeCompile"]>[0]) {
  shader.vertexShader = /* glsl */ `
    attribute vec4 aBend;
    varying vec3 vCast;
    varying vec4 vRecess;
  ` + shader.vertexShader.replace("#include <begin_vertex>", /* glsl */ `
    #include <begin_vertex>
    vCast = position;
    vRecess = vec4(normalMatrix * ((aBend.xyz*255.-128.)/480.),min(1.,aBend.w*255./252.));
  `);
  shader.fragmentShader = /* glsl */ `
    uniform mat3 normalMatrix;
    varying vec3 vCast;
    varying vec4 vRecess;
    float burr(vec2 p) {
      vec3 q = fract(p.xyx*vec3(.1707,.1299,.1331));
      q += dot(q,q.yzx+13.465);
      return fract((q.x+q.y)*q.z)-.5;
    }
    float pressMark(vec2 pos) {
      vec2 cell = floor(pos);
      vec2 w = fract(pos);
      w *= w*(3.-2.*w);
      return mix(mix(burr(cell),burr(cell+vec2(1.,0.)),w.x),
                 mix(burr(cell+vec2(0.,1.)),burr(cell+1.),w.x),w.y);
    }
  ` + shader.fragmentShader
    .replace("#include <roughnessmap_fragment>", /* glsl */ `
      #include <roughnessmap_fragment>
      vec2 at = vCast.xy + vec2(.327,.711)*vCast.z;
      at.y -= .022*at.x;
      float size = max(length(dFdx(vCast)),length(dFdy(vCast)));
      float close = 1.-smoothstep(.004,.011,size);
      float nearMark = 1.-smoothstep(.015,.042,size);
      float burnish = pressMark(at*vec2(13.02,4.82));
      float dieCast = pressMark(at*vec2(38.1,32.47))*nearMark;
      float pit = pressMark(at*158.3)*close;
      float polish = pressMark(at*vec2(24.2,158.77))*close;
      roughnessFactor = clamp(roughnessFactor+.036*burnish+.036*dieCast+.061*pit+.046*polish,.145,.59);
      diffuseColor.rgb *= 1.+.087*burnish+.042*dieCast+.094*polish+.109*pit;
    `)
    .replace("#include <normal_fragment_maps>", /* glsl */ `
      #include <normal_fragment_maps>
      float variation = .015*burnish+.005*dieCast+.004*pit+.008*polish;
      vec3 direction = normalMatrix * vec3(variation+.007*dieCast,.83*variation+.016*pit+.021*polish,.024*dieCast);
      normal = normalize(normal + direction);
    `)
    .replace("#include <aomap_fragment>", /* glsl */ `
      #include <aomap_fragment>
      float under = vRecess.w;
      vec3 reflectionRay = reflect(-normalize(vViewPosition),normal);
      float reflected = clamp(under+dot(reflectionRay,vRecess.xyz)*1.64,.03,1.);
      reflectedLight.indirectDiffuse *= .184+.816*under;
      reflectedLight.indirectSpecular *= .144+.856*reflected;
      reflectedLight.directSpecular *= .152+.848*reflected;
      reflectedLight.directDiffuse *= .224+.776*under;
    `);
}

export function studioHardware(s: Studio3DStyle) {
  const brass = s.cordCollar || (s.sample && s.fabric === "canvas");
  const silver = s.fabric === "nylon" || (s.sample && s.fabric === "fleece");
  return {
    ...((brass || silver) && { onBeforeCompile: satinMetal }),
    color: brass ? (s.cordCollar ? "#dab77c" : "#d9b988") : silver ? "#e3e1da" : "#b4b0ab",
    vertexColors: !!s.sample || !!s.cordCollar || silver,
    metalness: s.sample ? .87 : .94, roughness: brass ? .312 : silver ? .273 : .325,
    envMapIntensity: s.cordCollar ? 2.04 : brass ? 1.56 : silver ? (s.sample ? 1.81 : 2.35) : 1.36, side: THREE.DoubleSide,
  };
}

export function setFabricSheen(target: THREE.Color, colour: THREE.Color, style: Studio3DStyle) {
  const lum = .2126*colour.r + .7152*colour.g + .0722*colour.b;
  const dark = style.fabric === "twill" && !style.sample ? .97 : .68;
  target.copy(colour).lerp(new THREE.Color(0xffffff),.18)
    .multiplyScalar(THREE.MathUtils.lerp(dark,.35,THREE.MathUtils.smoothstep(lum,.036,.085)));
}

// Key, edge and return. This order is also used by the vertex shader
// to sample the three softbox apertures in the visibility field.
export const studioSources = [
  [0xfffaf5, 3.68, -1.74, .995, .84],
  [0xf7f8ff, 1.54, 1.4, .66, -.62],
  [0xfffbf8, .461, .598, -.175, 1],
] as const;

// The review viewer, collection plates and turntable share the same lamps
// and reflection map. Keep their exposure independent of the artwork editor.
const twillSources = [
  [0xfffaf5, 2.86, -1.42, .91, .81],
  [0xf7f8ff, 2.17, 1.4, .48, -.54],
  [0xfffaf4, .195, .72, -.28, 1],
] as const;

export function lightSamples(gl: THREE.WebGLRenderer, scene: THREE.Scene, rig: THREE.Group, twill = false) {
  const generator = new THREE.PMREMGenerator(gl);
  const reflection = studioReflection(generator);
  generator.dispose();
  const map = scene.environment, intensity = scene.environmentIntensity;
  scene.environment = reflection.texture;
  scene.environmentIntensity = twill ? .381 : .274;
  const lamps = (twill ? twillSources : studioSources).map(([colour, power, x, y, z]) => {
    const light = new THREE.DirectionalLight(colour, power);
    light.position.set(x,y,z);
    rig.add(light);
    return light;
  });
  return () => {
    scene.environment = map;
    scene.environmentIntensity = intensity;
    reflection.dispose();
    rig.remove(...lamps);
    lamps.forEach(light => light.dispose());
  };
}

// Keep the key at the height of the physical softbox, even when the
// camera looks into a neck or up a sleeve. A broad, flat body swings
// from shadow to direct light twice in a turn. Feather the main source
// and raise the opposite bounce card as it turns away. The front and
// rear retain identical settings and the same lens as the stills.
export function orientStudio(rig: THREE.Object3D, style: Studio3DStyle, yaw: number, elevation: number) {
  const hat = style.fabric === "twill";
  const rest = THREE.MathUtils.degToRad(90 - (style.polar ?? 90));
  rig.rotation.set(hat ? -elevation : -rest, yaw, 0, "YXZ");
  if (hat) return;
  const [key, , card] = rig.children as THREE.DirectionalLight[];
  if (!key || !card) return;
  const flatness = style.fabric === "wool" ? .46
    : style.fabric === "canvas" && !style.cordCollar && !style.sample ? .77 : 1;
  const side = Math.sin(yaw) ** 2;
  const turn = -Math.sin(2*yaw) * flatness;
  const towards = Math.max(-turn, 0), away = Math.max(turn, 0);
  const offset = .326 * turn * (1.02 - .52*side);
  const c = Math.cos(offset), s = Math.sin(offset);
  const [, power, x, y, z] = studioSources[0];
  key.position.set(c*x+s*z, y, c*z-s*x);
  key.intensity = power * (1 - (.12+.26*side)*towards - .179*side*flatness);
  card.intensity = studioSources[2][1] * (1 + 1.22*away - .052*towards);
}

// The lower rear sight line keeps the inside binding behind the snap.
// The higher front view shows the edge stitching along the bill.
export function capElevation(yaw: number) {
  const front = Math.cos(yaw);
  return 11.4 + (front > 0 ? 2.2 : -10.15) * front * front;
}

// The bill reaches several inches past the crown. Project a subset of the
// actual shell so the cap fits on a narrow screen without shrinking the front.
export function capOutline(geometry: THREE.BufferGeometry, centre: THREE.Vector3) {
  const p = geometry.getAttribute("position");
  const xyz = new Float32Array(Math.ceil(p.count / 16) * 3);
  for (let i=0, j=0; i<p.count; i+=16) {
    xyz[j++] = p.getX(i) - centre.x;
    xyz[j++] = p.getY(i) - centre.y;
    xyz[j++] = p.getZ(i) - centre.z;
  }
  return xyz;
}

export function capBounds(points: Float32Array, azimuth: number, elevation: number) {
  const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
  const ce = Math.cos(elevation), se = Math.sin(elevation);
  let left=Infinity, right=-Infinity, top=-Infinity, bottom=Infinity;
  for (let i=0; i<points.length; i+=3) {
    const x = ca*points[i] - sa*points[i+2];
    const y = ce*points[i+1] - se*(sa*points[i] + ca*points[i+2]);
    left = Math.min(left,x); right = Math.max(right,x);
    bottom = Math.min(bottom,y); top = Math.max(top,y);
  }
  return {width:right-left, height:top-bottom, x:(left+right)/2, y:(top+bottom)/2};
}

// The closest cuff can pass below the original hem when the viewer
// looks down from the side. Pan only as far as needed for clearance,
// increasing distance only when the tilted piece is actually taller.
// The front and back keep the original camera and print registration.
export function orbitBounds(points: Float32Array, azimuth: number, elevation: number,
    width: number, height: number, follow = false) {
  const view = capBounds(points, azimuth, elevation);
  if (follow) return view;
  const w = Math.max(view.width, width), h = Math.max(view.height, height);
  const move = (centre: number, slack: number) =>
    Math.sign(centre) * Math.max(0, Math.abs(centre) - slack / 2);
  return { width: w, height: h, x: move(view.x, w - view.width), y: move(view.y, h - view.height) };
}

// The visor rests on its two outer corners. A soft footprint on the
// studio floor follows the turntable. It vanishes when seen from below.
export function capContact(floor: number) {
  const plane = new THREE.PlaneGeometry(11,14);
  plane.rotateX(-Math.PI/2);
  // The hem of the crown and the leading edge rest on the same plane.
  plane.translate(0, floor - .018, 1.5);
  const mat = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:`
      varying vec2 at;
      void main(){
        at = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 at;
      void main(){
        float x = abs(at.x);
        float front = 5.746 + .16*x - .022*x*x - .00675*x*x*x*x;
        float edge = max(x-3.225,at.y-front);
        float reach = smoothstep(1.24,4.29,at.y);
        float penumbra = mix(.424,.171,smoothstep(1.,3.,x));
        float bill = (1.-smoothstep(-.131,penumbra,edge))*reach;
        float crown = 1.-smoothstep(2.85,3.937,length(at));
        gl_FragColor = vec4(.008,.007,.007,bill*(.81+.19*smoothstep(0.,2.32,x))+.875*crown*(1.-bill));
        #include <colorspace_fragment>
      }`,
  });
  const shadow = new THREE.Mesh(plane,mat);
  shadow.name = "Visor contact";
  return shadow;
}

// Ground maps are fitted to the finished mesh in studio-transfer.cpp.
export function groundUrl(style: Studio3DStyle) {
  const name = style.fabric === "wool" ? "rib-knit-beanie" :
    style.fabric === "canvas" && !style.cordCollar && !style.sample ? "standard-tote" : null;
  return name ? "/studio3d/contact-" + name + ".webp?v=1" : null;
}

// The three-degree product lens can be over 1,000 inches from a garment.
// A fixed near plane at one inch quantizes a turned hem and its lining
// to one depth. Bound the frame around the actual orbit instead, with
// space for the floor, raised trim and a close-up away from the centre.
export function studioDepthRadius(size: THREE.Vector3, floor: boolean) {
  const margin = floor ? floorMargin(size) : 0;
  return Math.hypot(size.x * .5 + margin, size.y * .5, size.z * .5 + margin) + 2;
}

function floorMargin(size: THREE.Vector3) {
  return size.x * .386;
}

export function setStudioDepth(camera: THREE.PerspectiveCamera, distance: number, radius: number) {
  camera.near = Math.max(.25, distance - radius);
  camera.far = distance + radius;
}

export function studioFloor(box: THREE.Box3, style: Studio3DStyle, light: THREE.Texture, dye: THREE.Color) {
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const margin = floorMargin(size);
  const plane = new THREE.PlaneGeometry(size.x + margin * 2, size.z + margin * 2);
  plane.rotateX(-Math.PI/2);
  plane.translate(centre.x, box.min.y - .006, centre.z);
  light.wrapS = light.wrapT = THREE.ClampToEdgeWrapping;
  light.anisotropy = 8;
  light.colorSpace = THREE.NoColorSpace;
  light.needsUpdate = true;
  const bag = style.fabric === "canvas";
  const lamp = studioSources[0];
  const mat = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms: {
      uLight: { value: light },
      uLamp: { value: new THREE.Vector3(lamp[2],lamp[3],lamp[4]).normalize() },
      uFall: { value: bag ? .159 : 0 },
      uDye: { value: dye },
      uOpen: { value: style.fabric === "twill" ? 1. : 0. },
      uSize: { value: new THREE.Vector2(size.x,size.z).multiplyScalar(.5) },
      uTint: { value: new THREE.Color(bag ? "#301e0e" : style.fabric === "twill" ? "#060608" : "#1d1612") },
    },
    vertexShader:`
      varying vec2 at;
      varying vec2 key;
      varying float cover;
      varying vec3 viewport;
      uniform float uFall;
      uniform vec2 uSize;
      uniform vec3 uLamp;
      void main() {
        at = uv;
        mat3 basis = mat3(modelViewMatrix);
        key = (uLamp * basis).xz;
        vec3 eye = vec3(0.,0.,1.) * basis;
        vec4 p = modelViewMatrix * vec4(position,1.);
        // At eye level, retain a suggestion of depth under the boxed fold.
        float fall = uFall / max(1.,dot(abs(eye.xz),uSize));
        p.y -= dot(position.xz,eye.xz) * fall * (1. - smoothstep(.007,.097,abs(eye.y)));
        cover = smoothstep(-.043,uFall>0. ? 0. : .018,eye.y);
        gl_Position = projectionMatrix * p;
        viewport = gl_Position.xyw;
      }`,
    fragmentShader:`
      varying vec2 at;
      varying vec2 key;
      varying float cover;
      varying vec3 viewport;
      uniform sampler2D uLight;
      uniform vec3 uTint;
      uniform float uOpen;
      uniform vec3 uDye;
      void main(){
        vec4 light = texture2D(uLight,at);
        float closeOcclusion = 1. - light.a;
        float occlusion = max(closeOcclusion,light.r);
        vec2 direction = (light.gb-.502) / 1.95;
        float penetration = smoothstep(.168,.641,occlusion);
        float penumbra = (.512 + .206*penetration)*occlusion
                         + .659*closeOcclusion + .475*dot(direction,key);
        vec2 edge = min(at,1.-at);
        float fade = smoothstep(.01,.14,min(edge.x,edge.y));
        // Fall to zero in the overscan, including when the viewer is
        // square or the product is a narrow cutout on the style rail.
        vec2 border = 1. - abs(viewport.xy/viewport.z);
        fade *= smoothstep(.005,.158,border.x)*smoothstep(.005,.103,border.y);
        float opacity = 1. - pow(max(0.,1. - min(.97,penumbra*.84)),1.19);
        if (uOpen>.5) {
          // Enclosed by the crown, the tabletop picks up a little
          // reflected light from the dyed facing. Keep the hard
          // contact of the strap independent of that bounced light.
          float tint = dot(uDye,vec3(.2126,.7152,.0722));
          float shade = clamp(light.r+.597*dot(direction,key),0.,1.);
          float rebound = (.002+.123*tint)*shade*shade;
          float inside = 1. - pow(min(1.,1. - shade + rebound),.786);
          // A low lens sees the sweep through the bound opening. The
          // shadow there must not fade at the edges of a detail crop.
          float enclosed = smoothstep(.36,.82,shade);
          float contact = .88 * closeOcclusion + .75 * penumbra * pow(shade,1.34);
          opacity = mix(contact,inside + closeOcclusion*(.635-.457*inside),enclosed);
          fade = mix(fade,1.,enclosed);
        }
        gl_FragColor = vec4(uTint,cover*fade*clamp(opacity,0.,uOpen>.5 ? .985 : .92));
        #include <colorspace_fragment>
      }`,
  });
  const shadow = new THREE.Mesh(plane,mat);
  shadow.name = "Studio floor";
  return shadow;
}

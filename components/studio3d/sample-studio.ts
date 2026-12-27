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

export function studioHardware(s: Studio3DStyle) {
  const brass = s.cordCollar || (s.sample && s.fabric === "canvas");
  const silver = s.fabric === "nylon";
  return {
    color: brass ? (s.cordCollar ? "#ceb48c" : "#d9b988") : silver ? "#e3e1da" : "#b4b0ab",
    vertexColors: !!s.sample || !!s.cordCollar || silver,
    metalness: s.sample ? .87 : .94, roughness: brass ? .30 : silver ? .255 : .325,
    envMapIntensity: brass ? 1.32 : 1.28, side: THREE.DoubleSide,
  };
}

export function setFabricSheen(target: THREE.Color, colour: THREE.Color, style: Studio3DStyle) {
  const lum = .2126*colour.r + .7152*colour.g + .0722*colour.b;
  const dark = style.fabric === "twill" && !style.sample ? .97 : .68;
  target.copy(colour).lerp(new THREE.Color(0xffffff),.18)
    .multiplyScalar(THREE.MathUtils.lerp(dark,.35,THREE.MathUtils.smoothstep(lum,.036,.085)));
}

// The review viewer, collection plates and turntable share the same lamps
// and reflection map. Keep their exposure independent of the artwork editor.
export function lightSamples(gl: THREE.WebGLRenderer, scene: THREE.Scene, rig: THREE.Group) {
  const generator = new THREE.PMREMGenerator(gl);
  const reflection = studioReflection(generator);
  generator.dispose();
  const map = scene.environment, intensity = scene.environmentIntensity;
  scene.environment = reflection.texture;
  scene.environmentIntensity = .381;
  const lamps = [
    [0xfffaf5, 2.86, -1.42, .91, .81],
    [0xf7f8ff, 2.17, 1.4, .48, -.54],
    [0xfffaf4, .195, .72, -.28, 1],
  ].map(([colour, power, x, y, z]) => {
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

// A soft contact patch under the boxed bottom. The short edge rolls up
// at each gusset. At eye level give the floor just enough perspective
// for the contact to remain visible through the orthographic proof lens.
export function toteContact(floor: number) {
  const plane = new THREE.PlaneGeometry(23.6,9.4);
  plane.rotateX(-Math.PI/2);
  plane.translate(0, floor+.045, 0);
  const mat = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    vertexShader:`
      varying vec2 at;
      varying float cover;
      void main() {
        at = position.xz;
        vec3 eye = vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z);
        float reach = dot(at,eye.xz);
        vec4 v = modelViewMatrix * vec4(position,1.);
        float span = dot(abs(eye.xz),vec2(9.1,2.37));
        v.y -= reach * (.176 / max(2.37,span)) * (1. - smoothstep(.012,.11,abs(eye.y)));
        cover = smoothstep(-.064,0.,eye.y);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader:`
      varying vec2 at;
      varying float cover;
      void main(){
        vec2 corner = abs(at) - vec2(7.3,1.28);
        float d = length(max(corner,0.)) + min(max(corner.x,corner.y),0.);
        float contact = 1.-smoothstep(-.49,1.47,d);
        float soft = 1.-smoothstep(.064,3.27,d);
        float light = .92-.63*smoothstep(5.86,9.23,abs(at.x));
        gl_FragColor = vec4(.041,.019,.006,cover * light * (.73*contact+.22*soft));
        #include <colorspace_fragment>
      }`,
  });
  const shadow = new THREE.Mesh(plane,mat);
  shadow.name = "Boxed base contact";
  return shadow;
}

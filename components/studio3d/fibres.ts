import * as THREE from "three";
import type { Studio3DStyle } from "@/lib/studio3d";

// A few raised fibres in silhouette break up the machined edge of a
// knit. The texture resolves the plies on the face. Sample the cloth in
// its own coordinate system so the ends stay put as the camera turns.
export function yarnEnds(
  cloth: THREE.BufferGeometry,
  dye: THREE.Color,
  style: Studio3DStyle
) {
  const rib = style.fabric === "wool";
  const fleece = style.fabric === "fleece";
  if (!rib && !fleece) return null;
  const { position, normal } = cloth.attributes;
  const ids = cloth.getIndex();
  if (!ids) return null;
  const count = rib ? 87236 : 94177;
  const density = new Float64Array(ids.count / 3);
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  let area = 0;
  for (let i = 0; i < density.length; i++) {
    v.fromBufferAttribute(position, ids.getX(i*3));
    a.fromBufferAttribute(position, ids.getX(i*3+1)).sub(v);
    b.fromBufferAttribute(position, ids.getX(i*3+2)).sub(v);
    area += a.cross(b).length();
    density[i] = area;
  }
  if (!(area > 0)) return null;
  const root = new Float32Array(count * 3);
  const outward = new Int8Array(count * 3);
  const tuft = new Uint8Array(count * 4);
  let seed = 23587115;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0, k = 0; i < count; i++) {
    const to = area * (i + random()) / count;
    while (k + 1 < density.length && to > density[k]) k++;
    const l = ids.getX(k*3), m = ids.getX(k*3+1), r = ids.getX(k*3+2);
    const f = Math.sqrt(random()), w = f*random();
    v.fromBufferAttribute(position,l).multiplyScalar(1-f)
      .addScaledVector(a.fromBufferAttribute(position,m), w)
      .addScaledVector(b.fromBufferAttribute(position,r), f-w).toArray(root,i*3);
    v.fromBufferAttribute(normal,l).multiplyScalar(1-f)
      .addScaledVector(a.fromBufferAttribute(normal,m), w)
      .addScaledVector(b.fromBufferAttribute(normal,r), f-w).normalize();
    outward[i*3] = Math.round(v.x*127);
    outward[i*3+1] = Math.round(v.y*127);
    outward[i*3+2] = Math.round(v.z*127);
    for (let j = 0; j < 4; j++) tuft[4*i+j] = random()*256;
  }

  const geometry = new THREE.InstancedBufferGeometry();
  const steps = rib ? 4 : 3;
  const strip = [], index = [];
  for (let i = 0; i <= steps; i++) {
    strip.push(i/steps,-1,0, i/steps,1,0);
    const j = i*2;
    if (i) index.push(j-2,j-1,j, j,j-1,j+1);
  }
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(strip,3));
  geometry.setIndex(index);
  geometry.setAttribute("root",new THREE.InstancedBufferAttribute(root,3));
  geometry.setAttribute("outward",new THREE.InstancedBufferAttribute(outward,3,true));
  geometry.setAttribute("tuft",new THREE.InstancedBufferAttribute(tuft,4,true));
  geometry.instanceCount = count;

  const viewport = new THREE.Vector4();
  const material = new THREE.ShaderMaterial({
    depthWrite:false, transparent:true, side:THREE.DoubleSide,
    uniforms:{
      dye:{ value:dye }, resolution:{ value:1 },
      lengthIn:{ value:rib ? .09 : .067 }, diameterIn:{ value:rib ? .0025 : .0021 },
    },
    vertexShader:/* glsl */ `
      attribute vec3 root, outward;
      attribute vec4 tuft;
      uniform float resolution, lengthIn, diameterIn;
      uniform vec3 dye;
      varying vec4 strand;
      void main(){
        vec3 n = normalize(outward);
        vec3 nn = normalMatrix*n;
        // The nap on the face and at a grazing angle are different.
        // The fibres here protrude from the rib and along the contour.
        float side = 1.-smoothstep(.16,.74,abs(nn.z));
        vec4 p = modelViewMatrix*vec4(root,1.);
        float scale = .5*resolution*projectionMatrix[1][1] / (isOrthographic?1.:max(.001,-p.z));
        float radius = scale*diameterIn;
        float reach = lengthIn*(.21+1.13*tuft.x*tuft.x);
        float visible = smoothstep(.28,1.29,scale*reach);
        float alpha = side*visible;
        if(alpha < .005){
          strand = vec4(0.);
          gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        float t = position.x;
        vec3 e = normalize(cross(n,abs(n.y)>.86?vec3(0.,0.,1.):vec3(0.,1.,0.)));
        float angle = 6.2831853*tuft.y;
        vec3 dir = e*cos(angle)+cross(n,e)*sin(angle);
        vec3 bend = (tuft.z-.5)*1.28*cross(n,dir)+(.41+.46*tuft.w)*n;
        vec3 slope = dir*(.67+.42*tuft.y)+n*(.125+.471*tuft.z);
        vec3 tangent = normalMatrix*(slope+bend*(1.-2.*t));
        vec2 bitangent = normalize(vec2(-tangent.y,tangent.x)+vec2(.000001,0.));
        p.xyz += normalMatrix*(reach*(slope*t+bend*(t-t*t)-n*.041));
        float width = max(.86, radius);
        p.xy += bitangent * (position.y*.5*width/scale);
        vec3 color = dye*(.51+.61*max(0.,dot(nn,vec3(-.8,.53,.32)))+.41*tuft.z)+.016*tuft.w;
        strand = vec4(color, alpha*min(.79,radius/width)*(.89-.41*t));
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader:/* glsl */ `
      varying vec4 strand;
      void main(){
        gl_FragColor = strand;
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geometry,material);
  mesh.name = "Raised cotton ends";
  mesh.frustumCulled = false;
  mesh.onBeforeRender = renderer => {
    material.uniforms.resolution.value = renderer.getCurrentViewport(viewport).w;
  };
  mesh.raycast = () => {};
  return mesh;
}

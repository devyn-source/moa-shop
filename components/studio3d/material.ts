// Cloth, ink, thread and rubber in one material. Artwork is laid on in print
// coordinates (inches from centre front, inches below the shoulder, measured along
// the fabric), so it bends with every fold and keeps its real size.
import * as THREE from "three";
import { clothSample } from "./cloth";
import { topstitch } from "./topstitch";
import { captureUniforms, studyVaryings, studyFragment } from "./study";
import { rib } from "./rib";
import { studioSources } from "./sample-studio";
import type { Studio3DStyle } from "@/lib/studio3d";

export const MAX_ART = 2; // one print per area: front and back
const blank = () => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); t.needsUpdate = true; return t; };

export type GarmentUniforms = ReturnType<typeof garmentUniforms>;
export function garmentUniforms(fabric: THREE.Texture, s: Studio3DStyle, photo?: THREE.Texture, profile?: THREE.Texture) {
  return {
    ...captureUniforms(s, photo, profile),
    uDrape: { value: s.hang && !s.cordCollar && !s.boxTee ? (s.fabric === "nylon" ? 0 : s.fabric === "canvas" ? 0.91 : s.fabric === "fleece" ? 0 : 0.84) : 0 },
    uFabric: { value: fabric }, uTile: { value: s.tileIn }, uRelief: { value: s.relief }, uHeather: { value: 0 },
    uLining: { value: fabric }, uDetail: { value: blank() as THREE.Texture }, uBox: { value: s.sample ? new THREE.Vector4(18,-4,s.fabric === "twill" ? 8 : 32,0) : s.fabric === "fleece" ? new THREE.Vector4(19,-2,33,0) : new THREE.Vector4(1, 0, 1, 0) }, // sewing map bounds, off for repeating rib
    uTrimColor: { value: new THREE.Color() }, // corduroy collar
    uArt: { value: Array.from({ length: MAX_ART }, blank) as THREE.Texture[] }, uMask: { value: Array.from({ length: MAX_ART }, blank) as THREE.Texture[] },
    uRect: { value: Array.from({ length: MAX_ART }, () => new THREE.Vector4(0, 0, 1, 1)) }, // centre u, top v, width, height (in)
    uMeta: { value: Array.from({ length: MAX_ART }, () => new THREE.Vector4(0, 0, 0, 0)) }, // side (0 off, 1 front, 2 back), method, selected (1 ok, 2 bad), rotation
    uGuide: { value: 0 }, // centre line while dragging: 1 front, 2 back
  };
}

const VERT_HEAD = /* glsl */ `
${studyVaryings}
#ifdef USE_PHOTO
  attribute vec4 _photo;
  attribute vec4 _cut;
  #ifdef USE_PROFILE
    attribute vec4 _profile;
    attribute vec4 _angle;
  #endif
#endif
attribute vec4 aBend;
#ifdef PANEL_GRAIN
  attribute vec2 _grain;
  varying vec2 vGrain;
#endif
#ifdef AREA_LIGHTS
  // Match Three's light block. The vectors are in camera space.
  struct DirectionalLight { vec3 direction; vec3 color; };
  uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
  attribute vec4 _key0;
  attribute vec4 _key1;
  attribute vec4 _scatter;
  // Grazing triangles can be much narrower than a pixel. Read the
  // baked light within the covered samples, away from extrapolated
  // highlights. Grain and print UVs retain continuous derivatives.
  centroid varying vec4 vScatter;
  centroid varying vec3 vSource;
  float lamp(int k) {
    k = (k+8)%8;
    return k<4 ? _key0[k] : _key1[k-4];
  }
  // Rotate the entire softbox with the camera. The aperture visible
  // from this point is sampled in eight directions around the garment.
  float transmission(vec3 light) {
    vec3 local = light * mat3(viewMatrix);
    float az = atan(local.x,local.z + 1e-7)*1.27323954;
    int i = int(floor(az));
    float t = fract(az);
    float l = lamp(i-1), p = lamp(i), q = lamp(i+1), r = lamp(i+2);
    float a = p+.5*t*((q-l)+t*(2.*l-5.*p+4.*q-r+t*(3.*(p-q)+r-l)));
    return clamp(a,min(p,q),max(p,q));
  }
#endif
#ifdef RIB_KNIT
  attribute vec2 _rib;
#endif
centroid varying vec3 vOpen;
#ifdef RIB_KNIT
  varying vec3 vLoop;
#endif
#if defined(BOX_TEE) || defined(BRUSHED_FLEECE)
  varying float vArmSeam;
#endif
attribute vec4 aData; centroid varying vec4 vData; varying vec2 vPrint; varying vec3 vObj; varying vec3 vObjN;
`;
const VERT_BODY = /* glsl */ `
vOpen = normalMatrix * (aBend.xyz * (255./480.) - vec3(128./480.));
vData = aData;
#ifdef USE_PHOTO
  vPhoto = _photo.xyz;
  #ifdef USE_PROFILE
    vProfile = _profile.xyz;
    vAngle = _angle;
  #endif
#endif
#ifdef PANEL_GRAIN
  vGrain = (_grain - .5)*64.;
#endif
#ifdef AREA_LIGHTS
  vScatter = _scatter*_scatter*vec4(1./.75,.625,1./.75,.625);
  vSource = vec3(transmission(directionalLights[0].direction),
                 transmission(directionalLights[1].direction),
                 transmission(directionalLights[2].direction));
#endif
#ifdef RIB_KNIT
  // Interpolate around the circle so the pattern has no seam down the back.
  float spin = _rib.x * 6.2831853;
  vLoop = vec3(cos(spin), sin(spin), _rib.y * 16.);
#endif
#ifdef WORK_JACKET
  float shell = min(1.,aBend.w*(255./252.));
  vData.r = aData.r*mix(1.,shell,.71);
#else
// A doubled hood casts deep shadows on its own lining. Favour
// the outer hemisphere bake along the folded edge and in the hood.
float exposure = min(1., aBend.w*(255./252.));
#ifdef BRUSHED_FLEECE
  vArmSeam = aData.r;
  vData.r = mix(.06,1.,max(.05,exposure));
  #ifdef STAND_COLLAR
    if (aData.g*255.>51.) vData.r = mix(aData.r, exposure, .29);
  #endif
#else
  #if defined(LINED_CANVAS)
    float inside = float(abs(aData.g*255.-72.)<.5);
    vData.r = mix(aData.r * mix(1., exposure,.726),mix(aData.r,exposure,.29),inside);
  #else
    #ifdef TRACK_JACKET
      vData.r = aData.r * mix(1.,exposure,.68);
    #else
      vData.r = mix(aData.r, exposure, .29);
    #endif
  #endif
#endif
#endif
#ifdef BOX_TEE
  vArmSeam = aData.r - .5;
  if (aData.g*255.<32.5) vData.r = mix(1.,exposure,.69);
#endif
vPrint = uv; vObj = position; vObjN = normal;
#ifdef USE_PHOTO
  // Registered images move with the posed surface. The sewing map,
  // piping and stitch distances follow the rest coordinates.
  vObj = _cut.xyz*(32767./1024.) + vec3(0.,14.,0.);
#endif
#ifdef WORK_JACKET
// Let the pressed edge relax between the zip and the side returns.
// The stitches move with the cloth. Leave the stops, fasteners and
// entire printable panel in their measured positions.
float freeEdge = smoothstep(.21,1.55,abs(position.x))
  * (1.-smoothstep(6.85,7.46,abs(position.x)))
  * (1.-smoothstep(2.25,3.41,position.y));
float hemX = position.x + position.z*.37;
transformed.y += freeEdge*(.05*sin(hemX*.99)+.025*sin(hemX*2.34)
  +.014*sin(hemX*5.2+position.y*.68)+.009*cos(hemX*9.3));
#endif
`;

const FRAG_HEAD = /* glsl */ `
${studyVaryings}
${studyFragment}
${topstitch}
#ifdef PANEL_GRAIN
  varying vec2 vGrain;
#endif
centroid varying vec4 vData; varying vec2 vPrint; varying vec3 vObj; varying vec3 vObjN;
centroid varying vec3 vOpen;
#ifdef RIB_KNIT
  varying vec3 vLoop;
#endif
#if defined(BOX_TEE) || defined(BRUSHED_FLEECE)
  varying float vArmSeam;
#endif
#ifdef AREA_LIGHTS
  centroid varying vec3 vSource;
  centroid varying vec4 vScatter;
  vec3 gCloth;
  // Diffuse exchange on the outside of a pattern piece (xy) or on the
  // reverse, visible through an opening (zw). Preserve the warm bounce
  // of natural cotton, reducing it in dark and saturated colours.
  vec3 roomLight(vec2 exchange, vec3 dye) {
    float neutral = dot(dye,vec3(.239,.685,.076));
    vec3 reflectance = .46*dye+.54*neutral;
    vec3 returnDye = (.071+1.879*reflectance)*(.827+.346*neutral);
    return vec3(exchange.x)+returnDye*exchange.y;
  }
#endif
uniform sampler2D uFabric, uDetail, uLining; uniform vec4 uBox; uniform vec3 uTrimColor; uniform float uDrape, uTile, uRelief, uHeather, uGuide;
uniform sampler2D uArt[${MAX_ART}]; uniform sampler2D uMask[${MAX_ART}];
uniform vec4 uRect[${MAX_ART}]; uniform vec4 uMeta[${MAX_ART}];
#ifdef TRACK_JACKET
  float gFrost;
#endif
float gHeight; vec2 gSlope; float gInk; float gRough; float gClothMix; vec3 gWeave; vec3 gSew;

${rib}
${clothSample}
#if defined(WORK_JACKET) || defined(STAND_COLLAR) || defined(BRUSHED_FLEECE) || defined(BOX_TEE) || defined(LINED_CANVAS)
// The two scales measure the same little patch of fibre. Add a fixed
// width in yarn space to the second filter, so the detail averages to
// zero as the viewer pulls back. A screen-sized filter amplifies lint
// into large spots when the product is small.
// The longest patch of differently dyed fibres in a jersey yarn is
// larger than its fuzzy ends. Widen the filter in the plane of the
// cloth and subtract this local mean to keep the two scales distinct.
float staple(vec2 at, float coreWidth, float spreadWidth, float gain) {
  vec2 dx = dFdx(at),dy = dFdy(at);
  vec2 filter2 = vec2(dot(dx,dx),dot(dy,dy)) * gain*gain;
  vec2 inner = sqrt((filter2+vec2(coreWidth*coreWidth))/max(vec2(1.e-12),filter2))*gain;
  vec2 outer = sqrt((filter2+vec2(spreadWidth*spreadWidth))/max(vec2(1.e-12),filter2))*gain;
  return textureGrad(uFabric,at,inner.x*dx,inner.y*dy).a - textureGrad(uFabric,at,outer.x*dx,outer.y*dy).a;
}
float fibreEnds(vec2 uv) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float scale = float(textureSize(uFabric,0).x);
  float footprint = scale * max(length(dx),length(dy));
  float radius = (1.89 + .51*smoothstep(.92,4.3,footprint)) / scale;
  float core = .956 - .179*smoothstep(2.76,5.74,footprint);
  vec2 x = core * dx, y = core * dy;
  vec2 broadX = x*sqrt(1.+(radius*radius)/max(1.e-11,dot(x,x)));
  vec2 broadY = y*sqrt(1.+(radius*radius)/max(1.e-11,dot(y,y)));
  return textureGrad(uFabric,uv,x,y).a - textureGrad(uFabric,uv,broadX,broadY).a;
}
#endif
float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Slope of a finite crease in cloth space. Use a soft raised lip and a
// tighter trough with tapered ends. Neither the mesh nor the print UVs move.
vec2 crease(vec2 p, vec2 origin, vec2 axis, vec2 size, float strength) {
  vec2 d = p - origin, across = vec2(-axis.y, axis.x);
  float x = dot(d,axis)/size.x;
  float y = dot(d,across)/size.y + .42*x*x;
  return across * (strength * y * exp(-x*x - y*y));
}
vec2 tension(vec3 p) {
  float side = sign(p.x);
  vec2 q = vec2(abs(p.x), p.y);
  float bias = side * .35 + p.z * .055;
  q.y += bias;
  // A compressed elbow, pull from the armhole, and cloth gathering at the welt.
  vec2 f = crease(q,vec2(12.8,8.6),vec2(.80,.6),vec2(2.7,.45),.62)
         + crease(q,vec2(13.3,7.25),vec2(.95,.31),vec2(2.35,.51),-.32)
         + crease(q,vec2(8.05,15.4),vec2(.78,-.63),vec2(3.17,.65),.37)
         + crease(q,vec2(7.3,3.25),vec2(.93,.37),vec2(3.95,.56),.39)
         + crease(q,vec2(6.4,2.3),vec2(.99,.14),vec2(3.1,.39),-.28)
         + crease(q,vec2(4.8,12.75),vec2(.21,.978),vec2(7.7,1.16),.22);
  return f * vec2(side,1.) * smoothstep(.25,2.,q.x);
}
vec2 artUv(int i, vec4 r, vec4 m) {
  vec2 q = vec2(vPrint.x - r.x, vPrint.y - (r.y + r.w * .5));
  float c = cos(m.w), s = sin(m.w); q = mat2(c, -s, s, c) * q;
  return vec2(q.x / r.z + .5, .5 - q.y / r.w); // v up
}
float sideOf(float side) { return side < .5 ? 0. : side < 1.5 ? smoothstep(.5, .6, vData.b) : smoothstep(.5, .6, vData.a); }
float inside(vec2 p) { return step(0., p.x) * step(p.x, 1.) * step(0., p.y) * step(p.y, 1.); }
// Bump from a height field, in the surface's own frame.
vec3 bump(vec3 pos, vec3 n, vec2 dH, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * face;
  return normalize(abs(det) * n - sign(det) * (dH.x * r1 + dH.y * r2));
}
// One thread layer: satin rows on a slant with staggered ends.
float threads(vec2 q, vec3 n, out float tone) {
  // Bend the rows locally. Rotating every vertex about the artwork origin
  // made stitch density change with distance from the left edge of a logo.
  q = mat2(.814, -.581, .581, .814) * q;
  float course = 45. * (q.y + .011 * sin(q.x * 3.5) + .002 * sin(q.x * 8. + q.y * 2.));
  float fade = 1. - smoothstep(.31, .64, length(vec2(dFdx(course),dFdy(course))));
  float row = floor(course);
  float shift = h31(vec3(row,.4,7.));
  float segment = q.x * 4.2 + mod(row, 4.)*.25 + .22*shift;
  float valley = abs(fract(course) - .5);
  float knot = 1. - smoothstep(.0,.055,abs(fract(segment)-.5));
  float twist = sin(6.2831853*(course*2.+q.x*21.)) * (1.-smoothstep(.09,.28,fwidth(course)));
  // Smooth the cross section at the needle holes so a single thread
  // cannot turn into a bright diagonal at the edge of a camera pixel.
  float satin = 1.-smoothstep(.16,.51,valley);
  // Keep a soft satin reflection after the individual rows fall
  // below a pixel. Its direction follows the local cloth normal.
  float fan = sin(5.3*q.y+.64*sin(2.61*q.x));
  float shine = pow(max(0.,dot(n,normalize(vec3(-.31+.16*fan,.29,1.)))),9.);
  tone = .38*(shine-.46)+fade*(.64*(shift-.5)+.45*(h31(vec3(row,floor(segment),3.))-.5)+.13*twist);
  return mix(.66, satin*(1.-.17*knot), fade);
}
`;

// Runs where three would read the base colour.
const FRAG_COLOR = /* glsl */ `
{
  // All distances here are measured in garment inches.
  vec3 bw = pow(abs(normalize(vObjN)), vec3(5.));
  bw /= bw.x + bw.y + bw.z;
  vec3 cut = vObj + .043*vec3(vnoise(vObj*.77), vnoise(vObj*1.13+1.1), vnoise(vObj*.92+19.));
  #ifdef PANEL_GRAIN
    // The yarn direction is independent of the printing UVs. Develop
    // both halves of a sleeve together and roll the cut over the arm.
    vec2 panelPull = .021*vec2(vnoise(vObj*1.1), vnoise(vObj*1.53+4.3));
    #ifdef BOX_TEE
      // Very small variations in tension along a picked course. At the
      // length of a swatch the next loop can be off by about one wale.
      vec2 feed = .061*vec2(vnoise(.571*vObj+41.23),vnoise(.621*vObj+6.21));
      vec2 threadsAt = vGrain+panelPull+feed;
    #elif defined(WORK_JACKET) || defined(BRUSHED_FLEECE) || defined(STAND_COLLAR)
      vec2 feed = .059*vec2(vnoise(vObj*.825+.01),vnoise(vObj*.717+4.5));
      vec2 threadsAt = vGrain+panelPull+feed;
    #else
      vec2 threadsAt = vGrain+panelPull;
    #endif
    #ifdef WORK_JACKET
      vec3 P = vObj;
      float ax = abs(P.x);
      float part = floor(vData.g*255.+.5);
      float sleeve = float(part==32.);
    #elif defined(CANVAS_BAG)
      float bagPart = floor(vData.g*255.+.5);
      float tape = float(bagPart==64.);
      // Woven webbing, cotton duck and the cross-cut slip pocket.
      vec2 bolt = threadsAt + panelPull*.81;
      bolt += .012*vec2(vnoise(vObj*2.23+.16),vnoise(vObj*2.51+1.83));
      bolt *= vec2(.999,1.136);
      threadsAt = mix(bolt,vec2(-bolt.y,bolt.x)*vec2(.941,1.094),float(bagPart==48.));
      threadsAt = mix(threadsAt,vPrint*vec2(.619,.776)+.62*panelPull,tape);
    #elif defined(BRUSHED_FLEECE)
      float fleecePart = floor(vData.g*255.+.5);
      #ifdef STAND_COLLAR
        bool onStand = fleecePart>52.;
        if (fleecePart>=52.) threadsAt.y *= -1.;
      #else
        const bool onStand = false;
      #endif
    #elif defined(BOX_TEE)
      float teePart = floor(vData.g*255.+.5);
      // Sleeve rows count from the crown down. Torso rows run up from
      // the bottom hem. The loops must open in the same direction.
      if (teePart==32.) threadsAt.y *= -1.;
    #endif
    // Differentiate the inverse chart. Project both axes back onto the
    // shaded tangent plane to avoid creasing at triangle boundaries.
    vec2 gx = dFdx(threadsAt), gy = dFdy(threadsAt);
    vec3 px = dFdx(vObj), py = dFdy(vObj), sheet = normalize(vObjN);
    float orientation = sign(gx.x*gy.y-gx.y*gy.x);
    vec3 endAxis = px*gy.y-py*gx.y;
    vec3 pickAxis = py*gx.x-px*gy.x;
    endAxis -= sheet*dot(sheet,endAxis);
    pickAxis -= sheet*dot(sheet,pickAxis);
    endAxis *= orientation/max(1.e-10,length(endAxis));
    pickAxis *= orientation/max(1.e-10,length(pickAxis));
    #ifdef WORK_JACKET
      // Paired ends are set closer than the heavy picks in the duck.
      const vec2 density = vec2(1.158,.96);
    #else
      const vec2 density = vec2(1.);
    #endif
    vec4 cloth = clothAt(threadsAt*density/uTile,.829*gx*density/uTile,.829*gy*density/uTile);
    #ifdef WORK_JACKET
      gWeave = .52*endAxis*(cloth.r-.5) + .67*pickAxis*(cloth.g-.5);
    #else
      gWeave = endAxis*(cloth.r-.5) + pickAxis*(cloth.g-.5);
    #endif
  #else
    vec4 tx = texture2D(uFabric, cut.zy/uTile,-.26);
    vec4 ty = texture2D(uFabric, cut.xz/uTile,-.26);
    vec4 tz = texture2D(uFabric, cut.xy/uTile,-.26);
    vec4 cloth = tx*bw.x + ty*bw.y + tz*bw.z;
    gWeave = vec3(0.,tx.y-.5,tx.x-.5)*bw.x
           + vec3(ty.x-.5,0.,ty.y-.5)*bw.y
           + vec3(tz.x-.5,tz.y-.5,0.)*bw.z;
  #endif
  float slub = vnoise(vObj * vec3(1.6, 3.4, 1.6)) * .6 + vnoise(vObj * vec3(7., 11., 7.)) * .4 - .5; // yarn irregularity you see from a step back
  // Resolve individual yarns up close. At catalogue distance retain the
  // lower-frequency dye and nap variation instead of aliasing the weave.
  float footprint = max(length(dFdx(vObj)), length(dFdy(vObj)));
  float yarn = vnoise(vObj * vec3(3.5, 31., 4.) + 14.) - .5;
  #ifdef WORK_JACKET
    float resolved = 1.-smoothstep(.004,.014,footprint);
    float dry = (cloth.a - .5)*1.05 + (cloth.b-.5)*(1.88-.93*resolved);
  #else
    vec3 fibreSample = cut * vec3(.326,.439,.335);
    #ifdef BOX_TEE
      fibreSample += .691*vec3(feed,feed.y)+.028*slub;
    #endif
    // Blend densities instead of blending coordinates. Otherwise the
    // yarn stretches across the armhole and reverses on rounded panels.
    float tuft = dot(bw,vec3(texture2D(uFabric,fibreSample.zy,-.36).a,
                             texture2D(uFabric,fibreSample.xz,-.36).a,
                             texture2D(uFabric,fibreSample.xy,-.36).a))-.5;
    #ifndef PANEL_GRAIN
    vec3 direction = normalize(vObjN);
    vec3 tangent = vec3(direction.z,0.,-direction.x);
    tangent *= inversesqrt(max(.001,dot(tangent,tangent)));
    vec3 threadSlope = tangent*(cloth.r-.5)+cross(direction,tangent)*(cloth.g-.5);
    gWeave = mix(threadSlope,gWeave,bw.y);
    #endif
    float viewCos = abs(dot(normalize(vNormal),isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition)));
    float rimLight = pow(max(0.,1.-viewCos),1.65);
    vec2 fibreUV = (cut.xy+cut.z*vec2(.39,.63))*vec2(.198,.218);
    float lint = texture2D(uFabric,fibreUV,-.38).a-texture2D(uFabric,fibreUV,1.47).a;
    float fleck = (tuft*.38+lint*.66)*(1.-smoothstep(.052,.124,footprint));
    float lightDye = smoothstep(.18,.62,diffuseColor.g);
    float dry = ((cloth.a-.5)*1.23 + (cloth.b-.5)*1.14 + fleck*.71)*(1.-lightDye*.51);
    #ifdef TRACK_JACKET
      // Fine continuous filaments have little diffuse contrast. Their
      // crossing slopes and varying gloss read mostly in reflected light.
      float resolved = 1.-smoothstep(.009,.032,footprint);
      vec2 filamentUv = mat2(.94,.341,-.341,.94)*(cut.xy+cut.z*vec2(.434,.775))*.131;
      float grit = texture2D(uFabric,filamentUv,-.69).a-texture2D(uFabric,filamentUv,1.46).a;
      dry = .776*dry+.312*fleck+.392*resolved*(cloth.b-.5)+.84*grit;
      gWeave *= .82+.19*resolved;
    #endif
    #ifdef RIB_KNIT
      dry *= .51;
    #endif
  #endif
  #ifdef JERSEY
    dry *= .49;
  #endif
  #if defined(STAND_COLLAR) || defined(BRUSHED_FLEECE) || defined(BOX_TEE) || defined(LINED_CANVAS)
    // Cotton ends sit above the rows of knitted yarn. Keep their light
    // response anchored to the cut piece as it turns away from the eye.
    // Band-pass density at the fibre scale. Use a second orientation
    // to avoid introducing a grid into the nap over large panels.
    vec2 napUv = mat2(.814,-.581,.581,.814) * (vObj.xy+vObj.z*vec2(.61,.27)+.012*slub);
    float loose = fibreEnds(napUv*.264);
    float freckle = fibreEnds(fibreUV*.874);
  #endif
  float tone = 1. + dry + slub * .123 + yarn * .145 * (1. - smoothstep(.024,.105,footprint));

  // sewing: seams, thread, rib, zip tape and knit loops, traced in inches front and back
  vec2 dq = vec2((vObj.x + uBox.x) / (4. * uBox.x), (vObj.y - uBox.y) / (uBox.z - uBox.y));
  vec3 sew = textureGrad(uDetail, dq + vec2(vObjN.z < 0. ? .5 : 0., 0.), dFdx(dq), dFdy(dq)).rgb - .5;
  float sewOn = uBox.w * smoothstep(.08, .32, abs(normalize(vObjN).z));
  #if defined(JERSEY)
    // Keep front neck binding off the lining visible through the opening.
    float neck = smoothstep(18.,22.,vObj.y)*(1.-smoothstep(4.8,7.4,abs(vObj.x)));
    sewOn *= mix(1.,smoothstep(-.55,.98,vObj.z*sign(vObjN.z)),neck);
  #endif
  #ifdef WORK_JACKET
    // Cut an oblique plane through the sleeve at its measured 25" mark.
    // Compensate for surface tilt on the rounded shoulder so that the rows
    // stay the same width clear around the crest.
    float turnAngle = vPrint.x/2.2;
    turnAngle -= step(3.141593,turnAngle)*6.283185;
    float depthSlope = dot(normalize(vObjN),vec3(-.85*sign(P.x),1.,0.));
    float joint = (P.y-22.36+.85*(11.26-ax))*inversesqrt(max(.873,1.7225-depthSlope*depthSlope));
    sewOn *= float(part == 0. || part == 144.);
  #endif
  #ifdef RIB_KNIT
    sewOn = 0.;
  #endif
  gSew = vec3(sew.xy * 2.8 * sewOn, 0.); tone *= 1. + sew.z * 1.42 * sewOn;
  #ifndef WORK_JACKET
    // Conserve local contrast on the underside of the stitch.
    tone *= 1. + clamp(sew.z*.85*sewOn,-.46,.38);
    gSew *= 1.24;
    tone = max(tone,.09);
  #endif
  if (uDrape > 0.) gSew.xy += tension(vObj) * uDrape * smoothstep(.17,.75,abs(vObjN.z));

  vec3 dyed = diffuseColor.rgb;
  #ifdef WORK_JACKET
    float cord = float(part == 64.);
    // The pile leans along the roll. Use material coordinates across the
    // stand and both points, including the return inside the opening.
    // The inside of the sleeve beyond its cuff return is visible
    // through the neck. Carry the blanket around the armhole.
    bool insideLimb = !gl_FrontFacing && (part==32. || part==0. || part==48. || part==16.);
    float linerBack = float(part==96. || insideLimb);
    float hangLoop = float(part==112. && P.y>24.);
    float binding = float(part==92.);
    float napGrain = vnoise(vec3(vPrint * vec2(35.,9.),31.))-.5;
    float pileBend = vnoise(P*vec3(1.8,1.3,2.2))-.5;
    float wc = vPrint.x * 11.43 + .142*slub + .064*yarn+.052*sin(vPrint.y*3.45);
    vec2 velvet = vec2(wc*.1,vPrint.y*1.158 + .035*pileBend);
    vec2 inner = (vGrain+.37*panelPull)*vec2(1.031,1.113);
    vec2 dx = .862*dFdx(velvet),dy = .862*dFdy(velvet);
    vec2 dl = .826*dFdx(inner),dr = .826*dFdy(inner);
    vec4 napMap = vec4(0.);
    if (part==64.) napMap = textureGrad(uDetail,velvet,dx,dy)-.502;
    if (linerBack>.5) napMap = textureGrad(uLining,inner,dl,dr)-.502;
    float wf = 1. - smoothstep(.35,1.12,length(vec2(dx.x,dy.x))*10.);
    float pile = napMap.b;
    float jacketHeight = cord * (.0062*pile+.0018*napGrain+.027*pileBend);
    vec2 pressedSlope = .022*cord*napMap.x*vec2(dx.x,dy.x);
    vec3 trim = mix(uTrimColor, vec3(dot(uTrimColor,vec3(.2126,.7152,.0722))), .28);
    dyed = mix(dyed, trim * (.374+.341*pile+.171*napMap.a), cord);
    dyed = mix(dyed, vec3(.133,.107,.092),linerBack);
    dyed = mix(dyed, vec3(.013,.011,.014),binding);
    float speckle = vnoise(vObj * vec3(21., 23., 21.) + 4.5) - .5;
    tone = mix(1. + .031*slub + .758*dry, 1. + slub*.16,cord) * (1. + sew.z*1.57*sewOn);
    tone += .221 * speckle * (1. - smoothstep(.03,.095,footprint));
    gWeave = mix(gWeave*1.06,endAxis*napMap.x+pickAxis*napMap.y,cord+linerBack);
    tone *= 1. + cord*(.45*napGrain*wf + .34*pileBend);
    // B follows the exposed face at each alternating yarn crossing.
    // Glints fall away naturally as the weave filters to its average.
    float fleck = vnoise(P*vec3(2.1, 22., 2.) + 31.) - .5;
    float crown = max(0.,cloth.b-.50);
    float glint = crown*crown*(1.-cord)*(1.-.64*resolved);
    tone += glint*(3.7+3.8*fleck+2.1*slub+2.1*pileBend);
    jacketHeight += .0021*glint;
    float yarnTone = (texture2D(uFabric, threadsAt * vec2(.35,.59), -.35).a-.5)*bw.z;
    tone += .641*yarnTone*(1.-cord)*(1.-smoothstep(.055,.115,footprint));
    float sideNap = texture2D(uFabric, P.zy*vec2(.37,.43) + panelPull*.19, -.24).a-.5;
    tone += sideNap*bw.x*.404*(1.-cord);
    jacketHeight += .0027*yarnTone*(1.-cord);
    // The nap on a folded edge catches more light than a seam channel.
    // Vary the dye along the yarn and over larger areas of the panel.
    float fade = vnoise(P*vec3(.85,1.23,.9) + 1.) - .5;
    float nap = .054*slub + .084*fleck*(1.-smoothstep(.038,.107,footprint)) + .094*fade;
    float relief = clamp(length(sew.xy)*3.1,0.,1.) * sewOn;
    // Mill tension creates a shallow wrinkle at the stitch, not across the panel.
    jacketHeight += .017*relief*(slub+.3*fade);
    // Slight draw-in of the shell near the stitched waistband and
    // along the edges of the front tape, away from the decoration zone.
    float shell = float(part == 0. || part == 16. || part == 48.);
    float bandDist = P.y-2.25;
    float chin = ax-.71;
    float hemStress = exp(-1.12*bandDist*bandDist);
    float tapeStress = exp(-3.25*chin*chin) * smoothstep(.35,1.8,P.z);
    float easing = vnoise(P*vec3(2.63,.66,.92)+.39*fade)-.5;
    float rippling = vnoise(P*vec3(.71,2.93,1.08))-.5;
    jacketHeight += shell * (.10*hemStress*easing + .077*tapeStress*rippling);
    tone *= 1. + shell*(.26*hemStress + .17*tapeStress)*slub;
    tone *= 1. + nap * (1.-.5*cord) + relief * (.19 + .43*slub);
    // Cuff stitching follows the turned edge, including the inside of
    // the arm, independently of the projection used for the shoulder.
    // Terminate the rear seam at the vent instead of crossing the flap.
    float ventGap = smoothstep(6.74,7.14,vPrint.x)*(1.-smoothstep(8.97,9.04,vPrint.x));
    float cuffEdge = min(abs(vPrint.y - 3.) + ventGap,abs(vPrint.y - .1));
    float cuff = exp(-361.*cuffEdge*cuffEdge) * sleeve;
    jacketHeight -= .021 * cuff;
    tone *= 1. - .48*cuff;
    float cuffLip = exp(-395.*pow(abs(cuffEdge-.06),2.))*sleeve;
    tone += .395*cuffLip;
    jacketHeight += .0093*cuffLip;
    // Use the actual depth of the cloth for the forward shoulder seam.
    // The same stitch path crosses the shell and the loft, ending exactly
    // at the armhole. Projecting it onto both surfaces produced a fork.
    float run = ax-4.3;
    float slopeRun = max(0.,ax-8.);
    float yLine = 27.01 - .255*run - .045*run*run - .19*slopeRun*slopeRun;
    float crestLine = (yLine-P.y)*inversesqrt(1.+pow(abs(.255+.09*run+.38*slopeRun),2.)) + .024*slub;
    float shoulder = smoothstep(3.32,4.25,ax)*smoothstep(20.92,22.21,P.y)*smoothstep(.12,.58,P.z)
      * (shell + sleeve*smoothstep(.374,.455,joint));
    vec3 thread = vec3(0.);
    float change = .46*yarn+.72*slub;
    float shoulderRun = (.839*ax-.53*P.y)+.015*fade;
    float crestDist = crestLine-.105-.14*clamp(floor((crestLine-.035)/.14),0.,2.);
    float ridge = exp(-672.*crestLine*crestLine);
    float topRow = exp(-369.*crestDist*crestDist);
    thread += shoulder*sewnRow(shoulderRun,crestDist,8.66,change);
    jacketHeight += shoulder*(-.027*ridge+.024*exp(-22.*pow(abs(crestLine-.14),2.)));
    tone *= 1.+shoulder*(-.218*topRow-.629*ridge+.128*exp(-24.*pow(abs(crestLine-.21),2.)));
    // Fell the sleeve into that single join.
    float sewDist = joint-.104-.137*clamp(floor((joint-.0355)/.137),0.,2.);
    // The rear sleeve seam follows the curved panel from its armhole
    // all the way to the cuff. All three rows turn with the sleeve.
    float rear = (ax-15.52+.345*P.y-.39*smoothstep(11.2,18.9,P.y)+.13*smoothstep(16.2,19.2,P.y))*.95;
    float rearPanel = smoothstep(.15,.68,-sin(vPrint.x / 2.2));
    float rearDist = rear-.123-.143*clamp(floor((rear-.0515)/.143),0.,2.);
    float drop = clamp(25.4-P.y,0.,8.);
    float fold = ax - (8.89 + .17*drop - .008*drop*drop);
    float creaseWeight = smoothstep(17.64,19.86,P.y)*(1.-smoothstep(24.62,25.56,P.y));
    // The fold flattens over the shoulder. Continue the stitch on the
    // shared crown until it meets the forward shoulder seam.
    float overShoulder = smoothstep(24.87,25.54,P.y);
    float pleat = float(part == 48.) * smoothstep(16.56,17.28,vPrint.y)
      + float(part == 16.) * (1.-smoothstep(-.05,0.,crestLine)) * overShoulder;
    float pleatLine = mix(vPrint.x+.218, ax-8.37-.139*P.z*P.z, overShoulder);
    pleat*=1.-smoothstep(1.06,1.46,P.z);
    float pleatSeam = exp(-492.*pleatLine*pleatLine)*pleat;
    thread += pleat*sewnRow(P.y,pleatLine,8.91,change);
    jacketHeight -= pleatSeam*.018;
    tone *= 1.-pleatSeam*.38;
    tone += pleat*.67*exp(-32.*pow(abs(pleatLine-.136),2.));
    tone -= pleat*overShoulder*.33*exp(-317.*pow(abs(pleatLine-.193),2.));
    float foldRim = float(part == 16. || part == 48.)*creaseWeight;
    tone += foldRim*.48*exp(-110.*pow(abs(vPrint.x+.054),2.));
    float exposed = mix(1.,smoothstep(-.12,.115,fold),creaseWeight);
    float belowJoint = sleeve * rearPanel * exposed * (1.-smoothstep(-.05,.05,joint)) * (1.-smoothstep(19.02,19.34,P.y));
    float armhole = sleeve*smoothstep(8.44,8.83,ax)*smoothstep(19.55,20.03,P.y);
    float seam = exp(-490.*joint*joint)*armhole + exp(-490.*rear*rear)*belowJoint;
    float seamRow = exp(-481.*sewDist*sewDist)*armhole + exp(-370.*rearDist*rearDist)*belowJoint;
    // Arc length sampled on the line of the fell. The front and back
    // paths meet at zero, where a projection would stretch the thread.
    float armRun = 3.1345*turnAngle-1.0084*sin(turnAngle)+.0855*(1.-cos(turnAngle))+.013*fade;
    thread += armhole*sewnRow(armRun,sewDist,8.85,change)
           + belowJoint*sewnRow(vPrint.y,rearDist,8.75,change);
    float lapped = exp(-15.*pow(abs(rear-.236),2.))*belowJoint;
    float turned = exp(-16.*pow(abs(joint-.16),2.))*armhole;
    jacketHeight += -.026*seam+.022*lapped+.022*turned;
    tone *= 1.-.261*seamRow-.677*seam+.203*lapped+.15*turned;
    // Workwear abrasion along the turned lip of the fell.
    float channels = (seam + seamRow)+shoulder*(topRow+ridge)+pleatSeam;
    tone += .217*(lapped+turned)*(1.-seamRow)*(1.-seam);
    tone += .21*shoulder*exp(-12.*pow(abs(crestLine-.236),2.))*(1.-topRow)*(1.-ridge);
    // The turned welt has a perimeter row and a short line across
    // each end. Follow the seam at a constant distance from its lip.
    float welt = float(part==128.);
    float piping = float(part==144.);
    float flap = float(part==160.);
    float insetEdge = vPrint.y-.105;
    float barStitch = mix(.664*ax+.749*P.y,P.y,step(12.,P.y));
    vec2 crossGrain = vec2(dFdx(insetEdge), dFdy(insetEdge));
    vec2 course = vec2(dFdx(vPrint.x), dFdy(vPrint.x));
    float bar = smoothstep(.66,.965,abs(dot(crossGrain,course))/
                         max(.000001,length(crossGrain)*length(course)));
    float stitchRun = mix(vPrint.x,barStitch,bar);
    thread += (welt+flap)*sewnRow(stitchRun,insetEdge,8.72,change);
    float tapeRow = vPrint.y-mix(.26,.488,step(.374,vPrint.y));
    thread += piping*sewnRow(vPrint.x,tapeRow,9.16,change);
    thread += sleeve*sewnRow(vPrint.x*1.041,cuffEdge-.112,8.16,change);
    thread += cord*sewnRow(max(vPrint.x,3.-vPrint.y),min(vPrint.x,3.-vPrint.y)-.115,9.22,change);
    thread += binding*sewnRow(vPrint.x,abs(vPrint.y-.425)-.337,10.3,change);
    thread += hangLoop*sewnRow(vPrint.y,abs(vPrint.x)-.128,10.6,change);
    float turnBack = float(part==94. || part==95.);
    float bandHeight = mix(2.25,2.16,float(part==95.));
    float turnDist = mix(vPrint.y-.121,vPrint.y-bandHeight+.137,step(.95,vPrint.y));
    thread += turnBack*sewnRow(vPrint.x,turnDist,8.6,change);
    float innerFold = exp(-27.*pow(abs(vPrint.y),2.));
    jacketHeight -= turnBack*.014*exp(-370.*turnDist*turnDist);
    // Wash softens the folded lip and exposes more thread than panel.
    float rolled = exp(-361.*pow(abs(vPrint.y-.083),2.));
    float channel = exp(-812.*pow(abs(vPrint.y-.177),2.));
    float opening = exp(-340.*pow(abs(vPrint.y-.279),2.));
    tone *= 1.+piping*(.313+.18*rippling);
    tone *= 1.+welt*(.26+.17*slub+.291*rolled-.34*channel+.20*opening);
    jacketHeight += welt*(.007*rolled-.009*channel);
    // An eased twin fold at the waist and the outer row at the hem.
    float riseBand = P.y-2.25+.021*slub+.009*sin(P.x*6.21+.57*P.z);
    float foot = P.y-.103+.008*slub;
    float turn = min(abs(riseBand),abs(foot));
    float hemShade = exp(-436.*turn*turn);
    float belt = shell*(1.-smoothstep(2.71,3.02,P.y));
    thread += belt*sewnRow(vPrint.x,mix(foot,riseBand+.079,step(1.,P.y)),8.36,change);
    jacketHeight += belt*(.018*exp(-61.*turn*turn)-.028*hemShade);
    tone *= 1.+belt*(.239*exp(-84.*turn*turn)-.733*hemShade);
    // Compression just outside the tape and near the pressed fold.
    float cf = (ax-.59)*smoothstep(0.,1.,P.z);
    float pressed = shell*smoothstep(.5,1.6,P.z)*(1.-smoothstep(22.4,23.,P.y));
    tone *= 1.+pressed*(.23*exp(-3.*cf*cf)-.62*exp(-160.*cf*cf));
    // Thin raised cord along the leading edge of the folded collar.
    float point = min(vPrint.x, 3.-vPrint.y);
    tone += .204*cord*exp(-530.*point*point);
    // The underside of the shell seen through the neck sits in the
    // same shadow as the facing, including during the shoulder close-up.
    if (part == 96.) tone *= .76;
    if (!gl_FrontFacing && (part == 0. || part == 32.)) tone *= .105;
    vec2 grain = mat2(.904,.427,-.427,.904) * (threadsAt * vec2(.21,.22) + panelPull);
    // A yarn crossing occupies less than one pixel at catalogue size.
    // Carry aggregate contrast in the longer fibres. Both samples stay
    // in material space so they remain fixed as the camera turns.
    vec2 cell = (P.xy + P.z*vec2(.79,.41) + panelPull)*vec2(.115,.134);
    float fuzz = staple(grain,.00051,.00361,.746)+.28*(texture2D(uFabric,grain,1.36).a-.502);
    // Short exposed picks sit at an angle to the longer dyed slubs.
    // One high-passed octave preserves the speckle through the mip chain.
    vec2 picks = mat2(.826,.564,-.564,.826)*grain * vec2(.833,1.024);
    vec4 finePick = texture2D(uFabric, picks, -.6);
    float dryFleck = staple(picks,.00054,.00288,.686)+.19*(finePick.b-.5);
    float fly = staple(cell,.00054,.00231,.627);
    float flecks = .388*fuzz+1.008*fly+.684*dryFleck;
    // Keep the short threads the lens still resolves. The smaller-scale
    // fluctuations are already integrated by the texture mip chain.
    vec2 looseUV = (threadsAt+.28*panelPull)*vec2(.316,.338);
    float individual = staple(looseUV,.0005,.00327,.623);
    // Pairs of ends travel together in this heavy duck. Integrate
    // the two diagonals of each crossing separately. The short axis
    // goes out of focus first around the side of the sleeve.
    vec2 ends = mat2(.998,.057,-.057,.998) * threadsAt;
    ends *= vec2(18.56,16.12);
    ends += .069*(vec2(yarn,slub)+vec2(pileBend,fade));
    vec2 wave = vec2(ends.x-ends.y, ends.x+ends.y);
    vec2 rateX=dFdx(wave),rateY=dFdy(wave);
    vec2 keep = 1.-smoothstep(vec2(.34),vec2(.61),sqrt(rateX*rateX+rateY*rateY));
    vec2 pair = 1.627*keep*cos(6.283185*wave);
    float threadPickup = .54*pair.x-.46*pair.y;
    float faceWeave = bw.z*(1.-cord)*(.53+.47*smoothstep(.005,.027,footprint));
    float tensionGrain = smoothstep(.05,.82,threadPickup);
    tone *= 1. + faceWeave*(.064*threadPickup+.082*tensionGrain)*(1.+flecks-.65*slub+.67*fade);
    pressedSlope += faceWeave*.0019*vec2(dot(rateX,pair),dot(rateY,pair));
    tone += cord*wf*(.62*fly+.63*dryFleck+.29*slub);
    // A handful of overdyed weft strands are visible well before
    // individual warp ends. Turn them with the sleeve or pocket.
    vec2 weftUV = (threadsAt+vec2(.045*fade,.023*pileBend))*vec2(.163,.312);
    float warpSlub = staple(weftUV,.00051,.00508,.725);
    float longSlub = vnoise(vec3(threadsAt*vec2(3.58,21.6),65.))-.5;
    // Dye runs further along the pick than it travels across it.
    // Vary the lint independently over the paired warp ends.
    float along = staple((threadsAt+4.1*panelPull)*vec2(.098,.461),.001,.014,.69);
    vec2 broken = threadsAt+.6*panelPull+(cut.xy-vObj.xy);
    float lintPatch = staple(broken*vec2(.391,.416),.00114,.022,.716);
    float woven = (.56*warpSlub+.197*longSlub)*(1.-smoothstep(.027,.079,footprint))
                + 2.04*along+1.18*lintPatch;
    tone+=woven*(.756+.244*bw.z)*(1.-cord)*(.66+.43*fade+.411*hemStress*shell+.21*sleeve*(1.-smoothstep(2.,5.9,vPrint.y)));
    float ribEdge = 1.-smoothstep(.028,.12,point);
    tone+=cord*(.25+1.37*flecks+.52*slub)*ribEdge;
    // The locker loop emerges above the dark binding. It catches the
    // key as it turns towards the opening at centre back.
    tone*=1.+hangLoop*(.165+.64*slub+.53*fly);
    vec2 blanket = inner*vec2(.443,.391);
    float outerNap=texture2D(uLining,blanket-.43).a-.502;
    float melange=texture2D(uLining,blanket.yx*.43).b-.502;
    tone=mix(tone,.982+1.62*napMap.a+1.97*napMap.b+.344*fly+1.41*outerNap+.64*melange,linerBack);
    jacketHeight+=linerBack*(.0077*melange+.004*outerNap);
    tone+=cord*(.58*napMap.a+.13*napGrain+.24*flecks+.142*melange);
    tone+=.185*cord*(pileBend+fade);
    tone+=turnBack*(.24+.28*slub)*innerFold;
    tone *= 1. + (1.-.47*cord)*(.43+1.11*smoothstep(.005,.0234,footprint))*flecks;
    // Raised fibres catch a wider reflection on a convex turn than
    // in the valleys. Use the unperturbed panel normal for that roll.
    vec3 clothN = normalize(vNormal);
    vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
    float incidence = abs(dot(eye,clothN));
    float grazing = pow(1.-min(1.,incidence),1.65);
    float raised = sleeve + shell + welt;
    float middle = smoothstep(.5,1.,incidence);
    float arc = sleeve*(1.-smoothstep(14.,22.,P.y));
    float finish = (.177*grazing*raised + arc*(.048+.076*(1.-middle)))*vData.r;
    float darkCanvas = 1.-smoothstep(.12,.51,dyed.g);
    dyed += (dyed*.5 + vec3(.045)*darkCanvas)*finish;
    // Keep the sunken picks quieter on bent sleeves, and let the
    // folded margins reflect some neutral light from the cotton.
    float gathered = sleeve * (1.-smoothstep(2.,6.8,P.y));
    float edgeLight = shell*(hemStress+.66*tapeStress) + .84*gathered + lapped + turned
      + shoulder*exp(-7.*pow(abs(crestLine-.21),2.));
    dyed += vec3(.0106)*darkCanvas*edgeLight*(.78+.76*fade+.49*slub);
    // A broad reflection across the grain follows the turn of the cloth,
    // including on the back. Keep this on the shell, beneath the print.
    vec3 halfDir = normalize(eye+vec3(-.79,.46,.44));
    float roll = pow(max(0.,dot(clothN,halfDir)),12.);
    float fibreLight = roll * darkCanvas * vData.r * (1.+.39*slub+.35*fade);
    dyed += vec3(.023,.022,.019)*fibreLight*(raised+.53*cord);
    // Small breaks in tension soften the otherwise uniform hem.
    float pressedBand = (shell+arc)*(1.-smoothstep(.6,3.1,mix(P.y,vPrint.y,sleeve)));
    jacketHeight += pressedBand*.044*(easing+.58*fade);
    tone += pressedBand*(.2*slub+.19*fade+.26*easing);
    tone = mix(tone,1.,.12*arc*(1.-min(channels,1.)));
    tone += gathered * (.121*rippling + .11*fleck + .095*fade);
    jacketHeight += .026*gathered*rippling;
    // Resolve the longer cotton fibres only in the close-up. A separate
    // crossing angle keeps this fine layer out of phase with the weave.
    vec2 tuft = mat2(.87,-.49,.49,.87)*grain;
    float lint = texture2D(uFabric,tuft*vec2(1.91,4.5)).a-.5;
    tone += lint*(.91-.5*cord)*(1.-smoothstep(.014,.04,footprint));
    // Less exposed dye contrast on the lightest colour than on walnut.
    // Soften only the loose fibre tips at the outside of the canvas.
    // The inner gusset keeps its contact shadow at grazing angles.
    tone *= 1.+.15*fly*raised+.17*grazing*flecks*raised;
    jacketHeight += .0018*fuzz*raised*(1.-cord);
    float lightCotton = .386*smoothstep(.067,.183,diffuseColor.g)
                          + .614*smoothstep(.225,.513,diffuseColor.g);
    float facingLight = max(0.,dot(eye,clothN));
    float tipLight = (1.06+2.43*smoothstep(.003,.019,footprint)*(1.-.436*smoothstep(.012,.043,footprint)))*(1.-smoothstep(.076,.201,footprint));
    tipLight *= 1.-.364*smoothstep(.078,.163,diffuseColor.g)-.146*lightCotton;
    tone += (.93+.136*facingLight)*tipLight*individual*(1.-.51*cord)*(1.-.52*min(1.,channels));
    tone *= 1.+.068*(1.-lightCotton)*raised*(1.-grazing);
    // Bleached cotton loses less colour at a raised yarn crossing.
    // Keep the dark seams and the shadow of each row of stitching.
    tone = max(.15,mix(tone,1.,.648*lightCotton*(1.-.77*cord)*(1.-.84*clamp(channels,0.,1.))));
    // Keep the thread readable at an oblique viewing angle.
    float bleached = mix(1.,.647,lightCotton);
    jacketHeight += bleached*thread.y;
    tone *= max(.19,1.+bleached*thread.x);
    dyed += (1.-lightCotton)*thread.z*vec3(.84,.911,.82);
    gWeave*=1.-.372*lightCotton;
    pressedSlope*=1.-.19*lightCotton;
  #endif
  #ifndef WORK_JACKET
    float darkDye = 1.-smoothstep(.032,.29,dyed.g);
    float rim = rimLight*vData.r;
    #ifdef TRACK_JACKET
      dyed += .0065*rim*(1.+.42*fleck);
    #else
      // Diffuse fibre reflection rolls around the form at oblique
      // incidence. Preserve the hue of lighter garment colours.
      dyed += (.021*darkDye+.042*dyed)*rim*(1.+.34*fleck);
    #endif
  #endif
  vec3 base = dyed * tone;


  gHeight = 0.; gSlope = vec2(0.); gInk = 0.; gRough = clamp(roughness + dry * .12 + slub * .08, .42, .99); gClothMix = 1.;
  #ifdef WORK_JACKET
    gHeight = jacketHeight;
    gSlope = pressedSlope;
  #endif
  #ifdef TRACK_JACKET
    // Soft matte plain weave. The plies and slubs run with the warp
    // while fine ripples gather close to each elastic channel.
    float panel = floor(vData.g * 255. + .5);
    float wrist = float(panel == 32.);
    float hem = float(panel == 12.);
    float band = max(wrist,hem);
    float body = float(panel == 0.);
    float arm = float(panel == 8.);
    float stand = float(panel == 52.);
    float x = abs(vObj.x), y = vObj.y;
    float above = y + 3.14 - .157*(x-12.16);
    float across = mix(vObj.x+.33*vObj.z,vPrint.x,arm+band+stand);
    float gather = (1.-smoothstep(.21,1.91,above))*arm
      + body*(1.-smoothstep(1.31,3.18,y))*smoothstep(.49,1.14,x);
    float fine = 1.-smoothstep(.012,.054,footprint);
    float crease = vnoise(vObj*vec3(5.6,1.91,3.8)+43.)-.5;
    float wrinkle = vnoise(vObj*vec3(1.53,.87,1.45)+.59*crease)-.5;
    float pebble = vnoise(vObj*vec3(26.,32.,22.)+.51*crease)-.5;
    float spring = vnoise(vObj*vec3(8.1,3.6,7.12)+vec3(crease,wrinkle,slub)*.81)-.5;
    float filament = (.81*dot(cloth.rg-.5,vec2(.81,-.59))+.29*(cloth.b-.5))*resolved;
    float shortFold = vnoise(vec3(across*11.+.81*spring,.76*y,vObj.z*2.))-.5;
    float ripple = vnoise(vec3(across*4.9+.53*wrinkle,1.39*y+.48*spring,3.19*vObj.z))-.5;
    float flutter = .0031*crease+.0062*wrinkle+.0017*spring;
    float biasCut = smoothstep(2.,7.,vObj.x);
    float strain = .52+.24*smoothstep(.12,.92,length(vec2(dFdx(vObj.z),dFdy(vObj.z)))/max(.003,footprint));
    strain *= 1.-.56*body*biasCut*smoothstep(7.,18.,y);
    float lintMask = 1.-smoothstep(.021,.069,footprint);
    float minute = vnoise(vec3(threadsAt*vec2(29.31,25.6)+.67*wrinkle+.48*spring,.614*crease))-.5;
    gFrost = .188*wrinkle+.233*spring+.541*minute*lintMask+.145*pebble+.539*filament;
    base *= 1.+arm*(.043*spring+.101*minute*lintMask);
    gHeight += 1.14*flutter + .0011*pebble*fine;
    gHeight += .007*strain*vnoise(cut*vec3(6.,5.1,3.6)+vec3(crease,spring,wrinkle)*.53);
    gHeight += (.031*ripple+.016*shortFold+.019*wrinkle)*gather;
    base *= 1.+.086*crease+.045*wrinkle+.074*spring+.045*fleck+.141*pebble*fine+.037*pebble;
    // Sunken seam with two rows of lockstitches. Work in inches on the
    // pattern so neither row appears a second time on a nearby fold.
    float seam = mix(9.,vPrint.y,arm);
    seam = mix(seam,vPrint.y,stand);
    seam = mix(seam,.83-vPrint.y,hem);
    seam = mix(seam,vPrint.y-.055,wrist);
    float through = vPrint.x;
    if(panel==96.) {
      seam = .336-abs(vPrint.x);
      through = vPrint.y;
    }
    float d = seam-.0071*spring;
    float width = length(vec2(dFdx(d),dFdy(d)));
    float edge = strandProfile(d,width,.039);
    float welting = exp(-69.*(d-.108)*(d-.108));
    float gatherEdge = (vnoise(vec3(through*6.6+.4*spring,d*2.16,7.39))-.5)*welting;
    float seamFade = 1.-smoothstep(.077,.18,width);
    float tension = .33*crease+.51*spring+.11*slub;
    float spacer = mix(.109,.137,band);
    vec3 topRow = sewnRow(through,d-.071,11.18,tension);
    vec3 backRow = sewnRow(through+.033,d-.071-spacer,11.18,tension+.1);
    float returnLine = float(panel==96.);
    vec3 sewn = topRow + (.896-.89*returnLine-.31*stand)*backRow;
    // Folded tape edge and the return stitch in the throat.
    sewn += .87*returnLine*sewnRow(through,.288-d,11.2,tension);
    sewn += .88*float(panel==53.)*sewnRow(vPrint.x,abs(vPrint.y-.465),10.8,tension);
    float ridge = (.016*welting-.016*edge+.043*gatherEdge)*seamFade;
    gHeight += ridge+.912*sewn.y;
    float stitchShade = (.024*welting-.27*edge+.451*gatherEdge)*seamFade;
    base = base*(1.+stitchShade+.938*sewn.x)+.309*sewn.z;
    // The shoulder seam runs without a break from the collar stand
    // to the dropped armhole. Turn it over the front by one seam width.
    float shoulderZ = -.248+.363*smoothstep(8.13,10.34,x);
    float run = (x-3.52)*1.094+.138*max(0.,x-8.29);
    float press = vObj.z-shoulderZ+.0071*wrinkle+.0086*spring;
    float thick = length(vec2(dFdx(press),dFdy(press)));
    float yoke = smoothstep(21.17,21.43,y) * smoothstep(3.4,3.71,x);
    yoke *= body+arm*smoothstep(-.044,.007,vPrint.y);
    yoke *= 1.-smoothstep(.084,.27,thick);
    vec3 yokeThread = sewnRow(run,press-.078,11.19,tension);
    yokeThread+=.78*sewnRow(run+.035,press-.173,11.19,tension);
    float cutLine = strandProfile(press,thick,.038);
    float ease = exp(-63.*(press-.105)*(press-.105));
    float puckering = ease*(vnoise(vec3(6.27*run,press*2.17+.69*spring,1.83))-.53);
    gHeight += yoke*(.916*yokeThread.y-.019*cutLine+.015*ease+.031*puckering);
    base=base*(1.+yoke*(yokeThread.x-.39*cutLine+.077*ease+.27*puckering))+.397*yokeThread.z*yoke;
    float keyhole = smoothstep(.09,.27,vObj.z)*max(body,stand);
    float gatherZip = exp(-18.*(x-.39)*(x-.39))*keyhole;
    float rippleZip = vnoise(vObj*vec3(2.17,7.31,3.31)+.82*spring)-.5;
    gHeight += .056*rippleZip*gatherZip;
    base *= 1.+(.598*rippleZip-.169)*gatherZip;
    // The seam holding the elastic interrupts the folds. Index each
    // pleat separately so their width and tilt vary from one to the next.
    float line = vPrint.y;
    float channel = hem * smoothstep(.79,.86,line);
    float cell = vPrint.x*5.1+.42*ripple+.37*spring+.17*channel;
    float drift = h31(vec3(floor(cell),4.97,.712));
    float low = sin(line*7.10+drift*.95);
    cell += .18*low+(.21*drift-.108)*line+.064*pebble;
    float tuck = pow(max(0.,cos(6.2831853*cell)),2.);
    float slope = sin(6.2831853*cell+.22);
    float resolvedBand = 1.-smoothstep(.036,.098,fwidth(vPrint.x));
    float daylight = .72+.28*sin(3.362*across+.61*wrinkle);
    float release = smoothstep(.001,.25,line)*(1.-smoothstep(.78,.994,line));
    float elastic = mix(release,.61+.39*abs(sin(3.4*line+.23)),hem);
    float dart = (slope*.61-.48*tuck)*elastic*daylight;
    dart += .56*shortFold+.32*ripple+.12*crease+.21*spring;
    float centreSeam = exp(-885.*(line-.813)*(line-.813))*hem;
    dart *= band*(.11+.89*resolvedBand)*(1.-.76*centreSeam);
    gHeight += .033*dart-.017*centreSeam;
    base *= 1.+.14*band+.68*dart-.29*centreSeam;
    gRough = clamp(gRough+.024*wrinkle+.018*crease+.033*band
                  -.056*filament+.041*spring+.032*pebble*fine,.824,.991);
    if(panel==96.) {
      float lip = exp(-1210.*(abs(vPrint.x)-.162)*(abs(vPrint.x)-.162));
      base *= .46+.47*smoothstep(.06,.145,abs(vPrint.x))+.19*lip;
      gRough = .76;
    }
    if(panel==80.) {
      // Two banks of eight strands cross in opposite directions over
      // the elastic core. Follow them through the bend under the stop.
      float phase = vPrint.x*(8./(.041*6.283185307));
      float twine = vPrint.y*20.37+.035*spring;
      vec2 path = phase+twine*vec2(1.,-1.);
      vec2 pitch = sqrt(pow(abs(dFdx(path)),vec2(2.))+pow(abs(dFdy(path)),vec2(2.)));
      vec2 fade = 1.-smoothstep(vec2(.24),vec2(.69),pitch);
      vec2 roll = cos(6.2831853*path);
      float over = .5+.5*cos(3.14159265*path.x)*cos(3.14159265*path.y);
      vec2 ends = cos(6.2831853*(3.61*path-1.61*path.yx))*(1.-smoothstep(vec2(.07),vec2(.188),pitch));
      vec2 layers = fade*(.8*roll+.36*ends);
      float braid = mix(layers.y,layers.x,over)+.143*dot(fade,roll);
      base = vec3(.0124+.0051*braid+.0021*pebble);
      gWeave *= .089;
      gRough = .66-.116*braid;
      gHeight = .0025*braid+.00087*pebble;
    }
  #endif
  #if defined(STAND_COLLAR) || defined(LINED_CANVAS)
    #ifdef STAND_COLLAR
    if (onStand) {
    #endif
    // Distances along the seam and perpendicular to it are authored on
    // the cut pieces. This keeps the rows in place as the sleeve turns.
    float panel = floor(vData.g*255.+.5);
    float ax = abs(vObj.x);
    float detail = 1.-smoothstep(.027,.084,footprint);
    float fiber = vnoise(cut*vec3(34.,42.,38.)+5.1)-.5;
    #ifdef LINED_CANVAS
      vec2 liningAt = vec2(vGrain.x,vGrain.y)*vec2(1.031,1.112);
      float lined = float(panel==72. || panel==74.);
    #else
      vec2 liningAt = (vGrain+.61*panelPull)*vec2(1.376,1.438);
      float lined = float(panel==70.);
    #endif
    vec2 gradL = dFdx(liningAt)*.844, gradR = dFdy(liningAt)*.844;
    vec4 liner = vec4(0.);
    if (lined>.5) {
      // This chart belongs to the inside ply. Orient the exposed
      // yarns along the actual grain of the lining at the fold.
      liner = textureGrad(uLining,liningAt,gradL,gradR)-.502;
      gWeave = endAxis*liner.x+pickAxis*liner.y;
    }
    float returnRib = float(panel==13.);
    float rib = float(panel==12.) + returnRib;
    float front = step(.0,vObj.z);
    float join = float(panel==32. || panel==52.);
    float facing = float(panel==56.);
    float neck = float(panel==52.);
    float crossD = vPrint.y+.012*slub;
    float centerRib = 0.;
    #ifdef LINED_CANVAS
      centerRib = rib*front*(1.-smoothstep(3.,3.04,ax));
      rib -= centerRib;
      float threadD = mix(crossD+.196,abs(crossD+.196)-.102,step(.051,abs(crossD+.196)));
      float teeth = abs(vPrint.x);
      float edge = abs(teeth-.45)-.076;
      float grainX = 8.64;
      // The plain weave already carries the crossing yarns.
      // Keep stray fibres in the plane of the blanket and duck.
      // Avoid a second stripe in front elevation across the side.
      float ends = (1.-smoothstep(.048,.123,footprint))*(.267*freckle+.429*loose+.138*fleck);
      float bloom = (.103+.33*darkDye)*(.22+.78*rimLight);
      float wrinkleDye = 1.+.79*darkDye;
      float mottled = vnoise(1.6*cut+2.)-.5;
      vec3 shake = .59*vec3(slub,fiber,yarn);
      float crumple = vnoise(cut*vec3(2.44,1.1,2.42)+shake*.21+2.45)-.5;
      float creases = 1.-smoothstep(.1,3.51,abs(vObj.y-2.1));
      float wrinkles = max(creases,float(panel==32.)*smoothstep(12.61,17.5,vObj.y));
      float placket = float(panel==56.);
      float pucker = max(wrinkles,max(placket,float(panel==64.)));
      float stress = vnoise(cut*vec3(3.95,1.57,2.6)+17.84+slub*.16)-.5;
      base = mix(diffuseColor.rgb,base,.66);
      base *= max(.25,1.+wrinkleDye*(.068*mottled+.038*fiber+.088*fleck+ends*.827));
      base += (.06*base+vec3(.004))*bloom;
      // Worn high points of dark duck catch the key in the exposed cotton.
      float face = max(0.,dot(normalize(vNormal),normalize(vec3(-.726,.53,.67))));
      float wash = pow(face,2.)*.45+.2*rimLight+.096;
      base += .0074*wash*max(.18,1.+.46*slub+.36*yarn+1.9*ends)*darkDye;
      base *= 1.-.17*darkDye*smoothstep(.017,.173,diffuseColor.g);
      base = mix(base,vec3(dot(vec3(.21,.72,.07),base)),.068*darkDye);
      gHeight += .00174*ends;
      gHeight += .0048*fleck+.005*mottled;
      base *= mix(vec3(1.),vec3(1.023,1.133,1.415),lightDye);
      base *= 1.-rib*.063+.129*stress*pucker;
      base *= 1.+placket*mix(.062,.224,lightDye);
      // Contact under the cords, grommets and placket return.
      float drawcord = smoothstep(15.58,16.29,vObj.y)*(1.-smoothstep(23.47,23.83,vObj.y));
      float run = 1.76-.068*(vObj.y-16.)+.102*cos(vObj.y*.69)-.117*smoothstep(21.,23.2,vObj.y);
      float cordShadow = drawcord*front*exp(-52.*pow(abs(ax-run),2.));
      base *= 1.-.17*cordShadow*float(panel==0. || panel==64.);
      base *= 1.-.857*placket*exp(-501.*teeth*teeth);
      base *= 1.+placket*(.12*crumple+.1*slub);
      float guard = exp(-793.*pow(abs(teeth-.56),2.));
      base *= 1.-.41*guard*placket;
      gHeight+=.012*crumple+.009*pucker*stress+.010*placket*stress;
      gWeave *= .73+.18*detail;
      float duckNap = vnoise(cut*vec3(52.7,44.7,47.4)+12.+.21*yarn)-.5;
      float speck = vnoise(cut*vec3(28.7,39.7,22.3)+.13*slub)-.5;
      base *= 1.+.149*duckNap+.063*speck;
      gHeight+=.00214*duckNap+.00067*speck;
      gHeight += .006*mottled+.004*slub+.0013*fiber;
      // Straight grain through the pocket. Two rows of lockstitch
      // turn together along each curved hand opening.
      float seamAt = 5.;
      float along = vPrint.y;
      float smallRoll = 0.;
      if(panel==48.){
        float crossEdge = min(vPrint.x,vPrint.y);
        seamAt = abs(crossEdge-.206)-.116;
        smallRoll = exp(-486.*pow(abs(crossEdge-.021),2.));
        along = mix(vObj.x,vPrint.y,step(vPrint.x,vPrint.y));
        float tunnel = 1.-smoothstep(.31,.39,crossEdge);
        base *= 1.-.27*smallRoll+.15*tunnel;
        base *= 1.-.26*exp(-490.*pow(abs(crossEdge-.399),2.));
        gHeight += .011*tunnel+.009*stress;
      }
      if(panel==64. || (panel==68. && vObj.y>29.)){
        float crownD = vPrint.y+.016*slub;
        float lineD = abs(vPrint.x-1.035+.016*slub);
        float foldD = mix(crownD,abs(crownD)-.117,step(.0585,abs(crownD)));
        seamAt = mix(foldD,vPrint.x-1.035+.016*slub,step(lineD,abs(foldD)));
        float ridge = exp(-430.*pow(abs(abs(crownD)-.057),2.));
        smallRoll = .47*exp(-448.*lineD*lineD)+.80*exp(-310.*crownD*crownD);
        // Parallel topstitch channels gather the duck cloth on the bias.
        float channel = exp(-834.*seamAt*seamAt);
        base *= 1.+.122*ridge-.11*channel+.076*crumple;
        base *= 1.-.111*exp(-479.*pow(abs(abs(crownD)-.23),2.))+.064*stress;
        gHeight += .012*ridge-.008*channel+.011*stress;
        along = mix(vPrint.x,vPrint.y,step(lineD,abs(foldD)));
        gHeight += .027*slub*(1.-smoothstep(.25,1.18,vPrint.x));
      }
      if(panel==49.){base *= .839+.13*slub;}
      if(panel==68.){
        float edge = smoothstep(.011,.131,-vPrint.x);
        float crepe = vnoise(vec3(.397,1.71*vPrint.y,3.11*vPrint.x)+.113*slub)-.5;
        base *= 1.+edge*(.072+.14*slub+.253*crepe);
        gHeight += .017*edge*crepe;
        gHeight += .016*slub;
      }
      if(panel==72.){
        // Brushed blanket with alternating warp and weft and the
        // irregular nap visible along the overcheck.
        vec2 st = vPrint*vec2(.237,.155)+vec2(.514,.584);
        st += .014*vec2(fiber+slub,yarn-fiber)+.007*vec2(fleck,yarn);
        vec2 grid = abs(fract(st)-.5);
        vec2 stripe = 1.-smoothstep(.224,.267,grid);
        vec2 pick = smoothstep(.159,.182,grid)*(1.-smoothstep(.19,.208,grid));
        float lint = vnoise(cut*vec3(14.,15.,13.)+12.)-.5;
        float strand = vnoise(cut*vec3(38.,31.,17.)+vec3(3.7*slub)+11.)-.5;
        // The exposed twill has been brushed above the crossing
        // underneath. Break the edge of the check with the pile.
        float nap = liner.a*1.93+liner.z*1.818;
        float pileGrain = vnoise(cut*vec3(7.3,8.1,13.2)+11.+.27*lint)-.5;
        float wool = max(.108,1.117+.642*lint+.82*strand+.39*fleck+.55*slub+.392*ends+nap+.551*pileGrain);
        float check = .012+.105*stripe.x+.036*stripe.y+.285*stripe.x*stripe.y;
        float downturn = 1.-.52*smoothstep(.86,2.99,abs(vObj.x+.29))+.87*smoothstep(3.,4.55,abs(vObj.x));
        downturn *= 1.-.66*smoothstep(29.81,31.67,vObj.y)*smoothstep(.98,2.57,ax);
        downturn *= 1.-.75*exp(-4.67*pow(abs(abs(vObj.x)+.34*(30.-vObj.y)-2.98),2.));
        downturn *= 1.-.42*smoothstep(29.9,31.7,vObj.y);
        check *= downturn;
        check *= 1.+.89*exp(-3.17*pow(abs(ax-3.37),2.));
        base = vec3(1.,.766,.645)*wool*(check+.013*(pick.x+pick.y));
        gHeight = .0039*lint+.003*strand+.0021*ends+.004*nap;
        gWeave *= .485;
        gRough=.995;
      }
      if(panel==74.){
        // The shadow below the hood falls across the brushed back neck.
        float edgeLine = vPrint.y-.264;
        float bind = exp(-1930.*edgeLine*edgeLine);
        float nap = vnoise(cut*vec3(22.,31.,25.))-.5;
        float depth = smoothstep(22.28,25.37,vObj.y);
        float pile = max(.105,1.+.34*nap+.39*slub+.35*fleck+.98*liner.a+.72*liner.z);
        base = vec3(.039,.028,.023)*(.31+.69*depth)*pile*(1.-.62*bind);
        gHeight = .005*nap-.009*bind;
        seamAt = abs(vPrint.y-.159)-.097;
        along = vPrint.x;
        float loom = 1.-smoothstep(.266,.301,vPrint.y);
        base *= 1.+.41*loom;
        gHeight += .023*loom;
      }
      if(panel==76.){
        float tuck = smoothstep(24.87,25.37,vObj.y);
        float twill = sin(6.2831853*(vPrint.x*26.71 + vPrint.y*8.04));
        base *= .557+.13*slub-.204*tuck+.064*twill*detail;
        gHeight += .0021*twill*detail;
      }
      if(panel==0. || panel==12. || panel==48.){
        // A small contact crease along the projecting canvas facing.
        float creaseAt = abs(ax-.634+.022*cos(2.69*vObj.y));
        base *= 1.-.26*front*exp(-109.*creaseAt*creaseAt);
      }
      if(panel==44.){
        // Round cotton braid. Left and right carriers alternate
        // over one another. Each strand has a finer counter twist.
        float turn = vPrint.x*10.;
        float pitch = vPrint.y*13.16+.023*slub;
        vec2 phase = vec2(pitch+turn,pitch-turn);
        vec2 span = abs(dFdx(phase))+abs(dFdy(phase));
        vec2 valid = 1.-smoothstep(vec2(.268),vec2(.619),span);
        vec2 crest = cos(6.2831853*phase);
        vec2 height = 1.-sqrt(max(vec2(.001),.501-.499*crest));
        vec2 pair = cos(3.14159265*phase);
        float swap = smoothstep(-.63,.63,pair.x*pair.y);
        float over = mix(crest.x*valid.x,crest.y*valid.y,swap);
        vec2 bundles = (height-.366)*valid;
        float braid = .89*mix(bundles.x,bundles.y,swap)+.32*(bundles.x+bundles.y);
        vec2 wind = 3.*phase+.193*crest.yx;
        vec2 end = cos(6.2831853*wind)*(1.-smoothstep(vec2(.23),vec2(.56),span*3.));
        float cord = mix(end.x,end.y,swap);
        base *= .851+.27*braid+.067*cord+.132*yarn+.144*duckNap+.054*over;
        base += .0079+.0021*braid;
        gHeight = .0068*braid+.001*cord+.0016*over+.0011*duckNap;
        gWeave *= .172;
      }
      // Use the same spun lockstitch on the hood, the pouch and the
      // vertical seam over the canvas patch between the waistband ribs.
      float scuff = .72*slub+.68*yarn+.49*stress;
      float allowance = (ax-3.008)+.013*sin(vObj.y*3.+.057*ax)+.009*slub;
      float stand = (rib+centerRib)*front;
      float stripEdge = strandProfile(allowance,fwidth(allowance),.041)*stand;
      float turn = strandProfile(allowance+.058,fwidth(allowance),.031)*stand;
      vec3 duckThread = sewnRow(along,seamAt,8.98,scuff)
                      +.84*stand*sewnRow(vObj.y,allowance+.123,9.04,scuff);
      base *= max(.42,1.+(.813-.26*lightDye)*duckThread.x-.21*smallRoll+.147*turn);
      base += darkDye*(.31*duckThread.z+.0023*smallRoll+.0019*placket);
      gHeight += .78*duckThread.y-.014*smallRoll+.013*turn;
      float hoodEdge = float(panel==64.)*(1.-smoothstep(.04,.46,vPrint.x));
      base *= 1.+.18*hoodEdge*stress;
      gHeight += .027*hoodEdge*stress;
      base *= 1.-.56*stripEdge;
      base *= mix(vec3(1.),vec3(.983,.941,.884),rib*lightDye);
      gHeight -= .011*stripEdge;
    #else
      float threadD = abs(crossD+mix(.162,-.162,neck))-.063;
      float teeth = abs(vPrint.x);
      vec2 stop = vec2(teeth-.261,vPrint.y-7.02);
      float roundD = .261+min(max(stop.x,stop.y),0.)+length(max(stop,vec2(0.)));
      float edge = roundD-.253;
      float grainX = 9.72;
      base = mix(diffuseColor.rgb,base,.69-.22*lightDye);
      base *= 1.+(.079*fiber+.22*fleck)*(1.-.56*lightDye);
      // Use one dye response across face, cuffs and thermal.
      float fleecePile = .4*fleck+.13*fiber+.12*slub;
      float yarnEnds = vnoise(vec3(9.1*cut.x,6.9*cut.y,8.7*cut.z))-.5;
      base *= 1.+(.64*fleecePile+.07*yarnEnds)*(1.-.5*lightDye);
      base += .0017*darkDye*(1.+fleecePile)*vData.r;
      // Pressed knit catches soft light on the exposed short fibres,
      // with less saturation along the ends and the turned seams.
      float lintGlow = 1.06*freckle+1.51*loose+.04*yarnEnds;
      float ends = (.723-.491*lightDye)*(1.-smoothstep(.048,.1,footprint));
      base *= max(.24,1.+ends*(lintGlow-.076*yarn));
      gHeight += .0021*lintGlow;
      base = mix(base,vec3(dot(base,vec3(.2126,.7152,.0722))),.146*darkDye);
      gHeight += .003*fleecePile+.006*yarnEnds+.006*slub;
      base *= 1.-.346*facing*(1.-smoothstep(.021,.135,teeth));
      gHeight += .003*slub+.002*fiber;
      // Thermal pockets hold across four needles and six courses.
      // A separate strip crosses the cut edge beside the quarter zip.
      float edgeRib = float(panel==71.);
      float bindWale = 12.97*vPrint.x+.071*slub;
      float bindCourse = vPrint.y*24.13+.171*slub+.055*yarn;
      float bindLoop = ribLoops(edgeRib,bindWale,bindCourse,.0167,slub);
      float neckAt = vPrint.y;
      float nape = 1.-smoothstep(.114,.184,abs(neckAt-.159));
      vec3 neckThread = sewnRow(threadsAt.x,abs(neckAt-.156)-.113,11.61,slub);
      if(panel==70.){
        vec3 foundation = mix(diffuseColor.rgb,base,.237);
        float thermal = liner.z*2.17+liner.w*1.17;
        float take = 1.-.819*nape;
        float wear = .13*slub+.079*fiber+.14*yarn;
        float lip = exp(-652.*pow(abs(abs(neckAt-.162)-.16),2.));
        base = foundation*max(.29,1.201+take*thermal+wear+.344*nape-.53*lip+.718*neckThread.x);
        gHeight = .0081*liner.z*detail+.0014*wear-.014*lip+.014*nape+.809*neckThread.y;
        gWeave *= .678*take;
      }
      if(panel==71.){
        // Pressure flattens the rib just at the lip of the collar.
        base *= 1.04+.197*bindLoop+.126*slub;
        gHeight += .00171*bindLoop;
      }
    #endif
    #ifdef STAND_COLLAR
      if(panel==14.) {
        float h = vPrint.y;
        float ribBind = sin(3.14159265*h/.212);
        vec3 twin = sewnRow(vPrint.x,abs(h-.104)-.0599,10.51,slub);
        base *= .851+.394*ribBind+.662*twin.x;
        base += .211*darkDye*twin.z;
        gHeight += .013*ribBind+.716*twin.y;
      }
      float pressLine = exp(-565.*pow(abs(roundD-.306),2.))*facing;
      base *= 1.-.32*pressLine-.29*neck*(1.-smoothstep(.022,.136,vPrint.y));
      gHeight -= .012*pressLine;
      float throatShadow = smoothstep(23.2,25.3,vObj.y)*(1.-smoothstep(.15,3.27,ax));
      base *= 1.-neck*front*throatShadow*.35;
      // The roll above the neck seam turns away from the key light.
      float arcD = vObj.x+1.22+.731*(vObj.y-23.);
      float drape = exp(-1.9*arcD*arcD-.61*pow(abs(vObj.y-24.36),2.));
      float piping = exp(-380.*pow(abs(vPrint.y-.195),2.));
      float throat = neck*smoothstep(.025,.48,vObj.z);
      base *= 1.+neck*(.076*slub-.074*piping)-.28*throat*drape;
      gHeight += neck*(.017*slub+.009*yarn-.011*piping);
      base *= 1.-.23*facing*exp(-720.*pow(abs(roundD-.309),2.));
    #endif
    // Needle tension follows the grain on the sleeve side of the join.
    float sideTug = join*exp(-1.54*crossD*crossD);
    float tension = vnoise(cut*vec3(1.36,4.61,1.28)+.41*slub)-.5;
    gHeight += sideTug*(.029*tension+.013*slub);
    base *= 1.+sideTug*(.064*tension+.047*slub);
    float seam = join*exp(-695.*crossD*crossD);
    float twist = .72*slub+.36*yarn+.47*tension;
    float groove = facing*(1.-smoothstep(.056,.113,teeth));
    float shoulder = float(panel==0.)*(1.-smoothstep(.014,.051,abs(vPrint.y)));
    // Armhole, stand and placket use the length along each posed join.
    float distanceAcross = mix(threadD,edge,facing);
    float lengthAlong = mix(vPrint.x,vPrint.y,facing);
    #ifdef LINED_CANVAS
      vec3 sewn = (join+facing)*sewnRow(lengthAlong,distanceAcross,8.96,twist);
    #else
      vec3 sewn = (join+facing)*sewnRow(lengthAlong,distanceAcross,10.43,twist);
      sewn += .74*float(panel==0.)*sewnRow(vPrint.x,vPrint.y-.105,10.33,twist);
    #endif
    // Keep the wale count all the way from the sewn join to the folded
    // edge on the underside. The same cotton continues into the cuff.
    float ribFreq = vPrint.x*grainX+.062*slub+.033*yarn+.052*tension;
    float waleCourse = -vPrint.y*22.46+.168*slub+.139*tension;
    float ridge = ribLoops(rib, ribFreq, waleCourse, .0287, .81*slub+.64*tension);
    float press = exp(-330.*(vPrint.y-.08)*(vPrint.y-.08))*(1.-returnRib);
    float tuckedRib = smoothstep(.018,.219,vPrint.y)*returnRib;
    base *= 1.-tuckedRib*.291;
    #ifdef LINED_CANVAS
      groove *= .26;
      base *= 1.+.337*ridge+.073*rib*slub;
      base += .0041*rib*darkDye*(1.+.54*ridge+.81*ends);
      float sleeveFoot = float(panel==32.)*exp(-.72*pow(abs(vObj.y),2.));
      float bodyFoot = float(panel==0.)*exp(-6.23*pow(abs(vObj.y-2.19),2.));
      float pressFall = rib*(1.-returnRib)*(1.-smoothstep(.022,.219,vPrint.y));
      base *= 1.-.218*pressFall-.13*bodyFoot-.047*sleeveFoot;
      gHeight += .013*pressFall*stress;
      float extension = float(panel==32.);
      float seamRun = extension*(1.-smoothstep(-.219,-.068,crossD));
      float shoulderPos = mix(vPrint.y,vPrint.x,extension);
      float shoulderAlong = mix(vPrint.x,crossD,extension);
      // Shift the double-stitched shoulder seam forward over the
      // crest of the shoulder, continuing along the outside of the arm.
      float margin = mix(2.72,2.27,extension*smoothstep(-3.08,-.17,crossD));
      // End the felled join at the neck opening. The hood has its
      // own fine row, sewn along the actual cut edge of the neckline.
      float neckBand = float(panel==0.)*(1.-smoothstep(4.82,4.85,abs(vPrint.x)));
      float neckD = abs(vPrint.y+.009*slub-.111);
      float neckWale = exp(-1047.*vPrint.y*vPrint.y);
      base *= 1.-neckBand*.341*neckWale;
      gHeight -= neckBand*.024*neckWale;
      float across = shoulderPos+.012*slub - margin;
      float yokeD = abs(across-.214)-.095;
      float shoulderBed = exp(-352.*across*across);
      float ridgeY = exp(-141.*pow(abs(across-.058),2.));
      // As the facing turns under the hood the same seam hits
      // the back tape. Only the front panel carries the topstitch.
      float joinYoke = max(seamRun,float(panel==0.)-neckBand)*smoothstep(.05,.71,vObj.z);
      float selvedge = exp(-91.*pow(abs(across-.256),2.));
      sewn += joinYoke*sewnRow(shoulderAlong,yokeD,9.09,twist);
      sewn += .84*neckBand*sewnRow(vPrint.x,neckD,9.04,twist);
      base *= 1.+joinYoke*(.175*ridgeY+.108*selvedge-.385*shoulderBed);
      gHeight += joinYoke*(.015*ridgeY-.021*shoulderBed+.009*selvedge);
      shoulder=0.;
      // A little wear collects on the face of the folded allowance.
      float channels = join*exp(-925.*threadD*threadD);
      base *= 1.-.119*channels+.105*join*exp(-59.*pow(abs(crossD+.135),2.));
      base *= 1.-.117*seam;
      gHeight -= .004*channels;
    #endif
    base *= 1.-.298*seam-.183*groove-.162*shoulder;
    base *= 1.+rib*(-.074-.13*press);
    #ifdef STAND_COLLAR
      base *= 1.+rib*(-.176+.243*ridge-.144*press+.095*fiber);
      base += .00086*darkDye*rib*max(0.,ridge);
      // Twin rows at sleeve and neck are sewn through a raised seam.
      float seat = join*exp(-85.*pow(abs(crossD-(neck-.5)*.242),2.));
      float under = join*exp(-301.*pow(abs(crossD-(neck-.5)*.587),2.));
      base *= 1.+.308*seat-.222*seam-.139*under;
      gHeight += .018*seat-.009*under;
      base *= 1.+facing*(.262*exp(-1130.*pow(abs(roundD-.224),2.))-.112);
      float gather = (float(panel==0.)+rib)*(1.-smoothstep(6.95,8.22,ax));
      float stress = gather*exp(-6.95*pow(abs(vObj.y-2.37),2.));
      float pinch = vnoise(vec3(3.07*cut.x,.95*cut.y,cut.z)+.082*slub)-.5;
      gHeight += .046*stress*pinch;
      base *= 1.+stress*(.051+.35*pinch);
      // The last line of stitching sits along the beginning of the rib.
      float border = rib*(1.-returnRib)*exp(-676.*pow(abs(vPrint.y-.108),2.));
      sewn += rib*(1.-returnRib)*sewnRow(vPrint.x,vPrint.y-.137,10.45,twist);
      base *= 1.+border*(.317+.093*fiber);
      gHeight += .011*border;
    #endif
    base *= max(.39,1.+(.821-.302*lightDye)*sewn.x);
    base += darkDye*.238*sewn.z;
    gHeight += (.794-.156*lightDye)*sewn.y;
    // Soft indirect illumination inside the sleeve and below the rib.
    if (!gl_FrontFacing && (panel==0. || panel==12. || panel==13. || panel==32.)) {
      base *= .106+.094*exp(-.61*max(vObj.y,0.));
    }
    gHeight -= .013*seam+.013*groove+.009*shoulder;
    gRough = clamp(.936+.062*dry-4.21*sewn.z-.04*rib,.70,.99);
    #ifdef STAND_COLLAR
    }
    #endif
  #endif
  #if defined(TWILL_CAP) && defined(PREVIEW_NEW)
    // Crown and bill have their own sewing coordinates. The front
    // is a single, uninterrupted panel all the way to the button.
    float panel = floor(vData.g*255.+.5);
    float visor = float(panel==24. || panel==28.);
    float crown = float(panel==0.);
    float plastic = float(panel==62.);
    float stitchD = abs(vPrint.x-.096);
    // The lockstitch guide is offset from the arc at the tip,
    // then fades into the crown binding at the two ends.
    float fromTip = 6.375-vObj.z-.047*vObj.x*vObj.x-.0042*pow(abs(vObj.x),4.);
    float row = (fromTip-.184)/.222;
    float rows = abs(fract(row+.5)-.5)*.216;
    float vis = (1.-smoothstep(6.07,6.26,row))*smoothstep(-.26,-.09,row)*(1.-smoothstep(2.52,3.22,abs(vObj.x)));
    float thread = 1.-smoothstep(.009,.022,abs(fract(mix(vPrint.y,vObj.x,visor)*8.8)-.5)*.05);
    float detail = 1.-smoothstep(.052,.106,footprint);
    float seam = exp(-670.*vPrint.x*vPrint.x)*crown;
    float stitches = visor*vis*exp(-2320.*rows*rows)+crown*exp(-5200.*stitchD*stitchD);
    float a = atan(cut.x,cut.z+.0001);
    float grainU = mix(cut.x,3.86*a,crown);
    float fibre = vnoise(cut*vec3(46.,47.,49.)+.23)-.50;
    float twill = (grainU*.94+cut.y*.347+slub*.008)*21.+.168*fibre;
    float bill = dot(cut.xz,vec2(.93,.37))*24.;
    float freq = mix(twill,bill,visor);
    float woven = cos(6.2831853*freq)*(1.-smoothstep(.32,.61,fwidth(freq)));
    float fade = vnoise(cut*vec3(2.4,5.,2.6)+6.)-.5;
    float yarnContrast = mix(.87,.40,lightDye);
    base = mix(base,diffuseColor.rgb,.54*lightDye);
    base *= 1.+yarnContrast*(.322*woven+.76*fleck+.237*fade+.64*fibre)-.105*seam
              +stitches*detail*(1.08*thread-.18);
    gHeight += yarnContrast*(.004*woven+.003*fleck)-.004*seam+.005*detail*stitches*(thread-.47);
    float darkTwill = 1.-smoothstep(.014,.031,diffuseColor.g);
    base *= 1.-.47*darkTwill;
    base *= 1.-.51*float(panel==88.);
    base *= 1.-mix(.426,.087,lightDye)*visor;
    base += vec3(.0061,.0064,.0069)*stitches*detail*thread*(1.-lightDye);
    base += vec3(.00117)*woven*darkTwill*crown;
    base = mix(base,diffuseColor.rgb*.58,plastic);
    gRough = mix(.91-.085*abs(woven)-.11*stitches,.51,plastic);
    gWeave *= 1.-plastic;
    gHeight *= 1.-plastic;
  #elif defined(TWILL_CAP)
    // Follow the six curved gores of the existing crown. These are the
    // ellipse, seam offsets and stitch pitch used in studio3d/proc.py.
    vec2 ringPos = vObj.xz / vec2(3.42,3.75);
    ringPos.y /= 1. + .03 * clamp((vObj.y - .6) / 4.05,0.,1.) * max(0.,normalize(ringPos + .00001).y);
    float theta = atan(ringPos.x, ringPos.y + 1e-6);
    float radius = length(ringPos) * 3.585;
    float across = (fract(theta * .95493 + .5) - .5) * 1.047198 * radius;
    float arc = abs(across);
    float crown = (1. - smoothstep(1.,1.03,length(ringPos))) * smoothstep(.36,.83,radius);
    float gap = abs(arc - .10);
    float stitchDist = abs(fract((vObj.y + .35 * max(0.,3.5-radius)) / .11) - .5);
    float stitch = (1. - smoothstep(.008,.023,gap)) * (1. - smoothstep(.28,.48,stitchDist));
    float seam = exp(-arc*arc*330.);
    float pull = exp(-arc*arc*4.5);
    float wrinkle = vnoise(vObj * vec3(1.9,3.4,1.9) + 6.) - .5;
    float softness = 1. - smoothstep(.5,3.7,vObj.y);
    float detail = 1. - smoothstep(.014,.052,footprint);
    gHeight += crown * (detail * (.008*stitch - .012*seam)
      + wrinkle * (.048*pull + .055*softness) + .026*slub);
    base *= 1. + crown * (detail*(.24*stitch - .20*seam) + .11*wrinkle);
    // The weave turns with each crown panel. A planar stripe projected
    // across the dome makes concentric rings at oblique viewing angles.
    float twill = (across * .82 + vObj.y * .57 + wrinkle * .016) * 23.;
    float bill = dot(vObj.xz,vec2(.82,.57)) * 23.;
    float grain = sin(6.2831853*twill) * (1.-smoothstep(.25,.54,fwidth(twill))) * crown
      + sin(6.2831853*bill) * (1.-smoothstep(.25,.54,fwidth(bill))) * (1.-crown);
    float brushed = (crown*.31+.13)*fleck;
    base *= 1. + .11*grain + brushed + .1*wrinkle*pull;
    gHeight += .0013*grain+.003*brushed;
    gRough = clamp(gRough-.079*abs(grain)-.05*pull,.67,.99);
  #endif
  #ifdef CANVAS_BAG
    float band = float(bagPart==16.);
    float rimPanel = float(bagPart==32.);
    float slip = float(bagPart==48.);
    float face = float(bagPart==0.);
    float underside = float(bagPart==96.);
    // The cotton duck and webbing have different thread counts. Orient
    // their surface normals in the developed panel, up both faces and
    // around the two halves of the folded grip.
    vec2 warpPlane = threadsAt;
    vec4 duck = cloth;
    float fine = 1.-smoothstep(.011,.036,footprint);
    float natural = smoothstep(.29,.49,diffuseColor.g);
    gWeave *= (.379+.581*tape+.161*fine);
    // Two rows at the mouth, one along the bottom return. The needle at
    // each corner runs across the bar tack, then diagonally across the tape.
    float across = abs(vPrint.x);
    float pocket = vPrint.y-4.18+.048*sin(.89*vObj.x+.57*sign(vObj.z))-.027*cos(.55*vObj.x);
    float edge = vPrint.y - mix(.12,1.016,step(.56,vPrint.y));
    float track = 1.-smoothstep(15.03,15.14,vObj.y);
    float carry = smoothstep(20.05,20.35,vObj.y);
    float anchor = vObj.y-13.85;
    float variation = .43*slub+.31*fleck+.21*yarn;
    float tuck = band*(vPrint.y-.138)+rimPanel*edge+slip*(pocket-.345);
    vec3 finished = (band+rimPanel+slip)*sewnRow(vPrint.x,tuck,9.14,variation);
    // Continue the straight edge rows up to the anchor. Sew the
    // diagonal passes in opposite directions across the folded tape.
    float box = tape*(1.-smoothstep(1.07,1.1,abs(anchor)))*(1.-smoothstep(.786,.811,across));
    vec2 crossA = mat2(.591,-.807,.807,.591)*vec2(vPrint.x,anchor);
    vec2 crossB = mat2(-.591,.807,.807,.591)*vec2(vPrint.x,anchor);
    vec3 sewnTape = tape*max(track,carry)*sewnRow(vPrint.y,across-.79,8.69,variation);
    sewnTape += tape*sewnRow(vPrint.x,abs(anchor)-1.08,8.66,variation);
    sewnTape += .93*box*(sewnRow(crossA.x,crossA.y,8.72,variation)+
                       sewnRow(crossB.x,crossB.y,8.72,variation));
    finished += sewnTape;
    float needleBed = exp(-181.*tuck*tuck)*(band+rimPanel+slip);
    float lip = exp(-300.*(across-.87)*(across-.87))*tape;
    float pinch = exp(-7.*(abs(vObj.x)-5.27)*(abs(vObj.x)-5.27))*face;
    float crease = vnoise(vec3(vObj.x*1.8,vObj.y*1.28,vObj.z)+slub*.3)-.5;
    float slack = .047*band+.049*(rimPanel+pinch);
    // Alternating picks and a crimped selvedge distinguish the tape
    // from the more tightly woven bag. Fade the picks before aliasing.
    float striation = threadsAt.x*46./uTile+.11*slub+.037*fleck;
    float rib = cos(6.283185*striation)*(1.-smoothstep(.3,.62,fwidth(striation)));
    float picks = threadsAt.y*42./uTile+.092*slub+.097*rib;
    float pick = sin(picks*6.283185)*(1.-smoothstep(.27,.59,fwidth(picks)));
    // Coarse picks seat in pairs. Emphasise each recess only if the
    // screen can resolve it, switching to the filtered cloth at distance.
    vec2 web = warpPlane*vec2(46.,42.)/uTile;
    float recess = length(fract(web+.5)-.5);
    float stitchWeight = 1.-smoothstep(.56,.98,max(fwidth(web.x),fwidth(web.y)));
    float trough = (.157-exp(-19.*recess*recess))*stitchWeight;
    float warp = tape*(rib*.191+pick*.015+rib*pick*.071+.076*yarn+.212*trough);
    float weft = sin(6.2831853*picks)*(1.-smoothstep(.37,.66,fwidth(picks)));
    float ix = 6.2831853*web.x, iy = 6.2831853*web.y;
    float filling = (-sin(iy-.183)+.181*cos(iy-.539)*sin(ix))*(1.-smoothstep(.33,.604,fwidth(web.y)));
    float cotton = 1.01*(duck.b-.5)+.625*(duck.a-.5);
    // At grazing angles diffuse cotton loses contrast before the
    // crimp of the webbing does. The cross-grain pocket wears brighter.
    float crisp = (.527+.129*fine)*natural;
    cotton *= 1. - crisp*(face+.751*slip+.927*band+.843*rimPanel);
    // Staggered glints from the exposed top of each crossed yarn.
    vec2 repetition = web;
    vec2 primary = vec2(repetition.x+repetition.y,repetition.x-repetition.y);
    float passing = stitchWeight;
    cotton += .056*passing*(1.-tape)*sin(3.14159265*primary.x)*sin(3.14159265*primary.y);
    cotton *= .953+tape*.33-.448*fine;
    cotton += (rib*.012+.096*pick+.049*weft)*(face+.89*band+.52*rimPanel);
    cotton += filling*(.065*face+.018*slip+.043*rimPanel+.044*band);
    cotton += (.21+.125*slip+.032*face)*fleck;
    cotton += .136*(.73+.28*crease)*tape*weft;
    float sliver = .409*fleck+.127*slub+.143*yarn;
    dry = .32*sliver+.526*cotton+.38*warp;
    float grain = cotton+sliver*(.311+.077*fine);
    grain *= 1.+natural*(.182*tape+.153*slip-.228*face-.188*rimPanel-.136*band);
    float casing = .87*float(bagPart==80.);
    float role = 1.+(.107-.087*natural)*slub+.239*grain+slack*crease;
    float dimple = (.53+.47*crease)*needleBed;
    gHeight = .778*finished.y-.003*dimple+.014*lip+.004*warp+.0029*fleck+slack*crease*.31;
    base = dyed*(role + grain*(.921-.364*natural)+warp+.086*lip);
    base *= 1.+(.416-.147*natural)*finished.x-.062*dimple;
    base += finished.z*mix(vec3(.402),dyed,natural)*1.19;
    float pocketEdge = exp(-28.*(vPrint.y-4.10)*(vPrint.y-4.10));
    base *= 1.-.143*face*pocketEdge*(1.-smoothstep(3.21,3.60,abs(vObj.x)));
    base *= 1.-(.204-.103*smoothstep(12.75,17.,vObj.y))*tape-.095*casing;
    base *= mix(vec3(1.),vec3(1.591,1.559,1.492),natural);
    float dart = abs(vPrint.x)-8.227-.088*vObj.y;
    float rimSeam = abs(vPrint.x)-9.875;
    float pressed = band*exp(-698.*dart*dart);
    float seamOn = face+rimPanel+band;
    float join = seamOn*exp(-836.*rimSeam*rimSeam);
    vec3 sideRow = seamOn*sewnRow(vObj.y,rimSeam+.193,9.41,variation);
    gHeight += -.011*pressed-.016*join+.947*sideRow.y;
    base *= 1.-.253*pressed-.36*join+.328*sideRow.x;
    float roll = abs(vObj.x)-5.32;
    float settle = exp(-9.*roll*roll);
    base *= 1.-.082*settle*face-.027*band;
    base *= mix(vec3(1.),vec3(1.,1.,.971),band*natural);
    // Soft pressure against the ground around the heavier base sheet.
    float low = 1.-smoothstep(.06,.57,vObj.y+.03*sin(vObj.x*4.1));
    base *= 1.-.161*low*band;
    base *= 1.+.117*slip*crease+.026*tape;
    base *= mix(vec3(1.),vec3(.947,.939,.872),slip*natural);
    base *= mix(vec3(1.),vec3(1.026,1.014,1.015),tape*natural);
    // Keep the return under the rolled canvas and the lining in shade.
    float lining = float(!gl_FrontFacing);
    base *= 1.-.57*lining*(face+rimPanel+band+slip);
    gRough = min(.99,.941+.027*tape+.084*(duck.a-.5));
  #endif
  #ifdef JERSEY
    float ax = abs(vObj.x);
    float crease = vnoise(vObj*vec3(1.48,.86,.96)+3.1)-.5;
    float crimp = vnoise(vObj*vec3(3.6,1.16,1.42)+.3*crease)-.5;
    float stress = exp(-.39*(vObj.y-1.6)*(vObj.y-1.6))
      + exp(-.142*(ax-9.)*(ax-9.))*smoothstep(15.,20.,vObj.y);
    gHeight += .008*slub + .011*crease + stress*(.035*crimp+.028*crease);
    #ifdef BOX_TEE
      float rimPiece = float(teePart==97.);
      float collar = float(teePart==64.)+rimPiece;
      float strip = vPrint.y+rimPiece;
      float insideBinding = smoothstep(1.011,1.174,strip)*rimPiece;
      float foldLine = float(teePart==98.||teePart==96.);
      float rolledIn = smoothstep(.021,.113,vPrint.y)*foldLine;
      float bodyPanel = float(teePart==0.);
      float armPanel = float(teePart==32.);
      float armCut = armPanel*smoothstep(-.084,.287,vArmSeam);
      float turned = bodyPanel + armPanel;
      float edge = mix(vPrint.y,vObj.y-vArmSeam,bodyPanel)+.006*crimp;
      // In jersey the rows are fine enough to disappear at catalogue
      // size. Retain the shorter irregular ends above the face instead.
      vec2 dyeUV = (threadsAt+4.61*panelPull+3.23*(cut.xy-vObj.xy))*vec2(.376,.319);
      float mottling = staple(dyeUV,.00181,.0222,.681);
      #ifdef VINTAGE_CUT
        float surface = .863*mottling;
      #else
        float surface = .676*mottling;
      #endif
      surface += (freckle*.78+loose*.93)*(1.-smoothstep(.039,.084,footprint));
      base = mix(base,dyed,.247+.273*lightDye);
      float yarnMass = vnoise(vObj*vec3(5.6,5.9,6.2)+vec3(12.4,4.6,3.8))-.5;
      float washed = vnoise(vObj*vec3(14.32,13.8,13.19)+crimp*.36)-.5;
      float spread = 1.-smoothstep(.032,.075,footprint);
      float cotton = (.065*washed+.025*yarnMass)*spread;
      base *= 1.+surface*(.772-.396*lightDye)+.045*crease+.041*crimp*stress+cotton;
      // Dye stays in the trough of the knit, particularly after a wash.
      float face = (.036*crease+.079*washed*spread+.043*yarnMass)*darkDye;
      base *= 1.+turned*(face+.069*loose);
      gHeight += .00073*washed*spread+.00136*yarnMass;
      gHeight += .0026*surface;
      // Sparse cotton flecks with a little length to the seed coat.
      vec2 cell = threadsAt*1.03;
      vec2 shot = floor(cell);
      float seeds = h31(vec3(shot,11.8));
      vec2 centre = .13+.74*vec2(h31(vec3(shot,6.6)),h31(vec3(shot,17.4)));
      vec2 d = (fract(cell)-centre)*vec2(41.,48.);
      d.x += .46*d.y*sin(seeds*88.);
      float speck = smoothstep(.764,.981,seeds)*exp(-.691*dot(d,d));
      base *= 1.-lightDye*.41*speck*turned;
      float close = 1.-smoothstep(.025,.072,footprint);
      #ifdef VINTAGE_CUT
        // One needle at the sleeve and body hems. Slubs follow the courses
        // of each cut piece and stop at the rib and inside neck tape.
        float fold = .70;
        float lane = edge-fold;
        float nap = vnoise(vec3(threadsAt.x*1.04,threadsAt.y*13.,.3))-.5;
        float ends = vnoise(vec3(threadsAt.x*.68,threadsAt.y*29.,2.6))-.5;
        float spun = nap*.035+ends*.045*(1.-smoothstep(.018,.046,footprint));
        float wear = exp(-5.*edge*edge)+.5*stress;
        float mist = vnoise(vec3(vObj.xy*.564+slub*.096,vObj.z*.633))-.5;
        float faded = (cotton*1.61+.153*surface+.056*mist)*darkDye;
        base *= 1.+turned*(spun+.072*wear+.087*fleck+faded);
        base += .00184*darkDye*turned*(.24+washed*.56+surface*.47);
        base *= mix(vec3(1.),vec3(.849,.902,1.057),darkDye*(.66+.33*mist));
        base += turned*.00055*darkDye*wear;
        gHeight += turned*(spun*.028+.009*stress*slub);
        // The folded edge rolls away under the single needle line.
        float press = exp(-232.*lane*lane)*turned;
        float curl = exp(-112.*(lane+.145)*(lane+.145))*turned;
        base *= 1.-.14*press+.058*curl;
        gHeight += .011*curl-.008*press;
        float tapeY = 25.01;
      #else
        float fold = .91;
        float lane = abs(edge-fold)-.048;
        float tapeY = 27.26;
      #endif
      // Follow the actual armhole on both faces. Keep this off the print UVs.
      float dArm = vArmSeam+.009*crimp;
      float widthArm = max(.041,.53*fwidth(dArm));
      float inset = exp(-pow(abs(dArm)/widthArm,2.))*float(teePart==32.)
        *smoothstep(14.,18.,vObj.y)*min(1.,.05/widthArm);
      float armRow = dArm-.106;
      float variation=.71*crimp+.76*slub+.38*washed;
      float feather = exp(-32.*dArm*dArm)*float(teePart==32.);
      vec3 topThread = .72*armPanel*sewnRow(vPrint.x,armRow,11.84,variation);
      base *= 1.-.363*inset+.062*feather*crimp;
      gHeight += .009*crimp*feather;
      gHeight -= .017*inset;
      float indent = exp(-890.*lane*lane)*turned;
      vec3 hemThread = sewnRow(vPrint.x,lane,11.93,variation);
      topThread += hemThread*turned;
      float thread = max(0.,hemThread.x)*turned;
      float ridge = exp(-118.*(edge-fold+.10)*(edge-fold+.10))*turned;
      float tuck = exp(-41.*(edge-fold-.01)*(edge-fold-.01))*turned;
      // A one inch self-colour strip, folded over the neck. Warp the
      // loops to follow the relaxed opening and conserve the number
      // of wales through the back and the turn of the shoulder.
      float ribs = vPrint.x*11.16+.098*crimp+.084*slub+.043*washed;
      float course = strip*27.773+.143*crease+.125*yarn;
      vec2 unitGrad = vec2(dFdx(ribs),dFdy(ribs));
      vec2 vertical = vec2(dFdx(course),dFdy(course));
      float pitch = length(unitGrad);
      float phase = 6.2831853*ribs;
      float first = collar*(1.-smoothstep(.316,.62,pitch));
      vec2 stitched = vec2(ribs/8.,course/21.);
      vec4 loops = textureGrad(uDetail,stitched,.923*dFdx(stitched),.923*dFdy(stitched));
      loops -= vec4(.497,.511,.521,.51);
      float turn = first*cos(phase);
      float ribKnit = .491*turn+3.09*loops.b*collar;
      ribKnit *= 1.+.42*slub+.27*washed+.173*crimp;
      float relief = .0343+.0073*darkDye;
      gSlope -= relief*collar*(unitGrad*(1.73*loops.r+.31*sin(phase)*first)
                    +.643*vertical*loops.g);
      base *= 1.+collar*(.558*loops.a+.061*crimp+.061*slub);
      float seam = exp(-389.*strip*strip)*collar;
      float twillTape = float(teePart==88.);
      float diagonal = vPrint.x*.67+vPrint.y*.52;
      float angleLine = diagonal*32.+.023*crimp;
      float seamDrop = exp(-1326.*pow(abs(abs(vPrint.y-.235)-.118),2.))*twillTape;
      float twill = cos(angleLine*6.2831853)*twillTape*(1.-smoothstep(.292,.53,fwidth(angleLine)));
      topThread += twillTape*.926*sewnRow(vPrint.x,abs(vPrint.y-.235)-.118,12.,variation);
      base *= 1.+.114*twill+.131*twillTape*slub-.17*seamDrop;
      gHeight += .0022*twill-.008*seamDrop;
      float tape = (tapeY+.027*vObj.x*vObj.x-vObj.y);
      float tapeEdge = exp(-640.*(tape-.428)*(tape-.428))*bodyPanel*
          smoothstep(.1,1.,-vObj.z)*(1.-smoothstep(3.2,4.,ax));
      float groove = exp(-84.*(strip-.15)*(strip-.15))*collar;
      gHeight += .003*fleck+.009*crimp*tuck+.016*ridge
             +close*(-.008*indent)-.013*seam+.012*groove;
      base *= 1.+.012*slub+.056*crimp*stress+.303*fleck+.129*freckle
              +.09*ridge-.213*indent
              +(.156-.029*lightDye)*ribKnit*(.35+.65*close)-.43*seam+.061*groove-.029*collar-.26*tapeEdge;
      #ifdef VINTAGE_CUT
        // Pigment leaves the high points of the single needle hem
        // and binding first. Keep the channel between the courses dark.
        float rasp = clamp(1.+1.6*washed+1.74*surface+1.8*spun+.51*slub,.2,2.);
        float teeRim = turned*exp(-540.*edge*edge);
        float crown = collar*smoothstep(.886,.993,strip)*(1.-smoothstep(1.018,1.117,strip));
        float dart = max(0.,feather-.76*inset);
        float raisedRow = max(0.,.86*ridge+.69*tuck-.95*indent);
        float rub = .31*raisedRow+.63*teeRim+.276*dart+.56*thread+.86*crown+.135*collar+.048*raisedRow+.25*twillTape;
        base *= 1.+(rub*1.19+.084*loose+.11*washed*spread)*rasp*darkDye;
        base += (.00325*rub*rasp+.0058*collar*max(0.,ribKnit))*darkDye;
        float lipWash = exp(-381.*pow(abs(strip-.982),2.))*collar;
        base += darkDye*lipWash*(.039+.018*surface+.035*washed);
        base += darkDye*teeRim*.009*rasp;
        base *= 1.-.331*inset-.264*seam;
        base *= 1.+(collar*.253*ribKnit+.228*twill*close)*darkDye;

        base *= 1.+darkDye*turned*(1.339*surface+.195*spun-.043*washed);
      #endif
      float ribYarn = smoothstep(.77,.981,strip)*collar;
      base *= 1.+ribYarn*(.079+.061*slub);
      gHeight += .0025*collar*slub;
      float threadLift = mix(.821,.472,lightDye);
      base *= max(.49,1.+threadLift*topThread.x);
      base += .41*darkDye*topThread.z;
      gHeight += .684*topThread.y;
      base *= 1.-.09*armCut*smoothstep(.1,.54,vPrint.y);
      float faceTurn = armCut*(.91-.34*lightDye);
      base += faceTurn*darkDye*.0012*(.73+.5*surface);
      // Light falls off inside the open sleeve, neck and bottom turn.
      float lining = float(!gl_FrontFacing);
      float nape = smoothstep(20.,24.,vObj.y)*(1.-smoothstep(3.6,4.25,ax));
      base *= 1.-.485*nape*lining*bodyPanel;
      base *= 1.-twillTape*(.206+.17*smoothstep(.08,.5,vPrint.y));
      base *= 1.-.291*insideBinding;
      float knife = vPrint.y-.10-fold;
      // Interlock on the inside of a folded hem. The straight thread
      // catches each diagonal crossing just under the needle line.
      float up = vPrint.x*11.93+.073*variation;
      float underLoop = sin(6.283185*up);
      float backLap = 1.-smoothstep(.29,.98,fwidth(up));
      float cover = .057*underLoop*backLap;
      vec3 chain = sewnRow(vPrint.x,knife-.013,11.93,variation);
      chain += .84*sewnRow(vPrint.x,knife-cover-.065,12.,variation);
      base *= max(.421,1.+(.514*chain.x-.146*exp(-105.*knife*knife))*rolledIn);
      gHeight += .71*rolledIn*chain.y;
      base += .246*rolledIn*chain.z*darkDye;
      // Gauge the knit on a scale larger than its microfibre detail.
      float matting = smoothstep(.009,.033,footprint);
      gWeave *= (1.-.38*collar)*mix(.794,.652,matting);
      base *= 1.+.056*matting*crimp*turned;
      gRough = min(.988,gRough+.038*collar);
    #endif
  #endif
  #ifdef RIB_KNIT
    // Unwrap in needle space, where one repeat is four ribs and thirteen
    // courses. Derive the angular footprint on the circle, including at
    // the wrap, so filtering never draws an upright line down the hat.
    vec2 axis = vec2(-vLoop.y,vLoop.x)*(.159154943/max(.24,dot(vLoop.xy,vLoop.xy)));
    float turn = atan(vLoop.y,vLoop.x+.00001)*.159154943;
    vec2 spin = vec2(dot(axis,dFdx(vLoop.xy)),dot(axis,dFdy(vLoop.xy)));
    float drift = vnoise(vObj*vec3(1.67,.89,1.67))-.5;
    float spun = vnoise(vObj*vec3(5.1,3.52,5.1)+.37*slub)-.5;
    float nap = vnoise(vObj*vec3(46.,47.,51.)+.3*spun)-.5;
    float course = vLoop.z*5.72+.054*yarn+.117*slub+.176*spun+.57*drift;
    float pull = .0086*spun+.014*slub+.017*drift;
    vec2 swatch = vec2(turn+.125+pull,course/13.);
    vec2 gx = vec2(spin.x+dFdx(pull),dFdx(course)/13.);
    vec2 gy = vec2(spin.y+dFdy(pull),dFdy(course)/13.);
    vec4 cotton = textureGrad(uFabric,swatch,.74*gx,.74*gy);
    // Use the pattern again at integer offsets. The loop heads and
    // reverse stitches still align while the dye varies between yarns.
    float fall = vnoise(vObj*vec3(2.74,1.82,2.74)+.235*spun);
    float ply = vnoise(vObj*vec3(9.21,6.9,9.21)-.146*spun);
    vec4 under = textureGrad(uFabric,swatch+vec2(.25,7./13.),.74*gx,.74*gy);
    float twist = smoothstep(.261,.738,fall+.22*(ply-.5));
    cotton = mix(cotton,under,twist);
    // Resolve the stitch, then the individual plies and loose ends.
    float visible = 1.-smoothstep(.039,.131,footprint);
    float ends = 1.-smoothstep(.009,.026,footprint);
    float dye = (cotton.a-.5)*(.637+.99*uHeather);
    // Loop-to-loop bounce from the back of a pale cotton rib.
    float bounce = smoothstep(.09,.44,diffuseColor.g);
    float plush = max(.12,.762+.854*(cotton.b-.5));
    plush += bounce*(.209-.241*(cotton.b-.5));
    float fuzz = .132*nap*visible+.22*fleck*ends+.096*slub+.14*spun;
    fuzz += (.274*drift+.34*(ply-.5)+.23*(fall-.5))*(.38+.62*uHeather);
    vec3 hatNormal = normalize(vObjN);
    vec3 wale = normalize(vec3(hatNormal.z,0.,-hatNormal.x)+vec3(.00001));
    gWeave = (wale*(cotton.r-.5)+cross(hatNormal,wale)*(cotton.g-.5))*.702;
    dry = .41*(cotton.b-.5)+.36*dye+.28*fuzz;
    base = diffuseColor.rgb*plush*clamp(1.+dye+fuzz,.29,1.91);
    gHeight = .0027*nap*ends+.0041*spun+.008*slub;
    // Catch light on the cotton ends. Fade into the welt under
    // the fold and the gathered tie at the crown.
    float edgeLoft = pow(max(0.,1.-viewCos),1.75);
    float binding = smoothstep(4.85,5.35,vLoop.z) * (1.-smoothstep(2.82,3.21,vObj.y));
    float trough = .5-.5*cos(25.132741*turn);
    float tied = smoothstep(8.57,9.03,vObj.y);
    base *= 1.-.531*binding-.169*tied-.122*trough;
    base += (.0081+.093*diffuseColor.rgb)*edgeLoft*(1.+.62*nap);
    float pinch = exp(-pow((abs(vObj.y-2.87)/.146),2.));
    base *= 1.-.173*pinch*smoothstep(5.13,5.43,vLoop.z);
    // Pale fibre ends catch a narrow highlight above the dark yarn.
    // Their tint follows the dye, even on solid colours.
    float napTint = (1.-smoothstep(.066,.33,diffuseColor.g));
    float tip = max(0.,cotton.b-.34+.39*(cotton.a-.463)+.19*nap);
    base += napTint*(.0058+.017*edgeLoft)*vec3(.924,.925,1.)*tip;
    base *= 1.+napTint*(.097+.204*tip+.18*(cotton.a-.5));
    gWeave *= 1.+.35*napTint;
    gRough = clamp(.978-.109*cotton.b-.09*nap,.76,.99);
  #endif
  #ifdef BRUSHED_FLEECE
  if (!onStand) {
    // Two cotton faces with lifted nap in the fold of the hood.
    // Keep the millimetre-scale pile and slower variation independent.
    float worn = vnoise(vObj*vec3(.67,.514,.67))-.5;
    float nap = vnoise(vObj*vec3(11.3,8.23,11.3))-.5;
    float clump = vnoise(vObj*vec3(3.64,3.31,3.64)+.12*slub)-.5;
    float light = 1.-.517*lightDye;
    // A brush lifts tufts across the courses. Filter each clump in
    // fabric space so the pile carries through a change of scale.
    vec2 spun = (threadsAt + .932*panelPull + .47*feed);
    vec2 brushing = mat2(.914,.406,-.406,.914)*spun;
    vec2 fluff = mat2(.328,-.945,.945,.328)*(spun+.71*feed);
    float wisps = staple(brushing*.183,.001925,.0072,.69);
    float bunch = staple(fluff*.132,.00195,.0069,.693);
    float ends = staple(spun*.31,.00056,.00234,.697);
    float loft = .593*freckle+.734*loose+.056*nap+.147*fleck+2.111*wisps+1.847*bunch+.762*ends;
    float panel = fleecePart;
    float lining = float(panel==70.);
    float rib = float(panel==12.);
    float roll = float(panel==64.);
    float mouth = float(panel==48.);
    float arm = float(panel==32.);
    float torso = float(panel==0.);
    float close = 1.-smoothstep(.102,.227,footprint);
    float fuzzMask = 1.+.24*lining-.19*rib-.36*uHeather-.153*lightDye;
    base = mix(dyed,base,.439+.213*uHeather-.162*lightDye);
    base *= max(.23,1.+light*(.08*worn+.076*clump+close*fuzzMask*loft+.088*slub));
    base += (1.+loft)*darkDye*vData.r*(.0015+.0015*rim);
    gHeight += .0016*loft+.006*nap+.009*slub+.014*clump;
    gWeave *= 1.-.47*lining;
    gRough = clamp(.922-.069*nap-.053*loft,.79,.99);
    float w = vPrint.x; float h = vPrint.y;
    float returnRib = float(panel==13.);
    float weave = w*8.871+.032*clump+.052*slub+.041*nap;
    float course = h*21.68*(1.-2.*returnRib)+.161*slub+.164*yarn;
    float ridge = ribLoops(rib+returnRib, weave, course, .0356, .98*clump+.18*slub);
    base *= 1.+.369*ridge+.111*(rib+returnRib)*slub;
    base *= 1.-.426*returnRib*smoothstep(.014,.207,h);
    // Coordinates follow the cut lines of the pocket, hood opening,
    // cap and neckline. A narrow pair of loops sits above each valley.
    float y = vObj.y;
    float x = abs(vObj.x);
    float neck = torso*(1.-smoothstep(4.41,5.17,x));
    float needleX = w;
    float seamD = 2.;
    float pair = .149;
    float edge = 3.;
    if (arm>.5) {
      float lower = 1.-smoothstep(6.,8.,y);
      seamD = mix(3.,abs(h-.169),lower);
      edge = mix(3.,abs(h),lower);
    }
    if (mouth>.5) {
      float dy = min(abs(y-9.803),abs(y-2.427));
      float dx = abs(vArmSeam-(y<5.03+.22*(8.12-x) ? .16 : .736));
      seamD = min(dy,dx);
      if (dx<dy) needleX = y+.23*x;
      edge = min(vArmSeam,min(abs(y-10.),abs(y-2.25)));
      if(y < 5.12) seamD = min(seamD,abs(vArmSeam-.16));
      float turn = abs(y-5.03-.22*(8.12-x));
      seamD = min(seamD,turn+smoothstep(.67,.86,vArmSeam));
    }
    if (torso>.5) {
      float y0 = 2.25+.041*sin(.753*vObj.x+.46*vObj.z)+.031*cos(1.66*vObj.x+.61*vObj.z)
        +.012*sin(3.21*vObj.x-.46*vObj.z);
      edge = min(abs(y-y0),vArmSeam+1.-neck);
      seamD = abs(edge-.153);
    }
    if (panel==77.) {
      edge = min(abs(h),abs(h-.487));
      seamD = abs(edge-.051);
    }
    if (roll>.5 || lining>.5) {
      seamD = abs(h-.646);
      edge = abs(h-.556);
      pair = .183;
    }
    if (rib>.5) {
      seamD = abs(h-2.11);
      edge = abs(h-2.25);
    }
    #ifdef STAND_COLLAR
    // Work the stand in the body fleece and continue the double
    // needle row around the neck on both sides of the zipper.
    if (panel==52.) {
      edge = abs(h);
      seamD = abs(edge-.16);
      pair = .126;
    }
    #endif
    float saddle = exp(-199.*seamD*seamD);
    float notch = exp(-361.*edge*edge);
    float deviation = .58*clump+.76*slub+.26*nap;
    float bleach = (1.-.78*lightDye)*(roll+.51*mouth+neck+float(panel==52.));
    // Light breaks on the nap of the rounded binding. The short
    // pulls come from the draw-in of the two seams along the fold.
    float creaseFade = .68+.387*clump+.446*slub;
    float wear = exp(-66.*(edge-.091)*(edge-.091));
    float raised = exp(-2.14*h*h)*(roll+lining);
    float crease = vnoise(vec3(needleX*6.83,h*1.12,.76+slub))-.5;
    base *= 1.+bleach*(.196*wear*creaseFade+.071*raised+.262*crease*raised);
    gHeight += .014*wear*creaseFade+.021*raised*crease;
    base += (.0065*raised+.0037*wear)*darkDye*(1.+.762*loft);
    vec3 edgeThread = sewnRow(needleX,seamD-.5*pair+.007*slub,9.41,deviation);
    base *= max(.447,1.+light*(.941*edgeThread.x+.194*saddle-.381*notch+.107*clump*saddle));
    base += darkDye*(.0052*saddle+.39*edgeThread.z);
    gHeight += .883*edgeThread.y+.012*saddle-.022*notch;
    // Double needle coverstitch over the armhole, single needle across
    // the shoulder. Sleeve coordinates are measured along the sewn edge.
    float setIn = arm*smoothstep(11.25,14.89,y);
    float shoulder = (arm+torso)*smoothstep(19.37,20.36,y)
      *smoothstep(4.34,5.1,x)*(1.-(arm*smoothstep(-.071,.015,w)));
    float tVal = w-.008*slub;
    float overArm = vObj.z-.045*sin(x*1.78+y*.57)-.116*(x-10.08);
    float dart = exp(-391.*tVal*tVal)*setIn;
    float bed = exp(-45.*pow(abs(tVal-.14),2.))*setIn;
    float yoke = exp(-241.*overArm*overArm)*shoulder;
    float bias = (x-.72*y+.027*vObj.z)*.812;
    vec3 felt = setIn*(sewnRow(h,tVal-.089,9.49,slub)+sewnRow(h+.03,tVal-.226,9.54,slub))
      + .83*shoulder*sewnRow(bias,overArm+.075,9.64,slub);
    base *= 1.+light*(.926*felt.x-.526*dart+.301*bed-.432*yoke);
    base += darkDye*(.0087*bed+.471*felt.z+.002*yoke+.002*exp(-16.*tVal*tVal)*setIn);
    gHeight += .88*felt.y-.025*dart+.023*bed-.017*yoke;
    // The two rows at the crown follow the curved centre fold.
    float outside = roll+.477*lining;
    float joint = exp(-359.*w*w)*outside;
    float needle = exp(-1633.*pow(abs(abs(w)-.087),2.))*outside;
    float loopRun = abs(fract(h*9.74)-.5);
    float ridgeLine = .316-smoothstep(.26,.46,loopRun);
    base *= 1.-.261*joint+needle*(.434*ridgeLine-.126);
    gHeight += .012*needle*ridgeLine-.025*joint;
    float pressed = smoothstep(.05,.51,h);
    base *= 1.+lining*(.218*nap+.12*clump+.254*fleck+.124*slub)*pressed;
    // Short curly ends on the brushed reverse of the fleece.
    vec2 fuzzy = (brushing+.47*feed+.009*slub)*.0937;
    float layer = staple(fuzzy,.00362,.009,.757);
    base *= max(.38,1.+lining*(2.437*layer+.187*worn+.153*clump));
    gHeight += lining*(.0061*loft+.041*layer);
    float curl = exp(-6.31*edge*edge);
    float pull = vnoise(vObj*vec3(2.17,2.68,2.3)+clump*.3)-.5;
    gHeight += curl*pull*.038;
    base *= 1.+curl*(.187*pull+.112*fleck);
  }
  #endif
  #if defined(BRUSHED_FLEECE) || defined(BOX_TEE)
    // Heather follows the picked yarn through the two legs of a loop.
    // Short runs of charcoal emerge as a strand unwinds to the face.
    if (uHeather>.5) {
      #ifdef BRUSHED_FLEECE
        vec2 stitches = threadsAt*vec2(28.,36.)/uTile;
        float bindingEdge = float(fleecePart==12. || fleecePart==13.);
      #else
        vec2 stitches = threadsAt*vec2(32.,44.)/uTile;
        float bindingEdge = collar;
      #endif
      vec2 p = stitches + vec2(.419,.271);
      float width = max(length(dFdx(p)),length(dFdy(p)));
      float legs = (1.-smoothstep(.25,.97,width));
      float stitch = 1.-smoothstep(.51,2.95,width);
      float broad = 1.-smoothstep(2.3,5.49,width);
      float v = p.y + .163*legs*cos(6.2831853*p.x)+.247*slub;
      float course = vnoise(vec3(p.x*.246,v*.832,1.7))-.5;
      float run = vnoise(vec3(.111*p.x,v*.364,3.1))-.5;
      float flecks = vnoise(vec3(.634*p.x,1.17*v,8.831))-.5;
      float shade = (.183*course+.149*flecks)*stitch+.138*run*broad;
      float marl = (cloth.a-.5)*.956+(cloth.b-.5)*1.61;
      float dip = smoothstep(.11,.37,-.37*marl-flecks*.47-course*.59)*legs;
      float tint = 1.+shade+.988*marl-.118*dip;
      // In the folded rib follow the cast-on loops, not the body.
      base *= mix(clamp(tint,.30,1.7),1.+.09*broad*run+.17*stitch*flecks,bindingEdge);
      base *= vec3(1.017,1.019,.996);
      gWeave *= .652;
    }
  #endif
  float ring = 0.; vec3 ringCol = vec3(.69, .28, .19);
  // The outline skips cloth where the print coordinates jump (seams and folds).
#define LAYER(I) { vec4 r = uRect[I], m = uMeta[I]; float on = sideOf(m.x); vec2 p = artUv(I, r, m); \\
    vec4 mk = texture2D(uMask[I], p); vec3 art = texture2D(uArt[I], p).rgb; float in01 = inside(p) * on; float a = mk.r * in01; float soft = mk.g * in01; \\
    if (m.x > .5) { \\
      float lift = 0., rough = .70, keep = .73; vec3 c = art; \\
      if (m.y < .5) { c *= 1. + dry * .57 + slub * .084 + yarn * .06; lift = (.0032 + .0014 * slub) * a; rough = .78; keep = .84; } \\
      else if (m.y < 1.5) { float tn; float th = threads(p * r.zw, normalize(vNormal), tn); float groove = 1.-smoothstep(.0,.34,abs(soft-.5)); c *= (.67 + .47 * th) * (1. + tn * .38 - .19*groove); lift = a * (.007 + .0046 * th) + soft * .016 + mk.b * in01 * .027 + groove*a*.002; rough = .51 - .09*th; keep = .09; } \\
      else { lift = smoothstep(.0, .95, soft) * .075; rough = .40; keep = 0.; } \\
      float shade = (m.y < .5 ? 0. : .42) * clamp(soft * 1.6 - a, 0., 1.); base *= 1. - shade; \\
      base = mix(base, c, a * (m.y < .5 ? .965 : 1.)); gInk = max(gInk, a); gHeight += lift; gRough = mix(gRough, rough, a); gClothMix = min(gClothMix, mix(1., keep, a)); \\
      if (m.z > .5) { vec2 d = min(p, 1. - p) * r.zw; vec2 px = vec2(length(vec2(dFdx(vPrint.x), dFdy(vPrint.x))), length(vec2(dFdx(vPrint.y), dFdy(vPrint.y)))); \\
        float px1 = max(px.x, px.y); vec2 e = abs(min(p, 1. - p) * r.zw) / px1; vec2 o = max(-min(p, 1. - p) * r.zw, 0.) / px1; \\
        float edge = max(step(e.x, 1.1) * step(o.y, 1.1), step(e.y, 1.1) * step(o.x, 1.1)); \\
        float hs = clamp(.2 * min(r.z, r.w) / px1, 2.6, 5.5); float cor = step(max(e.x, e.y), hs); float corIn = step(max(e.x, e.y), hs - 1.5); \\
        on *= step(px1, 2.5 * max(length(dFdx(vObj)), length(dFdy(vObj)))) * step(max(o.x, o.y) * px1, .8); \\
        ring = max(ring, max(edge, cor) * on); if (m.z > 1.5) ringCol = vec3(.72, .06, .04); if (corIn * on > .5) ringCol = vec3(1.); } \\
    } }
  LAYER(0)
  LAYER(1)
  if (uGuide > .5) { float w = fwidth(vPrint.x); float line = (1. - smoothstep(.6, 1.3, abs(vPrint.x) / w)) * step(.5, fract(vPrint.y * 1.6)) * sideOf(uGuide) * step(abs(vObj.x), 1.5) * step(w, 2.5 * max(length(dFdx(vObj)), length(dFdy(vObj)))); ring = max(ring, line * .85); }

  float ao = vData.r; ao = mix(.065, 1., pow(ao, 1.18));
  #ifdef WORK_JACKET
    // Diffuse fill over the inside elbow.
    float bounce = sleeve * smoothstep(1.,4.,P.y) * (1.-smoothstep(17.5,21.,P.y));
    ao = pow(ao,mix(1.37,1.29,bounce))*(1.+.283*hangLoop+.19*binding);
  #else
    ao = pow(ao,1.07);
    #ifdef TRACK_JACKET
      ao = mix(ao, sqrt(ao), .37);
    #endif
  #endif
  #ifdef AREA_LIGHTS
    ao *= 1.-.136*(1.-smoothstep(.12,.77,vData.r));
  #endif
  #ifdef AREA_LIGHTS
    gCloth = base;
  #endif
  diffuseColor.rgb = base * mix(ao, 1., .12 * gInk);
  gOutline = vec4(ringCol, ring);
}
`;

// Approximate a wide studio source across the terminator. The baked
// first moment points towards the visible portion of the hemisphere.
// Its dot product with each lamp moves the contact shadow as we orbit.
// The distance term is relative to garment centre, independent of zoom.
const studioLighting = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  "vec3 irradiance = dotNL * directLight.color;",
  /* glsl */ `
    float cosine = dot(geometryNormal, directLight.direction);
    // Use the expanded source only in the diffuse term. Specular BRDFs
    // need zero radiance when the light is below the tangent plane.
    float wrap = .5 * (cosine + sqrt(cosine*cosine + .108)) - .017;
    #ifdef WORK_JACKET
      float openLight = clamp(1. + 5.8 * dot(vOpen, directLight.direction), .11, 1.12);
    #else
      float openLight = clamp(1. + 3.9 * dot(vOpen, directLight.direction), .23, 1.15);
    #endif
    #if defined(WORK_JACKET) || defined(TRACK_JACKET) || defined(BOX_TEE) || defined(CANVAS_BAG)
      vec3 offset = mat3(viewMatrix) * (vObj - vec3(0., 13., 0.));
    #elif defined(RIB_KNIT)
      vec3 offset = mat3(viewMatrix) * (vObj - vec3(0., 4.5, 0.)) * (15./5.5);
    #else
      float halfSpan = (uBox.z - uBox.y)*.5;
      vec3 offset = mat3(viewMatrix) * (vObj - vec3(0.,uBox.y + halfSpan,0.))*(15./halfSpan);
    #endif
    float reach = clamp(dot(offset,directLight.direction)/85., -.32, .32);
    float falloff = 1. / (1. - .98*reach + dot(offset,offset)/7500.);
    #ifdef AREA_LIGHTS
      float key = directLight.direction.x < 0. ? vSource.x :
        directLight.color.b > directLight.color.r ? vSource.y : vSource.z;
      float diffuseBounce = .023+.156*smoothstep(.05,.57,material.diffuseContribution.g);
      float visible = mix(key,1.,diffuseBounce);
      openLight = visible*(1.+.57*dot(vOpen, directLight.direction));
    #endif
    vec3 source = openLight * falloff * directLight.color;
    vec3 irradiance = dotNL * source;`
).replace(
  "reflectedLight.directDiffuse += irradiance * BRDF_Lambert",
  "reflectedLight.directDiffuse += wrap * source * BRDF_Lambert"
);

export function makeGarmentMaterial(uniforms: GarmentUniforms, s: Studio3DStyle) {
  const m = new THREE.MeshPhysicalMaterial({ color: "#cccccc", roughness: s.roughness, metalness: 0, side: THREE.DoubleSide, sheen: s.sheen, sheenRoughness: 0.55, specularIntensity: s.fabric === "nylon" ? 0.065 : 0.35 });
  m.defines ??= {};
  if (uniforms.uPhoto.value) m.defines.USE_PHOTO = 1;
  if (uniforms.uProfile.value) m.defines.USE_PROFILE = 1;
  if (s.fabric !== "twill") m.defines.AREA_LIGHTS = 1;
  if (s.fabric !== "wool" && s.fabric !== "twill") m.defines.PANEL_GRAIN = 1;
  if (s.cordCollar) m.defines.WORK_JACKET = 1;
  else if (s.fabric === "canvas" && !s.sample) m.defines.CANVAS_BAG = 1;
  if (s.boxTee) m.defines.BOX_TEE = 1;
  if (s.fabric === "jersey") m.defines.JERSEY = 1;
  if (s.model.includes("vintage-cut-tee")) m.defines.VINTAGE_CUT = 1;
  if (s.fabric === "wool") m.defines.RIB_KNIT = 1;
  if (s.fabric === "nylon") m.defines.TRACK_JACKET = 1;
  if (s.sample) {
    m.defines.PREVIEW_NEW = 1;
    if (s.fabric === "fleece") m.defines.STAND_COLLAR = 1;
    if (s.fabric === "canvas") m.defines.LINED_CANVAS = 1;
    m.specularIntensity = s.fabric === "twill" ? .085 : .16;
  }
  if (s.fabric === "twill") m.defines.TWILL_CAP = 1;
  if (s.fabric === "fleece") m.defines.BRUSHED_FLEECE = 1;
  m.userData.cloth = uniforms;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${VERT_HEAD}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEAD}\nvec4 gOutline;`)
      .replace("#include <lights_physical_pars_fragment>", studioLighting)
      .replace("#include <map_fragment>", FRAG_COLOR)
      // The fitted models have oriented panels, including each folded
      // return. Keep the normal estimate for the existing twill caps.
      .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", s.fabric !== "twill" ? "gl_FrontFacing ? 1.0 : - 1.0" : "dot(normalize(vNormal), normalize(vViewPosition)) < -.22 ? - 1.0 : 1.0"))
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        float near1 = 1. - smoothstep(.09, .26, max(length(dFdx(vObj)),length(dFdy(vObj))) / uTile);
        normal = normalize(normal + (mat3(viewMatrix) * gWeave) * uRelief * gClothMix * mix(.75, 2.1, near1));
        vec3 sewV = mat3(viewMatrix) * gSew; normal = normalize(normal - (sewV - normal * dot(sewV, normal)) * mix(.45, 1., gClothMix));
        normal = bump(-vViewPosition, normal, gSlope + vec2(dFdx(gHeight), dFdy(gHeight)), faceDirection);`)
      .replace("#include <opaque_fragment>", `
        #ifdef AREA_LIGHTS
          // Fine raised cotton sees the same source as the diffuse cloth.
          float exposure = clamp(directionalLights[0].color.r / ${studioSources[0][1]},.01,1.);
          vec3 incident = directionalLights[0].direction*pow(exposure,1.27);
        #endif
        #ifdef WORK_JACKET
          float cap = float(abs(vData.g*255.-64.)<.5);
          float welt = float(abs(vData.g*255.-128.)<.5);
          float deep = 1.-smoothstep(.075,.5,diffuse.g);
          float plant = smoothstep(.012,.04,diffuse.g-diffuse.r);
          vec3 n = normalize(vNormal);
          float high = pow(max(0.,1.-abs(n.z)),1.57);
          float key = vSource.x*max(0.,dot(n,incident));
          float pile = pow(max(0.,dot(n,normalize(vec3(-.53,.28,.79)))),14.1);
          float canvas = 1.-cap;
          vec3 washed = .994*outgoingLight+.021*diffuseColor.rgb;
          float kind = floor(vData.g*255.+.5);
          float reverse = float(!gl_FrontFacing && (kind==32. || kind==0. || kind==48. || kind==16.));
          float liner = float(kind==96.)+reverse;
          float loop = float(abs(vData.g*255.-112.)<.5 && vObj.y>24.);

          float binding = float(abs(vData.g*255.-92.)<.5);
          washed = max(.43*washed,washed-vec3(.0048)*deep*canvas*(1.-liner-loop));
          washed *= mix(vec3(.946,1.,.987),vec3(1.005,1.024,1.038),plant);
          washed = mix(washed,.761*washed+.215*diffuseColor.rgb,(1.-deep)*(1.-cap));
          washed += vec3(.0053,.0051,.0046)*deep*(.12+.88*vData.r)*(.52+.65*pile);
          float spill = smoothstep(-6.8,6.8,(mat3(viewMatrix)*vObj).x);
          washed *= 1.+plant*mix(-.147,.096,spill);
          washed *= 1.-.051*(1.-smoothstep(2.52,8.3,vObj.y))*plant;
          washed = max(.56*washed, washed - .0058*plant*(1.-smoothstep(.022,.068,washed.g)));
          washed += vec3(.065,.065,.061)*key*high*(.55+.48*cap+.31*welt)*deep;
          vec3 bisector = normalize(vec3(-.958,.495,1.38));
          float lustre = pow(max(0.,dot(n,bisector)),32.);
          washed += vec3(.025,.023,.020)*deep*lustre*exposure*canvas*vSource.x;
          float shade = clamp(vData.r+vSource.x*.12,.0,1.);
          float panel = float(abs(vData.g*255.-32.)<.5);
          float compressed = (1.-smoothstep(4.6,15.,vObj.y))*panel;
          washed+=compressed*vec3(.002,.0015,.001)*shade;
          float drift = smoothstep(.29,.96,vData.r);
          vec3 sand = washed*.869+.0056;
          washed = mix(washed, sand,plant*(.086+.269*spill)*drift);
          // The inside face of a returned pleat is lit by the adjacent
          // sleeve. Keep the reflection tinted and darkest at its root.
          float pleat = float(abs(vData.g*255.-48.)<.5 || abs(vData.g*255.-16.)<.5);
          float recess = pleat*(1.-smoothstep(.25,.82,vData.r));
          float rimLight = 1.-smoothstep(.05,.455,abs(vPrint.x));
          vec3 tint = diffuse * (1.-.31*smoothstep(.11,.66,diffuse.g));
          washed += recess*((.052+.172*rimLight+.039*vSource.y)*tint + .142*diffuseColor.rgb);
          // Interior fill comes from the aperture in the collar.
          // Hide the exterior specular lobe on the reverse of canvas.
          float sky = (1.-smoothstep(.21,4.21,abs(vObj.x+.13)))*smoothstep(20.,25.6,vObj.y);
          float indirect = .065+.142*sky+.052*vSource.x;
          washed = mix(washed, .826*outgoingLight+indirect*diffuseColor.rgb,liner);
          washed = mix(washed, .612*outgoingLight+.055*diffuseColor.rgb,binding);
          washed = mix(washed,(.067+.036*sky)*diffuseColor.rgb,reverse);
          washed = mix(washed, .724*outgoingLight+.104*diffuseColor.rgb,loop);
          float trimBack = float(kind==94. || kind==95.);
          float exposedEdge = 1.-smoothstep(-.052,.34,vPrint.y);
          washed = mix(washed,.94*outgoingLight+(.032+.213*exposedEdge)*diffuseColor.rgb,trimBack);
          outgoingLight = mix(outgoingLight,washed,1.-gInk);
        #endif
        #ifdef CANVAS_BAG
          // A broad bounce card softens the shade on pale canvas.
          float fill = smoothstep(.24,.49,diffuseColor.g);
          // Retain the weave in the brightest folds of the unbleached face.
          vec3 bounce = .628*outgoingLight+.383*diffuseColor.rgb;
          float vert = smoothstep(2.,16.,vObj.y);
          float flank = smoothstep(1.1,7.,(mat3(viewMatrix)*vObj).x);
          bounce *= mix(vec3(.974,.948,1.008),vec3(.824,.805,.76),flank);
          float web = float(abs(vData.g*255.-64.)<.5);
          bounce *= mix(vec3(1.),vec3(1.044,1.017,1.004),web);
          float upper = smoothstep(19.,22.75,vObj.y);
          bounce *= .954+.056*vert+.013*(1.-web)-.149*upper*web;
          bounce *= 1.+.018*clamp(vObj.x*sign(vObj.z)/4.55,-1.,1.);
          bounce = min(bounce,vec3(.918))+.082*(1.-exp(-max(bounce-.918,vec3(0.))/.105));
          outgoingLight = mix(outgoingLight,bounce,fill);
        #endif
        #ifdef TRACK_JACKET
          // Solution-dyed matte shell. The soft light scatters at the
          // filament crossings, with very little directional reflection.
          float part = floor(vData.g*255.+.5);
          float inside = float(part==53.);
          float sleeve = float(part==8.);
          float hem = float(part==12. || part==32.);
          float band = float(part==96. || part==80.);
          vec3 sky = roomLight(gl_FrontFacing ? vScatter.xy : vScatter.zw,diffuse);
          vec3 ambient = diffuseColor.rgb * (.306 + .694 * clamp(sky,.016,1.19));
          vec3 scattered = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
          vec3 shell = .714*scattered + .338*ambient + .029*outgoingLight;
          shell += .0042*max(0.,dot(incident,normal))*vSource.x*(1.+gFrost);
          shell *= vec3(.984,1.012,1.024)*(1.-.445*inside-.124*hem-.097*band);
          outgoingLight = mix(shell,outgoingLight,gInk);
        #endif
        #ifdef BOX_TEE
          // Large fill on ecru studio cotton. Keep the bright shoulders
          // below clipping and hold the deeper crease beneath each arm.
          float raw = smoothstep(.16,.54,diffuseColor.g);
          float join = float(abs(255.*vData.g-64.)<.5||abs(255.*vData.g-97.)<.5);
          float returnLight = .786+.19*smoothstep(.21,.89,vData.r);
          float reverseSleeve = float(!gl_FrontFacing && abs(vData.g*255.-32.)<.5);
          float foldedHem = float(abs(vData.g*255.-98.)<.5||abs(vData.g*255.-96.)<.5)*smoothstep(.012,.162,vPrint.y);
          float innerNeck = float(abs(vData.g*255.-97.)<.5)*smoothstep(.044,.171,vPrint.y);
          float sleeve = float(gl_FrontFacing && abs(255.*vData.g-32.)<.5)*smoothstep(-.14,.32,vArmSeam);
          float shell = sleeve*smoothstep(.33,.85,vData.r);
          vec3 reflected = (.811-.219*shell)*outgoingLight+(.162+.235*shell)*diffuseColor.rgb*returnLight;
          reflected *= mix(vec3(1.),vec3(.962,.977,1.035),raw);
          outgoingLight = mix(outgoingLight,reflected,(1.-gInk)*raw);
          // On the sleeve lip, the coverstitch folds the facing against
          // the inside. Use the same light on both sides of the join.
          float backTape = smoothstep(20.,24.,vObj.y)*(1.-smoothstep(3.6,4.25,abs(vObj.x)));
          float reverseBody = float(!gl_FrontFacing && abs(vData.g*255.)<.5)*(1.-backTape);
          vec3 bounce = roomLight(gl_FrontFacing ? vScatter.xy : vScatter.zw,diffuse);
          vec3 insideTee = (.003+gCloth)*(.018+.596*bounce);
          outgoingLight = mix(outgoingLight,insideTee,max(reverseBody,max(reverseSleeve,foldedHem)));
          float dark = 1.-smoothstep(.054,.17,diffuseColor.g);
          vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
          vec3 n = normalize(vNormal);
          float raised = pow(max(0.,1.-abs(dot(eye,n))),1.45);
          float facing = float(gl_FrontFacing)*(1.-max(foldedHem,innerNeck))*vSource.x*max(.0,dot(n,incident));
          #ifdef VINTAGE_CUT
            float navy = smoothstep(.012,.06,diffuseColor.b-diffuseColor.r);
            vec3 indigo = vec3(.779,.778,.799);
            vec3 dye = mix(vec3(.939),indigo,navy);
            float worn = mix(.0,1.,sleeve);
            float lampLevel = smoothstep(.31,.86,vData.r);
            vec3 faded = outgoingLight*dye*(.932+.073*lampLevel+.091*worn);
            faded += (.104+.023*join)*raised*facing*vData.r;
            outgoingLight = mix(outgoingLight,faded,dark*(1.-gInk));
          #else
            outgoingLight += (.063+.018*join)*dark*raised*facing*(1.-gInk)*vData.r;
          #endif
        #endif
        #ifdef BRUSHED_FLEECE
        #ifdef STAND_COLLAR
        if(vData.g*255. < 53.)
        #endif
        {
          float panel = floor(vData.g*255.+.5);
          float inner = float(panel==70.)+float(panel==13.)*smoothstep(.031,.164,vPrint.y);
          float lining = float(!gl_FrontFacing && (panel==0. || panel==12. || panel==32.));
          float tape = float(panel==77.);
          float hood = float(panel==64.);
          float rib = float(panel==12. || panel==13.);
          vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
          vec3 face = normalize(vNormal);
          float lampLevel = max(.0,dot(face,incident));
          float rim = pow(1.-clamp(dot(eye,face),0.,1.),1.117)*lampLevel;
          float power = pow(.031*lampLevel+rim,.87)*vSource.x*vData.r;
          float deep = 1.-smoothstep(.055,.36,material.diffuseContribution.g);
          float luma = dot(outgoingLight,vec3(.2126,.7152,.0722));
          float contrast = .716+.356*smoothstep(.001,.116,luma);
          float arm = float(panel==32.);
          arm *= 1.-smoothstep(16.12,20.46,vObj.y);
          float finish = .991+.012*hood-.334*inner-.098*rib+.013*arm;
          float raw = smoothstep(.21,.49,material.diffuseContribution.g);
          vec3 cotton = .783*outgoingLight+.16*diffuseColor.rgb;
          outgoingLight = mix(outgoingLight,cotton*vec3(.974,.985,1.026),raw*(1.-gInk));
          outgoingLight *= 1.-.214*raw*inner;
          // The outer back is occluded by the hanging hood. The inside
          // receives light through the small mouth above the tape.
          vec3 under = roomLight(vScatter.zw,diffuse);
          vec3 upper = roomLight(vScatter.xy,diffuse);
          float fuzz = vnoise(vObj*vec3(14.,19.,14.)+.47)-.5;
          vec3 reverse = (gCloth+.0031)*(.017+under*.875)*(1.+.274*fuzz);
          outgoingLight = mix(outgoingLight,reverse,lining);
          outgoingLight = mix(outgoingLight,.19*outgoingLight+.763*upper*gCloth,tape);
          outgoingLight = mix(outgoingLight,.514*outgoingLight+.376*upper*gCloth,inner);
          outgoingLight *= mix(1.,contrast*finish,deep*(1.-gInk));
          float turning = smoothstep(.11,.79,1.-abs(dot(eye,face)));
          // The long cotton fibres catch a grazing strip of light where
          // a sleeve rolls away from the key. Narrower at the cuffs.
          float glancing = turning*pow(max(0.,dot(face,vec3(-.66,.411,.623))),1.93)*vData.r*vSource.x;
          vec3 haze = (.061-.006*hood+.027*arm)*vec3(power);
          haze += .043*glancing*(1.-.61*inner-.43*rib);
          outgoingLight += haze*(.294+.74*deep)*(1.-gInk)*(1.-lining)*(1.+.42*fuzz);
        }
        #endif
        #ifdef STAND_COLLAR
        else {
          // The cotton thermal reflects light back into the neck.
          float inside = float(abs(vData.g*255.-70.)<.5);
          outgoingLight = mix(outgoingLight,.60*outgoingLight+.183*diffuseColor.rgb,inside);
          float fold = float(abs(vData.g*255.-52.)<.5);
          outgoingLight *= 1.-.316*fold*(1.-smoothstep(.125,.64,vData.r));
          float pile = float(abs(vData.g*255.-32.)<.5 || vData.g<.001);
          float ribbing = float(abs(vData.g*255.-12.5)<1.);
          float binding = float(abs(vData.g*255.-71.)<.5);
          binding+=float(abs(vData.g*255.-14.)<.5);
          // A cotton veil returns grazing light towards the camera.
          // Broaden the source over the nap without lifting the valleys.
          vec3 face = normalize(vNormal);
          vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
          float viewD = clamp(dot(eye,face),0.,1.);
          float lay = (.039+pow(1.-viewD,1.45)) * max(.0,dot(face,incident));
          float lightPower = pow(lay,.92)*vSource.x*max(.0,vData.r);
          float fibers = vnoise(vObj*vec3(18.,24.,16.)+.32)-.5;
          vec3 cotton = diffuseColor.rgb;
          float dark = 1.-smoothstep(.06,.41,material.diffuseContribution.g);
          float value = dot(outgoingLight,vec3(.2126,.7152,.0722));
          float dyeResponse = .711+.496*smoothstep(.003,.065,value);
          float depth = 1.-.188*pile*(1.-smoothstep(2.6,6.62,vObj.y));
          float hand = ribbing*smoothstep(7.98,10.1,abs(vObj.x));
          float arm = float(abs(vData.g*255.-32.)<.5)*(1.-smoothstep(20.48,23.81,vObj.y));
          depth *= 1.+.15*hand+.017*fold-.154*inside+.093*arm;
          float sweep = mix(.91,.986,smoothstep(-4.1,1.89,vObj.x));
          depth *= 1.-pile*(1.-sweep)-.066*ribbing;
          outgoingLight *= mix(1.,dyeResponse*depth,dark*(1.-gInk));
          // Return from the sweep is strongest inside the overarm.
          float spill = .021*arm*dark*(1.-gInk)*(.43+.57*vData.r);
          outgoingLight += spill*vec3(.035,.068,.109);
          outgoingLight += (cotton*.378+vec3(.043))*(.71*ribbing+.63*pile+.25*arm+1.08*fold+1.37*binding)
            *lightPower*(1.+.18*fibers)*(1.-gInk)*(.37+.63*dark);
        }
        #endif
        #ifdef LINED_CANVAS
          float lining = float(abs(vData.g*255.-72.)<.5 || abs(vData.g*255.-74.)<.5);
          float khaki = smoothstep(.17,.37,diffuseColor.g);
          float sideFill = .03*clamp(vObj.x/12.,-.8,1.)-.031*clamp((vObj.y-10.)/15.,-.7,1.);
          sideFill += float(abs(vData.g*255.-32.)<.5)*(.019-.009*clamp(vObj.x/8.,-1.,1.));
          sideFill+=.009*float(abs(vData.g*255.-12.5)<1.);
          float flank = 1.-smoothstep(.18,.76,vData.r);
          float castShade = (1.-.365*flank)*(.647+.353*smoothstep(.12,.69,vData.r));
          float arm = float(abs(vData.g*255.-32.)<.5)*(1.-smoothstep(15.32,20.03,vObj.y));
          float shade = 1.-arm*.337*(1.-smoothstep(.27,.87,vSource.x));
          vec3 bounce = diffuseColor.rgb*(.121+.065*khaki+sideFill)*castShade*shade;
          float innerFace = float(!gl_FrontFacing && (abs(vData.g*255.-12.5)<1. || vData.g<.001 || abs(vData.g*255.-32.)<.5));
          float loft = max(0.,dot(normal,normalize(vec3(-.67,.71,.34))));
          float turn = pow(1.-abs(dot(normal,vec3(0.,0.,1.))),1.8);
          float sideLight = (loft*.47 + turn*.81)*vSource.x*vData.r;
          float scatter = 1.+.47*(vnoise(vec3(vObj*vec3(24.,36.,12.)))-.5);
          vec3 brushed = (.073*diffuseColor.rgb+vec3(.017))*(1.-gInk)*sideLight*scatter;
          float panel = floor(vData.g*255.+.5);
          float chest = float(panel==0. || panel==48.);
          vec3 top = (.986-.026*khaki*chest)*outgoingLight;
          vec3 returnLight = bounce*(1.-.94*innerFace)+brushed;
          // Convex portions of a duck sleeve catch a wider band of
          // light than the corresponding hollow above a gathered fold.
          float fold = smoothstep(.23,.96,vData.r);
          vec3 fabric = top + returnLight;
          float pivot = max(.006, dot(diffuseColor.rgb,vec3(.21,.72,.07)));
          float power = dot(fabric,vec3(.21,.72,.07))/pivot;
          float gather = arm*smoothstep(.22,2.14,abs(vObj.z));
          gather += .43*chest*(1.-smoothstep(2.9,9.1,vObj.y));
          float press = smoothstep(.31,1.39,power);
          fabric *= 1.+khaki*gather*(.231*press-.126)*fold;
          fabric *= 1.+khaki*vec3(-.014,-.005,.014);
          outgoingLight = mix(fabric, outgoingLight,lining);
        #endif
        #if defined(PREVIEW_NEW) && defined(TWILL_CAP)
          float twillFace = float(abs(vData.g*255.)<.5);
          float peakTip = float(abs(vData.g*255.-42.)<.5)*smoothstep(4.,5.7,vObj.z);
          outgoingLight = .935*outgoingLight+(.133+.042*twillFace)*diffuseColor.rgb;
          outgoingLight += .0065*peakTip*smoothstep(-.52,.32,normal.y);
          outgoingLight *= 1.-.22*(1.-smoothstep(.04,.22,vPrint.y))*twillFace;
        #endif
        #ifdef RIB_KNIT
          // Less light reaches the underside of the folded rim. Continue
          // the falloff up the inside wall when looking into the crown.
          float view = dot(normalize(vNormal), isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition));
          float lining = 1.-smoothstep(-.46,-.04,view);
          float returnShade = 1.-smoothstep(.46,1.86,vLoop.z);
          float scatter = 1.-smoothstep(.046,.29,diffuse.g);
          float catchLight = max(0.,dot(normal,vec3(-.74,.62,.38)));
          vec3 edgelight = vec3(.0051,.0048,.0046)*(.43+catchLight)*vData.r;
          outgoingLight += (1.-gInk)*scatter*edgelight;
          outgoingLight *= 1.-.78*max(returnShade,lining*smoothstep(.16,2.8,vObj.y));
        #endif
        // Pigment loss to the undyed fibre ends varies with fabric.
        // Balance a midtone against the colour card in linear light,
        // preserving the white specular reflection on the folds.
        #if defined(BOX_TEE) || defined(BRUSHED_FLEECE) || defined(STAND_COLLAR) || defined(TRACK_JACKET) || defined(RIB_KNIT) || defined(LINED_CANVAS) || defined(WORK_JACKET)
          float neutral = dot(diffuse,vec3(.32,.42,.26));
          float reflectance = max(diffuse.g,max(diffuse.r,diffuse.b));
          float saturation = 1.-min(diffuse.g,min(diffuse.r,diffuse.b))/max(.001,reflectance);
          float pigment = smoothstep(.223,.689,saturation)*(1.-smoothstep(.21,.51,neutral));
          float paper = smoothstep(.17,.51,neutral);
          float verdant = smoothstep(.004,.038,diffuse.g-diffuse.b);
          float saturationLoss = .283;
          float valueLoss = pigment*(.139-.091*verdant)+.126*paper;
          float faceMask = 1.-gInk;
          #ifdef BOX_TEE
            #ifdef VINTAGE_CUT
              saturationLoss = .266;
              valueLoss = pigment*(.125-.014*verdant)+.117*paper;
            #else
              saturationLoss = .163;
              valueLoss = pigment*.011+.109*paper;
            #endif
          #elif defined(RIB_KNIT)
            saturationLoss = .409;
            valueLoss = pigment*(.148+.061*verdant);
          #elif defined(WORK_JACKET)
            faceMask *= max(0.,1.-cap-liner-binding);
            saturationLoss = .063;
            valueLoss = .084*smoothstep(.061,.165,neutral)+.048*paper;
          #elif defined(LINED_CANVAS)
            faceMask *= 1.-lining;
            saturationLoss = .243;
            valueLoss = 0.;
          #elif defined(STAND_COLLAR)
            valueLoss -= .064*pigment*verdant*float(vData.g*255.>51.);
          #endif
          vec3 restore = valueLoss + saturationLoss*pigment*(diffuse-neutral)/(diffuse+.029);
          vec3 bodyLight = min(outgoingLight,1.37*diffuse);
          outgoingLight += bodyLight*faceMask*restore;
        #endif
        // Keep the yarn visible in sunlit rolls without changing artwork.
        vec3 excess = max(outgoingLight-.77,vec3(0.));
        vec3 rolloff = min(outgoingLight,vec3(.77))+.23*(1.-exp(-excess/.23));
        outgoingLight = mix(rolloff, outgoingLight, gInk);
        #ifdef USE_PHOTO
          outgoingLight = dress(outgoingLight, diffuse, gInk, floor(255.*vData.g+.5), vObj);
        #endif
        outgoingLight = mix(outgoingLight, gOutline.rgb, gOutline.a);
        #include <opaque_fragment>
      `);
  };
  return m;
}

// Artwork -> an opaque colour map (edges bled outward so no dark fringe shows) and a
// mask: R = coverage, G = the same coverage softened, which gives thread and rubber
// their rounded edges.
export function artTextures(img: HTMLImageElement, anisotropy: number): { color: THREE.Texture; mask: THREE.Texture; aspect: number } {
  const W0 = img.naturalWidth || 1024, H0 = img.naturalHeight || 1024, k = Math.min(1, 2048 / Math.max(W0, H0)), pad = 0;
  const w = Math.max(2, Math.round(W0 * k)), h = Math.max(2, Math.round(H0 * k));
  const mk = (a: number, b: number) => { const c = document.createElement("canvas"); c.width = a; c.height = b; return c; };
  const src = mk(w, h); const sc = src.getContext("2d", { willReadFrequently: true })!; sc.imageSmoothingQuality = "high"; sc.drawImage(img, pad, pad, w, h);
  const col = mk(w, h), cc = col.getContext("2d")!; cc.imageSmoothingQuality = "high";
  for (const d of [128, 48, 16, 6, 2]) {
    const s = mk(Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d))); const x = s.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, s.width, s.height);
    for (let i = 0; i < 6; i++) cc.drawImage(s, 0, 0, w, h);
  }
  cc.drawImage(src, 0, 0);
  // flatten to opaque without dimming the bled colour
  const cd = cc.getImageData(0, 0, w, h); for (let i = 3; i < cd.data.length; i += 4) cd.data[i] = 255; cc.putImageData(cd, 0, 0);
  const mw = Math.min(w, 1024), mh = Math.max(2, Math.round((mw * h) / w)); const m = mk(mw, mh), mc = m.getContext("2d", { willReadFrequently: true })!; mc.imageSmoothingQuality = "high"; mc.drawImage(src, 0, 0, mw, mh);
  const id = mc.getImageData(0, 0, mw, mh), A = new Float32Array(mw * mh); for (let i = 0; i < A.length; i++) A[i] = id.data[i * 4 + 3] / 255;
  const R = Math.max(1, Math.round(mw * 0.007)); let a = A, b = new Float32Array(A.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < mh; y++) { let sum = 0; for (let x = -R; x <= R; x++) sum += a[y * mw + Math.min(mw - 1, Math.max(0, x))]; for (let x = 0; x < mw; x++) { b[y * mw + x] = sum / (2 * R + 1); sum += a[y * mw + Math.min(mw - 1, x + R + 1)] - a[y * mw + Math.max(0, x - R)]; } }
    const c = new Float32Array(A.length);
    for (let x = 0; x < mw; x++) { let sum = 0; for (let y = -R; y <= R; y++) sum += b[Math.min(mh - 1, Math.max(0, y)) * mw + x]; for (let y = 0; y < mh; y++) { c[y * mw + x] = sum / (2 * R + 1); sum += b[Math.min(mh - 1, y + R + 1) * mw + x] - b[Math.max(0, y - R) * mw + x]; } }
    a = c; b = new Float32Array(A.length);
  }
  // B stores a broader underlay for embroidery. Downsampling the alpha
  // spreads the height across each stroke without softening its outline.
  const under = mk(Math.max(2,Math.round(mw/20)),Math.max(2,Math.round(mh/20)));
  under.getContext("2d")!.drawImage(m,0,0,under.width,under.height);
  mc.clearRect(0,0,mw,mh);
  mc.drawImage(under,0,0,mw,mh);
  const padAlpha = mc.getImageData(0,0,mw,mh).data;
  const out = new Uint8Array(mw * mh * 4);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const i = y * mw + x, o = ((mh - 1 - y) * mw + x) * 4; out[o] = Math.round(A[i] * 255); out[o + 1] = Math.round(a[i] * 255); out[o + 2] = padAlpha[i*4 + 3]; out[o + 3] = 255; }
  const color = new THREE.CanvasTexture(col); color.colorSpace = THREE.SRGBColorSpace;
  const mask = new THREE.DataTexture(out, mw, mh, THREE.RGBAFormat); mask.magFilter = THREE.LinearFilter; mask.needsUpdate = true;
  for (const t of [color, mask]) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = anisotropy; }
  return { color, mask, aspect: W0 / H0 };
}

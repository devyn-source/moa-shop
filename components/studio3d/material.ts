// Cloth, ink, thread and rubber in one material. Artwork is laid on in print
// coordinates (inches from centre front, inches below the shoulder, measured along
// the fabric), so it bends with every fold and keeps its real size.
import * as THREE from "three";
import type { Studio3DStyle } from "@/lib/studio3d";

export const MAX_ART = 2; // one print per area: front and back
const blank = () => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); t.needsUpdate = true; return t; };

export type GarmentUniforms = ReturnType<typeof garmentUniforms>;
export function garmentUniforms(fabric: THREE.Texture, s: Studio3DStyle) {
  return {
    uDrape: { value: s.hang && !s.cordCollar && !s.boxTee ? (s.fabric === "nylon" ? 0.41 : s.fabric === "canvas" ? 0.91 : s.fabric === "fleece" ? 0.72 : 0.84) : 0 },
    uFabric: { value: fabric }, uTile: { value: s.tileIn }, uRelief: { value: s.relief }, uHeather: { value: 0 },
    uDetail: { value: blank() as THREE.Texture }, uBox: { value: s.sample ? new THREE.Vector4(18,-4,s.fabric === "twill" ? 8 : 32,0) : new THREE.Vector4(1, 0, 1, 0) }, // sewing detail map: half width, bottom, top (in), on
    uTrimColor: { value: new THREE.Color() }, // corduroy collar
    uArt: { value: Array.from({ length: MAX_ART }, blank) as THREE.Texture[] }, uMask: { value: Array.from({ length: MAX_ART }, blank) as THREE.Texture[] },
    uRect: { value: Array.from({ length: MAX_ART }, () => new THREE.Vector4(0, 0, 1, 1)) }, // centre u, top v, width, height (in)
    uMeta: { value: Array.from({ length: MAX_ART }, () => new THREE.Vector4(0, 0, 0, 0)) }, // side (0 off, 1 front, 2 back), method, selected (1 ok, 2 bad), rotation
    uGuide: { value: 0 }, // centre line while dragging: 1 front, 2 back
  };
}

const VERT_HEAD = /* glsl */ `
attribute vec4 aBend;
#ifdef RIB_KNIT
  attribute vec2 _rib;
#endif
varying vec3 vOpen;
#ifdef RIB_KNIT
  varying vec3 vLoop;
#endif
#ifdef BOX_TEE
  varying float vArmSeam;
#endif
attribute vec4 aData; varying vec4 vData; varying vec2 vPrint; varying vec3 vObj; varying vec3 vObjN;
`;
const VERT_BODY = /* glsl */ `
vOpen = normalMatrix * (aBend.xyz * (255./480.) - vec3(128./480.));
vData = aData;
#ifdef RIB_KNIT
  // Interpolate around the circle so the pattern has no seam down the back.
  float spin = _rib.x * 6.2831853;
  vLoop = vec3(cos(spin), sin(spin), _rib.y * 16.);
#endif
#ifndef WORK_JACKET
// A doubled hood casts deep shadows on its own lining. Favour
// the outer hemisphere bake along the folded edge and in the hood.
float exposure = min(1., aBend.w*(255./252.));
#ifdef BRUSHED_FLEECE
  float rim = smoothstep(19.,24.,position.y);
  vData.r = mix(aData.r, max(.12,exposure), .46 + .46*rim);
#else
  #if defined(LINED_CANVAS)
    float inside = float(abs(aData.g*255.-72.)<.5);
    vData.r = mix(aData.r * mix(1., exposure,.367),mix(aData.r,exposure,.29),inside);
  #else
    vData.r = mix(aData.r, exposure, .29);
  #endif
#endif
#endif
#ifdef BOX_TEE
  vArmSeam = aData.r - .5;
  if (abs(aData.g*255.-32.)<.5) vData.r = mix(1.,exposure,.29);
#endif
vPrint = uv; vObj = position; vObjN = normal;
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
varying vec4 vData; varying vec2 vPrint; varying vec3 vObj; varying vec3 vObjN;
varying vec3 vOpen;
#ifdef RIB_KNIT
  varying vec3 vLoop;
#endif
#ifdef BOX_TEE
  varying float vArmSeam;
#endif
uniform sampler2D uFabric, uDetail; uniform vec4 uBox; uniform vec3 uTrimColor; uniform float uDrape, uTile, uRelief, uHeather, uGuide;
uniform sampler2D uArt[${MAX_ART}]; uniform sampler2D uMask[${MAX_ART}];
uniform vec4 uRect[${MAX_ART}]; uniform vec4 uMeta[${MAX_ART}];
float gHeight; float gInk; float gRough; float gClothMix; vec3 gWeave; vec3 gSew;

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
  #ifdef WORK_JACKET
    // Follow the two sleeve axes from shoulder to cuff. Project from
    // three sides of each panel to keep yarn width through tight folds.
    vec3 P = vObj;
    float ax = abs(P.x), side = sign(P.x);
    // Panel ID is constant on each connected pattern piece.
    float part = floor(vData.g * 255. + .5);
    float sleeve = float(part == 32.);
    vec3 n = normalize(vObjN);
    vec3 bw = pow(abs(n), vec3(5.)); bw /= bw.x + bw.y + bw.z;
    vec2 pull = vec2(vnoise(P * 1.1), vnoise(P * 1.53 + 4.3)) * .026;
    vec2 cut = vec2(P.x * sign(n.z), P.y);
    vec2 arm = mat2(.971, -.239*side, .239*side,.971) * P.xy;
    // Follow the direction of a turned welt. Its yarn doesn't run
    // directly across the opening from the surrounding body.
    vec2 pocket = vec2(vPrint.x, P.y > 12. ? P.y : dot(P.xy,vec2(.642*side,.767)));
    // In the body the measured print coordinates are also the
    // developed cloth. This keeps the weave attached through folds.
    vec2 face = part == 128. ? pocket : part == 0. ? vPrint*vec2(1.,-1.) : cut;
    vec2 threadsAt = mix(face,arm * vec2(sign(n.z),1.),sleeve) + pull;
    vec4 band = texture2D(uFabric, threadsAt / uTile, -.42);
    vec4 outer = texture2D(uFabric, (P.zy * vec2(-sign(n.x), 1.) + pull) / uTile, -.32);
    vec4 crest = texture2D(uFabric, (P.xz + pull) / uTile, -.32);
    vec4 cloth = band * bw.z + outer * bw.x + crest * bw.y;
    vec3 across = normalize(vec3(n.z,0.,-n.x) + vec3(.0001,0.,0.));
    gWeave = across * (cloth.r-.5) + cross(n,across) * (cloth.g-.5);
  #else
  vec3 bw = pow(abs(normalize(vObjN)), vec3(5.)); bw /= bw.x + bw.y + bw.z;
  // Tri-planar mapping in inches, with a low-frequency warp to avoid
  // mechanically straight wales through folds. All three faces share phase.
  vec3 cut = vObj + .043*vec3(vnoise(vObj*.77), vnoise(vObj*1.13+1.1),vnoise(vObj*.92+19.));
  vec2 plane = cut.xy;
  #ifdef TRACK_JACKET
    // Gently skew the interlaced yarns along the fall of the sleeve.
    // Map in inches before filtering so highlights move with the shell.
    vec2 bias = vec2(.23*cut.z+.07*cut.y,-.05*cut.x);
    plane += bias*smoothstep(8.,11.,abs(cut.x));
  #elif defined(CANVAS_BAG)
    // Webbing grain is continuous around the two folds of each handle.
    float bagPart = floor(vData.g*255.+.5);
    float tape = float(bagPart==64.);
    plane = mix(plane, vPrint*vec2(.61,.58), tape);
    bw = mix(bw,vec3(0.,0.,1.),tape);
  #elif defined(BOX_TEE)
    // Each sleeve is cut with its grain along the arm. Use distances
    // around the sleeve and up from the cuff, including the underside.
    float teePart = floor(vData.g*255.+.5);
    vec2 pattern = vPrint + vec2(cut.x-vObj.x,cut.y-vObj.y);
    plane = teePart == 0. ? pattern*vec2(1.,-1.) : pattern;
  #elif defined(JERSEY)
    float tilt = sign(cut.x) * .64 * smoothstep(9.1,11.7,abs(cut.x)) * smoothstep(13.,17.,cut.y);
    vec2 pivot = vec2(sign(cut.x)*10.,21.);
    plane = mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*(cut.xy-pivot)+pivot;
  #endif
  vec4 tx = texture2D(uFabric, cut.zy / uTile, -.26), ty = texture2D(uFabric, cut.xz / uTile, -.26), tz = texture2D(uFabric, plane / uTile, -.26);
  vec4 cloth = tx * bw.x + ty * bw.y + tz * bw.z;

  gWeave = vec3(0., tx.y - .5, (tx.x - .5)) * bw.x + vec3(ty.x - .5, 0., ty.y - .5) * bw.y + vec3(tz.x - .5, tz.y - .5, 0.) * bw.z;
  #endif
  float slub = vnoise(vObj * vec3(1.6, 3.4, 1.6)) * .6 + vnoise(vObj * vec3(7., 11., 7.)) * .4 - .5; // yarn irregularity you see from a step back
  // Resolve individual yarns up close. At catalogue distance retain the
  // lower-frequency dye and nap variation instead of aliasing the weave.
  float footprint = max(length(dFdx(vObj)), length(dFdy(vObj)));
  float yarn = vnoise(vObj * vec3(3.5, 31., 4.) + 14.) - .5;
  #ifdef WORK_JACKET
    float resolved = 1.-smoothstep(.004,.014,footprint);
    float dry = (cloth.a - .5) * 1.21 + (cloth.b - .5) * (1.67-.56*resolved);
  #else
    vec3 fibreSample = cut * vec3(.326,.439,.335);
    // Blend densities instead of blending coordinates. Otherwise the
    // yarn stretches across the armhole and reverses on rounded panels.
    float tuft = dot(bw,vec3(texture2D(uFabric,fibreSample.zy,-.36).a,
                             texture2D(uFabric,fibreSample.xz,-.36).a,
                             texture2D(uFabric,fibreSample.xy,-.36).a))-.5;
    vec3 direction = normalize(vObjN);
    vec3 tangent = vec3(direction.z,0.,-direction.x);
    tangent *= inversesqrt(max(.001,dot(tangent,tangent)));
    vec3 threadSlope = tangent*(cloth.r-.5)+cross(direction,tangent)*(cloth.g-.5);
    gWeave = mix(threadSlope,gWeave,bw.y);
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
      dry = .64*dry+.24*fleck+.37*resolved*(cloth.b-.5);
      gWeave *= .99+.23*resolved;
    #endif
    #ifdef RIB_KNIT
      dry *= .51;
    #endif
  #endif
  #ifdef JERSEY
    dry *= 1.02;
  #endif
  float tone = 1. + dry + slub * .123 + yarn * .145 * (1. - smoothstep(.024,.105,footprint));

  // sewing: seams, thread, rib, zip tape and knit loops, traced in inches front and back
  vec2 dq = vec2((vObj.x + uBox.x) / (4. * uBox.x), (vObj.y - uBox.y) / (uBox.z - uBox.y));
  vec3 sew = textureGrad(uDetail, dq + vec2(vObjN.z < 0. ? .5 : 0., 0.), dFdx(dq), dFdy(dq)).rgb - .5;
  float sewOn = uBox.w * smoothstep(.08, .32, abs(normalize(vObjN).z));
  #ifdef TRACK_JACKET
    // The reference tape map ends before the top slider. Follow the
    // rolled stand and the new continuous zip in cloth space below.
    float zipMask = smoothstep(.29,.94,vObj.z)*(1.-smoothstep(.75,.88,abs(vObj.x)));
    float neckMask = smoothstep(21.6,22.1,vObj.y)*(1.-smoothstep(4.,4.5,abs(vObj.x)))
      *smoothstep(-1.6,-.6,vObj.z);
    // Only the outside face receives the armhole stitching. The
    // projected map would also hit the return of the same fold.
    float panelFace = smoothstep(.75,1.35,vObj.z)*smoothstep(.15,.58,vObjN.z);
    sewOn *= mix(1., panelFace, smoothstep(12.5,14.,vObj.y)*smoothstep(7.,8.,abs(vObj.x)));
    sewOn *= float(vData.g < .001)*(1.-max(zipMask, neckMask));
    sewOn *= 1.-smoothstep(7.9,10.,abs(vObj.x))*(1.-smoothstep(-2.4,-.8,vObj.y));
  #endif
  #if defined(JERSEY) || defined(BRUSHED_FLEECE)
    // Keep front neck binding off the lining visible through the opening.
    float neck = smoothstep(18.,22.,vObj.y)*(1.-smoothstep(4.8,7.4,abs(vObj.x)));
    sewOn *= mix(1.,smoothstep(-.55,.98,vObj.z*sign(vObjN.z)),neck);
  #endif
  #ifdef WORK_JACKET
    // Lay the short diagonal across the rounded head, then turn it
    // down the inside of the sleeve. The outside starts on the 25"
    // tape mark. Using angle alone stretched the seam down the bicep.
    float reach = 1.-cos(vPrint.x/2.2);
    float inset = 11.21-ax;
    float joint = (P.y - 22.36 + .85*inset) * .73;
    joint = mix(joint, vPrint.y-25., 1.-smoothstep(.0,.081,reach));
    joint += 1.8*smoothstep(1.36,1.91,reach);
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

  // heather: light and dark fibres twisted together
  vec3 fq = vec3(vObj.x + vObj.y * .10, vObj.y, vObj.z);
  float fib = .5; if (uHeather > .5) fib = vnoise(fq * vec3(24., 5., 24.)) * .40 + vnoise(fq * vec3(52., 13., 52.) + 7.) * .35 + vnoise(fq * vec3(8., 2.6, 8.) + 3.) * .25;
  vec3 dyed = diffuseColor.rgb;
  #ifdef WORK_JACKET
    float cord = float(part == 64.);
    // The pile leans along the roll. Use material coordinates across the
    // stand and both points, including the return inside the opening.
    float wc = vPrint.x * 8. + .091*slub + .031*yarn;
    float napGrain = vnoise(vec3(vPrint * vec2(35.,9.),31.))-.5;
    float pileBend = vnoise(P*vec3(1.8,1.3,2.2))-.5;
    float wf = 1. - smoothstep(.29,.59,length(vec2(dFdx(wc),dFdy(wc))));
    float phase = wc * 6.2831853;
    float pile = smoothstep(.01, .81, .5 - .5*cos(phase));
    float jacketHeight = cord * (.0072 * wf * pile + .005*napGrain + .034*pileBend);
    vec3 trim = mix(uTrimColor, vec3(dot(uTrimColor,vec3(.2126,.7152,.0722))), .28);
    dyed = mix(dyed, trim * mix(.40, .215 + .31*pile, wf), cord);
    float speckle = vnoise(vObj * vec3(21., 23., 21.) + 4.5) - .5;
    tone = mix(1. + .043*slub + .94*dry, 1. + slub*.16,cord) * (1. + sew.z*1.57*sewOn);
    tone += .39 * speckle * (1. - smoothstep(.03,.095,footprint));
    gWeave *= mix(.92,.26,cord);
    tone *= 1. + cord*(.45*napGrain*wf + .34*pileBend);
    // B follows the exposed face at each alternating yarn crossing.
    // Glints fall away naturally as the weave filters to its average.
    float fleck = vnoise(P*vec3(2.1, 22., 2.) + 31.) - .5;
    float crown = max(0.,cloth.b-.50);
    float glint = crown*crown*(1.-cord)*(1.-.64*resolved);
    tone += glint*(3.7+3.8*fleck+2.1*slub+2.1*pileBend);
    jacketHeight += .0021*glint;
    float yarnTone = (texture2D(uFabric, threadsAt * vec2(.35,.59), -.35).a-.5)*bw.z;
    tone += yarnTone*(1.-cord)*(1.-smoothstep(.055,.115,footprint));
    float sideNap = texture2D(uFabric, P.zy*vec2(.37,.43) + pull*.19, -.24).a-.5;
    tone += sideNap*bw.x*.59*(1.-cord);
    jacketHeight += .0027*yarnTone*(1.-cord);
    // The nap on a folded edge catches more light than a seam channel.
    // Vary the dye along the yarn and over larger areas of the panel.
    float fade = vnoise(P*vec3(.85,1.23,.9) + 1.) - .5;
    float nap = .151*slub + .36*fleck*(1.-smoothstep(.038,.107,footprint)) + .14*fade;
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
    float cuff = exp(-400.*cuffEdge*cuffEdge) * sleeve;
    jacketHeight -= .021 * cuff;
    tone *= 1. - .47*cuff;
    // Use the actual depth of the cloth for the forward shoulder seam.
    // The same stitch path crosses the shell and the loft, ending exactly
    // at the armhole. Projecting it onto both surfaces produced a fork.
    float run = ax-4.3;
    float slopeRun = max(0.,ax-8.);
    float yLine = 27.01 - .255*run - .045*run*run - .19*slopeRun*slopeRun;
    float crestLine = (yLine-P.y)*inversesqrt(1.+pow(abs(.255+.09*run+.38*slopeRun),2.)) + .024*slub;
    float shoulder = smoothstep(3.32,4.25,ax)*smoothstep(20.92,22.21,P.y)*smoothstep(.12,.58,P.z)
      * (shell + sleeve*smoothstep(.0,.078,joint));
    float gap = min(abs(crestLine-.105), min(abs(crestLine-.245),abs(crestLine-.385)));
    float walk = (ax - .58*P.y)*7.77 + .082*slub;
    float strand = (1.-smoothstep(.21,.48,abs(fract(walk)-.5)))*(1.-smoothstep(.22,.86,fwidth(walk)));
    float ridge = exp(-382.*crestLine*crestLine);
    float topRow = exp(-492.*gap*gap);
    float topLoop = exp(-1600.*gap*gap)*strand;
    jacketHeight += shoulder*(.019*topLoop-.015*topRow-.031*ridge+.024*exp(-22.*pow(abs(crestLine-.13),2.)));
    tone *= 1.+shoulder*(.56*topLoop-.79*topRow-.72*ridge+.39*exp(-24.*pow(abs(crestLine-.2),2.)));
    // Fell the sleeve into that single join.
    float sewDist = min(abs(joint-.104), min(abs(joint-.241),abs(joint-.378)));
    float pitch = vPrint.x * 9.1 + .084 * slub;
    float stitch = (1.-smoothstep(.27,.5,abs(fract(pitch)-.5))) * (1.-smoothstep(.26,.92,fwidth(pitch)));
    // The rear sleeve seam follows the curved panel from its armhole
    // all the way to the cuff. All three rows turn with the sleeve.
    float rear = (ax-15.52+.345*P.y-.39*smoothstep(11.2,18.9,P.y)+.13*smoothstep(16.2,19.2,P.y))*.95;
    float rearPanel = smoothstep(.15,.68,-sin(vPrint.x / 2.2));
    float rearDist = min(abs(rear-.123), min(abs(rear-.266),abs(rear-.409)));
    float runPitch = vPrint.y*9.13 + .087*slub;
    float runStitch = (1.-smoothstep(.26,.49,abs(fract(runPitch)-.5))) * (1.-smoothstep(.27,.84,fwidth(runPitch)));
    float drop = clamp(25.4-P.y,0.,8.);
    float fold = ax - (8.89 + .17*drop - .008*drop*drop);
    float creaseWeight = smoothstep(17.64,19.86,P.y)*(1.-smoothstep(24.62,25.56,P.y));
    // The fold flattens over the shoulder. Continue the stitch on the
    // shared crown until it meets the forward shoulder seam.
    float overShoulder = smoothstep(24.94,25.62,P.y);
    float pleat = float(part == 48.) * smoothstep(16.56,17.28,vPrint.y)
      + float(part == 16.) * (1.-smoothstep(-.05,0.,crestLine)) * overShoulder;
    float pleatLine = mix(vPrint.x+.218, ax-8.37-.159*P.z*P.z, overShoulder);
    float pleatSeam = exp(-492.*pleatLine*pleatLine)*pleat;
    jacketHeight += pleatSeam*(.02*runStitch-.029);
    tone *= 1.+pleatSeam*(.30*runStitch-.87);
    tone += pleat*.67*exp(-32.*pow(abs(pleatLine-.136),2.));
    tone -= pleat*overShoulder*.45*exp(-317.*pow(abs(pleatLine-.244),2.));
    float foldRim = float(part == 16. || part == 48.)*creaseWeight;
    tone += foldRim*.48*exp(-110.*pow(abs(vPrint.x+.054),2.));
    float exposed = mix(1.,smoothstep(-.12,.115,fold),creaseWeight);
    float belowJoint = sleeve * rearPanel * exposed * (1.-smoothstep(-.05,.05,joint)) * (1.-smoothstep(19.02,19.34,P.y));
    float armhole = sleeve*exposed*smoothstep(8.76,9.12,ax);
    float seam = exp(-490.*joint*joint)*armhole + exp(-490.*rear*rear)*belowJoint;
    float seamRow = exp(-481.*sewDist*sewDist)*armhole + exp(-370.*rearDist*rearDist)*belowJoint;
    float running = exp(-1750.*sewDist*sewDist)*stitch*armhole + exp(-1750.*rearDist*rearDist)*runStitch*belowJoint;
    float lapped = exp(-15.*pow(abs(rear-.236),2.))*belowJoint;
    float turned = exp(-16.*pow(abs(joint-.16),2.))*armhole;
    jacketHeight += .017*running-.019*seamRow-.033*seam+.029*lapped+.028*turned;
    tone *= 1. + .58*running-.82*seamRow-.86*seam+.71*lapped+.59*turned;
    // A narrow catchlight on the lip of the felled seam separates
    // the rows of stitching even on dark colourways.
    tone += .33*(lapped+turned)*(1.-seamRow)*(1.-seam);
    tone += .88*shoulder*exp(-12.*pow(abs(crestLine-.236),2.))*(1.-topRow)*(1.-ridge);
    // Needle channels stay darker than the thread even under bounce.
    float channels = (seam + seamRow) + shoulder*(topRow+ridge) + pleatSeam;
    tone *= 1. - .59*clamp(channels,0.,1.);
    tone += .28*running + .3*shoulder*topLoop;
    float weltThread = exp(-1900.*pow(abs(vPrint.y-.097),2.))*stitch*float(part == 128. || part == 160.);
    // The centre tape has its own coordinates. Both rows follow the
    // bowing zip right down to the bottom stop.
    float tapeRow = min(abs(vPrint.y-.27),abs(vPrint.y-.515));
    float tapeStitch = exp(-1980.*tapeRow*tapeRow)*stitch*float(part == 144.);
    float cuffPitch = vPrint.x*8.;
    float cuffThread = exp(-1550.*pow(abs(cuffEdge-.098),2.)) * sleeve
      * (1.-smoothstep(.26,.5,abs(fract(cuffPitch)-.5))) * (1.-smoothstep(.27,.84,fwidth(cuffPitch)));
    float cordThread = exp(-1720.*pow(abs(3.-vPrint.y-.107),2.))*stitch*cord*smoothstep(-1.6,.12,P.z);
    jacketHeight += .014*(weltThread+cuffThread+tapeStitch) + .006*cordThread;
    tone += .53*(cuffThread+cordThread+tapeStitch);
    tone *= 1. + .42*weltThread;
    // Light falls along the rolled lips but leaves the channels dark.
    tone *= 1. + float(part==144.)*(.54-.76*exp(-593.*tapeRow*tapeRow)+.17*rippling);
    float welt = float(part==128.);
    float lip = exp(-377.*pow(abs(vPrint.y-.278),2.));
    float channel = exp(-530.*pow(abs(vPrint.y-.213),2.));
    tone *= 1. + welt*(.13+.21*slub-.72*exp(-580.*pow(abs(vPrint.y-.026),2.))+.29*lip-.57*channel);
    jacketHeight += welt*(.012*lip-.015*channel);
    // Compression just outside the tape and near the pressed fold.
    float cf = (ax-.59)*smoothstep(0.,1.,P.z);
    float pressed = shell*smoothstep(.5,1.6,P.z)*(1.-smoothstep(22.4,23.,P.y));
    tone *= 1.+pressed*(.23*exp(-3.*cf*cf)-.62*exp(-160.*cf*cf));
    // Thin raised cord along the leading edge of the folded collar.
    float point = min(vPrint.x, 3.-vPrint.y);
    float topstitch = exp(-925.*pow(abs(point-.108),2.))*cord;
    float stitchPos = max(vPrint.x,3.-vPrint.y)*9.1;
    float loop = (1.-smoothstep(.27,.48,abs(fract(stitchPos)-.5)))*(1.-smoothstep(.24,.7,fwidth(stitchPos)));
    tone *= 1. - (.48-.58*loop) * topstitch;
    tone += .42*cord*exp(-530.*point*point);
    jacketHeight -= (.013-.009*loop) * topstitch;
    // The underside of the shell seen through the neck sits in the
    // same shadow as the facing, including during the shoulder close-up.
    if (part == 96.) tone *= .76;
    if (!gl_FrontFacing && (part == 0. || part == 32.)) tone *= .105;
    vec2 grain = mix(face, arm, sleeve) * vec2(.34,.51) + pull;
    // A yarn crossing occupies less than one pixel at catalogue size.
    // Carry aggregate contrast in the longer fibres. Both samples stay
    // in material space so they remain fixed as the camera turns.
    vec2 cell = (P.xy + P.z*vec2(.79,.41) + pull)*vec2(.186,.26);
    float fuzz = texture2D(uFabric, grain, -.46).a - .5;
    float fly = texture2D(uFabric, cell, -.52).a - texture2D(uFabric,cell,1.33).a;
    float flecks = .34*fuzz + 1.40*fly;
    tone *= 1. + (1.-.47*cord)*(.38+.7*smoothstep(.006,.03,footprint))*flecks;
    // Raised fibres catch a wider reflection on a convex turn than
    // in the valleys. Use the unperturbed panel normal for that roll.
    vec3 clothN = normalize(vNormal);
    vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
    float incidence = abs(dot(eye,clothN));
    float grazing = pow(1.-min(1.,incidence),1.65);
    float raised = sleeve + shell + welt;
    float middle = smoothstep(.5,1.,incidence);
    float arc = sleeve*(1.-smoothstep(14.,22.,P.y));
    float finish = (.31*grazing*raised + arc*(.17+.27*(1.-middle)))*vData.r;
    float darkCanvas = 1.-smoothstep(.12,.51,dyed.g);
    dyed += (dyed*.5 + vec3(.045)*darkCanvas)*finish;
    // Keep the sunken picks quieter on bent sleeves, and let the
    // folded margins reflect some neutral light from the cotton.
    float gathered = sleeve * (1.-smoothstep(2.,6.8,P.y));
    float edgeLight = shell*(hemStress+.66*tapeStress) + .84*gathered + lapped + turned
      + shoulder*exp(-7.*pow(abs(crestLine-.21),2.));
    dyed += vec3(.013)*darkCanvas*edgeLight*(.78+.76*fade+.49*slub);
    // A broad reflection across the grain follows the turn of the cloth,
    // including on the back. Keep this on the shell, beneath the print.
    vec3 halfDir = normalize(eye+vec3(-.79,.46,.44));
    float roll = pow(max(0.,dot(clothN,halfDir)),12.);
    float fibreLight = roll * darkCanvas * vData.r * (1.+.39*slub+.35*fade);
    dyed += vec3(.029,.028,.026)*fibreLight*(raised+.53*cord);
    // Small breaks in tension soften the otherwise uniform hem.
    float pressedBand = (shell+arc)*(1.-smoothstep(.6,3.1,P.y));
    jacketHeight += pressedBand*.044*(easing+.58*fade);
    tone += pressedBand*(.2*slub+.19*fade+.26*easing);
    tone = mix(tone,1.,.12*arc*(1.-min(channels,1.)));
    tone += gathered * (.26*rippling + .21*fleck + .21*fade);
    jacketHeight += .047*gathered*rippling;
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
    float lightCotton = smoothstep(.22, .55, diffuseColor.g);
    tone = max(.15, mix(tone,1.,.29*lightCotton*(1.-cord)));
  #endif
  #ifndef WORK_JACKET
    float darkDye = 1.-smoothstep(.032,.29,dyed.g);
    float rim = rimLight*vData.r;
    #ifdef TRACK_JACKET
      dyed += .012*rim*(1.+.42*fleck);
    #else
      // Diffuse fibre reflection rolls around the form at oblique
      // incidence. Preserve the hue of lighter garment colours.
      dyed += (.021*darkDye+.042*dyed)*rim*(1.+.34*fleck);
    #endif
  #endif
  vec3 base = dyed * tone;
  base *= mix(1., mix(.69, 1.20, smoothstep(.3, .68, fib)), uHeather);

  gHeight = 0.; gInk = 0.; gRough = clamp(roughness + dry * .12 + slub * .08, .42, .99); gClothMix = 1.;
  #ifdef WORK_JACKET
    gHeight = jacketHeight;
  #endif
  #ifdef TRACK_JACKET
    // Work in object inches so the ripples stay fixed when the buyer turns
    // the jacket. The cuffs gather perpendicular to their tilted openings.
    float panel = floor(vData.g * 255. + .5);
    float wrist = float(panel == 32.);
    float body = float(panel == 0.);
    float x = abs(vObj.x), y = vObj.y;
    float waist = body * (1.-smoothstep(7.8,8.45,x));
    float hem = waist * (1.-smoothstep(1.21,1.38,y));
    float band = max(wrist,hem);
    float elbow = smoothstep(8.3,10.1,x);
    float end = y + 3.65 - .157*(x-12.16);
    float fine = 1.-smoothstep(.026,.081,footprint);
    float crease = vnoise(vObj*vec3(5.6,1.91,3.8)+43.)-.5;
    float wrinkle = vnoise(vObj*vec3(1.32,.78,1.4)+.58*crease)-.5;
    float gather = (1.-smoothstep(.47,2.58,end))*elbow
      + waist*(1.-smoothstep(1.32,3.57,y))*smoothstep(.34,1.38,x);
    float across = x+.157*end*elbow+.028*crease+.033*wrinkle;
    // Roll the gathering round the wrist, continuing through the sides.
    vec2 onCuff = (vec2(x,vObj.z)-vec2(12.2-.15*end,1.635))/vec2(1.83,.96);
    float phase = atan(onCuff.y,onCuff.x+.0001)*43.+crease*.76;
    float pitch = mix(across*39.,phase,wrist);
    float rib = (.7*cos(pitch)-.3*cos(2.*pitch))*band*fine;
    float fold = vnoise(vObj*vec3(3.3,.73,2.46)+.62*wrinkle)-.5;
    float stitch = exp(-1230.*(y-1.16)*(y-1.16))*waist;
    float row = (1.-smoothstep(.2,.46,abs(fract(across*10.)-.5)))*fine;
    // Vary the finish between broad folds and the compressed nylon.
    float pebble = vnoise(vObj*vec3(23.,31.,22.)+.55*crease)-.5;
    // Long crinkles catch the softbox at a different scale from
    // the woven yarns. Fade each band before it can shimmer on orbit.
    float spring = vnoise(vObj*vec3(7.8,2.8,6.5)+vec3(crease,wrinkle,fold)*.78)-.5;
    float threadFace = dot(cloth.rg-.5,vec2(.81,-.59));
    float filament = (.92*threadFace+.39*(cloth.b-.5))*resolved;
    base *= 1. + (.22*pebble+.19*fleck)*fine + .078*spring;
    gHeight += .008*spring*fine+.0021*pebble*resolved;
    gHeight += body*((.009+.014*gather)*crease+.017*wrinkle+.084*fold*gather);
    float pinch = exp(-330.*(end-.49)*(end-.49))*elbow;
    float stand = neckMask*smoothstep(.29,.33,x)*body;
    float seamD = (y-22.66-.139*x*x-.0034*x*x*x*x-.018*crease)*inversesqrt(1.+.142*x*x);
    float groove = exp(-1170.*seamD*seamD)*stand;
    float piping = exp(-191.*(seamD-.064)*(seamD-.064))*stand;
    float thread = (1.-smoothstep(.26,.47,abs(fract((x+.019*x*x*x)*10.)-.5)))*fine;
    gHeight += -.022*groove+.011*piping+.004*thread*piping;
    base *= 1.-.42*groove+.17*piping*thread;
    float placket = body*smoothstep(.65,1.16,vObj.z);
    float line = exp(-1190.*(x-.31)*(x-.31))*placket;
    float twine = (1.-smoothstep(.27,.44,abs(fract(y*10.)-.5)))*fine;
    float roll = exp(-170.*(x-.235)*(x-.235))*placket;
    float pucker = exp(-28.*(x-.34)*(x-.34))*placket*slub;
    gHeight += .012*roll-.009*line+.006*line*twine+.016*pucker;
    base *= 1.-.43*line+.27*line*twine+.09*roll+.15*pucker;
    gHeight += .017*rib-.013*pinch-.008*stitch+.005*stitch*row;
    base *= 1.+.077*crease+.089*wrinkle+.18*rib-.28*pinch-.052*band-.26*stitch+.19*stitch*row;
    gRough = clamp(gRough-.046+.085*wrinkle+.082*crease+.047*band
                  -.106*filament+.092*spring*fine+.051*pebble*fine,.445,.79);
    if (panel == 96.) {
      float lip = exp(-1750.*(x-.136)*(x-.136));
      base *= .25+.35*smoothstep(.06,.14,x)+.28*lip;
      gRough = .82;
    }
    if (panel == 80.) {
      float braid = sin(6.2831853*(vPrint.x*5.+vPrint.y*147.));
      base = vec3(.013+.003*braid);
      gRough = .74;
    }
  #endif
  #if defined(STAND_COLLAR) || defined(LINED_CANVAS)
    // Distances along the seam and perpendicular to it are authored on
    // the cut pieces. This keeps the rows in place as the sleeve turns.
    float panel = floor(vData.g*255.+.5);
    float ax = abs(vObj.x);
    float detail = 1.-smoothstep(.027,.084,footprint);
    float fiber = vnoise(cut*vec3(34.,42.,38.)+5.1)-.5;
    float rib = float(panel==12.);
    float front = step(.0,vObj.z);
    float join = float(panel==32. || panel==52.);
    float facing = float(panel==56.);
    float neck = float(panel==52.);
    float crossD = vPrint.y+.012*slub;
    float centerRib = 0.;
    #ifdef LINED_CANVAS
      centerRib = rib*front*(1.-smoothstep(3.,3.04,ax));
      rib -= centerRib;
      float threadD = min(min(abs(crossD+.099),abs(crossD+.203)),abs(crossD+.301));
      float teeth = abs(vPrint.x);
      float edge = min(abs(teeth-.377),abs(teeth-.53));
      float grainX = 7.96;
      float twill = sin((cut.y*.41+cut.x*.88)*113.+slub*.46);
      float mottled = vnoise(1.6*cut+2.)-.5;
      vec3 shake = .59*vec3(slub,fiber,yarn);
      float crumple = vnoise(cut*vec3(2.44,1.1,2.42)+shake*.21+2.45)-.5;
      float creases = 1.-smoothstep(.1,3.51,abs(vObj.y-2.1));
      float wrinkles = max(creases,float(panel==32.)*smoothstep(12.61,17.5,vObj.y));
      float placket = float(panel==56.);
      float pucker = max(wrinkles,max(placket,float(panel==64.)));
      float stress = vnoise(cut*vec3(3.95,1.57,2.6)+17.84+slub*.16)-.5;
      base = mix(diffuseColor.rgb,base,.593);
      base *= 1.+.056*mottled+.073*fiber+.173*fleck+.013*twill*detail;
      gHeight += .0048*fleck+.005*mottled;
      base *= mix(vec3(1.),vec3(1.027,1.153,1.529),lightDye);
      base *= 1.-rib*.096+.081*stress*pucker;
      base *= 1.+placket*mix(.062,.224,lightDye);
      // Contact under the cords, grommets and placket return.
      float drawcord = smoothstep(15.58,16.29,vObj.y)*(1.-smoothstep(23.47,23.83,vObj.y));
      float run = 1.76-.068*(vObj.y-16.)+.102*cos(vObj.y*.69)-.117*smoothstep(21.,23.2,vObj.y);
      float cordShadow = drawcord*front*exp(-52.*pow(abs(ax-run),2.));
      base *= 1.-.623*cordShadow*float(panel==0. || panel==64.);
      base *= 1.-.584*placket*exp(-1630.*teeth*teeth);
      gHeight+=.012*crumple+.009*pucker*stress+.010*placket*stress;
      gWeave *= .64;
      gHeight += .006*mottled+.004*slub+.0013*fiber;
      // Straight grain through the pocket. Two rows of lockstitch
      // turn together along each curved hand opening.
      float seamAt = 5.;
      float along = vPrint.y;
      float smallRoll = 0.;
      if(panel==48.){
        float crossEdge = min(vPrint.x,vPrint.y);
        seamAt = min(abs(crossEdge-.085),abs(crossEdge-.32));
        smallRoll = exp(-486.*pow(abs(crossEdge-.021),2.));
        along = mix(vObj.x,vPrint.y,step(vPrint.x,vPrint.y));
        base *= 1.-.095*smallRoll;
      }
      if(panel==64.){
        float crownD = vPrint.y+.022*slub;
        float lineD = abs(vPrint.x-1.14+.026*slub);
        seamAt = min(lineD, min(abs(crownD),abs(abs(crownD)-.117)));
        float ridge = exp(-430.*pow(abs(abs(crownD)-.057),2.));
        smallRoll = .47*exp(-448.*lineD*lineD)+.80*exp(-310.*crownD*crownD);
        // Parallel topstitch channels gather the duck cloth on the bias.
        float channel = exp(-834.*seamAt*seamAt);
        base *= 1.+.094*ridge-.29*channel+.079*crumple;
        gHeight += .012*ridge-.016*channel+.016*stress;
        along = mix(vPrint.x,vPrint.y,step(lineD,abs(crownD)));
        gHeight += .027*slub*(1.-smoothstep(.25,1.18,vPrint.x));
      }
      if(panel==68.){
        base *= 1.11+.10*slub;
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
        float wool = max(.085,.8+1.02*lint+.93*fiber+.69*fleck+.58*slub);
        float check = .0028+.086*stripe.x+.019*stripe.y+.232*stripe.x*stripe.y;
        float downturn = 1.-.52*smoothstep(.86,2.99,abs(vObj.x+.29))+.87*smoothstep(3.,4.55,abs(vObj.x));
        downturn *= 1.-.66*smoothstep(29.81,31.67,vObj.y)*smoothstep(.98,2.57,ax);
        downturn *= 1.-.75*exp(-4.67*pow(abs(abs(vObj.x)+.34*(30.-vObj.y)-2.98),2.));
        downturn *= 1.-.42*smoothstep(29.9,31.7,vObj.y);
        check *= downturn;
        base = vec3(1.,.766,.645)*wool*(check+.015*(pick.x+pick.y));
        gHeight += .015*lint+.012*fiber;
        gRough=.995;
      }
      if(panel==74.){
        // The shadow below the hood falls across the brushed back neck.
        float edgeLine = vObj.y-25.11-.021*ax*ax;
        float bind = exp(-1930.*edgeLine*edgeLine);
        float nap = vnoise(cut*vec3(22.,31.,25.))-.5;
        float depth = smoothstep(22.28,25.37,vObj.y);
        float pile = max(.105,1.+.76*nap+.48*slub+.79*fleck);
        base = vec3(.039,.028,.023)*(.31+.69*depth)*pile*(1.-.62*bind);
        gHeight += .012*nap-.008*bind;
      }
      if(panel==76.){
        float tuck = smoothstep(24.87,25.37,vObj.y);
        base *= .52+.16*slub-.23*tuck;
      }
      if(panel==0. || panel==12. || panel==48.){
        // A small contact crease along the projecting canvas facing.
        float creaseAt = abs(ax-.634+.022*cos(2.69*vObj.y));
        base *= 1.-.26*front*exp(-109.*creaseAt*creaseAt);
      }
      if(panel==44.){
        float braid = sin(6.2831853*(vPrint.y*19.+vPrint.x*7.));
        base *= .689+.092*braid+.129*yarn;
        gHeight += .0032*braid;
      }
      float sewLine = exp(-1820.*seamAt*seamAt);
      float stepAlong = 1.-smoothstep(.23,.47,abs(fract(along*9.1+.012*yarn)-.50));
      gHeight += .012*sewLine*(stepAlong-.27)-.015*smallRoll;
      base *= 1.-.129*smallRoll+sewLine*(.433*stepAlong-.371);
      // Self-fabric guard continues between the side ribs.
      float stripEdge = exp(-289.*pow(abs(ax-2.908),2.))*centerRib;
      float hoodEdge = float(panel==64.)*(1.-smoothstep(.04,.46,vPrint.x));
      base *= 1.+.18*hoodEdge*stress;
      gHeight += .027*hoodEdge*stress;
      base *= 1.-.32*stripEdge;
      base *= mix(vec3(1.),vec3(.983,.941,.884),rib*lightDye);
      gHeight -= .011*stripEdge;
    #else
      float threadD = abs(crossD+mix(.109,-.11,neck));
      float teeth = abs(vPrint.x);
      float roundD = length(vec2(teeth,max(vPrint.y-6.88,0.)));
      float edge = abs(roundD-.253);
      float grainX = 11.55;
      base = mix(diffuseColor.rgb,base,.69-.22*lightDye);
      base *= 1.+(.079*fiber+.22*fleck)*(1.-.56*lightDye);
      // Use one dye response across face, cuffs and thermal.
      float fleecePile = .4*fleck+.13*fiber+.12*slub;
      float yarnEnds = vnoise(vec3(9.1*cut.x,6.9*cut.y,8.7*cut.z))-.5;
      base *= 1.+(.64*fleecePile+.103*yarnEnds)*(1.-.5*lightDye);
      base += .0025*darkDye*(1.+fleecePile)*vData.r;
      gHeight += .003*fleecePile+.009*yarnEnds+.008*slub;
      base *= 1.-.346*facing*(1.-smoothstep(.021,.135,teeth));
      gHeight += .003*slub+.002*fiber;
      if(panel==70.){
        // The same dye runs through the thermal facing and the outside fleece.
        vec2 uv = vPrint*vec2(8.93,11.6)+.049*vec2(fiber,yarn);
        vec2 cell = .5+.5*cos(6.2831853*uv);
        float waffle = (cell.x+cell.y-1.)*detail;
        float seamAt = min(abs(vPrint.y),abs(vPrint.y-.286));
        float stitch = exp(-782.*seamAt*seamAt);
        base *= .94+.136*waffle+.105*fiber+.172*fleck-.29*stitch;
        gWeave *= .48;
        gHeight = .0041*waffle+.0011*fiber-.016*stitch;
      }
    #endif
    #ifdef STAND_COLLAR
      float pressLine = exp(-565.*pow(abs(roundD-.306),2.))*facing;
      base *= 1.-.32*pressLine-.29*neck*(1.-smoothstep(.022,.136,vPrint.y));
      gHeight -= .012*pressLine;
      float throatShadow = smoothstep(23.2,25.3,vObj.y)*(1.-smoothstep(.15,3.27,ax));
      base *= 1.-neck*front*throatShadow*.35;
      // The roll above the neck seam turns away from the key light.
      float arcD = vObj.x+1.22+.731*(vObj.y-23.);
      float drape = exp(-1.9*arcD*arcD-.61*pow(abs(vObj.y-24.36),2.));
      float piping = exp(-850.*pow(abs(vPrint.y-.13),2.));
      float throat = neck*smoothstep(.025,.48,vObj.z);
      base *= 1.+neck*(.079*slub-.28*piping)-.574*throat*drape;
      gHeight += neck*(.017*slub+.009*yarn-.011*piping);
      base *= 1.-.23*facing*exp(-720.*pow(abs(roundD-.309),2.));
    #endif
    // Needle tension follows the grain on the sleeve side of the join.
    float sideTug = join*exp(-1.54*crossD*crossD);
    float tension = vnoise(cut*vec3(1.36,4.61,1.28)+.41*slub)-.5;
    gHeight += sideTug*(.029*tension+.013*slub);
    base *= 1.+sideTug*(.064*tension+.047*slub);
    float seam = join*exp(-695.*crossD*crossD);
    float seamRow = join*exp(-1870.*threadD*threadD);
    float tapeRow = facing*exp(-1890.*edge*edge);
    float stitch = 1.-smoothstep(.29,.48,abs(fract((mix(vPrint.x,vPrint.y,facing)+.003*yarn)*9.)-.5));
    float needleRows = (seamRow+tapeRow)*(.6+.4*detail);
    float groove = facing*(1.-smoothstep(.056,.113,teeth));
    float shoulder = float(panel==0.)*(1.-smoothstep(.014,.051,abs(vPrint.y)));
    float shoulderRow = float(panel==0.)*exp(-2420.*pow(abs(vPrint.y-.102),2.));
    base *= 1.-.24*shoulderRow*(1.-.67*stitch);
    gHeight -= .008*shoulderRow;
    float ribFreq = vPrint.x*grainX+.048*slub;
    // The normal's finite difference aliases before the colour does.
    // Fade each term before its period reaches the pixel limit.
    float ribPitch = fwidth(ribFreq);
    float wale = cos(ribFreq*6.2831853)*(1.-smoothstep(.22,.46,ribPitch));
    float press = exp(-330.*(vPrint.y-.08)*(vPrint.y-.08));
    #ifdef LINED_CANVAS
      groove *= .25;
      // Recess each row a little into the cotton, extending across
      // the seam allowance even between the individual stitches.
      float channels = join*exp(-946.*threadD*threadD);
      base *= 1.-.235*channels+.052*join*exp(-60.*pow(abs(crossD+.119),2.));
      gHeight -= .013*channels;
    #endif
    base *= 1.-.27*seam+(.31*stitch-.31)*needleRows-.19*groove-.16*shoulder;
    base *= 1.+rib*(.181*wale-.074-.13*press);
    base *= 1.-.48*float(panel==88.);
    // Soft indirect illumination inside the sleeve and below the rib.
    if (!gl_FrontFacing && (panel==0. || panel==12. || panel==32.)) {
      base *= .106+.094*exp(-.61*max(vObj.y,0.));
    }
    gHeight += (detail*.013*needleRows*(stitch-.5)-.011*seam-.013*groove
              +.0056*rib*wale*(1.-smoothstep(.172,.321,ribPitch))-.009*shoulder);
    gRough = clamp(.936+.062*dry-.095*needleRows-.04*rib,.70,.99);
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
    // Fold and lockstitch distances in each piece's own coordinates.
    float across = abs(vPrint.x);
    float pocket = vPrint.y-4.18+.048*sin(.89*vObj.x+.57*sign(vObj.z))-.027*cos(.55*vObj.x);
    float edge = min(abs(vPrint.y-.12),abs(vPrint.y-1.016));
    float seam = band*abs(vPrint.y-.138)+rimPanel*edge+slip*abs(pocket-.345);
    float track = 1.-smoothstep(15.03,15.14,vObj.y);
    float bar = min(abs(vObj.y-14.93),abs(vObj.y-12.77));
    // Cross-box stitches where each handle leaves the body.
    float anchor = abs(vObj.y-13.85);
    float crossSeam = abs(1.36*across - anchor);
    bar = min(bar,mix(crossSeam,8.,smoothstep(1.06,1.09,anchor)));
    seam += tape*mix(9.,min(abs(across-.79),bar),track)+(1.-band-rimPanel-slip-tape)*9.;
    float phase = mix(vPrint.x,vPrint.y,tape*step(abs(across-.79),bar))*8.7+.034*yarn;
    float detail = 1.-smoothstep(.35,.89,fwidth(phase));
    float row = exp(-860.*seam*seam);
    float thread = exp(-2600.*seam*seam)*(1.-smoothstep(.23,.5,abs(fract(phase)-.5)))*detail;
    float lip = exp(-300.*(across-.87)*(across-.87))*tape;
    float pinch = exp(-7.*(abs(vObj.x)-5.27)*(abs(vObj.x)-5.27))*face;
    float striation = vPrint.x*16.3+.14*slub+.029*fleck;
    float weave = cos(6.283185*striation)*(1.-smoothstep(.3,.64,fwidth(striation)));
    float pick = sin(vPrint.y*113.1+.34*slub+.87*weave)*(1.-smoothstep(.3,.64,fwidth(vPrint.y*18.)));
    float warp = tape*(weave*.198+pick*.047+weave*pick*.143+.09*yarn);
    float crease = vnoise(vec3(vObj.x*1.8,vObj.y*1.28,vObj.z)+slub*.3)-.5;
    float slack = .071*band+.058*(rimPanel+pinch);
    gHeight += .019*thread-.012*row+.012*lip+.005*warp+.0036*fleck+slack*crease*.37;
    gWeave *= .55+tape*.39;
    float natural = smoothstep(.29,.49,diffuseColor.g);
    base = mix(base,dyed,natural*.553);
    float pocketEdge = exp(-28.*(vPrint.y-4.10)*(vPrint.y-4.10));
    base *= 1.-.105*face*pocketEdge*(1.-smoothstep(3.21,3.60,abs(vObj.x)));
    base *= 1.+.29*thread-.212*row+.071*lip+warp+.221*fleck+slack*crease-(.189-.075*smoothstep(12.75,17.,vObj.y))*tape;
    base *= mix(vec3(1.),vec3(1.778,1.721,1.639),natural);
    // Reduced bounce on the inside of the open bag.
    float lining = 1.-smoothstep(-.64,-.06,dot(normalize(vNormal),normalize(vViewPosition)));
    base *= 1.-.54*lining*(face+rimPanel+band+slip);
    gRough = min(.99,gRough+.04*tape);
  #endif
  #ifdef JERSEY
    float ax = abs(vObj.x);
    float crease = vnoise(vObj*vec3(1.48,.86,.96)+3.1)-.5;
    float crimp = vnoise(vObj*vec3(3.6,1.16,1.42)+.3*crease)-.5;
    float stress = exp(-.39*(vObj.y-1.6)*(vObj.y-1.6))
      + exp(-.142*(ax-9.)*(ax-9.))*smoothstep(15.,20.,vObj.y);
    gHeight += .008*slub + .011*crease + stress*(.035*crimp+.028*crease);
    #ifdef BOX_TEE
      float collar = float(teePart==64.);
      float bodyPanel = float(teePart==0.);
      float turned = bodyPanel + float(teePart==32.);
      float edge = mix(vPrint.y,vObj.y,bodyPanel)+.009*crimp;
      float close = 1.-smoothstep(.025,.072,footprint);
      #ifdef VINTAGE_CUT
        // One needle at the sleeve and body hems. Slubs follow the courses
        // of each cut piece and stop at the rib and inside neck tape.
        float fold = .70;
        float lane = edge-fold;
        float nap = vnoise(vec3(pattern.x*1.04,pattern.y*13.,.3))-.5;
        float ends = vnoise(vec3(pattern.x*.68,pattern.y*29.,2.6))-.5;
        float spun = nap*.035+ends*.045*(1.-smoothstep(.018,.046,footprint));
        float wear = exp(-5.*edge*edge)+.5*stress;
        base *= 1.+turned*(spun+.069*wear+.04*fleck);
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
      float armStitch = exp(-2250.*armRow*armRow)*float(teePart==32.)*close;
      float loopPhase = vPrint.x*10.1+.036*slub;
      float needle = 1.-smoothstep(.25,.48,abs(fract(loopPhase)-.5));
      float feather = exp(-32.*dArm*dArm)*float(teePart==32.);
      base *= 1.-.363*inset+armStitch*(.32*needle-.341)+.062*feather*crimp;
      gHeight += .005*armStitch*(needle-.5)+.009*crimp*feather;
      gHeight -= .017*inset;
      float indent = exp(-890.*lane*lane)*turned;
      float run = abs(fract((vPrint.x+.006*yarn)*10.)-.5);
      float thread = exp(-2850.*lane*lane)*(1.-smoothstep(.3,.49,run))*turned;
      float ridge = exp(-118.*(edge-fold+.10)*(edge-fold+.10))*turned;
      float tuck = exp(-41.*(edge-fold-.01)*(edge-fold-.01))*turned;
      float ribs = vPrint.x*9.5+.042*crimp;
      float ribWave = cos(6.2831853*ribs)*(1.-smoothstep(.28,.64,fwidth(ribs)));
      float ribKnit = (ribWave-.23*(2.*ribWave*ribWave-1.))*collar;
      float seam = exp(-389.*vPrint.y*vPrint.y)*collar;
      float tape = (tapeY+.027*vObj.x*vObj.x-vObj.y);
      float tapeEdge = exp(-640.*(tape-.428)*(tape-.428))*bodyPanel*
          smoothstep(.1,1.,-vObj.z)*(1.-smoothstep(3.2,4.,ax));
      float groove = exp(-84.*(vPrint.y-.15)*(vPrint.y-.15))*collar;
      gHeight += .003*fleck+.009*crimp*tuck+.016*ridge
             +close*(.008*thread-.014*indent)+.0047*close*ribKnit-.013*seam+.012*groove;
      base *= 1.+.055*slub+.056*crimp*stress+.34*fleck
              +.09*ridge-.31*indent+.27*thread*close
              +.089*ribKnit*close-.42*seam+.061*groove-.079*collar-.23*tapeEdge;
      // Light falls off inside the open sleeve, neck and bottom turn.
      float lining = 1.-smoothstep(-.49,-.025,dot(normalize(vNormal),normalize(vViewPosition)));
      base *= 1.-.72*lining;
      base *= 1.-.12*float(teePart==96.);
      gWeave *= 1.-.38*collar;
      gRough = min(.988,gRough+.038*collar);
    #endif
  #endif
  #ifdef RIB_KNIT
    // Two face stitches per raised rib. Measure along the folded tube,
    // including the cuff return, then tuck each leg behind the next row.
    float hair = vnoise(vObj*vec3(46.,24.,31.)+4.)-.5;
    float spun = vnoise(vObj*vec3(5.1,1.47,5.1))-.5;
    float stitchSize = max(6.2*footprint, .318*max(length(dFdx(vLoop.xy)),length(dFdy(vLoop.xy))));
    float resolved = 1.-smoothstep(.18,.49,stitchSize);
    float turn = atan(vLoop.y,vLoop.x+.0001)*.159154943;
    float wale = turn*2.+.123*vLoop.y+.072*spun+.098*slub;
    float course = vLoop.z*6.32+.049*yarn+.09*slub+.095*spun;
    float a = fract(wale)-.5;
    float edge = .5-sqrt(a*a+.0009);
    float x = .5-sqrt(edge*edge+.0008);
    // Elliptic cross section of each half of the V. The head turns
    // behind the tuck at the bottom of the loop one course up.
    float leg = x-.246;
    float along = fract(course-.966*leg)-.5;
    float arc = 1.-smoothstep(.205,.5,abs(along));
    float roll = leg-.126*along*arc+.02*spun;
    float radius = 1.-14.46*roll*roll-3.57*along*along;
    float ply = sqrt(smoothstep(-.274,.783,radius))*.67+.33*max(0.,radius);
    float rise = ply-.128*exp(-x*x*168.);
    // The strands bend together along the two arms of each loop. At
    // distance, filter the fibre layer out before the stitch disappears.
    float nap = (1.-smoothstep(.021,.131,stitchSize))*ply*arc;
    vec2 spinUV = vec2(roll-.221*along+.034*hair,course+.72*leg)*vec2(.44,.034);
    float strands = texture2D(uFabric,spinUV+vec2(.68,.25),-.1).a-.5;
    float strandShadow = vnoise(vec3(roll*31.-along*9.5,course*2.47, .8*slub+.63*spun))-.5;
    float notch = smoothstep(.08,.924,-vLoop.x);
    float thread = sin(6.2831853*(6.32*roll-.84*course+.285*hair));
    float twist = thread*ply*(1.-smoothstep(.035,.132,stitchSize));
    float dark = (.11+.17*notch)*(1.-lightDye*.25);
    float twistGrain = nap*(strands+.54*strandShadow);
    base *= 1.01-dark+.149*hair+.23*spun+.32*fleck+resolved*(.421*rise-.219)+.092*twist+.728*twistGrain;
    gHeight += .0146*resolved*rise+.0007*twist+.0023*hair+.0036*slub+.006*spun+.0016*fleck+.0011*twistGrain;
    gRough = clamp(.958-.092*rise-.09*hair,.76,.99);
  #endif
  #ifdef BRUSHED_FLEECE
    // Nap catches the grazing light in clumps, particularly around the rib.
    float nap = vnoise(vObj * vec3(9.4,6.2,9.4)) - .5;
    base *= 1. + nap * .105;
    float gather = vnoise(vObj * vec3(2.16,.82,1.2) + .42*slub) - .5;
    float join = abs(vObj.y-2.67);
    float pocket = abs(abs(vObj.x)-5.8+.723*(vObj.y-9.9));
    float pinch = exp(-.46*join*join) + exp(-.82*pocket*pocket)*smoothstep(4.,6.,vObj.y)
      * (1.-smoothstep(10.,12.,vObj.y))*smoothstep(.2,1.6,vObj.z);
    gHeight += .006 * nap + .02 * slub + gather * (.024 + .088*pinch);
    float pile = .22*nap+.47*fleck;
    base *= 1.+.13*gather*pinch+pile;
    base += darkDye*(.0026+.003*rim)*vData.r*(1.+pile);
    gHeight += .004*pile;
    gRough = clamp(.93-.14*pile,.78,.99);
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
    ao = pow(ao,mix(1.38,.98,bounce));
  #else
    ao = pow(ao,1.07);
    #ifdef TRACK_JACKET
      ao = mix(ao, sqrt(ao), .37);
    #endif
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
    float wrap = max(.0, .5 * (cosine + sqrt(cosine*cosine + .046)) - .016);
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
    vec3 source = openLight * falloff * directLight.color;
    vec3 irradiance = dotNL * source;`
).replace(
  "reflectedLight.directDiffuse += irradiance * BRDF_Lambert",
  "reflectedLight.directDiffuse += wrap * source * BRDF_Lambert"
);

export function makeGarmentMaterial(uniforms: GarmentUniforms, s: Studio3DStyle) {
  const m = new THREE.MeshPhysicalMaterial({ color: "#cccccc", roughness: s.roughness, metalness: 0, side: THREE.DoubleSide, sheen: s.sheen, sheenRoughness: 0.55, specularIntensity: s.fabric === "nylon" ? 0.7 : 0.35 });
  m.defines ??= {};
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
  if (s.fabric === "fleece" && !s.sample) m.defines.BRUSHED_FLEECE = 1;
  m.userData.cloth = uniforms;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${VERT_HEAD}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEAD}\nvec4 gOutline;`)
      .replace("#include <lights_physical_pars_fragment>", studioLighting)
      .replace("#include <map_fragment>", FRAG_COLOR)
      // Which side of the cloth we see comes from its shading normal, not the winding:
      // folded slivers in a draped mesh would otherwise light up as inside-out nicks.
      .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "dot(normalize(vNormal), normalize(vViewPosition)) < -.22 ? - 1.0 : 1.0"))
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        float near1 = 1. - smoothstep(.09, .26, max(length(dFdx(vObj)),length(dFdy(vObj))) / uTile);
        normal = normalize(normal + (mat3(viewMatrix) * gWeave) * uRelief * gClothMix * mix(.75, 2.1, near1));
        vec3 sewV = mat3(viewMatrix) * gSew; normal = normalize(normal - (sewV - normal * dot(sewV, normal)) * mix(.45, 1., gClothMix));
        normal = bump(-vViewPosition, normal, vec2(dFdx(gHeight), dFdy(gHeight)), faceDirection);`)
      .replace("#include <opaque_fragment>", `
        #ifdef CANVAS_BAG
          // A broad bounce card softens the shade on pale canvas.
          float fill = smoothstep(.24,.49,diffuseColor.g);
          // Retain the weave in the brightest folds of the unbleached face.
          vec3 bounce = .712*outgoingLight+.292*diffuseColor.rgb;
          float vert = smoothstep(2.,16.,vObj.y);
          float flank = smoothstep(1.1,7.,vObj.x*sign(vObj.z));
          bounce *= mix(vec3(.99,.968,.973),vec3(.906,.921,.977),flank);
          float web = float(abs(vData.g*255.-64.)<.5);
          bounce *= mix(vec3(1.),vec3(.998,.976,.976),web);
          float upper = smoothstep(19.,22.75,vObj.y);
          bounce *= .954+.056*vert+.013*(1.-web)-.149*upper*web;
          bounce *= 1.+.018*clamp(vObj.x*sign(vObj.z)/4.55,-1.,1.);
          bounce = min(bounce,vec3(.918))+.082*(1.-exp(-max(bounce-.918,vec3(0.))/.105));
          outgoingLight = mix(outgoingLight,bounce,fill);
        #endif
        #ifdef TRACK_JACKET
          // Broad reflected fill softens the deepest compression folds.
          // Keep black nylon black at the crest of the shoulder.
          float dye = 1.-smoothstep(.03,.15,diffuseColor.g);
          float bounce = smoothstep(.16,.83,vData.r);
          outgoingLight = mix(outgoingLight, .78*outgoingLight+.19*diffuseColor.rgb*bounce, dye);
        #endif
        #ifdef STAND_COLLAR
          // The cotton thermal reflects light back into the neck.
          float inside = float(abs(vData.g*255.-70.)<.5);
          outgoingLight = mix(outgoingLight,.60*outgoingLight+.183*diffuseColor.rgb,inside);
          float fold = float(abs(vData.g*255.-52.)<.5);
          outgoingLight *= 1.-.46*fold*(1.-smoothstep(.125,.64,vData.r));
        #endif
        #ifdef LINED_CANVAS
          float lining = float(abs(vData.g*255.-72.)<.5 || abs(vData.g*255.-74.)<.5);
          float khaki = smoothstep(.17,.37,diffuseColor.g);
          float sideFill = .041*clamp(vObj.x/12.,-.8,1.)-.041*clamp((vObj.y-10.)/15.,-.7,1.);
          sideFill += float(abs(vData.g*255.-32.)<.5)*(.068-.022*clamp(vObj.x/8.,-1.,1.));
          sideFill+=.086*float(abs(vData.g*255.-12.)<.5);
          float flank = 1.-smoothstep(.18,.76,vData.r);
          float castShade = (1.-.365*flank)*(.647+.353*smoothstep(.12,.69,vData.r));
          vec3 bounce = diffuseColor.rgb*(.467+.133*khaki+sideFill)*castShade;
          float innerFace = float(!gl_FrontFacing && (abs(vData.g*255.-12.)<.5 || vData.g<.001 || abs(vData.g*255.-32.)<.5));
          outgoingLight = mix(.765*outgoingLight+bounce*.969*(1.-.9*innerFace), outgoingLight,lining);
        #endif
        #if defined(PREVIEW_NEW) && defined(TWILL_CAP)
          float twillFace = float(abs(vData.g*255.)<.5);
          float peakTip = float(abs(vData.g*255.-44.)<.5)*smoothstep(4.,5.7,vObj.z);
          outgoingLight = .935*outgoingLight+(.133+.042*twillFace)*diffuseColor.rgb;
          outgoingLight += .0065*peakTip*smoothstep(-.52,.32,normal.y);
          outgoingLight *= 1.-.22*(1.-smoothstep(.04,.22,vPrint.y))*twillFace;
        #endif
        #ifdef RIB_KNIT
          // Less light reaches the underside of the folded rim. Continue
          // the falloff up the inside wall when looking into the crown.
          float view = dot(normalize(vNormal), normalize(vViewPosition));
          float lining = 1.-smoothstep(-.46,-.04,view);
          float returnShade = 1.-smoothstep(.23,1.82,vLoop.z);
          outgoingLight *= 1.-.78*max(returnShade,lining*smoothstep(.16,2.8,vObj.y));
        #endif
        // Keep the yarn visible in sunlit rolls without changing artwork.
        vec3 excess = max(outgoingLight-.77,vec3(0.));
        vec3 rolloff = min(outgoingLight,vec3(.77))+.23*(1.-exp(-excess/.23));
        outgoingLight = mix(rolloff, outgoingLight, gInk);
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

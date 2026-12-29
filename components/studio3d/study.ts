// The images stay in their original colour space. Coordinates and coverage
// belong to the cloth vertices and are independent of the orbit camera.
import * as THREE from "three";
import frames from "../../scripts/studio-captures.json";
import type { Studio3DStyle } from "@/lib/studio3d";

type Capture = { code: string; hex: string; side?: string; mid: number; sideMid?: number };
export function capture(s: Studio3DStyle): Capture | undefined {
  const name = s.model.split("/").pop()!.split(".")[0];
  return (frames as Record<string, Capture>)[name];
}
export function captureUrls(s: Studio3DStyle) {
  const shot = capture(s);
  if (!shot) return [];
  return [shot.code, shot.side].filter(Boolean).map(name => "/studio3d/captures/" + name + ".png");
}
export function captureUniforms(s: Studio3DStyle, photo?: THREE.Texture, profile?: THREE.Texture) {
  const shot = capture(s);
  for (const map of [photo, profile]) {
    if (!map) continue;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.NoColorSpace;
    map.anisotropy = 8;
  }
  return {
    uPhoto: { value: photo }, uProfile: { value: profile },
    uCaptureColor: { value: new THREE.Color(shot?.hex ?? "#ffffff").convertLinearToSRGB() },
    uMid: { value: new THREE.Vector2(shot?.mid ?? 128, shot?.sideMid ?? 128).divideScalar(255) },
  };
}

export const studyVaryings = /* glsl */ `
#ifdef USE_PHOTO
  centroid varying vec3 vPhoto;
  #ifdef USE_PROFILE
    centroid varying vec3 vProfile;
    centroid varying vec4 vAngle;
  #endif
#endif
`;
export const studyFragment = /* glsl */ `
#ifdef USE_PHOTO
  uniform sampler2D uPhoto;
  uniform vec3 uCaptureColor;
  uniform vec2 uMid;
  #ifdef USE_PROFILE
    uniform sampler2D uProfile;
  #endif
  const vec3 luminanceWeights = vec3(.26, .63, .11);
  vec4 studyCloth(sampler2D shot, vec3 atlas, float mid, vec3 dye) {
    vec4 sampleRGB = texture2D(shot, atlas.xy, -.38);
    float y = dot(sampleRGB.rgb, luminanceWeights);
    float coverage = atlas.z * smoothstep(.43,.93,sampleRGB.a);
    #ifdef STAND_COLLAR
      coverage *= 1.-smoothstep(.42,.63,y);
    #endif
    // Keep the original hue on its sample swatch. Other dyes carry
    // the same stitch and fold contrast with softer white highlights.
    float dyeL = dot(dye,luminanceWeights);
    float contrast = mix(.94,.62,smoothstep(.27,.88,dyeL));
    float shade = pow(clamp(y/mid,.15,2.25),contrast);
    float high = max(0.,shade-1.);
    float roll = 1.+high*mix(.92,2.6,smoothstep(.24,.85,dyeL));
    float compressed = min(shade,1.)+high/roll;
    vec3 retinted = dye*compressed;
    retinted = mix(retinted,vec3(dyeL*compressed),min(.16,high*.19));
    vec3 target = mix(sampleRGB.rgb,retinted,smoothstep(.004,.09,length(dye-uCaptureColor)));
    return vec4(target,coverage);
  }
  vec3 dress(vec3 light, vec3 albedo, float ink, float panel, vec3 pos) {
    vec3 dye = sRGBTransferOETF(vec4(albedo,1.)).rgb;
    vec3 lit = sRGBTransferOETF(vec4(max(light,vec3(0.)),1.)).rgb;
    float original = 1.-smoothstep(.004,.09,length(dye-uCaptureColor));
    // Each vertex carries its registered position on the posed garment.
    // At grazing incidence use the calibrated side panel and the local
    // fabric response. Keep the photographic lighting on the front face.
    float forward = smoothstep(.42,.998,viewMatrix[2].z);
    float frontal = smoothstep(.882,.996,viewMatrix[2].z);
    #ifdef WORK_JACKET
      // The raised collar hides the lining and placket in the source view.
      // Preserve the baked occlusion there even a few degrees off axis.
      float neckline = smoothstep(19.5,21.5,pos.y)*(1.-smoothstep(4.5,5.5,abs(pos.x)));
      frontal *= 1.-neckline;
    #endif
    vec4 a = studyCloth(uPhoto,vec3(vPhoto.xy,mix(vPhoto.z,1.,frontal)),uMid.x,dye);
    // Exposed returns have their own materials. In particular, the neck
    // visible through a crew neck opening is the reverse of its back.
    float rear = 1.-smoothstep(-.86,.15,pos.z);
    float edge = 1.-frontal;
    #if defined(BOX_TEE) || defined(VINTAGE_CUT)
      float nape = smoothstep(.687,.752,vPhoto.y)*(1.-smoothstep(.116,.155,abs(vPhoto.x-.5)));
      a.a *= 1.-nape*rear*edge;
      if(!gl_FrontFacing && panel>31.5) a.a *= frontal;
    #elif defined(STAND_COLLAR)
      if(panel>69.5) a.a *= frontal*frontal;
      if(panel<.5) a.a *= 1.-rear*edge*(1.-smoothstep(.203,.286,vPhoto.y));
      if(abs(panel-32.)<.5) a.a *= 1.-smoothstep(.62,.70,vPhoto.y)*rear*edge;
    #elif defined(BRUSHED_FLEECE)
      if(panel>69.5) a.a *= frontal;
    #elif defined(LINED_CANVAS)
      if(panel>71.5 || abs(panel-44.)<.5) a.a *= frontal;
      if(panel<.5) {
        float cords = smoothstep(.467,.494,vPhoto.y)*(1.-smoothstep(.059,.074,abs(vPhoto.x-.5)));
        a.a *= 1.-cords*edge;
      }
    #endif
    #ifdef USE_PROFILE
      vec4 b = studyCloth(uProfile,vProfile,uMid.y,dye);
      // The two source exposures differ slightly, particularly on navy.
      b.rgb *= mix(1.,clamp(uMid.x/uMid.y,.86,1.23),.73*original);
      b.a *= 1.-frontal;
      float total = a.a+b.a;
      a.rgb = (a.rgb*a.a+b.rgb*b.a)/max(.001,total);
      a.a = min(1.,total);
    #endif
    float power = mix(.80,.986,forward);
    #ifdef TRACK_JACKET
      power = mix(.54,.978,forward);
      a.rgb -= .57*(1.-forward)*max(a.rgb-1.21*dye,vec3(0.));
    #elif defined(VINTAGE_CUT)
      lit *= mix(vec3(1.),vec3(.97,.9,.84),original*(1.-ink));
    #elif defined(STAND_COLLAR)
      lit *= mix(vec3(1.),vec3(.99,.94,.91),original*(1.-ink));
    #endif
    #ifdef USE_PROFILE
      // A second exposure registered independently in depth. At the
      // grazing edge, keep front and side information on different
      // physical layers. Use the measured fabric between views.
      float cosA=vAngle.w;
      vec3 lens=vec3(-sqrt(max(0.,1.-cosA*cosA)),0.,cosA);
      float cosine=dot(lens,vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z));
      float incidence=smoothstep(.802,.998,cosine);
      float direct=smoothstep(.975,.999,cosine);
      #ifdef WORK_JACKET
        direct *= 1.-neckline;
      #endif
      vec4 angleStudy=studyCloth(uProfile,vec3(vAngle.xy,mix(vAngle.z,1.,direct)),uMid.y,dye);
      float wOther=incidence*angleStudy.a;
      float sum=a.a*(1.-wOther)+wOther;
      a.rgb=(a.rgb*a.a*(1.-wOther)+angleStudy.rgb*wOther)/max(.0001,sum);
      a.a=sum;
      forward=max(forward,incidence);
      power=mix(power,.959,incidence);
    #endif
    #ifdef WORK_JACKET
      // These pieces have their own material and remain visible through
      // the neck. Neither camera can project the outer collar onto them.
      bool inside = panel==96. || panel==92. || (panel==112. && pos.y>24.);
      if (inside) a.a = 0.;
      if (panel==64.) a.a *= smoothstep(-.25,1.65,pos.z);
      // Let the brass slider cast onto the tape without a second printed pull.
      float slider = smoothstep(20.25,21.6,pos.y)*(1.-smoothstep(.9,1.32,abs(pos.x)));
      if (panel!=64. && pos.z>0.) a.a *= 1.-slider;
    #endif
    #ifdef TRACK_JACKET
      // The studio photos have a hard reflection across the front and
      // sleeves. Use the same diffuse nylon as the back for the broad
      // light, retaining the shadow detail where the fabric gathers.
      float face = smoothstep(-.42,.32,viewMatrix[2].z);
      float arm = float(panel == 8.);
      float hem = float(panel == 12. || panel == 32.);
      float crease = 1.-smoothstep(.67,1.19,dot(a.rgb,luminanceWeights)/max(.04,dot(dye,luminanceWeights)));
      float relief = .13+.115*arm+.13*hem+.07*crease;
      power = mix(power,relief,face);
      a.rgb -= .72*face*max(a.rgb-1.13*dye,vec3(0.));
    #endif
    // Keep the light moving over the garment as it turns. Work in
    // display space for the photographs and return scene-linear colour.
    float exposure = dot(lit,luminanceWeights)/max(.04,dot(dye,luminanceWeights));
    vec3 cloth = a.rgb * mix(clamp(.71+.29*exposure,.66,1.14),clamp(.978+.022*exposure,.965,1.025),forward);
    // Fold any remaining high values smoothly into the display range.
    vec3 over = max(vec3(0.),cloth-.91);
    cloth = min(cloth,vec3(.91))+.09*(1.-exp(-over/.09));
    return sRGBTransferEOTF(vec4(mix(lit,cloth,power*a.a*(1.-ink)),1.)).rgb;
  }
#endif
`;

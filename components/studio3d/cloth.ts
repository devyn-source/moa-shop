// Register all three samples to the same yarn, right down to the
// crossing order of warp and weft. A wide panel must have neither a
// visible repeat in the dye nor discontinuities in the knitted loops.
export const clothSample = /* glsl */ `
#ifdef PANEL_GRAIN
vec2 registerAt(vec2 point) {
  #if defined(BOX_TEE)
    const vec2 gauge = vec2(32.,44.);
  #elif defined(BRUSHED_FLEECE) || defined(STAND_COLLAR)
    const vec2 gauge = vec2(28.,36.);
  #elif defined(WORK_JACKET)
    const vec2 gauge = vec2(20.,20.); // one pick over two ends
  #elif defined(TRACK_JACKET)
    const vec2 gauge = vec2(54.,52.);
  #else
    const vec2 gauge = vec2(23.,21.);
  #endif
  vec3 p = fract(point.xyx*vec3(.11371,.17289,.14321));
  p += dot(p,p.zxy+31.18);
  vec2 q = fract((p.xx+p.yz)*p.zy);
  return floor(q*gauge)/gauge;
}

vec4 clothAt(vec2 uv,vec2 dx,vec2 dy) {
  // Triangular cells in fabric space. Differentiate the original
  // chart once, before moving it into a neighbouring repeat.
  vec2 cell = mat2(1.046,-.224,-.311,1.143)*uv*1.41;
  vec2 whole = floor(cell),f = fract(cell);
  float halfCell = step(1.,f.x+f.y);
  vec2 corner = whole+halfCell;
  vec2 left = whole+vec2(1.,0.);
  vec2 right = whole+vec2(0.,1.);
  vec2 w = mix(f,1.-f.yx,halfCell);
  vec3 blend = vec3(1.-w.x-w.y,w);
  blend = blend*blend;
  blend /= dot(blend,vec3(1.));
  vec4 a = textureGrad(uFabric,uv+registerAt(corner),dx,dy);
  vec4 b = textureGrad(uFabric,uv+registerAt(left),dx,dy);
  vec4 c = textureGrad(uFabric,uv+registerAt(right),dx,dy);
  vec4 detail = a*blend.x+b*blend.y+c*blend.z;
  // Restore the variance lost by averaging the dye. The relief of
  // the registered loops is coherent, so leave their slopes alone.
  detail.a = .502+(detail.a-.502)*inversesqrt(dot(blend,blend));
  return detail;
}
#endif
`;

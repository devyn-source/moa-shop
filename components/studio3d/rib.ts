// The rib texture covers eight needles by twenty-one courses. Keep
// each frequency filtered in screen space as the cuff turns in profile.
export const rib = /* glsl */ `
#if defined(BRUSHED_FLEECE) || defined(LINED_CANVAS) || defined(STAND_COLLAR)
float ribLoops(float mask, float wale, float course, float relief, float pinch) {
  vec2 along = vec2(dFdx(wale), dFdy(wale));
  vec2 rise = vec2(dFdx(course), dFdy(course));
  float width = length(along);
  float one = mask * (1. - smoothstep(.301, .559, width));
  float two = mask * (1. - smoothstep(.139, .277, width));
  vec2 sampleAt = vec2(wale / 8., course / 21.);
  vec2 dx = .949 * dFdx(sampleAt), dy = .949 * dFdy(sampleAt);
  if (mask < .001) return 0.;
  vec4 loop = textureGrad(uDetail, sampleAt, dx, dy) - vec4(.497, .511, .521, .510);
  float a = 6.2831853 * wale;
  float roll = one * cos(a) - .24 * two * cos(2. * a);
  float twist = 1. + .188 * pinch;
  gWeave *= 1. - .691 * mask;
  gSlope -= relief * twist * (along * (.66 * one * sin(a) - .33 * two * sin(2.*a) + mask * 1.27 * loop.x)
    + rise * mask * .613 * loop.y);
  return twist * (.737 * roll + mask * (1.73 * loop.z + 1.28 * loop.a));
}
#endif
`;

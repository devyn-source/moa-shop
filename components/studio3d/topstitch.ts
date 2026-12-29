// Thread geometry below a pixel at normal viewing distances. Distances
// here, like the mesh, are in inches. Integrate across the actual screen
// footprint of each stitch, even when the cloth turns away from camera.
export const topstitch = /* glsl */ `
float strandProfile(float x, float blur, float radius) {
  float variance = radius*radius + .181*blur*blur;
  return exp(-x*x/variance) * (radius*inversesqrt(variance));
}

// Local coordinates along a seam and across it. Return dye, relief
// and the wider highlight from a shallow twist of exposed thread.
vec3 sewnRow(float along, float across, float spi, float variation) {
  float u = along*spi;
  float span = length(vec2(dFdx(u),dFdy(u)));
  float texel = length(vec2(dFdx(across),dFdy(across)));
  float endFade = 1.-smoothstep(.27,.93,span);
  float slack = .058*sin(.513*u+variation)+.031*sin(1.81*u)+variation*.068;
  float t = fract(u+slack)-.5;
  float skew = .0038*sin(1.32*u+variation) + .0043*variation;
  float d = across + skew + .0049*t*endFade;
  float ridge = strandProfile(d,texel,.0108);
  float drag = strandProfile(d,texel,.0285);
  float trough = strandProfile(d,texel,.053);
  float bore = strandProfile(d,texel,.0181);
  float pin = mix(.172,exp(-39.*pow(.5-abs(t),2.)),endFade);
  float fill = mix(.781,1.-smoothstep(.23,.498,abs(t)),endFade);
  float spin = (along + .69*d)*34.;
  float twist = (1.-smoothstep(.271,.57,span*34./spi))*cos(6.283185*spin);
  float yarn = ridge*fill*(1.+.21*twist+.11*variation);
  float troughLight = .75+.24*variation;
  float dye = 1.21*yarn-.53*drag-.47*pin*bore-.117*troughLight*trough;
  float height = .0115*yarn-.0065*pin*bore-.0136*drag-.0054*troughLight*trough;
  return vec3(dye,height,.021*yarn);
}
`;

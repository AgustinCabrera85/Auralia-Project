export const CRISOL_LAKE = { x: 56, z: -4604, level: 1300, refuge: { x: 2, z: -4412 } } as const;

// Recent basalt above the melt line and a short band of reflected orange light.
// The summit height and footprint keep this out of the cave and the outer slopes.
export const CRISOL_BANK_GLSL = `
float crisolBank(vec3 worldPos) {
  vec2 p=worldPos.xz-vec2(${CRISOL_LAKE.x}.0,${CRISOL_LAKE.z}.0);
  float area=dot(p-vec2(16.,16.),p-vec2(16.,16.));
  float altitude=worldPos.y-${CRISOL_LAKE.level}.0;
  return (1.-smoothstep(27500.,41000.,area))*(1.-smoothstep(9.,43.,altitude));
}
vec3 crisolBankLight(vec3 lit, float bank, vec3 worldPos) {
  float above=max(0., worldPos.y-${CRISOL_LAKE.level}.0);
  return lit*(1.-.28*bank) + vec3(.094,.026,.008)*bank*(1.-smoothstep(0.,25.,above));
}`;

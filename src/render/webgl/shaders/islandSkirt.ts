/**
 * WebGL2 / GLSL Shader for the floating estate diorama earth skirt along the two front edges.
 */

export const ISLAND_SKIRT_VERT = /* glsl */ `
precision highp float;

attribute vec2 aPosition;
attribute vec2 aUv;
attribute float aSide;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

varying vec2 vUv;
varying float vSide;

void main() {
  vUv = aUv;
  vSide = aSide;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

export const ISLAND_SKIRT_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying float vSide;

uniform vec3 uBiomeGrass;
uniform vec3 uBiomeDirt;

void main() {
  // Top turf overhang lip (v = 0..0.18) -> warm rich soil strata -> deep umber earth base
  vec3 turfLip = uBiomeGrass * 0.78;
  vec3 upperSoil = mix(uBiomeDirt * 0.76, vec3(0.53, 0.40, 0.28), 0.45);
  vec3 deepSoil = mix(uBiomeDirt * 0.52, vec3(0.35, 0.26, 0.18), 0.55);

  float lipMix = smoothstep(0.10, 0.22, vUv.y);
  float strataWave = sin(vUv.x * 2.6 + vUv.y * 9.0) * 0.04;
  float depthMix = smoothstep(0.24, 0.92, vUv.y + strataWave);

  vec3 col = mix(turfLip, mix(upperSoil, deepSoil, depthMix), lipMix);
  // Subtle left/right sunlit shading to match upper-left sun
  col *= mix(0.84, 1.02, vSide);

  // Delicate sepia contour along bottom rim
  float bottomInk = smoothstep(0.90, 0.98, vUv.y);
  col = mix(col, vec3(0.25, 0.20, 0.15), bottomInk * 0.48);

  gl_FragColor = vec4(col, 1.0);
}
`;

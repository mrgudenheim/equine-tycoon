/**
 * WebGL2 / GLSL Coat-Genetics Mask Shader for Frame-by-Frame Illustrated Horse Sprite Sheets.
 *
 * Channel-packed mask contract (entities_horses_mask.webp):
 *   R = Coat body shading zone -> remapped via 3-stop sunlit/mid/shadow ramp from baseCoat
 *   G = Mane, tail & lower-leg points zone -> remapped to maneColor / pointsColor
 *   B = White markings zone -> blazes, socks & feathered stockings
 *   A = Sepia ink (#403226) preservation -> keeps hand-inked equine anatomy razor sharp
 *
 * Supports all 13 breeds & genetic coat modifiers (dapples, pinto tobiano patches,
 * Appaloosa Blanket/Leopard spots, dun dorsal stripe, socks & facial blazes).
 */

export const HORSE_COAT_VERT = /* glsl */ `
precision highp float;

attribute vec2 aPosition;
attribute vec2 aUv;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

varying vec2 vUv;

void main() {
  vUv = aUv;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

export const HORSE_COAT_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uAlbedo;
uniform sampler2D uMask;

uniform vec3 uCoatBase;
uniform vec3 uManeColor;
uniform vec3 uMarkingColor;
uniform float uPatternMode; // 0=solid, 1=dapple, 2=pinto, 3=appaloosa_blanket, 4=appaloosa_leopard, 5=dun_stripe
uniform float uHasSocks;
uniform float uHasBlaze;
uniform float uSeed;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec4 base = texture2D(uAlbedo, vUv);
  if (base.a < 0.02) discard;

  vec4 mask = texture2D(uMask, vUv);
  float coatZone = mask.r;
  float maneZone = mask.g;
  float whiteZone = mask.b;
  float inkPreserve = smoothstep(0.28, 0.85, mask.a);

  // Extract neutral watercolor shading luminance from base plate (centered around 0.72)
  float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
  float shade = clamp(luma / 0.74, 0.45, 1.24);

  // 3-stop painterly coat shading (warm sunlit highlight, rich base mid, cool umber shadow)
  vec3 coatLit = mix(uCoatBase * 1.18, vec3(1.0, 0.98, 0.93), 0.14);
  vec3 coatDark = uCoatBase * vec3(0.58, 0.54, 0.52);
  vec3 coatCol = shade >= 1.0
    ? mix(uCoatBase, coatLit, clamp((shade - 1.0) * 2.8, 0.0, 1.0))
    : mix(coatDark, uCoatBase, clamp((shade - 0.45) / 0.55, 0.0, 1.0));

  // Coat genetics pattern overlays locked to local sprite body space
  if (coatZone > 0.2) {
    if (uPatternMode > 0.5 && uPatternMode < 1.5) {
      // Dapple grey / dapple bay rings
      vec2 gp = vUv * vec2(18.0, 14.0) + vec2(uSeed * 3.1, uSeed * 1.7);
      float ring = sin(gp.x * 3.14) * cos(gp.y * 3.14);
      float dapple = smoothstep(0.35, 0.85, abs(ring));
      coatCol = mix(coatCol * 0.86, coatCol * 1.12, dapple * 0.55);
    } else if (uPatternMode >= 1.5 && uPatternMode < 2.5) {
      // Pinto / Tobiano organic patches
      float patchVal = sin(vUv.x * 9.0 + uSeed * 4.0) * cos(vUv.y * 7.5 - uSeed * 2.5);
      float patchMask = smoothstep(0.12, 0.28, patchVal);
      coatCol = mix(coatCol, uMarkingColor * shade * 0.96, patchMask * 0.92);
    } else if (uPatternMode >= 2.5 && uPatternMode < 4.5) {
      // Appaloosa Blanket (3) or Leopard (4) spots
      float blanketArea = uPatternMode > 3.5 ? 1.0 : smoothstep(0.38, 0.52, 1.0 - vUv.x) * smoothstep(0.20, 0.72, 1.0 - vUv.y);
      vec2 cell = floor(vUv * 24.0 + uSeed * 5.0);
      vec2 f = fract(vUv * 24.0 + uSeed * 5.0) - 0.5;
      float r = length(f) + (hash21(cell) - 0.5) * 0.18;
      float spot = 1.0 - smoothstep(0.14, 0.22, r);
      vec3 blanketWhite = uMarkingColor * shade * 0.96;
      vec3 spotted = mix(blanketWhite, uCoatBase * 0.65, spot * 0.92);
      coatCol = mix(coatCol, spotted, blanketArea * 0.90);
    } else if (uPatternMode >= 4.5) {
      // Primitive Dun dorsal stripe along topline
      float spine = smoothstep(0.28, 0.20, vUv.y) * smoothstep(0.12, 0.20, vUv.y);
      coatCol = mix(coatCol, uManeColor * 0.75, spine * 0.72);
    }
  }

  // Mane, tail & dark points
  vec3 maneCol = uManeColor * clamp(0.65 + luma * 0.85, 0.55, 1.25);

  vec3 col = base.rgb;
  col = mix(col, coatCol, coatZone * (1.0 - inkPreserve * 0.88));
  col = mix(col, maneCol, maneZone * (1.0 - inkPreserve * 0.82));

  // Optional socks on lower legs & facial blaze
  if (uHasSocks > 0.5 && vUv.y > 0.76 && coatZone > 0.2) {
    col = mix(col, uMarkingColor * clamp(shade, 0.78, 1.05), smoothstep(0.76, 0.82, vUv.y) * 0.86 * (1.0 - inkPreserve * 0.85));
  }
  if (whiteZone > 0.2 && uHasBlaze > 0.5) {
    col = mix(col, uMarkingColor * clamp(shade, 0.85, 1.04), whiteZone * 0.92 * (1.0 - inkPreserve * 0.85));
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}
`;

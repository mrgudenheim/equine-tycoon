/**
 * WebGL2 / GLSL Shaders for Biome, Blossom & Snow Tint Masking + GPU Vertex Wind Sway.
 *
 * Channel-packed mask contract (*_mask.webp):
 *   R = Primary tintable foliage / moss zone -> shifts toward biome canopy ramp
 *   G = Accent / blossom crown zone -> Sakura pink blossoms, Autumn crimson-gold tips
 *   B = Top-facing snow accumulation zone -> driven by uSnowAmount (0..1)
 *   A = Sepia ink (#403226) preservation -> keeps hand-inked contours crisp & un-muddied
 */

export const BIOME_TINT_VERT = /* glsl */ `
precision highp float;

attribute vec2 aPosition;
attribute vec2 aUv;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

uniform float uTime;
uniform float uWindStrength;
uniform float uWindPhase;

varying vec2 vUv;

void main() {
  vUv = aUv;
  // GPU vertex wind sway: anchored at base (vUv.y == 1.0), swaying gently at crown (vUv.y == 0.0)
  float swayMask = clamp(1.0 - aUv.y, 0.0, 1.0);
  float sway = sin(uTime * 1.9 + uWindPhase) * uWindStrength * swayMask * swayMask;
  vec2 pos = aPosition + vec2(sway, 0.0);
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(pos, 1.0)).xy, 0.0, 1.0);
}
`;

export const BIOME_TINT_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uAlbedo;
uniform sampler2D uMask;

uniform vec3 uFoliageTint;
uniform vec3 uAccentTint;
uniform float uAccentMix;
uniform float uSnowAmount;

void main() {
  vec4 base = texture2D(uAlbedo, vUv);
  if (base.a < 0.02) discard;

  vec4 mask = texture2D(uMask, vUv);
  float foliageZone = mask.r;
  float accentZone = mask.g;
  float snowZone = mask.b;
  float inkPreserve = smoothstep(0.25, 0.85, mask.a);

  // Neutral sunlit meadow-green reference (#7ea852) so uFoliageTint shifts smoothly across 10 biomes
  vec3 col = base.rgb;
  vec3 tintedFoliage = col * uFoliageTint;
  col = mix(col, tintedFoliage, foliageZone * (1.0 - inkPreserve * 0.85));

  // Biome crown accent (Sakura cherry blossoms, Autumn golden-crimson tips)
  if (uAccentMix > 0.01) {
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    vec3 blossomCol = uAccentTint * (0.68 + luma * 0.58);
    col = mix(col, blossomCol, accentZone * uAccentMix * (1.0 - inkPreserve * 0.82));
  }

  // Winter snow settling cleanly on top-facing crowns & roofs while preserving ink lines
  if (uSnowAmount > 0.01 && snowZone > 0.02) {
    vec3 snowCol = vec3(0.95, 0.97, 0.985);
    col = mix(col, snowCol, clamp(snowZone * uSnowAmount * 0.92, 0.0, 0.88) * (1.0 - inkPreserve * 0.72));
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}
`;

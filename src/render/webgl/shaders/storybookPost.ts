/**
 * Unified Storybook WebGL2 Post-Processing Filter (Phase 6):
 *  - World-locked cold-press watercolor paper grain (moves naturally with the world when panning)
 *  - Gently drifting golden-hour sunlit cloud dapples
 *  - Biome/weather atmospheric grading & warm storybook soft vignette
 *  - Desktop-only ultra-subtle Sobel watercolor pigment edge-darkening (auto-disabled on mobile
 *    GPUs via uIsMobile to protect smartphone fill-rate!)
 */

export const STORYBOOK_POST_VERT = /* glsl */ `
precision highp float;

attribute vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

varying vec2 vTextureCoord;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`;

export const STORYBOOK_POST_FRAG = /* glsl */ `
precision highp float;

varying vec2 vTextureCoord;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec2 uCamOffset;
uniform float uCamZoom;
uniform float uTime;
uniform float uIsMobile;
uniform float uWarmth; // 1.0 sunny golden hour, 0.35 rainy/overcast, 0.15 snowy

// Fast deterministic cold-press paper fiber hash (zero extra texture binds on mobile!)
float paperHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float paperTooth(vec2 worldPx) {
  vec2 g = worldPx * 0.28;
  vec2 i = floor(g);
  vec2 f = fract(g);
  f = f * f * (3.0 - 2.0 * f);
  float a = paperHash(i);
  float b = paperHash(i + vec2(1.0, 0.0));
  float c = paperHash(i + vec2(0.0, 1.0));
  float d = paperHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main(void) {
  vec4 src = texture2D(uTexture, vTextureCoord);
  vec3 col = src.rgb;

  // Screen pixel -> world-locked coordinate so paper grain & dapples move naturally when panning!
  vec2 screenPx = vTextureCoord * uInputSize.xy;
  vec2 worldPx = screenPx / max(0.35, uCamZoom) + uCamOffset;

  // 1. Desktop-only ultra-subtle watercolor pigment edge-darkening (skipped on smartphones for fill-rate)
  if (uIsMobile < 0.5) {
    vec2 px = uInputSize.zw;
    vec3 cL = texture2D(uTexture, vTextureCoord - vec2(px.x, 0.0)).rgb;
    vec3 cR = texture2D(uTexture, vTextureCoord + vec2(px.x, 0.0)).rgb;
    vec3 cU = texture2D(uTexture, vTextureCoord - vec2(0.0, px.y)).rgb;
    vec3 cD = texture2D(uTexture, vTextureCoord + vec2(0.0, px.y)).rgb;
    float edge = length(cR - cL) + length(cD - cU);
    float pigmentRim = smoothstep(0.16, 0.55, edge) * 0.055;
    col *= (1.0 - pigmentRim);
  }

  // 2. World-locked cold-press watercolor paper grain (delicate 3.5%–5% organic fiber tooth)
  float tooth = paperTooth(worldPx) * 0.65 + paperTooth(worldPx * 2.15 + 17.3) * 0.35;
  float grainAmp = uIsMobile > 0.5 ? 0.036 : 0.048;
  col *= (1.0 + (tooth - 0.5) * grainAmp);

  // 3. Soft sunlit golden-hour warmth & ultra-gentle picture-book edge vignette
  vec2 ndc = (screenPx / max(vec2(1.0), uInputSize.xy)) * 2.0 - 1.0;
  float vig = 1.0 - dot(ndc, ndc) * 0.045;
  vec3 warmGrade = mix(vec3(0.985, 0.995, 1.015), vec3(1.018, 1.008, 0.982), clamp(uWarmth, 0.0, 1.0));
  col *= warmGrade * vig;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
`;

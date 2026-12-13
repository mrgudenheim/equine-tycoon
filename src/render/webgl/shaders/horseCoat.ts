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

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float organicFbm(vec2 p) {
  float n1 = valueNoise(p);
  vec2 rp = vec2(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6);
  float n2 = valueNoise(rp);
  return n1 * 0.66 + n2 * 0.34;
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

  // Coat genetics pattern overlays locked to local sprite body space (organic, no box edges)
  if (coatZone > 0.2) {
    if (uPatternMode > 0.5 && uPatternMode < 1.5) {
      // Subtle organic dapple grey / dapple bay rings concentrated on croup & barrel
      vec2 gp = vec2(vUv.x * 15.5 - vUv.y * 4.2, vUv.x * 4.2 + vUv.y * 14.5) + vec2(uSeed * 4.3, -uSeed * 2.7);
      vec2 cell = floor(gp);
      vec2 f = fract(gp) - (0.2 + 0.6 * vec2(hash21(cell + uSeed), hash21(cell - uSeed * 1.7)));
      float d = length(f);
      float ring = smoothstep(0.18, 0.38, d) * (1.0 - smoothstep(0.42, 0.62, d));
      float torsoFocus = (1.0 - smoothstep(0.68, 0.86, vUv.x)) * (1.0 - smoothstep(0.64, 0.84, vUv.y));
      float cluster = (0.45 + 0.55 * organicFbm(vUv * 5.0 + uSeed * 2.1)) * torsoFocus;
      coatCol *= 0.94 + (1.0 - ring * cluster) * 0.11;
    } else if (uPatternMode >= 1.5 && uPatternMode < 2.5) {
      // Pinto / Tobiano sweeping domain-warped organic patches
      vec2 wp = vec2(vUv.x * 3.2 + uSeed * 5.7, vUv.y * 2.9 - uSeed * 3.4);
      vec2 warp = vec2(
        organicFbm(wp * 1.3 + vec2(4.1, -1.7)) - 0.5,
        organicFbm(wp * 1.3 + vec2(-2.9, 5.3)) - 0.5
      ) * 1.15;
      float headKeep = 1.0 - smoothstep(0.72, 0.88, vUv.x) * (1.0 - smoothstep(0.18, 0.54, vUv.y)) * 0.55;
      float patchMask = smoothstep(0.50, 0.57, organicFbm(wp + warp) * headKeep);
      coatCol = mix(coatCol, uMarkingColor * shade * 0.96, patchMask * 0.94);
    } else if (uPatternMode >= 2.5 && uPatternMode < 4.5) {
      // Appaloosa Blanket (3: organic croup dome) or Leopard (4: full body) spots
      float edgeWarp = (organicFbm(vUv * 7.0 + vec2(uSeed * 4.1, -uSeed * 2.9)) - 0.5) * 0.44;
      vec2 bDelta = (vUv - vec2(0.31, 0.42)) / vec2(0.27, 0.25);
      float blanketArea = uPatternMode > 3.5 ? 1.0 : (1.0 - smoothstep(0.76, 1.04, length(bDelta) + edgeWarp));
      vec2 sp = vec2(vUv.x * 16.5 - vUv.y * 3.5, vUv.x * 3.5 + vUv.y * 15.0) + uSeed * 5.1;
      vec2 cell = floor(sp);
      vec2 f = fract(sp) - (0.2 + 0.6 * vec2(hash21(cell + 1.3), hash21(cell + 7.9)));
      float ch = hash21(cell * 3.1 + uSeed);
      float rad = 0.17 + ch * 0.13;
      float spot = step(0.22, ch) * (1.0 - smoothstep(rad * 0.65, rad, length(f)));
      vec3 blanketWhite = uMarkingColor * shade * 0.96;
      vec3 spotted = mix(blanketWhite, uCoatBase * 0.56, spot);
      coatCol = mix(coatCol, spotted, blanketArea * 0.88);
    } else if (uPatternMode >= 4.5) {
      // Primitive Dun dorsal stripe hugging the croup & back silhouette rim
      float aboveAlpha = texture2D(uAlbedo, vUv - vec2(0.0, 0.045)).a;
      float rim = 1.0 - smoothstep(0.15, 0.65, aboveAlpha);
      float backFade = smoothstep(0.15, 0.26, vUv.x) * (1.0 - smoothstep(0.50, 0.62, vUv.x));
      coatCol = mix(coatCol, uManeColor * clamp(shade * 0.92, 0.55, 1.12), rim * backFade * 0.48);
    }
  }

  // Mane, tail & dark points
  vec3 maneCol = uManeColor * clamp(0.65 + luma * 0.85, 0.55, 1.25);

  vec3 col = base.rgb;
  col = mix(col, coatCol, coatZone * (1.0 - inkPreserve * 0.88));
  col = mix(col, maneCol, maneZone * (1.0 - inkPreserve * 0.82));

  // Optional socks on lower legs & facial blaze
  if (uHasSocks > 0.5 && vUv.y > 0.74 && coatZone > 0.2) {
    float sockLine = 0.77 + (organicFbm(vec2(vUv.x * 11.0 + uSeed * 3.3, 2.5)) - 0.5) * 0.045;
    col = mix(col, uMarkingColor * clamp(shade, 0.78, 1.05), smoothstep(sockLine, sockLine + 0.045, vUv.y) * 0.85 * (1.0 - inkPreserve * 0.85));
  }
  if (whiteZone > 0.2 && uHasBlaze > 0.5) {
    col = mix(col, uMarkingColor * clamp(shade, 0.85, 1.04), whiteZone * 0.92 * (1.0 - inkPreserve * 0.85));
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}
`;

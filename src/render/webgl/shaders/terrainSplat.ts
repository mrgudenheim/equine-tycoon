/**
 * WebGL2 / GLSL Shaders for Equine Tycoon's GPU Watercolor Terrain Splatting & Water Caustics.
 *
 * Mobile GPU Optimizations:
 *  - All 6+ illustrated ground textures + paper/brush noise live in a SINGLE packed atlas (uAtlas).
 *  - Fast-path detects homogeneous 2x2 neighborhoods (80%+ of screen) and performs only 1 atlas fetch.
 *  - Boundary pixels blend only the top 2 contributing surfaces using organic watercolor brush noise.
 *  - Smooth 4x sub-tile SDF texture (uWaterSdf) renders curved river/pond banks, directional caustics,
 *    and shoreline foam with zero per-tile CPU geometry.
 */

export const TERRAIN_SPLAT_VERT = /* glsl */ `
precision highp float;

attribute vec2 aPosition;
attribute vec2 aWorldPos;
attribute vec2 aSlopeAndElev;
attribute vec2 aSlopeGrad;
attribute float aCurvature;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

varying vec2 vWorldPos;
varying vec2 vIsoPos;
varying float vSlopeShade;
varying float vElev;
varying vec2 vSlopeGrad;
varying float vCurvature;

void main() {
  vWorldPos = aWorldPos;
  vIsoPos = aPosition;
  vSlopeShade = aSlopeAndElev.x;
  vElev = aSlopeAndElev.y;
  vSlopeGrad = aSlopeGrad;
  vCurvature = aCurvature;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

export const TERRAIN_SPLAT_FRAG = /* glsl */ `
precision highp float;

varying vec2 vWorldPos;
varying vec2 vIsoPos;
varying float vSlopeShade;
varying float vElev;
varying vec2 vSlopeGrad;
varying float vCurvature;

uniform sampler2D uAtlas;
uniform sampler2D uSurfaceMap;
uniform sampler2D uWaterSdf;

uniform float uMapSize;
uniform float uTime;
uniform float uSnowAmount;
uniform float uShowGrid;
uniform float uIsMobile;

uniform vec3 uBiomeGrass;
uniform vec3 uBiomeDirt;
uniform vec3 uBiomeWater;
uniform vec3 uCliffLeft;
uniform vec3 uCliffRight;
uniform vec2 uCamUpDir;

// Sample one slot (col 0..3, row 0..1) from the 4x2 packed terrain atlas with bleed-safe inset.
vec4 sampleSlot(float col, float row, vec2 tiledUv) {
  vec2 localUv = fract(tiledUv);
  // Inset by 0.6% so linear filtering never bleeds across neighboring atlas cells
  localUv = localUv * 0.988 + 0.006;
  vec2 atlasUv = vec2((col + localUv.x) * 0.25, (row + localUv.y) * 0.5);
  return texture2D(uAtlas, atlasUv);
}

// Sample Slot 7 (col 3, row 1): R=cold-press paper, G=watercolor cloud wash, B=brush edge noise
vec3 samplePaperNoise(vec2 uv) {
  return sampleSlot(3.0, 1.0, uv).rgb;
}

// Subtle directional shimmer whisper for steep rapids / waterfalls only.
// Flowing creek streamlines are drawn as crisp hand-inked Bézier strokes on top so bends never form rings/blobs.

// Evaluate an illustrated surface color for a given SurfaceType ID (0..11) at world tile coord wp.
vec3 evalSurfaceColor(float sid, vec2 wp, vec2 isoPos, vec4 tileMeta, vec3 noiseMed) {
  // Neutral meadow reference hex (#bdd178) so biome grass hex smoothly shifts any biome
  vec3 meadowRef = vec3(0.741, 0.820, 0.471);
  vec3 biomeShift = uBiomeGrass / max(meadowRef, vec3(0.15));

  // Camera-upright 1:1 world-locked UV (grass blades always point straight UP at all 4 rotations & on slopes!)
  vec2 uprightGrassUv = isoPos / 184.0;
  // Camera-aligned ground-plane UV (flat stones/pebbles lie naturally 2:1 on the ground with consistent top-left light)
  vec2 camDown = -uCamUpDir;
  vec2 camRight = vec2(-uCamUpDir.y, uCamUpDir.x);
  vec2 flatCamUv = vec2(dot(wp, camRight), dot(wp, camDown));

  if (sid < 0.5) {
    // 0: Meadow Grass — illustrated watercolor grass (always upright across all 4 camera rotations)
    vec3 col = sampleSlot(0.0, 0.0, uprightGrassUv).rgb;
    col = mix(col, col * biomeShift, 0.88);
    // Subtle lush multi-tile watercolor meadow wash
    col *= (0.94 + noiseMed.g * 0.12);
    // Grass height richness (tall grass slightly deeper warm emerald)
    float gh = tileMeta.g;
    col = mix(col * 1.03, col * vec3(0.91, 0.96, 0.88), smoothstep(0.35, 0.85, gh));
    // Grazing wear shifts slightly toward warm dry earth
    float wear = 1.0 - tileMeta.b;
    vec3 wornEarth = mix(uBiomeDirt, vec3(0.76, 0.68, 0.48), 0.35);
    col = mix(col, wornEarth, smoothstep(0.32, 0.92, wear) * 0.58);
    // Manure patches add warm dark olive-umber speckles
    float manure = tileMeta.a;
    if (manure > 0.15) {
      float speck = smoothstep(0.55, 0.75, noiseMed.b);
      col = mix(col, vec3(0.42, 0.33, 0.22), smoothstep(0.15, 0.85, manure) * speck * 0.42);
    }
    return col;
  } else if (sid < 1.5) {
    // 1: Interlocking Riverstone Cobblestone (flat on ground plane, consistent top-left light across rotations)
    vec3 col = sampleSlot(1.0, 0.0, flatCamUv * 0.48).rgb;
    col *= (0.96 + noiseMed.g * 0.08);
    return col;
  } else if (sid < 2.5) {
    // 2: Winding Dirt Bridle Trail
    vec3 col = sampleSlot(2.0, 0.0, flatCamUv * 0.30).rgb;
    vec3 trailTint = mix(vec3(1.0), uBiomeDirt / vec3(0.83, 0.70, 0.53), 0.38);
    col *= trailTint;
    return col;
  } else if (sid < 3.5) {
    // 3: Arena Sand (sunlit pale cream + subtle hoof-dragged warmth)
    vec3 col = sampleSlot(3.0, 0.0, flatCamUv * 0.34).rgb;
    float footing = tileMeta.b;
    col = mix(col * vec3(0.92, 0.88, 0.82), col, smoothstep(0.25, 0.9, footing));
    return col;
  } else if (sid < 4.5) {
    // 4: Pro Fiber-Sand Footing (silky pale warm ivory)
    vec3 col = sampleSlot(3.0, 0.0, flatCamUv * 0.38).rgb;
    col = mix(col, vec3(0.96, 0.93, 0.86), 0.28);
    return col;
  } else if (sid < 5.5) {
    // 5: Barn Oak Floor Planks (world-locked so boards stay aligned with barn walls)
    return sampleSlot(0.0, 1.0, wp * 0.52).rgb;
  } else if (sid < 6.5) {
    // 6: Limestone Gravel Footpath
    return sampleSlot(1.0, 1.0, flatCamUv * 0.42).rgb;
  } else if (sid < 7.5) {
    // 7: Packed Dirt Paddock
    vec3 col = sampleSlot(2.0, 0.0, flatCamUv * 0.34).rgb;
    vec3 dirtTint = mix(vec3(0.90, 0.82, 0.74), uBiomeDirt / vec3(0.83, 0.70, 0.53), 0.65);
    return col * dirtTint;
  } else if (sid < 8.5) {
    // 8: Derby Track Turf (manicured emerald turf, always upright across all 4 camera rotations)
    vec3 col = sampleSlot(2.0, 1.0, isoPos / 156.0).rgb;
    col = mix(col, col * biomeShift, 0.45);
    return col;
  } else if (sid < 9.5) {
    // 9: Derby Track Dirt (warm groomed terracotta-clay track)
    vec3 col = sampleSlot(2.0, 0.0, flatCamUv * 0.36).rgb;
    return col * vec3(0.95, 0.84, 0.72);
  } else {
    // 10 & 11: Water / Bridge riverbed underneath water layer
    vec3 bed = sampleSlot(3.0, 0.0, flatCamUv * 0.35).rgb;
    return mix(bed * vec3(0.84, 0.79, 0.68), uBiomeDirt * 0.9, 0.35);
  }
}

// How crisp vs organically feathered a surface's border should be
float surfaceCrispness(float sid) {
  // Barn floor & arena sand align crisply to walls/rails
  if (sid > 2.5 && sid < 5.5) return 0.82;
  // Race tracks keep neat curved margins
  if (sid > 7.5 && sid < 9.5) return 0.62;
  return 0.22;
}

void main() {
  vec2 mapUv = clamp(vWorldPos / uMapSize, vec2(0.0005), vec2(0.9995));
  vec3 noiseMed = samplePaperNoise(vWorldPos * 0.16);
  vec3 noiseBrush = samplePaperNoise(vWorldPos * 0.46);

  // Sample exact center tile metadata for mowing/grazing/footing
  vec2 centerTileUv = (floor(clamp(vWorldPos, vec2(0.0), vec2(uMapSize - 0.001))) + 0.5) / uMapSize;
  vec4 centerMeta = texture2D(uSurfaceMap, centerTileUv);
  float centerId = floor(centerMeta.r * 255.0 + 0.5);

  // Bilinear 2x2 tile neighborhood around (vWorldPos - 0.5) for seamless watercolor splatting
  vec2 p = vWorldPos - 0.5;
  vec2 base = floor(p);
  vec2 f = fract(p);

  vec2 uv00 = (clamp(base + vec2(0.0, 0.0), vec2(0.0), vec2(uMapSize - 1.0)) + 0.5) / uMapSize;
  vec2 uv10 = (clamp(base + vec2(1.0, 0.0), vec2(0.0), vec2(uMapSize - 1.0)) + 0.5) / uMapSize;
  vec2 uv01 = (clamp(base + vec2(0.0, 1.0), vec2(0.0), vec2(uMapSize - 1.0)) + 0.5) / uMapSize;
  vec2 uv11 = (clamp(base + vec2(1.0, 1.0), vec2(0.0), vec2(uMapSize - 1.0)) + 0.5) / uMapSize;

  vec4 meta00 = texture2D(uSurfaceMap, uv00);
  vec4 meta10 = texture2D(uSurfaceMap, uv10);
  vec4 meta01 = texture2D(uSurfaceMap, uv01);
  vec4 meta11 = texture2D(uSurfaceMap, uv11);

  float id00 = floor(meta00.r * 255.0 + 0.5);
  float id10 = floor(meta10.r * 255.0 + 0.5);
  float id01 = floor(meta01.r * 255.0 + 0.5);
  float id11 = floor(meta11.r * 255.0 + 0.5);

  // Smoothly blend grass metadata (.g height, .b grazingHealth, .a manure) across neighboring grass tiles
  // with organic watercolor brush wobble so browner grazed pasture grass blends seamlessly around fixtures!
  vec2 metaF = clamp(f + vec2(noiseBrush.b - 0.5, noiseBrush.g - 0.5) * 0.24, 0.0, 1.0);
  float mw00 = (1.0 - metaF.x) * (1.0 - metaF.y);
  float mw10 = metaF.x * (1.0 - metaF.y);
  float mw01 = (1.0 - metaF.x) * metaF.y;
  float mw11 = metaF.x * metaF.y;
  float gW00 = id00 < 0.5 ? mw00 : 0.0;
  float gW10 = id10 < 0.5 ? mw10 : 0.0;
  float gW01 = id01 < 0.5 ? mw01 : 0.0;
  float gW11 = id11 < 0.5 ? mw11 : 0.0;
  float gWTotal = gW00 + gW10 + gW01 + gW11;
  vec4 grassMeta = gWTotal > 0.001
    ? (meta00 * gW00 + meta10 * gW10 + meta01 * gW01 + meta11 * gW11) / gWTotal
    : centerMeta;

  // Treat water/bridge as riverbed in the terrain pass (water shader overlays cleanly via SDF)
  float m00 = id00 >= 9.5 ? 10.0 : id00;
  float m10 = id10 >= 9.5 ? 10.0 : id10;
  float m01 = id01 >= 9.5 ? 10.0 : id01;
  float m11 = id11 >= 9.5 ? 10.0 : id11;

  vec3 terrainCol;
  float edgeRim = 0.0;

  // FAST PATH (~80%+ of pixels): all 4 neighbors match -> only ONE atlas lookup!
  if (m00 == m10 && m00 == m01 && m00 == m11) {
    terrainCol = evalSurfaceColor(m00, vWorldPos, vIsoPos, m00 < 0.5 ? grassMeta : centerMeta, noiseMed);
  } else {
    // Organic watercolor brush-perturbed bilinear weights (eliminates diamond seams!)
    float maxCrisp = max(max(surfaceCrispness(m00), surfaceCrispness(m10)),
                         max(surfaceCrispness(m01), surfaceCrispness(m11)));
    float wobbleAmt = mix(0.28, 0.05, maxCrisp);
    vec2 wobble = vec2(noiseBrush.b - 0.5, noiseBrush.g - 0.5) * wobbleAmt;
    vec2 fb = clamp(f + wobble, 0.0, 1.0);
    // Sharpen slightly for painterly crisp watercolor wash borders
    vec2 fs = smoothstep(vec2(0.14), vec2(0.86), fb);

    float w00 = (1.0 - fs.x) * (1.0 - fs.y);
    float w10 = fs.x * (1.0 - fs.y);
    float w01 = (1.0 - fs.x) * fs.y;
    float w11 = fs.x * fs.y;

    // Accumulate top-2 distinct surface IDs for mobile-lean 2-sample blending
    float domA = m00;
    float weightA = w00;
    if (m10 == domA) weightA += w10;
    if (m01 == domA) weightA += w01;
    if (m11 == domA) weightA += w11;

    float domB = -1.0;
    float weightB = 0.0;
    if (m10 != domA) { domB = m10; weightB = w10; }
    else if (m01 != domA) { domB = m01; weightB = w01; }
    else if (m11 != domA) { domB = m11; weightB = w11; }

    if (domB >= 0.0) {
      if (m01 == domB && m10 != domA) weightB += w01;
      if (m11 == domB && (m10 != domA || m01 != domA)) weightB += w11;
    }

    // Check if a 3rd surface has higher weight than domB
    if (m01 != domA && m01 != domB && w01 > weightB) { domB = m01; weightB = w01; }
    if (m11 != domA && m11 != domB && w11 > weightB) { domB = m11; weightB = w11; }

    if (domB < 0.0 || weightB < 0.01) {
      terrainCol = evalSurfaceColor(domA, vWorldPos, vIsoPos, domA < 0.5 ? grassMeta : centerMeta, noiseMed);
    } else {
      float totalW = max(0.001, weightA + weightB);
      float t = clamp(weightB / totalW, 0.0, 1.0);
      // Brush-height bias creates realistic scalloped cobblestones & grass tufts at borders
      float brushMask = smoothstep(0.18, 0.82, t + (noiseBrush.b - 0.5) * mix(0.32, 0.06, maxCrisp));
      vec3 colA = evalSurfaceColor(domA, vWorldPos, vIsoPos, domA < 0.5 ? grassMeta : centerMeta, noiseMed);
      vec3 colB = evalSurfaceColor(domB, vWorldPos, vIsoPos, domB < 0.5 ? grassMeta : centerMeta, noiseMed);
      terrainCol = mix(colA, colB, brushMask);
      // Subtle watercolor pigment pooling right along the dry surface transition
      edgeRim = 4.0 * brushMask * (1.0 - brushMask) * (1.0 - maxCrisp * 0.6);
    }
  }

  // Subtle sepia watercolor pigment rim along organic terrain transitions
  terrainCol = mix(terrainCol, terrainCol * vec3(0.87, 0.84, 0.78), edgeRim * 0.24);

  // Sample smoothed water SDF, flow vectors, and smoothed cliff field
  vec4 sdfSample = texture2D(uWaterSdf, mapUv);
  float sdf = sdfSample.r; // 0.5 = shoreline, >0.5 inside water, <0.5 dry land
  vec2 flowDir = (sdfSample.gb - 0.5) * 2.0;
  float cliffMask = sdfSample.a;

  // Continuous slope steepness & organic watercolor brush-feathered rock exposure
  // Replaces blocky per-tile cliff rectangles so exposed rock naturally hugs curved hillsides
  float slopeMag = length(vSlopeGrad);
  float rockWobble = (noiseBrush.b - 0.5) * 0.36 + (noiseMed.g - 0.5) * 0.24;
  float continuousSteep = slopeMag * 0.82 + cliffMask * 0.52;
  float rockExposure =
    smoothstep(1.04, 1.58, continuousSteep + rockWobble) *
    smoothstep(0.06, 0.44, cliffMask + slopeMag * 0.35);

  // Steep dry terraced cliffs -> layered biome rock strata
  if (rockExposure > 0.01 && sdf < 0.49) {
    float strata = sin(vElev * 38.0 + noiseBrush.b * 3.2) * 0.5 + 0.5;
    vec3 rockBase = mix(uCliffRight, uCliffLeft, clamp(vSlopeShade * 0.6 + 0.55, 0.0, 1.0));
    vec3 rockCol = mix(rockBase * 0.86, rockBase * 1.08, strata);
    // Crisp sepia horizontal cliff-strata ink accent
    float inkCrack = smoothstep(0.88, 0.97, abs(sin(vElev * 24.0 + noiseMed.g * 2.0)));
    rockCol = mix(rockCol, vec3(0.25, 0.20, 0.15), inkCrack * 0.22);
    terrainCol = mix(terrainCol, rockCol, rockExposure);
    // Soft painterly watercolor pigment rim along the feathered grass-to-rock border
    float rockRim = 4.0 * rockExposure * (1.0 - rockExposure);
    terrainCol = mix(terrainCol, terrainCol * vec3(0.88, 0.85, 0.78), rockRim * 0.22);
  }

  // 1. Richer smooth watercolor directional slope shading + no-blind-spot slope contrast
  // Modulated by soft watercolor cloud noise so light-to-shadow transitions curve organically (never hard polygons)
  float softShade = clamp(
    vSlopeShade + (noiseMed.g - 0.5) * 0.10 * smoothstep(0.06, 0.45, abs(vSlopeShade)),
    -1.0,
    1.0
  );
  vec3 sunTint = softShade >= 0.0
    ? mix(vec3(1.0), vec3(1.22, 1.18, 1.03), softShade)
    : mix(vec3(1.0), vec3(0.58, 0.67, 0.67), -softShade);
  terrainCol *= sunTint;

  // Gentle ambient dip on sun-perpendicular slopes (where directional shade crosses zero) so no slope ever looks flat
  float perpSlope = smoothstep(0.14, 0.65, slopeMag) * (1.0 - smoothstep(0.10, 0.55, abs(softShade)));
  terrainCol *= mix(vec3(1.0), vec3(0.88, 0.91, 0.86), perpSlope * (1.0 - smoothstep(0.47, 0.51, sdf)));

  // 2. Smooth ridge-crest sunlit rim & valley-foot ambient crease shadow from Laplacian curvature
  float dryLandMask = 1.0 - smoothstep(0.47, 0.51, sdf);
  float softCurv = clamp(vCurvature + (noiseMed.g - 0.5) * 0.08 * smoothstep(0.08, 0.45, abs(vCurvature)), -1.0, 1.0);
  vec3 curvTint = softCurv >= 0.0
    ? mix(vec3(1.0), vec3(1.13, 1.11, 1.00), softCurv * 0.85 * dryLandMask)
    : mix(vec3(1.0), vec3(0.75, 0.81, 0.80), -softCurv * 0.92 * dryLandMask);
  terrainCol *= curvTint;

  // 2a. Delicate hand-drawn downhill grass-slope pen hachure wisps on sloped grassy hillsides
  if (slopeMag > 0.30 && centerId < 0.5 && rockExposure < 0.72 && sdf < 0.47) {
    vec2 downDir = vSlopeGrad / slopeMag;
    vec2 acrossDir = vec2(-downDir.y, downDir.x);
    float uAcross = dot(vWorldPos, acrossDir);
    float vDown = dot(vWorldPos, downDir);
    float colId = floor(uAcross * 5.4);
    float colF = fract(uAcross * 5.4);
    float jitter = fract(sin(colId * 12.9898) * 43758.5453);
    float rowF = fract(vDown * 2.4 + jitter);
    float strokeWidth = 1.0 - smoothstep(0.04, 0.14, abs(colF - 0.5));
    float strokeLen = smoothstep(0.16, 0.30, rowF) * (1.0 - smoothstep(0.56, 0.74, rowF));
    float organicMask = smoothstep(0.34, 0.74, noiseBrush.b * 0.78 + noiseMed.g * 0.28);
    float steepBoost = mix(0.22, 0.34, clamp((slopeMag - 0.35) * 0.75, 0.0, 1.0));
    float hachure = strokeWidth * strokeLen * organicMask * steepBoost * (1.0 - rockExposure);
    vec3 hachureCol = terrainCol * (softShade < 0.0 ? vec3(0.66, 0.70, 0.60) : vec3(0.76, 0.78, 0.64));
    terrainCol = mix(terrainCol, hachureCol, hachure);
  }

  // Winter snow cover on dry ground (paths & barn floors stay clearer than open meadow)
  if (uSnowAmount > 0.01 && sdf < 0.51) {
    float snowFactor = uSnowAmount * (0.72 + noiseMed.g * 0.28);
    if (centerId > 4.5 && centerId < 5.5) snowFactor = 0.0; // dry indoor barn floor
    else if (centerId > 0.5 && centerId < 2.5) snowFactor *= 0.42; // dusted paths
    vec3 snowCol = vec3(0.93, 0.95, 0.96) * (0.95 + noiseMed.r * 0.08);
    // Preserve smooth slope & curvature shading on snowdrifts too (sunlit cream crests vs cool lavender hollows)
    vec3 snowShade = softShade >= 0.0
      ? mix(vec3(1.0), vec3(1.08, 1.07, 1.02), softShade)
      : mix(vec3(1.0), vec3(0.70, 0.78, 0.89), -softShade);
    vec3 snowCurv = softCurv >= 0.0
      ? mix(vec3(1.0), vec3(1.06, 1.05, 1.01), softCurv * 0.8)
      : mix(vec3(1.0), vec3(0.82, 0.87, 0.94), -softCurv * 0.85);
    terrainCol = mix(terrainCol, snowCol * snowShade * snowCurv, clamp(snowFactor, 0.0, 0.86));
  }

  // 2b. Organic curved watercolor contour wisps driven by continuous elevation (zero polygon edges!)
  // Appears gently only on sloped ground, curving naturally around rounded hillsides.
  if (slopeMag > 0.24 && sdf < 0.475 && rockExposure < 0.75 && (centerId < 4.5 || centerId > 5.5)) {
    float organicElev = vElev * 12.0 + (noiseBrush.b - 0.5) * 0.16 + (noiseMed.g - 0.5) * 0.10;
    float contourPhase = abs(fract(organicElev + 0.5) - 0.5);
    float penBreak = smoothstep(0.32, 0.76, noiseBrush.b * 0.68 + noiseMed.g * 0.38);
    float contourWisp = (1.0 - smoothstep(0.012, 0.062, contourPhase)) * penBreak;
    float slopeFade = smoothstep(0.24, 0.68, slopeMag) * (1.0 - rockExposure);
    vec3 contourCol = mix(terrainCol * vec3(0.68, 0.68, 0.56), vec3(0.56, 0.65, 0.76), uSnowAmount * 0.75);
    terrainCol = mix(terrainCol, contourCol, contourWisp * slopeFade * mix(0.30, 0.22, uSnowAmount));
  }

  // Organic curved stream & pond shoreline with recessed 3D isometric earth embankment on the upper/back bank
  // Tight wobble keeps water strictly within water tiles without bleeding onto adjacent non-water tiles
  float waterfallZone = smoothstep(0.28, 0.68, cliffMask) * smoothstep(0.42, 1.02, slopeMag);
  float shoreNoise = ((noiseBrush.b - 0.5) * 0.010 + (noiseMed.g - 0.5) * 0.004) * (1.0 - waterfallZone * 0.55);
  float organicSdf = sdf + shoreNoise;

  // Directional SDF check toward screen-TOP (uCamUpDir):
  // If dry land lies up-screen (sdfUp < sdf), this edge is the recessed upper/back embankment!
  vec2 upStep = uCamUpDir * (0.24 / uMapSize);
  float sdfUp = texture2D(uWaterSdf, clamp(mapUv + upStep, vec2(0.0005), vec2(0.9995))).r + shoreNoise;
  float backBankFacing = smoothstep(0.004, 0.048, organicSdf - sdfUp);

  // On steep waterfalls, water spills forward over the cliff instead of sitting inside a recessed flat bank;
  // suppressing bank recess prevents rocky walls from pinching across narrow 1-tile waterfalls.
  float bankRecess = backBankFacing * (1.0 - waterfallZone * 0.94);

  // Upper/back recessed warm brown earth embankment wall (visible carved depth like reference creek!)
  float earthWallBand = smoothstep(0.498, 0.510, organicSdf) * (1.0 - smoothstep(0.528, 0.540, organicSdf)) * bankRecess;
  float bankSlopeGrad = clamp((organicSdf - 0.504) / 0.032, 0.0, 1.0);
  vec3 earthTop = mix(vec3(0.64, 0.50, 0.36), uBiomeDirt * 0.88, 0.35);
  vec3 earthBot = mix(vec3(0.49, 0.37, 0.25), uBiomeDirt * 0.68, 0.35);
  vec3 earthWallCol = mix(earthTop, earthBot, bankSlopeGrad) * (0.94 + noiseBrush.b * 0.12);
  terrainCol = mix(terrainCol, earthWallCol, earthWallBand);

  // Crisp fine warm-sepia hand-inked grass-overhang lip along the top of the recessed earth bank
  float topLipInk = smoothstep(0.496, 0.503, organicSdf) * (1.0 - smoothstep(0.505, 0.512, organicSdf)) * bankRecess;
  terrainCol = mix(terrainCol, vec3(0.25, 0.20, 0.15), topLipInk * 0.62);

  // Delicate grass-to-water shoreline ink along the lower/front lip (no muddy smudge on front bank)
  float frontLipInk = smoothstep(0.505, 0.512, organicSdf) * (1.0 - smoothstep(0.514, 0.521, organicSdf)) * (1.0 - bankRecess) * (1.0 - waterfallZone * 0.85);
  terrainCol = mix(terrainCol, vec3(0.27, 0.24, 0.19), frontLipInk * 0.52);

  // Water stays strictly inside water tiles (dry tiles are clamped to sdf <= 0.50 in splatData)
  float flatWaterEdge = mix(0.514, 0.530, bankRecess);
  float waterEdge = mix(flatWaterEdge, 0.511, waterfallZone);
  float waterAlpha = smoothstep(waterEdge - 0.005, waterEdge + 0.006, organicSdf);
  if (waterAlpha > 0.002) {
    float depth = clamp((organicSdf - waterEdge) * 4.8, 0.0, 1.0);
    float flowSpeed = length(flowDir);

    // Clean, luminous sea-glass watercolor aqua-turquoise fill matching reference art (#8ad3da -> #76c2ce)
    vec3 shallowCol = mix(uBiomeWater, vec3(0.76, 0.93, 0.93), 0.30);
    vec3 deepCol = uBiomeWater * vec3(0.86, 0.94, 0.98);
    vec3 waterCol = mix(shallowCol, deepCol, smoothstep(0.0, 0.85, depth));

    // Soft cool teal shadow cast directly beneath the upper recessed earth embankment
    float bankShadow = smoothstep(0.068, 0.0, max(0.0, organicSdf - waterEdge)) * bankRecess;
    waterCol = mix(waterCol, waterCol * vec3(0.76, 0.86, 0.90), bankShadow * 0.55);

    // Subtle organic watercolor tint variation (very gentle so water stays crisp and clean)
    vec2 washUv = vWorldPos * 0.14 - flowDir * (uTime * 0.08);
    float washCloud = samplePaperNoise(washUv).g;
    waterCol *= (0.975 + washCloud * 0.05);

    // Fine sepia-teal waterline right where the earth wall meets the water
    float baseWaterlineInk = smoothstep(waterEdge - 0.002, waterEdge + 0.005, organicSdf)
      * (1.0 - smoothstep(waterEdge + 0.007, waterEdge + 0.014, organicSdf)) * bankRecess;
    waterCol = mix(waterCol, vec3(0.24, 0.30, 0.28), baseWaterlineInk * 0.45);

    // Calm ponds: slow, tranquil shoreline ripples gliding outward to lap & break against the bank.
    // Flowing creeks keep clean translucent gouache here so crisp hand-inked Bézier streamlines shine on top!
    if (flowSpeed <= 0.14) {
      float shoreDist = max(0.0, organicSdf - waterEdge);
      float lapZone = smoothstep(0.082, 0.026, shoreDist) * smoothstep(0.0, 0.009, shoreDist);
      float shoreBreakBoost = smoothstep(0.032, 0.007, shoreDist);

      float phaseOffset = noiseMed.g * 0.85 + (noiseBrush.b - 0.5) * 0.22;
      float p1 = fract(shoreDist * 19.0 + uTime * 0.13 + phaseOffset);
      float p2 = fract(shoreDist * 19.0 + uTime * 0.13 + 0.5 + phaseOffset);

      float crest1 = 1.0 - smoothstep(0.02, 0.14, abs(p1 - 0.5));
      float crest2 = 1.0 - smoothstep(0.02, 0.14, abs(p2 - 0.5));

      float arcBreak = smoothstep(0.24, 0.66, noiseBrush.b);
      float foamBeads = smoothstep(0.32, 0.72, noiseBrush.b + sin(uTime * 0.70 + noiseMed.g * 9.0) * 0.12);
      float breakMask = mix(arcBreak, foamBeads, shoreBreakBoost);

      float breakLip = smoothstep(0.020, 0.005, shoreDist) * smoothstep(0.0, 0.005, shoreDist)
        * smoothstep(0.36, 0.78, sin(uTime * 0.82 + noiseMed.g * 6.5) * 0.5 + 0.5) * foamBeads;

      float lapping = clamp(((crest1 + crest2 * 0.82) * lapZone * mix(0.34, 0.58, shoreBreakBoost) * breakMask) + breakLip * 0.34, 0.0, 0.72);
      waterCol = mix(waterCol, vec3(0.96, 0.99, 0.98), lapping * (1.0 - uSnowAmount * 0.4));
    }

    // Clean, luminous translucent aqua wash on steep waterfalls so crisp hand-inked
    // calligraphy cascade streamlines shine cleanly on top (matching the stream aesthetic below!)
    if (waterfallZone > 0.01) {
      float lipMist = smoothstep(0.08, 0.52, vCurvature) * 0.28 + smoothstep(-0.08, -0.50, vCurvature) * 0.34;
      vec3 cascadeTint = mix(waterCol * vec3(0.95, 1.03, 1.06), vec3(0.92, 0.98, 0.99), 0.16 + lipMist);
      waterCol = mix(waterCol, cascadeTint, waterfallZone * 0.85);
    }

    terrainCol = mix(terrainCol, waterCol, waterAlpha);
  }

  // Gently drifting sunlit cloud dapples across the estate (world-locked, serene golden-hour feel)
  vec2 cloudUv = vWorldPos * 0.032 + vec2(uTime * 0.008, uTime * 0.004);
  float cloudPatch = samplePaperNoise(cloudUv).g;
  float sunDapple = smoothstep(0.32, 0.74, cloudPatch);
  terrainCol *= mix(vec3(0.955, 0.965, 0.955), vec3(1.035, 1.028, 0.992), sunDapple);

  // World-locked cold-press watercolor paper tooth (moves naturally with the world when panning!)
  float paperTooth = samplePaperNoise(vWorldPos * 0.65).r;
  float paperStrength = uIsMobile > 0.5 ? 0.075 : 0.095;
  terrainCol *= (1.0 + (paperTooth - 0.5) * paperStrength);

  // Optional toggleable build grid (G key) — skipped cleanly on water
  if (uShowGrid > 0.5 && waterAlpha < 0.25) {
    vec2 gf = fract(vWorldPos);
    vec2 distToEdge = min(gf, 1.0 - gf);
    float minEdge = min(distToEdge.x, distToEdge.y);
    float gridLine = 1.0 - smoothstep(0.012, 0.026, minEdge);
    terrainCol = mix(terrainCol, vec3(0.28, 0.23, 0.16), gridLine * 0.22);
  }

  gl_FragColor = vec4(clamp(terrainCol, 0.0, 1.0), 1.0);
}
`;

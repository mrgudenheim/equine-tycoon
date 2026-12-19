import {
  Application,
  BufferImageSource,
  CanvasSource,
  Container,
  Filter,
  Geometry,
  Mesh,
  Shader,
  Sprite,
  Texture,
  UniformGroup,
} from 'pixi.js';
import type { WorldState } from '../../sim/types';
import type { CameraState } from '../camera';
import { renderWorld, type RenderOptions } from '../renderer';
import {
  createFallbackTerrainCanvas,
  loadTerrainAtlasTexture,
  selectAtlasTier,
  type AtlasTier,
} from './assetManifest';
import {
  getLoadedAtlasSummary,
  preloadIllustratedAtlases,
} from './illustratedAtlas';
import { ParticleLayer } from './ParticleLayer';
import { ISLAND_SKIRT_FRAG, ISLAND_SKIRT_VERT } from './shaders/islandSkirt';
import { STORYBOOK_POST_FRAG, STORYBOOK_POST_VERT } from './shaders/storybookPost';
import { TERRAIN_SPLAT_FRAG, TERRAIN_SPLAT_VERT } from './shaders/terrainSplat';
import {
  buildIslandSkirtBuffers,
  buildSurfaceDataOnly,
  buildTerrainMeshBuffers,
  buildTerrainSplatBuffers,
  computeGeometryVersionKey,
  computeTerrainVersionKey,
  computeWaterTopologyKey,
  getBiomeShaderColors,
} from './splatData';

export interface RendererStats {
  mode: 'webgl2' | 'canvas2d';
  atlasTier: AtlasTier;
  atlasLoaded: boolean;
  dpr: number;
  lastFrameMs: number;
  terrainVertexCount: number;
  terrainTriCount: number;
  mapSize: number;
}

declare global {
  interface Window {
    __equineRendererStats?: RendererStats;
  }
}

export type RendererPreference = 'webgl2' | 'canvas2d';

/**
 * Determine whether WebGL2 is requested and supported in the current browser environment.
 * Supports `?renderer=canvas2d` for instant A/B visual and performance comparison.
 */
export function resolveRendererPreference(): RendererPreference {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 'canvas2d';
  }
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('renderer')?.toLowerCase();
  if (explicit === 'canvas2d' || explicit === '2d') {
    return 'canvas2d';
  }
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2') ||
      testCanvas.getContext('webgl') ||
      testCanvas.getContext('experimental-webgl');
    return gl ? 'webgl2' : 'canvas2d';
  } catch {
    return 'canvas2d';
  }
}

/**
 * Hybrid PixiJS v8 (WebGL2) World Renderer for Equine Tycoon.
 *
 * Renders:
 *  - Biome & weather-reactive storybook sky backdrop
 *  - Diorama Island Skirt mesh (WebGL2 shader)
 *  - Heightfield Watercolor Terrain Splatting + Animated Water Caustics mesh (WebGL2 shader)
 *  - World Overlay Bridge (Phase 3–5 fallback sprites, barns, fences, bridges, trees, horses,
 *    riders, staff, guests, roofs, particles & interactive build overlays)
 */
export class PixiWorldRenderer {
  private app: Application | null = null;
  private ownedCanvas: HTMLCanvasElement | null = null;
  private hostEl: HTMLElement | null = null;
  private onContextLost: (() => void) | null = null;
  private initialized = false;
  private destroyed = false;

  private skySprite: Sprite | null = null;
  private skyCanvas: HTMLCanvasElement | null = null;
  private skySource: CanvasSource | null = null;
  private skyTexture: Texture | null = null;
  private worldContainer: Container | null = null;
  private terrainMesh: Mesh<Geometry, Shader> | null = null;
  private skirtMesh: Mesh<Geometry, Shader> | null = null;

  private terrainUniforms: UniformGroup | null = null;
  private skirtUniforms: UniformGroup | null = null;
  private terrainShader: Shader | null = null;

  private atlasTexture: Texture | null = null;
  private atlasLoaded = false;
  private atlasTier: AtlasTier = '2x';

  private surfaceSource: BufferImageSource | null = null;
  private waterSdfSource: BufferImageSource | null = null;
  private surfaceTex: Texture | null = null;
  private waterSdfTex: Texture | null = null;

  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayCtx: CanvasRenderingContext2D | null = null;
  private overlaySource: CanvasSource | null = null;
  private overlayTexture: Texture | null = null;
  private overlaySprite: Sprite | null = null;
  private particleWorldContainer: Container | null = null;
  private particleLayer: ParticleLayer | null = null;
  private postFilter: Filter | null = null;
  private postUniforms: UniformGroup | null = null;

  private lastTerrainKey = '';
  private lastWaterTopoKey = '';
  private lastGeomKey = '';
  private lastSkyKey = '';
  private lastViewW = 0;
  private lastViewH = 0;
  private lastDpr = 1;
  private isCompact = false;
  private terrainVertexCount = 0;
  private terrainTriCount = 0;

  /**
   * Initialize PixiJS v8 WebGL2 with a freshly created owned `<canvas>`.
   * Owning the canvas ensures React StrictMode double-mount/unmount cycles cleanly
   * discard the first canvas instead of reusing a `WEBGL_lose_context`-killed canvas.
   */
  async init(
    hostEl: HTMLElement | null,
    isCompact: boolean,
    initSize?: { width: number; height: number },
    onContextLost?: () => void
  ): Promise<boolean> {
    if (this.initialized || this.destroyed) return this.initialized;
    this.isCompact = isCompact;
    this.hostEl = hostEl;
    this.onContextLost = onContextLost ?? null;

    const deviceMemory =
      typeof navigator !== 'undefined' && 'deviceMemory' in navigator
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
    this.atlasTier = selectAtlasTier(isCompact, deviceMemory);

    try {
      const app = new Application();
      const maxDpr = isCompact ? 1.5 : 2;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      this.lastDpr = dpr;

      const rect = hostEl?.getBoundingClientRect();
      const initW = Math.max(1, Math.round(initSize?.width || rect?.width || 1280));
      const initH = Math.max(1, Math.round(initSize?.height || rect?.height || 720));

      // Let PixiJS create a brand-new untouched <canvas> for this Application instance
      await app.init({
        width: initW,
        height: initH,
        resolution: dpr,
        autoDensity: false,
        antialias: true,
        preference: 'webgl',
        preserveDrawingBuffer: true,
        backgroundAlpha: 1,
        backgroundColor: 0x89bee6,
        autoStart: false,
      });

      if (this.destroyed) {
        app.destroy(true, { children: true, texture: true });
        return false;
      }

      const canvas = app.canvas;
      canvas.style.position = 'absolute';
      canvas.style.inset = '0';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.display = 'block';
      canvas.style.pointerEvents = 'none';

      canvas.addEventListener(
        'webglcontextlost',
        (ev) => {
          ev.preventDefault();
          this.handleRuntimeFailure();
        },
        false
      );

      if (hostEl) {
        hostEl.appendChild(canvas);
        hostEl.dataset.renderer = 'webgl2';
        hostEl.dataset.atlasTier = this.atlasTier;
        hostEl.dataset.atlasLoaded = 'false';
      }

      this.app = app;
      this.ownedCanvas = canvas;
      this.lastViewW = initW;
      this.lastViewH = initH;

      // Silky band-free sky gradient backdrop (1x256 CanvasSource stretched cleanly across viewport)
      const skyCanvas = document.createElement('canvas');
      skyCanvas.width = 2;
      skyCanvas.height = 256;
      this.skyCanvas = skyCanvas;
      this.skySource = new CanvasSource({
        resource: skyCanvas,
        scaleMode: 'linear',
        addressMode: 'clamp-to-edge',
        autoGenerateMipmaps: false,
      });
      this.skyTexture = new Texture({ source: this.skySource });
      this.skySprite = new Sprite(this.skyTexture);
      this.skySprite.width = initW;
      this.skySprite.height = initH;
      app.stage.addChild(this.skySprite);

      // World isometric container (matches ctx.translate/scale/translate camera transform 1:1)
      this.worldContainer = new Container();
      app.stage.addChild(this.worldContainer);

      // Fallback procedural atlas while the real illustrated WebP atlas streams in
      const fallbackCanvas = createFallbackTerrainCanvas();
      if (fallbackCanvas) {
        const fbSource = new CanvasSource({
          resource: fallbackCanvas,
          scaleMode: 'linear',
          addressMode: 'clamp-to-edge',
          autoGenerateMipmaps: false,
        });
        this.atlasTexture = new Texture({ source: fbSource });
      } else {
        this.atlasTexture = Texture.WHITE;
      }

      // Offscreen Canvas 2D overlay bridge for exact depth-sorted world sprites, barns, fences & UI overlays
      this.overlayCanvas = document.createElement('canvas');
      this.overlayCtx = this.overlayCanvas.getContext('2d');
      this.overlaySprite = new Sprite(Texture.EMPTY);
      this.overlaySprite.position.set(0, 0);
      this.overlaySprite.scale.set(1, 1);
      app.stage.addChild(this.overlaySprite);
      this.rebuildOverlayTexture(initW, initH, dpr);

      // Phase 6: Batched GPU Particle Layer in world space (drawn above entities)
      this.particleLayer = new ParticleLayer();
      const particleWorldContainer = new Container();
      particleWorldContainer.addChild(this.particleLayer.container);
      app.stage.addChild(particleWorldContainer);
      // Store reference by attaching particleLayer directly onto a dedicated world-aligned container
      this.particleWorldContainer = particleWorldContainer;

      // Phase 6: Unified Storybook Post-Processing Filter (world-locked paper grain + desktop pigment rim)
      this.postUniforms = new UniformGroup({
        uCamOffset: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
        uCamZoom: { value: 1.0, type: 'f32' },
        uTime: { value: 0.0, type: 'f32' },
        uIsMobile: { value: isCompact ? 1.0 : 0.0, type: 'f32' },
        uWarmth: { value: 1.0, type: 'f32' },
      });
      this.postFilter = Filter.from({
        gl: {
          vertex: STORYBOOK_POST_VERT,
          fragment: STORYBOOK_POST_FRAG,
        },
        resources: {
          postUniforms: this.postUniforms,
        },
        resolution: dpr,
        antialias: false,
      });
      app.stage.filters = [this.postFilter];

      // Preload all illustrated WebP sprite atlases (foliage, fixtures, horses, people)
      preloadIllustratedAtlases(isCompact);

      // Asynchronously load the real illustrated watercolor terrain WebP atlas
      void loadTerrainAtlasTexture(this.atlasTier).then((loadedTex) => {
        if (!loadedTex || this.destroyed) return;
        this.atlasTexture = loadedTex;
        this.atlasLoaded = true;
        if (this.hostEl) {
          this.hostEl.dataset.atlasLoaded = 'true';
        }
        if (this.terrainShader) {
          this.terrainShader.resources.uAtlas = loadedTex.source;
        }
      });

      this.initialized = true;
      return true;
    } catch (err) {
      console.warn('[PixiWorldRenderer] WebGL2 init failed, falling back to Canvas 2D:', err);
      this.destroy();
      return false;
    }
  }

  getCanvas(): HTMLCanvasElement | null {
    return this.ownedCanvas;
  }

  private handleRuntimeFailure(): void {
    const cb = this.onContextLost;
    this.onContextLost = null;
    this.destroy();
    cb?.();
  }

  isReady(): boolean {
    return this.initialized && !this.destroyed && this.app !== null;
  }

  /**
   * Rebuild the screen-space overlay CanvasSource & Texture whenever viewport dimensions or DPR change.
   * Recreating the Texture wrapper ensures PixiJS v8 updates texture.frame/orig to exact (safeW, safeH)
   * with scale=(1,1) so WebGL2 terrain and Canvas 2D world entities stay pixel-locked on every resize/zoom/rotation.
   */
  private rebuildOverlayTexture(safeW: number, safeH: number, dpr: number): void {
    if (!this.overlayCanvas || !this.overlaySprite) return;
    this.overlayCanvas.width = Math.max(1, Math.round(safeW * dpr));
    this.overlayCanvas.height = Math.max(1, Math.round(safeH * dpr));
    this.overlayTexture?.destroy(true);
    this.overlaySource = new CanvasSource({
      resource: this.overlayCanvas,
      width: safeW,
      height: safeH,
      resolution: dpr,
      scaleMode: 'nearest',
      autoGenerateMipmaps: false,
    });
    this.overlayTexture = new Texture({ source: this.overlaySource });
    this.overlaySprite.texture = this.overlayTexture;
    this.overlaySprite.position.set(0, 0);
    this.overlaySprite.scale.set(1, 1);
  }

  private ensureSky(
    viewW: number,
    viewH: number,
    biome: WorldState['biome'],
    weather: WorldState['weather']
  ): void {
    if (!this.skySprite || !this.skyCanvas || !this.skySource) return;
    this.skySprite.width = viewW;
    this.skySprite.height = viewH;

    const key = `${biome ?? 'meadow'}:${weather}`;
    if (key === this.lastSkyKey) return;
    this.lastSkyKey = key;

    const colors = getBiomeShaderColors(biome ?? 'meadow', weather);
    const toCss = (rgb: [number, number, number]) =>
      `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;

    const sctx = this.skyCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createLinearGradient(0, 0, 0, this.skyCanvas.height);
      grad.addColorStop(0, toCss(colors.skyTopRgb));
      grad.addColorStop(0.55, toCss(colors.skyMidRgb));
      grad.addColorStop(1, toCss(colors.skyBotRgb));
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, this.skyCanvas.width, this.skyCanvas.height);
      this.skySource.update();
    }
  }

  private ensureSplatTextures(world: WorldState): void {
    const tKey = computeTerrainVersionKey(world);
    if (tKey === this.lastTerrainKey && this.surfaceSource && this.waterSdfSource) {
      return;
    }
    this.lastTerrainKey = tKey;

    const waterKey = computeWaterTopologyKey(world);
    // Fast path: water/height topology unchanged -> only upload tiny size*size surface metadata
    if (
      waterKey === this.lastWaterTopoKey &&
      this.surfaceSource &&
      this.waterSdfSource &&
      this.surfaceSource.width === world.size
    ) {
      this.surfaceSource.resource = buildSurfaceDataOnly(world);
      this.surfaceSource.update();
      return;
    }
    this.lastWaterTopoKey = waterKey;

    const splat = buildTerrainSplatBuffers(world);

    if (
      !this.surfaceSource ||
      this.surfaceSource.width !== splat.size ||
      this.surfaceSource.height !== splat.size
    ) {
      this.surfaceTex?.destroy(true);
      this.surfaceSource = new BufferImageSource({
        resource: splat.surfaceData,
        width: splat.size,
        height: splat.size,
        format: 'rgba8unorm',
        scaleMode: 'nearest',
        addressMode: 'clamp-to-edge',
        autoGenerateMipmaps: false,
        alphaMode: 'no-premultiply-alpha',
      });
      this.surfaceTex = new Texture({ source: this.surfaceSource });
      if (this.terrainShader) {
        this.terrainShader.resources.uSurfaceMap = this.surfaceSource;
      }
    } else {
      this.surfaceSource.resource = splat.surfaceData;
      this.surfaceSource.update();
    }

    if (
      !this.waterSdfSource ||
      this.waterSdfSource.width !== splat.sdfSize ||
      this.waterSdfSource.height !== splat.sdfSize
    ) {
      this.waterSdfTex?.destroy(true);
      this.waterSdfSource = new BufferImageSource({
        resource: splat.waterSdfData,
        width: splat.sdfSize,
        height: splat.sdfSize,
        format: 'rgba8unorm',
        scaleMode: 'linear',
        addressMode: 'clamp-to-edge',
        autoGenerateMipmaps: false,
        alphaMode: 'no-premultiply-alpha',
      });
      this.waterSdfTex = new Texture({ source: this.waterSdfSource });
      if (this.terrainShader) {
        this.terrainShader.resources.uWaterSdf = this.waterSdfSource;
      }
    } else {
      this.waterSdfSource.resource = splat.waterSdfData;
      this.waterSdfSource.update();
    }
  }

  private ensureTerrainMeshes(world: WorldState, cam: CameraState): void {
    if (!this.worldContainer || !this.surfaceSource || !this.waterSdfSource || !this.atlasTexture) {
      return;
    }

    const gKey = computeGeometryVersionKey(world.heights, cam.rotation, world.size);
    if (gKey === this.lastGeomKey && this.terrainMesh && this.skirtMesh) {
      return;
    }
    this.lastGeomKey = gKey;

    const colors = getBiomeShaderColors(world.biome ?? 'meadow', world.weather);
    const meshBuf = buildTerrainMeshBuffers(world.heights, cam.rotation, world.size);
    const skirtBuf = buildIslandSkirtBuffers(world.heights, cam.rotation, world.size, 24);
    this.terrainVertexCount = meshBuf.vertexCount;
    this.terrainTriCount = meshBuf.indexCount / 3;

    // Build / update Island Skirt mesh
    if (!this.skirtMesh) {
      this.skirtUniforms = new UniformGroup({
        uBiomeGrass: { value: new Float32Array(colors.grassRgb), type: 'vec3<f32>' },
        uBiomeDirt: { value: new Float32Array(colors.dirtRgb), type: 'vec3<f32>' },
      });
      const skirtGeom = new Geometry({
        attributes: {
          aPosition: skirtBuf.positions,
          aUv: skirtBuf.uvs,
          aSide: skirtBuf.sides,
        },
        indexBuffer: skirtBuf.indices,
      });
      const skirtShader = Shader.from({
        gl: {
          vertex: ISLAND_SKIRT_VERT,
          fragment: ISLAND_SKIRT_FRAG,
        },
        resources: {
          skirtUniforms: this.skirtUniforms,
        },
      });
      this.skirtMesh = new Mesh({ geometry: skirtGeom, shader: skirtShader });
      this.worldContainer.addChild(this.skirtMesh);
    } else {
      const g = this.skirtMesh.geometry;
      g.getBuffer('aPosition').data = skirtBuf.positions;
      g.getBuffer('aUv').data = skirtBuf.uvs;
      g.getBuffer('aSide').data = skirtBuf.sides;
      g.indexBuffer.data = skirtBuf.indices;
    }

    // Build / update Watercolor Terrain Splatting & Water Caustics mesh
    if (!this.terrainMesh) {
      this.terrainUniforms = new UniformGroup({
        uMapSize: { value: world.size, type: 'f32' },
        uTime: { value: 0, type: 'f32' },
        uSnowAmount: { value: world.weather === 'snowy' ? 0.72 : 0, type: 'f32' },
        uShowGrid: { value: 0, type: 'f32' },
        uIsMobile: { value: this.isCompact ? 1 : 0, type: 'f32' },
        uBiomeGrass: { value: new Float32Array(colors.grassRgb), type: 'vec3<f32>' },
        uBiomeDirt: { value: new Float32Array(colors.dirtRgb), type: 'vec3<f32>' },
        uBiomeWater: { value: new Float32Array(colors.waterRgb), type: 'vec3<f32>' },
        uCliffLeft: { value: new Float32Array(colors.cliffLeftRgb), type: 'vec3<f32>' },
        uCliffRight: { value: new Float32Array(colors.cliffRightRgb), type: 'vec3<f32>' },
        uCamUpDir: { value: new Float32Array([-0.7071, -0.7071]), type: 'vec2<f32>' },
      });

      const terrainGeom = new Geometry({
        attributes: {
          aPosition: { buffer: meshBuf.positions, format: 'float32x2' },
          aWorldPos: { buffer: meshBuf.worldCoords, format: 'float32x2' },
          aSlopeAndElev: { buffer: meshBuf.slopeAndElev, format: 'float32x2' },
          aSlopeGrad: { buffer: meshBuf.slopeGrad, format: 'float32x2' },
          aCurvature: { buffer: meshBuf.curvature, format: 'float32' },
        },
        indexBuffer: meshBuf.indices,
      });

      this.terrainShader = Shader.from({
        gl: {
          vertex: TERRAIN_SPLAT_VERT,
          fragment: TERRAIN_SPLAT_FRAG,
        },
        resources: {
          uAtlas: this.atlasTexture.source,
          uSurfaceMap: this.surfaceSource,
          uWaterSdf: this.waterSdfSource,
          terrainUniforms: this.terrainUniforms,
        },
      });

      this.terrainMesh = new Mesh({ geometry: terrainGeom, shader: this.terrainShader });
      this.worldContainer.addChild(this.terrainMesh);
    } else {
      const g = this.terrainMesh.geometry;
      g.getBuffer('aPosition').data = meshBuf.positions;
      g.getBuffer('aWorldPos').data = meshBuf.worldCoords;
      g.getBuffer('aSlopeAndElev').data = meshBuf.slopeAndElev;
      g.getBuffer('aSlopeGrad').data = meshBuf.slopeGrad;
      g.getBuffer('aCurvature').data = meshBuf.curvature;
      g.indexBuffer.data = meshBuf.indices;
    }
  }

  render(
    viewW: number,
    viewH: number,
    dpr: number,
    isCompact: boolean,
    world: WorldState,
    cam: CameraState,
    opts: RenderOptions
  ): void {
    if (!this.app || !this.initialized || this.destroyed) return;
    const tStart = performance.now();
    this.isCompact = isCompact;

    const safeW = Math.max(1, Math.round(viewW));
    const safeH = Math.max(1, Math.round(viewH));

    // Resize Pixi renderer & overlay bridge cleanly only when viewport or DPR changes
    if (safeW !== this.lastViewW || safeH !== this.lastViewH || Math.abs(dpr - this.lastDpr) > 0.01) {
      this.lastViewW = safeW;
      this.lastViewH = safeH;
      this.lastDpr = dpr;
      this.app.renderer.resize(safeW, safeH, dpr);
      this.rebuildOverlayTexture(safeW, safeH, dpr);
    }

    // 1. Update Sky & GPU Terrain/Water buffers
    this.ensureSky(safeW, safeH, world.biome, world.weather);
    this.ensureSplatTextures(world);
    this.ensureTerrainMeshes(world, cam);

    // 2. Sync Camera Transform to World Containers (exact 1:1 match with isoMath & picking)
    if (this.worldContainer) {
      this.worldContainer.position.set(safeW * 0.5, safeH * 0.5);
      this.worldContainer.scale.set(cam.zoom, cam.zoom);
      this.worldContainer.pivot.set(cam.x, cam.y);
    }
    if (this.particleWorldContainer) {
      this.particleWorldContainer.position.set(safeW * 0.5, safeH * 0.5);
      this.particleWorldContainer.scale.set(cam.zoom, cam.zoom);
      this.particleWorldContainer.pivot.set(cam.x, cam.y);
    }

    // 3. Update Uniforms (zero allocations per frame)
    if (this.postUniforms) {
      const pu = this.postUniforms.uniforms;
      const camArr = pu.uCamOffset as Float32Array;
      camArr[0] = cam.x;
      camArr[1] = cam.y;
      pu.uCamZoom = cam.zoom;
      pu.uTime = opts.timeSec;
      pu.uIsMobile = isCompact ? 1 : 0;
      pu.uWarmth =
        world.weather === 'snowy' ? 0.15 : world.weather === 'rainy' ? 0.35 : world.weather === 'partly_cloudy' ? 0.72 : 1.0;
    }
    const colors = getBiomeShaderColors(world.biome ?? 'meadow', world.weather);
    if (this.terrainUniforms) {
      const u = this.terrainUniforms.uniforms;
      u.uMapSize = world.size;
      u.uTime = opts.timeSec;
      u.uSnowAmount = world.weather === 'snowy' ? 0.72 : 0;
      u.uShowGrid = opts.showGrid ? 1 : 0;
      u.uIsMobile = isCompact ? 1 : 0;
      (u.uBiomeGrass as Float32Array).set(colors.grassRgb);
      (u.uBiomeDirt as Float32Array).set(colors.dirtRgb);
      (u.uBiomeWater as Float32Array).set(colors.waterRgb);
      (u.uCliffLeft as Float32Array).set(colors.cliffLeftRgb);
      (u.uCliffRight as Float32Array).set(colors.cliffRightRgb);
      const upX = cam.rotation === 0 || cam.rotation === 3 ? -0.7071 : 0.7071;
      const upY = cam.rotation === 0 || cam.rotation === 1 ? -0.7071 : 0.7071;
      const camUpArr = u.uCamUpDir as Float32Array;
      camUpArr[0] = upX;
      camUpArr[1] = upY;
    }
    if (this.skirtUniforms) {
      const su = this.skirtUniforms.uniforms;
      (su.uBiomeGrass as Float32Array).set(colors.grassRgb);
      (su.uBiomeDirt as Float32Array).set(colors.dirtRgb);
    }

    // 4. Render World Objects, Barns, Fences, Bridges, Pond Lilies, Entities & Overlays via bridge
    if (this.overlayCtx && this.overlaySource) {
      this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderWorld(this.overlayCtx, safeW, safeH, world, cam, {
        ...opts,
        skipTerrainAndWater: true,
        skipParticles: true,
      });
      this.overlaySource.update();
    }

    // 4.5. Sync GPU WebGL2 ParticleLayer (hoof dust, splashes, sakura petals, steam, sparkles)
    this.particleLayer?.sync(world, cam.rotation);

    // 5. Commit single WebGL2 frame (with automatic fail-safe fallback if WebGL throws)
    try {
      this.app.renderer.render(this.app.stage);
    } catch (err) {
      console.warn('[PixiWorldRenderer] WebGL2 render failed, falling back to Canvas 2D:', err);
      this.handleRuntimeFailure();
      return;
    }

    const elapsedMs = performance.now() - tStart;
    if (this.hostEl) {
      this.hostEl.dataset.frameMs = elapsedMs.toFixed(1);
      const summary = getLoadedAtlasSummary();
      const loadedCount =
        (this.atlasLoaded ? 1 : 0) +
        (summary.foliage_nature ? 1 : 0) +
        (summary.fences_fixtures ? 1 : 0) +
        (summary.entities_horses ? 1 : 0) +
        (summary.entities_people ? 1 : 0) +
        (summary.arch_materials ? 1 : 0) +
        (summary.architecture_modular ? 1 : 0);
      this.hostEl.dataset.atlasesLoaded = `${loadedCount}/7`;
    }
    if (typeof window !== 'undefined') {
      window.__equineRendererStats = {
        mode: 'webgl2',
        atlasTier: this.atlasTier,
        atlasLoaded: this.atlasLoaded,
        dpr,
        lastFrameMs: Number(elapsedMs.toFixed(2)),
        terrainVertexCount: this.terrainVertexCount,
        terrainTriCount: this.terrainTriCount,
        mapSize: world.size,
      };
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.initialized = false;
    try {
      this.surfaceTex?.destroy(true);
      this.waterSdfTex?.destroy(true);
      this.overlayTexture?.destroy(true);
      this.skyTexture?.destroy(true);
      this.particleLayer?.destroy();
      this.postFilter?.destroy();
      this.app?.destroy(true, { children: true, texture: false });
      this.ownedCanvas?.remove();
    } catch {
      // Ignore cleanup errors if WebGL context already lost
    }
    this.app = null;
    this.ownedCanvas = null;
    this.hostEl = null;
    this.onContextLost = null;
    this.skySprite = null;
    this.skyCanvas = null;
    this.skySource = null;
    this.skyTexture = null;
    this.particleLayer = null;
    this.particleWorldContainer = null;
    this.postFilter = null;
    this.postUniforms = null;
    this.worldContainer = null;
    this.terrainMesh = null;
    this.skirtMesh = null;
    this.terrainShader = null;
    this.terrainUniforms = null;
    this.skirtUniforms = null;
    this.surfaceSource = null;
    this.waterSdfSource = null;
    this.overlayCanvas = null;
    this.overlayCtx = null;
    this.overlaySource = null;
    this.overlayTexture = null;
    this.overlaySprite = null;
  }
}

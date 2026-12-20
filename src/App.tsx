import { useCallback, useEffect, useRef, useState } from 'react';
import { isAudioMuted, playSfx, setAudioMuted } from './render/audio';
import {
  createInitialCamera,
  rotateCamera,
  screenToIso,
  zoomCameraAt,
  type CameraState,
} from './render/camera';
import { pickEntityAtIso } from './render/entitySprites';
import { pickEdgeAtIso, pickExistingEdgeAtIso, pickTileAtIso } from './render/isoMath';
import { renderWorld, type RenderOptions } from './render/renderer';
import {
  PixiWorldRenderer,
  resolveRendererPreference,
  type RendererPreference,
} from './render/webgl/PixiWorldRenderer';
import { preloadIllustratedAtlases } from './render/webgl/illustratedAtlas';
import {
  applyTwoFingerGesture,
  TOUCH_DRAG_THRESHOLD_PX,
  TOUCH_PAINT_GRACE_MS,
  type TouchPoint,
} from './render/touchGestures';
import { getObjectDisplayName, TOOL_DEFS } from './sim/config';
import { geldStallion, startBreeding } from './sim/entities/breeding';
import { DEFAULT_MAX_GUESTS, MOBILE_MAX_GUESTS } from './sim/entities/guestSim';
import {
  assignHorsePasture,
  assignHorseStall,
  buyMarketHorse,
  manualRefreshMarket,
  sellHorse,
  setHorseDesiredShoe,
  swapHealthyHorseForRecovery,
  vetExamineListing,
} from './sim/entities/horseSim';
import {
  clearStaffZone,
  fireStaff,
  hireStaff,
  paintStaffZoneRect,
  paintStaffZoneTile,
  setGroundskeeperDuty,
  setStablehandDuty,
  setTrainerDuty,
} from './sim/entities/staffSim';
import {
  acceptBoardingInquiry,
  borrowLoan,
  cancelBoardingContract,
  manualRefreshBoardingInquiries,
  repayLoan,
} from './sim/systems/economy';
import {
  quickRepairBarnWalls,
  quickRepairPastureFences,
} from './sim/systems/maintenance';
import { createScenarioWorld } from './sim/persistence/scenarios';
import {
  deleteSaveSlot,
  deserializeWorld,
  hasSavedWorld,
  listSaveSlots,
  loadMostRecentWorldWithSlot,
  loadWorldFromSlot,
  renameSaveSlot,
  saveWorldToSlot,
  serializeWorld,
  type SaveSlotId,
} from './sim/persistence/serializer';
import { hostCompetition } from './sim/systems/competitions';
import {
  buyBulkFeed,
  giveTreatToHorse,
  type FeedItemKey,
} from './sim/systems/nutrition';
import { stepSimulation } from './sim/systems/simulation';
import { resolveWorldEventChoice } from './sim/systems/worldEvents';
import type {
  ActionResult,
  BiomeId,
  BuildTool,
  CompetitionDiscipline,
  CompetitionRecord,
  CompetitionTier,
  EdgeCoord,
  FeedPlan,
  FloatingEffect,
  GroundskeeperDuties,
  QuickArenaFooting,
  QuickArenaPreset,
  QuickPastureFence,
  RectBuildPlan,
  Rotation,
  ScenarioId,
  SelectionTarget,
  ShoeType,
  StablehandDuties,
  StaffRole,
  TileCoord,
  ToolCategory,
  TrackPieceType,
  TrainerDuties,
  TreatType,
  WorldState,
} from './sim/types';
import { findArenaAtTile } from './sim/world/arenaBuilder';
import { findBarnAtTile } from './sim/world/barnBuilder';
import {
  applyEdgeTool,
  applyRectBuild,
  applyTileTool,
  canApplyEdgeTool,
  canApplyTileTool,
  isRotatableObject,
  planRectBuild,
  pushNews,
  rotateTileObject,
} from './sim/world/buildActions';
import { findPastureAtTile } from './sim/world/pastureBuilder';
import {
  addTrackPiece,
  canPlaceTrackStart,
  createRaceTrack,
  deleteRaceTrack,
  findRaceTrackAtTile,
  undoLastTrackPiece,
} from './sim/world/raceTrackBuilder';
import { createInitialWorld as _unusedInit } from './sim/world/tileGrid';
import { findTrailAtTile, findXcAtTile } from './sim/world/trailAndXcBuilder';
import { createShowcaseEstate, createWaterfallTestWorld } from './trailer/showcaseWorld';
import { BuildToolbar } from './ui/BuildToolbar';
import { EventsModal } from './ui/EventsModal';
import { FeedRoomModal } from './ui/FeedRoomModal';
import { FinanceModal } from './ui/FinanceModal';
import { HorseMarketModal, type HorseModalTab } from './ui/HorseMarketModal';
import { InspectorWindow } from './ui/InspectorWindow';
import { MobileBottomBar, type MobileDrawerKind } from './ui/MobileBottomBar';
import { NewsDrawerModal } from './ui/NewsDrawerModal';
import { NewsTicker } from './ui/NewsTicker';
import { SaveSlotsModal } from './ui/SaveSlotsModal';
import { ScenariosModal } from './ui/ScenariosModal';
import { StaffModal } from './ui/StaffModal';
import { TopBar } from './ui/TopBar';
import { TrackBuilderPanel } from './ui/TrackBuilderPanel';
import { WorldEventModal } from './ui/WorldEventModal';
import { COMPACT_VIEWPORT_QUERY, useCompactViewport } from './ui/useCompactViewport';

void _unusedInit;

function createFreshEstate(
  scenario: ScenarioId = 'riding_school',
  biome?: BiomeId
): WorldState {
  return createScenarioWorld(scenario, biome);
}

const AUTOSAVE_INTERVAL_MS = 2 * 60 * 1000;

function getShowcaseQuery(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('showcase');
}

function isShowcaseQuery(): boolean {
  const mode = getShowcaseQuery();
  return mode === '1' || mode === 'waterfall';
}

function createInitialAppWorld(): { world: WorldState; loadedSlot: SaveSlotId | null } {
  const showcaseMode = getShowcaseQuery();
  if (showcaseMode === 'waterfall') {
    return { world: createWaterfallTestWorld(), loadedSlot: null };
  }
  if (showcaseMode === '1') {
    return { world: createShowcaseEstate().world, loadedSlot: null };
  }
  const recent = loadMostRecentWorldWithSlot();
  if (recent) {
    return { world: recent.world, loadedSlot: recent.slotId };
  }
  return { world: createFreshEstate(), loadedSlot: null };
}

function createInitialCameraForViewport(mapSize: number): CameraState {
  const cam = createInitialCamera(mapSize);
  if (typeof window !== 'undefined' && window.innerWidth <= 520) {
    cam.zoom = 0.8;
  }
  return cam;
}

export function App() {
  const { isCompact } = useCompactViewport();
  const initialBootRef = useRef<{ world: WorldState; loadedSlot: SaveSlotId | null } | null>(null);
  if (!initialBootRef.current) {
    initialBootRef.current = createInitialAppWorld();
  }
  const worldRef = useRef<WorldState>(initialBootRef.current.world);
  const camRef = useRef<CameraState>(null!);
  if (!camRef.current) {
    camRef.current = createInitialCameraForViewport(worldRef.current.size);
  }
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const [rendererMode, setRendererMode] = useState<RendererPreference>(() =>
    resolveRendererPreference()
  );
  const rendererModeRef = useRef<RendererPreference>(rendererMode);
  rendererModeRef.current = rendererMode;
  const pixiRendererRef = useRef<PixiWorldRenderer | null>(null);

  const [, setRenderTick] = useState(0);
  const bumpHud = useCallback(() => setRenderTick((n) => n + 1), []);

  const [activeCategory, setActiveCategory] = useState<ToolCategory>('barn');
  const [activeTool, setActiveTool] = useState<BuildTool>(() =>
    typeof window !== 'undefined' && window.matchMedia?.(COMPACT_VIEWPORT_QUERY).matches
      ? 'inspect'
      : 'barn_floor'
  );
  const [zonePaintStaffId, setZonePaintStaffId] = useState<string | null>(null);
  const [zoneEraseMode, setZoneEraseMode] = useState(false);
  const [zonePaintShape, setZonePaintShape] = useState<'box' | 'brush'>('box');
  const [touchPaintLock, setTouchPaintLock] = useState(false);
  const [quickPastureFence, setQuickPastureFence] = useState<QuickPastureFence>('fence_wood');
  const [quickArenaFooting, setQuickArenaFooting] = useState<QuickArenaFooting>('sand');
  const [quickArenaPreset, setQuickArenaPreset] = useState<QuickArenaPreset>('empty');
  const [terrainCliffMode, setTerrainCliffMode] = useState(false);
  const [placementFacing, setPlacementFacing] = useState<Rotation>(0);
  const [inspectedObjectTile, setInspectedObjectTile] = useState<TileCoord | null>(null);
  const [rectAnchorTile, setRectAnchorTile] = useState<TileCoord | null>(null);
  const [mobileDrawer, setMobileDrawer] = useState<MobileDrawerKind>('none');
  const [showGrid, setShowGrid] = useState(false);
  const [cutawayRoofs, setCutawayRoofs] = useState(false);
  const [showFacilityOverlay, setShowFacilityOverlay] = useState(false);
  const [showMaintenanceOverlay, setShowMaintenanceOverlay] = useState(false);
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [showOverview, setShowOverview] = useState(
    () => !(typeof window !== 'undefined' && window.matchMedia?.(COMPACT_VIEWPORT_QUERY).matches)
  );
  const [openModal, setOpenModal] = useState<
    'none' | 'horses' | 'staff' | 'feed' | 'finance' | 'events' | 'scenarios' | 'news' | 'saves'
  >('none');
  const [financeInitialTab, setFinanceInitialTab] = useState<'ledger' | 'pricing' | 'boarding'>('ledger');
  const [horseModalInitialTab, setHorseModalInitialTab] = useState<HorseModalTab>('herd');
  const [activeSaveSlotId, setActiveSaveSlotId] = useState<SaveSlotId | null>(
    () => initialBootRef.current?.loadedSlot ?? null
  );
  const [saveSlotsVersion, setSaveSlotsVersion] = useState(0);
  const [lastEventRecord, setLastEventRecord] = useState<CompetitionRecord | null>(null);
  const [audioMutedState, setAudioMutedState] = useState(() => isAudioMuted());
  const [trackBuilderOpen, setTrackBuilderOpen] = useState(false);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [trackFooting, setTrackFooting] = useState<'dirt' | 'turf'>('dirt');
  const [trackStartHeading, setTrackStartHeading] = useState<Rotation>(1);
  const floatingEffectsRef = useRef<FloatingEffect[]>([]);
  const [savedAvailable, setSavedAvailable] = useState(() => hasSavedWorld());
  const [toast, setToast] = useState<string | null>(null);
  const undoStackRef = useRef<string[]>([]);
  const strokeSavedRef = useRef(false);
  const [undoCount, setUndoCount] = useState(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const pushUndoSnapshot = useCallback(() => {
    const snap = serializeWorld(worldRef.current);
    const maxSnapshots = isCompactRef.current ? 12 : 40;
    undoStackRef.current.push(snap);
    while (undoStackRef.current.length > maxSnapshots) {
      undoStackRef.current.shift();
    }
    setUndoCount(undoStackRef.current.length);
  }, []);

  const handleUndo = useCallback(() => {
    const snap = undoStackRef.current.pop();
    if (!snap) return;
    try {
      worldRef.current = deserializeWorld(snap);
      setUndoCount(undoStackRef.current.length);
      setSelection(null);
      showToast('Undid last action');
      bumpHud();
    } catch {
      // Ignore corrupt snapshot
    }
  }, [bumpHud, showToast]);

  // Refs synced for 60 FPS canvas loop without recreating RAF
  const toolRef = useRef<BuildTool>(activeTool);
  toolRef.current = activeTool;
  const zoneStaffRef = useRef<string | null>(zonePaintStaffId);
  zoneStaffRef.current = zonePaintStaffId;
  const zoneEraseRef = useRef(zoneEraseMode);
  zoneEraseRef.current = zoneEraseMode;
  const zoneShapeRef = useRef<'box' | 'brush'>(zonePaintShape);
  zoneShapeRef.current = zonePaintShape;
  const touchPaintLockRef = useRef(touchPaintLock);
  touchPaintLockRef.current = touchPaintLock;
  const quickPastureFenceRef = useRef(quickPastureFence);
  quickPastureFenceRef.current = quickPastureFence;
  const quickArenaFootingRef = useRef(quickArenaFooting);
  quickArenaFootingRef.current = quickArenaFooting;
  const quickArenaPresetRef = useRef(quickArenaPreset);
  quickArenaPresetRef.current = quickArenaPreset;
  const terrainCliffModeRef = useRef(terrainCliffMode);
  terrainCliffModeRef.current = terrainCliffMode;
  const placementFacingRef = useRef<Rotation>(placementFacing);
  placementFacingRef.current = placementFacing;
  const inspectedObjectTileRef = useRef<TileCoord | null>(inspectedObjectTile);
  inspectedObjectTileRef.current = inspectedObjectTile;
  const rectAnchorRef = useRef<TileCoord | null>(rectAnchorTile);
  rectAnchorRef.current = rectAnchorTile;
  const rectDragStartRef = useRef<TileCoord | null>(null);
  const rectPreviewRef = useRef<RectBuildPlan | null>(null);
  const zoneRectPreviewRef = useRef<{
    tiles: TileCoord[];
    color: string;
    mode: 'add' | 'remove';
  } | null>(null);
  const isCompactRef = useRef(isCompact);
  isCompactRef.current = isCompact;
  const openModalRef = useRef(openModal);
  openModalRef.current = openModal;

  const isBoxDragTool = () => {
    const t = toolRef.current;
    return (
      t === 'barn_rect' ||
      t === 'pasture_rect' ||
      t === 'arena_rect' ||
      (t === 'zone_paint' && zoneShapeRef.current === 'box')
    );
  };

  const clearRectBuildState = useCallback(() => {
    rectDragStartRef.current = null;
    rectPreviewRef.current = null;
    zoneRectPreviewRef.current = null;
    setRectAnchorTile(null);
  }, []);
  const activeTrackRef = useRef<string | null>(activeTrackId);
  activeTrackRef.current = activeTrackId;
  const trackFootingRef = useRef<'dirt' | 'turf'>(trackFooting);
  trackFootingRef.current = trackFooting;
  const trackHeadingRef = useRef<Rotation>(trackStartHeading);
  trackHeadingRef.current = trackStartHeading;
  const gridRef = useRef(showGrid);
  gridRef.current = showGrid;
  const cutawayRef = useRef(cutawayRoofs);
  cutawayRef.current = cutawayRoofs;
  const overlayRef = useRef(showFacilityOverlay);
  overlayRef.current = showFacilityOverlay;
  const maintOverlayRef = useRef(showMaintenanceOverlay);
  maintOverlayRef.current = showMaintenanceOverlay;
  const selectionRef = useRef<SelectionTarget>(selection);
  selectionRef.current = selection;

  // Hover & drag state
  const hoverTileRef = useRef<TileCoord | null>(null);
  const hoverEdgeRef = useRef<EdgeCoord | null>(null);
  const hoverCheckRef = useRef<ActionResult | null>(null);
  const lastIsoRef = useRef<{ isoX: number; isoY: number } | null>(null);
  const altHeldRef = useRef(false);
  const [cursorTooltip, setCursorTooltip] = useState<{
    x: number;
    y: number;
    text: string;
    valid: boolean;
  } | null>(null);

  const isPanningRef = useRef(false);
  const isPaintingRef = useRef(false);
  const lastDragKeyRef = useRef<string | null>(null);
  const panStartRef = useRef<{ x: number; y: number; camX: number; camY: number }>({
    x: 0,
    y: 0,
    camX: 0,
    camY: 0,
  });
  const activePointersRef = useRef<Map<number, TouchPoint>>(new Map());
  const touchSessionRef = useRef<{
    mode: 'idle' | 'pending_tap' | 'panning' | 'painting' | 'pinching';
    primaryId: number | null;
    startClientX: number;
    startClientY: number;
    startCamX: number;
    startCamY: number;
    maxTravelPx: number;
    hadMultiTouch: boolean;
    paintTimer: number | null;
  }>({
    mode: 'idle',
    primaryId: null,
    startClientX: 0,
    startClientY: 0,
    startCamX: 0,
    startCamY: 0,
    maxTravelPx: 0,
    hadMultiTouch: false,
    paintTimer: null,
  });
  const keysDownRef = useRef<Set<string>>(new Set());

  const updateHover = useCallback((clientX: number, clientY: number, isTouch = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const world = worldRef.current;
    const cam = camRef.current;
    const tool = toolRef.current;
    const def = TOOL_DEFS[tool];

    const tipX = isTouch ? Math.max(8, Math.min(window.innerWidth - 150, clientX - 60)) : clientX + 14;
    const tipY = isTouch ? Math.max(52, clientY - 54) : clientY + 14;

    const { isoX, isoY } = screenToIso(cx, cy, rect.width, rect.height, cam);
    lastIsoRef.current = { isoX, isoY };
    const tile = pickTileAtIso(isoX, isoY, world.heights, cam.rotation, world.size);
    hoverTileRef.current = tile;

    if (tool === 'zone_paint') {
      hoverEdgeRef.current = null;
      rectPreviewRef.current = null;
      hoverCheckRef.current = tile ? { ok: true, cost: 0 } : null;
      const erasing = altHeldRef.current || zoneEraseRef.current;

      if (zoneShapeRef.current === 'box') {
        const startCorner = rectDragStartRef.current ?? rectAnchorRef.current;
        if (tile && startCorner) {
          const minX = Math.max(0, Math.min(startCorner.x, tile.x));
          const maxX = Math.min(world.size - 1, Math.max(startCorner.x, tile.x));
          const minY = Math.max(0, Math.min(startCorner.y, tile.y));
          const maxY = Math.min(world.size - 1, Math.max(startCorner.y, tile.y));
          const tiles: TileCoord[] = [];
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              tiles.push({ x, y });
            }
          }
          const staffer = world.staff.find((s) => s.id === zoneStaffRef.current);
          zoneRectPreviewRef.current = {
            tiles,
            color: staffer?.zoneColor ?? '#45f57a',
            mode: erasing ? 'remove' : 'add',
          };
          const w = maxX - minX + 1;
          const h = maxY - minY + 1;
          setCursorTooltip({
            x: tipX,
            y: tipY,
            text: `${w}×${h} ${erasing ? 'Erase' : 'Assign'} ${tiles.length} tile${tiles.length === 1 ? '' : 's'}`,
            valid: !erasing,
          });
        } else {
          zoneRectPreviewRef.current = null;
          if (tile && !isTouch) {
            setCursorTooltip({
              x: tipX,
              y: tipY,
              text: erasing
                ? 'Drag corner-to-corner: Erase zone'
                : 'Drag corner-to-corner: Assign zone',
              valid: !erasing,
            });
          } else {
            setCursorTooltip(null);
          }
        }
        return;
      }

      zoneRectPreviewRef.current = null;
      if (tile) {
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: erasing ? 'Erase zone tile' : 'Assign zone tile',
          valid: !erasing,
        });
      } else {
        setCursorTooltip(null);
      }
      return;
    }

    zoneRectPreviewRef.current = null;

    if (tool === 'track_start_place') {
      hoverEdgeRef.current = null;
      const check = tile ? canPlaceTrackStart(world, tile.x, tile.y) : null;
      hoverCheckRef.current = check;
      if (tile && check) {
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: check.ok ? `Place Start Gate (-$${check.cost})` : (check.reason ?? 'Invalid'),
          valid: check.ok,
        });
      } else {
        setCursorTooltip(null);
      }
      return;
    }

    if (
      def.target === 'rect' &&
      (tool === 'barn_rect' || tool === 'pasture_rect' || tool === 'arena_rect')
    ) {
      hoverEdgeRef.current = null;
      const startCorner = rectDragStartRef.current ?? rectAnchorRef.current;
      if (tile && startCorner) {
        const plan = planRectBuild(
          world,
          tool,
          startCorner,
          tile,
          quickPastureFenceRef.current,
          cam.rotation,
          tool === 'arena_rect'
            ? { footing: quickArenaFootingRef.current, preset: quickArenaPresetRef.current }
            : undefined
        );
        rectPreviewRef.current = plan;
        hoverCheckRef.current = { ok: plan.ok, cost: plan.cost, reason: plan.reason };
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: plan.ok
            ? `${plan.width}×${plan.height} ${def.shortLabel} (-$${plan.cost.toLocaleString()})`
            : `${plan.width}×${plan.height}: ${plan.reason ?? 'Invalid'}`,
          valid: plan.ok,
        });
      } else {
        rectPreviewRef.current = null;
        hoverCheckRef.current = tile ? { ok: true, cost: 0 } : null;
        if (tile && !isTouch) {
          setCursorTooltip({
            x: tipX,
            y: tipY,
            text: `Drag corner-to-corner: ${def.shortLabel}`,
            valid: true,
          });
        } else {
          setCursorTooltip(null);
        }
      }
      return;
    }

    if (def.target === 'edge') {
      const edge = pickEdgeAtIso(
        isoX,
        isoY,
        world.heights,
        cam.rotation,
        world.size,
        isTouch ? 34 : 26
      );
      hoverEdgeRef.current = edge;
      const check = edge ? canApplyEdgeTool(world, tool, edge) : null;
      hoverCheckRef.current = check;
      if (edge && check) {
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: check.ok ? `${def.shortLabel} (-$${check.cost})` : (check.reason ?? 'Invalid'),
          valid: check.ok,
        });
      } else {
        setCursorTooltip(null);
      }
    } else if (def.target === 'either') {
      const edge = pickExistingEdgeAtIso(isoX, isoY, world, cam.rotation);
      const edgeCheck = edge ? canApplyEdgeTool(world, tool, edge) : null;
      if (edge && edgeCheck?.ok) {
        hoverEdgeRef.current = edge;
        hoverCheckRef.current = edgeCheck;
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: `Remove wall/fence (-$${edgeCheck.cost})`,
          valid: true,
        });
      } else {
        hoverEdgeRef.current = null;
        const tileCheck = tile ? canApplyTileTool(world, tool, tile.x, tile.y) : null;
        hoverCheckRef.current = tileCheck;
        if (tile && tileCheck) {
          const targetObj = world.tiles[tile.y][tile.x].object;
          const label = targetObj
            ? `Remove ${getObjectDisplayName(targetObj.type)} (-$${tileCheck.cost})`
            : `Clear floor/path (-$${tileCheck.cost})`;
          setCursorTooltip({
            x: tipX,
            y: tipY,
            text: tileCheck.ok ? label : (tileCheck.reason ?? 'Nothing to remove'),
            valid: tileCheck.ok,
          });
        } else {
          setCursorTooltip(null);
        }
      }
    } else {
      hoverEdgeRef.current = null;
      if (tool === 'inspect') {
        hoverCheckRef.current = null;
        setCursorTooltip(null);
      } else if (tile) {
        const check = canApplyTileTool(world, tool, tile.x, tile.y, placementFacingRef.current);
        hoverCheckRef.current = check;
        setCursorTooltip({
          x: tipX,
          y: tipY,
          text: check.ok ? `${def.shortLabel} (-$${check.cost})` : (check.reason ?? 'Invalid'),
          valid: check.ok,
        });
      } else {
        hoverCheckRef.current = null;
        setCursorTooltip(null);
      }
    }
  }, []);

  const executeAtHover = useCallback(
    (isTouch = false) => {
      const world = worldRef.current;
      const tool = toolRef.current;
      const def = TOOL_DEFS[tool];

      if (tool === 'inspect') {
        if (lastIsoRef.current) {
          const hitEntity = pickEntityAtIso(
            lastIsoRef.current.isoX,
            lastIsoRef.current.isoY,
            world,
            camRef.current.rotation,
            isTouch ? 10 : 0
          );
          if (hitEntity) {
            setSelection(hitEntity);
            setShowOverview(false);
            if (isCompactRef.current) setMobileDrawer('none');
            return;
          }
        }
        const tile = hoverTileRef.current;
        if (!tile) return;
        const clickedTileData = world.tiles[tile.y]?.[tile.x];
        const clickedRotatable =
          clickedTileData?.object && isRotatableObject(clickedTileData.object.type)
            ? { x: tile.x, y: tile.y }
            : null;
        const selectTarget = (sel: SelectionTarget) => {
          setSelection(sel);
          setInspectedObjectTile(clickedRotatable);
          setShowOverview(false);
          if (isCompactRef.current) setMobileDrawer('none');
        };
        const track = findRaceTrackAtTile(world, tile.x, tile.y);
        if (track) {
          selectTarget({ kind: 'track', id: track.id });
          return;
        }
        const arena = findArenaAtTile(world, tile.x, tile.y);
        if (arena) {
          selectTarget({ kind: 'arena', id: arena.id });
          return;
        }
        const xc = findXcAtTile(world, tile.x, tile.y);
        if (xc) {
          selectTarget({ kind: 'xc', id: xc.id });
          return;
        }
        const trail = findTrailAtTile(world, tile.x, tile.y);
        if (trail) {
          selectTarget({ kind: 'trail', id: trail.id });
          return;
        }
        const barn = findBarnAtTile(world, tile.x, tile.y);
        if (barn) {
          selectTarget({ kind: 'barn', id: barn.id });
          return;
        }
        const pasture = findPastureAtTile(world, tile.x, tile.y);
        if (pasture) {
          selectTarget({ kind: 'pasture', id: pasture.id });
          return;
        }
        selectTarget({ kind: 'tile', x: tile.x, y: tile.y });
        return;
      }

      if (tool === 'track_start_place') {
        const tile = hoverTileRef.current;
        if (!tile) return;
        pushUndoSnapshot();
        const { result, track } = createRaceTrack(
          world,
          tile.x,
          tile.y,
          trackHeadingRef.current,
          trackFootingRef.current
        );
        if (result.ok && track) {
          setActiveTrackId(track.id);
          setTrackBuilderOpen(true);
          setActiveTool('inspect');
          setTouchPaintLock(false);
          setSelection({ kind: 'track', id: track.id });
          setShowOverview(false);
          showToast(`Placed ${track.name} Starting Gate! Snap pieces below.`);
          bumpHud();
        } else if (result.reason) {
          showToast(result.reason);
        }
        return;
      }

      if (tool === 'zone_paint') {
        const tile = hoverTileRef.current;
        const staffId = zoneStaffRef.current;
        if (!tile || !staffId) return;
        const mode = altHeldRef.current || zoneEraseRef.current ? 'remove' : 'add';
        const changed = paintStaffZoneTile(world, staffId, tile.x, tile.y, mode);
        if (changed) bumpHud();
        return;
      }

      if (
        (def.target === 'edge' || (def.target === 'either' && hoverEdgeRef.current)) &&
        hoverEdgeRef.current
      ) {
        const e = hoverEdgeRef.current;
        const key = `e:${e.orientation}:${e.x},${e.y}`;
        if (lastDragKeyRef.current === key) return;
        const preCheck = canApplyEdgeTool(world, tool, e);
        if (!preCheck.ok) {
          if (isTouch && preCheck.reason) showToast(preCheck.reason);
          return;
        }
        if (!strokeSavedRef.current) {
          pushUndoSnapshot();
          strokeSavedRef.current = true;
        }
        const res = applyEdgeTool(world, tool, e);
        if (res.ok) {
          lastDragKeyRef.current = key;
          playSfx(tool === 'bulldoze' ? 'bulldoze' : 'place');
          bumpHud();
        }
        return;
      }

      const tile = hoverTileRef.current;
      if (!tile) return;
      const key = `t:${tile.x},${tile.y}`;
      if (
        lastDragKeyRef.current === key &&
        tool !== 'terrain_raise' &&
        tool !== 'terrain_lower'
      ) {
        return;
      }
      const preCheck = canApplyTileTool(world, tool, tile.x, tile.y, placementFacingRef.current);
      if (!preCheck.ok) {
        if (isTouch && preCheck.reason) showToast(preCheck.reason);
        return;
      }
      if (!strokeSavedRef.current) {
        pushUndoSnapshot();
        strokeSavedRef.current = true;
      }
      const res = applyTileTool(
        world,
        tool,
        tile.x,
        tile.y,
        placementFacingRef.current,
        terrainCliffModeRef.current ? 3 : 1
      );
      if (res.ok) {
        lastDragKeyRef.current = key;
        playSfx(tool === 'bulldoze' ? 'bulldoze' : 'place');
        bumpHud();
      }
    },
    [bumpHud, pushUndoSnapshot, showToast]
  );

  const commitRectBuild = useCallback(
    (start: TileCoord, end: TileCoord) => {
      const tool = toolRef.current;
      const world = worldRef.current;

      if (tool === 'zone_paint') {
        const staffId = zoneStaffRef.current;
        if (!staffId) return;
        const mode = altHeldRef.current || zoneEraseRef.current ? 'remove' : 'add';
        const changed = paintStaffZoneRect(world, staffId, start, end, mode);
        if (changed > 0) {
          playSfx(mode === 'remove' ? 'bulldoze' : 'place');
          const staffer = world.staff.find((s) => s.id === staffId);
          showToast(
            `${mode === 'remove' ? 'Erased' : 'Assigned'} ${changed} tile${changed === 1 ? '' : 's'} ${mode === 'remove' ? 'from' : 'to'} ${staffer?.name ?? 'staff'}'s zone`
          );
          bumpHud();
        }
        return;
      }

      if (tool !== 'barn_rect' && tool !== 'pasture_rect' && tool !== 'arena_rect') return;
      const arenaOpts =
        tool === 'arena_rect'
          ? { footing: quickArenaFootingRef.current, preset: quickArenaPresetRef.current }
          : undefined;
      const plan = planRectBuild(
        world,
        tool,
        start,
        end,
        quickPastureFenceRef.current,
        camRef.current.rotation,
        arenaOpts
      );
      if (!plan.ok) {
        if (plan.reason) showToast(plan.reason);
        return;
      }
      pushUndoSnapshot();
      const res = applyRectBuild(
        world,
        tool,
        start,
        end,
        quickPastureFenceRef.current,
        camRef.current.rotation,
        arenaOpts
      );
      if (res.ok) {
        playSfx('place');
        const label =
          tool === 'barn_rect' ? 'Barn' : tool === 'pasture_rect' ? 'Pasture' : 'Arena';
        showToast(
          `Built ${plan.width}×${plan.height} ${label} (-$${res.cost.toLocaleString()})`
        );
        bumpHud();
      } else if (res.reason) {
        showToast(res.reason);
      }
    },
    [bumpHud, pushUndoSnapshot, showToast]
  );

  // Initialize PixiJS v8 WebGL2 world renderer when in webgl2 mode (auto-falls back to Canvas 2D on failure)
  useEffect(() => {
    preloadIllustratedAtlases(isCompactRef.current);
    if (rendererMode !== 'webgl2') {
      pixiRendererRef.current?.destroy();
      pixiRendererRef.current = null;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    const pixi = new PixiWorldRenderer();
    pixiRendererRef.current = pixi;

    void pixi
      .init(canvas, isCompactRef.current, undefined, () => {
        if (!cancelled) {
          pixiRendererRef.current = null;
          setRendererMode('canvas2d');
        }
      })
      .then((ok) => {
        if (cancelled) {
          pixi.destroy();
          return;
        }
        if (!ok) {
          pixiRendererRef.current = null;
          setRendererMode('canvas2d');
        }
      });

    return () => {
      cancelled = true;
      pixi.destroy();
      if (pixiRendererRef.current === pixi) {
        pixiRendererRef.current = null;
      }
    };
  }, [rendererMode]);

  // Track canvas CSS size via ResizeObserver instead of calling getBoundingClientRect() 60x/sec
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      canvasSizeRef.current.width = rect.width;
      canvasSizeRef.current.height = rect.height;
    };
    syncSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          canvasSizeRef.current.width = entry.contentRect.width;
          canvasSizeRef.current.height = entry.contentRect.height;
        }
      });
      ro.observe(canvas);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, [rendererMode]);

  // Main Render Loop (60 FPS cap on smartphones, paused behind opaque mobile modals) + 10 Hz Simulation Tick + WASD Camera Pan
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastRenderMs = 0;
    let simAccum = 0;
    let hudAccum = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const keys = keysDownRef.current;
      const panSpeed = 480 / camRef.current.zoom;
      if (keys.has('KeyW') || keys.has('ArrowUp')) camRef.current.y -= panSpeed * dt;
      if (keys.has('KeyS') || keys.has('ArrowDown')) camRef.current.y += panSpeed * dt;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) camRef.current.x -= panSpeed * dt;
      if (keys.has('KeyD') || keys.has('ArrowRight')) camRef.current.x += panSpeed * dt;

      const compact = isCompactRef.current;
      simAccum += dt;
      while (simAccum >= 0.1) {
        stepSimulation(worldRef.current, {
          maxGuestsCap: compact ? MOBILE_MAX_GUESTS : DEFAULT_MAX_GUESTS,
        });
        simAccum -= 0.1;
      }

      const hudInterval = compact ? 0.65 : 0.35;
      hudAccum += dt;
      if (hudAccum >= hudInterval) {
        hudAccum = 0;
        if (worldRef.current.clock.speed > 0) {
          bumpHud();
        }
      }

      const hideCanvasBehindModal = compact && openModalRef.current !== 'none';
      const shouldRenderFrame =
        !hideCanvasBehindModal && (!compact || now - lastRenderMs >= 14.5);

      const canvas = canvasRef.current;
      if (canvas && shouldRenderFrame) {
        lastRenderMs = now;
        // Cap DPR on compact/mobile screens (1.5x vs 3x cuts GPU fill-rate by ~75% while staying crisp)
        const maxDpr = isCompactRef.current ? 1.5 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        let viewW = canvasSizeRef.current.width;
        let viewH = canvasSizeRef.current.height;
        if (viewW <= 0 || viewH <= 0) {
          const rect = canvas.getBoundingClientRect();
          viewW = rect.width;
          viewH = rect.height;
          canvasSizeRef.current.width = viewW;
          canvasSizeRef.current.height = viewH;
        }
        // Prune expired floating effects (> 1.8s old)
        if (floatingEffectsRef.current.length > 0) {
          floatingEffectsRef.current = floatingEffectsRef.current.filter(
            (fx) => now - fx.createdAtMs < 1850
          );
        }
        const renderOpts: RenderOptions = {
          showGrid: gridRef.current,
          cutawayRoofs: cutawayRef.current,
          showFacilityOverlay: overlayRef.current,
          showMaintenanceOverlay: maintOverlayRef.current,
          activeTool: toolRef.current,
          placementFacing: placementFacingRef.current,
          zonePaintStaffId: zoneStaffRef.current,
          activeTrackBuildId: activeTrackRef.current,
          hoverTile: hoverTileRef.current,
          hoverEdge: hoverEdgeRef.current,
          hoverCheck: hoverCheckRef.current,
          rectPreview: rectPreviewRef.current,
          zoneRectPreview: zoneRectPreviewRef.current,
          rectAnchor: rectAnchorRef.current,
          selection: selectionRef.current,
          floatingEffects: floatingEffectsRef.current,
          timeSec: now / 1000,
        };

        if (rendererModeRef.current === 'webgl2') {
          const pixi = pixiRendererRef.current;
          if (pixi && pixi.isReady()) {
            pixi.render(
              viewW,
              viewH,
              dpr,
              isCompactRef.current,
              worldRef.current,
              camRef.current,
              renderOpts
            );
          }
        } else {
          const canvas2d = canvas2dRef.current;
          if (!canvas2d) {
            rafId = requestAnimationFrame(frame);
            return;
          }
          const targetW = Math.max(1, Math.round(viewW * dpr));
          const targetH = Math.max(1, Math.round(viewH * dpr));
          if (canvas2d.width !== targetW || canvas2d.height !== targetH) {
            canvas2d.width = targetW;
            canvas2d.height = targetH;
          }
          const ctx = canvas2d.getContext('2d');
          if (ctx) {
            const t2dStart = performance.now();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            renderWorld(ctx, viewW, viewH, worldRef.current, camRef.current, renderOpts);
            const t2dMs = performance.now() - t2dStart;
            canvas.dataset.renderer = 'canvas2d';
            canvas.dataset.frameMs = t2dMs.toFixed(1);
            window.__equineRendererStats = {
              mode: 'canvas2d',
              atlasTier: isCompactRef.current ? '1x' : '2x',
              atlasLoaded: false,
              dpr,
              lastFrameMs: Number(t2dMs.toFixed(2)),
              terrainVertexCount: 0,
              terrainTriCount: 0,
              mapSize: worldRef.current.size,
            };
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [bumpHud]);

  const handleRotatePlacement = useCallback(() => {
    setPlacementFacing((f) => (((f + 1) & 3) as Rotation));
    playSfx('place');
  }, []);

  const handleRotateTileObject = useCallback(
    (x: number, y: number) => {
      const world = worldRef.current;
      const obj = world.tiles[y]?.[x]?.object;
      if (!obj || !isRotatableObject(obj.type)) return;
      pushUndoSnapshot();
      const res = rotateTileObject(world, x, y, 1);
      if (res.ok) {
        playSfx('place');
        bumpHud();
      }
    },
    [bumpHud, pushUndoSnapshot]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') altHeldRef.current = true;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      keysDownRef.current.add(e.code);
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.code === 'KeyQ') {
        camRef.current = rotateCamera(
          camRef.current,
          1,
          worldRef.current.size,
          worldRef.current.heights
        );
      } else if (e.code === 'KeyE') {
        camRef.current = rotateCamera(
          camRef.current,
          -1,
          worldRef.current.size,
          worldRef.current.heights
        );
      } else if (e.code === 'KeyT') {
        const curToolDef = TOOL_DEFS[toolRef.current];
        if (isRotatableObject(curToolDef.object)) {
          handleRotatePlacement();
        } else {
          // Rotate hovered rotatable object first, else currently inspected rotatable object
          const ht = hoverTileRef.current;
          const hObj = ht ? worldRef.current.tiles[ht.y]?.[ht.x]?.object : null;
          if (ht && hObj && isRotatableObject(hObj.type)) {
            handleRotateTileObject(ht.x, ht.y);
          } else {
            const it = inspectedObjectTileRef.current;
            if (it) {
              handleRotateTileObject(it.x, it.y);
            } else if (selectionRef.current?.kind === 'tile') {
              handleRotateTileObject(selectionRef.current.x, selectionRef.current.y);
            }
          }
        }
      } else if (e.code === 'KeyR') {
        setCutawayRoofs((v) => !v);
      } else if (e.code === 'KeyG') {
        setShowGrid((v) => !v);
      } else if (e.code === 'KeyO') {
        setShowFacilityOverlay((v) => !v);
      } else if (e.code === 'KeyM') {
        setShowMaintenanceOverlay((v) => !v);
      } else if (e.code === 'KeyX') {
        setZonePaintStaffId(null);
        clearRectBuildState();
        setActiveTool((cur) => (cur === 'bulldoze' ? 'inspect' : 'bulldoze'));
      } else if (e.code === 'Escape') {
        if (rectDragStartRef.current || rectAnchorRef.current) {
          clearRectBuildState();
          setCursorTooltip(null);
          return;
        }
        setOpenModal('none');
        setZonePaintStaffId(null);
        setActiveTool('inspect');
        setCursorTooltip(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') altHeldRef.current = false;
      keysDownRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleRotatePlacement, handleRotateTileObject, handleUndo]);

  const clearTouchPaintTimer = () => {
    const sess = touchSessionRef.current;
    if (sess.paintTimer !== null) {
      window.clearTimeout(sess.paintTimer);
      sess.paintTimer = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse') {
      altHeldRef.current = e.altKey;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      if (e.button === 2 || e.button === 1) {
        if (e.button === 2 && (rectDragStartRef.current || rectAnchorRef.current)) {
          clearRectBuildState();
          setCursorTooltip(null);
          return;
        }
        isPanningRef.current = true;
        panStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          camX: camRef.current.x,
          camY: camRef.current.y,
        };
        return;
      }
      if (e.button === 0) {
        if (isBoxDragTool()) {
          updateHover(e.clientX, e.clientY, false);
          if (hoverTileRef.current) {
            rectDragStartRef.current = { ...hoverTileRef.current };
            updateHover(e.clientX, e.clientY, false);
          }
          return;
        }
        updateHover(e.clientX, e.clientY, false);
        lastDragKeyRef.current = null;
        strokeSavedRef.current = false;
        isPaintingRef.current = true;
        executeAtHover(false);
        updateHover(e.clientX, e.clientY, false);
      }
      return;
    }

    // Touch / Pen interaction
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    activePointersRef.current.set(e.pointerId, { x: lx, y: ly });

    const sess = touchSessionRef.current;
    if (activePointersRef.current.size === 1) {
      clearTouchPaintTimer();
      sess.primaryId = e.pointerId;
      sess.startClientX = e.clientX;
      sess.startClientY = e.clientY;
      sess.startCamX = camRef.current.x;
      sess.startCamY = camRef.current.y;
      sess.maxTravelPx = 0;
      sess.hadMultiTouch = false;
      sess.mode = 'pending_tap';

      // If Paint Lock is active on a build/bulldoze/zone tool, wait a 75ms grace period
      // so a 2nd finger landing cancels cleanly into pinch-zoom without placing a stray tile.
      if (touchPaintLockRef.current && toolRef.current !== 'inspect') {
        const downClientX = e.clientX;
        const downClientY = e.clientY;
        sess.paintTimer = window.setTimeout(() => {
          sess.paintTimer = null;
          if (
            sess.mode === 'pending_tap' &&
            activePointersRef.current.size === 1 &&
            !sess.hadMultiTouch &&
            touchPaintLockRef.current &&
            toolRef.current !== 'inspect'
          ) {
            sess.mode = 'painting';
            lastDragKeyRef.current = null;
            strokeSavedRef.current = false;
            updateHover(downClientX, downClientY, true);
            if (isBoxDragTool()) {
              if (hoverTileRef.current) {
                rectDragStartRef.current = { ...hoverTileRef.current };
                updateHover(downClientX, downClientY, true);
              }
            } else {
              executeAtHover(true);
              updateHover(downClientX, downClientY, true);
            }
          }
        }, TOUCH_PAINT_GRACE_MS);
      }
    } else if (activePointersRef.current.size >= 2) {
      clearTouchPaintTimer();
      sess.hadMultiTouch = true;
      sess.mode = 'pinching';
      isPaintingRef.current = false;
      rectDragStartRef.current = null;
      rectPreviewRef.current = null;
      zoneRectPreviewRef.current = null;
      hoverTileRef.current = null;
      hoverEdgeRef.current = null;
      setCursorTooltip(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse') {
      altHeldRef.current = e.altKey;
      if (isPanningRef.current) {
        const dx = (e.clientX - panStartRef.current.x) / camRef.current.zoom;
        const dy = (e.clientY - panStartRef.current.y) / camRef.current.zoom;
        camRef.current.x = panStartRef.current.camX - dx;
        camRef.current.y = panStartRef.current.camY - dy;
        return;
      }
      updateHover(e.clientX, e.clientY, false);
      if (isPaintingRef.current && toolRef.current !== 'inspect' && !isBoxDragTool()) {
        if (
          toolRef.current !== 'terrain_raise' &&
          toolRef.current !== 'terrain_lower'
        ) {
          executeAtHover(false);
          updateHover(e.clientX, e.clientY, false);
        }
      }
      return;
    }

    // Touch / Pen move
    const canvas = canvasRef.current;
    if (!canvas || !activePointersRef.current.has(e.pointerId)) return;
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const sess = touchSessionRef.current;

    if (activePointersRef.current.size >= 2) {
      const entries = Array.from(activePointersRef.current.entries());
      const [id1, p1Prev] = entries[0];
      const [id2, p2Prev] = entries[1];
      activePointersRef.current.set(e.pointerId, { x: lx, y: ly });
      const p1Curr = activePointersRef.current.get(id1) ?? p1Prev;
      const p2Curr = activePointersRef.current.get(id2) ?? p2Prev;
      camRef.current = applyTwoFingerGesture(
        camRef.current,
        rect.width,
        rect.height,
        p1Prev,
        p2Prev,
        p1Curr,
        p2Curr
      );
      return;
    }

    activePointersRef.current.set(e.pointerId, { x: lx, y: ly });
    const travel = Math.hypot(
      e.clientX - sess.startClientX,
      e.clientY - sess.startClientY
    );
    sess.maxTravelPx = Math.max(sess.maxTravelPx, travel);

    if (sess.mode === 'pending_tap' && travel > TOUCH_DRAG_THRESHOLD_PX) {
      clearTouchPaintTimer();
      if (touchPaintLockRef.current && toolRef.current !== 'inspect' && !sess.hadMultiTouch) {
        sess.mode = 'painting';
        lastDragKeyRef.current = null;
        strokeSavedRef.current = false;
        updateHover(sess.startClientX, sess.startClientY, true);
        if (isBoxDragTool()) {
          if (hoverTileRef.current) {
            rectDragStartRef.current = { ...hoverTileRef.current };
          }
        } else {
          executeAtHover(true);
        }
      } else {
        // Default: 1-finger drag always pans cleanly!
        sess.mode = 'panning';
      }
    }

    if (sess.mode === 'panning') {
      const dx = (e.clientX - sess.startClientX) / camRef.current.zoom;
      const dy = (e.clientY - sess.startClientY) / camRef.current.zoom;
      camRef.current.x = sess.startCamX - dx;
      camRef.current.y = sess.startCamY - dy;
    } else if (sess.mode === 'painting') {
      updateHover(e.clientX, e.clientY, true);
      if (
        toolRef.current !== 'inspect' &&
        !isBoxDragTool() &&
        toolRef.current !== 'terrain_raise' &&
        toolRef.current !== 'terrain_lower'
      ) {
        executeAtHover(true);
        updateHover(e.clientX, e.clientY, true);
      }
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse') {
      if (e.type === 'pointerup' && rectDragStartRef.current && isBoxDragTool()) {
        updateHover(e.clientX, e.clientY, false);
        const start = rectDragStartRef.current;
        const end = hoverTileRef.current ?? start;
        clearRectBuildState();
        commitRectBuild(start, end);
        updateHover(e.clientX, e.clientY, false);
      } else {
        rectDragStartRef.current = null;
        rectPreviewRef.current = null;
        zoneRectPreviewRef.current = null;
      }
      isPanningRef.current = false;
      isPaintingRef.current = false;
      lastDragKeyRef.current = null;
      strokeSavedRef.current = false;
      return;
    }

    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const sess = touchSessionRef.current;
    clearTouchPaintTimer();
    activePointersRef.current.delete(e.pointerId);

    // If finishing a Paint-Lock rectangle drag on touch, commit the rectangle now!
    if (
      e.type === 'pointerup' &&
      sess.mode === 'painting' &&
      rectDragStartRef.current &&
      isBoxDragTool()
    ) {
      updateHover(e.clientX, e.clientY, true);
      const start = rectDragStartRef.current;
      const end = hoverTileRef.current ?? start;
      clearRectBuildState();
      commitRectBuild(start, end);
    }

    // Clean single tap (no multi-touch, minimal movement) executes tool, inspects, or sets rect corner
    if (
      e.type === 'pointerup' &&
      sess.mode === 'pending_tap' &&
      !sess.hadMultiTouch &&
      sess.maxTravelPx <= TOUCH_DRAG_THRESHOLD_PX
    ) {
      updateHover(e.clientX, e.clientY, true);
      if (isBoxDragTool()) {
        const tapped = hoverTileRef.current;
        if (tapped) {
          if (!rectAnchorRef.current) {
            setRectAnchorTile({ ...tapped });
            showToast(
              toolRef.current === 'zone_paint'
                ? 'Corner 1 set! Tap opposite corner to update work zone.'
                : 'Corner 1 set! Pan if needed, then tap opposite corner to build.'
            );
          } else {
            const start = rectAnchorRef.current;
            clearRectBuildState();
            commitRectBuild(start, tapped);
          }
        }
      } else {
        lastDragKeyRef.current = null;
        strokeSavedRef.current = false;
        executeAtHover(true);
      }
    }

    if (activePointersRef.current.size === 1 && rect) {
      // One finger lifted out of a 2-finger pinch: seamlessly anchor remaining finger as pan
      const [remId, remPt] = Array.from(activePointersRef.current.entries())[0];
      sess.primaryId = remId;
      sess.mode = 'panning';
      sess.hadMultiTouch = true;
      sess.startClientX = rect.left + remPt.x;
      sess.startClientY = rect.top + remPt.y;
      sess.startCamX = camRef.current.x;
      sess.startCamY = camRef.current.y;
      return;
    }

    if (activePointersRef.current.size === 0) {
      sess.mode = 'idle';
      sess.primaryId = null;
      isPaintingRef.current = false;
      lastDragKeyRef.current = null;
      strokeSavedRef.current = false;
      hoverTileRef.current = null;
      hoverEdgeRef.current = null;
      setCursorTooltip(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    camRef.current = zoomCameraAt(
      camRef.current,
      factor,
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height
    );
  };

  const handleSelectCategory = (cat: ToolCategory) => {
    setZonePaintStaffId(null);
    setZoneEraseMode(false);
    clearRectBuildState();
    setActiveCategory(cat);
    const first = Object.values(TOOL_DEFS).find(
      (t) => t.category === cat && t.id !== 'zone_paint' && t.id !== 'track_start_place'
    );
    if (first && !isCompact) setActiveTool(first.id);
  };

  const applyLoadedWorld = useCallback(
    (loaded: WorldState, slotId: SaveSlotId, toastMsg: string) => {
      worldRef.current = loaded;
      camRef.current = createInitialCameraForViewport(loaded.size);
      undoStackRef.current = [];
      setUndoCount(0);
      setZonePaintStaffId(null);
      setZoneEraseMode(false);
      setTouchPaintLock(false);
      clearRectBuildState();
      setMobileDrawer('none');
      setActiveTrackId(null);
      setTrackBuilderOpen(false);
      setLastEventRecord(null);
      setSelection(null);
      setShowOverview(!isCompact);
      setActiveSaveSlotId(slotId);
      showToast(toastMsg);
      bumpHud();
    },
    [bumpHud, clearRectBuildState, isCompact, showToast]
  );

  const handleSaveToSlot = useCallback(
    (slotId: SaveSlotId, customLabel?: string) => {
      const ok = saveWorldToSlot(slotId, worldRef.current, customLabel);
      setSavedAvailable(hasSavedWorld());
      setSaveSlotsVersion((v) => v + 1);
      if (ok) {
        if (slotId !== 'autosave') setActiveSaveSlotId(slotId);
        pushNews(
          worldRef.current,
          `Estate saved (${slotId === 'autosave' ? 'Autosave' : slotId.replace('_', ' ').toUpperCase()}).`,
          'info'
        );
        showToast('Estate saved!');
        bumpHud();
      } else {
        showToast('Failed to save estate.');
      }
    },
    [bumpHud, showToast]
  );

  const handleSave = () => {
    const targetSlot: SaveSlotId =
      activeSaveSlotId && activeSaveSlotId !== 'autosave' ? activeSaveSlotId : 'slot_1';
    handleSaveToSlot(targetSlot);
  };

  // Automatically save the estate every 2 minutes during active play (skipped in ?showcase=1 mode)
  useEffect(() => {
    if (isShowcaseQuery()) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const ok = saveWorldToSlot('autosave', worldRef.current);
      if (ok) {
        setSavedAvailable(true);
        setSaveSlotsVersion((v) => v + 1);
        showToast('Auto-saved estate');
      }
    }, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [showToast]);

  const handleLoadFromSlot = useCallback(
    (slotId: SaveSlotId) => {
      const loaded = loadWorldFromSlot(slotId);
      if (loaded) {
        applyLoadedWorld(loaded, slotId, 'Saved estate loaded!');
      } else {
        showToast('No saved estate found in that slot.');
      }
    },
    [applyLoadedWorld, showToast]
  );

  const handleLoad = () => {
    const recent = loadMostRecentWorldWithSlot();
    if (recent) {
      applyLoadedWorld(recent.world, recent.slotId, 'Most recent saved estate loaded!');
    } else {
      showToast('No saved estate found.');
    }
  };

  const handleStartScenario = (scenarioId: ScenarioId, biome?: BiomeId) => {
    worldRef.current = createFreshEstate(scenarioId, biome);
    camRef.current = createInitialCameraForViewport(worldRef.current.size);
    undoStackRef.current = [];
    setUndoCount(0);
    setZonePaintStaffId(null);
    setZoneEraseMode(false);
    setTouchPaintLock(false);
    clearRectBuildState();
    setMobileDrawer('none');
    setActiveTrackId(null);
    setTrackBuilderOpen(false);
    setLastEventRecord(null);
    setSelection(null);
    setShowOverview(!isCompact);
    playSfx('fanfare');
    showToast(`Started ${worldRef.current.estateName}!`);
    bumpHud();
  };

  const handleReset = () => {
    setOpenModal('scenarios');
  };

  const handleStartZonePaint = (staffId: string) => {
    setZonePaintStaffId(staffId);
    setZoneEraseMode(false);
    clearRectBuildState();
    setActiveTool('zone_paint');
    setMobileDrawer('none');
    if (isCompact) {
      setSelection(null);
      setShowOverview(false);
    } else {
      setSelection({ kind: 'staff', id: staffId });
      setShowOverview(false);
    }
  };

  const world = worldRef.current;
  const activeZoneStaff = zonePaintStaffId
    ? world.staff.find((s) => s.id === zonePaintStaffId) ?? null
    : null;

  return (
    <div className={`game-shell ${isCompact ? 'is-compact' : ''}`}>
      <div
        ref={canvasRef}
        className={`game-canvas ${activeTool === 'inspect' ? 'inspect-cursor' : ''}`}
        style={{ position: 'relative' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !isPanningRef.current && !isPaintingRef.current) {
            hoverTileRef.current = null;
            hoverEdgeRef.current = null;
            setCursorTooltip(null);
          }
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {rendererMode === 'canvas2d' && (
          <canvas
            ref={canvas2dRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              display: 'block',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>

      <div className="hud-layer">
        <TopBar
          world={world}
          isInspectActive={activeTool === 'inspect'}
          isBulldozeActive={activeTool === 'bulldoze'}
          canUndo={undoCount > 0}
          showGrid={showGrid}
          cutawayRoofs={cutawayRoofs}
          showFacilityOverlay={showFacilityOverlay}
          showMaintenanceOverlay={showMaintenanceOverlay}
          audioMuted={audioMutedState}
          hasSave={savedAvailable}
          isCompact={isCompact}
          isMenuOpen={mobileDrawer === 'menu'}
          onToggleMobileMenu={() => {
            setSelection(null);
            setShowOverview(false);
            setMobileDrawer((d) => (d === 'menu' ? 'none' : 'menu'));
          }}
          onSetSpeed={(spd) => {
            world.clock.speed = spd;
            bumpHud();
          }}
          onOpenHorseMarket={() => {
            setHorseModalInitialTab('herd');
            setOpenModal('horses');
          }}
          onOpenStaffModal={() => setOpenModal('staff')}
          onOpenFeedRoom={() => setOpenModal('feed')}
          onOpenFinanceModal={(tab = 'ledger') => {
            if (tab === 'boarding') {
              setHorseModalInitialTab('boarding');
              setOpenModal('horses');
              return;
            }
            setFinanceInitialTab(tab);
            setOpenModal('finance');
          }}
          onOpenEventsModal={() => setOpenModal('events')}
          onOpenNewsModal={() => setOpenModal('news')}
          onOpenScenariosModal={() => setOpenModal('scenarios')}
          onOpenSaveSlots={() => {
            setSaveSlotsVersion((v) => v + 1);
            setOpenModal('saves');
          }}
          onToggleAudio={() => {
            const next = !audioMutedState;
            setAudioMuted(next);
            setAudioMutedState(next);
          }}
          onSelectInspect={() => {
            setZonePaintStaffId(null);
            clearRectBuildState();
            setActiveTool('inspect');
            setCursorTooltip(null);
          }}
          onToggleBulldoze={() => {
            setZonePaintStaffId(null);
            clearRectBuildState();
            setActiveTool((cur) => (cur === 'bulldoze' ? 'inspect' : 'bulldoze'));
          }}
          onUndo={handleUndo}
          onRotateCamera={(d) => {
            camRef.current = rotateCamera(
              camRef.current,
              d === 1 ? -1 : 1,
              worldRef.current.size,
              worldRef.current.heights
            );
          }}
          onZoomCamera={(f) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            camRef.current = zoomCameraAt(
              camRef.current,
              f,
              rect.width / 2,
              rect.height / 2,
              rect.width,
              rect.height
            );
          }}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onToggleCutaway={() => setCutawayRoofs((v) => !v)}
          onToggleOverlay={() => setShowFacilityOverlay((v) => !v)}
          onToggleMaintenance={() => setShowMaintenanceOverlay((v) => !v)}
          onOpenOverview={() => {
            setSelection(null);
            setShowOverview(true);
          }}
          onSave={handleSave}
          onLoad={handleLoad}
          onReset={handleReset}
        />

        <div className="hud-middle">
          {(!isCompact || mobileDrawer === 'build') && (
            <BuildToolbar
              activeCategory={activeCategory}
              activeTool={activeTool}
              biome={world.biome}
              placementFacing={placementFacing}
              quickPastureFence={quickPastureFence}
              quickArenaFooting={quickArenaFooting}
              quickArenaPreset={quickArenaPreset}
              terrainCliffMode={terrainCliffMode}
              isCompact={isCompact}
              onSelectCategory={handleSelectCategory}
              onSelectTool={(t) => {
                setZonePaintStaffId(null);
                setZoneEraseMode(false);
                clearRectBuildState();
                setActiveTool(t);
                if (isCompact) {
                  setMobileDrawer('none');
                  setSelection(null);
                  setShowOverview(false);
                }
              }}
              onRotatePlacement={handleRotatePlacement}
              onChangeQuickPastureFence={setQuickPastureFence}
              onChangeQuickArenaFooting={setQuickArenaFooting}
              onChangeQuickArenaPreset={setQuickArenaPreset}
              onChangeTerrainCliffMode={setTerrainCliffMode}
              onOpenTrackBuilder={() => {
                setZonePaintStaffId(null);
                setZoneEraseMode(false);
                clearRectBuildState();
                setActiveTrackId(null);
                setTrackBuilderOpen(true);
                setActiveTool('track_start_place');
                if (isCompact) {
                  setMobileDrawer('none');
                  setSelection(null);
                  setShowOverview(false);
                }
              }}
              onCloseDrawer={() => setMobileDrawer('none')}
            />
          )}

          <InspectorWindow
            world={world}
            selection={selection}
            inspectedObjectTile={inspectedObjectTile}
            showOverview={showOverview}
            isCompact={isCompact}
            onSelect={(sel) => {
              setSelection(sel);
              setInspectedObjectTile(null);
              setShowOverview(false);
            }}
            onRotateTileObject={handleRotateTileObject}
            onRenameBarn={(id, name) => {
              const b = world.barns.find((x) => x.id === id);
              if (b) {
                b.name = name;
                bumpHud();
              }
            }}
            onChangeBarnFeedPlan={(id, plan: FeedPlan) => {
              const b = world.barns.find((x) => x.id === id);
              if (b) {
                b.defaultFeedPlan = plan;
                bumpHud();
              }
            }}
            onQuickRepairBarn={(id) => {
              const res = quickRepairBarnWalls(world, id);
              showToast(res.ok ? `Repaired barn walls (-$${res.cost})` : (res.reason ?? 'No repairs needed'));
              bumpHud();
            }}
            onRenamePasture={(id, name) => {
              const p = world.pastures.find((x) => x.id === id);
              if (p) {
                p.name = name;
                bumpHud();
              }
            }}
            onTogglePastureTreats={(id) => {
              const p = world.pastures.find((x) => x.id === id);
              if (p) {
                p.allowGuestTreats = !p.allowGuestTreats;
                showToast(
                  p.allowGuestTreats
                    ? `Guest treats enabled for ${p.name}`
                    : `Posted "No Guest Feeding" sign on ${p.name}`
                );
                bumpHud();
              }
            }}
            onQuickRepairPasture={(id) => {
              const res = quickRepairPastureFences(world, id);
              showToast(
                res.ok ? `Repaired pasture fences (-$${res.cost})` : (res.reason ?? 'No repairs needed')
              );
              bumpHud();
            }}
            onRenameCourse={(kind, id, name) => {
              const list =
                kind === 'arena'
                  ? world.arenas
                  : kind === 'trail'
                    ? world.trails
                    : kind === 'xc'
                      ? world.xcCourses
                      : world.raceTracks;
              const item = list?.find((c) => c.id === id);
              if (item) {
                item.name = name;
                bumpHud();
              }
            }}
            onToggleTestRide={(kind, id) => {
              const list =
                kind === 'arena'
                  ? world.arenas
                  : kind === 'trail'
                    ? world.trails
                    : kind === 'xc'
                      ? world.xcCourses
                      : world.raceTracks;
              const item = list?.find((c) => c.id === id);
              if (item) {
                item.testRideActive = !item.testRideActive;
                bumpHud();
              }
            }}
            onEditRaceTrack={(trackId) => {
              setActiveTrackId(trackId);
              setTrackBuilderOpen(true);
              setActiveTool('inspect');
            }}
            onDeleteRaceTrack={(trackId) => {
              pushUndoSnapshot();
              const res = deleteRaceTrack(world, trackId);
              if (res.ok) {
                if (activeTrackId === trackId) {
                  setActiveTrackId(null);
                  setTrackBuilderOpen(false);
                }
                setSelection(null);
                setShowOverview(true);
                showToast('Race Track deleted');
                bumpHud();
              }
            }}
            onRenameHorse={(id, name) => {
              const h = world.horses.find((x) => x.id === id);
              if (h) {
                h.name = name;
                bumpHud();
              }
            }}
            onAssignHorseStall={(horseId, stall) => {
              const res = assignHorseStall(world, horseId, stall);
              if (!res.ok && res.reason) showToast(res.reason);
              bumpHud();
            }}
            onAssignHorsePasture={(horseId, pastureId) => {
              const res = assignHorsePasture(world, horseId, pastureId);
              if (!res.ok && res.reason) showToast(res.reason);
              bumpHud();
            }}
            onSetHorseShoe={(horseId, shoe: ShoeType) => {
              setHorseDesiredShoe(world, horseId, shoe);
              showToast('Farrier shoe preference updated!');
              bumpHud();
            }}
            onSetHorseFeedPlan={(horseId, plan: FeedPlan | null) => {
              const h = world.horses.find((x) => x.id === horseId);
              if (h) {
                h.feedPlanOverride = plan;
                bumpHud();
              }
            }}
            onGiveTreat={(horseId, treat: TreatType) => {
              const h = world.horses.find((x) => x.id === horseId);
              const res = giveTreatToHorse(world, horseId, treat);
              if (res.ok && h) {
                playSfx('treat');
                floatingEffectsRef.current.push({
                  id: world.nextId++,
                  x: h.x,
                  y: h.y,
                  text: res.effectText ?? '❤️',
                  color: res.effectColor ?? '#ff8a2b',
                  createdAtMs: performance.now(),
                });
                if (res.warning) showToast(res.warning);
                bumpHud();
              } else if (res.reason) {
                showToast(res.reason);
              }
            }}
            onSwapHorseForRecovery={(horseId) => {
              const res = swapHealthyHorseForRecovery(world, horseId);
              showToast(res.ok ? 'Swapped healthy horse to pasture for recovery!' : (res.reason ?? 'No swap available'));
              bumpHud();
            }}
            onGeldStallion={(horseId) => {
              const res = geldStallion(world, horseId);
              showToast(res.ok ? 'Stallion gelded (+6 Temperament)!' : (res.reason ?? 'Cannot geld stallion'));
              bumpHud();
            }}
            onSellHorse={(horseId) => {
              const res = sellHorse(world, horseId);
              if (res.ok) {
                setSelection(null);
                setShowOverview(true);
                showToast('Horse sold!');
                bumpHud();
              } else if (res.reason) {
                showToast(res.reason);
              }
            }}
            onSetGroundskeeperDuty={(staffId, duty: keyof GroundskeeperDuties, enabled) => {
              setGroundskeeperDuty(world, staffId, duty, enabled);
              bumpHud();
            }}
            onSetStablehandDuty={(staffId, duty: keyof StablehandDuties, enabled) => {
              setStablehandDuty(world, staffId, duty, enabled);
              bumpHud();
            }}
            onSetTrainerDuty={(staffId, duty: keyof TrainerDuties, enabled) => {
              setTrainerDuty(world, staffId, duty, enabled);
              bumpHud();
            }}
            onStartZonePaint={handleStartZonePaint}
            onClearStaffZone={(staffId) => {
              clearStaffZone(world, staffId);
              showToast('Work zone cleared (whole estate)');
              bumpHud();
            }}
            onFireStaff={(staffId) => {
              fireStaff(world, staffId);
              if (zonePaintStaffId === staffId) {
                setZonePaintStaffId(null);
                setActiveTool('inspect');
              }
              setSelection(null);
              setShowOverview(true);
              bumpHud();
            }}
            onShowOverview={() => {
              setSelection(null);
              setShowOverview(true);
            }}
            onOpenHerd={() => {
              setHorseModalInitialTab('herd');
              setOpenModal('horses');
            }}
            onOpenStaffRoster={() => {
              setOpenModal('staff');
            }}
            onClose={() => {
              setSelection(null);
              setShowOverview(false);
            }}
          />
        </div>

        {(!isCompact ||
          (mobileDrawer === 'none' && !selection && !showOverview && !trackBuilderOpen)) && (
          <NewsTicker
            latest={world.news[0]}
            totalCount={world.news.length}
            isCompact={isCompact}
            onOpenNews={() => setOpenModal('news')}
          />
        )}

        {isCompact && (
          <MobileBottomBar
            world={world}
            activeTool={activeTool}
            activeDrawer={mobileDrawer}
            canUndo={undoCount > 0}
            touchPaintLock={touchPaintLock}
            quickPastureFence={quickPastureFence}
            quickArenaFooting={quickArenaFooting}
            quickArenaPreset={quickArenaPreset}
            terrainCliffMode={terrainCliffMode}
            hasRectAnchor={rectAnchorTile !== null}
            cutawayRoofs={cutawayRoofs}
            showFacilityOverlay={showFacilityOverlay}
            showMaintenanceOverlay={showMaintenanceOverlay}
            showGrid={showGrid}
            audioMuted={audioMutedState}
            hasSave={savedAvailable}
            onToggleDrawer={(drawer) => {
              if (drawer !== 'none') {
                setSelection(null);
                setShowOverview(false);
              }
              setMobileDrawer(drawer);
            }}
            onSelectInspect={() => {
              setZonePaintStaffId(null);
              setZoneEraseMode(false);
              setTouchPaintLock(false);
              clearRectBuildState();
              setActiveTool('inspect');
              setMobileDrawer('none');
              setCursorTooltip(null);
            }}
            onToggleBulldoze={() => {
              setZonePaintStaffId(null);
              setZoneEraseMode(false);
              clearRectBuildState();
              setMobileDrawer('none');
              setSelection(null);
              setShowOverview(false);
              setActiveTool((cur) => {
                const next = cur === 'bulldoze' ? 'inspect' : 'bulldoze';
                if (next === 'inspect') setTouchPaintLock(false);
                return next;
              });
            }}
            onUndo={handleUndo}
            onTogglePaintLock={() => setTouchPaintLock((v) => !v)}
            onCycleQuickPastureFence={() =>
              setQuickPastureFence((cur) =>
                cur === 'fence_wood'
                  ? 'fence_white'
                  : cur === 'fence_white'
                    ? 'fence_stone'
                    : 'fence_wood'
              )
            }
            onCycleQuickArenaFooting={() =>
              setQuickArenaFooting((cur) => (cur === 'sand' ? 'fiber_sand' : 'sand'))
            }
            onCycleQuickArenaPreset={() =>
              setQuickArenaPreset((cur) =>
                cur === 'empty' ? 'dressage' : cur === 'dressage' ? 'jumping' : 'empty'
              )
            }
            onToggleTerrainCliffMode={() => setTerrainCliffMode((v) => !v)}
            onCancelRectAnchor={clearRectBuildState}
            onRotateCamera={(d) => {
              camRef.current = rotateCamera(
                camRef.current,
                d === 1 ? -1 : 1,
                worldRef.current.size,
                worldRef.current.heights
              );
            }}
            onToggleCutaway={() => setCutawayRoofs((v) => !v)}
            onToggleOverlay={() => setShowFacilityOverlay((v) => !v)}
            onToggleMaintenance={() => setShowMaintenanceOverlay((v) => !v)}
            onToggleGrid={() => setShowGrid((v) => !v)}
            onToggleAudio={() => {
              const next = !audioMutedState;
              setAudioMuted(next);
              setAudioMutedState(next);
            }}
            onOpenOverview={() => {
              setSelection(null);
              setShowOverview(true);
            }}
            onOpenHorseMarket={() => {
              setHorseModalInitialTab('herd');
              setOpenModal('horses');
            }}
            onOpenBoarders={() => {
              setHorseModalInitialTab('boarding');
              setOpenModal('horses');
            }}
            onOpenStaffModal={() => setOpenModal('staff')}
            onOpenFeedRoom={() => setOpenModal('feed')}
            onOpenFinanceModal={(tab = 'ledger') => {
              if (tab === 'boarding') {
                setHorseModalInitialTab('boarding');
                setOpenModal('horses');
                return;
              }
              setFinanceInitialTab(tab);
              setOpenModal('finance');
            }}
            onOpenEventsModal={() => setOpenModal('events')}
            onOpenNewsModal={() => setOpenModal('news')}
            onOpenScenariosModal={() => setOpenModal('scenarios')}
            onOpenSaveSlots={() => {
              setSaveSlotsVersion((v) => v + 1);
              setOpenModal('saves');
            }}
            onSave={handleSave}
            onLoad={handleLoad}
            onReset={handleReset}
          />
        )}
      </div>

      {activeZoneStaff && activeTool === 'zone_paint' && (
        <div className={`zone-banner ${isCompact ? 'zone-banner-mobile' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="zone-swatch" style={{ background: activeZoneStaff.zoneColor }} />
            <span className="zone-banner-text">
              {rectAnchorTile
                ? `Tap 2nd corner for ${activeZoneStaff.name}`
                : (
                  <>
                    Zone: <strong>{activeZoneStaff.name}</strong>
                    {!isCompact &&
                      (zonePaintShape === 'box'
                        ? ' (Drag box · Alt+Drag erases · Right-click cancels)'
                        : ' (Brush drag · Alt+Drag erases)')}
                  </>
                )}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <button
              className={`rct-btn ${zonePaintShape === 'box' ? 'active-accent' : ''}`}
              onClick={() => {
                clearRectBuildState();
                setZonePaintShape('box');
              }}
              title="Drag a rectangular box (or tap 2 corners on touch)"
            >
              📐 Box
            </button>
            <button
              className={`rct-btn ${zonePaintShape === 'brush' ? 'active-accent' : ''}`}
              onClick={() => {
                clearRectBuildState();
                setZonePaintShape('brush');
              }}
              title="Freehand single-tile brush painting"
            >
              🖌️ Brush
            </button>
            <button
              className={`rct-btn ${!zoneEraseMode ? 'active-accent' : ''}`}
              onClick={() => setZoneEraseMode(false)}
              title="Add tiles to work zone"
            >
              ➕ Add
            </button>
            <button
              className={`rct-btn ${zoneEraseMode ? 'danger' : ''}`}
              onClick={() => setZoneEraseMode(true)}
              title="Erase tiles from work zone"
            >
              ➖ Erase
            </button>
            {rectAnchorTile && (
              <button className="rct-btn danger" onClick={clearRectBuildState}>
                Cancel
              </button>
            )}
            {isCompact && (
              <button
                className={`rct-btn ${touchPaintLock ? 'active-accent' : ''}`}
                onClick={() => setTouchPaintLock((v) => !v)}
                title="Drag to paint zone directly instead of panning"
              >
                {touchPaintLock ? '🖌️ Paint' : '✋ Pan'}
              </button>
            )}
            <button
              className="rct-btn active-accent"
              onClick={() => {
                clearRectBuildState();
                setZonePaintStaffId(null);
                setZoneEraseMode(false);
                setTouchPaintLock(false);
                setActiveTool('inspect');
                setCursorTooltip(null);
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {trackBuilderOpen && (
        <TrackBuilderPanel
          world={world}
          activeTrack={
            activeTrackId ? (world.raceTracks?.find((t) => t.id === activeTrackId) ?? null) : null
          }
          footing={trackFooting}
          startHeading={trackStartHeading}
          isCompact={isCompact}
          onChangeFooting={setTrackFooting}
          onChangeStartHeading={setTrackStartHeading}
          onAddPiece={(piece: TrackPieceType) => {
            if (!activeTrackId) return;
            pushUndoSnapshot();
            const res = addTrackPiece(world, activeTrackId, piece);
            if (!res.ok && res.reason) showToast(res.reason);
            bumpHud();
          }}
          onUndoPiece={() => {
            if (!activeTrackId) return;
            const res = undoLastTrackPiece(world, activeTrackId);
            if (!res.ok && res.reason) showToast(res.reason);
            bumpHud();
          }}
          onToggleTestRide={() => {
            if (!activeTrackId) return;
            const tr = world.raceTracks?.find((t) => t.id === activeTrackId);
            if (tr) {
              tr.testRideActive = !tr.testRideActive;
              bumpHud();
            }
          }}
          onDeleteTrack={() => {
            if (!activeTrackId) return;
            pushUndoSnapshot();
            deleteRaceTrack(world, activeTrackId);
            setActiveTrackId(null);
            setTrackBuilderOpen(false);
            setSelection(null);
            setShowOverview(true);
            bumpHud();
          }}
          onClose={() => {
            setTrackBuilderOpen(false);
            setActiveTrackId(null);
            if (activeTool === 'track_start_place') setActiveTool('inspect');
          }}
        />
      )}

      {openModal === 'horses' && (
        <HorseMarketModal
          world={world}
          initialTab={horseModalInitialTab}
          onBuyHorse={(listingId) => {
            const res = buyMarketHorse(world, listingId);
            if (res.ok) {
              const newest = world.horses[world.horses.length - 1];
              showToast(`Purchased ${newest?.name ?? 'horse'}!`);
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onVetExam={(listingId) => {
            const res = vetExamineListing(world, listingId);
            if (res.ok) {
              showToast('Pre-purchase vet exam completed!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onRefreshMarket={() => {
            const res = manualRefreshMarket(world);
            if (res.ok) {
              showToast('Horse Market refreshed!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onSellHorse={(horseId) => {
            const res = sellHorse(world, horseId);
            if (res.ok) {
              showToast('Horse sold!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onInspectHorse={(horseId) => {
            setSelection({ kind: 'horse', id: horseId });
            setShowOverview(false);
          }}
          onBreedHorse={(damId, sireChoice) => {
            const res = startBreeding(world, damId, sireChoice);
            if (res.ok) {
              playSfx('fanfare');
              showToast('Breeding scheduled! Foal arriving in 10 days.');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onAcceptBoarding={(id) => {
            const res = acceptBoardingInquiry(world, id);
            showToast(res.ok ? 'Accepted new horse boarder!' : (res.reason ?? 'Cannot accept'));
            bumpHud();
          }}
          onCancelBoarding={(id) => {
            cancelBoardingContract(world, id, false);
            showToast('Boarding contract ended');
            bumpHud();
          }}
          onRefreshInquiries={() => {
            const res = manualRefreshBoardingInquiries(world);
            if (res.ok) {
              showToast('Refreshed prospective boarder inquiries!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'staff' && (
        <StaffModal
          world={world}
          onHireStaff={(role: StaffRole, skill: number) => {
            const res = hireStaff(world, role, skill);
            if (res.ok) {
              showToast(`Hired ${role}!`);
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onFireStaff={(staffId) => {
            fireStaff(world, staffId);
            if (zonePaintStaffId === staffId) {
              setZonePaintStaffId(null);
              setActiveTool('inspect');
            }
            bumpHud();
          }}
          onSetGroundskeeperDuty={(staffId, duty: keyof GroundskeeperDuties, enabled) => {
            setGroundskeeperDuty(world, staffId, duty, enabled);
            bumpHud();
          }}
          onSetStablehandDuty={(staffId, duty: keyof StablehandDuties, enabled) => {
            setStablehandDuty(world, staffId, duty, enabled);
            bumpHud();
          }}
          onSetTrainerDuty={(staffId, duty: keyof TrainerDuties, enabled) => {
            setTrainerDuty(world, staffId, duty, enabled);
            bumpHud();
          }}
          onStartZonePaint={handleStartZonePaint}
          onClearZone={(staffId) => {
            clearStaffZone(world, staffId);
            bumpHud();
          }}
          onInspectStaff={(staffId) => {
            setSelection({ kind: 'staff', id: staffId });
            setShowOverview(false);
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'feed' && (
        <FeedRoomModal
          world={world}
          onBuyFeed={(item: FeedItemKey, qty: number) => {
            const res = buyBulkFeed(world, item, qty);
            if (res.ok) {
              showToast(`Bought feed (-$${res.cost})`);
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onToggleAutoRestock={(enabled) => {
            world.feedInventory.autoRestock = enabled;
            bumpHud();
          }}
          onChangeEstateDefaultPlan={(plan) => {
            world.estateDefaultFeedPlan = plan;
            bumpHud();
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'finance' && (
        <FinanceModal
          world={world}
          initialTab={financeInitialTab}
          onUpdatePricing={(next) => {
            world.pricing = next;
            bumpHud();
          }}
          onToggleEstateOpen={() => {
            world.estateOpen = !world.estateOpen;
            showToast(world.estateOpen ? 'Estate is now OPEN to equestrians!' : 'Estate CLOSED to new visitors');
            bumpHud();
          }}
          onBorrowLoan={() => {
            const res = borrowLoan(world);
            showToast(res.ok ? 'Borrowed $5,000 from bank' : (res.reason ?? 'Loan denied'));
            bumpHud();
          }}
          onRepayLoan={() => {
            const res = repayLoan(world);
            showToast(res.ok ? 'Repaid loan installment!' : (res.reason ?? 'Cannot repay'));
            bumpHud();
          }}
          onAcceptBoarding={(id) => {
            const res = acceptBoardingInquiry(world, id);
            showToast(res.ok ? 'Accepted new horse boarder!' : (res.reason ?? 'Cannot accept'));
            bumpHud();
          }}
          onCancelBoarding={(id) => {
            cancelBoardingContract(world, id, false);
            showToast('Boarding contract ended');
            bumpHud();
          }}
          onRefreshInquiries={() => {
            const res = manualRefreshBoardingInquiries(world);
            if (res.ok) {
              showToast('Refreshed prospective boarder inquiries!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onOpenBoarders={() => {
            setHorseModalInitialTab('boarding');
            setOpenModal('horses');
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'events' && (
        <EventsModal
          world={world}
          lastRecord={lastEventRecord}
          onHostEvent={(
            discipline: CompetitionDiscipline,
            courseId: string,
            tier: CompetitionTier,
            enteredHorseIds: string[]
          ) => {
            const res = hostCompetition(world, discipline, courseId, tier, enteredHorseIds);
            if (res.ok && res.record) {
              setLastEventRecord(res.record);
              playSfx(res.wonRibbon ? 'fanfare' : 'cash');
              showToast(
                res.wonRibbon
                  ? `🏆 Won a ribbon at ${res.record.name}!`
                  : `Hosted ${res.record.name} (+$${res.record.eventRevenue})`
              );
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'scenarios' && (
        <ScenariosModal
          world={world}
          onStartScenario={handleStartScenario}
          onClose={() => setOpenModal('none')}
        />
      )}

      {openModal === 'news' && (
        <NewsDrawerModal news={world.news} onClose={() => setOpenModal('none')} />
      )}

      {openModal === 'saves' && (
        <SaveSlotsModal
          key={saveSlotsVersion}
          slots={listSaveSlots()}
          activeSlotId={activeSaveSlotId}
          onSaveToSlot={(slotId, label) => {
            handleSaveToSlot(slotId, label);
          }}
          onLoadFromSlot={(slotId) => {
            handleLoadFromSlot(slotId);
            setOpenModal('none');
          }}
          onDeleteSlot={(slotId) => {
            deleteSaveSlot(slotId);
            setSavedAvailable(hasSavedWorld());
            setSaveSlotsVersion((v) => v + 1);
            if (activeSaveSlotId === slotId) setActiveSaveSlotId(null);
            showToast('Save slot deleted.');
          }}
          onRenameSlot={(slotId, newLabel) => {
            renameSaveSlot(slotId, newLabel);
            setSaveSlotsVersion((v) => v + 1);
          }}
          onClose={() => setOpenModal('none')}
        />
      )}

      {world.pendingWorldEvent && !isShowcaseQuery() && (
        <WorldEventModal
          event={world.pendingWorldEvent}
          cash={world.cash}
          onSelectChoice={(choiceId) => {
            const res = resolveWorldEventChoice(world, choiceId);
            if (res.ok) {
              if (choiceId !== 'decline') playSfx('fanfare');
              showToast(res.outcomeText ?? 'Decision recorded!');
              bumpHud();
            } else if (res.reason) {
              showToast(res.reason);
            }
          }}
        />
      )}

      {cursorTooltip && (
        <div
          className={`cursor-tooltip ${cursorTooltip.valid ? 'valid' : 'invalid'}`}
          style={{ left: cursorTooltip.x, top: cursorTooltip.y }}
        >
          {cursorTooltip.text}
        </div>
      )}

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
}

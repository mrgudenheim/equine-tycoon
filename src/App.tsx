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
import { renderWorld } from './render/renderer';
import { TOOL_DEFS } from './sim/config';
import { startBreeding } from './sim/entities/breeding';
import {
  assignHorsePasture,
  assignHorseStall,
  buyMarketHorse,
  manualRefreshMarket,
  sellHorse,
  setHorseDesiredShoe,
  vetExamineListing,
} from './sim/entities/horseSim';
import {
  clearStaffZone,
  fireStaff,
  hireStaff,
  paintStaffZoneTile,
  setGroundskeeperDuty,
} from './sim/entities/staffSim';
import {
  acceptBoardingInquiry,
  borrowLoan,
  cancelBoardingContract,
  refreshBoardingInquiries,
  repayLoan,
} from './sim/systems/economy';
import {
  quickRepairBarnWalls,
  quickRepairPastureFences,
} from './sim/systems/maintenance';
import { createScenarioWorld } from './sim/persistence/scenarios';
import {
  deserializeWorld,
  hasSavedWorld,
  loadWorldFromLocalStorage,
  saveWorldToLocalStorage,
  serializeWorld,
} from './sim/persistence/serializer';
import { hostCompetition } from './sim/systems/competitions';
import {
  buyBulkFeed,
  giveTreatToHorse,
  type FeedItemKey,
} from './sim/systems/nutrition';
import { stepSimulation } from './sim/systems/simulation';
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
  Rotation,
  ScenarioId,
  SelectionTarget,
  ShoeType,
  StaffRole,
  TileCoord,
  ToolCategory,
  TrackPieceType,
  TreatType,
  WorldState,
} from './sim/types';
import { findArenaAtTile } from './sim/world/arenaBuilder';
import { findBarnAtTile } from './sim/world/barnBuilder';
import {
  applyEdgeTool,
  applyTileTool,
  canApplyEdgeTool,
  canApplyTileTool,
  pushNews,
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
import { createShowcaseEstate } from './trailer/showcaseWorld';
import { BuildToolbar } from './ui/BuildToolbar';
import { EventsModal } from './ui/EventsModal';
import { FeedRoomModal } from './ui/FeedRoomModal';
import { FinanceModal } from './ui/FinanceModal';
import { HorseMarketModal } from './ui/HorseMarketModal';
import { InspectorWindow } from './ui/InspectorWindow';
import { NewsTicker } from './ui/NewsTicker';
import { ScenariosModal } from './ui/ScenariosModal';
import { StaffModal } from './ui/StaffModal';
import { TopBar } from './ui/TopBar';
import { TrackBuilderPanel } from './ui/TrackBuilderPanel';

void _unusedInit;

function createFreshEstate(
  scenario: ScenarioId = 'riding_school',
  biome?: BiomeId
): WorldState {
  return createScenarioWorld(scenario, biome);
}

function createInitialAppWorld(): WorldState {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('showcase') === '1') {
      return createShowcaseEstate().world;
    }
  }
  return createFreshEstate();
}

export function App() {
  const worldRef = useRef<WorldState>(createInitialAppWorld());
  const camRef = useRef<CameraState>(createInitialCamera(worldRef.current.size));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [, setRenderTick] = useState(0);
  const bumpHud = useCallback(() => setRenderTick((n) => n + 1), []);

  const [activeCategory, setActiveCategory] = useState<ToolCategory>('barn');
  const [activeTool, setActiveTool] = useState<BuildTool>('barn_floor');
  const [zonePaintStaffId, setZonePaintStaffId] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [cutawayRoofs, setCutawayRoofs] = useState(false);
  const [showFacilityOverlay, setShowFacilityOverlay] = useState(true);
  const [showMaintenanceOverlay, setShowMaintenanceOverlay] = useState(false);
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [showOverview, setShowOverview] = useState(true);
  const [openModal, setOpenModal] = useState<
    'none' | 'horses' | 'staff' | 'feed' | 'finance' | 'events' | 'scenarios'
  >('none');
  const [financeInitialTab, setFinanceInitialTab] = useState<'ledger' | 'pricing' | 'boarding'>('ledger');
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
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > 40) {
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
  const keysDownRef = useRef<Set<string>>(new Set());

  const updateHover = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const world = worldRef.current;
    const cam = camRef.current;
    const tool = toolRef.current;
    const def = TOOL_DEFS[tool];

    const { isoX, isoY } = screenToIso(cx, cy, rect.width, rect.height, cam);
    lastIsoRef.current = { isoX, isoY };
    const tile = pickTileAtIso(isoX, isoY, world.heights, cam.rotation, world.size);
    hoverTileRef.current = tile;

    if (tool === 'zone_paint') {
      hoverEdgeRef.current = null;
      hoverCheckRef.current = tile ? { ok: true, cost: 0 } : null;
      if (tile) {
        setCursorTooltip({
          x: clientX + 14,
          y: clientY + 14,
          text: altHeldRef.current ? 'Erase zone tile' : 'Assign zone tile',
          valid: true,
        });
      } else {
        setCursorTooltip(null);
      }
      return;
    }

    if (tool === 'track_start_place') {
      hoverEdgeRef.current = null;
      const check = tile ? canPlaceTrackStart(world, tile.x, tile.y) : null;
      hoverCheckRef.current = check;
      if (tile && check) {
        setCursorTooltip({
          x: clientX + 14,
          y: clientY + 14,
          text: check.ok ? `Place Start Gate (-$${check.cost})` : (check.reason ?? 'Invalid'),
          valid: check.ok,
        });
      } else {
        setCursorTooltip(null);
      }
      return;
    }

    if (def.target === 'edge') {
      const edge = pickEdgeAtIso(isoX, isoY, world.heights, cam.rotation, world.size, 26);
      hoverEdgeRef.current = edge;
      const check = edge ? canApplyEdgeTool(world, tool, edge) : null;
      hoverCheckRef.current = check;
      if (edge && check) {
        setCursorTooltip({
          x: clientX + 14,
          y: clientY + 14,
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
          x: clientX + 14,
          y: clientY + 14,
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
            ? `Remove ${targetObj.type.replace(/_/g, ' ')} (-$${tileCheck.cost})`
            : `Clear floor/path (-$${tileCheck.cost})`;
          setCursorTooltip({
            x: clientX + 14,
            y: clientY + 14,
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
        const check = canApplyTileTool(world, tool, tile.x, tile.y);
        hoverCheckRef.current = check;
        setCursorTooltip({
          x: clientX + 14,
          y: clientY + 14,
          text: check.ok ? `${def.shortLabel} (-$${check.cost})` : (check.reason ?? 'Invalid'),
          valid: check.ok,
        });
      } else {
        hoverCheckRef.current = null;
        setCursorTooltip(null);
      }
    }
  }, []);

  const executeAtHover = useCallback(() => {
    const world = worldRef.current;
    const tool = toolRef.current;
    const def = TOOL_DEFS[tool];

    if (tool === 'inspect') {
      if (lastIsoRef.current) {
        const hitEntity = pickEntityAtIso(
          lastIsoRef.current.isoX,
          lastIsoRef.current.isoY,
          world,
          camRef.current.rotation
        );
        if (hitEntity) {
          setSelection(hitEntity);
          setShowOverview(false);
          return;
        }
      }
      const tile = hoverTileRef.current;
      if (!tile) return;
      const track = findRaceTrackAtTile(world, tile.x, tile.y);
      if (track) {
        setSelection({ kind: 'track', id: track.id });
        setShowOverview(false);
        return;
      }
      const arena = findArenaAtTile(world, tile.x, tile.y);
      if (arena) {
        setSelection({ kind: 'arena', id: arena.id });
        setShowOverview(false);
        return;
      }
      const xc = findXcAtTile(world, tile.x, tile.y);
      if (xc) {
        setSelection({ kind: 'xc', id: xc.id });
        setShowOverview(false);
        return;
      }
      const trail = findTrailAtTile(world, tile.x, tile.y);
      if (trail) {
        setSelection({ kind: 'trail', id: trail.id });
        setShowOverview(false);
        return;
      }
      const barn = findBarnAtTile(world, tile.x, tile.y);
      if (barn) {
        setSelection({ kind: 'barn', id: barn.id });
        setShowOverview(false);
        return;
      }
      const pasture = findPastureAtTile(world, tile.x, tile.y);
      if (pasture) {
        setSelection({ kind: 'pasture', id: pasture.id });
        setShowOverview(false);
        return;
      }
      setSelection({ kind: 'tile', x: tile.x, y: tile.y });
      setShowOverview(false);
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
      const mode = altHeldRef.current ? 'remove' : 'add';
      const changed = paintStaffZoneTile(world, staffId, tile.x, tile.y, mode);
      if (changed) bumpHud();
      return;
    }

    if ((def.target === 'edge' || (def.target === 'either' && hoverEdgeRef.current)) && hoverEdgeRef.current) {
      const e = hoverEdgeRef.current;
      const key = `e:${e.orientation}:${e.x},${e.y}`;
      if (lastDragKeyRef.current === key) return;
      const preCheck = canApplyEdgeTool(world, tool, e);
      if (!preCheck.ok) return;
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
    const preCheck = canApplyTileTool(world, tool, tile.x, tile.y);
    if (!preCheck.ok) return;
    if (!strokeSavedRef.current) {
      pushUndoSnapshot();
      strokeSavedRef.current = true;
    }
    const res = applyTileTool(world, tool, tile.x, tile.y, camRef.current.rotation);
    if (res.ok) {
      lastDragKeyRef.current = key;
      playSfx(tool === 'bulldoze' ? 'bulldoze' : 'place');
      bumpHud();
    }
  }, [bumpHud, pushUndoSnapshot]);

  // Main 60 FPS Render Loop + 10 Hz Simulation Tick + WASD Camera Pan
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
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

      simAccum += dt;
      while (simAccum >= 0.1) {
        stepSimulation(worldRef.current);
        simAccum -= 0.1;
      }

      hudAccum += dt;
      if (hudAccum >= 0.35) {
        hudAccum = 0;
        bumpHud();
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.round(rect.width * dpr));
        const targetH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          // Prune expired floating effects (> 1.8s old)
          if (floatingEffectsRef.current.length > 0) {
            floatingEffectsRef.current = floatingEffectsRef.current.filter(
              (fx) => now - fx.createdAtMs < 1850
            );
          }
          renderWorld(ctx, rect.width, rect.height, worldRef.current, camRef.current, {
            showGrid: gridRef.current,
            cutawayRoofs: cutawayRef.current,
            showFacilityOverlay: overlayRef.current,
            showMaintenanceOverlay: maintOverlayRef.current,
            activeTool: toolRef.current,
            zonePaintStaffId: zoneStaffRef.current,
            activeTrackBuildId: activeTrackRef.current,
            hoverTile: hoverTileRef.current,
            hoverEdge: hoverEdgeRef.current,
            hoverCheck: hoverCheckRef.current,
            selection: selectionRef.current,
            floatingEffects: floatingEffectsRef.current,
            timeSec: now / 1000,
          });
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [bumpHud]);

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
        camRef.current = rotateCamera(camRef.current, -1, worldRef.current.size);
      } else if (e.code === 'KeyE') {
        camRef.current = rotateCamera(camRef.current, 1, worldRef.current.size);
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
        setActiveTool((cur) => (cur === 'bulldoze' ? 'inspect' : 'bulldoze'));
      } else if (e.code === 'Escape') {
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
  }, [handleUndo]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    altHeldRef.current = e.altKey;
    if (e.button === 2 || e.button === 1) {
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
      updateHover(e.clientX, e.clientY);
      lastDragKeyRef.current = null;
      strokeSavedRef.current = false;
      isPaintingRef.current = true;
      executeAtHover();
      updateHover(e.clientX, e.clientY);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    altHeldRef.current = e.altKey;
    if (isPanningRef.current) {
      const dx = (e.clientX - panStartRef.current.x) / camRef.current.zoom;
      const dy = (e.clientY - panStartRef.current.y) / camRef.current.zoom;
      camRef.current.x = panStartRef.current.camX - dx;
      camRef.current.y = panStartRef.current.camY - dy;
      return;
    }
    updateHover(e.clientX, e.clientY);
    if (isPaintingRef.current && toolRef.current !== 'inspect') {
      if (
        toolRef.current !== 'terrain_raise' &&
        toolRef.current !== 'terrain_lower'
      ) {
        executeAtHover();
        updateHover(e.clientX, e.clientY);
      }
    }
  };

  const handleMouseUp = () => {
    isPanningRef.current = false;
    isPaintingRef.current = false;
    lastDragKeyRef.current = null;
    strokeSavedRef.current = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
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
    setActiveCategory(cat);
    const first = Object.values(TOOL_DEFS).find(
      (t) => t.category === cat && t.id !== 'zone_paint' && t.id !== 'track_start_place'
    );
    if (first) setActiveTool(first.id);
  };

  const handleSave = () => {
    const ok = saveWorldToLocalStorage(worldRef.current);
    setSavedAvailable(hasSavedWorld());
    if (ok) {
      pushNews(worldRef.current, 'Estate saved to browser storage.', 'info');
      showToast('Estate saved!');
      bumpHud();
    } else {
      showToast('Failed to save estate.');
    }
  };

  const handleLoad = () => {
    const loaded = loadWorldFromLocalStorage();
    if (loaded) {
      worldRef.current = loaded;
      camRef.current = createInitialCamera(loaded.size);
      undoStackRef.current = [];
      setUndoCount(0);
      setZonePaintStaffId(null);
      setActiveTrackId(null);
      setTrackBuilderOpen(false);
      setLastEventRecord(null);
      setSelection(null);
      setShowOverview(true);
      showToast('Saved estate loaded!');
      bumpHud();
    } else {
      showToast('No saved estate found.');
    }
  };

  const handleStartScenario = (scenarioId: ScenarioId, biome?: BiomeId) => {
    worldRef.current = createFreshEstate(scenarioId, biome);
    camRef.current = createInitialCamera(worldRef.current.size);
    undoStackRef.current = [];
    setUndoCount(0);
    setZonePaintStaffId(null);
    setActiveTrackId(null);
    setTrackBuilderOpen(false);
    setLastEventRecord(null);
    setSelection(null);
    setShowOverview(true);
    playSfx('fanfare');
    showToast(`Started ${worldRef.current.estateName}!`);
    bumpHud();
  };

  const handleReset = () => {
    setOpenModal('scenarios');
  };

  const handleStartZonePaint = (staffId: string) => {
    setZonePaintStaffId(staffId);
    setActiveTool('zone_paint');
    setSelection({ kind: 'staff', id: staffId });
    setShowOverview(false);
  };

  const world = worldRef.current;
  const activeZoneStaff = zonePaintStaffId
    ? world.staff.find((s) => s.id === zonePaintStaffId) ?? null
    : null;

  return (
    <div className="game-shell">
      <canvas
        ref={canvasRef}
        className={`game-canvas ${activeTool === 'inspect' ? 'inspect-cursor' : ''}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          handleMouseUp();
          hoverTileRef.current = null;
          hoverEdgeRef.current = null;
          setCursorTooltip(null);
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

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
          onSetSpeed={(spd) => {
            world.clock.speed = spd;
            bumpHud();
          }}
          onOpenHorseMarket={() => setOpenModal('horses')}
          onOpenStaffModal={() => setOpenModal('staff')}
          onOpenFeedRoom={() => setOpenModal('feed')}
          onOpenFinanceModal={(tab = 'ledger') => {
            setFinanceInitialTab(tab);
            setOpenModal('finance');
          }}
          onOpenEventsModal={() => setOpenModal('events')}
          onOpenScenariosModal={() => setOpenModal('scenarios')}
          onToggleAudio={() => {
            const next = !audioMutedState;
            setAudioMuted(next);
            setAudioMutedState(next);
          }}
          onSelectInspect={() => {
            setZonePaintStaffId(null);
            setActiveTool('inspect');
            setCursorTooltip(null);
          }}
          onToggleBulldoze={() => {
            setZonePaintStaffId(null);
            setActiveTool((cur) => (cur === 'bulldoze' ? 'inspect' : 'bulldoze'));
          }}
          onUndo={handleUndo}
          onRotateCamera={(d) => {
            camRef.current = rotateCamera(camRef.current, d, world.size);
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
          <BuildToolbar
            activeCategory={activeCategory}
            activeTool={activeTool}
            onSelectCategory={handleSelectCategory}
            onSelectTool={(t) => {
              setZonePaintStaffId(null);
              setActiveTool(t);
            }}
            onOpenTrackBuilder={() => {
              setZonePaintStaffId(null);
              setActiveTrackId(null);
              setTrackBuilderOpen(true);
              setActiveTool('track_start_place');
            }}
          />

          <InspectorWindow
            world={world}
            selection={selection}
            showOverview={showOverview}
            onSelect={(sel) => {
              setSelection(sel);
              setShowOverview(false);
            }}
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
            onClose={() => {
              setSelection(null);
              setShowOverview(false);
            }}
          />
        </div>

        <NewsTicker latest={world.news[0]} />
      </div>

      {activeZoneStaff && activeTool === 'zone_paint' && (
        <div className="zone-banner">
          <span className="zone-swatch" style={{ background: activeZoneStaff.zoneColor }} />
          <span>
            Painting Work Zone for <strong>{activeZoneStaff.name}</strong> (Drag to add ·
            Alt+Drag to erase)
          </span>
          <button
            className="rct-btn active-accent"
            onClick={() => {
              setZonePaintStaffId(null);
              setActiveTool('inspect');
              setCursorTooltip(null);
            }}
          >
            Done
          </button>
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
            refreshBoardingInquiries(world);
            showToast('Refreshed boarding inquiries');
            bumpHud();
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

import * as THREE from "three";
import {
  CENTER_TOWER_COLLIDER,
  CHUNK_COUNT,
  UNITS_PER_CHUNK,
  WORLD_HALF_EXTENT,
  continentShoreRadius,
  getContinentHeight,
  worldToChunkId,
} from "./continentLayout";
import type { VacuumStats } from "./vacuumUpgrades";

export const MASK_SIZE = 600;
export const MASK_TEXEL_COUNT = MASK_SIZE * MASK_SIZE; // 360,000 texels -> ~211,000+ island trash units
export const STREAM_RADIUS = 34.0;
export const STREAM_STEP_M = 1.05;
export const MAX_VISIBLE_PROPS = 4800;
export const MAX_FLIGHT_PROPS = 220;
export const CHUNK_COMMIT_BATCH = 120;

export const MESH_PET_BOTTLE = 0;
export const MESH_CRUSHED_CAN = 1;
export const MESH_PLASTIC_CHUNK = 2;
export const MESH_SCRAP_TIRE = 3;

const FLIGHT_DURATION_SEC = 0.42;

export interface TrashFieldState {
  seed: number;
  /** RGBA byte buffer (R = normalized trash thickness 0..255, G = micro-variation, B = clean flag) */
  maskRgba: Uint8Array;
  initialActiveCells: number;
  totalTrashUnits: number;
  cleanedUnits: number;
  /** Per-texel virtual clean progress accumulator (0..255) -> exact integer unit counter */
  chunkLocalAccum: Float32Array;
  chunkCommittedUnits: Uint16Array;
  chunkPendingBatch: Float32Array;
  maskDirty: boolean;
  maskVersion: number;

  /** Streaming visible static props around player (zero allocations in frame loop) */
  streamCount: number;
  streamX: Float32Array;
  streamY: Float32Array;
  streamZ: Float32Array;
  streamRotX: Float32Array;
  streamRotY: Float32Array;
  streamRotZ: Float32Array;
  streamScale: Float32Array;
  streamKind: Uint8Array;
  streamColor: Uint8Array;
  streamCenterKey: number;

  /** Helical suction flight queue flying directly into the handheld FPS nozzle */
  flightCount: number;
  flightStartX: Float32Array;
  flightStartY: Float32Array;
  flightStartZ: Float32Array;
  flightX: Float32Array;
  flightY: Float32Array;
  flightZ: Float32Array;
  flightRotX: Float32Array;
  flightRotY: Float32Array;
  flightScale: Float32Array;
  flightT: Float32Array;
  flightKind: Uint8Array;
  flightColor: Uint8Array;
  flightSpawnAccum: number;
  lastTargetX: number;
  lastTargetZ: number;
  hasLastTarget: boolean;
}

export interface StepTrashFieldParams {
  delta: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  aimDirX: number;
  aimDirY: number;
  aimDirZ: number;
  nozzleX: number;
  nozzleY: number;
  nozzleZ: number;
  stats: VacuumStats;
  isVacuuming: boolean;
  onUnitsCollected?: (units: number, credits: number) => void;
  onChunkCommit?: (chunkId: number, units: number) => void;
}

function hash2D(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

export function worldToMaskCoord(x: number, z: number): { mx: number; mz: number } {
  const u = (x + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2);
  const v = (z + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2);
  return {
    mx: Math.max(0, Math.min(MASK_SIZE - 1, Math.floor(u * MASK_SIZE))),
    mz: Math.max(0, Math.min(MASK_SIZE - 1, Math.floor(v * MASK_SIZE))),
  };
}

export function maskCoordToWorld(mx: number, mz: number): { x: number; z: number } {
  const u = (mx + 0.5) / MASK_SIZE;
  const v = (mz + 0.5) / MASK_SIZE;
  return {
    x: u * (WORLD_HALF_EXTENT * 2) - WORLD_HALF_EXTENT,
    z: v * (WORLD_HALF_EXTENT * 2) - WORLD_HALF_EXTENT,
  };
}

/**
 * Creates a deterministic 512x512 RGBA trash mask covering the entire island (~200,000+ cleanable units)
 * with multi-layered mound thickness so clearing thick garbage piles feels weighty and satisfying.
 */
export function createTrashField(seed = 1): TrashFieldState {
  const maskRgba = new Uint8Array(MASK_TEXEL_COUNT * 4);
  let activeCells = 0;

  for (let mz = 0; mz < MASK_SIZE; mz++) {
    for (let mx = 0; mx < MASK_SIZE; mx++) {
      const { x, z } = maskCoordToWorld(mx, mz);
      const r = Math.hypot(x, z);
      const sr = continentShoreRadius(Math.atan2(z, x));
      const idx4 = (mz * MASK_SIZE + mx) * 4;

      // Clear buffer right around the central salvage beacon tower & outside shoreline
      if (r < CENTER_TOWER_COLLIDER.r + 1.6 || r > sr - 1.8) {
        maskRgba[idx4] = 0;
        maskRgba[idx4 + 1] = 0;
        maskRgba[idx4 + 2] = 0;
        maskRgba[idx4 + 3] = 255;
        continue;
      }

      // Organic multi-layered thickness (145..255) creating thick garbage hills & lighter beaches
      const moundWave =
        0.5 +
        0.28 * Math.sin(x * 0.09 + seed) * Math.cos(z * 0.085 - seed) +
        0.22 * Math.sin((x - z) * 0.16);
      const edgeFade = Math.min(1, (sr - 1.8 - r) / 5.0);
      const jitter = hash2D(mx, mz, seed) * 0.24;
      const thickness = Math.max(
        130,
        Math.min(255, Math.round((145 + moundWave * 95 + jitter * 40) * (0.65 + 0.35 * edgeFade)))
      );

      maskRgba[idx4] = thickness; // Trash thickness
      maskRgba[idx4 + 1] = Math.round(hash2D(mx + 19, mz - 7, seed) * 255); // Noise tint
      maskRgba[idx4 + 2] = thickness; // Initial reference thickness
      maskRgba[idx4 + 3] = 255;
      activeCells += 1;
    }
  }

  return {
    seed,
    maskRgba,
    initialActiveCells: activeCells,
    totalTrashUnits: activeCells, // ~195,000 - 210,000 cleanable units across the island!
    cleanedUnits: 0,
    chunkLocalAccum: new Float32Array(CHUNK_COUNT),
    chunkCommittedUnits: new Uint16Array(CHUNK_COUNT),
    chunkPendingBatch: new Float32Array(CHUNK_COUNT),
    maskDirty: true,
    maskVersion: 1,

    streamCount: 0,
    streamX: new Float32Array(MAX_VISIBLE_PROPS),
    streamY: new Float32Array(MAX_VISIBLE_PROPS),
    streamZ: new Float32Array(MAX_VISIBLE_PROPS),
    streamRotX: new Float32Array(MAX_VISIBLE_PROPS),
    streamRotY: new Float32Array(MAX_VISIBLE_PROPS),
    streamRotZ: new Float32Array(MAX_VISIBLE_PROPS),
    streamScale: new Float32Array(MAX_VISIBLE_PROPS),
    streamKind: new Uint8Array(MAX_VISIBLE_PROPS),
    streamColor: new Uint8Array(MAX_VISIBLE_PROPS),
    streamCenterKey: Number.NaN,

    flightCount: 0,
    flightStartX: new Float32Array(MAX_FLIGHT_PROPS),
    flightStartY: new Float32Array(MAX_FLIGHT_PROPS),
    flightStartZ: new Float32Array(MAX_FLIGHT_PROPS),
    flightX: new Float32Array(MAX_FLIGHT_PROPS),
    flightY: new Float32Array(MAX_FLIGHT_PROPS),
    flightZ: new Float32Array(MAX_FLIGHT_PROPS),
    flightRotX: new Float32Array(MAX_FLIGHT_PROPS),
    flightRotY: new Float32Array(MAX_FLIGHT_PROPS),
    flightScale: new Float32Array(MAX_FLIGHT_PROPS),
    flightT: new Float32Array(MAX_FLIGHT_PROPS),
    flightKind: new Uint8Array(MAX_FLIGHT_PROPS),
    flightColor: new Uint8Array(MAX_FLIGHT_PROPS),
    flightSpawnAccum: 0,
    lastTargetX: 0,
    lastTargetZ: 0,
    hasLastTarget: false,
  };
}

export function createTrashMaskTexture(field: TrashFieldState): THREE.DataTexture {
  const tex = new THREE.DataTexture(field.maskRgba, MASK_SIZE, MASK_SIZE, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Matches GPU shader cutoff so unit tests verify zero shrunk lingering remnants. */
export function computeTrashVisibility(maskNorm: number, threshold: number): number {
  if (maskNorm <= 0.08 || maskNorm <= threshold) return 0;
  const t = Math.max(0, Math.min(1, (maskNorm - threshold) / 0.16));
  const vis = t * t * (3 - 2 * t);
  return vis <= 0.08 ? 0 : vis;
}
/** Computes exact visual surface height including remaining trash mound elevation. */
export function getTrashSurfaceHeight(field: TrashFieldState, x: number, z: number): number {
  const base = getContinentHeight(x, z);
  const { mx, mz } = worldToMaskCoord(x, z);
  const v = field.maskRgba[(mz * MASK_SIZE + mx) * 4] / 255;
  if (v <= 0.01) return base;
  const lump = 0.55 + 0.45 * Math.sin(x * 0.22) * Math.cos(z * 0.22);
  return base + v * (0.06 + lump * 0.12);
}

/** Rebuilds the nearby 34m streaming 3D trash props from the mask (zero heap allocations). */
export function rebuildTrashStreamingPool(
  field: TrashFieldState,
  centerX: number,
  centerZ: number,
  force = false
): void {
  const qx = Math.round(centerX / 1.8);
  const qz = Math.round(centerZ / 1.8);
  const key = (qx + 2048) * 4096 + (qz + 2048);
  if (!force && !field.maskDirty && key === field.streamCenterKey) {
    return;
  }
  field.streamCenterKey = key;

  const gxMin = Math.floor((centerX - STREAM_RADIUS) / STREAM_STEP_M);
  const gxMax = Math.ceil((centerX + STREAM_RADIUS) / STREAM_STEP_M);
  const gzMin = Math.floor((centerZ - STREAM_RADIUS) / STREAM_STEP_M);
  const gzMax = Math.ceil((centerZ + STREAM_RADIUS) / STREAM_STEP_M);

  const radiusSq = STREAM_RADIUS * STREAM_RADIUS;
  let count = 0;

  for (let gz = gzMin; gz <= gzMax && count < MAX_VISIBLE_PROPS; gz++) {
    for (let gx = gxMin; gx <= gxMax && count < MAX_VISIBLE_PROPS; gx++) {
      const cellRand = hash2D(gx, gz, field.seed + 313);
      if (cellRand < 0.26) continue; // ~74% fill density for dense trash carpet within 4,800 budget

      const wx = (gx + (hash2D(gx + 11, gz, field.seed) - 0.5) * 0.85) * STREAM_STEP_M;
      const wz = (gz + (hash2D(gx, gz + 29, field.seed) - 0.5) * 0.85) * STREAM_STEP_M;
      const dx = wx - centerX;
      const dz = wz - centerZ;
      if (dx * dx + dz * dz > radiusSq) continue;

      const { mx, mz } = worldToMaskCoord(wx, wz);
      const maskVal = field.maskRgba[(mz * MASK_SIZE + mx) * 4];
      if (maskVal < 22) continue; // Area has been vacuumed clean!

      const densityNorm = maskVal / 255;
      const wy = getContinentHeight(wx, wz) + densityNorm * 0.52 + 0.08;

      field.streamX[count] = wx;
      field.streamY[count] = wy;
      field.streamZ[count] = wz;
      field.streamRotX[count] = (hash2D(gx + 3, gz - 5, field.seed) - 0.5) * 0.7;
      field.streamRotY[count] = hash2D(gx - 9, gz + 2, field.seed) * Math.PI * 2;
      field.streamRotZ[count] = (hash2D(gx + 7, gz + 13, field.seed) - 0.5) * 0.7;
      field.streamScale[count] = (0.72 + hash2D(gx, gz, field.seed + 77) * 0.65) * Math.min(1.15, 0.55 + densityNorm * 0.65);

      const kindRoll = Math.floor(hash2D(gx + 41, gz - 17, field.seed) * 10);
      field.streamKind[count] =
        kindRoll < 4
          ? MESH_PET_BOTTLE
          : kindRoll < 7
            ? MESH_CRUSHED_CAN
            : kindRoll < 9
              ? MESH_PLASTIC_CHUNK
              : MESH_SCRAP_TIRE;
      field.streamColor[count] = Math.floor(hash2D(gx - 23, gz + 53, field.seed) * 4) & 3;

      count += 1;
    }
  }

  field.streamCount = count;
}

/** Computes where the handheld vacuum beam meets the island ground in front of the FPS camera. */
export function computeVacuumTargetPoint(
  playerX: number,
  playerY: number,
  playerZ: number,
  aimDirX: number,
  aimDirY: number,
  aimDirZ: number,
  maxReach: number
): { x: number; y: number; z: number } {
  const eyeY = playerY + 1.65;
  const horLen = Math.hypot(aimDirX, aimDirZ);
  const safeAimY = aimDirY;
  // Intersect ray with approximate ground plane around playerY + 0.35m, clamped within maxReach
  let t = maxReach * 0.72;
  if (safeAimY < -0.06) {
    const rawT = (eyeY - (playerY + 0.25)) / -safeAimY;
    t = Math.max(1.8, Math.min(maxReach + 1.6, rawT));
  } else if (horLen < 0.01) {
    t = 2.4;
  }
  const tx = playerX + aimDirX * t;
  const tz = playerZ + aimDirZ * t;
  return { x: tx, y: getContinentHeight(tx, tz) + 0.25, z: tz };
}

/**
 * Steps one frame of the 200K+ trash field:
 * - Erodes mask texels inside the FPS vacuum sweep spot
 * - Emits continuous units & credits immediately (no tank limit!)
 * - Fires batched chunk commits (>= 200 units) for parallel Monad settlement
 * - Animates helical suction flight props directly into the handheld nozzle
 */
export function stepTrashField(field: TrashFieldState, params: StepTrashFieldParams): number {
  const {
    delta,
    playerX,
    playerY,
    playerZ,
    aimDirX,
    aimDirY,
    aimDirZ,
    nozzleX,
    nozzleY,
    nozzleZ,
    stats,
    isVacuuming,
    onUnitsCollected,
    onChunkCommit,
  } = params;

  if (delta <= 0) return 0;

  let unitsClearedNow = 0;

  if (isVacuuming) {
    const target = computeVacuumTargetPoint(
      playerX,
      playerY,
      playerZ,
      aimDirX,
      aimDirY,
      aimDirZ,
      stats.intakeRadius
    );

    const brushRadiusM = stats.brushRadius;
    const texelPerMeter = MASK_SIZE / (WORLD_HALF_EXTENT * 2);
    const radiusPx = Math.ceil(brushRadiusM * texelPerMeter);

    // Swept capsule sub-stepping so fast movement while vacuuming leaves a continuous clean swath
    const prevX = field.hasLastTarget ? field.lastTargetX : target.x;
    const prevZ = field.hasLastTarget ? field.lastTargetZ : target.z;
    const sweepDist = Math.hypot(target.x - prevX, target.z - prevZ);
    const steps = sweepDist > 0.22 && sweepDist < 6.5
      ? Math.min(4, Math.max(1, Math.ceil(sweepDist / (brushRadiusM * 0.5))))
      : 1;
    field.lastTargetX = target.x;
    field.lastTargetZ = target.z;
    field.hasLastTarget = true;

    const stepStrength = (stats.erodeRate * delta) / steps;
    let erodedSumForProps = 0;
    let maskChanged = false;

    for (let s = 1; s <= steps; s++) {
      const frac = s / steps;
      const sx = prevX + (target.x - prevX) * frac;
      const sz = prevZ + (target.z - prevZ) * frac;
      const { mx: centerMx, mz: centerMz } = worldToMaskCoord(sx, sz);

      const minMx = Math.max(0, centerMx - radiusPx);
      const maxMx = Math.min(MASK_SIZE - 1, centerMx + radiusPx);
      const minMz = Math.max(0, centerMz - radiusPx);
      const maxMz = Math.min(MASK_SIZE - 1, centerMz + radiusPx);

      for (let mz = minMz; mz <= maxMz; mz++) {
        const dzPx = mz - centerMz;
        for (let mx = minMx; mx <= maxMx; mx++) {
          const dxPx = mx - centerMx;
          const dPxSq = dxPx * dxPx + dzPx * dzPx;
          if (dPxSq > radiusPx * radiusPx) continue;

          const idx4 = (mz * MASK_SIZE + mx) * 4;
          const cur = field.maskRgba[idx4];
          if (cur === 0) continue;

          const falloff = 1 - Math.sqrt(dPxSq) / (radiusPx + 0.001);
          const drop = Math.max(1, Math.round(stepStrength * (0.38 + 0.62 * falloff)));
          let next = cur > drop ? cur - drop : 0;
          if (next > 0 && next <= 16) next = 0;
          field.maskRgba[idx4] = next;
          erodedSumForProps += cur - next;
          maskChanged = true;

          if (next === 0) {
            unitsClearedNow += 1;
            field.cleanedUnits += 1;
            const { x: wx, z: wz } = maskCoordToWorld(mx, mz);
            const cid = worldToChunkId(wx, wz);
            field.chunkLocalAccum[cid] += 1;
            field.chunkPendingBatch[cid] += 1;
            if (field.chunkPendingBatch[cid] >= CHUNK_COMMIT_BATCH) {
              const batch = Math.floor(field.chunkPendingBatch[cid]);
              field.chunkPendingBatch[cid] -= batch;
              onChunkCommit?.(cid, batch);
            }
          }
        }
      }
    }
    if (maskChanged) {
      field.maskDirty = true;
      field.maskVersion += 1;
    }

    // Strictly mass-proportional suction pieces (no swarm explosion on 1 item!)
    if (erodedSumForProps > 0) {
      field.flightSpawnAccum = Math.min(
        4,
        field.flightSpawnAccum + erodedSumForProps / 740 + unitsClearedNow * 0.15
      );
      let spawnedThisFrame = 0;
      while (
        field.flightSpawnAccum >= 1.0 &&
        field.flightCount < MAX_FLIGHT_PROPS &&
        spawnedThisFrame < 2
      ) {
        field.flightSpawnAccum -= 1.0;
        spawnedThisFrame += 1;
        const slot = field.flightCount++;
        const ang = (slot * 2.3999 + field.cleanedUnits * 0.17) % (Math.PI * 2);
        const rad = ((slot % 7) / 7) * brushRadiusM * 0.75;
        const sx = target.x + Math.cos(ang) * rad;
        const sz = target.z + Math.sin(ang) * rad;
        const sy = getContinentHeight(sx, sz) + 0.14;

        field.flightStartX[slot] = sx;
        field.flightStartY[slot] = sy;
        field.flightStartZ[slot] = sz;
        field.flightX[slot] = sx;
        field.flightY[slot] = sy;
        field.flightZ[slot] = sz;
        field.flightRotX[slot] = ang;
        field.flightRotY[slot] = ang * 1.7;
        field.flightScale[slot] = 0.48 + (slot % 4) * 0.10;
        field.flightT[slot] = 0;
        field.flightKind[slot] = (slot + field.cleanedUnits) % 8;
        field.flightColor[slot] = (slot * 3) & 3;
      }
    }
  } else {
    field.flightSpawnAccum = 0;
    field.hasLastTarget = false;
  }

  // Advance helical flight stream into nozzle and cleanly remove once below scale threshold
  let i = 0;
  while (i < field.flightCount) {
    const nextT = field.flightT[i] + delta / FLIGHT_DURATION_SEC;
    const nextScale =
      (0.72 + (i % 4) * 0.14) *
      (nextT > 0.68 ? Math.max(0, 1 - (nextT - 0.68) * 3.125) : 1.0);
    if (nextT >= 1.0 || nextScale <= 0.08) {
      field.flightCount -= 1;
      const last = field.flightCount;
      if (i !== last) {
        field.flightStartX[i] = field.flightStartX[last];
        field.flightStartY[i] = field.flightStartY[last];
        field.flightStartZ[i] = field.flightStartZ[last];
        field.flightX[i] = field.flightX[last];
        field.flightY[i] = field.flightY[last];
        field.flightZ[i] = field.flightZ[last];
        field.flightRotX[i] = field.flightRotX[last];
        field.flightRotY[i] = field.flightRotY[last];
        field.flightScale[i] = field.flightScale[last];
        field.flightT[i] = field.flightT[last];
        field.flightKind[i] = field.flightKind[last];
        field.flightColor[i] = field.flightColor[last];
      }
      continue;
    }

    field.flightT[i] = nextT;
    const ease = nextT * nextT;
    const arcLift = Math.sin(nextT * Math.PI) * 0.55;
    const spiral = (1 - nextT) * 0.34;
    const spin = nextT * 12.0 + i * 1.1;

    field.flightX[i] =
      field.flightStartX[i] + (nozzleX - field.flightStartX[i]) * ease + Math.cos(spin) * spiral;
    field.flightZ[i] =
      field.flightStartZ[i] + (nozzleZ - field.flightStartZ[i]) * ease + Math.sin(spin) * spiral;
    field.flightY[i] =
      field.flightStartY[i] + (nozzleY - field.flightStartY[i]) * ease + arcLift;
    field.flightRotX[i] += delta * 14.0;
    field.flightRotY[i] += delta * 18.0;
    field.flightScale[i] = nextScale;
    i += 1;
  }

  // Static props are now rendered 100% GPU-side via GpuTrashField (zero per-frame CPU rebuild!)

  if (unitsClearedNow > 0) {
    onUnitsCollected?.(unitsClearedNow, unitsClearedNow * stats.creditPerTrash);
  }

  return unitsClearedNow;
}

export interface CleanBrushStamp {
  seq?: number;
  x: number;
  z: number;
  r: number;
  sender?: string;
}

/**
 * Applies live ground cleanup brush stamps streamed over SSE from mobile/desktop players
 * directly onto the 512x512 island mask so Stage & peer screens reveal green grass immediately.
 */
export function applyCleanStamps(
  field: TrashFieldState,
  stamps: readonly CleanBrushStamp[]
): number {
  if (!stamps.length) return 0;
  const texelPerMeter = MASK_SIZE / (WORLD_HALF_EXTENT * 2);
  let clearedNow = 0;

  for (let s = 0; s < stamps.length; s++) {
    const st = stamps[s];
    const radiusM = Math.max(0.5, Math.min(4.5, Number(st.r) || 1.55));
    const radiusPx = Math.ceil(radiusM * texelPerMeter);
    const radiusPxSq = radiusPx * radiusPx;
    const { mx: centerMx, mz: centerMz } = worldToMaskCoord(st.x, st.z);

    const minMx = Math.max(0, centerMx - radiusPx);
    const maxMx = Math.min(MASK_SIZE - 1, centerMx + radiusPx);
    const minMz = Math.max(0, centerMz - radiusPx);
    const maxMz = Math.min(MASK_SIZE - 1, centerMz + radiusPx);

    for (let mz = minMz; mz <= maxMz; mz++) {
      const dz = mz - centerMz;
      for (let mx = minMx; mx <= maxMx; mx++) {
        const dx = mx - centerMx;
        if (dx * dx + dz * dz > radiusPxSq) continue;
        const idx4 = (mz * MASK_SIZE + mx) * 4;
        if (field.maskRgba[idx4] === 0) continue;
        field.maskRgba[idx4] = 0;
        field.cleanedUnits += 1;
        clearedNow += 1;
        field.maskDirty = true;
      }
    }
  }

  if (clearedNow > 0) {
    field.maskDirty = true;
    field.maskVersion += 1;
  }
  return clearedNow;
}

/**
 * Reflects remote players' on-chain cleared chunks directly onto the 512x512 island mask
 * so /stage and all players watch clean beaches & grass emerge across the island in real time.
 */
export function syncRemoteChunks(field: TrashFieldState, chunkCleared: number[]): void {
  const step = (WORLD_HALF_EXTENT * 2) / 16;
  const texelsPerChunk = MASK_SIZE / 16;
  let anyChanged = false;

  for (let cid = 0; cid < Math.min(CHUNK_COUNT, chunkCleared.length); cid++) {
    const chainUnits = chunkCleared[cid] ?? 0;
    if (chainUnits <= field.chunkCommittedUnits[cid]) continue;

    const prevChain = field.chunkCommittedUnits[cid];
    field.chunkCommittedUnits[cid] = chainUnits;
    const ratioCleared = Math.min(1, chainUnits / UNITS_PER_CHUNK);

    const col = cid % 16;
    const row = Math.floor(cid / 16);
    const startMx = Math.floor(col * texelsPerChunk);
    const endMx = Math.min(MASK_SIZE, Math.ceil((col + 1) * texelsPerChunk));
    const startMz = Math.floor(row * texelsPerChunk);
    const endMz = Math.min(MASK_SIZE, Math.ceil((row + 1) * texelsPerChunk));
    const cx = -WORLD_HALF_EXTENT + (col + 0.5) * step;
    const cz = -WORLD_HALF_EXTENT + (row + 0.5) * step;

    // Only force-clear when remote players made significant progress beyond local clearing
    if (chainUnits - prevChain > field.chunkLocalAccum[cid]) {
      const clearRadius = (step * 0.72) * Math.sqrt(ratioCleared);
      const clearRSq = clearRadius * clearRadius;
      for (let mz = startMz; mz < endMz; mz++) {
        for (let mx = startMx; mx < endMx; mx++) {
          const idx4 = (mz * MASK_SIZE + mx) * 4;
          if (field.maskRgba[idx4] === 0) continue;
          const { x, z } = maskCoordToWorld(mx, mz);
          const dx = x - cx;
          const dz = z - cz;
          if (ratioCleared >= 0.99 || dx * dx + dz * dz <= clearRSq) {
            field.maskRgba[idx4] = 0;
            field.cleanedUnits += 1;
            anyChanged = true;
          }
        }
      }
    }
  }
  if (anyChanged) {
    field.maskDirty = true;
    field.maskVersion += 1;
  }
}

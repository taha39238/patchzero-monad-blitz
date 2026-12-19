/**
 * Single Source of Truth for the Organic 184m Garbage-to-Paradise Island (v6 — Zero Hexes, 256 Parallel Chunks):
 * - Zero hexagons or artificial deck tiles: natural undulating beach-to-meadow island topography
 * - Central Salvage Lighthouse Tower collider + smooth tangential shoreline containment
 * - Invisible 16x16 = 256 spatial chunk mapping for 64x parallel Monad OCC state
 */

export const CONTINENT_BASE_RADIUS = 92.0;
export const CHUNK_GRID_DIM = 16;
export const CHUNK_COUNT = CHUNK_GRID_DIM * CHUNK_GRID_DIM; // 256 invisible parallel chunks
export const UNITS_PER_CHUNK = 800;
export const WORLD_HALF_EXTENT = 104.0;
export const PLAYER_COLLISION_RADIUS = 0.72;

export const CENTER_TOWER_COLLIDER = {
  x: 0,
  z: 0,
  r: 5.8,
} as const;

export function continentShoreRadius(theta: number): number {
  return (
    CONTINENT_BASE_RADIUS +
    4.6 * Math.sin(3.0 * theta + 0.4) +
    2.8 * Math.cos(5.0 * theta - 0.7) +
    1.5 * Math.sin(7.0 * theta + 1.2)
  );
}

/**
 * Clean underlying island terrain height (revealed once trash melts away).
 * Slopes smoothly from sandy waterline (0.2m) up into rolling coastal dunes & central meadow (~3.4m).
 */
export function getContinentHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const theta = Math.atan2(z, x);
  const sr = continentShoreRadius(theta);
  const u = r / sr;

  if (u > 1.08) {
    const drop = Math.min(4.0, (u - 1.08) * 14.0);
    return -0.4 - drop;
  }
  if (u > 0.96) {
    const t = (u - 0.96) / 0.12;
    return 0.45 * (1 - t) + -0.4 * t;
  }

  // Smooth central plateau around the salvage beacon tower + gentle natural rolling dunes
  const dome = Math.max(0, 1 - u * u) * 2.2;
  const dune =
    0.42 * Math.sin(x * 0.065 + 0.5) * Math.cos(z * 0.058 - 0.3) +
    0.22 * Math.sin((x + z) * 0.11);
  const hubFlatten = Math.min(1, Math.max(0, (r - 6.5) / 8.0));
  return 0.45 + dome + dune * hubFlatten;
}

/** Maps world (x, z) into invisible 16x16 spatial chunk ID (0..255). */
export function worldToChunkId(x: number, z: number): number {
  const nx = (x + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2);
  const nz = (z + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2);
  const col = Math.max(0, Math.min(CHUNK_GRID_DIM - 1, Math.floor(nx * CHUNK_GRID_DIM)));
  const row = Math.max(0, Math.min(CHUNK_GRID_DIM - 1, Math.floor(nz * CHUNK_GRID_DIM)));
  return row * CHUNK_GRID_DIM + col;
}

export function chunkIdToWorldCenter(chunkId: number): { x: number; z: number } {
  const clamped = Math.max(0, Math.min(CHUNK_COUNT - 1, Math.floor(chunkId)));
  const col = clamped % CHUNK_GRID_DIM;
  const row = Math.floor(clamped / CHUNK_GRID_DIM);
  const step = (WORLD_HALF_EXTENT * 2) / CHUNK_GRID_DIM;
  return {
    x: -WORLD_HALF_EXTENT + (col + 0.5) * step,
    z: -WORLD_HALF_EXTENT + (row + 0.5) * step,
  };
}

export function chunkCoordLabel(chunkId: number): string {
  const col = chunkId % CHUNK_GRID_DIM;
  const row = Math.floor(chunkId / CHUNK_GRID_DIM);
  return `S-${String(row + 1).padStart(2, "0")}.${String(col + 1).padStart(2, "0")}`;
}

export interface MoveResult {
  x: number;
  z: number;
  y: number;
  hitShore: boolean;
  hitObstacle: boolean;
}

/**
 * Sub-stepped Circle vs Central Beacon Tower + tangential shoreline movement solver.
 */
export function resolveContinentMovement(
  prevX: number,
  prevZ: number,
  dx: number,
  dz: number,
  playerRadius: number = PLAYER_COLLISION_RADIUS
): MoveResult {
  const SUBSTEPS = 4;
  const RELAX_PASSES = 3;
  const stepDx = dx / SUBSTEPS;
  const stepDz = dz / SUBSTEPS;

  let nx = prevX;
  let nz = prevZ;
  let hitShore = false;
  let hitObstacle = false;

  const towerMinR = CENTER_TOWER_COLLIDER.r + playerRadius;

  for (let s = 0; s < SUBSTEPS; s++) {
    nx += stepDx;
    nz += stepDz;

    for (let pass = 0; pass < RELAX_PASSES; pass++) {
      const rCenter = Math.hypot(nx, nz);
      if (rCenter < towerMinR) {
        if (rCenter < 1e-5) {
          nx = 0;
          nz = -towerMinR;
        } else {
          const push = towerMinR / rCenter;
          nx *= push;
          nz *= push;
        }
        hitObstacle = true;
      }

      const r = Math.hypot(nx, nz);
      const theta = Math.atan2(nz, nx);
      const maxR = continentShoreRadius(theta) - 2.2;
      if (r > maxR && r > 1e-5) {
        nx = (nx / r) * maxR;
        nz = (nz / r) * maxR;
        hitShore = true;
      }
    }
  }

  return {
    x: nx,
    z: nz,
    y: getContinentHeight(nx, nz),
    hitShore,
    hitObstacle,
  };
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export function getPlayerSpawnPoint(playerId: string, slotIndex?: number): SpawnPoint {
  let theta: number;
  let r: number;

  if (typeof slotIndex === "number" && Number.isFinite(slotIndex) && slotIndex >= 0) {
    const idx = Math.floor(slotIndex) % 96;
    const goldenAngle = 2.399963229728653;
    theta = idx * goldenAngle;
    r = 12.5 + Math.sqrt((idx + 0.5) / 96) * 9.5;
  } else {
    const hA = fnv1aHash(playerId, 2166136261);
    const hB = fnv1aHash(playerId, 374761393);
    theta = (hA / 0x100000000) * Math.PI * 2;
    r = 12.5 + (hB / 0x100000000) * 9.5;
  }

  const rawX = Math.cos(theta) * r;
  const rawZ = Math.sin(theta) * r;
  const resolved = resolveContinentMovement(rawX, rawZ, 0, 0);

  return {
    x: Number(resolved.x.toFixed(2)),
    y: resolved.y,
    z: Number(resolved.z.toFixed(2)),
    // FPS forward is (-sin(yaw), -cos(yaw)); orient outward across open trash continent
    yaw: Math.atan2(-resolved.x, -resolved.z),
  };
}

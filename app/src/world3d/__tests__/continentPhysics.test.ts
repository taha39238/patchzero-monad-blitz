import { describe, expect, it } from "vitest";
import {
  CENTER_TOWER_COLLIDER,
  CHUNK_COUNT,
  CONTINENT_BASE_RADIUS,
  PLAYER_COLLISION_RADIUS,
  chunkCoordLabel,
  chunkIdToWorldCenter,
  continentShoreRadius,
  getContinentHeight,
  getPlayerSpawnPoint,
  resolveContinentMovement,
  worldToChunkId,
} from "../continentLayout";

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("Organic 184m Island Layout & Physics (Zero Hex / 256 Chunks)", () => {
  it("spans >= 180m diameter with 256 invisible parallel spatial chunks", () => {
    expect(CONTINENT_BASE_RADIUS * 2).toBeGreaterThanOrEqual(180);
    expect(CHUNK_COUNT).toBe(256);
    expect(worldToChunkId(0, 0)).toBeGreaterThanOrEqual(0);
    expect(worldToChunkId(0, 0)).toBeLessThan(256);
    const pt = chunkIdToWorldCenter(136);
    expect(Math.hypot(pt.x, pt.z)).toBeLessThan(150);
    expect(chunkCoordLabel(0)).toBe("S-01.01");
  });

  it("spawns 70 players around central salvage beacon with zero overlaps", () => {
    const spawns = Array.from({ length: 70 }, (_, i) => {
      const fakeAddr = `0x${(i + 1).toString(16).padStart(40, "a")}`;
      return getPlayerSpawnPoint(fakeAddr, i);
    });

    let minNearest = Infinity;
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(
        CENTER_TOWER_COLLIDER.r + PLAYER_COLLISION_RADIUS - 1e-3
      );
      let nearest = Infinity;
      for (let j = 0; j < spawns.length; j++) {
        if (i === j) continue;
        const d = Math.hypot(spawns[i].x - spawns[j].x, spawns[i].z - spawns[j].z);
        if (d < nearest) nearest = d;
      }
      if (nearest < minNearest) minNearest = nearest;
    }
    expect(minNearest).toBeGreaterThan(PLAYER_COLLISION_RADIUS * 2);
  });

  it("produces smooth undulating island topography higher inland than at shoreline", () => {
    const centerH = getContinentHeight(0, 0);
    const shoreR = continentShoreRadius(0);
    const shoreH = getContinentHeight(shoreR * 0.99, 0);
    const oceanH = getContinentHeight(shoreR * 1.25, 0);
    expect(centerH).toBeGreaterThan(shoreH);
    expect(shoreH).toBeGreaterThan(oceanH);
  });

  it("never penetrates central tower or leaves shoreline across 10,000 overdrive fuzz steps", () => {
    const rand = seededRand(421912);
    const speed = 13.4;
    const dt = 0.05;
    let x = 0;
    let z = -18;
    let dirX = 0;
    let dirZ = 1;

    for (let step = 0; step < 10_000; step++) {
      if (step % 15 === 0) {
        const ang = rand() * Math.PI * 2;
        dirX = Math.cos(ang);
        dirZ = Math.sin(ang);
      }
      const next = resolveContinentMovement(x, z, dirX * speed * dt, dirZ * speed * dt);
      x = next.x;
      z = next.z;

      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(
        CENTER_TOWER_COLLIDER.r + PLAYER_COLLISION_RADIUS - 1e-3
      );
      const maxR = continentShoreRadius(Math.atan2(z, x)) - 2.1;
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(maxR);
    }
  });

  it("slides tangentially along shoreline without sticking", () => {
    let sx = continentShoreRadius(0) - 2.2;
    let sz = 0;
    for (let i = 0; i < 40; i++) {
      const theta = Math.atan2(sz, sx);
      const outX = Math.cos(theta) - Math.sin(theta);
      const outZ = Math.sin(theta) + Math.cos(theta);
      const m = resolveContinentMovement(sx, sz, outX * 0.5, outZ * 0.5);
      const moved = Math.hypot(m.x - sx, m.z - sz);
      expect(moved).toBeGreaterThan(0.15);
      sx = m.x;
      sz = m.z;
    }
  });
});

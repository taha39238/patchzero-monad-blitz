import { describe, expect, it, vi } from "vitest";
import { worldToChunkId } from "../continentLayout";
import {
  CHUNK_COMMIT_BATCH,
  MASK_SIZE,
  MAX_VISIBLE_PROPS,
  applyCleanStamps,
  computeTrashVisibility,
  createTrashField,
  getTrashSurfaceHeight,
  rebuildTrashStreamingPool,
  stepTrashField,
  syncRemoteChunks,
  worldToMaskCoord,
} from "../trashFieldEngine";
import {
  MAX_UPGRADE_LEVEL,
  canAffordUpgrade,
  getUpgradeCost,
  getVacuumStats,
} from "../vacuumUpgrades";

describe("200K+ Trash GPU-Mask & Balanced First-Person Vacuum Engine", () => {
  it("initializes 200,000+ cleanable trash units inside the organic island mask", () => {
    const field = createTrashField(1);
    expect(field.totalTrashUnits).toBeGreaterThanOrEqual(200_000);
    expect(field.totalTrashUnits).toBeLessThanOrEqual(260_000);
    expect(field.cleanedUnits).toBe(0);

    const { mx, mz } = worldToMaskCoord(24, 18);
    expect(field.maskRgba[(mz * MASK_SIZE + mx) * 4]).toBeGreaterThan(100);
    expect(getTrashSurfaceHeight(field, 24, 18)).toBeGreaterThan(0.8);
  });

  it("preserves balanced Lv.1 vacuuming (does not evaporate a thick pile instantaneously)", () => {
    const field = createTrashField(1);
    const lv1 = getVacuumStats({ area: 1, speed: 1, power: 1 }, false);
    expect(lv1.brushRadius).toBeLessThanOrEqual(1.6);
    expect(lv1.erodeRate).toBeLessThanOrEqual(760);

    const { mx, mz } = worldToMaskCoord(24, 18);
    const initialVal = field.maskRgba[(mz * MASK_SIZE + mx) * 4];
    expect(initialVal).toBeGreaterThan(130);

    // 0.13 seconds of Lv.1 vacuuming right on a spot should partially peel, NOT wipe instantly to 0
    for (let f = 0; f < 8; f++) {
      stepTrashField(field, {
        delta: 1 / 60,
        playerX: 21.5,
        playerY: 2.0,
        playerZ: 18,
        aimDirX: 0.9,
        aimDirY: -0.44,
        aimDirZ: 0.0,
        nozzleX: 21.9,
        nozzleY: 3.1,
        nozzleZ: 18,
        stats: lv1,
        isVacuuming: true,
      });
    }
    const midVal = field.maskRgba[(mz * MASK_SIZE + mx) * 4];
    expect(midVal).toBeLessThan(initialVal);
    expect(midVal).toBeGreaterThan(20);
  });

  it("streams nearby 3D props cleanly within MAX_VISIBLE_PROPS budget when called", () => {
    const field = createTrashField(1);
    rebuildTrashStreamingPool(field, 24, 18, true);
    expect(field.streamCount).toBeGreaterThan(300);
    expect(field.streamCount).toBeLessThanOrEqual(MAX_VISIBLE_PROPS);
  });

  it("erodes trash progressively in front of the FPS nozzle, awards credits, and emits batched commits", () => {
    const field = createTrashField(1);
    const stats = getVacuumStats({ area: 3, speed: 3, power: 3 }, true);
    const onUnits = vi.fn();
    const onCommit = vi.fn();

    let totalUnits = 0;
    let totalCredits = 0;

    // Sweep forward across dense trash for 6 seconds (360 frames)
    for (let f = 0; f < 360; f++) {
      const px = 20 + (f / 360) * 16;
      const pz = 18;
      stepTrashField(field, {
        delta: 1 / 60,
        playerX: px,
        playerY: 2.0,
        playerZ: pz,
        aimDirX: 0.9,
        aimDirY: -0.42,
        aimDirZ: 0.0,
        nozzleX: px + 0.4,
        nozzleY: 3.1,
        nozzleZ: pz,
        stats,
        isVacuuming: true,
        onUnitsCollected: (u, c) => {
          totalUnits += u;
          totalCredits += c;
          onUnits(u, c);
        },
        onChunkCommit: onCommit,
      });
    }

    expect(field.cleanedUnits).toBeGreaterThan(CHUNK_COMMIT_BATCH);
    expect(totalUnits).toBe(field.cleanedUnits);
    expect(totalCredits).toBe(totalUnits * stats.creditPerTrash);
    expect(onCommit).toHaveBeenCalled();
    expect(field.flightCount).toBeGreaterThan(0);
  });

  it("syncs remote players' cleared chunks directly onto the island mask", () => {
    const field = createTrashField(1);
    const targetChunk = worldToChunkId(30, 30);
    const chunkArray = Array(256).fill(0);
    chunkArray[targetChunk] = 800;

    syncRemoteChunks(field, chunkArray);

    const { mx, mz } = worldToMaskCoord(30, 30);
    expect(field.maskRgba[(mz * MASK_SIZE + mx) * 4]).toBe(0);
    expect(field.cleanedUnits).toBeGreaterThan(100);
  });

  it("scales vacuum upgrade tiers monotonically", () => {
    for (let lvl = 1; lvl < MAX_UPGRADE_LEVEL; lvl++) {
      const cur = getVacuumStats({ area: lvl, speed: lvl, power: lvl }, false);
      const nxt = getVacuumStats({ area: lvl + 1, speed: lvl + 1, power: lvl + 1 }, false);
      expect(nxt.intakeRadius).toBeGreaterThan(cur.intakeRadius);
      expect(nxt.brushRadius).toBeGreaterThan(cur.brushRadius);
      expect(nxt.erodeRate).toBeGreaterThan(cur.erodeRate);
      expect(nxt.intakeRate).toBeGreaterThan(cur.intakeRate);
      expect(nxt.pullSpeed).toBeGreaterThan(cur.pullSpeed);
      const cost = getUpgradeCost("area", lvl);
      expect(cost).not.toBeNull();
      expect(canAffordUpgrade(cost!, "area", lvl)).toBe(true);
    }
    expect(getUpgradeCost("power", MAX_UPGRADE_LEVEL)).toBeNull();
  });

  it("clears a continuous trail via swept capsule while sprinting at 6.4 m/s", () => {
    const field = createTrashField(1);
    const lv1 = getVacuumStats({ area: 1, speed: 1, power: 1 }, false);

    const startX = 16;
    const speedMps = 6.4;
    const dt = 1 / 60;
    const frames = 90; // 1.5s => 9.6m traversed at 6.4 m/s

    for (let f = 0; f < frames; f++) {
      const px = startX + f * speedMps * dt;
      stepTrashField(field, {
        delta: dt,
        playerX: px,
        playerY: 1.78,
        playerZ: 18,
        aimDirX: 0.9,
        aimDirY: -0.42,
        aimDirZ: 0.0,
        nozzleX: px + 0.4,
        nozzleY: 1.1,
        nozzleZ: 18,
        stats: lv1,
        isVacuuming: true,
      });
    }

    expect(field.cleanedUnits).toBeGreaterThan(60);
    // Verify an interior sample along the walked nozzle trajectory actually eroded
    const sample = worldToMaskCoord(21.5, 18);
    expect(field.maskRgba[(sample.mz * MASK_SIZE + sample.mx) * 4]).toBeLessThan(180);
  });

  it("caps flying suction pieces proportionally when only 1 tiny trash patch erodes", () => {
    const field = createTrashField(1);
    field.maskRgba.fill(0);
    const { mx, mz } = worldToMaskCoord(24, 18);
    field.maskRgba[(mz * MASK_SIZE + mx) * 4] = 90;

    const lv1 = getVacuumStats({ area: 1, speed: 1, power: 1 }, false);
    for (let f = 0; f < 10; f++) {
      stepTrashField(field, {
        delta: 1 / 60,
        playerX: 22.0,
        playerY: 1.78,
        playerZ: 18,
        aimDirX: 0.9,
        aimDirY: -0.44,
        aimDirZ: 0.0,
        nozzleX: 22.5,
        nozzleY: 1.1,
        nozzleZ: 18,
        stats: lv1,
        isVacuuming: true,
      });
    }

    expect(field.flightCount).toBeLessThanOrEqual(2);
  });

  it("applies streamed remote clean stamps directly onto the mask for live Stage sync", () => {
    const field = createTrashField(1);
    const { mx, mz } = worldToMaskCoord(24, 18);
    expect(field.maskRgba[(mz * MASK_SIZE + mx) * 4]).toBeGreaterThan(100);

    const cleared = applyCleanStamps(field, [{ seq: 1, x: 24, z: 18, r: 2.2, sender: "0xabc" }]);
    expect(cleared).toBeGreaterThan(20);
    expect(field.maskRgba[(mz * MASK_SIZE + mx) * 4]).toBe(0);
    expect(field.cleanedUnits).toBe(cleared);
    expect(field.maskDirty).toBe(true);
  });

  it("completely hides trash below threshold and leaves zero shrunk remnants", () => {
    expect(computeTrashVisibility(0, 0.1)).toBe(0);
    expect(computeTrashVisibility(0.08, 0.1)).toBe(0);
    expect(computeTrashVisibility(0.1, 0.1)).toBe(0);
    expect(computeTrashVisibility(0.26, 0.1)).toBe(1);
  });

  it("drives vacuumed texels fully to zero and drains flight pieces cleanly after stopping", () => {
    const field = createTrashField(1);
    const stats = getVacuumStats({ area: 2, speed: 3, power: 2 }, false);
    const { mx, mz } = worldToMaskCoord(24, 18);

    // Vacuum steadily on one spot for 1.2s
    for (let f = 0; f < 72; f++) {
      stepTrashField(field, {
        delta: 1 / 60,
        playerX: 21.8,
        playerY: 1.78,
        playerZ: 18,
        aimDirX: 0.9,
        aimDirY: -0.44,
        aimDirZ: 0.0,
        nozzleX: 22.3,
        nozzleY: 1.1,
        nozzleZ: 18,
        stats,
        isVacuuming: true,
      });
    }

    // Center texel must be completely 0 (no stuck low non-zero value)
    expect(field.maskRgba[(mz * MASK_SIZE + mx) * 4]).toBe(0);
    expect(field.maskVersion).toBeGreaterThan(1);

    // Stop vacuuming and advance 0.5s -> flight queue must drain cleanly to 0
    for (let f = 0; f < 30; f++) {
      stepTrashField(field, {
        delta: 1 / 60,
        playerX: 21.8,
        playerY: 1.78,
        playerZ: 18,
        aimDirX: 0.9,
        aimDirY: -0.44,
        aimDirZ: 0.0,
        nozzleX: 22.3,
        nozzleY: 1.1,
        nozzleZ: 18,
        stats,
        isVacuuming: false,
      });
    }
    expect(field.flightCount).toBe(0);
  });
});

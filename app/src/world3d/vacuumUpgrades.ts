export type VacuumUpgradeKey = "area" | "speed" | "power";

export interface VacuumUpgradeLevels {
  area: number;
  speed: number;
  power: number;
}

export interface VacuumStats {
  intakeRadius: number;
  brushRadius: number;
  coneMinDot: number;
  erodeRate: number;
  intakeRate: number;
  pullSpeed: number;
  creditPerTrash: number;
  moveSpeedBonus: number;
}

export const MAX_UPGRADE_LEVEL = 5;

export const DEFAULT_UPGRADE_LEVELS: VacuumUpgradeLevels = {
  area: 1,
  speed: 1,
  power: 1,
};

const AREA_RADIUS = [4.0, 4.8, 5.6, 6.4, 7.4] as const;
const BRUSH_RADIUS = [1.45, 1.80, 2.20, 2.65, 3.15] as const;
const CONE_MIN_DOT = [0.35, 0.15, -0.05, -0.25, -0.55] as const;
const ERODE_RATE = [755, 900, 1080, 1280, 1520] as const;
const INTAKE_RATE = [12, 18, 26, 36, 48] as const;
const PULL_SPEED = [7.0, 9.2, 11.8, 14.8, 18.2] as const;
const CREDIT_PER_TRASH = [1, 2, 3, 4, 6] as const;
const MOVE_SPEED_BONUS = [1.0, 1.05, 1.1, 1.16, 1.22] as const;

export const UPGRADE_COSTS: Record<VacuumUpgradeKey, readonly number[]> = {
  area: [220, 680, 1850, 4800],
  speed: [190, 580, 1550, 4000],
  power: [260, 800, 2200, 5600],
};

function clampLevel(lvl: number): number {
  return Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.floor(lvl)));
}

export function getVacuumStats(
  levels: VacuumUpgradeLevels,
  overdriveActive = false
): VacuumStats {
  const areaIdx = clampLevel(levels.area) - 1;
  const speedIdx = clampLevel(levels.speed) - 1;
  const powerIdx = clampLevel(levels.power) - 1;

  const baseRadius = AREA_RADIUS[areaIdx];
  const baseBrush = BRUSH_RADIUS[areaIdx];
  const baseDot = CONE_MIN_DOT[areaIdx];
  const baseErode = ERODE_RATE[speedIdx];
  const baseRate = INTAKE_RATE[speedIdx];
  const basePull = PULL_SPEED[powerIdx];
  const baseCredit = CREDIT_PER_TRASH[powerIdx];
  const baseMove = MOVE_SPEED_BONUS[powerIdx];

  if (!overdriveActive) {
    return {
      intakeRadius: baseRadius,
      brushRadius: baseBrush,
      coneMinDot: baseDot,
      erodeRate: baseErode,
      intakeRate: baseRate,
      pullSpeed: basePull,
      creditPerTrash: baseCredit,
      moveSpeedBonus: baseMove,
    };
  }

  return {
    intakeRadius: Number((baseRadius * 1.15).toFixed(2)),
    brushRadius: Number((baseBrush * 1.18).toFixed(2)),
    coneMinDot: Math.min(baseDot, -0.35),
    erodeRate: Math.round(baseErode * 1.32),
    intakeRate: Math.round(baseRate * 1.35),
    pullSpeed: Number((basePull * 1.25).toFixed(2)),
    creditPerTrash: baseCredit,
    moveSpeedBonus: baseMove,
  };
}

export function getUpgradeCost(
  key: VacuumUpgradeKey,
  currentLevel: number
): number | null {
  const lvl = Math.floor(currentLevel);
  if (lvl < 1 || lvl >= MAX_UPGRADE_LEVEL) return null;
  return UPGRADE_COSTS[key][lvl - 1] ?? null;
}

export function canAffordUpgrade(
  credits: number,
  key: VacuumUpgradeKey,
  currentLevel: number
): boolean {
  const cost = getUpgradeCost(key, currentLevel);
  return cost !== null && credits >= cost;
}

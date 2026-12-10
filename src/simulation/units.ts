import { Vec3 } from './types';

export const MILS_PER_CIRCLE = 6000;

/**
 * Inverted mortar sight elevation base:
 * Sight reading decreases as elevation angle increases (1 mil per 1 angular mil):
 * 45° = 750 angular mils -> 10-00 (1000) sight mils (1750 - 750)
 * 51° = 850 angular mils -> 09-00 (900) sight mils (1750 - 850)
 * 85° = 1417 angular mils -> 03-33 (333) sight mils (1750 - 1417)
 */
export const SIGHT_ELEV_BASE_MILS = 1750;

export function normalizeMils(mils: number): number {
  const m = Math.round(mils) % MILS_PER_CIRCLE;
  return m < 0 ? m + MILS_PER_CIRCLE : m;
}

export function normalizeMilsFloat(mils: number): number {
  const m = mils % MILS_PER_CIRCLE;
  return m < 0 ? m + MILS_PER_CIRCLE : m;
}

export function milsToRad(mils: number): number {
  return (mils / MILS_PER_CIRCLE) * Math.PI * 2;
}

export function radToMils(rad: number): number {
  return (rad / (Math.PI * 2)) * MILS_PER_CIRCLE;
}

export function degToMils(deg: number): number {
  return (deg / 360) * MILS_PER_CIRCLE;
}

export function milsToDeg(mils: number): number {
  return (mils / MILS_PER_CIRCLE) * 360;
}

/**
 * Converts mortar sight elevation (where 10-00 = 45°, 09-00 = 51°) to true barrel elevation angle in radians.
 */
export function sightElevToRad(sightElevMils: number): number {
  return milsToRad(SIGHT_ELEV_BASE_MILS - sightElevMils);
}

/**
 * Converts mortar sight elevation (where 10-00 = 45°, 09-00 = 51°) to true barrel elevation angle in degrees.
 */
export function sightElevToDeg(sightElevMils: number): number {
  return milsToDeg(SIGHT_ELEV_BASE_MILS - sightElevMils);
}

/**
 * Converts a true elevation angle in degrees to mortar sight elevation mils (45° -> 1000, 51° -> 900).
 */
export function degToSightElev(deg: number): number {
  return Math.round(SIGHT_ELEV_BASE_MILS - degToMils(deg));
}

/**
 * Shortest signed angular difference (target - base) in [-2999, +3000] mils.
 * Positive = Правіше (clockwise), Negative = Лівіше (counter-clockwise).
 */
export function signedMilsDelta(targetMils: number, baseMils: number): number {
  let diff = normalizeMils(targetMils) - normalizeMils(baseMils);
  if (diff > 3000) diff -= MILS_PER_CIRCLE;
  if (diff <= -3000) diff += MILS_PER_CIRCLE;
  return diff;
}

/**
 * Computes the actual world directional angle (azimuth) to the Aiming Point (ОТН) on the terrain
 * under the MPM-44M goniometer convention (30-00 = opposite barrel direction,
 * increasing goniometer rotates counter-clockwise).
 * Formula: α_ОТН = ОН - Кутомір_на_ОТН (mod 6000)
 */
export function computeActualOthAzimuthMils(
  mainDirectionMils: number,
  aimPointAngleMils: number
): number {
  return normalizeMils(mainDirectionMils - aimPointAngleMils);
}

/**
 * Computes the actual world directional angle (azimuth) where the MPM-44M sight objective points
 * given the barrel's world azimuth and the current goniometer setting.
 * At goniometer 30-00 (3000), the objective points opposite the barrel (α_ствола - 3000).
 * Increasing goniometer rotates the objective counter-clockwise (decreasing world azimuth).
 * Formula: α_об'єктива = α_ствола - Кутомір (mod 6000)
 */
export function computeObjectiveWorldAzimuthMils(
  barrelAzimuthMils: number,
  goniometerMils: number
): number {
  return normalizeMils(barrelAzimuthMils - goniometerMils);
}

/**
 * Converts mortar goniometer setting (Кутомір по ОТН) + ОН + ОТН into world firing azimuth.
 * Formula: α_стрільби = ОН + (Кутомір - ОТН) mod 6000
 */
export function goniometerToWorldAzimuth(
  goniometerMils: number,
  mainDirectionMils: number,
  aimPointAngleMils: number
): number {
  return normalizeMils(mainDirectionMils + (goniometerMils - aimPointAngleMils));
}

/**
 * Converts desired world firing azimuth into mortar goniometer setting (Кутомір по ОТН).
 * Formula: Доворот = α_ц - ОН; Кутомір = ОТН + Доворот mod 6000
 */
export function worldAzimuthToGoniometer(
  worldAzimuthMils: number,
  mainDirectionMils: number,
  aimPointAngleMils: number
): number {
  const deflection = signedMilsDelta(worldAzimuthMils, mainDirectionMils);
  return normalizeMils(aimPointAngleMils + deflection);
}

/**
 * Formats sight elevation as 3 digits without dash, except extreme value 1000 (e.g. 333, 700, 900, 1000).
 */
export function formatSightElev(sightElevMils: number): string {
  const rounded = Math.round(sightElevMils);
  return String(rounded).padStart(3, '0');
}

/**
 * Parses sight elevation from either plain digits ("750", "900", "1000") or "XX-XX" ("07-50").
 */
export function parseSightElev(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  if (/^\d{1,2}-\d{1,2}$/.test(cleaned)) {
    const [h, t] = cleaned.split('-').map(Number);
    if (t >= 100) return null;
    return h * 100 + t;
  }
  if (/^\d{3,4}$/.test(cleaned)) {
    return Number(cleaned);
  }
  return null;
}

/**
 * Formats artillery direction/goniometer mils in 60-00 notation: e.g. 1425 -> "14-25", 85 -> "00-85"
 */
export function formatMils(mils: number): string {
  const norm = normalizeMils(mils);
  const hundreds = Math.floor(norm / 100);
  const tens = norm % 100;
  return `${String(hundreds).padStart(2, '0')}-${String(tens).padStart(2, '0')}`;
}

/**
 * Formats a signed mils deflection: e.g. +245 -> "Пр 02-45", -50 -> "Лв 00-50", 0 -> "00-00"
 */
export function formatDeflectionMils(deltaMils: number): string {
  if (deltaMils === 0) return '00-00';
  const absFormatted = formatMils(Math.abs(deltaMils));
  return deltaMils > 0 ? `Пр ${absFormatted}` : `Лв ${absFormatted}`;
}

/**
 * Parses either "14-25" or "1425" into integer mils. Returns null if invalid.
 */
export function parseMils(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  if (/^\d{1,2}-\d{1,2}$/.test(cleaned)) {
    const [h, t] = cleaned.split('-').map(Number);
    if (t >= 100) return null;
    return normalizeMils(h * 100 + t);
  }
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return normalizeMils(Number(cleaned));
  }
  return null;
}

/**
 * Computes topographic horizontal distance, azimuth (mils clockwise from North -Z),
 * and elevation difference deltaH = target.y - origin.y.
 */
export function computeTopographicData(origin: Vec3, target: Vec3): {
  distanceM: number;
  azimuthMils: number;
  deltaH: number;
} {
  const dx = target.x - origin.x; // East
  const dz = target.z - origin.z; // South (North is -Z)
  const distanceM = Math.hypot(dx, dz);
  // Clockwise from North (-Z): atan2(dx, -dz)
  let azRad = Math.atan2(dx, -dz);
  if (azRad < 0) azRad += Math.PI * 2;
  const azimuthMils = normalizeMilsFloat(radToMils(azRad));
  const deltaH = target.y - origin.y;
  return { distanceM, azimuthMils, deltaH };
}

/**
 * Converts world coordinates (x=East, z=-North) to 10-digit MGRS coordinates (1 m precision)
 * anchored at Firing Position 36U UB 41200 82400.
 */
export const MGRS_GRID_ZONE_SQUARE = '36U UB';
export const MGRS_ORIGIN_EASTING = 41200;
export const MGRS_ORIGIN_NORTHING = 82400;

export function worldToTacticalGrid(pos: Vec3): {
  zoneSquare: string;
  eastingStr: string;
  northingStr: string;
  mgrs: string;
  easting: number;
  northing: number;
  altH: number;
} {
  const easting = Math.max(0, Math.min(99999, Math.round(MGRS_ORIGIN_EASTING + pos.x)));
  const northing = Math.max(0, Math.min(99999, Math.round(MGRS_ORIGIN_NORTHING - pos.z)));
  const eastingStr = String(easting).padStart(5, '0');
  const northingStr = String(northing).padStart(5, '0');
  return {
    zoneSquare: MGRS_GRID_ZONE_SQUARE,
    eastingStr,
    northingStr,
    mgrs: `${MGRS_GRID_ZONE_SQUARE} ${eastingStr} ${northingStr}`,
    easting,
    northing,
    altH: Math.round(pos.y),
  };
}

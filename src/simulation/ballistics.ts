import { groundHeightAt } from './terrain';
import {
  BallisticPoint,
  ChargeIndex,
  ChargeSpec,
  MortarSettings,
  TrajectoryResult,
  Vec3,
  WeatherState,
} from './types';
import { milsToRad, sightElevToRad } from './units';

export const GRAVITY = 9.80665; // m/s^2
export const STD_TEMP_C = 15;
export const STD_PRESSURE_MMHG = 750;
export const STD_AIR_DENSITY = 1.225; // kg/m^3

// 120mm Mortar HE Shell (ОФ-843Б / M120 class) physical parameters
export const SHELL_MASS_KG = 16.0;
export const SHELL_DIAMETER_M = 0.12;
export const SHELL_AREA_M2 = Math.PI * (SHELL_DIAMETER_M / 2) ** 2;
export const SHELL_DRAG_COEFF = 0.245;
export const BASE_DRAG_FACTOR =
  (STD_AIR_DENSITY * SHELL_DRAG_COEFF * SHELL_AREA_M2) / (2 * SHELL_MASS_KG);

export const MIN_ELEVATION_MILS = 333; // 85° (найбільший кут, найменша дальність)
export const MAX_ELEVATION_MILS = 1000; // 45° (приціл 10-00, найбільша дальність)

export const CHARGES: ChargeSpec[] = [
  { id: 0, name: 'Заряд 0 (Основний)', shortName: 'З-0', muzzleVelocity: 120, minRange: 440, maxRange: 1320 },
  { id: 1, name: 'Заряд 1', shortName: 'З-1', muzzleVelocity: 155, minRange: 720, maxRange: 2130 },
  { id: 2, name: 'Заряд 2', shortName: 'З-2', muzzleVelocity: 190, minRange: 1050, maxRange: 3040 },
  { id: 3, name: 'Заряд 3', shortName: 'З-3', muzzleVelocity: 225, minRange: 1450, maxRange: 4030 },
  { id: 4, name: 'Заряд 4', shortName: 'З-4', muzzleVelocity: 260, minRange: 1900, maxRange: 5060 },
  { id: 5, name: 'Заряд 5', shortName: 'З-5', muzzleVelocity: 295, minRange: 2350, maxRange: 6100 },
  { id: 6, name: 'Заряд 6 (Повний)', shortName: 'З-6', muzzleVelocity: 325, minRange: 2800, maxRange: 7020 },
];

export const STANDARD_WEATHER: WeatherState = {
  id: 'standard',
  name: 'Табличні (Штиль)',
  windSpeed: 0,
  windDirMils: 0,
  temperatureC: STD_TEMP_C,
  pressureMmHg: STD_PRESSURE_MMHG,
};

export function getChargeSpec(charge: ChargeIndex): ChargeSpec {
  return CHARGES[charge] ?? CHARGES[0];
}

/**
 * Air density ratio (rho / rho_0) from temperature (°C), pressure (mmHg), and altitude delta (m).
 */
export function airDensityRatio(
  temperatureC: number,
  pressureMmHg: number,
  altitudeAboveMortarM: number
): number {
  const tempK = Math.max(210, temperatureC + 273.15);
  const stdTempK = STD_TEMP_C + 273.15;
  // Barometric scale height ~8400m
  const altFactor = Math.exp(-Math.max(-500, altitudeAboveMortarM) / 8400);
  const pressureRatio = (pressureMmHg / STD_PRESSURE_MMHG) * altFactor;
  return pressureRatio * (stdTempK / tempK);
}

/**
 * Meteorological wind vector in world space (m/s).
 * windDirMils is where wind blows FROM (0 = from North/-Z -> blows toward South/+Z).
 */
export function computeWindVector(weather: WeatherState): Vec3 {
  if (weather.windSpeed <= 0) return { x: 0, y: 0, z: 0 };
  const dirFromRad = milsToRad(weather.windDirMils);
  return {
    x: -weather.windSpeed * Math.sin(dirFromRad),
    y: 0,
    z: weather.windSpeed * Math.cos(dirFromRad),
  };
}

/**
 * Effective muzzle velocity adjusted slightly by propellant charge temperature
 * (~0.12% per 1°C away from +15°C, realistic artillery ballistic effect).
 */
export function effectiveMuzzleVelocity(charge: ChargeIndex, temperatureC: number): number {
  const baseV0 = getChargeSpec(charge).muzzleVelocity;
  const tempDelta = temperatureC - STD_TEMP_C;
  return baseV0 * (1 + tempDelta * 0.0011);
}

export function getMortarMuzzlePosition(): Vec3 {
  const groundY = groundHeightAt(0, 0);
  return { x: 0, y: groundY + 1.25, z: 0 };
}

/**
 * Simulates the 3D ballistic trajectory of a 120mm mortar shell using RK4 integration.
 */
export function simulateTrajectory(
  settings: Pick<MortarSettings, 'charge' | 'elevationMils' | 'azimuthMils'>,
  weather: WeatherState,
  options?: {
    flatGroundY?: number; // Optional fixed ground Y for generating standard firing tables
    sampleIntervalSec?: number;
    dt?: number;
  }
): TrajectoryResult {
  const dt = options?.dt ?? 0.04;
  const sampleInterval = options?.sampleIntervalSec ?? 0.1;
  const origin =
    options?.flatGroundY !== undefined
      ? { x: 0, y: options.flatGroundY, z: 0 }
      : getMortarMuzzlePosition();

  const elevRad = sightElevToRad(settings.elevationMils);
  const azRad = milsToRad(settings.azimuthMils);
  const v0 = effectiveMuzzleVelocity(settings.charge, weather.temperatureC);
  const wind = computeWindVector(weather);

  let x = origin.x;
  let y = origin.y;
  let z = origin.z;
  let vx = v0 * Math.cos(elevRad) * Math.sin(azRad);
  let vy = v0 * Math.sin(elevRad);
  let vz = -v0 * Math.cos(elevRad) * Math.cos(azRad);

  const points: BallisticPoint[] = [{ t: 0, x, y, z, vx, vy, vz }];
  let t = 0;
  let maxAltitude = y;
  let nextSampleT = sampleInterval;

  const accel = (py: number, pvx: number, pvy: number, pvz: number) => {
    const relX = pvx - wind.x;
    const relY = pvy - wind.y;
    const relZ = pvz - wind.z;
    const relSpeed = Math.hypot(relX, relY, relZ);
    const rhoRatio = airDensityRatio(
      weather.temperatureC,
      weather.pressureMmHg,
      py - origin.y
    );
    const drag = BASE_DRAG_FACTOR * rhoRatio * relSpeed;
    return {
      ax: -drag * relX,
      ay: -GRAVITY - drag * relY,
      az: -drag * relZ,
    };
  };

  const maxSteps = 3000; // up to 120s flight
  for (let step = 0; step < maxSteps; step++) {
    const prevX = x;
    const prevY = y;
    const prevZ = z;
    const prevVx = vx;
    const prevVy = vy;
    const prevVz = vz;
    const prevT = t;

    // RK4 step
    const a1 = accel(y, vx, vy, vz);
    const k1vx = a1.ax * dt;
    const k1vy = a1.ay * dt;
    const k1vz = a1.az * dt;
    const k1x = vx * dt;
    const k1y = vy * dt;
    const k1z = vz * dt;

    const a2 = accel(y + k1y * 0.5, vx + k1vx * 0.5, vy + k1vy * 0.5, vz + k1vz * 0.5);
    const k2vx = a2.ax * dt;
    const k2vy = a2.ay * dt;
    const k2vz = a2.az * dt;
    const k2x = (vx + k1vx * 0.5) * dt;
    const k2y = (vy + k1vy * 0.5) * dt;
    const k2z = (vz + k1vz * 0.5) * dt;

    const a3 = accel(y + k2y * 0.5, vx + k2vx * 0.5, vy + k2vy * 0.5, vz + k2vz * 0.5);
    const k3vx = a3.ax * dt;
    const k3vy = a3.ay * dt;
    const k3vz = a3.az * dt;
    const k3x = (vx + k2vx * 0.5) * dt;
    const k3y = (vy + k2vy * 0.5) * dt;
    const k3z = (vz + k2vz * 0.5) * dt;

    const a4 = accel(y + k3y, vx + k3vx, vy + k3vy, vz + k3vz);
    const k4vx = a4.ax * dt;
    const k4vy = a4.ay * dt;
    const k4vz = a4.az * dt;
    const k4x = (vx + k3vx) * dt;
    const k4y = (vy + k3vy) * dt;
    const k4z = (vz + k3vz) * dt;

    x += (k1x + 2 * k2x + 2 * k3x + k4x) / 6;
    y += (k1y + 2 * k2y + 2 * k3y + k4y) / 6;
    z += (k1z + 2 * k2z + 2 * k3z + k4z) / 6;
    vx += (k1vx + 2 * k2vx + 2 * k3vx + k4vx) / 6;
    vy += (k1vy + 2 * k2vy + 2 * k3vy + k4vy) / 6;
    vz += (k1vz + 2 * k2vz + 2 * k3vz + k4vz) / 6;
    t += dt;

    if (y > maxAltitude) maxAltitude = y;

    const surfaceY =
      options?.flatGroundY !== undefined ? options.flatGroundY : groundHeightAt(x, z);

    // Check terrain intersection only after descending or clearing muzzle
    if (t > 0.25 && y <= surfaceY) {
      const prevSurfaceY =
        options?.flatGroundY !== undefined
          ? options.flatGroundY
          : groundHeightAt(prevX, prevZ);
      const prevGap = prevY - prevSurfaceY;
      const currGap = surfaceY - y;
      const frac = Math.max(0, Math.min(1, prevGap / Math.max(1e-6, prevGap + currGap)));

      const hitX = prevX + (x - prevX) * frac;
      const hitZ = prevZ + (z - prevZ) * frac;
      const hitY =
        options?.flatGroundY !== undefined
          ? options.flatGroundY
          : groundHeightAt(hitX, hitZ);
      const hitT = prevT + dt * frac;
      const hitVx = prevVx + (vx - prevVx) * frac;
      const hitVy = prevVy + (vy - prevVy) * frac;
      const hitVz = prevVz + (vz - prevVz) * frac;

      points.push({
        t: hitT,
        x: hitX,
        y: hitY,
        z: hitZ,
        vx: hitVx,
        vy: hitVy,
        vz: hitVz,
      });

      return {
        points,
        impact: { x: hitX, y: hitY, z: hitZ },
        flightTime: hitT,
        maxAltitude: maxAltitude - origin.y,
        impactVelocity: Math.hypot(hitVx, hitVy, hitVz),
        horizontalRange: Math.hypot(hitX - origin.x, hitZ - origin.z),
      };
    }

    if (t >= nextSampleT) {
      points.push({ t, x, y, z, vx, vy, vz });
      nextSampleT += sampleInterval;
    }
  }

  return {
    points,
    impact: { x, y, z },
    flightTime: t,
    maxAltitude: maxAltitude - origin.y,
    impactVelocity: Math.hypot(vx, vy, vz),
    horizontalRange: Math.hypot(x - origin.x, z - origin.z),
  };
}

/**
 * Samples a trajectory at a specific elapsed flight time t (linearly interpolated).
 */
export function sampleTrajectoryAtTime(
  trajectory: TrajectoryResult,
  t: number
): BallisticPoint {
  const pts = trajectory.points;
  if (pts.length === 0) {
    return { t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  }
  if (t <= 0) return pts[0];
  if (t >= trajectory.flightTime) return pts[pts.length - 1];

  // Binary search for segment
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const p0 = pts[lo];
  const p1 = pts[hi];
  const span = Math.max(1e-6, p1.t - p0.t);
  const alpha = Math.max(0, Math.min(1, (t - p0.t) / span));

  return {
    t,
    x: p0.x + (p1.x - p0.x) * alpha,
    y: p0.y + (p1.y - p0.y) * alpha,
    z: p0.z + (p1.z - p0.z) * alpha,
    vx: p0.vx + (p1.vx - p0.vx) * alpha,
    vy: p0.vy + (p1.vy - p0.vy) * alpha,
    vz: p0.vz + (p1.vz - p0.vz) * alpha,
  };
}

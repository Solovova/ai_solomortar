import {
  CHARGES,
  MAX_ELEVATION_MILS,
  MIN_ELEVATION_MILS,
  STANDARD_WEATHER,
  STD_PRESSURE_MMHG,
  STD_TEMP_C,
  getMortarMuzzlePosition,
  simulateTrajectory,
} from './ballistics';
import { groundHeightAt } from './terrain';
import {
  ChargeIndex,
  FiringTableRow,
  MeteoCorrectionBreakdown,
  MortarSettings,
  ObserverObservation,
  OrientationSettings,
  TargetInfo,
  Vec3,
  WeatherState,
} from './types';
import {
  computeActualOthAzimuthMils,
  computeTopographicData,
  goniometerToWorldAzimuth,
  milsToRad,
  normalizeMils,
  radToMils,
  sightElevToRad,
  signedMilsDelta,
  worldAzimuthToGoniometer,
} from './units';

export const DEFAULT_ORIENTATION: OrientationSettings = {
  mainDirectionMils: 0, // 00-00 (Північ)
  aimPointAngleMils: 3000, // 30-00 (нульова лінія прицілювання МПМ-44М — прямо по курсу ствола)
};

/**
 * Updates orientation and mortar settings when ONLY Кутомір на ОТН (aimPointAngleMils) changes.
 * Because the physical aiming point (ОТН) on the terrain stays anchored at its actual azimuth
 * and the current deflection from ОН is preserved, changing Кутомір на ОТН rotates BOTH:
 * - the sight objective relative to the barrel (goniometerMils), AND
 * - the mortar barrel relative to the terrain (azimuthMils).
 */
export function applyAimPointGoniometerChange(
  prevOrientation: OrientationSettings,
  prevSettings: MortarSettings,
  nextAimPointAngleMils: number
): { nextOrientation: OrientationSettings; nextSettings: MortarSettings } {
  const normalizedAimPoint = normalizeMils(nextAimPointAngleMils);
  const actualOthMils = computeActualOthAzimuthMils(
    prevOrientation.mainDirectionMils,
    prevOrientation.aimPointAngleMils
  );
  const currentDeflection = signedMilsDelta(
    prevSettings.azimuthMils,
    prevOrientation.mainDirectionMils
  );

  const nextMainDirectionMils = normalizeMils(actualOthMils + normalizedAimPoint - 3000);
  const nextGoniometerMils = normalizeMils(normalizedAimPoint + currentDeflection);
  const nextAzimuthMils = goniometerToWorldAzimuth(
    nextGoniometerMils,
    nextMainDirectionMils,
    normalizedAimPoint
  );

  return {
    nextOrientation: {
      mainDirectionMils: nextMainDirectionMils,
      aimPointAngleMils: normalizedAimPoint,
    },
    nextSettings: {
      ...prevSettings,
      goniometerMils: nextGoniometerMils,
      azimuthMils: nextAzimuthMils,
    },
  };
}

const firingTableCache = new Map<ChargeIndex, FiringTableRow[]>();

/**
 * Generates standard Firing Table rows for a given propellant charge (flat ground, standard weather).
 */
export function getFiringTableForCharge(charge: ChargeIndex): FiringTableRow[] {
  const cached = firingTableCache.get(charge);
  if (cached) return cached;

  const rows: FiringTableRow[] = [];
  // Sample sight elevation from 350 (~84°) up to 1000 (45°) in steps of 25 mils
  const samples: { elev: number; range: number; time: number; maxY: number }[] = [];
  for (let elev = 350; elev <= MAX_ELEVATION_MILS; elev += 25) {
    const sim = simulateTrajectory(
      { charge, elevationMils: elev, azimuthMils: 0 },
      STANDARD_WEATHER,
      { flatGroundY: 120, dt: 0.05 }
    );
    samples.push({
      elev,
      range: sim.horizontalRange,
      time: sim.flightTime,
      maxY: sim.maxAltitude,
    });
  }

  const spec = CHARGES[charge];
  const minR = Math.ceil(spec.minRange / 100) * 100;
  const maxR = Math.floor(spec.maxRange / 100) * 100;

  for (let r = minR; r <= maxR; r += 100) {
    // Find bracketing elevation samples (range increases as sight rises from 350 toward 1000)
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (r >= a.range && r <= b.range) {
        const span = Math.max(1e-6, b.range - a.range);
        const f = (r - a.range) / span;
        const elev = Math.round(a.elev + (b.elev - a.elev) * f);
        const time = a.time + (b.time - a.time) * f;
        const maxY = a.maxY + (b.maxY - a.maxY) * f;
        const dRangePer10Mils = Math.round(((b.range - a.range) / (b.elev - a.elev)) * 10);
        rows.push({
          rangeMeters: r,
          elevationMils: elev,
          flightTimeSec: Number(time.toFixed(1)),
          maxOrdinateM: Math.round(maxY),
          dRangePer10Mils,
        });
        break;
      }
    }
  }

  firingTableCache.set(charge, rows);
  return rows;
}

/**
 * Picks an optimal propellant charge for a given computed range (aiming for ~55°-72° elevation).
 */
export function selectOptimalCharge(rangeMeters: number): ChargeIndex {
  for (let i = 0; i < CHARGES.length; i++) {
    const c = CHARGES[i];
    // Prefer middle-upper envelope so there's margin for fire corrections
    if (rangeMeters >= c.minRange * 1.05 && rangeMeters <= c.maxRange * 0.92) {
      return c.id;
    }
  }
  for (let i = 0; i < CHARGES.length; i++) {
    const c = CHARGES[i];
    if (rangeMeters >= c.minRange && rangeMeters <= c.maxRange) {
      return c.id;
    }
  }
  return rangeMeters < 600 ? 0 : 6;
}

/**
 * Solves exact elevation (mils) for a horizontal range using binary search on the RK4 model
 * under specified weather and deltaH.
 */
export function solveElevationForRange(
  charge: ChargeIndex,
  targetRangeM: number,
  azimuthMils: number,
  weather: WeatherState,
  targetAltitudeY?: number
): { elevationMils: number; flightTimeSec: number; predictedImpact: Vec3 } {
  let lo = MIN_ELEVATION_MILS; // 333 sight mils (85°, shortest range)
  let hi = MAX_ELEVATION_MILS; // 1000 sight mils (45°, longest range)
  let bestElev = 700;
  let bestSim = simulateTrajectory(
    { charge, elevationMils: bestElev, azimuthMils },
    weather,
    targetAltitudeY !== undefined ? { flatGroundY: targetAltitudeY, dt: 0.05 } : { dt: 0.05 }
  );

  for (let iter = 0; iter < 16; iter++) {
    const mid = Math.round((lo + hi) / 2);
    const sim = simulateTrajectory(
      { charge, elevationMils: mid, azimuthMils },
      weather,
      targetAltitudeY !== undefined ? { flatGroundY: targetAltitudeY, dt: 0.05 } : { dt: 0.05 }
    );
    bestElev = mid;
    bestSim = sim;
    if (sim.horizontalRange > targetRangeM) {
      // Too far -> decrease sight value (steeper elevation angle = shorter range)
      hi = mid;
    } else {
      // Too short -> increase sight value (shallower elevation angle = longer range)
      lo = mid;
    }
    if (hi - lo <= 1) break;
  }

  return {
    elevationMils: bestElev,
    flightTimeSec: bestSim.flightTime,
    predictedImpact: bestSim.impact,
  };
}

/**
 * Computes full Ballistic / Meteo correction breakdown for the Обчислювач worksheet.
 */
export function computeMeteoBreakdown(
  target: TargetInfo,
  weather: WeatherState,
  chosenCharge?: ChargeIndex,
  orientation: OrientationSettings = DEFAULT_ORIENTATION
): MeteoCorrectionBreakdown {
  const origin = getMortarMuzzlePosition();
  const topo = computeTopographicData(origin, target.position);
  const charge = chosenCharge ?? selectOptimalCharge(topo.distanceM);

  // Decompose wind into Range Wind (+ = tailwind pushing shell farther, - = headwind)
  // and Crosswind (+ = wind pushing shell RIGHT of firing line, - = pushing LEFT)
  const azRad = milsToRad(topo.azimuthMils);
  const windFromRad = milsToRad(weather.windDirMils);
  // Air velocity vector: (-sin(windFrom), 0, +cos(windFrom)) * speed
  const wx = -weather.windSpeed * Math.sin(windFromRad);
  const wz = weather.windSpeed * Math.cos(windFromRad);
  // Firing unit vector: (sin(az), 0, -cos(az))
  const rangeWindMs = wx * Math.sin(azRad) + wz * -Math.cos(azRad);
  // Right-of-line unit vector: (cos(az), 0, sin(az))
  const crosswindMs = wx * Math.cos(azRad) + wz * Math.sin(azRad);

  // Estimate flight time from standard solution
  const stdSol = solveElevationForRange(
    charge,
    topo.distanceM,
    topo.azimuthMils,
    STANDARD_WEATHER,
    origin.y
  );
  const flightTime = stdSol.flightTimeSec;

  // Analytical-empirical corrections matching RK4 physics (for teaching the Обчислювач)
  // 1. Temperature effect: warmer air -> lower density + higher muzzle velocity -> longer range
  //    So correction to target range is negative when warm (shoot shorter setting)
  const tempDiff = weather.temperatureC - STD_TEMP_C;
  const deltaRangeTempM = -Math.round(topo.distanceM * tempDiff * 0.0022);

  // 2. Pressure effect: higher pressure -> denser air -> shorter range -> add range
  const pressureDiff = weather.pressureMmHg - STD_PRESSURE_MMHG;
  const deltaRangePressureM = Math.round(topo.distanceM * (pressureDiff / 100) * 0.012);

  // 3. Longitudinal wind: tailwind (+rangeWindMs) pushes shell farther -> subtract range
  const deltaRangeWindM = -Math.round(rangeWindMs * flightTime * 0.48);

  // 4. Altitude difference deltaH: target higher (+deltaH) -> shell hits hillside early (shorter) -> add ~deltaH * cot(theta)
  const elevRad = sightElevToRad(stdSol.elevationMils);
  const deltaRangeAltitudeM = Math.round(topo.deltaH / Math.max(0.5, Math.tan(elevRad)));

  const totalRangeCorrectionM =
    deltaRangeTempM + deltaRangePressureM + deltaRangeWindM + deltaRangeAltitudeM;
  const computedRangeM = Math.max(350, Math.round(topo.distanceM + totalRangeCorrectionM));

  // Crosswind deflection: crosswind pushes shell right (+crosswindMs) -> aim LEFT (-mils)
  const lateralDriftM = crosswindMs * flightTime * 0.45;
  const deltaAzimuthMils = -Math.round(radToMils(Math.atan2(lateralDriftM, topo.distanceM)));
  const computedAzimuthMils = normalizeMils(topo.azimuthMils + deltaAzimuthMils);

  // Recommended elevation using standard table for computedRangeM (or exact solver)
  const exactWeatherSol = solveElevationForRange(
    charge,
    topo.distanceM,
    computedAzimuthMils,
    weather,
    target.position.y
  );

  // Fine-tune azimuth using actual RK4 impact vs target
  const testSim = simulateTrajectory(
    {
      charge,
      elevationMils: exactWeatherSol.elevationMils,
      azimuthMils: computedAzimuthMils,
    },
    weather
  );
  const obs = measureImpactObservation(testSim.impact, target, computedAzimuthMils);
  const fineAzCorrection = -Math.round(radToMils(Math.atan2(obs.lateralMeters, topo.distanceM)));
  const finalAzimuthMils = normalizeMils(computedAzimuthMils + fineAzCorrection);

  const finalElevSol = solveElevationForRange(
    charge,
    topo.distanceM,
    finalAzimuthMils,
    weather,
    target.position.y
  );

  const deflectionFromMainMils = signedMilsDelta(
    finalAzimuthMils,
    orientation.mainDirectionMils
  );
  const recommendedGoniometerMils = worldAzimuthToGoniometer(
    finalAzimuthMils,
    orientation.mainDirectionMils,
    orientation.aimPointAngleMils
  );

  return {
    topoRangeM: Math.round(topo.distanceM),
    topoAzimuthMils: Math.round(topo.azimuthMils),
    deltaH: Math.round(topo.deltaH),
    deltaRangeTempM,
    deltaRangePressureM,
    deltaRangeWindM,
    deltaRangeAltitudeM,
    totalRangeCorrectionM,
    computedRangeM,
    crosswindMs: Number(crosswindMs.toFixed(1)),
    rangeWindMs: Number(rangeWindMs.toFixed(1)),
    deltaAzimuthMils: signedMilsDelta(finalAzimuthMils, Math.round(topo.azimuthMils)),
    computedAzimuthMils: finalAzimuthMils,
    mainDirectionMils: orientation.mainDirectionMils,
    aimPointAngleMils: orientation.aimPointAngleMils,
    deflectionFromMainMils,
    recommendedGoniometerMils,
    recommendedCharge: charge,
    recommendedElevationMils: finalElevSol.elevationMils,
  };
}

/**
 * Measures shell impact offset relative to the Target along the mortar-target line.
 * +lateralMeters = impact fell RIGHT of target (Correction needed: Вліво / Left)
 * +rangeMeters = impact fell OVER/BEYOND target (Correction needed: Менше / Drop)
 */
export function measureImpactObservation(
  impact: Vec3,
  target: TargetInfo,
  firingAzimuthMils: number
): ObserverObservation {
  const azRad = milsToRad(firingAzimuthMils);
  // Vector from target to impact
  const dx = impact.x - target.position.x;
  const dz = impact.z - target.position.z;

  // Project onto firing line (sin(az), -cos(az)) and right-normal (cos(az), sin(az))
  const rangeMeters = Math.round(dx * Math.sin(azRad) + dz * -Math.cos(azRad));
  const lateralMeters = Math.round(dx * Math.cos(azRad) + dz * Math.sin(azRad));
  const radialDistance = Math.round(Math.hypot(dx, dz));

  let status: ObserverObservation['status'] = 'miss';
  if (radialDistance <= target.lethalRadius) {
    status = 'destroyed';
  } else if (radialDistance <= target.damageRadius) {
    status = 'hit';
  }

  return {
    lateralMeters,
    rangeMeters,
    radialDistance,
    status,
  };
}

/**
 * Applies Observer Fire Corrections (Коригування вогню):
 * lateralCorrectionM: + = Move impact RIGHT (Вправо), - = Move impact LEFT (Вліво)
 * rangeCorrectionM: + = Increase range (Більше), - = Decrease range (Менше)
 */
export function applyFireCorrection(
  current: MortarSettings,
  currentEstRangeM: number,
  lateralCorrectionM: number,
  rangeCorrectionM: number,
  orientation: OrientationSettings = DEFAULT_ORIENTATION
): { nextSettings: MortarSettings; nextEstRangeM: number } {
  const safeRange = Math.max(400, currentEstRangeM);
  // Azimuth adjustment in mils: (lateralCorrection / Range) * 955 (6000 / 2pi = 954.93)
  const deltaAzMils = Math.round(radToMils(Math.atan2(lateralCorrectionM, safeRange)));
  const nextGoniometerMils = normalizeMils(current.goniometerMils + deltaAzMils);
  const nextAzimuthMils = goniometerToWorldAzimuth(
    nextGoniometerMils,
    orientation.mainDirectionMils,
    orientation.aimPointAngleMils
  );

  // Convert range correction into elevation adjustment using current charge firing table slope
  const table = getFiringTableForCharge(current.charge);
  let dRangePer10Mils = 35; // fallback m per 10 mils
  if (table.length > 0) {
    let bestRow = table[0];
    let bestDiff = Infinity;
    for (const row of table) {
      const diff = Math.abs(row.elevationMils - current.elevationMils);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestRow = row;
      }
    }
    dRangePer10Mils = Math.max(10, bestRow.dRangePer10Mils);
  }

  // Increasing range (+rangeCorrectionM) increases sight reading (+elevationMils, shallower angle)
  const deltaElevMils = Math.round((rangeCorrectionM / dRangePer10Mils) * 10);
  const nextElevationMils = Math.max(
    MIN_ELEVATION_MILS,
    Math.min(MAX_ELEVATION_MILS, current.elevationMils + deltaElevMils)
  );

  return {
    nextSettings: {
      charge: current.charge,
      elevationMils: nextElevationMils,
      goniometerMils: nextGoniometerMils,
      azimuthMils: nextAzimuthMils,
    },
    nextEstRangeM: Math.max(350, Math.round(safeRange + rangeCorrectionM)),
  };
}

export const WEATHER_PRESETS: WeatherState[] = [
  STANDARD_WEATHER,
  {
    id: 'crosswind',
    name: 'Боковий вітер 11 м/с',
    windSpeed: 11,
    windDirMils: 1500, // Зі сходу (90°), зносить вліво при стрільбі на північ
    temperatureC: 18,
    pressureMmHg: 748,
  },
  {
    id: 'winter_frost',
    name: 'Зимовий мороз -18°C',
    windSpeed: 6,
    windDirMils: 5500,
    temperatureC: -18,
    pressureMmHg: 774,
  },
  {
    id: 'storm_gust',
    name: 'Шквальний зустрічний 16 м/с',
    windSpeed: 16,
    windDirMils: 200,
    temperatureC: 4,
    pressureMmHg: 726,
  },
];

function makeTarget(
  id: string,
  name: string,
  kind: TargetInfo['kind'],
  description: string,
  x: number,
  z: number,
  lethalRadius: number,
  damageRadius: number
): TargetInfo {
  return {
    id,
    name,
    kind,
    description,
    position: { x, y: groundHeightAt(x, z), z },
    lethalRadius,
    damageRadius,
  };
}

export const TRAINING_TARGETS: TargetInfo[] = [
  makeTarget(
    'btr_ridge',
    'Ціль №101 — БТР на висоті',
    'btr',
    'Колісна бронемашина на спостережному рубежі (дальність ~1650 м).',
    420,
    -1590,
    25,
    55
  ),
  makeTarget(
    'bunker_pass',
    'Ціль №204 — Опорний пункт (ДЗОТ)',
    'bunker',
    'Укріплена вогнева точка з траншеєю в улоговині (дальність ~2480 м).',
    -680,
    -2385,
    28,
    60
  ),
  makeTarget(
    'supply_convoy',
    'Ціль №309 — Вантажівка постачання',
    'truck',
    'Колона боєпостачання на польовій дорозі (дальність ~3120 м).',
    920,
    -2980,
    25,
    55
  ),
  makeTarget(
    'enemy_mortar',
    'Ціль №412 — Ворожа мінометна позиція',
    'mortar_pit',
    'Замаскована батарея у складці рельєфу (дальність ~1180 м).',
    -240,
    -1155,
    24,
    50
  ),
];

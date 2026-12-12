import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ELEVATION_MILS,
  MIN_ELEVATION_MILS,
  STANDARD_WEATHER,
  sampleTrajectoryAtTime,
  simulateTrajectory,
} from './ballistics';
import {
  TRAINING_TARGETS,
  WEATHER_PRESETS,
  applyAimPointGoniometerChange,
  applyFireCorrection,
  computeMeteoBreakdown,
  getFiringTableForCharge,
  measureImpactObservation,
  solveElevationForRange,
} from './fireControl';
import {
  computeActualOthAzimuthMils,
  computeObjectiveWorldAzimuthMils,
  computeTopographicData,
  degToMils,
  degToSightElev,
  formatMils,
  formatSightElev,
  goniometerToWorldAzimuth,
  milsToDeg,
  normalizeMils,
  parseMils,
  parseSightElev,
  sightElevToDeg,
  worldAzimuthToGoniometer,
  worldToTacticalGrid,
} from './units';
import { groundHeightAt } from './terrain';
import { computeShellChaseCamera } from '../engine/chaseCamera';

test('60-00 mil conversions, inverted sight (1000=45°, 900=51°) scale, and formatting work accurately', () => {
  assert.equal(degToMils(90), 1500);
  assert.equal(degToMils(180), 3000);
  assert.equal(milsToDeg(1500), 90);
  assert.equal(degToSightElev(45), 1000);
  assert.equal(sightElevToDeg(1000), 45);
  assert.equal(degToSightElev(51), 900);
  assert.equal(sightElevToDeg(900), 51);
  assert.equal(degToSightElev(60), 750);
  assert.equal(sightElevToDeg(750), 60);
  assert.equal(Math.round(sightElevToDeg(333)), 85);
  assert.equal(normalizeMils(-50), 5950);
  assert.equal(normalizeMils(6050), 50);
  assert.equal(formatMils(1425), '14-25');
  assert.equal(formatMils(85), '00-85');
  assert.equal(formatSightElev(700), '700');
  assert.equal(formatSightElev(900), '900');
  assert.equal(formatSightElev(333), '333');
  assert.equal(formatSightElev(1000), '1000');
  assert.equal(parseSightElev('750'), 750);
  assert.equal(parseSightElev('1000'), 1000);
  assert.equal(parseSightElev('07-50'), 750);
  assert.equal(parseMils('14-25'), 1425);
  assert.equal(parseMils('00-85'), 85);
  assert.equal(parseMils('60-99'), 99);
  assert.equal(parseMils('invalid'), null);

  const originGrid = worldToTacticalGrid({ x: 0, y: 121, z: 0 });
  assert.equal(originGrid.mgrs, '36U UB 41200 82400');
  const targetGrid = worldToTacticalGrid({ x: 420, y: 87, z: -1590 });
  assert.equal(targetGrid.mgrs, '36U UB 41620 83990');
});

test('Topographic azimuth follows clockwise-from-North (-Z) convention', () => {
  const origin = { x: 0, y: 120, z: 0 };
  const north = computeTopographicData(origin, { x: 0, y: 120, z: -1000 });
  assert.equal(Math.round(north.distanceM), 1000);
  assert.equal(Math.round(north.azimuthMils), 0);

  const east = computeTopographicData(origin, { x: 1000, y: 120, z: 0 });
  assert.equal(Math.round(east.azimuthMils), 1500);

  const south = computeTopographicData(origin, { x: 0, y: 120, z: 1000 });
  assert.equal(Math.round(south.azimuthMils), 3000);
});

test('ОН (Main Direction) and ОТН (Aiming Point Angle) map accurately to firing azimuth', () => {
  // ОН = 05-00 (500 тд), ОТН = 42-00 (4200 тд), target azimuth = 03-50 (350 тд -> Лівіше 01-50)
  const gon = worldAzimuthToGoniometer(350, 500, 4200);
  assert.equal(gon, 4050); // 42-00 - 01-50 = 40-50
  assert.equal(goniometerToWorldAzimuth(gon, 500, 4200), 350);

  // Wrap-around across 60-00: ОН = 59-00 (5900), ОТН = 01-00 (100), target = 01-20 (120 -> Правіше 02-20)
  const gonWrap = worldAzimuthToGoniometer(120, 5900, 100);
  assert.equal(gonWrap, 320); // 01-00 + 02-20 = 03-20
  assert.equal(goniometerToWorldAzimuth(gonWrap, 5900, 100), 120);
});

test('MPM-44M sight goniometer points opposite barrel at 30-00, rotates CCW with increasing reading, and moves actual ОТН marker when Кутомір на ОТН changes', () => {
  // With ОН = 00-00 (North):
  // 30-00 -> opposite barrel (South, 30-00)
  // 45-00 -> 90° CCW from South (East, 15-00)
  // 00-00 -> forward along barrel (North, 00-00)
  // 15-00 -> 90° CW from South (West, 45-00)
  assert.equal(computeActualOthAzimuthMils(0, 3000), 3000);
  assert.equal(computeActualOthAzimuthMils(0, 4500), 1500);
  assert.equal(computeActualOthAzimuthMils(0, 0), 0);
  assert.equal(computeActualOthAzimuthMils(0, 1500), 4500);

  // Increasing goniometer rotates objective CCW (decreases world directional azimuth)
  assert.equal(computeObjectiveWorldAzimuthMils(0, 3000), 3000);
  assert.equal(computeObjectiveWorldAzimuthMils(0, 3500), 2500); // 5-00 CCW from South
  assert.equal(computeObjectiveWorldAzimuthMils(0, 4500), 1500); // East

  // Custom ОН = 05-00 (500), Кутомір на ОТН = 42-00 (4200) -> actual ОТН = 500 - 4200 = 23-00 (2300)
  assert.equal(computeActualOthAzimuthMils(500, 4200), 2300);

  // When barrel is aimed at any target azimuth using worldAzimuthToGoniometer, sight objective looks at actual ОТН
  const gon = worldAzimuthToGoniometer(850, 500, 4200);
  assert.equal(computeObjectiveWorldAzimuthMils(850, gon), 2300);

  // Changing Кутомір на ОТН (30-00 -> 45-00) keeps ОН (00-00) and barrel azimuth (02-45) fixed,
  // moves actual ОТН direction on terrain (30-00 -> 15-00), and rotates sight objective to track it
  const prevOri = { mainDirectionMils: 0, aimPointAngleMils: 3000 };
  const prevSettings = {
    charge: 2 as const,
    elevationMils: 700,
    goniometerMils: 3245,
    azimuthMils: 245,
  };
  const { nextOrientation, nextSettings } = applyAimPointGoniometerChange(
    prevOri,
    prevSettings,
    4500
  );
  assert.equal(nextOrientation.mainDirectionMils, 0);
  assert.equal(nextOrientation.aimPointAngleMils, 4500);
  assert.equal(nextSettings.azimuthMils, 245);
  assert.equal(nextSettings.goniometerMils, 4745);
  assert.equal(
    computeActualOthAzimuthMils(nextOrientation.mainDirectionMils, nextOrientation.aimPointAngleMils),
    1500
  );
  assert.equal(
    computeObjectiveWorldAzimuthMils(nextSettings.azimuthMils, nextSettings.goniometerMils),
    computeActualOthAzimuthMils(nextOrientation.mainDirectionMils, nextOrientation.aimPointAngleMils)
  );
});

test('RK4 trajectory responds physically to wind, temperature, pressure, and inverted 1000=45°/900=51° sight angle', () => {
  const baseSettings = { charge: 2 as const, elevationMils: 750, azimuthMils: 0 }; // 07-50 = 60°
  const maxRangeSettings = { charge: 2 as const, elevationMils: 1000, azimuthMils: 0 }; // 10-00 = 45°
  const calm = simulateTrajectory(baseSettings, STANDARD_WEATHER, { flatGroundY: 120 });
  const maxRngSim = simulateTrajectory(maxRangeSettings, STANDARD_WEATHER, { flatGroundY: 120 });
  assert.ok(
    maxRngSim.horizontalRange > calm.horizontalRange + 250,
    `Sight 10-00 (45°) range ${maxRngSim.horizontalRange} should exceed 07-50 (60°) range ${calm.horizontalRange}`
  );

  // Headwind (blowing FROM North 00-00 toward South) must shorten range
  const headwind = simulateTrajectory(
    baseSettings,
    { ...STANDARD_WEATHER, windSpeed: 12, windDirMils: 0 },
    { flatGroundY: 120 }
  );
  assert.ok(
    headwind.horizontalRange < calm.horizontalRange - 30,
    `Expected headwind range (${headwind.horizontalRange}) < calm (${calm.horizontalRange})`
  );

  // Tailwind (blowing FROM South 30-00 toward North) must lengthen range
  const tailwind = simulateTrajectory(
    baseSettings,
    { ...STANDARD_WEATHER, windSpeed: 12, windDirMils: 3000 },
    { flatGroundY: 120 }
  );
  assert.ok(
    tailwind.horizontalRange > calm.horizontalRange + 30,
    `Expected tailwind range (${tailwind.horizontalRange}) > calm (${calm.horizontalRange})`
  );

  // East wind (blowing FROM East 15-00 toward West -X) when firing North must drift West (x < 0)
  const eastWind = simulateTrajectory(
    baseSettings,
    { ...STANDARD_WEATHER, windSpeed: 12, windDirMils: 1500 },
    { flatGroundY: 120 }
  );
  assert.ok(
    eastWind.impact.x < -20,
    `Expected east wind lateral drift x < -20, got ${eastWind.impact.x}`
  );

  // Cold (-20°C) & high pressure (780 mmHg) produces shorter range than hot (+35°C) & low pressure (720 mmHg)
  const coldDense = simulateTrajectory(
    baseSettings,
    { ...STANDARD_WEATHER, temperatureC: -20, pressureMmHg: 780 },
    { flatGroundY: 120 }
  );
  const hotThin = simulateTrajectory(
    baseSettings,
    { ...STANDARD_WEATHER, temperatureC: 35, pressureMmHg: 720 },
    { flatGroundY: 120 }
  );
  assert.ok(
    coldDense.horizontalRange < hotThin.horizontalRange - 80,
    `Expected cold/dense range (${coldDense.horizontalRange}) < hot/thin (${hotThin.horizontalRange})`
  );
});

test('Firing tables are monotonic in 03-33..10-00 range and trajectory sampler interpolates smoothly', () => {
  const table2 = getFiringTableForCharge(2);
  assert.ok(table2.length >= 10, 'Charge 2 table should have at least 10 rows');
  for (let i = 0; i < table2.length; i++) {
    assert.ok(
      table2[i].elevationMils >= MIN_ELEVATION_MILS &&
        table2[i].elevationMils <= MAX_ELEVATION_MILS
    );
    if (i > 0) {
      assert.ok(table2[i].rangeMeters > table2[i - 1].rangeMeters);
      assert.ok(table2[i].elevationMils > table2[i - 1].elevationMils);
    }
  }

  const sim = simulateTrajectory(
    { charge: 2, elevationMils: 750, azimuthMils: 500 },
    STANDARD_WEATHER
  );
  const mid = sampleTrajectoryAtTime(sim, sim.flightTime * 0.5);
  assert.ok(mid.y > 120, 'Mid-flight altitude should be well above ground');
});

test('Meteo breakdown solver with custom ОН and ОТН hits every training target under all weather presets', () => {
  const customOrientation = { mainDirectionMils: 400, aimPointAngleMils: 4824 };
  for (const target of TRAINING_TARGETS) {
    for (const weather of WEATHER_PRESETS) {
      const breakdown = computeMeteoBreakdown(target, weather, undefined, customOrientation);
      const resolvedAz = goniometerToWorldAzimuth(
        breakdown.recommendedGoniometerMils,
        customOrientation.mainDirectionMils,
        customOrientation.aimPointAngleMils
      );
      assert.equal(resolvedAz, breakdown.computedAzimuthMils);

      const sim = simulateTrajectory(
        {
          charge: breakdown.recommendedCharge,
          elevationMils: breakdown.recommendedElevationMils,
          azimuthMils: resolvedAz,
        },
        weather
      );
      const obs = measureImpactObservation(sim.impact, target, resolvedAz);
      assert.ok(
        obs.radialDistance <= target.lethalRadius,
        `Target ${target.id} under ${weather.id}: miss=${obs.radialDistance}m (L=${obs.lateralMeters}m, R=${obs.rangeMeters}m)`
      );
    }
  }
});

test('Observer fire correction converges toward target using ОН/ОТН goniometer', () => {
  const orientation = { mainDirectionMils: 200, aimPointAngleMils: 3000 };
  const target = TRAINING_TARGETS[0];
  const weather = WEATHER_PRESETS[1]; // crosswind
  const breakdown = computeMeteoBreakdown(target, weather, undefined, orientation);

  // Deliberately aim slightly off: +15 mils right, -30 sight mils (steeper angle = shorter range)
  const wrongGon = normalizeMils(breakdown.recommendedGoniometerMils + 15);
  const initialSettings = {
    charge: breakdown.recommendedCharge,
    elevationMils: breakdown.recommendedElevationMils - 30,
    goniometerMils: wrongGon,
    azimuthMils: goniometerToWorldAzimuth(
      wrongGon,
      orientation.mainDirectionMils,
      orientation.aimPointAngleMils
    ),
  };

  const firstShot = simulateTrajectory(initialSettings, weather);
  const firstObs = measureImpactObservation(firstShot.impact, target, initialSettings.azimuthMils);
  assert.ok(firstObs.radialDistance > target.damageRadius, 'First shot should miss noticeably');

  // Observer sees +lateralMeters (Right) and -rangeMeters (Short) -> apply opposite correction
  const corrected = applyFireCorrection(
    initialSettings,
    breakdown.topoRangeM,
    -firstObs.lateralMeters,
    -firstObs.rangeMeters,
    orientation
  );

  const secondShot = simulateTrajectory(corrected.nextSettings, weather);
  const secondObs = measureImpactObservation(
    secondShot.impact,
    target,
    corrected.nextSettings.azimuthMils
  );

  assert.ok(
    secondObs.radialDistance < firstObs.radialDistance * 0.35,
    `Correction should drastically reduce miss: first=${firstObs.radialDistance}m, second=${secondObs.radialDistance}m`
  );

  const exact = solveElevationForRange(
    breakdown.recommendedCharge,
    breakdown.topoRangeM,
    breakdown.computedAzimuthMils,
    weather,
    target.position.y
  );
  assert.ok(exact.elevationMils >= MIN_ELEVATION_MILS && exact.elevationMils <= MAX_ELEVATION_MILS);
});

test('follow_shell chase camera moves smoothly without teleport spikes during final 2s descent', () => {
  const settings = {
    charge: 4 as const,
    elevationMils: 700,
    azimuthMils: 300,
    goniometerMils: 3300,
  };
  const traj = simulateTrajectory(settings, STANDARD_WEATHER, {
    sampleIntervalSec: 0.08,
    dt: 0.03,
  });

  const dt = 1 / 30;
  const timeScale = 2;
  let offset = { x: 0, y: 0, z: 0 };
  let initialized = false;
  let prevPos: { x: number; y: number; z: number } | null = null;
  let prevStepDist = 0;

  for (let elapsed = 0; elapsed < traj.flightTime; elapsed += dt * timeScale) {
    const pt = sampleTrajectoryAtTime(traj, elapsed);
    const chase = computeShellChaseCamera({
      shellX: pt.x,
      shellY: pt.y,
      shellZ: pt.z,
      vx: pt.vx,
      vy: pt.vy,
      vz: pt.vz,
      fallbackAzimuthRad: 0.3,
      prevOffset: offset,
      initialized,
      dt,
      groundHeightAt,
    });
    offset = chase.offset;
    initialized = true;

    const camTargetDist = Math.hypot(
      chase.position.x - chase.target.x,
      chase.position.y - chase.target.y,
      chase.position.z - chase.target.z
    );
    assert.ok(
      camTargetDist >= 3.8 && camTargetDist <= 6.5,
      `Camera-to-shell distance should stay steady (~4.03m), got ${camTargetDist.toFixed(3)}m`
    );
    assert.ok(
      chase.position.y >= groundHeightAt(chase.position.x, chase.position.z) + 0.74,
      'Camera should always stay above terrain surface'
    );

    if (prevPos && traj.flightTime - elapsed <= 2.5) {
      const stepDist = Math.hypot(
        chase.position.x - prevPos.x,
        chase.position.y - prevPos.y,
        chase.position.z - prevPos.z
      );
      if (prevStepDist > 0) {
        assert.ok(
          Math.abs(stepDist - prevStepDist) < 1.5,
          `Camera step distance changed abruptly near impact: prev=${prevStepDist.toFixed(2)}, cur=${stepDist.toFixed(2)}`
        );
      }
      prevStepDist = stepDist;
    }
    prevPos = chase.position;
  }
});


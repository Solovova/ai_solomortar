import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STANDARD_WEATHER,
  sampleTrajectoryAtTime,
  simulateTrajectory,
} from './ballistics';
import {
  TRAINING_TARGETS,
  WEATHER_PRESETS,
  applyFireCorrection,
  computeMeteoBreakdown,
  getFiringTableForCharge,
  measureImpactObservation,
  solveElevationForRange,
} from './fireControl';
import {
  computeTopographicData,
  degToMils,
  formatMils,
  milsToDeg,
  normalizeMils,
  parseMils,
} from './units';

test('60-00 mil conversions and formatting work accurately', () => {
  assert.equal(degToMils(90), 1500);
  assert.equal(degToMils(180), 3000);
  assert.equal(milsToDeg(1500), 90);
  assert.equal(normalizeMils(-50), 5950);
  assert.equal(normalizeMils(6050), 50);
  assert.equal(formatMils(1425), '14-25');
  assert.equal(formatMils(85), '00-85');
  assert.equal(parseMils('14-25'), 1425);
  assert.equal(parseMils('00-85'), 85);
  assert.equal(parseMils('60-99'), 99);
  assert.equal(parseMils('invalid'), null);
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

test('RK4 trajectory responds physically to wind, temperature, and pressure', () => {
  const baseSettings = { charge: 2 as const, elevationMils: 1000, azimuthMils: 0 };
  const calm = simulateTrajectory(baseSettings, STANDARD_WEATHER, { flatGroundY: 120 });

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

test('Firing tables are monotonic and trajectory sampler interpolates smoothly', () => {
  const table2 = getFiringTableForCharge(2);
  assert.ok(table2.length >= 10, 'Charge 2 table should have at least 10 rows');
  for (let i = 1; i < table2.length; i++) {
    assert.ok(table2[i].rangeMeters > table2[i - 1].rangeMeters);
    assert.ok(table2[i].elevationMils < table2[i - 1].elevationMils);
  }

  const sim = simulateTrajectory(
    { charge: 2, elevationMils: 1000, azimuthMils: 500 },
    STANDARD_WEATHER
  );
  const mid = sampleTrajectoryAtTime(sim, sim.flightTime * 0.5);
  assert.ok(mid.y > 120, 'Mid-flight altitude should be well above ground');
});

test('Meteo breakdown solver hits every training target under all weather presets', () => {
  for (const target of TRAINING_TARGETS) {
    for (const weather of WEATHER_PRESETS) {
      const breakdown = computeMeteoBreakdown(target, weather);
      const sim = simulateTrajectory(
        {
          charge: breakdown.recommendedCharge,
          elevationMils: breakdown.recommendedElevationMils,
          azimuthMils: breakdown.computedAzimuthMils,
        },
        weather
      );
      const obs = measureImpactObservation(sim.impact, target, breakdown.computedAzimuthMils);
      assert.ok(
        obs.radialDistance <= target.lethalRadius,
        `Target ${target.id} under ${weather.id}: miss=${obs.radialDistance}m (L=${obs.lateralMeters}m, R=${obs.rangeMeters}m)`
      );
    }
  }
});

test('Observer fire correction converges toward target', () => {
  const target = TRAINING_TARGETS[0];
  const weather = WEATHER_PRESETS[1]; // crosswind
  const breakdown = computeMeteoBreakdown(target, weather);

  // Deliberately aim slightly off: +15 mils right, +30 mils higher elevation (shorter)
  const initialSettings = {
    charge: breakdown.recommendedCharge,
    elevationMils: breakdown.recommendedElevationMils + 30,
    azimuthMils: normalizeMils(breakdown.computedAzimuthMils + 15),
  };

  const firstShot = simulateTrajectory(initialSettings, weather);
  const firstObs = measureImpactObservation(firstShot.impact, target, initialSettings.azimuthMils);
  assert.ok(firstObs.radialDistance > target.damageRadius, 'First shot should miss noticeably');

  // Observer sees +lateralMeters (Right) and -rangeMeters (Short) -> apply opposite correction
  const corrected = applyFireCorrection(
    initialSettings,
    breakdown.topoRangeM,
    -firstObs.lateralMeters,
    -firstObs.rangeMeters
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

  // Also test solveElevationForRange directly
  const exact = solveElevationForRange(
    breakdown.recommendedCharge,
    breakdown.topoRangeM,
    breakdown.computedAzimuthMils,
    weather,
    target.position.y
  );
  assert.ok(exact.elevationMils >= 750 && exact.elevationMils <= 1417);
});

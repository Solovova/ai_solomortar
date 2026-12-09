"""Unit tests for Python 120mm mortar ballistics, units, meteo, and fire corrections."""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from mortar_sim.ballistics import (  # noqa: E402
    STANDARD_WEATHER,
    sample_trajectory_at_time,
    simulate_trajectory,
)
from mortar_sim.fire_control import (  # noqa: E402
    TRAINING_TARGETS,
    WEATHER_PRESETS,
    apply_fire_correction,
    compute_meteo_breakdown,
    get_firing_table_for_charge,
    measure_impact_observation,
)
from mortar_sim.models import MortarSettings, Vec3, WeatherState  # noqa: E402
from mortar_sim.units import (  # noqa: E402
    compute_topographic_data,
    deg_to_mils,
    format_mils,
    mils_to_deg,
    normalize_mils,
    parse_mils,
)


class TestBallisticsPython(unittest.TestCase):
    def test_mil_conversions_and_formatting(self) -> None:
        self.assertEqual(deg_to_mils(90), 1500)
        self.assertEqual(deg_to_mils(180), 3000)
        self.assertEqual(mils_to_deg(1500), 90)
        self.assertEqual(normalize_mils(-50), 5950)
        self.assertEqual(normalize_mils(6050), 50)
        self.assertEqual(format_mils(1425), "14-25")
        self.assertEqual(format_mils(85), "00-85")
        self.assertEqual(parse_mils("14-25"), 1425)
        self.assertEqual(parse_mils("00-85"), 85)
        self.assertEqual(parse_mils("60-99"), 99)
        self.assertIsNone(parse_mils("invalid"))

    def test_topographic_azimuth_convention(self) -> None:
        origin = Vec3(0.0, 120.0, 0.0)
        d_n, az_n, _ = compute_topographic_data(origin, Vec3(0.0, 120.0, -1000.0))
        self.assertEqual(round(d_n), 1000)
        self.assertEqual(round(az_n), 0)

        _, az_e, _ = compute_topographic_data(origin, Vec3(1000.0, 120.0, 0.0))
        self.assertEqual(round(az_e), 1500)

        _, az_s, _ = compute_topographic_data(origin, Vec3(0.0, 120.0, 1000.0))
        self.assertEqual(round(az_s), 3000)

    def test_rk4_weather_physics(self) -> None:
        base = MortarSettings(charge=2, elevation_mils=1000, azimuth_mils=0)
        calm = simulate_trajectory(base, STANDARD_WEATHER, flat_ground_y=120.0)

        headwind = simulate_trajectory(
            base,
            WeatherState("hw", "Headwind", 12.0, 0, 15.0, 750.0),
            flat_ground_y=120.0,
        )
        self.assertLess(headwind.horizontal_range, calm.horizontal_range - 30.0)

        tailwind = simulate_trajectory(
            base,
            WeatherState("tw", "Tailwind", 12.0, 3000, 15.0, 750.0),
            flat_ground_y=120.0,
        )
        self.assertGreater(tailwind.horizontal_range, calm.horizontal_range + 30.0)

        east_wind = simulate_trajectory(
            base,
            WeatherState("ew", "East", 12.0, 1500, 15.0, 750.0),
            flat_ground_y=120.0,
        )
        self.assertLess(east_wind.impact.x, -20.0)

        cold_dense = simulate_trajectory(
            base,
            WeatherState("cold", "Cold", 0.0, 0, -20.0, 780.0),
            flat_ground_y=120.0,
        )
        hot_thin = simulate_trajectory(
            base,
            WeatherState("hot", "Hot", 0.0, 0, 35.0, 720.0),
            flat_ground_y=120.0,
        )
        self.assertLess(cold_dense.horizontal_range, hot_thin.horizontal_range - 80.0)

    def test_firing_tables_and_sampler(self) -> None:
        table2 = get_firing_table_for_charge(2)
        self.assertGreaterEqual(len(table2), 10)
        for i in range(1, len(table2)):
            self.assertGreater(table2[i].range_meters, table2[i - 1].range_meters)
            self.assertLess(table2[i].elevation_mils, table2[i - 1].elevation_mils)

        sim = simulate_trajectory(
            MortarSettings(charge=2, elevation_mils=1000, azimuth_mils=500),
            STANDARD_WEATHER,
        )
        mid = sample_trajectory_at_time(sim, sim.flight_time * 0.5)
        self.assertGreater(mid.y, 120.0)

    def test_meteo_solver_hits_all_targets_across_weather(self) -> None:
        for target in TRAINING_TARGETS:
            for weather in WEATHER_PRESETS:
                bd = compute_meteo_breakdown(target, weather)
                sim = simulate_trajectory(
                    MortarSettings(
                        charge=bd.recommended_charge,
                        elevation_mils=bd.recommended_elevation_mils,
                        azimuth_mils=bd.computed_azimuth_mils,
                    ),
                    weather,
                )
                obs = measure_impact_observation(
                    sim.impact, target, bd.computed_azimuth_mils
                )
                self.assertLessEqual(
                    obs.radial_distance,
                    target.lethal_radius,
                    f"Target {target.id} under {weather.id}: miss={obs.radial_distance}m",
                )

    def test_observer_fire_correction_converges(self) -> None:
        target = TRAINING_TARGETS[0]
        weather = WEATHER_PRESETS[1]
        bd = compute_meteo_breakdown(target, weather)

        initial = MortarSettings(
            charge=bd.recommended_charge,
            elevation_mils=bd.recommended_elevation_mils + 30,
            azimuth_mils=normalize_mils(bd.computed_azimuth_mils + 15),
        )
        s1 = simulate_trajectory(initial, weather)
        o1 = measure_impact_observation(s1.impact, target, initial.azimuth_mils)
        self.assertGreater(o1.radial_distance, target.damage_radius)

        corrected, _ = apply_fire_correction(
            initial, bd.topo_range_m, -o1.lateral_meters, -o1.range_meters
        )
        s2 = simulate_trajectory(corrected, weather)
        o2 = measure_impact_observation(s2.impact, target, corrected.azimuth_mils)
        self.assertLess(o2.radial_distance, o1.radial_distance * 0.35)

    def test_procedural_audio_clips(self) -> None:
        import wave
        from mortar_sim.audio import ProceduralMortarAudio

        audio = ProceduralMortarAudio()
        expected = ["click", "impact"] + [f"fire_{c}" for c in range(7)]
        for name in expected:
            path = audio.get_clip_path(name)
            self.assertTrue(os.path.isfile(path), f"Missing WAV clip: {name}")
            with wave.open(path, "rb") as wf:
                self.assertEqual(wf.getframerate(), 44100)
                self.assertEqual(wf.getnchannels(), 1)
                self.assertGreater(wf.getnframes(), 1500)


if __name__ == "__main__":
    unittest.main()

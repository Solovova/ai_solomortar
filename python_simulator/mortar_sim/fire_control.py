"""Firing tables, meteo correction solver, observer fire correction, and missions."""

import math
from typing import Dict, List, Optional, Tuple

from .ballistics import (
    CHARGES,
    MAX_ELEVATION_MILS,
    MIN_ELEVATION_MILS,
    STANDARD_WEATHER,
    STD_PRESSURE_MMHG,
    STD_TEMP_C,
    get_mortar_muzzle_position,
    simulate_trajectory,
)
from .models import (
    FiringTableRow,
    MeteoCorrectionBreakdown,
    MortarSettings,
    ObserverObservation,
    TargetInfo,
    Vec3,
    WeatherState,
)
from .terrain import ground_height_at
from .units import (
    compute_topographic_data,
    mils_to_rad,
    normalize_mils,
    rad_to_mils,
)

_FIRING_TABLE_CACHE: Dict[int, List[FiringTableRow]] = {}


def get_firing_table_for_charge(charge: int) -> List[FiringTableRow]:
    if charge in _FIRING_TABLE_CACHE:
        return _FIRING_TABLE_CACHE[charge]

    samples = []
    for elev in range(1400, MIN_ELEVATION_MILS - 1, -25):
        sim = simulate_trajectory(
            MortarSettings(charge=charge, elevation_mils=elev, azimuth_mils=0),
            STANDARD_WEATHER,
            flat_ground_y=120.0,
            dt=0.05,
        )
        samples.append(
            (elev, sim.horizontal_range, sim.flight_time, sim.max_altitude)
        )

    spec = CHARGES[charge]
    min_r = math.ceil(spec.min_range / 100.0) * 100
    max_r = math.floor(spec.max_range / 100.0) * 100

    rows: List[FiringTableRow] = []
    for r in range(min_r, max_r + 1, 100):
        for i in range(len(samples) - 1):
            a_elev, a_rng, a_t, a_y = samples[i]
            b_elev, b_rng, b_t, b_y = samples[i + 1]
            if a_rng <= r <= b_rng:
                span = max(1e-6, b_rng - a_rng)
                f = (r - a_rng) / span
                elev = round(a_elev + (b_elev - a_elev) * f)
                ftime = round(a_t + (b_t - a_t) * f, 1)
                max_y = round(a_y + (b_y - a_y) * f)
                d_range_10 = round(((b_rng - a_rng) / (a_elev - b_elev)) * 10.0)
                rows.append(
                    FiringTableRow(
                        range_meters=r,
                        elevation_mils=elev,
                        flight_time_sec=ftime,
                        max_ordinate_m=max_y,
                        d_range_per_10_mils=d_range_10,
                    )
                )
                break

    _FIRING_TABLE_CACHE[charge] = rows
    return rows


def select_optimal_charge(range_meters: float) -> int:
    for c in CHARGES:
        if c.min_range * 1.05 <= range_meters <= c.max_range * 0.92:
            return c.id
    for c in CHARGES:
        if c.min_range <= range_meters <= c.max_range:
            return c.id
    return 0 if range_meters < 600 else 6


def solve_elevation_for_range(
    charge: int,
    target_range_m: float,
    azimuth_mils: int,
    weather: WeatherState,
    target_altitude_y: Optional[float] = None,
) -> Tuple[int, float, Vec3]:
    lo = MIN_ELEVATION_MILS
    hi = MAX_ELEVATION_MILS
    best_elev = 1050
    best_sim = simulate_trajectory(
        MortarSettings(charge=charge, elevation_mils=best_elev, azimuth_mils=azimuth_mils),
        weather,
        flat_ground_y=target_altitude_y,
        dt=0.05,
    )

    for _ in range(16):
        mid = round((lo + hi) / 2.0)
        sim = simulate_trajectory(
            MortarSettings(charge=charge, elevation_mils=mid, azimuth_mils=azimuth_mils),
            weather,
            flat_ground_y=target_altitude_y,
            dt=0.05,
        )
        best_elev = mid
        best_sim = sim
        if sim.horizontal_range > target_range_m:
            lo = mid
        else:
            hi = mid
        if hi - lo <= 1:
            break

    return best_elev, best_sim.flight_time, best_sim.impact


def measure_impact_observation(
    impact: Vec3, target: TargetInfo, firing_azimuth_mils: int
) -> ObserverObservation:
    az_rad = mils_to_rad(firing_azimuth_mils)
    dx = impact.x - target.position.x
    dz = impact.z - target.position.z

    range_meters = round(dx * math.sin(az_rad) + dz * -math.cos(az_rad))
    lateral_meters = round(dx * math.cos(az_rad) + dz * math.sin(az_rad))
    radial_distance = round(math.hypot(dx, dz))

    if radial_distance <= target.lethal_radius:
        status = "destroyed"
    elif radial_distance <= target.damage_radius:
        status = "hit"
    else:
        status = "miss"

    return ObserverObservation(
        lateral_meters=lateral_meters,
        range_meters=range_meters,
        radial_distance=radial_distance,
        status=status,  # type: ignore[arg-type]
    )


def compute_meteo_breakdown(
    target: TargetInfo, weather: WeatherState, chosen_charge: Optional[int] = None
) -> MeteoCorrectionBreakdown:
    origin = get_mortar_muzzle_position()
    topo_dist, topo_az, delta_h = compute_topographic_data(origin, target.position)
    charge = chosen_charge if chosen_charge is not None else select_optimal_charge(topo_dist)

    az_rad = mils_to_rad(topo_az)
    wind_from_rad = mils_to_rad(weather.wind_dir_mils)
    wx = -weather.wind_speed * math.sin(wind_from_rad)
    wz = weather.wind_speed * math.cos(wind_from_rad)

    range_wind_ms = wx * math.sin(az_rad) + wz * -math.cos(az_rad)
    crosswind_ms = wx * math.cos(az_rad) + wz * math.sin(az_rad)

    std_elev, flight_time, _ = solve_elevation_for_range(
        charge, topo_dist, round(topo_az), STANDARD_WEATHER, origin.y
    )

    temp_diff = weather.temperature_c - STD_TEMP_C
    delta_range_temp_m = -round(topo_dist * temp_diff * 0.0022)

    pressure_diff = weather.pressure_mmhg - STD_PRESSURE_MMHG
    delta_range_pressure_m = round(topo_dist * (pressure_diff / 100.0) * 0.012)

    delta_range_wind_m = -round(range_wind_ms * flight_time * 0.48)
    elev_rad = mils_to_rad(std_elev)
    delta_range_altitude_m = round(delta_h / max(0.5, math.tan(elev_rad)))

    total_range_corr_m = (
        delta_range_temp_m
        + delta_range_pressure_m
        + delta_range_wind_m
        + delta_range_altitude_m
    )
    computed_range_m = max(350, round(topo_dist + total_range_corr_m))

    lateral_drift_m = crosswind_ms * flight_time * 0.45
    delta_az_mils = -round(rad_to_mils(math.atan2(lateral_drift_m, topo_dist)))
    computed_az_mils = normalize_mils(topo_az + delta_az_mils)

    exact_elev, _, _ = solve_elevation_for_range(
        charge, topo_dist, computed_az_mils, weather, target.position.y
    )

    test_sim = simulate_trajectory(
        MortarSettings(
            charge=charge, elevation_mils=exact_elev, azimuth_mils=computed_az_mils
        ),
        weather,
    )
    obs = measure_impact_observation(test_sim.impact, target, computed_az_mils)
    fine_az_corr = -round(rad_to_mils(math.atan2(obs.lateral_meters, topo_dist)))
    final_az_mils = normalize_mils(computed_az_mils + fine_az_corr)

    final_elev, _, _ = solve_elevation_for_range(
        charge, topo_dist, final_az_mils, weather, target.position.y
    )

    raw_delta_az = normalize_mils(final_az_mils - round(topo_az))
    signed_delta_az = raw_delta_az - 6000 if raw_delta_az > 3000 else raw_delta_az

    return MeteoCorrectionBreakdown(
        topo_range_m=round(topo_dist),
        topo_azimuth_mils=round(topo_az),
        delta_h=round(delta_h),
        delta_range_temp_m=delta_range_temp_m,
        delta_range_pressure_m=delta_range_pressure_m,
        delta_range_wind_m=delta_range_wind_m,
        delta_range_altitude_m=delta_range_altitude_m,
        total_range_correction_m=total_range_corr_m,
        computed_range_m=computed_range_m,
        crosswind_ms=round(crosswind_ms, 1),
        range_wind_ms=round(range_wind_ms, 1),
        delta_azimuth_mils=signed_delta_az,
        computed_azimuth_mils=final_az_mils,
        recommended_charge=charge,
        recommended_elevation_mils=final_elev,
    )


def apply_fire_correction(
    current: MortarSettings,
    current_est_range_m: float,
    lateral_correction_m: float,
    range_correction_m: float,
) -> Tuple[MortarSettings, int]:
    safe_range = max(400.0, current_est_range_m)
    delta_az_mils = round(rad_to_mils(math.atan2(lateral_correction_m, safe_range)))
    next_az_mils = normalize_mils(current.azimuth_mils + delta_az_mils)

    table = get_firing_table_for_charge(current.charge)
    d_range_10 = 35
    if table:
        best_row = min(
            table, key=lambda row: abs(row.elevation_mils - current.elevation_mils)
        )
        d_range_10 = max(10, best_row.d_range_per_10_mils)

    delta_elev_mils = -round((range_correction_m / d_range_10) * 10.0)
    next_elev_mils = max(
        MIN_ELEVATION_MILS,
        min(MAX_ELEVATION_MILS, current.elevation_mils + delta_elev_mils),
    )

    return (
        MortarSettings(
            charge=current.charge,
            elevation_mils=next_elev_mils,
            azimuth_mils=next_az_mils,
        ),
        max(350, round(safe_range + range_correction_m)),
    )


WEATHER_PRESETS: List[WeatherState] = [
    STANDARD_WEATHER,
    WeatherState(
        id="crosswind",
        name="Боковий вітер 11 м/с",
        wind_speed=11.0,
        wind_dir_mils=1500,
        temperature_c=18.0,
        pressure_mmhg=748.0,
    ),
    WeatherState(
        id="winter_frost",
        name="Зимовий мороз -18°C",
        wind_speed=6.0,
        wind_dir_mils=5500,
        temperature_c=-18.0,
        pressure_mmhg=774.0,
    ),
    WeatherState(
        id="storm_gust",
        name="Шквальний зустрічний 16 м/с",
        wind_speed=16.0,
        wind_dir_mils=200,
        temperature_c=4.0,
        pressure_mmhg=726.0,
    ),
]


def _make_target(
    tid: str,
    name: str,
    kind: str,
    description: str,
    x: float,
    z: float,
    lethal_radius: float,
    damage_radius: float,
) -> TargetInfo:
    return TargetInfo(
        id=tid,
        name=name,
        kind=kind,  # type: ignore[arg-type]
        description=description,
        position=Vec3(x, ground_height_at(x, z), z),
        lethal_radius=lethal_radius,
        damage_radius=damage_radius,
    )


TRAINING_TARGETS: List[TargetInfo] = [
    _make_target(
        "btr_ridge",
        "Ціль №101 — БТР на висоті",
        "btr",
        "Колісна бронемашина на спостережному рубежі (дальність ~1650 м).",
        420.0,
        -1590.0,
        25.0,
        55.0,
    ),
    _make_target(
        "bunker_pass",
        "Ціль №204 — Опорний пункт (ДЗОТ)",
        "bunker",
        "Укріплена вогнева точка з траншеєю в улоговині (дальність ~2480 м).",
        -680.0,
        -2385.0,
        28.0,
        60.0,
    ),
    _make_target(
        "supply_convoy",
        "Ціль №309 — Вантажівка постачання",
        "truck",
        "Колона боєпостачання на польовій дорозі (дальність ~3120 м).",
        920.0,
        -2980.0,
        25.0,
        55.0,
    ),
    _make_target(
        "enemy_mortar",
        "Ціль №412 — Ворожа мінометна позиція",
        "mortar_pit",
        "Замаскована батарея у складці рельєфу (дальність ~1180 м).",
        -240.0,
        -1155.0,
        24.0,
        50.0,
    ),
]

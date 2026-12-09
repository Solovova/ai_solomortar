"""RK4 3D 120mm mortar ballistics engine with atmosphere, wind, and terrain intersection."""

import math
from typing import List, Optional, Tuple

from .models import (
    BallisticPoint,
    ChargeSpec,
    MortarSettings,
    TrajectoryResult,
    Vec3,
    WeatherState,
)
from .terrain import ground_height_at
from .units import mils_to_rad

GRAVITY = 9.80665
STD_TEMP_C = 15.0
STD_PRESSURE_MMHG = 750.0
STD_AIR_DENSITY = 1.225

SHELL_MASS_KG = 16.0
SHELL_DIAMETER_M = 0.12
SHELL_AREA_M2 = math.pi * (SHELL_DIAMETER_M / 2.0) ** 2
SHELL_DRAG_COEFF = 0.245
BASE_DRAG_FACTOR = (STD_AIR_DENSITY * SHELL_DRAG_COEFF * SHELL_AREA_M2) / (
    2.0 * SHELL_MASS_KG
)

MIN_ELEVATION_MILS = 750
MAX_ELEVATION_MILS = 1417

CHARGES: List[ChargeSpec] = [
    ChargeSpec(0, "Заряд 0 (Основний)", "З-0", 120.0, 440, 1320),
    ChargeSpec(1, "Заряд 1", "З-1", 155.0, 720, 2130),
    ChargeSpec(2, "Заряд 2", "З-2", 190.0, 1050, 3040),
    ChargeSpec(3, "Заряд 3", "З-3", 225.0, 1450, 4030),
    ChargeSpec(4, "Заряд 4", "З-4", 260.0, 1900, 5060),
    ChargeSpec(5, "Заряд 5", "З-5", 295.0, 2350, 6100),
    ChargeSpec(6, "Заряд 6 (Повний)", "З-6", 325.0, 2800, 7020),
]

STANDARD_WEATHER = WeatherState(
    id="standard",
    name="Табличні (Штиль)",
    wind_speed=0.0,
    wind_dir_mils=0,
    temperature_c=STD_TEMP_C,
    pressure_mmhg=STD_PRESSURE_MMHG,
)


def get_charge_spec(charge: int) -> ChargeSpec:
    if 0 <= charge < len(CHARGES):
        return CHARGES[charge]
    return CHARGES[0]


def air_density_ratio(
    temperature_c: float, pressure_mmhg: float, altitude_above_mortar_m: float
) -> float:
    temp_k = max(210.0, temperature_c + 273.15)
    std_temp_k = STD_TEMP_C + 273.15
    alt_factor = math.exp(-max(-500.0, altitude_above_mortar_m) / 8400.0)
    pressure_ratio = (pressure_mmhg / STD_PRESSURE_MMHG) * alt_factor
    return pressure_ratio * (std_temp_k / temp_k)


def compute_wind_vector(weather: WeatherState) -> Vec3:
    if weather.wind_speed <= 0.0:
        return Vec3(0.0, 0.0, 0.0)
    dir_from_rad = mils_to_rad(weather.wind_dir_mils)
    return Vec3(
        -weather.wind_speed * math.sin(dir_from_rad),
        0.0,
        weather.wind_speed * math.cos(dir_from_rad),
    )


def effective_muzzle_velocity(charge: int, temperature_c: float) -> float:
    base_v0 = get_charge_spec(charge).muzzle_velocity
    temp_delta = temperature_c - STD_TEMP_C
    return base_v0 * (1.0 + temp_delta * 0.0011)


def get_mortar_muzzle_position() -> Vec3:
    return Vec3(0.0, ground_height_at(0.0, 0.0) + 1.25, 0.0)


def simulate_trajectory(
    settings: MortarSettings,
    weather: WeatherState,
    flat_ground_y: Optional[float] = None,
    sample_interval_sec: float = 0.1,
    dt: float = 0.04,
) -> TrajectoryResult:
    origin = (
        Vec3(0.0, flat_ground_y, 0.0)
        if flat_ground_y is not None
        else get_mortar_muzzle_position()
    )

    elev_rad = mils_to_rad(settings.elevation_mils)
    az_rad = mils_to_rad(settings.azimuth_mils)
    v0 = effective_muzzle_velocity(settings.charge, weather.temperature_c)
    wind = compute_wind_vector(weather)

    x, y, z = origin.x, origin.y, origin.z
    vx = v0 * math.cos(elev_rad) * math.sin(az_rad)
    vy = v0 * math.sin(elev_rad)
    vz = -v0 * math.cos(elev_rad) * math.cos(az_rad)

    points: List[BallisticPoint] = [BallisticPoint(0.0, x, y, z, vx, vy, vz)]
    t = 0.0
    max_altitude = y
    next_sample_t = sample_interval_sec

    def accel(py: float, pvx: float, pvy: float, pvz: float) -> Tuple[float, float, float]:
        rel_x = pvx - wind.x
        rel_y = pvy - wind.y
        rel_z = pvz - wind.z
        rel_speed = math.sqrt(rel_x * rel_x + rel_y * rel_y + rel_z * rel_z)
        rho_ratio = air_density_ratio(
            weather.temperature_c, weather.pressure_mmhg, py - origin.y
        )
        drag = BASE_DRAG_FACTOR * rho_ratio * rel_speed
        return (-drag * rel_x, -GRAVITY - drag * rel_y, -drag * rel_z)

    for _ in range(3000):
        prev_x, prev_y, prev_z = x, y, z
        prev_vx, prev_vy, prev_vz = vx, vy, vz
        prev_t = t

        ax1, ay1, az1 = accel(y, vx, vy, vz)
        k1vx, k1vy, k1vz = ax1 * dt, ay1 * dt, az1 * dt
        k1x, k1y, k1z = vx * dt, vy * dt, vz * dt

        ax2, ay2, az2 = accel(
            y + k1y * 0.5, vx + k1vx * 0.5, vy + k1vy * 0.5, vz + k1vz * 0.5
        )
        k2vx, k2vy, k2vz = ax2 * dt, ay2 * dt, az2 * dt
        k2x, k2y, k2z = (
            (vx + k1vx * 0.5) * dt,
            (vy + k1vy * 0.5) * dt,
            (vz + k1vz * 0.5) * dt,
        )

        ax3, ay3, az3 = accel(
            y + k2y * 0.5, vx + k2vx * 0.5, vy + k2vy * 0.5, vz + k2vz * 0.5
        )
        k3vx, k3vy, k3vz = ax3 * dt, ay3 * dt, az3 * dt
        k3x, k3y, k3z = (
            (vx + k2vx * 0.5) * dt,
            (vy + k2vy * 0.5) * dt,
            (vz + k2vz * 0.5) * dt,
        )

        ax4, ay4, az4 = accel(y + k3y, vx + k3vx, vy + k3vy, vz + k3vz)
        k4vx, k4vy, k4vz = ax4 * dt, ay4 * dt, az4 * dt
        k4x, k4y, k4z = (vx + k3vx) * dt, (vy + k3vy) * dt, (vz + k3vz) * dt

        x += (k1x + 2.0 * k2x + 2.0 * k3x + k4x) / 6.0
        y += (k1y + 2.0 * k2y + 2.0 * k3y + k4y) / 6.0
        z += (k1z + 2.0 * k2z + 2.0 * k3z + k4z) / 6.0
        vx += (k1vx + 2.0 * k2vx + 2.0 * k3vx + k4vx) / 6.0
        vy += (k1vy + 2.0 * k2vy + 2.0 * k3vy + k4vy) / 6.0
        vz += (k1vz + 2.0 * k2vz + 2.0 * k3vz + k4vz) / 6.0
        t += dt

        if y > max_altitude:
            max_altitude = y

        surface_y = flat_ground_y if flat_ground_y is not None else ground_height_at(x, z)
        if t > 0.25 and y <= surface_y:
            prev_surface_y = (
                flat_ground_y
                if flat_ground_y is not None
                else ground_height_at(prev_x, prev_z)
            )
            prev_gap = prev_y - prev_surface_y
            curr_gap = surface_y - y
            frac = max(0.0, min(1.0, prev_gap / max(1e-6, prev_gap + curr_gap)))

            hit_x = prev_x + (x - prev_x) * frac
            hit_z = prev_z + (z - prev_z) * frac
            hit_y = (
                flat_ground_y
                if flat_ground_y is not None
                else ground_height_at(hit_x, hit_z)
            )
            hit_t = prev_t + dt * frac
            hit_vx = prev_vx + (vx - prev_vx) * frac
            hit_vy = prev_vy + (vy - prev_vy) * frac
            hit_vz = prev_vz + (vz - prev_vz) * frac

            points.append(
                BallisticPoint(hit_t, hit_x, hit_y, hit_z, hit_vx, hit_vy, hit_vz)
            )
            return TrajectoryResult(
                points=points,
                impact=Vec3(hit_x, hit_y, hit_z),
                flight_time=hit_t,
                max_altitude=max_altitude - origin.y,
                impact_velocity=math.sqrt(
                    hit_vx * hit_vx + hit_vy * hit_vy + hit_vz * hit_vz
                ),
                horizontal_range=math.hypot(hit_x - origin.x, hit_z - origin.z),
            )

        if t >= next_sample_t:
            points.append(BallisticPoint(t, x, y, z, vx, vy, vz))
            next_sample_t += sample_interval_sec

    return TrajectoryResult(
        points=points,
        impact=Vec3(x, y, z),
        flight_time=t,
        max_altitude=max_altitude - origin.y,
        impact_velocity=math.sqrt(vx * vx + vy * vy + vz * vz),
        horizontal_range=math.hypot(x - origin.x, z - origin.z),
    )


def sample_trajectory_at_time(trajectory: TrajectoryResult, t: float) -> BallisticPoint:
    pts = trajectory.points
    if not pts:
        return BallisticPoint(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    if t <= 0.0:
        return pts[0]
    if t >= trajectory.flight_time:
        return pts[-1]

    lo, hi = 0, len(pts) - 1
    while lo + 1 < hi:
        mid = (lo + hi) >> 1
        if pts[mid].t <= t:
            lo = mid
        else:
            hi = mid

    p0, p1 = pts[lo], pts[hi]
    span = max(1e-6, p1.t - p0.t)
    alpha = max(0.0, min(1.0, (t - p0.t) / span))
    return BallisticPoint(
        t=t,
        x=p0.x + (p1.x - p0.x) * alpha,
        y=p0.y + (p1.y - p0.y) * alpha,
        z=p0.z + (p1.z - p0.z) * alpha,
        vx=p0.vx + (p1.vx - p0.vx) * alpha,
        vy=p0.vy + (p1.vy - p0.vy) * alpha,
        vz=p0.vz + (p1.vz - p0.vz) * alpha,
    )

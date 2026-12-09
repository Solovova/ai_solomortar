"""Artillery 60-00 mil conversions, formatting, and topographic math."""

import math
import re
from typing import Optional, Tuple
from .models import Vec3

MILS_PER_CIRCLE = 6000
GRID_ORIGIN_NORTH = 5412000
GRID_ORIGIN_EAST = 7324000


def normalize_mils(mils: float) -> int:
    m = round(mils) % MILS_PER_CIRCLE
    return m + MILS_PER_CIRCLE if m < 0 else m


def normalize_mils_float(mils: float) -> float:
    m = mils % MILS_PER_CIRCLE
    return m + MILS_PER_CIRCLE if m < 0 else m


def mils_to_rad(mils: float) -> float:
    return (mils / MILS_PER_CIRCLE) * math.pi * 2.0


def rad_to_mils(rad: float) -> float:
    return (rad / (math.pi * 2.0)) * MILS_PER_CIRCLE


def deg_to_mils(deg: float) -> float:
    return (deg / 360.0) * MILS_PER_CIRCLE


def mils_to_deg(mils: float) -> float:
    return (mils / MILS_PER_CIRCLE) * 360.0


def format_mils(mils: float) -> str:
    """Format artillery mils in standard 60-00 notation: e.g. 1425 -> '14-25'."""
    norm = normalize_mils(mils)
    hundreds = norm // 100
    tens = norm % 100
    return f"{hundreds:02d}-{tens:02d}"


def parse_mils(raw: str) -> Optional[int]:
    """Parse '14-25' or '1425' into integer mils, or None if invalid."""
    cleaned = re.sub(r"\s+", "", raw.strip())
    if not cleaned:
        return None
    if re.match(r"^\d{1,2}-\d{1,2}$", cleaned):
        h_str, t_str = cleaned.split("-")
        h, t = int(h_str), int(t_str)
        if t >= 100:
            return None
        return normalize_mils(h * 100 + t)
    if re.match(r"^-?\d+(\.\d+)?$", cleaned):
        return normalize_mils(float(cleaned))
    return None


def compute_topographic_data(origin: Vec3, target: Vec3) -> Tuple[float, float, float]:
    """
    Returns (distance_m, azimuth_mils, delta_h).
    World convention: +X = East, +Y = Altitude, -Z = North.
    """
    dx = target.x - origin.x
    dz = target.z - origin.z
    distance_m = math.hypot(dx, dz)
    az_rad = math.atan2(dx, -dz)
    if az_rad < 0:
        az_rad += math.pi * 2.0
    azimuth_mils = normalize_mils_float(rad_to_mils(az_rad))
    delta_h = target.y - origin.y
    return distance_m, azimuth_mils, delta_h


def world_to_tactical_grid(pos: Vec3) -> Tuple[int, int, int]:
    """Converts world coordinates to tactical grid (X_north, Y_east, H_alt)."""
    return (
        round(GRID_ORIGIN_NORTH - pos.z),
        round(GRID_ORIGIN_EAST + pos.x),
        round(pos.y),
    )

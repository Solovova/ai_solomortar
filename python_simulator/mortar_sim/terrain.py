"""Deterministic procedural terrain height shared between 3D mesh and RK4 solver."""

import math


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def ground_height_at(x: float, z: float) -> float:
    """
    Returns terrain elevation (meters ASL) at world coordinate (x=East, z=South).
    (0, 0) is the 120mm mortar firing position with a level pad up to r=65m.
    """
    dist_from_mortar = math.hypot(x, z)
    pad_blend = _smoothstep(65.0, 125.0, dist_from_mortar)

    macro_hills = (
        math.sin(x * 0.0014 + 0.4) * math.cos(z * 0.0012 - 0.3) * 26.0
        + math.sin((x + z) * 0.00075) * 18.0
    )
    ridge = math.cos(x * 0.0026 - 0.8) * math.sin(z * 0.0019 + 0.5) * 11.0
    micro_undulation = math.sin(x * 0.011) * math.cos(z * 0.011) * 1.6

    base_elevation = 120.0
    return base_elevation + (macro_hills + ridge + micro_undulation) * pad_blend

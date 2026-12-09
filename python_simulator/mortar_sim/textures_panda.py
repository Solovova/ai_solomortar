"""Procedural Panda3D PNMImage texture generators (zero external image files)."""

import math
import random
from typing import Tuple

from panda3d.core import PNMImage, SamplerState, Texture


def _finalize_texture(
    img: PNMImage,
    name: str,
    repeat: bool = True,
    has_alpha: bool = False,
) -> Texture:
    tex = Texture(name)
    tex.load(img)
    tex.setMinfilter(SamplerState.FT_linear_mipmap_linear)
    tex.setMagfilter(SamplerState.FT_linear)
    tex.setAnisotropicDegree(8)
    wrap = SamplerState.WM_repeat if repeat else SamplerState.WM_clamp
    tex.setWrapU(wrap)
    tex.setWrapV(wrap)
    if has_alpha:
        tex.setFormat(Texture.F_rgba)
    return tex


def create_terrain_texture(size: int = 512) -> Texture:
    """Steppe grass, dry soil mottling, and subtle tactical grid lines."""
    img = PNMImage(size, size, 3)
    img.fill(0.31, 0.36, 0.24)
    rng = random.Random(4201)

    for _ in range(9000):
        cx = rng.randrange(size)
        cy = rng.randrange(size)
        rad = rng.randint(1, 5)
        pick = rng.random()
        if pick < 0.35:
            col = (0.25, 0.22, 0.16)
        elif pick < 0.72:
            col = (0.37, 0.41, 0.25)
        else:
            col = (0.48, 0.46, 0.31)
        for dy in range(-rad, rad + 1):
            for dx in range(-rad, rad + 1):
                if dx * dx + dy * dy <= rad * rad:
                    px = (cx + dx) % size
                    py = (cy + dy) % size
                    r0, g0, b0 = img.getXel(px, py)
                    img.setXel(px, py, r0 * 0.72 + col[0] * 0.28, g0 * 0.72 + col[1] * 0.28, b0 * 0.72 + col[2] * 0.28)

    # Subtle grid border
    for i in range(size):
        for b in (0, 1):
            r0, g0, b0 = img.getXel(i, b)
            img.setXel(i, b, r0 * 0.85, g0 * 0.85, b0 * 0.85)
            r1, g1, b1 = img.getXel(b, i)
            img.setXel(b, i, r1 * 0.85, g1 * 0.85, b1 * 0.85)

    return _finalize_texture(img, "SteppeTerrainTex", repeat=True)


def create_pit_earth_texture(size: int = 256) -> Texture:
    """Radial dug-out firing pit soil with compacted recoil ring."""
    img = PNMImage(size, size, 3)
    rng = random.Random(8812)
    half = size * 0.5
    for y in range(size):
        for x in range(size):
            dist = math.hypot(x - half, y - half) / half
            t = min(1.0, dist)
            # Dark compacted center -> lighter rim -> steppe blend
            r = 0.23 + 0.16 * t
            g = 0.19 + 0.14 * t
            b = 0.14 + 0.09 * t
            if 0.16 < dist < 0.21:
                r *= 0.75
                g *= 0.75
                b *= 0.75
            jitter = rng.uniform(-0.04, 0.04)
            img.setXel(x, y, max(0.0, r + jitter), max(0.0, g + jitter), max(0.0, b + jitter))
    return _finalize_texture(img, "PitEarthTex", repeat=False)


def create_sandbag_texture(size: int = 128) -> Texture:
    """Woven burlap fabric texture with stitched center seam."""
    img = PNMImage(size, size, 3)
    rng = random.Random(3319)
    for y in range(size):
        for x in range(size):
            weave_x = 0.93 if (x // 3) % 2 == 0 else 1.05
            weave_y = 0.94 if (y // 3) % 2 == 0 else 1.04
            w = 0.5 * (weave_x + weave_y) + rng.uniform(-0.03, 0.03)
            r, g, b = 0.57 * w, 0.51 * w, 0.39 * w
            if abs(y - size // 2) <= 1 and (x // 4) % 2 == 0:
                r, g, b = r * 0.6, g * 0.6, b * 0.6
            img.setXel(x, y, min(1.0, r), min(1.0, g), min(1.0, b))
    return _finalize_texture(img, "SandbagBurlapTex", repeat=True)


def create_wood_plank_texture(size: int = 128) -> Texture:
    """Weathered military duckboard timber planks."""
    img = PNMImage(size, size, 3)
    rng = random.Random(5102)
    plank_h = size // 4
    for y in range(size):
        plank_idx = y // plank_h
        in_plank = y % plank_h
        shade = 0.95 if plank_idx % 2 == 0 else 0.87
        for x in range(size):
            if in_plank >= plank_h - 2:
                img.setXel(x, y, 0.16, 0.13, 0.09)
            else:
                streak = 0.04 * math.sin(x * 0.18 + plank_idx * 2.1 + math.sin(y * 0.3))
                noise = rng.uniform(-0.025, 0.025)
                img.setXel(
                    x,
                    y,
                    max(0.0, min(1.0, 0.43 * shade + streak + noise)),
                    max(0.0, min(1.0, 0.35 * shade + streak * 0.8 + noise)),
                    max(0.0, min(1.0, 0.24 * shade + streak * 0.6 + noise)),
                )
    return _finalize_texture(img, "WoodPlankTex", repeat=True)


def create_ammo_crate_texture(size: int = 128) -> Texture:
    """Olive wooden ordnance crate with dark frame and yellow HE stripe."""
    img = PNMImage(size, size, 3)
    rng = random.Random(9044)
    for y in range(size):
        for x in range(size):
            border = x < 6 or x >= size - 6 or y < 6 or y >= size - 6
            if border:
                r, g, b = 0.19, 0.22, 0.13
            elif 48 <= y <= 56 and 16 <= x <= size - 16:
                # Yellow ordnance stencil bar
                r, g, b = 0.86, 0.71, 0.24
            elif 66 <= y <= 70 and 24 <= x <= size - 24 and (x // 6) % 2 == 0:
                r, g, b = 0.84, 0.69, 0.22
            else:
                grain = rng.uniform(-0.02, 0.02)
                r, g, b = 0.27 + grain, 0.31 + grain, 0.19 + grain
            img.setXel(x, y, max(0.0, r), max(0.0, g), max(0.0, b))
    return _finalize_texture(img, "AmmoCrateTex", repeat=False)


def create_shell_body_texture(size: int = 128) -> Texture:
    """120mm ОФ-843Б cast-iron body texture: olive, steel bourrelet + grooves, yellow HE band."""
    img = PNMImage(size, size, 3)
    rng = random.Random(1208)
    for y in range(size):
        # PNMImage y=0 is top (nose end, v=1), y=size-1 is bottom (tail end, v=0)
        v = 1.0 - (y / (size - 1))
        for x in range(size):
            scratches = rng.uniform(-0.015, 0.015)
            if 0.42 <= v <= 0.60:
                # Machined steel bourrelet with 3 obturator grooves
                if abs(v - 0.47) < 0.016 or abs(v - 0.51) < 0.016 or abs(v - 0.55) < 0.016:
                    r, g, b = 0.15, 0.17, 0.18
                else:
                    r, g, b = 0.52 + scratches, 0.55 + scratches, 0.56 + scratches
            elif 0.67 <= v <= 0.77:
                # Yellow HE identification band
                r, g, b = 0.87, 0.67, 0.15
            elif 0.81 <= v <= 0.86:
                # Black tactical band near nose
                r, g, b = 0.11, 0.12, 0.11
            else:
                r, g, b = 0.23 + scratches, 0.28 + scratches, 0.18 + scratches
            img.setXel(x, y, max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)))
    return _finalize_texture(img, "ShellBody120mmTex", repeat=True)


def create_camo_net_texture(size: int = 128) -> Texture:
    """Perforated olive/khaki camouflage net texture with alpha cutouts."""
    img = PNMImage(size, size, 4)
    img.fill(0.0, 0.0, 0.0)
    img.alphaFill(0.0)
    rng = random.Random(7731)

    # Mesh lattice lines
    for y in range(size):
        for x in range(size):
            if (x + y) % 14 < 2 or (x - y) % 14 < 2:
                img.setXelA(x, y, 0.22, 0.26, 0.16, 0.92)

    palette: Tuple[Tuple[float, float, float], ...] = (
        (0.29, 0.34, 0.21),
        (0.40, 0.39, 0.25),
        (0.21, 0.25, 0.16),
        (0.35, 0.30, 0.21),
    )
    for _ in range(210):
        cx = rng.randrange(size)
        cy = rng.randrange(size)
        rw = rng.randint(4, 10)
        rh = rng.randint(3, 8)
        col = rng.choice(palette)
        for dy in range(-rh, rh + 1):
            for dx in range(-rw, rw + 1):
                px = (cx + dx) % size
                py = (cy + dy) % size
                img.setXelA(px, py, col[0], col[1], col[2], 0.98)

    return _finalize_texture(img, "CamoNetTex", repeat=True, has_alpha=True)


def create_stake_texture() -> Texture:
    """Red-and-white striped aiming stake (віха)."""
    w, h = 16, 128
    img = PNMImage(w, h, 3)
    stripes = 6
    sh = h // stripes
    for y in range(h):
        idx = (y // sh) % 2
        col = (0.86, 0.22, 0.16) if idx == 0 else (0.95, 0.94, 0.90)
        for x in range(w):
            img.setXel(x, y, *col)
    return _finalize_texture(img, "AimingStakeTex", repeat=False)


def create_radial_smoke_texture(size: int = 96, is_fire: bool = False) -> Texture:
    """Soft radial alpha billboard/puff texture for smoke plumes and fireballs."""
    img = PNMImage(size, size, 4)
    half = size * 0.5
    rng = random.Random(99 if is_fire else 42)
    for y in range(size):
        for x in range(size):
            d = math.hypot(x - half, y - half) / half
            if d >= 1.0:
                img.setXelA(x, y, 0.0, 0.0, 0.0, 0.0)
            else:
                falloff = (1.0 - d) ** 1.65
                n = rng.uniform(-0.06, 0.06)
                if is_fire:
                    r = min(1.0, 1.0)
                    g = max(0.15, min(1.0, 0.92 - d * 0.62 + n))
                    b = max(0.02, min(1.0, 0.42 - d * 0.40))
                    img.setXelA(x, y, r, g, b, falloff * 0.92)
                else:
                    v = max(0.18, min(0.85, 0.55 - d * 0.18 + n))
                    img.setXelA(x, y, v, v * 0.98, v * 0.95, falloff * 0.72)
    return _finalize_texture(img, "FireTex" if is_fire else "SmokeTex", repeat=False, has_alpha=True)


def create_crater_texture(size: int = 128) -> Texture:
    """Scorched earth impact crater decal texture with transparent rim."""
    img = PNMImage(size, size, 4)
    half = size * 0.5
    rng = random.Random(551)
    for y in range(size):
        for x in range(size):
            dx, dy = (x - half) / half, (y - half) / half
            d = math.hypot(dx, dy)
            ang = math.atan2(dy, dx)
            jitter = 0.08 * math.sin(ang * 7.0) + rng.uniform(-0.04, 0.04)
            ed = d + jitter
            if ed >= 1.0:
                img.setXelA(x, y, 0, 0, 0, 0)
            elif ed < 0.48:
                img.setXelA(x, y, 0.08, 0.07, 0.06, 0.94)
            else:
                fade = max(0.0, 1.0 - (ed - 0.48) / 0.52)
                img.setXelA(x, y, 0.18, 0.14, 0.10, fade * 0.78)
    return _finalize_texture(img, "CraterDecalTex", repeat=False, has_alpha=True)

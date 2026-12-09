"""Procedural smooth 3D geometry builders for Panda3D (lathe, cylinders, torus, fins, sandbags, sky dome)."""

import math
from typing import List, Optional, Sequence, Tuple

from panda3d.core import (
    Geom,
    GeomNode,
    GeomTriangles,
    GeomVertexData,
    GeomVertexFormat,
    GeomVertexWriter,
    NodePath,
    Vec3 as PVec3,
    Vec4,
)


def make_lathe(
    name: str,
    profile: Sequence[Tuple[float, float]],
    segs: int = 24,
    phi_start: float = 0.0,
    phi_len: float = math.pi * 2.0,
    color: Optional[Vec4] = None,
    double_sided: bool = False,
) -> NodePath:
    """Build a revolved mesh along +Z from (radius, z) profile points with smooth normals and UVs."""
    vformat = GeomVertexFormat.getV3n3t2()
    vdata = GeomVertexData(name, vformat, Geom.UHStatic)
    vw = GeomVertexWriter(vdata, "vertex")
    nw = GeomVertexWriter(vdata, "normal")
    tw = GeomVertexWriter(vdata, "texcoord")

    n_rows = len(profile)
    # Compute 2D profile tangents for accurate revolution normals
    tangents: List[Tuple[float, float]] = []
    for i in range(n_rows):
        i0 = max(0, i - 1)
        i1 = min(n_rows - 1, i + 1)
        dr = profile[i1][0] - profile[i0][0]
        dz = profile[i1][1] - profile[i0][1]
        length = math.hypot(dr, dz) or 1.0
        tangents.append((dr / length, dz / length))

    for row_idx, (r, z_val) in enumerate(profile):
        v_coord = row_idx / max(1, n_rows - 1)
        dr, dz = tangents[row_idx]
        # Outward normal in (r, z) plane is (dz, -dr)
        nr_len, nz_val = dz, -dr
        for s in range(segs + 1):
            u_coord = s / segs
            ang = phi_start + u_coord * phi_len
            ca, sa = math.cos(ang), math.sin(ang)
            vw.addData3(ca * r, sa * r, z_val)
            n = PVec3(ca * nr_len, sa * nr_len, nz_val)
            if n.lengthSquared() < 1e-8:
                n = PVec3(ca, sa, 0.0)
            n.normalize()
            nw.addData3(n)
            tw.addData2(u_coord, v_coord)

    tris = GeomTriangles(Geom.UHStatic)
    stride = segs + 1
    for row_idx in range(n_rows - 1):
        for s in range(segs):
            i0 = row_idx * stride + s
            i1 = i0 + 1
            i2 = i0 + stride
            i3 = i2 + 1
            tris.addVertices(i0, i1, i2)
            tris.addVertices(i1, i3, i2)

    geom = Geom(vdata)
    geom.addPrimitive(tris)
    node = GeomNode(name)
    node.addGeom(geom)
    np = NodePath(node)
    if color is not None:
        np.setColor(color)
    if double_sided:
        np.setTwoSided(True)
    return np


def make_cylinder(
    name: str,
    radius_bottom: float,
    radius_top: float,
    height: float,
    segs: int = 20,
    color: Optional[Vec4] = None,
    centered: bool = True,
    capped: bool = True,
) -> NodePath:
    """Smooth tapered cylinder along +Z."""
    z0 = -height * 0.5 if centered else 0.0
    z1 = z0 + height
    profile: List[Tuple[float, float]] = []
    if capped:
        profile.append((0.0, z0))
    profile.append((radius_bottom, z0))
    profile.append((radius_top, z1))
    if capped:
        profile.append((0.0, z1))
    return make_lathe(name, profile, segs=segs, color=color)


def make_torus(
    name: str,
    major_r: float,
    minor_r: float,
    major_segs: int = 20,
    minor_segs: int = 10,
    color: Optional[Vec4] = None,
) -> NodePath:
    """Smooth torus ring lying in XY plane around +Z axis."""
    vformat = GeomVertexFormat.getV3n3t2()
    vdata = GeomVertexData(name, vformat, Geom.UHStatic)
    vw = GeomVertexWriter(vdata, "vertex")
    nw = GeomVertexWriter(vdata, "normal")
    tw = GeomVertexWriter(vdata, "texcoord")

    for j in range(minor_segs + 1):
        v = j / minor_segs
        phi = v * math.pi * 2.0
        cp, sp = math.cos(phi), math.sin(phi)
        r = major_r + minor_r * cp
        z = minor_r * sp
        for i in range(major_segs + 1):
            u = i / major_segs
            theta = u * math.pi * 2.0
            ct, st = math.cos(theta), math.sin(theta)
            vw.addData3(r * ct, r * st, z)
            nw.addData3(cp * ct, cp * st, sp)
            tw.addData2(u, v)

    tris = GeomTriangles(Geom.UHStatic)
    stride = major_segs + 1
    for j in range(minor_segs):
        for i in range(major_segs):
            i0 = j * stride + i
            i1 = i0 + 1
            i2 = i0 + stride
            i3 = i2 + 1
            tris.addVertices(i0, i1, i2)
            tris.addVertices(i1, i3, i2)

    geom = Geom(vdata)
    geom.addPrimitive(tris)
    node = GeomNode(name)
    node.addGeom(geom)
    np = NodePath(node)
    if color is not None:
        np.setColor(color)
    return np


def make_pillow_bag(
    name: str,
    sx: float = 0.66,
    sy: float = 0.38,
    sz: float = 0.23,
    u_segs: int = 12,
    v_segs: int = 8,
) -> NodePath:
    """Rounded pillow-shaped sandbag mesh with UV mapping for burlap texture."""
    vformat = GeomVertexFormat.getV3n3t2()
    vdata = GeomVertexData(name, vformat, Geom.UHStatic)
    vw = GeomVertexWriter(vdata, "vertex")
    nw = GeomVertexWriter(vdata, "normal")
    tw = GeomVertexWriter(vdata, "texcoord")

    rx, ry, rz = sx * 0.5, sy * 0.5, sz * 0.5
    for j in range(v_segs + 1):
        v = j / v_segs
        lat = (v - 0.5) * math.pi
        cl, sl = math.cos(lat), math.sin(lat)
        for i in range(u_segs + 1):
            u = i / u_segs
            lon = u * math.pi * 2.0
            cn, sn = math.cos(lon), math.sin(lon)
            # Slightly squashed superellipsoid feel for realistic slumped sandbag
            px = cl * cn * rx
            py = cl * sn * ry
            pz = sl * rz * (1.0 - 0.12 * (cl * cl))
            vw.addData3(px, py, pz)
            n = PVec3(px / (rx * rx + 1e-6), py / (ry * ry + 1e-6), pz / (rz * rz + 1e-6))
            if n.lengthSquared() < 1e-8:
                n = PVec3(0, 0, 1)
            n.normalize()
            nw.addData3(n)
            tw.addData2(u * 2.0, v * 2.0)

    tris = GeomTriangles(Geom.UHStatic)
    stride = u_segs + 1
    for j in range(v_segs):
        for i in range(u_segs):
            i0 = j * stride + i
            i1 = i0 + 1
            i2 = i0 + stride
            i3 = i2 + 1
            tris.addVertices(i0, i1, i2)
            tris.addVertices(i1, i3, i2)

    geom = Geom(vdata)
    geom.addPrimitive(tris)
    node = GeomNode(name)
    node.addGeom(geom)
    return NodePath(node)


def make_swept_fin(
    name: str,
    r_inner: float = 0.016,
    r_outer: float = 0.059,
    z_bot_in: float = 0.01,
    z_bot_out: float = 0.025,
    z_top_out: float = 0.105,
    z_top_in: float = 0.132,
    thickness: float = 0.004,
    color: Optional[Vec4] = None,
) -> NodePath:
    """Trapezoidal stamped-steel stabilizer fin lying in XZ plane with subtle thickness."""
    vformat = GeomVertexFormat.getV3n3t2()
    vdata = GeomVertexData(name, vformat, Geom.UHStatic)
    vw = GeomVertexWriter(vdata, "vertex")
    nw = GeomVertexWriter(vdata, "normal")
    tw = GeomVertexWriter(vdata, "texcoord")
    tris = GeomTriangles(Geom.UHStatic)

    hy = thickness * 0.5
    # Two thin faces (+Y and -Y)
    quad_pts = [
        (r_inner, z_bot_in),
        (r_outer, z_bot_out),
        (r_outer, z_top_out),
        (r_inner, z_top_in),
    ]
    idx = 0
    for sign in (1.0, -1.0):
        for r, z in quad_pts:
            vw.addData3(r, sign * hy, z)
            nw.addData3(0.0, sign, 0.0)
            tw.addData2(r * 10.0, z * 5.0)
        if sign > 0:
            tris.addVertices(idx, idx + 1, idx + 2)
            tris.addVertices(idx, idx + 2, idx + 3)
        else:
            tris.addVertices(idx, idx + 2, idx + 1)
            tris.addVertices(idx, idx + 3, idx + 2)
        idx += 4

    geom = Geom(vdata)
    geom.addPrimitive(tris)
    node = GeomNode(name)
    node.addGeom(geom)
    np = NodePath(node)
    np.setTwoSided(True)
    if color is not None:
        np.setColor(color)
    return np


def make_sky_dome(radius: float = 4800.0) -> NodePath:
    """Vertex-colored atmospheric gradient dome (warm horizon haze -> deep steppe sky)."""
    vformat = GeomVertexFormat.getV3c4()
    vdata = GeomVertexData("SkyDome", vformat, Geom.UHStatic)
    vw = GeomVertexWriter(vdata, "vertex")
    cw = GeomVertexWriter(vdata, "color")

    rings = 14
    segs = 32
    for j in range(rings + 1):
        v = j / rings
        elev = -0.08 + v * (math.pi * 0.58)
        ce, se = math.cos(elev), math.sin(elev)
        t = max(0.0, min(1.0, (elev + 0.05) / 1.1))
        # Blend horizon misty blue-tan -> crisp daytime zenith blue
        r = 0.66 * (1.0 - t) + 0.34 * t
        g = 0.74 * (1.0 - t) + 0.52 * t
        b = 0.77 * (1.0 - t) + 0.76 * t
        for i in range(segs + 1):
            ang = (i / segs) * math.pi * 2.0
            vw.addData3(math.cos(ang) * ce * radius, math.sin(ang) * ce * radius, se * radius)
            cw.addData4(r, g, b, 1.0)

    tris = GeomTriangles(Geom.UHStatic)
    stride = segs + 1
    for j in range(rings):
        for i in range(segs):
            i0 = j * stride + i
            i1 = i0 + 1
            i2 = i0 + stride
            i3 = i2 + 1
            tris.addVertices(i0, i2, i1)
            tris.addVertices(i1, i2, i3)

    geom = Geom(vdata)
    geom.addPrimitive(tris)
    node = GeomNode("SkyDome")
    node.addGeom(geom)
    np = NodePath(node)
    np.setLightOff()
    np.setFogOff()
    np.setTwoSided(True)
    np.setBin("background", 0)
    np.setDepthWrite(False)
    return np

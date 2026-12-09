"""Panda3D 3D scene manager with textured firing position, tubular 120mm mortar, real ОФ-843Б shell, shadows, and separate UAV window."""

import math
import random
from dataclasses import dataclass
from typing import Callable, Dict, List, Optional, Tuple

from direct.showbase.ShowBase import ShowBase
from panda3d.core import (
    AlphaTestAttrib,
    AmbientLight,
    Camera,
    CardMaker,
    DirectionalLight,
    Filename,
    Fog,
    Geom,
    GeomNode,
    GeomTriangles,
    GeomVertexData,
    GeomVertexFormat,
    GeomVertexWriter,
    LineSegs,
    Material,
    NodePath,
    PerspectiveLens,
    PointLight,
    Quat,
    RenderAttrib,
    TextNode,
    Texture,
    TransparencyAttrib,
    Vec3 as PVec3,
    Vec4,
    WindowProperties,
)

from .audio import ProceduralMortarAudio
from .ballistics import sample_trajectory_at_time, simulate_trajectory
from .geom_panda import (
    make_cylinder,
    make_lathe,
    make_pillow_bag,
    make_sky_dome,
    make_swept_fin,
    make_torus,
)
from .models import MortarSettings, TargetInfo, TrajectoryResult, Vec3, WeatherState
from .terrain import ground_height_at
from .textures_panda import (
    create_ammo_crate_texture,
    create_camo_net_texture,
    create_crater_texture,
    create_pit_earth_texture,
    create_radial_smoke_texture,
    create_sandbag_texture,
    create_shell_body_texture,
    create_stake_texture,
    create_terrain_texture,
    create_wood_plank_texture,
)
from .units import mils_to_deg, world_to_tactical_grid


def to_panda_pos(v: Vec3) -> PVec3:
    """Convert sim (x=East, y=Alt, z=South) to Panda3D (X=East, Y=North, Z=Alt)."""
    return PVec3(v.x, -v.z, v.y)


def _make_material(shininess: float, spec: float) -> Material:
    mat = Material()
    mat.setShininess(shininess)
    mat.setSpecular(Vec4(spec, spec, spec, 1.0))
    return mat


@dataclass
class _Particle:
    node: NodePath
    vx: float
    vy: float
    vz: float
    age: float
    life: float
    start_scale: float
    end_scale: float
    is_fire: bool


class MortarPandaScene(ShowBase):
    """Dual-window Panda3D 3D engine: Main Firing Position + Separate UAV Drone Window."""

    def __init__(
        self,
        targets: List[TargetInfo],
        initial_target: TargetInfo,
        on_impact: Optional[Callable[[TrajectoryResult, MortarSettings], None]] = None,
        on_flight_progress: Optional[Callable[[float, float, int], None]] = None,
    ) -> None:
        super().__init__(windowType="onscreen")
        self.disableMouse()
        self.render.setShaderAuto()

        self.on_impact = on_impact
        self.on_flight_progress = on_flight_progress

        # Audio setup using Filename.fromOsSpecific so OpenAL loads WAVs reliably on Windows/macOS/Linux
        self.audio = ProceduralMortarAudio()
        if self.sfxManagerList:
            self.sfxManagerList[0].setVolume(1.0)
        self.sfx_click = self._load_sfx("click")
        self.sfx_impact = self._load_sfx("impact")
        self.sfx_fire_by_charge: Dict[int, object] = {}
        for ch in range(7):
            clip = self._load_sfx(f"fire_{ch}")
            if clip:
                clip.setVolume(1.0)
                self.sfx_fire_by_charge[ch] = clip

        main_props = WindowProperties()
        main_props.setTitle("СКВ «Грім-120» — Вогнева позиція 120-мм міномета (3D)")
        main_props.setSize(1160, 740)
        self.win.requestProperties(main_props)
        self.setBackgroundColor(0.58, 0.67, 0.73, 1.0)

        # Procedural textures
        self.tex_terrain = create_terrain_texture()
        self.tex_pit = create_pit_earth_texture()
        self.tex_sandbag = create_sandbag_texture()
        self.tex_wood = create_wood_plank_texture()
        self.tex_crate = create_ammo_crate_texture()
        self.tex_shell = create_shell_body_texture()
        self.tex_camo = create_camo_net_texture()
        self.tex_stake = create_stake_texture()
        self.tex_smoke = create_radial_smoke_texture(is_fire=False)
        self.tex_fire = create_radial_smoke_texture(is_fire=True)
        self.tex_crater = create_crater_texture()

        # Atmospheric Sky Dome & Horizon Fog
        self.sky_dome = make_sky_dome()
        self.sky_dome.reparentTo(self.render)
        self.fog = Fog("HorizonFog")
        self.fog.setColor(0.62, 0.70, 0.75)
        self.fog.setExpDensity(0.00022)
        self.render.setFog(self.fog)

        # Lighting + Real-time Sun Shadows centered on Firing Pit
        base_z = ground_height_at(0.0, 0.0)
        self.sun_light = DirectionalLight("Sun")
        self.sun_light.setColor(Vec4(1.08, 0.98, 0.85, 1.0))
        self.sun_light.setShadowCaster(True, 2048, 2048)
        sun_lens = self.sun_light.getLens()
        sun_lens.setFilmSize(34, 34)
        sun_lens.setNearFar(10, 260)
        sun_np = self.render.attachNewNode(self.sun_light)
        sun_np.setPos(55.0, -45.0, base_z + 82.0)
        sun_np.lookAt(0.0, 0.0, base_z)
        self.render.setLight(sun_np)

        self.ambient_light = AmbientLight("SkyFill")
        self.ambient_light.setColor(Vec4(0.42, 0.48, 0.56, 1.0))
        amb_np = self.render.attachNewNode(self.ambient_light)
        self.render.setLight(amb_np)

        # Transient muzzle flash PointLight
        self.muzzle_flash = PointLight("MuzzleFlash")
        self.muzzle_flash.setColor(Vec4(0, 0, 0, 1))
        self.muzzle_flash.setAttenuation((1.0, 0.06, 0.015))
        self.muzzle_flash_np = self.render.attachNewNode(self.muzzle_flash)
        self.render.setLight(self.muzzle_flash_np)
        self.flash_intensity = 0.0

        # World Geometry
        self._build_terrain()
        self._build_firing_pit()
        self.turntable, self.barrel_pivot, self.barrel_recoil, self.sight_housing, self.muzzle_np = self._build_mortar()
        self.heat_nodes: List[Tuple[NodePath, Vec4]] = []
        self._build_targets(targets)
        self._build_foliage()
        self.shell_np = self._build_shell(scale=1.45, visible=False)
        self.craters_node = self.render.attachNewNode("Craters")
        self.particles: List[_Particle] = []

        # Trajectory preview line
        self.traj_node: Optional[NodePath] = None
        self.show_traj_preview = False

        # Mortar state
        self.target_elev_deg = 60.0
        self.target_az_deg = 0.0
        self.curr_elev_deg = 60.0
        self.curr_az_deg = 0.0
        self.recoil_m = 0.0

        # Main Camera orbit state (smooth transitions)
        self.cam_preset = "firing_pos"
        self.cam_yaw = 38.0
        self.cam_pitch = 17.0
        self.cam_dist = 4.8
        self.cam_target = PVec3(0.15, -0.35, base_z + 0.90)
        self.goal_yaw = self.cam_yaw
        self.goal_pitch = self.cam_pitch
        self.goal_dist = self.cam_dist
        self.goal_target = PVec3(self.cam_target)
        self.cam_transitioning = False
        self._dragging_main = False
        self._last_mouse = (0.0, 0.0)

        # Active shot flight
        self.active_traj: Optional[TrajectoryResult] = None
        self.active_settings: Optional[MortarSettings] = None
        self.flight_elapsed = 0.0
        self.time_scale = 2.0

        # Separate OS Window for UAV Drone Camera
        self.drone_win = None
        self.drone_cam_np: Optional[NodePath] = None
        self.drone_hud_text: Optional[TextNode] = None
        self.drone_center = to_panda_pos(initial_target.position)
        self.drone_yaw = 32.0
        self.drone_pitch = 38.0
        self.drone_dist = 88.0
        self.drone_zoom = 1
        self.drone_flir = False
        self._open_drone_window(initial_target)

        # Mouse orbit bindings for Main Window
        self.accept("mouse1", self._on_mouse_down)
        self.accept("mouse1-up", self._on_mouse_up)
        self.accept("wheel_up", lambda: self._zoom_main(-0.6))
        self.accept("wheel_down", lambda: self._zoom_main(0.6))

        self.taskMgr.add(self._update_task, "MortarSimUpdate")

    def _load_sfx(self, clip_name: str):
        path = self.audio.get_clip_path(clip_name)
        if not path:
            return None
        try:
            return self.loader.loadSfx(Filename.fromOsSpecific(path))
        except Exception:
            return None

    def _make_box(
        self,
        parent: NodePath,
        sx: float,
        sy: float,
        sz: float,
        color: Optional[Vec4] = None,
        pos: Tuple[float, float, float] = (0, 0, 0),
        hpr: Tuple[float, float, float] = (0, 0, 0),
        tex: Optional[Texture] = None,
        mat: Optional[Material] = None,
    ) -> NodePath:
        model = self.loader.loadModel("models/box")
        model.setScale(sx, sy, sz)
        model.setPos(-sx * 0.5, -sy * 0.5, -sz * 0.5)
        wrapper = parent.attachNewNode("BoxPart")
        model.reparentTo(wrapper)
        wrapper.setPos(*pos)
        wrapper.setHpr(*hpr)
        if color is not None:
            wrapper.setColor(color)
        if tex is not None:
            wrapper.setTexture(tex, 1)
        if mat is not None:
            wrapper.setMaterial(mat)
        return wrapper

    def _build_terrain(self) -> None:
        segs = 128
        size = 6200.0
        half = size * 0.5
        shift_y = 1400.0  # North (+Y)

        vformat = GeomVertexFormat.getV3n3t2()
        vdata = GeomVertexData("terrain", vformat, Geom.UHStatic)
        vertex = GeomVertexWriter(vdata, "vertex")
        normal = GeomVertexWriter(vdata, "normal")
        texcoord = GeomVertexWriter(vdata, "texcoord")

        step = size / segs
        for iy in range(segs + 1):
            py = -half + iy * step + shift_y
            sim_z = -py
            for ix in range(segs + 1):
                px = -half + ix * step
                pz = ground_height_at(px, sim_z)
                vertex.addData3(px, py, pz)

                hx = ground_height_at(px + 2.0, sim_z) - ground_height_at(px - 2.0, sim_z)
                hy = ground_height_at(px, sim_z - 2.0) - ground_height_at(px, sim_z + 2.0)
                n = PVec3(-hx, -hy, 4.0)
                n.normalize()
                normal.addData3(n)
                texcoord.addData2(px / 28.0, py / 28.0)

        tris = GeomTriangles(Geom.UHStatic)
        stride = segs + 1
        for iy in range(segs):
            for ix in range(segs):
                i0 = iy * stride + ix
                i1 = i0 + 1
                i2 = i0 + stride
                i3 = i2 + 1
                tris.addVertices(i0, i1, i2)
                tris.addVertices(i1, i3, i2)

        geom = Geom(vdata)
        geom.addPrimitive(tris)
        node = GeomNode("SteppeTerrain")
        node.addGeom(geom)
        self.terrain_np = self.render.attachNewNode(node)
        self.terrain_np.setTexture(self.tex_terrain, 1)
        self.terrain_np.setMaterial(_make_material(6.0, 0.04))

    def _build_firing_pit(self) -> None:
        base_z = ground_height_at(0.0, 0.0)
        pit = self.render.attachNewNode("FiringPit")
        pit.setPos(0.0, 0.0, base_z)

        matte = _make_material(8.0, 0.06)
        iron_mat = _make_material(42.0, 0.45)

        # 1. Textured radial dug-out earth floor disc
        pit_disc = make_lathe(
            "PitFloor",
            [(0.0, 0.03), (6.4, 0.03)],
            segs=36,
            color=Vec4(1, 1, 1, 1),
        )
        pit_disc.reparentTo(pit)
        pit_disc.setTexture(self.tex_pit, 1)
        pit_disc.setMaterial(matte)

        # 2. Smooth U-shaped sculpted outer earthen berm parapet (entrance open South -Y)
        berm_profile = [
            (2.85, 0.0),
            (3.18, 0.34),
            (3.68, 0.56),
            (4.35, 0.40),
            (5.40, 0.0),
        ]
        # In Panda3D: +Y is North, -Y is South. Angle 0 is +X (East), 90° is +Y (North), 180° is -X (West), 270° is -Y (South)
        berm = make_lathe(
            "EarthenBerm",
            berm_profile,
            segs=36,
            phi_start=math.radians(-62.0),
            phi_len=math.radians(304.0),
            color=Vec4(0.38, 0.33, 0.24, 1.0),
            double_sided=True,
        )
        berm.reparentTo(pit)
        berm.setMaterial(matte)

        # 3. Timber duckboard crew planks around baseplate
        for dx, dy, rot_h in [(-1.18, -0.55, -7.0), (1.15, -0.58, 8.0), (0.0, -1.38, 90.0)]:
            self._make_box(
                pit,
                0.85,
                1.45,
                0.045,
                Vec4(1, 1, 1, 1),
                pos=(dx, dy, 0.05),
                hpr=(rot_h, 0, 0),
                tex=self.tex_wood,
                mat=matte,
            )

        # 4. 3-course staggered rounded burlap sandbag wall (66 pillow sandbags)
        rng = random.Random(773)
        for layer in range(3):
            stagger = (layer % 2) * 0.04
            for i in range(22):
                # Arc from -58° around North (+Y) to +238°, leaving South (-90°) open
                ang = math.radians(-58.0) + (i / 21.0) * math.radians(296.0) + stagger
                r = 3.04 + (layer % 2) * 0.06
                bag = make_pillow_bag(f"Bag_{layer}_{i}", 0.66, 0.38, 0.23)
                bag.reparentTo(pit)
                bag.setPos(math.cos(ang) * r, math.sin(ang) * r, 0.11 + layer * 0.19)
                bag.setHpr(math.degrees(ang) + 90.0, rng.uniform(-2.0, 2.0), rng.uniform(-2.5, 2.5))
                tint = 0.90 + rng.uniform(0.0, 0.14)
                bag.setColor(tint, tint * 0.98, tint * 0.95, 1.0)
                bag.setTexture(self.tex_sandbag, 1)
                bag.setMaterial(matte)

        # 5. Stenciled 120mm Ammo Crates (2 stacked closed + 1 open crate with 2 real 120mm shells)
        for c in range(2):
            self._make_box(
                pit,
                0.92,
                0.44,
                0.32,
                Vec4(1, 1, 1, 1),
                pos=(2.05, 0.45, 0.16 + c * 0.32),
                hpr=(22 - c * 5, 0, 0),
                tex=self.tex_crate,
                mat=matte,
            )

        open_crate = pit.attachNewNode("OpenAmmoCrate")
        open_crate.setPos(1.62, -0.92, 0.03)
        open_crate.setH(33)
        self._make_box(open_crate, 0.92, 0.46, 0.04, Vec4(1, 1, 1, 1), pos=(0, 0, 0.02), tex=self.tex_crate, mat=matte)
        self._make_box(open_crate, 0.92, 0.04, 0.22, Vec4(1, 1, 1, 1), pos=(0, -0.21, 0.13), tex=self.tex_crate, mat=matte)
        self._make_box(open_crate, 0.92, 0.04, 0.22, Vec4(1, 1, 1, 1), pos=(0, 0.21, 0.13), tex=self.tex_crate, mat=matte)
        self._make_box(open_crate, 0.04, 0.42, 0.22, Vec4(1, 1, 1, 1), pos=(-0.44, 0, 0.13), tex=self.tex_crate, mat=matte)
        self._make_box(open_crate, 0.04, 0.42, 0.22, Vec4(1, 1, 1, 1), pos=(0.44, 0, 0.13), tex=self.tex_crate, mat=matte)
        # Open hinged lid propped away (+Y)
        self._make_box(open_crate, 0.92, 0.46, 0.035, Vec4(1, 1, 1, 1), pos=(0, 0.32, 0.36), hpr=(0, 64, 0), tex=self.tex_crate, mat=matte)
        for dx in (-0.18, 0.14):
            self._make_box(open_crate, 0.03, 0.38, 0.08, Vec4(1, 1, 1, 1), pos=(dx, 0, 0.08), tex=self.tex_wood, mat=matte)
        for sy in (-0.105, 0.105):
            r_shell = self._build_shell(scale=1.0, visible=True, parent=open_crate)
            r_shell.setR(90)
            r_shell.setPos(-0.35, sy, 0.145)

        # Ready-use upright wooden cradle beside loader holding 2 standing 120mm ОФ-843Б rounds
        rack = pit.attachNewNode("ReadyRack")
        rack.setPos(0.92, -0.56, 0.05)
        rack.setH(20)
        self._make_box(rack, 0.46, 0.24, 0.06, Vec4(1, 1, 1, 1), pos=(0, 0, 0.03), tex=self.tex_wood, mat=matte)
        self._make_box(rack, 0.42, 0.04, 0.36, Vec4(1, 1, 1, 1), pos=(0, 0.07, 0.22), tex=self.tex_wood, mat=matte)
        for rx in (-0.10, 0.10):
            r_shell = self._build_shell(scale=1.0, visible=True, parent=rack)
            r_shell.setPos(rx, -0.02, 0.06)

        # 6. Flank Perforated Camouflage Net Canopy with aligned corner posts
        canopy = pit.attachNewNode("CamoCanopy")
        canopy.setPos(-2.22, -0.22, 0.0)
        canopy.setH(-12.5)
        cw, cd, ch = 2.35, 3.10, 1.98
        for px, py, ph in [
            (-cw * 0.5, -cd * 0.5, ch - 0.04),
            (cw * 0.5, -cd * 0.5, ch + 0.04),
            (-cw * 0.5, cd * 0.5, ch),
            (cw * 0.5, cd * 0.5, ch + 0.06),
        ]:
            post = make_cylinder("CamoPost", 0.045, 0.035, ph, segs=10, color=Vec4(1, 1, 1, 1), centered=False)
            post.reparentTo(canopy)
            post.setPos(px, py, 0.0)
            post.setTexture(self.tex_wood, 1)
            post.setMaterial(matte)

        cm = CardMaker("CamoNetMesh")
        cm.setFrame(-cw * 0.5, cw * 0.5, -cd * 0.5, cd * 0.5)
        net_np = canopy.attachNewNode(cm.generate())
        net_np.setPos(0, 0, ch)
        net_np.setP(-90)
        net_np.setTwoSided(True)
        net_np.setTexture(self.tex_camo, 1)
        net_np.setTransparency(TransparencyAttrib.M_alpha)
        net_np.setAttrib(AlphaTestAttrib.make(RenderAttrib.M_greater, 0.4))

        # 7. PAB-2M Aiming Circle (Бусоль) on tubular tripod
        bussole = pit.attachNewNode("PAB2M")
        bussole.setPos(-1.68, -1.48, 0.03)
        for i in range(3):
            ang = i * (math.pi * 2.0 / 3.0) + 0.3
            leg = make_cylinder(f"TripodLeg_{i}", 0.014, 0.018, 1.28, segs=8, color=Vec4(1, 1, 1, 1))
            leg.reparentTo(bussole)
            leg.setPos(math.cos(ang) * 0.23, math.sin(ang) * 0.23, 0.60)
            leg.lookAt(0, 0, 1.18)
            leg.setP(leg.getP() + 90)
            leg.setTexture(self.tex_wood, 1)
        head = make_cylinder("TripodHead", 0.08, 0.07, 0.06, segs=14, color=Vec4(0.18, 0.20, 0.19, 1.0))
        head.reparentTo(bussole)
        head.setPos(0, 0, 1.18)
        head.setMaterial(iron_mat)
        scope = make_cylinder("Periscope", 0.042, 0.036, 0.22, segs=14, color=Vec4(0.24, 0.29, 0.20, 1.0))
        scope.reparentTo(bussole)
        scope.setPos(0, 0, 1.31)
        scope.setMaterial(iron_mat)

        # 8. Entrenching shovel leaning against right parapet
        shovel = pit.attachNewNode("Shovel")
        shovel.setPos(2.48, 1.35, 0.32)
        shovel.setHpr(28, 18, -12)
        handle = make_cylinder("ShovelHandle", 0.018, 0.018, 0.95, segs=8, color=Vec4(1, 1, 1, 1))
        handle.reparentTo(shovel)
        handle.setPos(0, 0, 0.25)
        handle.setTexture(self.tex_wood, 1)
        self._make_box(shovel, 0.18, 0.015, 0.24, Vec4(0.17, 0.19, 0.19, 1.0), pos=(0, 0, -0.28), mat=iron_mat)

        # 9. Two Red-White Aiming Stakes (Віхи) along NW line
        for sx, sy in [(-4.8, 6.5), (-9.6, 13.0)]:
            sz = ground_height_at(sx, -sy) - base_z
            stake = make_cylinder("AimStake", 0.025, 0.025, 1.5, segs=12, color=Vec4(1, 1, 1, 1))
            stake.reparentTo(pit)
            stake.setPos(sx, sy, sz + 0.72)
            stake.setTexture(self.tex_stake, 1)

    def _build_mortar(self) -> Tuple[NodePath, NodePath, NodePath, NodePath, NodePath]:
        """Build 12-part tubular 120mm mortar (2B11 / M120 style) with circular corrugated baseplate."""
        base_z = ground_height_at(0.0, 0.0)
        root = self.render.attachNewNode("Mortar120mm")
        root.setPos(0.0, 0.0, base_z + 0.03)

        olive = Vec4(0.25, 0.29, 0.21, 1.0)
        steel = Vec4(0.16, 0.18, 0.18, 1.0)
        chrome = Vec4(0.78, 0.80, 0.81, 1.0)
        brass = Vec4(0.75, 0.56, 0.23, 1.0)
        optic = Vec4(0.10, 0.32, 0.34, 1.0)

        olive_mat = _make_material(22.0, 0.28)
        steel_mat = _make_material(60.0, 0.65)
        chrome_mat = _make_material(95.0, 0.90)
        brass_mat = _make_material(75.0, 0.80)

        # 1. Heavy circular corrugated baseplate
        base_disc = make_cylinder("Baseplate", 0.62, 0.56, 0.09, segs=28, color=olive, centered=False)
        base_disc.reparentTo(root)
        base_disc.setMaterial(olive_mat)
        for i in range(6):
            self._make_box(root, 0.055, 0.98, 0.07, olive, pos=(0, 0, 0.095), hpr=(i * 30.0, 0, 0), mat=olive_mat)
        socket_cup = make_cylinder("SocketCup", 0.22, 0.16, 0.16, segs=18, color=steel)
        socket_cup.reparentTo(root)
        socket_cup.setPos(0, 0, 0.14)
        socket_cup.setMaterial(steel_mat)

        turntable = root.attachNewNode("Turntable")
        barrel_pivot = turntable.attachNewNode("BarrelPivot")
        barrel_pivot.setPos(0, 0, 0.18)
        barrel_recoil = barrel_pivot.attachNewNode("BarrelRecoil")

        # 2. Stepped Lathe 120mm Mortar Barrel with inner bore + cooling rings + collar
        breech = make_cylinder("BreechCap", 0.088, 0.092, 0.22, segs=20, color=steel)
        breech.reparentTo(barrel_recoil)
        breech.setPos(0, 0, 0.14)
        breech.setMaterial(steel_mat)

        barrel_profile = [
            (0.0, 0.22),
            (0.090, 0.22),
            (0.090, 0.52),
            (0.078, 0.56),
            (0.078, 1.58),
            (0.088, 1.62),
            (0.088, 1.78),
            (0.062, 1.78),
            (0.060, 0.42),
        ]
        barrel = make_lathe("BarrelTube120mm", barrel_profile, segs=26, color=olive, double_sided=True)
        barrel.reparentTo(barrel_recoil)
        barrel.setMaterial(olive_mat)

        for i in range(4):
            ring = make_torus(f"CoolRing_{i}", 0.086, 0.008, major_segs=22, minor_segs=8, color=steel)
            ring.reparentTo(barrel_recoil)
            ring.setPos(0, 0, 0.34 + i * 0.06)
            ring.setMaterial(steel_mat)

        collar = make_cylinder("Collar", 0.105, 0.105, 0.18, segs=22, color=steel)
        collar.reparentTo(barrel_recoil)
        collar.setPos(0, 0, 1.05)
        collar.setMaterial(steel_mat)

        # Dual hydraulic shock absorbers + chrome pistons
        for side in (-1, 1):
            cyl = make_cylinder("ShockCyl", 0.028, 0.028, 0.36, segs=12, color=olive)
            cyl.reparentTo(barrel_recoil)
            cyl.setPos(side * 0.12, -0.04, 0.96)
            cyl.setMaterial(olive_mat)

            pist = make_cylinder("ShockPiston", 0.016, 0.016, 0.24, segs=10, color=chrome)
            pist.reparentTo(barrel_recoil)
            pist.setPos(side * 0.12, -0.04, 1.18)
            pist.setMaterial(chrome_mat)

        muzzle_np = barrel_recoil.attachNewNode("MuzzlePoint")
        muzzle_np.setPos(0, 0, 1.82)

        # 3. MPM-44M Panoramic Optical Sight (upright horizon compensated)
        sight_housing = barrel_pivot.attachNewNode("MPM44Sight")
        sight_housing.setPos(-0.18, 0.02, 1.08)
        self._make_box(sight_housing, 0.11, 0.06, 0.05, steel, pos=(0.05, 0, 0), mat=steel_mat)
        s_body = make_cylinder("SightBody", 0.042, 0.036, 0.16, segs=14, color=olive)
        s_body.reparentTo(sight_housing)
        s_body.setPos(-0.02, 0, 0.06)
        s_body.setMaterial(olive_mat)
        drum = make_cylinder("SightDrum", 0.028, 0.028, 0.03, segs=14, color=brass)
        drum.reparentTo(sight_housing)
        drum.setPos(-0.065, 0, 0.03)
        drum.setR(90)
        drum.setMaterial(brass_mat)
        lens = make_cylinder("SightLens", 0.022, 0.022, 0.04, segs=12, color=optic)
        lens.reparentTo(sight_housing)
        lens.setPos(-0.02, 0.03, 0.12)
        lens.setP(90)
        lens.setMaterial(chrome_mat)

        # 4. Tubular Bipod Assembly forward (+Y)
        elev_tube = make_cylinder("ElevGearTube", 0.042, 0.035, 0.72, segs=12, color=steel)
        elev_tube.reparentTo(turntable)
        elev_tube.setPos(0, 0.58, 0.72)
        elev_tube.setP(-10)
        elev_tube.setMaterial(steel_mat)

        elev_screw = make_cylinder("ElevScrew", 0.018, 0.018, 0.36, segs=10, color=chrome)
        elev_screw.reparentTo(turntable)
        elev_screw.setPos(0, 0.51, 1.05)
        elev_screw.setP(-10)
        elev_screw.setMaterial(chrome_mat)

        cross_beam = make_cylinder("CrossBeam", 0.026, 0.026, 0.44, segs=12, color=olive)
        cross_beam.reparentTo(turntable)
        cross_beam.setPos(0, 0.44, 1.08)
        cross_beam.setR(90)
        cross_beam.setMaterial(olive_mat)

        handwheel = make_torus("Handwheel", 0.065, 0.010, major_segs=18, minor_segs=8, color=brass)
        handwheel.reparentTo(turntable)
        handwheel.setPos(0.24, 0.44, 1.08)
        handwheel.setR(90)
        handwheel.setMaterial(brass_mat)

        for side in (-1, 1):
            leg = make_cylinder("BipodLeg", 0.026, 0.028, 1.02, segs=10, color=olive)
            leg.reparentTo(turntable)
            leg.setPos(side * 0.26, 0.69, 0.45)
            leg.lookAt(side * 0.52, 0.82, 0.02)
            leg.setP(leg.getP() + 90)
            leg.setMaterial(olive_mat)
            self._make_box(turntable, 0.11, 0.14, 0.04, steel, pos=(side * 0.52, 0.82, 0.02), mat=steel_mat)

        return turntable, barrel_pivot, barrel_recoil, sight_housing, muzzle_np

    def _build_targets(self, targets: List[TargetInfo]) -> None:
        armor = Vec4(0.28, 0.32, 0.23, 1.0)
        dark = Vec4(0.14, 0.16, 0.15, 1.0)
        concrete = Vec4(0.46, 0.45, 0.41, 1.0)
        wood = Vec4(0.36, 0.28, 0.20, 1.0)
        matte = _make_material(14.0, 0.15)
        metal = _make_material(48.0, 0.50)

        for t in targets:
            t_node = self.render.attachNewNode(f"Target_{t.id}")
            t_node.setPos(to_panda_pos(t.position))

            if t.kind == "btr":
                hull = self._make_box(t_node, 2.8, 6.8, 1.35, armor, pos=(0, 0, 1.15), mat=matte)
                self._make_box(t_node, 2.4, 5.2, 0.55, armor, pos=(0, 0.3, 1.95), mat=matte)
                turret = make_cylinder("BtrTurret", 0.76, 0.62, 0.60, segs=14, color=armor)
                turret.reparentTo(t_node)
                turret.setPos(0, -0.4, 2.45)
                turret.setMaterial(matte)
                gun = make_cylinder("BtrGun", 0.06, 0.05, 2.1, segs=10, color=dark)
                gun.reparentTo(t_node)
                gun.setPos(0, -1.6, 2.48)
                gun.setP(90)
                gun.setMaterial(metal)
                for side in (-1, 1):
                    for wy in (-2.3, -0.8, 0.8, 2.3):
                        wh = make_cylinder("Wheel", 0.55, 0.55, 0.38, segs=14, color=dark)
                        wh.reparentTo(t_node)
                        wh.setPos(side * 1.45, wy, 0.55)
                        wh.setR(90)
                t_node.setH(37)
                self.heat_nodes.extend([(hull, armor), (turret, armor)])
            elif t.kind == "bunker":
                base = make_cylinder("BunkerBase", 4.4, 3.8, 1.8, segs=8, color=concrete)
                base.reparentTo(t_node)
                base.setPos(0, 0, 0.9)
                roof = make_cylinder("BunkerRoof", 4.2, 4.2, 0.45, segs=8, color=wood)
                roof.reparentTo(t_node)
                roof.setPos(0, 0, 1.95)
                self._make_box(t_node, 2.2, 0.6, 0.4, dark, pos=(0, -3.6, 1.2))
                for side in (-1, 1):
                    self._make_box(t_node, 6.5, 1.6, 1.1, wood, pos=(side * 6.2, 0.8, 0.5), hpr=(side * 14, 0, 0))
                self.heat_nodes.append((base, concrete))
            elif t.kind == "truck":
                cab = self._make_box(t_node, 2.3, 2.0, 1.7, armor, pos=(0, -2.1, 1.55), mat=matte)
                bed = self._make_box(t_node, 2.45, 4.6, 1.8, armor, pos=(0, 1.4, 1.75), mat=matte)
                self._make_box(t_node, 1.6, 6.8, 0.4, dark, pos=(0, -0.1, 0.75))
                for side in (-1, 1):
                    for wy in (2.4, 1.1, -2.1):
                        wh = make_cylinder("TruckWheel", 0.52, 0.52, 0.36, segs=12, color=dark)
                        wh.reparentTo(t_node)
                        wh.setPos(side * 1.15, wy, 0.52)
                        wh.setR(90)
                t_node.setH(-26)
                self.heat_nodes.extend([(cab, armor), (bed, armor)])
            else:
                berm = make_torus("EnemyPitBerm", 3.4, 0.65, major_segs=18, minor_segs=8, color=wood)
                berm.reparentTo(t_node)
                berm.setPos(0, 0, 0.45)
                for offset in (-1.2, 1.2):
                    tube = make_cylinder("EnemyMortar", 0.13, 0.11, 1.9, segs=12, color=dark)
                    tube.reparentTo(t_node)
                    tube.setPos(offset, 0, 1.0)
                    tube.setP(-20)
                    self.heat_nodes.append((tube, dark))
                self._make_box(t_node, 1.4, 0.9, 0.7, armor, pos=(0, 1.6, 0.35))

    def _build_foliage(self) -> None:
        """Scatter 220 deterministic steppe trees around firing corridor for depth & scale."""
        foliage = self.render.attachNewNode("SteppeFoliage")
        trunk_col = Vec4(0.28, 0.22, 0.16, 1.0)
        rng = random.Random(4217)
        matte = _make_material(6.0, 0.03)

        for i in range(220):
            x = (rng.random() - 0.5) * 4200.0
            sim_z = -3600.0 + rng.random() * 4200.0
            if math.hypot(x, sim_z) < 60.0:
                x += 95.0
            gz = ground_height_at(x, sim_z)
            sc = 0.8 + rng.random() * 0.75
            tree = foliage.attachNewNode(f"Tree_{i}")
            tree.setPos(x, -sim_z, gz - 0.1)
            tree.setScale(sc, sc, sc * (0.85 + rng.random() * 0.3))

            trunk = make_cylinder("Trunk", 0.30, 0.16, 3.4, segs=7, color=trunk_col, centered=False)
            trunk.reparentTo(tree)
            trunk.setMaterial(matte)

            shade = 0.17 + rng.random() * 0.11
            leaf_col = Vec4(shade * 0.95, shade * 1.45, shade * 0.85, 1.0)
            cone1 = make_cylinder("Canopy1", 1.95, 0.25, 3.8, segs=7, color=leaf_col, centered=False)
            cone1.reparentTo(tree)
            cone1.setPos(0, 0, 2.2)
            cone1.setMaterial(matte)
            cone2 = make_cylinder("Canopy2", 1.35, 0.05, 3.0, segs=7, color=leaf_col, centered=False)
            cone2.reparentTo(tree)
            cone2.setPos(0, 0, 4.3)
            cone2.setMaterial(matte)

    def _build_shell(
        self,
        scale: float = 1.45,
        visible: bool = False,
        parent: Optional[NodePath] = None,
    ) -> NodePath:
        """Build an authentic 8-part 120mm ОФ-843Б fin-stabilized mortar shell along +Z."""
        root_parent = parent if parent is not None else self.render
        shell = root_parent.attachNewNode("MortarShell120mm")

        gunmetal = Vec4(0.17, 0.19, 0.20, 1.0)
        steel = Vec4(0.72, 0.75, 0.76, 1.0)
        brass = Vec4(0.76, 0.58, 0.23, 1.0)
        charge_cloth = Vec4(0.90, 0.87, 0.78, 1.0)

        metal_mat = _make_material(65.0, 0.75)
        body_mat = _make_material(32.0, 0.35)
        cloth_mat = _make_material(6.0, 0.05)

        # 1. Primer cap & 2. Tail boom
        primer = make_cylinder("PrimerBase", 0.020, 0.020, 0.022, segs=14, color=brass, centered=False)
        primer.reparentTo(shell)
        primer.setMaterial(metal_mat)

        boom = make_cylinder("TailBoom", 0.0185, 0.017, 0.21, segs=14, color=gunmetal, centered=False)
        boom.reparentTo(shell)
        boom.setPos(0, 0, 0.02)
        boom.setMaterial(metal_mat)

        # 3. 3 Stacked propellant charge rings
        for c in range(3):
            bag = make_torus(f"PropBag_{c}", 0.028, 0.0095, major_segs=16, minor_segs=8, color=charge_cloth)
            bag.reparentTo(shell)
            bag.setPos(0, 0, 0.145 + c * 0.024)
            bag.setMaterial(cloth_mat)

        # 4. 8 Swept trapezoidal steel stabilizer fins
        for i in range(8):
            fin = make_swept_fin(f"Fin_{i}", color=gunmetal)
            fin.reparentTo(shell)
            fin.setH(i * 45.0)
            fin.setMaterial(metal_mat)

        # 5. Revolved 120mm ОФ-843Б warhead with UV-mapped yellow HE band & obturator grooves
        warhead_pts = [
            (0.0185, 0.22),
            (0.036, 0.26),
            (0.050, 0.30),
            (0.058, 0.34),
            (0.060, 0.38),
            (0.060, 0.42),
            (0.0595, 0.46),
            (0.055, 0.50),
            (0.046, 0.54),
            (0.035, 0.58),
            (0.025, 0.62),
        ]
        warhead = make_lathe("ShellWarhead", warhead_pts, segs=22, color=Vec4(1, 1, 1, 1))
        warhead.reparentTo(shell)
        warhead.setTexture(self.tex_shell, 1)
        warhead.setMaterial(body_mat)

        # 6. Threaded brass collar + 7. Stepped M-12 nose fuze
        collar = make_cylinder("FuzeCollar", 0.0265, 0.024, 0.024, segs=16, color=brass, centered=False)
        collar.reparentTo(shell)
        collar.setPos(0, 0, 0.62)
        collar.setMaterial(metal_mat)

        fuze = make_cylinder("NoseFuze", 0.023, 0.013, 0.052, segs=16, color=steel, centered=False)
        fuze.reparentTo(shell)
        fuze.setPos(0, 0, 0.644)
        fuze.setMaterial(metal_mat)

        tip = make_cylinder("FuzeTip", 0.012, 0.005, 0.024, segs=12, color=brass, centered=False)
        tip.reparentTo(shell)
        tip.setPos(0, 0, 0.696)
        tip.setMaterial(metal_mat)

        shell.setScale(scale)
        if not visible:
            shell.hide()
        return shell

    def _open_drone_window(self, initial_target: TargetInfo) -> None:
        wp = WindowProperties()
        wp.setTitle("Вікно БПЛА «Лелека-100» · Оптико-електронний канал")
        wp.setSize(520, 380)
        wp.setOrigin(1190, 80)
        self.drone_win = self.openWindow(props=wp, makeCamera=False)
        if not self.drone_win:
            return

        cam = Camera("DroneCam")
        lens = PerspectiveLens()
        lens.setFov(42.0)
        lens.setNearFar(1.0, 7500.0)
        cam.setLens(lens)
        self.drone_cam_np = self.render.attachNewNode(cam)

        dr = self.drone_win.makeDisplayRegion(0, 1, 0, 1)
        dr.setCamera(self.drone_cam_np)
        dr.setClearColorActive(True)
        dr.setClearColor(Vec4(0.58, 0.67, 0.73, 1.0))

        # Drone optical reticle overlay inside the separate UAV window
        aspect2d_drone = NodePath("DroneAspect2D")
        cam2d = self.makeCamera2d(self.drone_win)
        aspect2d_drone.reparentTo(cam2d.getParent())

        ls = LineSegs()
        ls.setThickness(1.5)
        ls.setColor(1.0, 0.95, 0.75, 0.75)
        for x0, y0, x1, y1 in [
            (-0.18, 0.0, -0.05, 0.0),
            (0.05, 0.0, 0.18, 0.0),
            (0.0, -0.18, 0.0, -0.05),
            (0.0, 0.05, 0.0, 0.18),
        ]:
            ls.moveTo(x0, 0, y0)
            ls.drawTo(x1, 0, y1)
        aspect2d_drone.attachNewNode(ls.create())

        self.drone_hud_text = TextNode("DroneTelemetry")
        self.drone_hud_text.setTextColor(0.95, 0.96, 0.92, 1.0)
        self.drone_hud_text.setShadow(0.04, 0.04)
        self.drone_hud_text.setShadowColor(0, 0, 0, 0.85)
        hud_np = aspect2d_drone.attachNewNode(self.drone_hud_text)
        hud_np.setScale(0.055)
        hud_np.setPos(-0.95, 0, 0.88)

        self.focus_drone_on_target(initial_target)

    def focus_drone_on_target(self, target: TargetInfo) -> None:
        self.drone_center = to_panda_pos(target.position) + PVec3(0, 0, 1.5)
        self._update_drone_camera()
        gx, gy, gh = world_to_tactical_grid(target.position)
        if self.drone_hud_text:
            mode = "FLIR" if self.drone_flir else "EO"
            self.drone_hud_text.setText(f"X:{gx} Y:{gy} H:{gh}m | {self.drone_zoom}x {mode}")

    def focus_drone_on_impact(self, impact: Vec3) -> None:
        self.drone_center = to_panda_pos(impact) + PVec3(0, 0, 1.5)
        self._update_drone_camera()

    def set_drone_zoom(self, zoom: int) -> None:
        self.drone_zoom = zoom
        if self.drone_cam_np:
            self.drone_cam_np.node().getLens().setFov(42.0 / zoom)

    def set_drone_flir(self, enabled: bool) -> None:
        self.drone_flir = enabled
        for node, orig_color in self.heat_nodes:
            if enabled:
                node.setColor(0.98, 0.98, 0.92, 1.0)
            else:
                node.setColor(orig_color)
        if self.drone_win:
            dr = self.drone_win.getDisplayRegion(0)
            if enabled:
                dr.setClearColor(Vec4(0.07, 0.09, 0.08, 1.0))
            else:
                dr.setClearColor(Vec4(0.58, 0.67, 0.73, 1.0))

    def _update_drone_camera(self) -> None:
        if not self.drone_cam_np:
            return
        yaw_r = math.radians(self.drone_yaw)
        pitch_r = math.radians(self.drone_pitch)
        horiz = math.cos(pitch_r) * self.drone_dist
        vert = math.sin(pitch_r) * self.drone_dist
        self.drone_cam_np.setPos(
            self.drone_center.x + math.sin(yaw_r) * horiz,
            self.drone_center.y - math.cos(yaw_r) * horiz,
            self.drone_center.z + vert,
        )
        self.drone_cam_np.lookAt(self.drone_center)

    def set_mortar_settings(self, settings: MortarSettings, weather: Optional[WeatherState] = None) -> None:
        self.target_elev_deg = mils_to_deg(settings.elevation_mils)
        self.target_az_deg = mils_to_deg(settings.azimuth_mils)
        if not self.audio.muted and self.sfx_click:
            self.sfx_click.play()
        if self.show_traj_preview and weather:
            self.update_trajectory_preview(settings, weather)

    def set_trajectory_preview(self, enabled: bool, settings: MortarSettings, weather: WeatherState) -> None:
        self.show_traj_preview = enabled
        if enabled:
            self.update_trajectory_preview(settings, weather)
        elif self.traj_node:
            self.traj_node.removeNode()
            self.traj_node = None

    def update_trajectory_preview(self, settings: MortarSettings, weather: WeatherState) -> None:
        if self.traj_node:
            self.traj_node.removeNode()
            self.traj_node = None
        if not self.show_traj_preview:
            return
        sim = simulate_trajectory(settings, weather, sample_interval_sec=0.4, dt=0.06)
        ls = LineSegs()
        ls.setThickness(2.2)
        ls.setColor(0.85, 0.61, 0.15, 0.85)
        for i, pt in enumerate(sim.points):
            p = to_panda_pos(Vec3(pt.x, pt.y, pt.z))
            if i == 0:
                ls.moveTo(p)
            else:
                ls.drawTo(p)
        self.traj_node = self.render.attachNewNode(ls.create())

    def _spawn_blast_puffs(self, pos: PVec3, count: int, scale_mul: float) -> None:
        for i in range(count):
            is_fire = i < max(2, int(count * 0.35))
            cm = CardMaker("Puff")
            cm.setFrame(-0.5, 0.5, -0.5, 0.5)
            p_np = self.render.attachNewNode(cm.generate())
            p_np.setPos(
                pos.x + random.uniform(-0.8, 0.8) * scale_mul,
                pos.y + random.uniform(-0.8, 0.8) * scale_mul,
                pos.z + random.uniform(0.0, 0.5) * scale_mul,
            )
            p_np.setTexture(self.tex_fire if is_fire else self.tex_smoke, 1)
            p_np.setTransparency(TransparencyAttrib.M_alpha)
            p_np.setDepthWrite(False)
            p_np.setLightOff()
            p_np.setBillboardPointEye()
            ang = random.uniform(0, math.pi * 2)
            spd = random.uniform(1.6, 7.5) * scale_mul
            self.particles.append(
                _Particle(
                    node=p_np,
                    vx=math.cos(ang) * spd,
                    vy=math.sin(ang) * spd,
                    vz=random.uniform(3.5, 11.0) * scale_mul,
                    age=0.0,
                    life=0.42 if is_fire else 2.6,
                    start_scale=1.5 * scale_mul,
                    end_scale=(4.2 if is_fire else 8.8) * scale_mul,
                    is_fire=is_fire,
                )
            )

    def fire_shot(self, settings: MortarSettings, weather: WeatherState) -> TrajectoryResult:
        traj = simulate_trajectory(settings, weather, sample_interval_sec=0.08, dt=0.03)
        self.active_traj = traj
        self.active_settings = settings
        self.flight_elapsed = 0.0
        self.recoil_m = 0.14
        self.curr_elev_deg = mils_to_deg(settings.elevation_mils)
        self.curr_az_deg = mils_to_deg(settings.azimuth_mils)

        # Position muzzle flash & spawn proportional muzzle smoke ring
        self.turntable.setH(-self.curr_az_deg)
        self.barrel_pivot.setP(-(90.0 - self.curr_elev_deg))
        m_pos = self.muzzle_np.getPos(self.render)
        self.muzzle_flash_np.setPos(m_pos)
        self.flash_intensity = 1.0
        self._spawn_blast_puffs(m_pos, 10, 0.38)

        self.shell_np.show()
        sfx = self.sfx_fire_by_charge.get(settings.charge) or self.sfx_fire_by_charge.get(2)
        if not self.audio.muted and sfx:
            sfx.play()
        return traj

    def clear_craters(self) -> None:
        for child in self.craters_node.getChildren():
            child.removeNode()

    def set_camera_preset(self, preset: str, target: TargetInfo) -> None:
        self.cam_preset = preset
        base_z = ground_height_at(0.0, 0.0)
        if preset == "firing_pos":
            self.goal_target = PVec3(0.15, -0.35, base_z + 0.90)
            self.goal_yaw, self.goal_pitch, self.goal_dist = 38.0, 17.0, 4.8
            self.cam_transitioning = True
        elif preset == "sight":
            self.goal_target = PVec3(0.0, 1.5, base_z + 1.32)
            self.goal_yaw, self.goal_pitch, self.goal_dist = -self.curr_az_deg, 6.0, 2.1
            self.cam_transitioning = True
        elif preset == "target_area":
            self.goal_target = to_panda_pos(target.position) + PVec3(0, 0, 1.5)
            self.goal_yaw, self.goal_pitch, self.goal_dist = 35.0, 28.0, 110.0
            self.cam_transitioning = True
        elif preset == "follow_shell":
            self.cam_transitioning = False

    def _on_mouse_down(self) -> None:
        if self.mouseWatcherNode.hasMouse():
            m = self.mouseWatcherNode.getMouse()
            self._dragging_main = True
            self.cam_transitioning = False
            self._last_mouse = (m.getX(), m.getY())

    def _on_mouse_up(self) -> None:
        self._dragging_main = False

    def _zoom_main(self, delta: float) -> None:
        self.cam_dist = max(1.6, min(420.0, self.cam_dist + delta))
        self.cam_transitioning = False

    def _spawn_impact_burst(self, pos: PVec3) -> None:
        cm = CardMaker("CraterDecal")
        cm.setFrame(-3.8, 3.8, -3.8, 3.8)
        crater = self.craters_node.attachNewNode(cm.generate())
        crater.setPos(pos.x, pos.y, pos.z + 0.14)
        crater.setP(-90)
        crater.setTexture(self.tex_crater, 1)
        crater.setTransparency(TransparencyAttrib.M_alpha)
        crater.setDepthWrite(False)

        self._spawn_blast_puffs(pos + PVec3(0, 0, 0.6), 24, 1.8)

    def _update_task(self, task):
        dt = min(self.clock.getDt(), 0.05)

        if self._dragging_main and self.mouseWatcherNode.hasMouse():
            m = self.mouseWatcherNode.getMouse()
            dx = m.getX() - self._last_mouse[0]
            dy = m.getY() - self._last_mouse[1]
            self._last_mouse = (m.getX(), m.getY())
            self.cam_yaw -= dx * 120.0
            self.cam_pitch = max(3.0, min(80.0, self.cam_pitch - dy * 90.0))

        # Smooth camera preset damping
        if self.cam_transitioning:
            ca = 1.0 - math.exp(-7.0 * dt)
            self.cam_target = self.cam_target + (self.goal_target - self.cam_target) * ca
            self.cam_yaw += ((self.goal_yaw - self.cam_yaw + 180.0) % 360.0 - 180.0) * ca
            self.cam_pitch += (self.goal_pitch - self.cam_pitch) * ca
            self.cam_dist += (self.goal_dist - self.cam_dist) * ca
            if (self.goal_target - self.cam_target).length() < 0.04 and abs(self.goal_dist - self.cam_dist) < 0.04:
                self.cam_transitioning = False

        # Smooth mortar pose & muzzle flash decay
        k = 1.0 - math.exp(-9.0 * dt)
        self.curr_elev_deg += (self.target_elev_deg - self.curr_elev_deg) * k
        az_diff = (self.target_az_deg - self.curr_az_deg + 180.0) % 360.0 - 180.0
        self.curr_az_deg += az_diff * k
        self.recoil_m *= math.exp(-12.0 * dt)
        self.flash_intensity *= math.exp(-22.0 * dt)
        self.muzzle_flash.setColor(
            Vec4(3.6 * self.flash_intensity, 2.3 * self.flash_intensity, 0.85 * self.flash_intensity, 1.0)
        )

        self.turntable.setH(-self.curr_az_deg)
        self.barrel_pivot.setP(-(90.0 - self.curr_elev_deg))
        self.barrel_recoil.setZ(-self.recoil_m)
        self.sight_housing.setP(90.0 - self.curr_elev_deg)

        # Shell flight
        if self.active_traj and self.active_settings:
            self.flight_elapsed += dt * self.time_scale
            if self.flight_elapsed >= self.active_traj.flight_time:
                imp_p = to_panda_pos(self.active_traj.impact)
                self.shell_np.hide()
                self._spawn_impact_burst(imp_p)
                if not self.audio.muted and self.sfx_impact:
                    self.sfx_impact.play()
                traj_done = self.active_traj
                sett_done = self.active_settings
                self.active_traj = None
                self.active_settings = None
                if self.on_impact:
                    self.on_impact(traj_done, sett_done)
            else:
                pt = sample_trajectory_at_time(self.active_traj, self.flight_elapsed)
                p_pos = to_panda_pos(Vec3(pt.x, pt.y, pt.z))
                self.shell_np.setPos(p_pos)

                # Align shell +Z axis along instantaneous velocity vector
                vel = PVec3(pt.vx, -pt.vz, pt.vy)
                if vel.lengthSquared() > 1e-4:
                    vel.normalize()
                    q = Quat()
                    q.setFromAxisAngleRad(0, PVec3(0, 0, 1))
                    up = PVec3(0, 0, 1)
                    axis = up.cross(vel)
                    dot = max(-1.0, min(1.0, up.dot(vel)))
                    if axis.lengthSquared() > 1e-8:
                        axis.normalize()
                        q.setFromAxisAngleRad(math.acos(dot), axis)
                    elif dot < 0:
                        q.setFromAxisAngleRad(math.pi, PVec3(1, 0, 0))
                    self.shell_np.setQuat(q)

                if self.cam_preset == "follow_shell":
                    self.cam_target = p_pos + PVec3(0, 0, 0.35)
                    self.cam_dist = 4.2
                    self.cam_pitch = 14.0
                if self.on_flight_progress:
                    alt = max(0, round(pt.y - ground_height_at(pt.x, pt.z)))
                    self.on_flight_progress(
                        self.flight_elapsed, self.active_traj.flight_time, alt
                    )

        # Update textured blast & smoke billboards
        alive: List[_Particle] = []
        for p in self.particles:
            p.age += dt
            if p.age >= p.life:
                p.node.removeNode()
                continue
            u = p.age / p.life
            pos = p.node.getPos()
            p.node.setPos(pos.x + p.vx * dt, pos.y + p.vy * dt, pos.z + p.vz * dt)
            p.vx *= max(0.0, 1.0 - 1.3 * dt)
            p.vy *= max(0.0, 1.0 - 1.3 * dt)
            p.vz *= max(0.0, 1.0 - 0.7 * dt)
            s = p.start_scale + (p.end_scale - p.start_scale) * math.sqrt(u)
            p.node.setScale(s)
            p.node.setAlphaScale(max(0.0, 1.0 - u))
            alive.append(p)
        self.particles = alive

        # Update Main Camera
        yr = math.radians(self.cam_yaw)
        pr = math.radians(self.cam_pitch)
        h = math.cos(pr) * self.cam_dist
        v = math.sin(pr) * self.cam_dist
        self.camera.setPos(
            self.cam_target.x + math.sin(yr) * h,
            self.cam_target.y - math.cos(yr) * h,
            self.cam_target.z + v,
        )
        self.camera.lookAt(self.cam_target)

        return task.cont

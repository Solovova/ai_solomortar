"""Panda3D 3D scene manager with articulated 120mm mortar and separate UAV window."""

import math
import random
from dataclasses import dataclass
from typing import Callable, List, Optional

from direct.showbase.ShowBase import ShowBase
from panda3d.core import (
    AmbientLight,
    Camera,
    CardMaker,
    DirectionalLight,
    Fog,
    Geom,
    GeomNode,
    GeomTriangles,
    GeomVertexData,
    GeomVertexFormat,
    GeomVertexWriter,
    LineSegs,
    NodePath,
    PerspectiveLens,
    TextNode,
    Vec3 as PVec3,
    Vec4,
    WindowProperties,
)

from .audio import ProceduralMortarAudio
from .ballistics import sample_trajectory_at_time, simulate_trajectory
from .models import MortarSettings, TargetInfo, TrajectoryResult, Vec3, WeatherState
from .terrain import ground_height_at
from .units import mils_to_deg, world_to_tactical_grid


def to_panda_pos(v: Vec3) -> PVec3:
    """Convert sim (x=East, y=Alt, z=South) to Panda3D (X=East, Y=North, Z=Alt)."""
    return PVec3(v.x, -v.z, v.y)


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

        self.on_impact = on_impact
        self.on_flight_progress = on_flight_progress
        self.audio = ProceduralMortarAudio()
        self.sfx_click = self.loader.loadSfx(self.audio.get_clip_path("click"))
        self.sfx_fire = self.loader.loadSfx(self.audio.get_clip_path("fire"))
        self.sfx_impact = self.loader.loadSfx(self.audio.get_clip_path("impact"))

        main_props = WindowProperties()
        main_props.setTitle("СКВ «Грім-120» — Вогнева позиція 120-мм міномета (3D)")
        main_props.setSize(1100, 720)
        self.win.requestProperties(main_props)
        self.setBackgroundColor(0.56, 0.65, 0.71, 1.0)

        # Fog
        self.fog = Fog("HorizonFog")
        self.fog.setColor(0.56, 0.65, 0.71)
        self.fog.setExpDensity(0.00022)
        self.render.setFog(self.fog)

        # Lighting
        self.sun_light = DirectionalLight("Sun")
        self.sun_light.setColor(Vec4(1.0, 0.95, 0.85, 1.0))
        sun_np = self.render.attachNewNode(self.sun_light)
        sun_np.setHpr(-35, -48, 0)
        self.render.setLight(sun_np)

        self.ambient_light = AmbientLight("SkyFill")
        self.ambient_light.setColor(Vec4(0.42, 0.48, 0.54, 1.0))
        amb_np = self.render.attachNewNode(self.ambient_light)
        self.render.setLight(amb_np)

        # Build World Geometry
        self._build_terrain()
        self._build_firing_pit()
        self.turntable, self.barrel_pivot, self.barrel_recoil = self._build_mortar()
        self.heat_nodes: List[tuple[NodePath, Vec4]] = []
        self._build_targets(targets)
        self.shell_np = self._build_shell()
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

        # Main Camera orbit state
        self.cam_preset = "firing_pos"
        self.cam_yaw = 32.0
        self.cam_pitch = 16.0
        self.cam_dist = 4.6
        self.cam_target = PVec3(0.0, 0.7, ground_height_at(0.0, 0.0) + 1.05)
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

    def _make_box(
        self,
        parent: NodePath,
        sx: float,
        sy: float,
        sz: float,
        color: Vec4,
        pos: tuple[float, float, float] = (0, 0, 0),
        hpr: tuple[float, float, float] = (0, 0, 0),
    ) -> NodePath:
        model = self.loader.loadModel("models/box")
        model.setScale(sx, sy, sz)
        model.setPos(pos[0] - sx * 0.5, pos[1] - sy * 0.5, pos[2] - sz * 0.5)
        wrapper = parent.attachNewNode("BoxPart")
        model.reparentTo(wrapper)
        wrapper.setPos(*pos)
        # Center box around wrapper origin
        model.setPos(-sx * 0.5, -sy * 0.5, -sz * 0.5)
        wrapper.setHpr(*hpr)
        wrapper.setColor(color)
        return wrapper

    def _build_terrain(self) -> None:
        segs = 110
        size = 6000.0
        half = size * 0.5
        shift_y = 1400.0  # North (+Y)

        vformat = GeomVertexFormat.getV3n3c4()
        vdata = GeomVertexData("terrain", vformat, Geom.UHStatic)
        vertex = GeomVertexWriter(vdata, "vertex")
        normal = GeomVertexWriter(vdata, "normal")
        color = GeomVertexWriter(vdata, "color")

        step = size / segs
        for iy in range(segs + 1):
            py = -half + iy * step + shift_y
            sim_z = -py
            for ix in range(segs + 1):
                px = -half + ix * step
                pz = ground_height_at(px, sim_z)
                vertex.addData3(px, py, pz)

                # Finite difference normal
                hx = ground_height_at(px + 2.0, sim_z) - ground_height_at(px - 2.0, sim_z)
                hy = ground_height_at(px, sim_z - 2.0) - ground_height_at(px, sim_z + 2.0)
                n = PVec3(-hx, -hy, 4.0)
                n.normalize()
                normal.addData3(n)

                shade = 0.92 + 0.08 * math.sin(px * 0.03) * math.cos(py * 0.03)
                color.addData4(0.31 * shade, 0.36 * shade, 0.24 * shade, 1.0)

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

    def _build_firing_pit(self) -> None:
        base_z = ground_height_at(0.0, 0.0)
        pit = self.render.attachNewNode("FiringPit")
        pit.setPos(0.0, 0.0, base_z)

        # Compacted earth floor pad
        cm = CardMaker("PitFloor")
        cm.setFrame(-6.5, 6.5, -6.5, 6.5)
        floor = pit.attachNewNode(cm.generate())
        floor.setP(-90)
        floor.setZ(0.04)
        floor.setColor(0.36, 0.32, 0.25, 1.0)

        # Sandbag ring
        bag_color = Vec4(0.54, 0.49, 0.38, 1.0)
        for i in range(28):
            ang = (i / 28.0) * math.pi * 1.65 + math.pi * 0.68
            bx = math.cos(ang) * 3.1
            by = math.sin(ang) * 3.1
            self._make_box(
                pit,
                0.62,
                0.34,
                0.22,
                bag_color,
                pos=(bx, by, 0.14),
                hpr=(math.degrees(ang) + 90.0, 0.0, 0.0),
            )

        # Ammo crates
        crate_color = Vec4(0.30, 0.33, 0.20, 1.0)
        self._make_box(pit, 0.9, 0.44, 0.34, crate_color, pos=(1.8, -0.6, 0.18), hpr=(18, 0, 0))
        self._make_box(pit, 0.9, 0.44, 0.34, crate_color, pos=(1.9, -1.1, 0.18), hpr=(12, 0, 0))

        # Two aiming stakes (Віхи) along NW line
        for sx, sy in [(-4.8, 6.5), (-9.6, 13.0)]:
            sz = ground_height_at(sx, -sy) - base_z
            self._make_box(
                pit,
                0.05,
                0.05,
                1.5,
                Vec4(0.85, 0.24, 0.18, 1.0),
                pos=(sx, sy, sz + 0.75),
            )

    def _build_mortar(self) -> tuple[NodePath, NodePath, NodePath]:
        base_z = ground_height_at(0.0, 0.0)
        root = self.render.attachNewNode("Mortar120mm")
        root.setPos(0.0, 0.0, base_z + 0.04)

        olive = Vec4(0.25, 0.30, 0.21, 1.0)
        steel = Vec4(0.16, 0.18, 0.18, 1.0)
        brass = Vec4(0.72, 0.54, 0.23, 1.0)

        # Baseplate
        self._make_box(root, 1.12, 1.12, 0.10, olive, pos=(0, 0, 0.05), hpr=(0, 0, 0))
        self._make_box(root, 0.34, 0.34, 0.16, steel, pos=(0, 0, 0.14), hpr=(45, 0, 0))

        turntable = root.attachNewNode("Turntable")
        barrel_pivot = turntable.attachNewNode("BarrelPivot")
        barrel_pivot.setPos(0, 0, 0.18)
        barrel_recoil = barrel_pivot.attachNewNode("BarrelRecoil")

        # Main 120mm barrel along +Z
        self._make_box(barrel_recoil, 0.16, 0.16, 1.78, olive, pos=(0, 0, 0.89))
        self._make_box(barrel_recoil, 0.21, 0.21, 0.18, steel, pos=(0, 0, 1.05))
        # Hydraulic shock absorbers
        self._make_box(barrel_recoil, 0.05, 0.05, 0.42, steel, pos=(-0.12, -0.04, 1.02))
        self._make_box(barrel_recoil, 0.05, 0.05, 0.42, steel, pos=(0.12, -0.04, 1.02))
        # MPM-44M sight housing
        self._make_box(barrel_pivot, 0.10, 0.08, 0.16, brass, pos=(-0.18, 0.04, 1.08))

        # Bipod legs forward (+Y)
        self._make_box(turntable, 0.05, 0.05, 0.95, olive, pos=(-0.28, 0.65, 0.44), hpr=(0, -20, -26))
        self._make_box(turntable, 0.05, 0.05, 0.95, olive, pos=(0.28, 0.65, 0.44), hpr=(0, -20, 26))
        self._make_box(turntable, 0.44, 0.06, 0.06, steel, pos=(0, 0.46, 1.05))

        return turntable, barrel_pivot, barrel_recoil

    def _build_targets(self, targets: List[TargetInfo]) -> None:
        armor = Vec4(0.28, 0.32, 0.23, 1.0)
        dark = Vec4(0.14, 0.16, 0.15, 1.0)
        concrete = Vec4(0.46, 0.45, 0.41, 1.0)

        for t in targets:
            t_node = self.render.attachNewNode(f"Target_{t.id}")
            t_node.setPos(to_panda_pos(t.position))

            if t.kind == "btr":
                hull = self._make_box(t_node, 2.8, 6.8, 1.35, armor, pos=(0, 0, 1.1))
                turret = self._make_box(t_node, 1.3, 1.4, 0.6, armor, pos=(0, 0.4, 2.1))
                self._make_box(t_node, 0.12, 2.1, 0.12, dark, pos=(0, 1.6, 2.15))
                self.heat_nodes.extend([(hull, armor), (turret, armor)])
            elif t.kind == "bunker":
                base = self._make_box(t_node, 6.4, 6.4, 1.8, concrete, pos=(0, 0, 0.9))
                self._make_box(t_node, 7.2, 7.2, 0.45, Vec4(0.36, 0.28, 0.2, 1.0), pos=(0, 0, 2.0))
                self.heat_nodes.append((base, concrete))
            elif t.kind == "truck":
                cab = self._make_box(t_node, 2.3, 2.0, 1.7, armor, pos=(0, 2.0, 1.5))
                bed = self._make_box(t_node, 2.45, 4.6, 1.8, armor, pos=(0, -1.4, 1.7))
                self.heat_nodes.extend([(cab, armor), (bed, armor)])
            else:
                self._make_box(t_node, 5.0, 5.0, 0.7, Vec4(0.36, 0.28, 0.2, 1.0), pos=(0, 0, 0.35))
                tube1 = self._make_box(t_node, 0.25, 0.25, 1.9, dark, pos=(-1.2, 0, 1.0), hpr=(0, -20, 0))
                tube2 = self._make_box(t_node, 0.25, 0.25, 1.9, dark, pos=(1.2, 0, 1.0), hpr=(0, -20, 0))
                self.heat_nodes.extend([(tube1, dark), (tube2, dark)])

    def _build_shell(self) -> NodePath:
        shell = self.render.attachNewNode("MortarShell120mm")
        self._make_box(shell, 0.28, 0.28, 1.3, Vec4(0.24, 0.28, 0.19, 1.0))
        shell.hide()
        return shell

    def _open_drone_window(self, initial_target: TargetInfo) -> None:
        wp = WindowProperties()
        wp.setTitle("Вікно БПЛА «Лелека-100» · Оптико-електронний канал")
        wp.setSize(520, 380)
        wp.setOrigin(1140, 80)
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
        dr.setClearColor(Vec4(0.56, 0.65, 0.71, 1.0))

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
                dr.setClearColor(Vec4(0.56, 0.65, 0.71, 1.0))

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
        ls.setThickness(2.0)
        ls.setColor(0.85, 0.61, 0.15, 0.85)
        for i, pt in enumerate(sim.points):
            p = to_panda_pos(Vec3(pt.x, pt.y, pt.z))
            if i == 0:
                ls.moveTo(p)
            else:
                ls.drawTo(p)
        self.traj_node = self.render.attachNewNode(ls.create())

    def fire_shot(self, settings: MortarSettings, weather: WeatherState) -> TrajectoryResult:
        traj = simulate_trajectory(settings, weather, sample_interval_sec=0.08, dt=0.03)
        self.active_traj = traj
        self.active_settings = settings
        self.flight_elapsed = 0.0
        self.recoil_m = 0.14
        self.curr_elev_deg = mils_to_deg(settings.elevation_mils)
        self.curr_az_deg = mils_to_deg(settings.azimuth_mils)
        self.shell_np.show()
        if not self.audio.muted and self.sfx_fire:
            self.sfx_fire.play()
        return traj

    def clear_craters(self) -> None:
        for child in self.craters_node.getChildren():
            child.removeNode()

    def set_camera_preset(self, preset: str, target: TargetInfo) -> None:
        self.cam_preset = preset
        base_z = ground_height_at(0.0, 0.0)
        if preset == "firing_pos":
            self.cam_target = PVec3(0.0, 0.7, base_z + 1.05)
            self.cam_yaw, self.cam_pitch, self.cam_dist = 32.0, 16.0, 4.6
        elif preset == "sight":
            self.cam_target = PVec3(0.0, 1.5, base_z + 1.3)
            self.cam_yaw, self.cam_pitch, self.cam_dist = -self.curr_az_deg, 6.0, 2.2
        elif preset == "target_area":
            self.cam_target = to_panda_pos(target.position) + PVec3(0, 0, 1.5)
            self.cam_yaw, self.cam_pitch, self.cam_dist = 35.0, 28.0, 110.0

    def _on_mouse_down(self) -> None:
        if self.mouseWatcherNode.hasMouse():
            m = self.mouseWatcherNode.getMouse()
            self._dragging_main = True
            self._last_mouse = (m.getX(), m.getY())

    def _on_mouse_up(self) -> None:
        self._dragging_main = False

    def _zoom_main(self, delta: float) -> None:
        self.cam_dist = max(1.6, min(400.0, self.cam_dist + delta))

    def _spawn_impact_burst(self, pos: PVec3) -> None:
        # Crater disc
        cm = CardMaker("Crater")
        cm.setFrame(-3.0, 3.0, -3.0, 3.0)
        crater = self.craters_node.attachNewNode(cm.generate())
        crater.setPos(pos.x, pos.y, pos.z + 0.14)
        crater.setP(-90)
        crater.setColor(0.12, 0.10, 0.08, 0.9)

        for i in range(22):
            is_fire = i < 8
            p_np = self._make_box(
                self.render,
                1.0,
                1.0,
                1.0,
                Vec4(1.0, 0.62, 0.18, 1.0) if is_fire else Vec4(0.45, 0.45, 0.45, 1.0),
                pos=(pos.x, pos.y, pos.z + 0.5),
            )
            ang = random.uniform(0, math.pi * 2)
            spd = random.uniform(2.0, 9.0)
            self.particles.append(
                _Particle(
                    node=p_np,
                    vx=math.cos(ang) * spd,
                    vy=math.sin(ang) * spd,
                    vz=random.uniform(4.0, 14.0),
                    age=0.0,
                    life=0.45 if is_fire else 2.8,
                    start_scale=1.6,
                    end_scale=4.5 if is_fire else 9.0,
                    is_fire=is_fire,
                )
            )

    def _update_task(self, task):
        dt = min(self.clock.getDt(), 0.05)

        # Mouse drag orbit
        if self._dragging_main and self.mouseWatcherNode.hasMouse():
            m = self.mouseWatcherNode.getMouse()
            dx = m.getX() - self._last_mouse[0]
            dy = m.getY() - self._last_mouse[1]
            self._last_mouse = (m.getX(), m.getY())
            self.cam_yaw -= dx * 120.0
            self.cam_pitch = max(3.0, min(80.0, self.cam_pitch - dy * 90.0))

        # Smooth mortar pose
        k = 1.0 - math.exp(-9.0 * dt)
        self.curr_elev_deg += (self.target_elev_deg - self.curr_elev_deg) * k
        az_diff = (self.target_az_deg - self.curr_az_deg + 180.0) % 360.0 - 180.0
        self.curr_az_deg += az_diff * k
        self.recoil_m *= math.exp(-12.0 * dt)

        self.turntable.setH(-self.curr_az_deg)
        self.barrel_pivot.setP(-(90.0 - self.curr_elev_deg))
        self.barrel_recoil.setZ(-self.recoil_m)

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
                if self.cam_preset == "follow_shell":
                    self.cam_target = p_pos
                if self.on_flight_progress:
                    alt = max(0, round(pt.y - ground_height_at(pt.x, pt.z)))
                    self.on_flight_progress(
                        self.flight_elapsed, self.active_traj.flight_time, alt
                    )

        # Update blast particles
        alive: List[_Particle] = []
        for p in self.particles:
            p.age += dt
            if p.age >= p.life:
                p.node.removeNode()
                continue
            u = p.age / p.life
            pos = p.node.getPos()
            p.node.setPos(pos.x + p.vx * dt, pos.y + p.vy * dt, pos.z + p.vz * dt)
            s = p.start_scale + (p.end_scale - p.start_scale) * math.sqrt(u)
            p.node.setScale(s)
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

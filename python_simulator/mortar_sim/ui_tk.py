"""Tkinter tactical workstation UI for the 120mm Mortar Calculator (Обчислювач)."""

import tkinter as tk
from tkinter import messagebox, ttk
from typing import List

from .ballistics import (
    CHARGES,
    MAX_ELEVATION_MILS,
    MIN_ELEVATION_MILS,
    get_mortar_muzzle_position,
)
from .fire_control import (
    TRAINING_TARGETS,
    WEATHER_PRESETS,
    apply_fire_correction,
    compute_meteo_breakdown,
    get_firing_table_for_charge,
    measure_impact_observation,
)
from .models import (
    MortarSettings,
    ShotRecord,
    TargetInfo,
    TrajectoryResult,
    WeatherState,
)
from .scene_3d import MortarPandaScene
from .units import (
    format_mils,
    mils_to_deg,
    normalize_mils,
    parse_mils,
    world_to_tactical_grid,
)


class CalculatorAppWindow:
    """Dark-theme Tkinter FDC workstation synchronized with Panda3D."""

    def __init__(self, scene: MortarPandaScene) -> None:
        self.scene = scene
        self.root = tk.Tk()
        self.root.title("СКВ «Грім-120» — Пульт обчислювача міномета 120 мм")
        self.root.geometry("680x640+40+60")
        self.root.configure(bg="#151917")

        self.mode = tk.StringVar(value="training")
        self.active_target: TargetInfo = TRAINING_TARGETS[0]
        self.weather: WeatherState = WEATHER_PRESETS[1]
        self.settings = MortarSettings(charge=2, elevation_mils=1050, azimuth_mils=245)
        self.shots: List[ShotRecord] = []
        self.flight_active = False
        self._syncing_widgets = False

        self.scene.on_impact = self._on_shot_impact
        self.scene.on_flight_progress = self._on_flight_progress
        self.scene.set_mortar_settings(self.settings, self.weather)

        self._setup_styles()
        self._build_ui()
        self._refresh_calc_tab()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _setup_styles(self) -> None:
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure("TFrame", background="#191e1c")
        style.configure("Dark.TFrame", background="#151917")
        style.configure(
            "TLabel",
            background="#191e1c",
            foreground="#eef2ee",
            font=("Segoe UI", 10),
        )
        style.configure(
            "Muted.TLabel",
            background="#191e1c",
            foreground="#a1aba2",
            font=("Segoe UI", 9),
        )
        style.configure(
            "Amber.TLabel",
            background="#191e1c",
            foreground="#d99b26",
            font=("Consolas", 12, "bold"),
        )
        style.configure("TNotebook", background="#151917", borderwidth=0)
        style.configure(
            "TNotebook.Tab",
            background="#212825",
            foreground="#a1aba2",
            padding=(12, 6),
        )
        style.map(
            "TNotebook.Tab",
            background=[("selected", "#2a332e")],
            foreground=[("selected", "#d99b26")],
        )

    def _build_ui(self) -> None:
        # Top Header Bar
        top = tk.Frame(self.root, bg="#151917", pady=8, padx=12)
        top.pack(fill=tk.X)

        tk.Label(
            top,
            text="СКВ «Грім-120»",
            bg="#151917",
            fg="#eef2ee",
            font=("Segoe UI", 13, "bold"),
        ).pack(side=tk.LEFT)

        self.mute_btn = tk.Button(
            top,
            text="Звук: Увімк",
            bg="#212825",
            fg="#eef2ee",
            relief=tk.FLAT,
            padx=8,
            command=self._toggle_mute,
        )
        self.mute_btn.pack(side=tk.RIGHT, padx=4)

        tk.Button(
            top,
            text="Таблиці стрільби",
            bg="#212825",
            fg="#eef2ee",
            relief=tk.FLAT,
            padx=10,
            command=self._open_firing_tables,
        ).pack(side=tk.RIGHT, padx=4)

        tk.Radiobutton(
            top,
            text="Контроль",
            variable=self.mode,
            value="combat",
            bg="#151917",
            fg="#a1aba2",
            selectcolor="#2a332e",
            command=self._refresh_calc_tab,
        ).pack(side=tk.RIGHT, padx=4)
        tk.Radiobutton(
            top,
            text="Навчання",
            variable=self.mode,
            value="training",
            bg="#151917",
            fg="#d99b26",
            selectcolor="#2a332e",
            command=self._refresh_calc_tab,
        ).pack(side=tk.RIGHT, padx=4)

        # Notebook Tabs
        self.nb = ttk.Notebook(self.root)
        self.nb.pack(fill=tk.BOTH, expand=True, padx=10, pady=(0, 8))

        self.tab_aim = ttk.Frame(self.nb, padding=12)
        self.tab_calc = ttk.Frame(self.nb, padding=12)
        self.tab_adj = ttk.Frame(self.nb, padding=12)
        self.tab_weather = ttk.Frame(self.nb, padding=12)

        self.nb.add(self.tab_aim, text="Наведення")
        self.nb.add(self.tab_calc, text="Обчислювач")
        self.nb.add(self.tab_adj, text="Коригування")
        self.nb.add(self.tab_weather, text="Метео та Ціль")

        self._build_aim_tab()
        self._build_calc_tab()
        self._build_adjust_tab()
        self._build_weather_tab()

        # Bottom Fire & Drone Control Strip
        bar = tk.Frame(self.root, bg="#151917", pady=10, padx=12)
        bar.pack(fill=tk.X)

        self.flight_lbl = tk.Label(
            bar,
            text="Готовий до пострілу",
            bg="#151917",
            fg="#a1aba2",
            font=("Consolas", 10),
        )
        self.flight_lbl.pack(side=tk.LEFT)

        self.fire_btn = tk.Button(
            bar,
            text="ВОГОНЬ",
            bg="#dc4a38",
            fg="#ffffff",
            font=("Segoe UI", 11, "bold"),
            relief=tk.FLAT,
            padx=22,
            pady=6,
            command=self._on_fire,
        )
        self.fire_btn.pack(side=tk.RIGHT)

        for z in (4, 2, 1):
            tk.Button(
                bar,
                text=f"{z}x",
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                padx=7,
                pady=6,
                command=lambda zv=z: self.scene.set_drone_zoom(zv),
            ).pack(side=tk.RIGHT, padx=2)

        tk.Button(
            bar,
            text="FLIR (БПЛА)",
            bg="#212825",
            fg="#eef2ee",
            relief=tk.FLAT,
            padx=10,
            pady=6,
            command=self._toggle_drone_flir,
        ).pack(side=tk.RIGHT, padx=6)

    def _build_aim_tab(self) -> None:
        ttk.Label(self.tab_aim, text="Метальний заряд (120 мм ОФ-843Б):").pack(anchor="w")
        charge_row = ttk.Frame(self.tab_aim)
        charge_row.pack(fill=tk.X, pady=(4, 12))
        self.charge_btns: List[tk.Button] = []
        for c in CHARGES:
            btn = tk.Button(
                charge_row,
                text=c.short_name,
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                width=6,
                command=lambda cid=c.id: self._set_charge(cid),
            )
            btn.pack(side=tk.LEFT, padx=2)
            self.charge_btns.append(btn)

        # Elevation
        self.elev_lbl = ttk.Label(self.tab_aim, text="", style="Amber.TLabel")
        self.elev_lbl.pack(anchor="w", pady=(6, 2))
        self.elev_scale = tk.Scale(
            self.tab_aim,
            from_=MIN_ELEVATION_MILS,
            to=MAX_ELEVATION_MILS,
            orient=tk.HORIZONTAL,
            bg="#191e1c",
            fg="#eef2ee",
            troughcolor="#2c3531",
            highlightthickness=0,
            command=lambda v: self._set_elevation(int(float(v))),
        )
        self.elev_scale.pack(fill=tk.X)

        elev_step = ttk.Frame(self.tab_aim)
        elev_step.pack(fill=tk.X, pady=(4, 12))
        for d in (-25, -5, -1, 1, 5, 25):
            tk.Button(
                elev_step,
                text=f"{d:+d}",
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                width=6,
                command=lambda delta=d: self._set_elevation(self.settings.elevation_mils + delta),
            ).pack(side=tk.LEFT, padx=2)

        # Azimuth
        self.az_lbl = ttk.Label(self.tab_aim, text="", style="Amber.TLabel")
        self.az_lbl.pack(anchor="w", pady=(6, 2))
        self.az_scale = tk.Scale(
            self.tab_aim,
            from_=0,
            to=5999,
            orient=tk.HORIZONTAL,
            bg="#191e1c",
            fg="#eef2ee",
            troughcolor="#2c3531",
            highlightthickness=0,
            command=lambda v: self._set_azimuth(int(float(v))),
        )
        self.az_scale.pack(fill=tk.X)

        az_step = ttk.Frame(self.tab_aim)
        az_step.pack(fill=tk.X, pady=(4, 12))
        for d in (-50, -10, -1, 1, 10, 50):
            tk.Button(
                az_step,
                text=f"{d:+d}",
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                width=6,
                command=lambda delta=d: self._set_azimuth(self.settings.azimuth_mils + delta),
            ).pack(side=tk.LEFT, padx=2)

        # Camera presets + Trajectory Preview & Speed
        cam_row = ttk.Frame(self.tab_aim)
        cam_row.pack(fill=tk.X, pady=(8, 0))
        ttk.Label(cam_row, text="Камера 3D:", style="Muted.TLabel").pack(side=tk.LEFT, padx=(0, 6))
        for cid, cname in [
            ("firing_pos", "Позиція"),
            ("sight", "Приціл МПМ"),
            ("follow_shell", "За міною"),
            ("target_area", "Район цілі"),
        ]:
            tk.Button(
                cam_row,
                text=cname,
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                padx=8,
                command=lambda p=cid: self.scene.set_camera_preset(p, self.active_target),
            ).pack(side=tk.LEFT, padx=2)

        opt_row = ttk.Frame(self.tab_aim)
        opt_row.pack(fill=tk.X, pady=(10, 0))
        self.traj_var = tk.BooleanVar(value=False)
        tk.Checkbutton(
            opt_row,
            text="Показати 3D траєкторію (підказка)",
            variable=self.traj_var,
            bg="#191e1c",
            fg="#eef2ee",
            selectcolor="#2a332e",
            activebackground="#191e1c",
            activeforeground="#d99b26",
            command=self._toggle_traj_preview,
        ).pack(side=tk.LEFT)

        ttk.Label(opt_row, text="Час:", style="Muted.TLabel").pack(side=tk.RIGHT, padx=(8, 4))
        for spd in (5, 2, 1):
            tk.Button(
                opt_row,
                text=f"{spd}x",
                bg="#212825",
                fg="#eef2ee",
                relief=tk.FLAT,
                padx=6,
                command=lambda sv=spd: self._set_time_scale(sv),
            ).pack(side=tk.RIGHT, padx=2)

        self._sync_aim_widgets()

    def _build_calc_tab(self) -> None:
        self.calc_info_text = tk.Text(
            self.tab_calc,
            height=13,
            bg="#151917",
            fg="#eef2ee",
            font=("Consolas", 10),
            relief=tk.FLAT,
            padx=10,
            pady=10,
        )
        self.calc_info_text.pack(fill=tk.BOTH, expand=True)

        self.apply_calc_btn = tk.Button(
            self.tab_calc,
            text="Перенести розрахункові установки на міномет",
            bg="#d99b26",
            fg="#111413",
            font=("Segoe UI", 10, "bold"),
            relief=tk.FLAT,
            pady=6,
            command=self._apply_optimal_solution,
        )
        self.apply_calc_btn.pack(fill=tk.X, pady=(8, 0))

        # Manual check row for Combat mode
        self.combat_frame = ttk.Frame(self.tab_calc)
        ttk.Label(self.combat_frame, text="Контрольна перевірка (тд): Приціл").pack(side=tk.LEFT)
        self.stud_elev = tk.Entry(self.combat_frame, width=10, bg="#111413", fg="#eef2ee")
        self.stud_elev.pack(side=tk.LEFT, padx=6)
        ttk.Label(self.combat_frame, text="Напрямок").pack(side=tk.LEFT)
        self.stud_az = tk.Entry(self.combat_frame, width=10, bg="#111413", fg="#eef2ee")
        self.stud_az.pack(side=tk.LEFT, padx=6)
        tk.Button(
            self.combat_frame,
            text="Перевірити",
            bg="#2a332e",
            fg="#d99b26",
            relief=tk.FLAT,
            command=self._check_student_calc,
        ).pack(side=tk.LEFT, padx=6)

    def _build_adjust_tab(self) -> None:
        row = ttk.Frame(self.tab_adj)
        row.pack(fill=tk.X, pady=6)
        ttk.Label(row, text="Вліво (−) / Вправо (+), м:").pack(side=tk.LEFT)
        self.corr_lat_var = tk.IntVar(value=0)
        tk.Entry(row, textvariable=self.corr_lat_var, width=8, bg="#111413", fg="#eef2ee").pack(
            side=tk.LEFT, padx=8
        )
        ttk.Label(row, text="Менше (−) / Більше (+), м:").pack(side=tk.LEFT)
        self.corr_rng_var = tk.IntVar(value=0)
        tk.Entry(row, textvariable=self.corr_rng_var, width=8, bg="#111413", fg="#eef2ee").pack(
            side=tk.LEFT, padx=8
        )

        btn_row = ttk.Frame(self.tab_adj)
        btn_row.pack(fill=tk.X, pady=8)
        tk.Button(
            btn_row,
            text="Застосувати коректуру",
            bg="#d99b26",
            fg="#111413",
            font=("Segoe UI", 10, "bold"),
            relief=tk.FLAT,
            padx=12,
            command=self._apply_observer_correction,
        ).pack(side=tk.LEFT)
        tk.Button(
            btn_row,
            text="Авто-підставити з БПЛА",
            bg="#212825",
            fg="#eef2ee",
            relief=tk.FLAT,
            padx=10,
            command=self._copy_drone_miss,
        ).pack(side=tk.LEFT, padx=8)

        self.shot_log_text = tk.Text(
            self.tab_adj,
            height=13,
            bg="#151917",
            fg="#eef2ee",
            font=("Consolas", 9),
            relief=tk.FLAT,
            padx=8,
            pady=8,
        )
        self.shot_log_text.pack(fill=tk.BOTH, expand=True, pady=(6, 0))

    def _build_weather_tab(self) -> None:
        ttk.Label(self.tab_weather, text="Навчальна ціль:").pack(anchor="w")
        for t in TRAINING_TARGETS:
            tk.Button(
                self.tab_weather,
                text=t.name,
                bg="#212825",
                fg="#eef2ee",
                anchor="w",
                relief=tk.FLAT,
                padx=8,
                command=lambda tgt=t: self._select_target(tgt),
            ).pack(fill=tk.X, pady=2)

        ttk.Label(self.tab_weather, text="Погодні умови:").pack(anchor="w", pady=(12, 4))
        for w in WEATHER_PRESETS:
            tk.Button(
                self.tab_weather,
                text=f"{w.name} · {w.wind_speed} м/с · {w.temperature_c}°C",
                bg="#212825",
                fg="#eef2ee",
                anchor="w",
                relief=tk.FLAT,
                padx=8,
                command=lambda ws=w: self._select_weather(ws),
            ).pack(fill=tk.X, pady=2)

    def _sync_aim_widgets(self) -> None:
        self._syncing_widgets = True
        try:
            for i, btn in enumerate(self.charge_btns):
                if i == self.settings.charge:
                    btn.configure(bg="#d99b26", fg="#111413")
                else:
                    btn.configure(bg="#212825", fg="#eef2ee")
            self.elev_lbl.configure(
                text=f"Приціл: {format_mils(self.settings.elevation_mils)} тд ({mils_to_deg(self.settings.elevation_mils):.1f}°)"
            )
            self.az_lbl.configure(
                text=f"Напрямок: {format_mils(self.settings.azimuth_mils)} тд ({mils_to_deg(self.settings.azimuth_mils):.1f}°)"
            )
            self.elev_scale.set(self.settings.elevation_mils)
            self.az_scale.set(self.settings.azimuth_mils)
        finally:
            self._syncing_widgets = False

    def _set_charge(self, cid: int) -> None:
        self.settings.charge = cid
        self.scene.set_mortar_settings(self.settings, self.weather)
        self._sync_aim_widgets()
        self._refresh_calc_tab()

    def _set_elevation(self, elev: int) -> None:
        if self._syncing_widgets:
            return
        self.settings.elevation_mils = max(MIN_ELEVATION_MILS, min(MAX_ELEVATION_MILS, elev))
        self.scene.set_mortar_settings(self.settings, self.weather)
        self._sync_aim_widgets()

    def _set_azimuth(self, az: int) -> None:
        if self._syncing_widgets:
            return
        self.settings.azimuth_mils = normalize_mils(az)
        self.scene.set_mortar_settings(self.settings, self.weather)
        self._sync_aim_widgets()

    def _refresh_calc_tab(self) -> None:
        mx, my, mh = world_to_tactical_grid(get_mortar_muzzle_position())
        tx, ty, th = world_to_tactical_grid(self.active_target.position)
        bd = compute_meteo_breakdown(self.active_target, self.weather, self.settings.charge)
        opt = compute_meteo_breakdown(self.active_target, self.weather)

        lines = [
            f"ОГП (міномет): X={mx}  Y={my}  H={mh} м",
            f"Ціль (БПЛА):   X={tx}  Y={ty}  H={th} м",
            "-" * 54,
            f"Топографічна дальність Dт: {bd.topo_range_m} м",
            f"Дирекційний кут αт:        {format_mils(bd.topo_azimuth_mils)} тд",
            f"Перевищення ΔH:            {bd.delta_h:+d} м",
            "-" * 54,
            f"Поправка на температуру ΔDT: {bd.delta_range_temp_m:+d} м ({self.weather.temperature_c}°C)",
            f"Поправка на тиск ΔDP:        {bd.delta_range_pressure_m:+d} м ({self.weather.pressure_mmhg} мм)",
            f"Поправка на вітер ΔDw:       {bd.delta_range_wind_m:+d} м (позд. {bd.range_wind_ms} м/с)",
            f"Поправка на висоту ΔDH:      {bd.delta_range_altitude_m:+d} м",
            f"Боковий вітер:               {bd.crosswind_ms} м/с -> Δα {bd.delta_azimuth_mils:+d} тд",
        ]
        if self.mode.get() == "training":
            lines.extend(
                [
                    "-" * 54,
                    f"Рішення: {CHARGES[opt.recommended_charge].short_name} | "
                    f"Приціл {format_mils(opt.recommended_elevation_mils)} | "
                    f"Напрямок {format_mils(opt.computed_azimuth_mils)}",
                ]
            )
            self.apply_calc_btn.pack(fill=tk.X, pady=(8, 0))
            self.combat_frame.pack_forget()
        else:
            self.apply_calc_btn.pack_forget()
            self.combat_frame.pack(fill=tk.X, pady=(8, 0))

        self.calc_info_text.delete("1.0", tk.END)
        self.calc_info_text.insert("1.0", "\n".join(lines))

    def _apply_optimal_solution(self) -> None:
        opt = compute_meteo_breakdown(self.active_target, self.weather)
        self.settings.charge = opt.recommended_charge
        self.settings.elevation_mils = opt.recommended_elevation_mils
        self.settings.azimuth_mils = opt.computed_azimuth_mils
        self.scene.set_mortar_settings(self.settings, self.weather)
        self._sync_aim_widgets()
        self.nb.select(self.tab_aim)

    def _check_student_calc(self) -> None:
        ev = parse_mils(self.stud_elev.get())
        az = parse_mils(self.stud_az.get())
        if ev is None or az is None:
            messagebox.showwarning("Перевірка", "Введіть значення у форматі 10-45.")
            return
        bd = compute_meteo_breakdown(self.active_target, self.weather, self.settings.charge)
        elev_err = abs(ev - bd.recommended_elevation_mils)
        az_err = abs(az - bd.computed_azimuth_mils)
        if az_err > 3000:
            az_err = 6000 - az_err
        if elev_err <= 12 and az_err <= 8:
            self.settings.elevation_mils = max(MIN_ELEVATION_MILS, min(MAX_ELEVATION_MILS, ev))
            self.settings.azimuth_mils = az
            self.scene.set_mortar_settings(self.settings, self.weather)
            self._sync_aim_widgets()
            messagebox.showinfo("Перевірка", f"Точний розрахунок! Похибка ±{elev_err}/±{az_err} тд.")
        else:
            messagebox.showinfo("Перевірка", "Перевірте поправки на вітер та температуру.")

    def _apply_observer_correction(self) -> None:
        bd = compute_meteo_breakdown(self.active_target, self.weather, self.settings.charge)
        nxt, _ = apply_fire_correction(
            self.settings,
            bd.topo_range_m,
            self.corr_lat_var.get(),
            self.corr_rng_var.get(),
        )
        self.settings = nxt
        self.scene.set_mortar_settings(self.settings, self.weather)
        self._sync_aim_widgets()
        self.corr_lat_var.set(0)
        self.corr_rng_var.set(0)
        self.nb.select(self.tab_aim)

    def _copy_drone_miss(self) -> None:
        if not self.shots:
            return
        last = self.shots[-1]
        self.corr_lat_var.set(-last.observation.lateral_meters)
        self.corr_rng_var.set(-last.observation.range_meters)

    def _select_target(self, target: TargetInfo) -> None:
        self.active_target = target
        self.shots.clear()
        self.scene.clear_craters()
        self.scene.focus_drone_on_target(target)
        self._refresh_calc_tab()
        self._refresh_shot_log()

    def _select_weather(self, weather: WeatherState) -> None:
        self.weather = weather
        self.scene.update_trajectory_preview(self.settings, self.weather)
        self._refresh_calc_tab()

    def _toggle_drone_flir(self) -> None:
        self.scene.set_drone_flir(not self.scene.drone_flir)

    def _toggle_mute(self) -> None:
        self.scene.audio.muted = not self.scene.audio.muted
        self.mute_btn.configure(
            text="Звук: Вимк" if self.scene.audio.muted else "Звук: Увімк"
        )

    def _toggle_traj_preview(self) -> None:
        self.scene.set_trajectory_preview(
            bool(self.traj_var.get()), self.settings, self.weather
        )

    def _set_time_scale(self, scale: float) -> None:
        self.scene.time_scale = float(scale)

    def _on_fire(self) -> None:
        if self.flight_active:
            return
        self.flight_active = True
        self.fire_btn.configure(state=tk.DISABLED, text="У ПОЛЬОТІ...")
        self.scene.fire_shot(
            MortarSettings(
                self.settings.charge,
                self.settings.elevation_mils,
                self.settings.azimuth_mils,
            ),
            self.weather,
        )

    def _on_flight_progress(self, elapsed: float, total: float, alt: int) -> None:
        self.flight_lbl.configure(text=f"Політ: {elapsed:.1f}/{total:.1f} с · H={alt} м")

    def _on_shot_impact(self, traj: TrajectoryResult, fired: MortarSettings) -> None:
        self.flight_active = False
        self.fire_btn.configure(state=tk.NORMAL, text="ВОГОНЬ")
        obs = measure_impact_observation(traj.impact, self.active_target, fired.azimuth_mils)
        self.shots.append(
            ShotRecord(
                shot_number=len(self.shots) + 1,
                settings=fired,
                weather=self.weather,
                impact=traj.impact,
                flight_time=traj.flight_time,
                max_altitude=traj.max_altitude,
                observation=obs,
            )
        )
        lat_txt = f"Вправо {obs.lateral_meters}м" if obs.lateral_meters >= 0 else f"Вліво {abs(obs.lateral_meters)}м"
        rng_txt = f"Переліт {obs.range_meters}м" if obs.range_meters >= 0 else f"Недоліт {abs(obs.range_meters)}м"
        self.flight_lbl.configure(text=f"Розрив: {lat_txt} · {rng_txt} ({obs.radial_distance}м)")
        self._refresh_shot_log()
        if obs.status == "destroyed":
            messagebox.showinfo("Ціль знищено", f"{self.active_target.name} уражено (відхилення {obs.radial_distance} м).")

    def _refresh_shot_log(self) -> None:
        self.shot_log_text.delete("1.0", tk.END)
        for s in reversed(self.shots):
            o = s.observation
            self.shot_log_text.insert(
                tk.END,
                f"#{s.shot_number} {CHARGES[s.settings.charge].short_name} "
                f"Пр:{format_mils(s.settings.elevation_mils)} Напр:{format_mils(s.settings.azimuth_mils)} | "
                f"Л/П:{o.lateral_meters:+d}м Д:{o.range_meters:+d}м -> {o.status.upper()} ({o.radial_distance}м)\n",
            )

    def _open_firing_tables(self) -> None:
        win = tk.Toplevel(self.root)
        win.title("Таблиці стрільби 120-мм міномета")
        win.geometry("560x420")
        win.configure(bg="#191e1c")
        txt = tk.Text(win, bg="#151917", fg="#eef2ee", font=("Consolas", 10), padx=10, pady=10)
        txt.pack(fill=tk.BOTH, expand=True)
        rows = get_firing_table_for_charge(self.settings.charge)
        txt.insert(tk.END, f"Таблиця для {CHARGES[self.settings.charge].name}\n")
        txt.insert(tk.END, "Дальність(м) | Приціл(тд) | Час(с) | Макс.висота(м) | ΔD/0-10\n")
        txt.insert(tk.END, "-" * 62 + "\n")
        for r in rows:
            txt.insert(
                tk.END,
                f"{r.range_meters:<12} | {format_mils(r.elevation_mils):<10} | "
                f"{r.flight_time_sec:<6.1f} | {r.max_ordinate_m:<14} | {r.d_range_per_10_mils}\n",
            )

    def _on_close(self) -> None:
        try:
            self.scene.destroy()
        except Exception:
            pass
        self.root.destroy()

    def run(self) -> None:
        def step() -> None:
            if not self.root.winfo_exists():
                return
            self.scene.taskMgr.step()
            self.root.after(16, step)

        self.root.after(16, step)
        self.root.mainloop()

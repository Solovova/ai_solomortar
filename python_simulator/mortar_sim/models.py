"""Core data models for the 120mm Mortar Simulator (Python port)."""

from dataclasses import dataclass, field
from typing import List, Literal


@dataclass(frozen=True)
class Vec3:
    x: float
    y: float
    z: float


@dataclass(frozen=True)
class ChargeSpec:
    id: int
    name: str
    short_name: str
    muzzle_velocity: float
    min_range: int
    max_range: int


@dataclass
class WeatherState:
    id: str
    name: str
    wind_speed: float  # m/s
    wind_dir_mils: int  # 0..5999 (direction wind blows FROM, clockwise from North)
    temperature_c: float  # °C
    pressure_mmhg: float  # mmHg


@dataclass
class MortarSettings:
    charge: int  # 0..6
    elevation_mils: int  # 750..1417 тд (45°..85°)
    azimuth_mils: int  # 0..5999 тд


@dataclass(frozen=True)
class TargetInfo:
    id: str
    name: str
    kind: Literal["btr", "bunker", "truck", "mortar_pit"]
    description: str
    position: Vec3
    lethal_radius: float
    damage_radius: float


@dataclass(frozen=True)
class BallisticPoint:
    t: float
    x: float
    y: float
    z: float
    vx: float
    vy: float
    vz: float


@dataclass
class TrajectoryResult:
    points: List[BallisticPoint] = field(default_factory=list)
    impact: Vec3 = field(default_factory=lambda: Vec3(0.0, 0.0, 0.0))
    flight_time: float = 0.0
    max_altitude: float = 0.0
    impact_velocity: float = 0.0
    horizontal_range: float = 0.0


@dataclass(frozen=True)
class ObserverObservation:
    lateral_meters: int  # + = Вправо, - = Вліво
    range_meters: int  # + = Переліт, - = Недоліт
    radial_distance: int
    status: Literal["destroyed", "hit", "miss"]


@dataclass
class ShotRecord:
    shot_number: int
    settings: MortarSettings
    weather: WeatherState
    impact: Vec3
    flight_time: float
    max_altitude: float
    observation: ObserverObservation


@dataclass(frozen=True)
class FiringTableRow:
    range_meters: int
    elevation_mils: int
    flight_time_sec: float
    max_ordinate_m: int
    d_range_per_10_mils: int


@dataclass(frozen=True)
class MeteoCorrectionBreakdown:
    topo_range_m: int
    topo_azimuth_mils: int
    delta_h: int
    delta_range_temp_m: int
    delta_range_pressure_m: int
    delta_range_wind_m: int
    delta_range_altitude_m: int
    total_range_correction_m: int
    computed_range_m: int
    crosswind_ms: float
    range_wind_ms: float
    delta_azimuth_mils: int
    computed_azimuth_mils: int
    recommended_charge: int
    recommended_elevation_mils: int

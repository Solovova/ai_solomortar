export type ChargeIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface ChargeSpec {
  id: ChargeIndex;
  name: string;
  shortName: string;
  muzzleVelocity: number; // m/s at standard temp (+15°C)
  minRange: number;
  maxRange: number;
}

export interface WeatherState {
  id: string;
  name: string;
  windSpeed: number; // m/s (0..20)
  windDirMils: number; // 0..5999 (direction wind comes FROM, clockwise from North)
  temperatureC: number; // -25..+40 °C
  pressureMmHg: number; // 710..790 mmHg
}

export interface OrientationSettings {
  mainDirectionMils: number; // Основний напрямок (ОН) стрільби, дирекційний кут 0..5999 тис
  aimPointAngleMils: number; // Кут на Основну Точку Наведення (ОТН), 0..5999 тис
}

export interface MortarSettings {
  charge: ChargeIndex;
  elevationMils: number; // Шкала прицілу (333..1000 тис: зменшується при збільшенні кута, 1000 = 45°, 900 = 51°, 333 = 85°)
  goniometerMils: number; // Кутомір по ОТН (0..5999 тис)
  azimuthMils: number; // Розрахунковий дирекційний кут ствола (0..5999 тис)
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TargetInfo {
  id: string;
  name: string;
  kind: 'btr' | 'bunker' | 'truck' | 'mortar_pit';
  description: string;
  position: Vec3; // World position in meters (x=East, y=Elevation, z=-North)
  lethalRadius: number; // m for full destruction
  damageRadius: number; // m for suppression/hit
}

export interface BallisticPoint {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface TrajectoryResult {
  points: BallisticPoint[];
  impact: Vec3;
  flightTime: number;
  maxAltitude: number;
  impactVelocity: number;
  horizontalRange: number;
}

export interface ObserverObservation {
  lateralMeters: number; // + = Вправо (Right), - = Вліво (Left) relative to firing line
  rangeMeters: number; // + = Переліт (Over), - = Недоліт (Short) relative to target
  radialDistance: number; // Total 2D distance from target center
  status: 'destroyed' | 'hit' | 'miss';
}

export interface ShotRecord {
  shotNumber: number;
  settings: MortarSettings;
  weather: WeatherState;
  impact: Vec3;
  flightTime: number;
  maxAltitude: number;
  observation: ObserverObservation;
}

export interface FiringTableRow {
  rangeMeters: number;
  elevationMils: number;
  flightTimeSec: number;
  maxOrdinateM: number;
  dRangePer10Mils: number; // change in range for +10 mils elevation
}

export interface MeteoCorrectionBreakdown {
  topoRangeM: number;
  topoAzimuthMils: number;
  deltaH: number;
  deltaRangeTempM: number;
  deltaRangePressureM: number;
  deltaRangeWindM: number;
  deltaRangeAltitudeM: number;
  totalRangeCorrectionM: number;
  computedRangeM: number;
  crosswindMs: number;
  rangeWindMs: number;
  deltaAzimuthMils: number;
  computedAzimuthMils: number;
  mainDirectionMils: number;
  aimPointAngleMils: number;
  deflectionFromMainMils: number; // Доворот від ОН (+ Правіше, - Лівіше)
  recommendedGoniometerMils: number; // Кутомір наведення по ОТН
  recommendedCharge: ChargeIndex;
  recommendedElevationMils: number;
}

export type TrainingMode = 'training' | 'combat';

export type CameraPreset = 'firing_pos' | 'sight' | 'follow_shell' | 'target_area';

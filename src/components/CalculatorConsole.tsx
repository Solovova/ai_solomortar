import React, { useMemo, useState } from 'react';
import {
  Calculator,
  ChevronDown,
  ChevronUp,
  Wind,
  Compass,
  Crosshair,
  Flame,
  Sliders,
} from 'lucide-react';
import {
  CHARGES,
  MAX_ELEVATION_MILS,
  MIN_ELEVATION_MILS,
  getMortarMuzzlePosition,
} from '../simulation/ballistics';
import {
  TRAINING_TARGETS,
  WEATHER_PRESETS,
  applyFireCorrection,
  computeMeteoBreakdown,
} from '../simulation/fireControl';
import {
  CameraPreset,
  ChargeIndex,
  MortarSettings,
  OrientationSettings,
  ShotRecord,
  TargetInfo,
  TrainingMode,
  WeatherState,
} from '../simulation/types';
import {
  computeActualOthAzimuthMils,
  formatDeflectionMils,
  formatMils,
  formatSightElev,
  goniometerToWorldAzimuth,
  milsToDeg,
  normalizeMils,
  parseMils,
  parseSightElev,
  sightElevToDeg,
  signedMilsDelta,
  worldToTacticalGrid,
} from '../simulation/units';

type ConsoleTab = 'aim' | 'calc' | 'adjust' | 'weather';

interface CalculatorConsoleProps {
  mode: TrainingMode;
  settings: MortarSettings;
  onSettingsChange: (next: MortarSettings) => void;
  orientation: OrientationSettings;
  onOrientationChange: (next: OrientationSettings) => void;
  onAimPointAngleChange: (nextAimPointAngleMils: number) => void;
  weather: WeatherState;
  onWeatherChange: (next: WeatherState) => void;
  activeTarget: TargetInfo;
  onTargetChange: (next: TargetInfo) => void;
  shots: ShotRecord[];
  onFire: () => void;
  flightState: { active: boolean; elapsed: number; total: number; altM: number };
  timeScale: number;
  onTimeScaleChange: (scale: number) => void;
  cameraPreset: CameraPreset;
  onCameraPresetChange: (preset: CameraPreset) => void;
  trajectoryPreview: boolean;
  onToggleTrajectoryPreview: (val: boolean) => void;
  showAzimuthGrid: boolean;
  onToggleAzimuthGrid: (val: boolean) => void;
  showMainDirection: boolean;
  onToggleMainDirection: (val: boolean) => void;
  showOthDirection: boolean;
  onToggleOthDirection: (val: boolean) => void;
}

export const CalculatorConsole: React.FC<CalculatorConsoleProps> = ({
  mode,
  settings,
  onSettingsChange,
  orientation,
  onOrientationChange,
  onAimPointAngleChange,
  weather,
  onWeatherChange,
  activeTarget,
  onTargetChange,
  shots,
  onFire,
  flightState,
  timeScale,
  onTimeScaleChange,
  cameraPreset,
  onCameraPresetChange,
  trajectoryPreview,
  onToggleTrajectoryPreview,
  showAzimuthGrid,
  onToggleAzimuthGrid,
  showMainDirection,
  onToggleMainDirection,
  showOthDirection,
  onToggleOthDirection,
}) => {
  const [collapsed, setCollapsed] = useState(true);
  const [activeTab, setActiveTab] = useState<ConsoleTab>('aim');

  // Combat mode manual calculator check inputs
  const [studentElevInput, setStudentElevInput] = useState('');
  const [studentGonInput, setStudentGonInput] = useState('');
  const [checkFeedback, setCheckFeedback] = useState<string | null>(null);

  // Editable OH / OTH mils inputs
  const [mainDirInput, setMainDirInput] = useState(() =>
    formatMils(orientation.mainDirectionMils)
  );
  const [aimPointInput, setAimPointInput] = useState(() =>
    formatMils(orientation.aimPointAngleMils)
  );

  React.useEffect(() => {
    setMainDirInput(formatMils(orientation.mainDirectionMils));
  }, [orientation.mainDirectionMils]);

  React.useEffect(() => {
    setAimPointInput(formatMils(orientation.aimPointAngleMils));
  }, [orientation.aimPointAngleMils]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') {
        setCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Observer fire correction inputs (+ = Вправо / Більше, - = Вліво / Менше)
  const [corrLateral, setCorrLateral] = useState<number>(0);
  const [corrRange, setCorrRange] = useState<number>(0);

  const mortarOrigin = useMemo(() => getMortarMuzzlePosition(), []);
  const mortarGrid = useMemo(() => worldToTacticalGrid(mortarOrigin), [mortarOrigin]);
  const targetGrid = useMemo(
    () => worldToTacticalGrid(activeTarget.position),
    [activeTarget.position]
  );

  const breakdown = useMemo(
    () => computeMeteoBreakdown(activeTarget, weather, settings.charge, orientation),
    [activeTarget, weather, settings.charge, orientation]
  );

  const optimalBreakdown = useMemo(
    () => computeMeteoBreakdown(activeTarget, weather, undefined, orientation),
    [activeTarget, weather, orientation]
  );

  const lastShot = shots.length > 0 ? shots[shots.length - 1] : null;
  const currentDeflection = signedMilsDelta(
    settings.azimuthMils,
    orientation.mainDirectionMils
  );
  const actualOthAzimuthMils = computeActualOthAzimuthMils(
    orientation.mainDirectionMils,
    orientation.aimPointAngleMils
  );

  const updateElevation = (nextMils: number) => {
    const clamped = Math.max(
      MIN_ELEVATION_MILS,
      Math.min(MAX_ELEVATION_MILS, Math.round(nextMils))
    );
    onSettingsChange({ ...settings, elevationMils: clamped });
  };

  const updateGoniometer = (nextMils: number) => {
    const goniometerMils = normalizeMils(nextMils);
    onSettingsChange({
      ...settings,
      goniometerMils,
      azimuthMils: goniometerToWorldAzimuth(
        goniometerMils,
        orientation.mainDirectionMils,
        orientation.aimPointAngleMils
      ),
    });
  };

  const updateMainDirection = (nextMils: number) => {
    onOrientationChange({
      ...orientation,
      mainDirectionMils: normalizeMils(nextMils),
    });
  };

  const updateAimPointAngle = (nextMils: number) => {
    onAimPointAngleChange(normalizeMils(nextMils));
  };

  const commitMainDirInput = () => {
    const parsed = parseMils(mainDirInput);
    if (parsed !== null) {
      updateMainDirection(parsed);
    } else {
      setMainDirInput(formatMils(orientation.mainDirectionMils));
    }
  };

  const commitAimPointInput = () => {
    const parsed = parseMils(aimPointInput);
    if (parsed !== null) {
      updateAimPointAngle(parsed);
    } else {
      setAimPointInput(formatMils(orientation.aimPointAngleMils));
    }
  };

  const handleCheckStudentCalc = () => {
    const eVal = parseSightElev(studentElevInput);
    const gVal = parseMils(studentGonInput);
    if (eVal === null || gVal === null) {
      setCheckFeedback('Введіть коректні значення (напр. приціл 750, кутомір 32-45).');
      return;
    }
    const elevErr = Math.abs(eVal - breakdown.recommendedElevationMils);
    let gonErr = Math.abs(gVal - breakdown.recommendedGoniometerMils);
    if (gonErr > 3000) gonErr = 6000 - gonErr;

    if (elevErr <= 12 && gonErr <= 8) {
      setCheckFeedback(
        `Точний розрахунок! Похибка: приціл ±${elevErr} тис, кутомір ±${gonErr} тис. Перенесено на міномет.`
      );
      onSettingsChange({
        charge: settings.charge,
        elevationMils: Math.max(MIN_ELEVATION_MILS, Math.min(MAX_ELEVATION_MILS, eVal)),
        goniometerMils: gVal,
        azimuthMils: goniometerToWorldAzimuth(
          gVal,
          orientation.mainDirectionMils,
          orientation.aimPointAngleMils
        ),
      });
    } else {
      setCheckFeedback(
        `Потрібне уточнення: перевірте доворот від ОН (${formatDeflectionMils(breakdown.deflectionFromMainMils)}), кут на ОТН (${formatMils(orientation.aimPointAngleMils)}) та ΔD (${breakdown.totalRangeCorrectionM >= 0 ? '+' : ''}${breakdown.totalRangeCorrectionM} м).`
      );
    }
  };

  const handleApplyCorrection = () => {
    const res = applyFireCorrection(
      settings,
      breakdown.topoRangeM,
      corrLateral,
      corrRange,
      orientation
    );
    onSettingsChange(res.nextSettings);
    setCorrLateral(0);
    setCorrRange(0);
    setActiveTab('aim');
  };

  const handleCopyFromDrone = () => {
    if (!lastShot) return;
    // Observer saw lateralMeters (+ = fell Right -> move Left = -lateralMeters)
    // and rangeMeters (+ = fell Over -> move Short = -rangeMeters)
    setCorrLateral(-lastShot.observation.lateralMeters);
    setCorrRange(-lastShot.observation.rangeMeters);
  };

  return (
    <aside
      aria-label="Пульт обчислювача та наведення"
      className="fixed bottom-4 left-4 z-20 w-[min(780px,calc(100vw-32px))] pointer-events-auto"
    >
      {/* Collapse / Expand Handle */}
      <div className="flex items-center justify-between mb-1.5 px-1">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          title="Згорнути або розгорнути пульт (клавіша H)"
          className="flex items-center gap-1.5 px-3 py-1 rounded bg-[#171c1a] hover:bg-[#202724] border border-white/15 text-xs font-medium text-[#eef2ee] transition-colors cursor-pointer"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#d99b26]" />
              <span>Розгорнути пульт обчислювача</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#d99b26]" />
              <span>Згорнути пульт</span>
            </>
          )}
        </button>

        {/* Camera Presets */}
        <div className="hidden sm:flex items-center gap-1 bg-[#171c1a] p-0.5 rounded border border-white/15">
          {(
            [
              ['firing_pos', 'Позиція'],
              ['sight', 'Приціл МПМ'],
              ['follow_shell', 'За міною'],
              ['target_area', 'Район цілі'],
            ] as [CameraPreset, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onCameraPresetChange(id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                cameraPreset === id
                  ? 'bg-[#28312c] text-[#d99b26]'
                  : 'text-[#9ea89f] hover:text-[#eef2ee]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!collapsed && (
        <div className="rounded bg-[#171c1a] border border-white/15 shadow-2xl overflow-hidden">
          {/* Navigation Tabs + Primary Fire Strip */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#141816] border-b border-white/10">
            <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
              {(
                [
                  ['aim', 'Наведення', Sliders],
                  ['calc', 'Обчислювач', Calculator],
                  ['adjust', 'Коригування', Crosshair],
                  ['weather', 'Позиція / Метео', Wind],
                ] as const
              ).map(([tabId, label, Icon]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabId}
                  onClick={() => setActiveTab(tabId)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === tabId
                      ? 'bg-[#2a332e] text-[#d99b26]'
                      : 'text-[#a1aba2] hover:text-[#eef2ee]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                  {tabId === 'adjust' && shots.length > 0 && (
                    <span className="font-mono-tabular text-[11px] text-[#eef2ee]/80">
                      ({shots.length})
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {flightState.active && (
                <span className="text-[11px] font-mono-tabular text-[#d99b26] whitespace-nowrap">
                  {flightState.elapsed.toFixed(1)}/{flightState.total.toFixed(1)}с · {flightState.altM}м
                </span>
              )}

              <button
                type="button"
                data-testid="fire-button"
                disabled={flightState.active}
                onClick={onFire}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#dc4a38] hover:bg-[#e85644] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold tracking-wide whitespace-nowrap transition-colors cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>{flightState.active ? 'У ПОЛЬОТІ...' : 'ВОГОНЬ'}</span>
              </button>
            </div>
          </div>

          {/* Tab Panels */}
          <div className="p-3.5 max-h-[290px] overflow-y-auto">
            {activeTab === 'aim' && (
              <div className="space-y-3">
                {/* Charge Selector */}
                <div>
                  <div className="flex items-center justify-between text-xs text-[#a1aba2] mb-1.5">
                    <span>Метальний заряд (120 мм ОФ-843Б)</span>
                    <span className="font-mono-tabular text-[#eef2ee]">
                      {CHARGES[settings.charge].name} · {CHARGES[settings.charge].minRange}–
                      {CHARGES[settings.charge].maxRange} м
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {CHARGES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          onSettingsChange({ ...settings, charge: c.id as ChargeIndex })
                        }
                        className={`py-1.5 text-xs font-mono-tabular rounded border transition-colors ${
                          settings.charge === c.id
                            ? 'bg-[#d99b26] text-[#111413] border-[#d99b26] font-bold'
                            : 'bg-[#212825] text-[#eef2ee] border-white/10 hover:bg-[#2a332e]'
                        }`}
                      >
                        {c.shortName}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Elevation & Goniometer Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Elevation (Приціл: 10-00 = 45°, 09-00 = 51°, 03-33 = 85°) */}
                  <div className="p-2.5 rounded bg-[#131715] border border-white/10">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2.5">
                        {/* Live Elevation Quadrant Arc */}
                        <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
                          <path
                            d="M 6 30 L 30 30 M 6 30 L 6 6"
                            stroke="#4f5b54"
                            strokeWidth="1.2"
                          />
                          <path
                            d="M 22.9 13.1 A 24 24 0 0 0 8.1 6.1"
                            fill="none"
                            stroke="#5ea86b"
                            strokeOpacity="0.45"
                            strokeWidth="1.4"
                            strokeDasharray="2 2"
                          />
                          {(() => {
                            const deg = sightElevToDeg(settings.elevationMils);
                            const rad = (deg * Math.PI) / 180;
                            const x2 = 6 + Math.cos(rad) * 23;
                            const y2 = 30 - Math.sin(rad) * 23;
                            return (
                              <>
                                <line x1="6" y1="30" x2={x2} y2={y2} stroke="#d99b26" strokeWidth="2.2" strokeLinecap="round" />
                                <circle cx="6" cy="30" r="2.2" fill="#eef2ee" />
                              </>
                            );
                          })()}
                        </svg>
                        <div>
                          <label
                            htmlFor="elev-slider"
                            className="block text-xs font-medium text-[#9ea89f]"
                          >
                            Приціл (1000 = 45°)
                          </label>
                          <span className="font-mono-tabular text-[11px] text-[#9ea89f]">
                            Кут {sightElevToDeg(settings.elevationMils).toFixed(1)}°
                          </span>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-base font-bold text-[#d99b26]">
                        {formatSightElev(settings.elevationMils)} тис
                      </span>
                    </div>
                    <input
                      id="elev-slider"
                      type="range"
                      min={MIN_ELEVATION_MILS}
                      max={MAX_ELEVATION_MILS}
                      step={1}
                      value={settings.elevationMils}
                      onChange={(e) => updateElevation(Number(e.target.value))}
                      className="w-full tactical-range mb-2"
                    />
                    <div className="flex items-center justify-between gap-1">
                      {[-25, -5, -1, 1, 5, 25].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => updateElevation(settings.elevationMils + delta)}
                          className="flex-1 py-1 text-[11px] font-mono-tabular rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 cursor-pointer"
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Goniometer (Кутомір по ОТН) */}
                  <div className="p-2.5 rounded bg-[#131715] border border-white/10">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2.5">
                        {/* Live Compass / Azimuth Dial */}
                        <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
                          <circle cx="18" cy="18" r="15" fill="none" stroke="#4f5b54" strokeWidth="1.2" />
                          <line x1="18" y1="2" x2="18" y2="5.5" stroke="#62d47c" strokeWidth="1.5" />
                          {(() => {
                            const ohRad = (milsToDeg(orientation.mainDirectionMils) * Math.PI) / 180;
                            const othRad = (milsToDeg(actualOthAzimuthMils) * Math.PI) / 180;
                            const azRad = (milsToDeg(settings.azimuthMils) * Math.PI) / 180;
                            return (
                              <>
                                <line
                                  x1="18"
                                  y1="18"
                                  x2={18 + Math.sin(ohRad) * 14}
                                  y2={18 - Math.cos(ohRad) * 14}
                                  stroke="#f59e0b"
                                  strokeOpacity="0.6"
                                  strokeWidth="1.3"
                                  strokeDasharray="2 1.5"
                                />
                                <line
                                  x1="18"
                                  y1="18"
                                  x2={18 + Math.sin(othRad) * 13}
                                  y2={18 - Math.cos(othRad) * 13}
                                  stroke="#38e2c4"
                                  strokeOpacity="0.65"
                                  strokeWidth="1.2"
                                />
                                <line
                                  x1="18"
                                  y1="18"
                                  x2={18 + Math.sin(azRad) * 13.5}
                                  y2={18 - Math.cos(azRad) * 13.5}
                                  stroke="#eef2ee"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                />
                                <circle cx="18" cy="18" r="2" fill="#d99b26" />
                              </>
                            );
                          })()}
                        </svg>
                        <div>
                          <label
                            htmlFor="az-slider"
                            className="block text-xs font-medium text-[#9ea89f]"
                          >
                            Кутомір (ОТН {formatMils(orientation.aimPointAngleMils)})
                          </label>
                          <div className="text-[11px] font-mono-tabular text-[#9ea89f]">
                            ОН {formatMils(orientation.mainDirectionMils)} · {formatDeflectionMils(currentDeflection)}
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-mono-tabular text-base font-bold text-[#eef2ee] block leading-tight">
                          {formatMils(settings.goniometerMils)} тис
                        </span>
                        <span className="text-[10px] font-mono-tabular text-[#9ea89f]">
                          α {formatMils(settings.azimuthMils)} ({milsToDeg(settings.azimuthMils).toFixed(0)}°)
                        </span>
                      </div>
                    </div>
                    <input
                      id="az-slider"
                      type="range"
                      min={0}
                      max={5999}
                      step={1}
                      value={settings.goniometerMils}
                      onChange={(e) => updateGoniometer(Number(e.target.value))}
                      className="w-full tactical-range mb-2"
                    />
                    <div className="flex items-center justify-between gap-1">
                      {[-50, -10, -1, 1, 10, 50].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => updateGoniometer(settings.goniometerMils + delta)}
                          className="flex-1 py-1 text-[11px] font-mono-tabular rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 cursor-pointer"
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Speed & Trajectory Preview Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                  <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
                    <label htmlFor="time-scale-slider" className="text-[#a1aba2] whitespace-nowrap">
                      Прискорення часу польоту:
                    </label>
                    <input
                      id="time-scale-slider"
                      type="range"
                      min={0.1}
                      max={10}
                      step={0.1}
                      value={timeScale}
                      onChange={(e) => onTimeScaleChange(Number(e.target.value))}
                      className="w-36 sm:w-44 tactical-range"
                    />
                    <span className="font-mono-tabular font-semibold text-[#d99b26] min-w-[3.2rem] text-right">
                      {timeScale.toFixed(1)}x
                    </span>
                  </div>

                  {mode === 'training' && (
                    <label className="flex items-center gap-2 cursor-pointer text-[#eef2ee]">
                      <input
                        type="checkbox"
                        checked={trajectoryPreview}
                        onChange={(e) => onToggleTrajectoryPreview(e.target.checked)}
                        className="accent-[#d99b26]"
                      />
                      <span>Показати 3D траєкторію (підказка)</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'calc' && (
              <div className="space-y-2.5 text-xs">
                {/* Coordinates Header */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="text-[#a1aba2]">Вогнева позиція (ОГП · MGRS)</div>
                    <div className="font-mono-tabular text-[#eef2ee] font-semibold mt-0.5">
                      {mortarGrid.mgrs} · H: {mortarGrid.altH} м
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="text-[#a1aba2]">Ціль (розвіддані БПЛА · MGRS)</div>
                    <div className="font-mono-tabular text-[#d99b26] font-semibold mt-0.5">
                      {targetGrid.mgrs} · H: {targetGrid.altH} м
                    </div>
                  </div>
                </div>

                {/* Orientation Settings (ОН & ОТН) Quick Bar */}
                <div className="p-2 rounded bg-[#151917] border border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="calc-oh" className="text-[#a1aba2] whitespace-nowrap">
                      ОН (дир. кут):
                    </label>
                    <input
                      id="calc-oh"
                      type="text"
                      value={mainDirInput}
                      onChange={(e) => setMainDirInput(e.target.value)}
                      onBlur={commitMainDirInput}
                      onKeyDown={(e) => e.key === 'Enter' && commitMainDirInput()}
                      className="w-18 px-2 py-1 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                    />
                    <button
                      type="button"
                      onClick={() => updateMainDirection(breakdown.topoAzimuthMils)}
                      className="px-2 py-1 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] text-[#eef2ee] border border-white/10"
                      title="Виставити Основний Напрямок на поточну ціль"
                    >
                      На ціль
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label htmlFor="calc-oth" className="text-[#a1aba2] whitespace-nowrap">
                      Кутомір на ОТН:
                    </label>
                    <input
                      id="calc-oth"
                      type="text"
                      value={aimPointInput}
                      onChange={(e) => setAimPointInput(e.target.value)}
                      onBlur={commitAimPointInput}
                      onKeyDown={(e) => e.key === 'Enter' && commitAimPointInput()}
                      className="w-18 px-2 py-1 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                    />
                    <button
                      type="button"
                      onClick={() => updateAimPointAngle(3000)}
                      className="px-2 py-1 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] text-[#eef2ee] border border-white/10"
                      title="Скинути кутомір на ОТН на 30-00 (протилежно стволу)"
                    >
                      30-00
                    </button>
                  </div>

                  <span className="font-mono-tabular text-[11px] text-[#38e2c4]">
                    ОТН α: {formatMils(actualOthAzimuthMils)} ({milsToDeg(actualOthAzimuthMils).toFixed(0)}°)
                  </span>
                </div>

                {/* Topographic + Meteo + Orientation Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tabular">
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="font-sans text-[11px] text-[#a1aba2]">Топогр. дальність</div>
                    <div className="text-sm font-bold text-[#eef2ee] mt-0.5">
                      {breakdown.topoRangeM} м
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="font-sans text-[11px] text-[#a1aba2]">Дир. кут стрільби α</div>
                    <div className="text-sm font-bold text-[#eef2ee] mt-0.5">
                      {formatMils(breakdown.computedAzimuthMils)} тис
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="font-sans text-[11px] text-[#a1aba2]">Доворот від ОН</div>
                    <div className="text-sm font-bold text-[#d99b26] mt-0.5">
                      {formatDeflectionMils(breakdown.deflectionFromMainMils)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#151917] border border-white/10">
                    <div className="font-sans text-[11px] text-[#a1aba2]">Поправка ΔD (метео)</div>
                    <div className="text-sm font-bold text-[#eef2ee] mt-0.5">
                      {breakdown.totalRangeCorrectionM >= 0 ? '+' : ''}
                      {breakdown.totalRangeCorrectionM} м
                    </div>
                  </div>
                </div>

                {/* Detailed Weather Formula Components */}
                <div className="p-2 rounded bg-[#151917] border border-white/10 text-[11px] text-[#a1aba2] flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular">
                  <span>Топо α: {formatMils(breakdown.topoAzimuthMils)}</span>
                  <span>
                    Вітер Δα: {breakdown.deltaAzimuthMils >= 0 ? '+' : ''}
                    {breakdown.deltaAzimuthMils} тис
                  </span>
                  <span>
                    ΔD<sub>T</sub>: {breakdown.deltaRangeTempM >= 0 ? '+' : ''}
                    {breakdown.deltaRangeTempM} м
                  </span>
                  <span>
                    ΔD<sub>P</sub>: {breakdown.deltaRangePressureM >= 0 ? '+' : ''}
                    {breakdown.deltaRangePressureM} м
                  </span>
                  <span>
                    ΔD<sub>w</sub>: {breakdown.deltaRangeWindM >= 0 ? '+' : ''}
                    {breakdown.deltaRangeWindM} м
                  </span>
                  <span>
                    ΔD<sub>H</sub>: {breakdown.deltaRangeAltitudeM >= 0 ? '+' : ''}
                    {breakdown.deltaRangeAltitudeM} м (ΔH {breakdown.deltaH} м)
                  </span>
                </div>

                {mode === 'training' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded bg-[#212825] border border-[#d99b26]/30">
                    <div>
                      <div className="text-[#a1aba2]">
                        Розрахункові установки (Кутомір = Кутомір на ОТН {formatMils(orientation.aimPointAngleMils)} + Доворот)
                      </div>
                      <div className="font-mono-tabular text-sm font-bold text-[#eef2ee] mt-0.5">
                        {CHARGES[optimalBreakdown.recommendedCharge].shortName} · Приціл{' '}
                        <span className="text-[#d99b26]">
                          {formatSightElev(optimalBreakdown.recommendedElevationMils)}
                        </span>{' '}
                        · Кутомір{' '}
                        <span className="text-[#d99b26]">
                          {formatMils(optimalBreakdown.recommendedGoniometerMils)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="apply-calc-btn"
                      onClick={() => {
                        onSettingsChange({
                          charge: optimalBreakdown.recommendedCharge,
                          elevationMils: optimalBreakdown.recommendedElevationMils,
                          goniometerMils: optimalBreakdown.recommendedGoniometerMils,
                          azimuthMils: optimalBreakdown.computedAzimuthMils,
                        });
                        setActiveTab('aim');
                      }}
                      className="px-3.5 py-1.5 rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] font-bold transition-colors"
                    >
                      Перенести на міномет
                    </button>
                  </div>
                ) : (
                  <div className="p-2.5 rounded bg-[#151917] border border-white/10 space-y-2">
                    <div className="text-[#eef2ee] font-medium">
                      Контрольна перевірка обчислювача (для поточного{' '}
                      {CHARGES[settings.charge].shortName}, ОН {formatMils(orientation.mainDirectionMils)}, кутомір на ОТН{' '}
                      {formatMils(orientation.aimPointAngleMils)}):
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label
                          htmlFor="student-elev"
                          className="block text-[11px] text-[#a1aba2] mb-1"
                        >
                          Приціл (1000=45°)
                        </label>
                        <input
                          id="student-elev"
                          type="text"
                          placeholder="напр. 750"
                          value={studentElevInput}
                          onChange={(e) => setStudentElevInput(e.target.value)}
                          className="w-28 px-2.5 py-1.5 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="student-az"
                          className="block text-[11px] text-[#a1aba2] mb-1"
                        >
                          Кутомір по ОТН (тис)
                        </label>
                        <input
                          id="student-az"
                          type="text"
                          placeholder="напр. 32-45"
                          value={studentGonInput}
                          onChange={(e) => setStudentGonInput(e.target.value)}
                          className="w-28 px-2.5 py-1.5 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCheckStudentCalc}
                        className="px-3.5 py-1.5 rounded bg-[#2a332e] hover:bg-[#344039] text-[#d99b26] border border-[#d99b26]/40 font-semibold"
                      >
                        Перевірити і навести
                      </button>
                    </div>
                    {checkFeedback && (
                      <div className="text-xs text-[#eef2ee] pt-1">{checkFeedback}</div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'adjust' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Lateral Correction */}
                  <div className="p-2.5 rounded bg-[#151917] border border-white/10">
                    <label
                      htmlFor="corr-lat"
                      className="block text-[#a1aba2] mb-1"
                    >
                      Коректура по напрямку (м): Вліво (−) / Вправо (+)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="corr-lat"
                        type="number"
                        step={5}
                        value={corrLateral}
                        onChange={(e) => setCorrLateral(Number(e.target.value))}
                        className="w-24 px-2.5 py-1 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                      />
                      <span className="font-mono-tabular text-[#d99b26]">
                        {corrLateral === 0
                          ? '0 м'
                          : corrLateral > 0
                          ? `Вправо ${corrLateral} м`
                          : `Вліво ${Math.abs(corrLateral)} м`}
                      </span>
                    </div>
                  </div>

                  {/* Range Correction */}
                  <div className="p-2.5 rounded bg-[#151917] border border-white/10">
                    <label
                      htmlFor="corr-rng"
                      className="block text-[#a1aba2] mb-1"
                    >
                      Коректура по дальності (м): Менше (−) / Більше (+)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="corr-rng"
                        type="number"
                        step={5}
                        value={corrRange}
                        onChange={(e) => setCorrRange(Number(e.target.value))}
                        className="w-24 px-2.5 py-1 rounded bg-[#111413] border border-white/15 font-mono-tabular text-[#eef2ee]"
                      />
                      <span className="font-mono-tabular text-[#d99b26]">
                        {corrRange === 0
                          ? '0 м'
                          : corrRange > 0
                          ? `Більше ${corrRange} м`
                          : `Менше ${Math.abs(corrRange)} м`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="apply-correction-btn"
                      onClick={handleApplyCorrection}
                      className="px-3.5 py-1.5 rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] font-bold transition-colors"
                    >
                      Застосувати коректуру
                    </button>
                    {lastShot && mode === 'training' && (
                      <button
                        type="button"
                        onClick={handleCopyFromDrone}
                        className="px-3 py-1.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10"
                      >
                        Авто-підставити з БПЛА
                      </button>
                    )}
                  </div>

                  {lastShot && (
                    <span className="font-mono-tabular text-[#a1aba2]">
                      Останній розрив: {lastShot.observation.radialDistance} м від цілі
                    </span>
                  )}
                </div>

                {/* Shot Log */}
                {shots.length > 0 && (
                  <div className="border-t border-white/10 pt-2">
                    <table className="w-full text-left border-collapse text-[11px] font-mono-tabular">
                      <thead>
                        <tr className="text-[#a1aba2] border-b border-white/10 font-sans">
                          <th className="py-1 pr-2">№</th>
                          <th className="py-1 pr-2">Заряд</th>
                          <th className="py-1 pr-2">Приціл</th>
                          <th className="py-1 pr-2">Кутомір (α)</th>
                          <th className="py-1 pr-2">Відхилення (БПЛА)</th>
                          <th className="py-1 text-right">Результат</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {shots
                          .slice()
                          .reverse()
                          .map((s) => (
                            <tr key={s.shotNumber}>
                              <td className="py-1 pr-2 text-[#a1aba2]">{s.shotNumber}</td>
                              <td className="py-1 pr-2">{CHARGES[s.settings.charge].shortName}</td>
                              <td className="py-1 pr-2 text-[#d99b26]">
                                {formatSightElev(s.settings.elevationMils)}
                              </td>
                              <td className="py-1 pr-2">
                                {formatMils(s.settings.goniometerMils)} ({formatMils(s.settings.azimuthMils)})
                              </td>
                              <td className="py-1 pr-2">
                                {s.observation.lateralMeters >= 0
                                  ? `Пр ${s.observation.lateralMeters}м`
                                  : `Лв ${Math.abs(s.observation.lateralMeters)}м`}{' '}
                                ·{' '}
                                {s.observation.rangeMeters >= 0
                                  ? `Пер ${s.observation.rangeMeters}м`
                                  : `Нед ${Math.abs(s.observation.rangeMeters)}м`}
                              </td>
                              <td
                                className={`py-1 text-right font-sans font-semibold ${
                                  s.observation.status === 'destroyed'
                                    ? 'text-[#5ea86b]'
                                    : s.observation.status === 'hit'
                                    ? 'text-[#d99b26]'
                                    : 'text-[#dc4a38]'
                                }`}
                              >
                                {s.observation.status === 'destroyed'
                                  ? 'Знищено'
                                  : s.observation.status === 'hit'
                                  ? 'Уражено'
                                  : `Промах (${s.observation.radialDistance}м)`}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'weather' && (
              <div className="space-y-3 text-xs">
                {/* Firing Position Orientation Settings (ОН & ОТН) */}
                <div className="p-2.5 rounded bg-[#151917] border border-white/10 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[#a1aba2]">
                    <span className="font-medium text-[#eef2ee]">
                      Орієнтування позиції: Основний Напрямок (ОН) та Кутомір на ОТН
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#38e2c4]">
                      Фактичний напрямок на ОТН: {formatMils(actualOthAzimuthMils)} тис (
                      {milsToDeg(actualOthAzimuthMils).toFixed(0)}°)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#a1aba2] mb-1">
                        <label htmlFor="ori-oh-slider">Основний Напрямок (ОН, дир. кут)</label>
                        <span className="font-mono-tabular text-[#eef2ee] font-semibold">
                          {formatMils(orientation.mainDirectionMils)} тис (
                          {milsToDeg(orientation.mainDirectionMils).toFixed(0)}°)
                        </span>
                      </div>
                      <input
                        id="ori-oh-slider"
                        type="range"
                        min={0}
                        max={5950}
                        step={50}
                        value={orientation.mainDirectionMils}
                        onChange={(e) => updateMainDirection(Number(e.target.value))}
                        className="w-full tactical-range mb-1.5"
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateMainDirection(0)}
                          className="px-2 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          00-00 (Пн)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateMainDirection(breakdown.topoAzimuthMils)}
                          className="px-2 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          На ціль ({formatMils(breakdown.topoAzimuthMils)})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMainDirection(orientation.mainDirectionMils - 50)
                          }
                          className="px-1.5 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] font-mono-tabular text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          −0-50
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMainDirection(orientation.mainDirectionMils + 50)
                          }
                          className="px-1.5 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] font-mono-tabular text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          +0-50
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#a1aba2] mb-1">
                        <label htmlFor="ori-oth-slider">
                          Кутомір на ОТН (відмітка по прицілу МПМ)
                        </label>
                        <span className="font-mono-tabular text-[#eef2ee] font-semibold">
                          {formatMils(orientation.aimPointAngleMils)} тис
                        </span>
                      </div>
                      <input
                        id="ori-oth-slider"
                        type="range"
                        min={0}
                        max={5950}
                        step={50}
                        value={orientation.aimPointAngleMils}
                        onChange={(e) => updateAimPointAngle(Number(e.target.value))}
                        className="w-full tactical-range mb-1.5"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateAimPointAngle(3000)}
                          className="px-2 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          30-00 (Назад)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAimPointAngle(0)}
                          className="px-2 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          00-00 (Прямо)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAimPointAngle(4500)}
                          className="px-2 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          45-00
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateAimPointAngle(orientation.aimPointAngleMils - 50)
                          }
                          className="px-1.5 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] font-mono-tabular text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          −0-50
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateAimPointAngle(orientation.aimPointAngleMils + 50)
                          }
                          className="px-1.5 py-0.5 rounded bg-[#212825] hover:bg-[#2a332e] font-mono-tabular text-[11px] border border-white/10 text-[#eef2ee]"
                        >
                          +0-50
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Target Selector */}
                <div>
                  <div className="text-[#a1aba2] mb-1.5">Навчальна ціль:</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {TRAINING_TARGETS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onTargetChange(t)}
                        className={`px-2.5 py-1.5 text-left rounded border transition-colors ${
                          activeTarget.id === t.id
                            ? 'bg-[#2a332e] border-[#d99b26] text-[#eef2ee]'
                            : 'bg-[#151917] border-white/10 text-[#a1aba2] hover:text-[#eef2ee]'
                        }`}
                      >
                        <div className="font-semibold truncate">{t.name.split('—')[0]}</div>
                        <div className="text-[11px] truncate opacity-80">
                          {t.name.split('—')[1]?.trim()}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Weather Presets */}
                <div>
                  <div className="text-[#a1aba2] mb-1.5">Метеорологічні умови:</div>
                  <div className="flex flex-wrap gap-1.5 mb-2.5">
                    {WEATHER_PRESETS.map((wp) => (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() => onWeatherChange(wp)}
                        className={`px-2.5 py-1 rounded border transition-colors ${
                          weather.id === wp.id
                            ? 'bg-[#d99b26] text-[#111413] border-[#d99b26] font-semibold'
                            : 'bg-[#212825] text-[#eef2ee] border-white/10 hover:bg-[#2a332e]'
                        }`}
                      >
                        {wp.name}
                      </button>
                    ))}
                  </div>

                  {/* Live Weather Sliders */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-2.5 rounded bg-[#151917] border border-white/10">
                    <div>
                      <label htmlFor="w-speed" className="block text-[11px] text-[#a1aba2]">
                        Вітер: <span className="font-mono-tabular text-[#eef2ee]">{weather.windSpeed} м/с</span>
                      </label>
                      <input
                        id="w-speed"
                        type="range"
                        min={0}
                        max={20}
                        step={1}
                        value={weather.windSpeed}
                        onChange={(e) =>
                          onWeatherChange({
                            ...weather,
                            id: 'custom',
                            name: 'Користувацькі',
                            windSpeed: Number(e.target.value),
                          })
                        }
                        className="w-full tactical-range mt-1"
                      />
                    </div>

                    <div>
                      <label htmlFor="w-dir" className="flex items-center gap-1 text-[11px] text-[#a1aba2]">
                        <Compass className="w-3 h-3" />
                        Звідки: <span className="font-mono-tabular text-[#eef2ee]">{formatMils(weather.windDirMils)}</span>
                      </label>
                      <input
                        id="w-dir"
                        type="range"
                        min={0}
                        max={5900}
                        step={100}
                        value={weather.windDirMils}
                        onChange={(e) =>
                          onWeatherChange({
                            ...weather,
                            id: 'custom',
                            name: 'Користувацькі',
                            windDirMils: Number(e.target.value),
                          })
                        }
                        className="w-full tactical-range mt-1"
                      />
                    </div>

                    <div>
                      <label htmlFor="w-temp" className="block text-[11px] text-[#a1aba2]">
                        Температура: <span className="font-mono-tabular text-[#eef2ee]">{weather.temperatureC}°C</span>
                      </label>
                      <input
                        id="w-temp"
                        type="range"
                        min={-25}
                        max={40}
                        step={1}
                        value={weather.temperatureC}
                        onChange={(e) =>
                          onWeatherChange({
                            ...weather,
                            id: 'custom',
                            name: 'Користувацькі',
                            temperatureC: Number(e.target.value),
                          })
                        }
                        className="w-full tactical-range mt-1"
                      />
                    </div>

                    <div>
                      <label htmlFor="w-press" className="block text-[11px] text-[#a1aba2]">
                        Тиск: <span className="font-mono-tabular text-[#eef2ee]">{weather.pressureMmHg} мм</span>
                      </label>
                      <input
                        id="w-press"
                        type="range"
                        min={710}
                        max={790}
                        step={2}
                        value={weather.pressureMmHg}
                        onChange={(e) =>
                          onWeatherChange({
                            ...weather,
                            id: 'custom',
                            name: 'Користувацькі',
                            pressureMmHg: Number(e.target.value),
                          })
                        }
                        className="w-full tactical-range mt-1"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Persistent Terrain Visualization Options Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#151917] border-t border-white/10 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
              <label className="flex items-center gap-1.5 cursor-pointer text-[#eef2ee] select-none">
                <input
                  type="checkbox"
                  checked={showAzimuthGrid}
                  onChange={(e) => onToggleAzimuthGrid(e.target.checked)}
                  className="accent-[#62d47c]"
                />
                <span>Сітка дир. кутів (5°)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[#eef2ee] select-none">
                <input
                  type="checkbox"
                  checked={showMainDirection}
                  onChange={(e) => onToggleMainDirection(e.target.checked)}
                  className="accent-[#f59e0b]"
                />
                <span>
                  Основний Напрямок ({formatMils(orientation.mainDirectionMils)} ·{' '}
                  {milsToDeg(orientation.mainDirectionMils).toFixed(0)}°)
                </span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[#eef2ee] select-none">
                <input
                  type="checkbox"
                  checked={showOthDirection}
                  onChange={(e) => onToggleOthDirection(e.target.checked)}
                  className="accent-[#38e2c4]"
                />
                <span>
                  Фактичний напрямок на ОТН ({formatMils(actualOthAzimuthMils)} ·{' '}
                  {milsToDeg(actualOthAzimuthMils).toFixed(0)}°)
                </span>
              </label>
            </div>
            <span className="font-mono-tabular text-[#a1aba2]">
              Ствол α {formatMils(settings.azimuthMils)} ({milsToDeg(settings.azimuthMils).toFixed(0)}°)
            </span>
          </div>
        </div>
      )}
    </aside>
  );
};

import { useCallback, useEffect, useRef, useState } from 'react';
import { BriefingOverlay } from './components/BriefingOverlay';
import { CalculatorConsole } from './components/CalculatorConsole';
import { DroneWindow } from './components/DroneWindow';
import { FiringTableModal } from './components/FiringTableModal';
import { TopBar } from './components/TopBar';
import { mortarAudio } from './engine/audio';
import { DroneVisionMode, MortarSceneManager } from './engine/MortarSceneManager';
import {
  DEFAULT_ORIENTATION,
  TRAINING_TARGETS,
  WEATHER_PRESETS,
  applyAimPointGoniometerChange,
  measureImpactObservation,
} from './simulation/fireControl';
import {
  CameraPreset,
  ChargeIndex,
  MortarSettings,
  OrientationSettings,
  ShotRecord,
  TargetInfo,
  TrainingMode,
  TrajectoryResult,
  WeatherState,
} from './simulation/types';
import { goniometerToWorldAzimuth } from './simulation/units';

type GamePhase = 'title' | 'playing' | 'gameover';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const droneViewportRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<MortarSceneManager | null>(null);

  const [phase, setPhase] = useState<GamePhase>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'playing';
    }
    return 'title';
  });

  const [mode, setMode] = useState<TrainingMode>('training');
  const [activeTarget, setActiveTarget] = useState<TargetInfo>(TRAINING_TARGETS[0]);
  const [weather, setWeather] = useState<WeatherState>(WEATHER_PRESETS[1]); // Start with active crosswind for authentic ballistic training
  const [orientation, setOrientation] = useState<OrientationSettings>(DEFAULT_ORIENTATION);
  const [settings, setSettings] = useState<MortarSettings>({
    charge: 2,
    elevationMils: 700, // 07-00 = 63.0° (10-00 = 45°, 09-00 = 51°)
    goniometerMils: 3245, // ОТН 30-00 + Пр 02-45 -> дир. кут 02-45
    azimuthMils: goniometerToWorldAzimuth(
      3245,
      DEFAULT_ORIENTATION.mainDirectionMils,
      DEFAULT_ORIENTATION.aimPointAngleMils
    ),
  });

  const [shots, setShots] = useState<ShotRecord[]>([]);
  const [flightState, setFlightState] = useState({
    active: false,
    elapsed: 0,
    total: 0,
    altM: 0,
  });
  const [timeScale, setTimeScale] = useState(2);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('firing_pos');
  const [trajectoryPreview, setTrajectoryPreview] = useState(false);
  const [showAzimuthGrid, setShowAzimuthGrid] = useState(false);
  const [showMainDirection, setShowMainDirection] = useState(false);
  const [showOthDirection, setShowOthDirection] = useState(false);

  const [droneVisible, setDroneVisible] = useState(false);
  const [droneVisionMode, setDroneVisionMode] = useState<DroneVisionMode>('eo');
  const [droneZoom, setDroneZoom] = useState<1 | 2 | 4>(1);
  const [tablesOpen, setTablesOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  // Refs so Three.js callbacks always read latest state without re-creating renderer
  const activeTargetRef = useRef(activeTarget);
  const weatherRef = useRef(weather);
  const orientationRef = useRef(orientation);
  activeTargetRef.current = activeTarget;
  weatherRef.current = weather;
  orientationRef.current = orientation;

  // Sync body dataset.state & title screen live camera orbit
  useEffect(() => {
    document.body.dataset.state = phase;
    sceneRef.current?.setTitleOrbit(phase === 'title');
  }, [phase]);

  // Unlock Web Audio cleanly on first gesture & handle Title start (Enter / Space)
  useEffect(() => {
    const unlockOnce = () => {
      mortarAudio.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
    if (phase !== 'title') {
      return () => window.removeEventListener('pointerdown', unlockOnce);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      mortarAudio.unlock();
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setPhase('playing');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [phase]);

  // Mount Three.js scene once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const manager = new MortarSceneManager(el, TRAINING_TARGETS, TRAINING_TARGETS[0], {
      onFlightProgress: (elapsed, total, altM) => {
        setFlightState({ active: true, elapsed, total, altM });
      },
      onShotImpact: (trajectory: TrajectoryResult, firedSettings: MortarSettings) => {
        const target = activeTargetRef.current;
        const obs = measureImpactObservation(
          trajectory.impact,
          target,
          firedSettings.azimuthMils
        );

        setFlightState({ active: false, elapsed: 0, total: 0, altM: 0 });
        setShots((prev) => [
          ...prev,
          {
            shotNumber: prev.length + 1,
            settings: firedSettings,
            weather: weatherRef.current,
            impact: trajectory.impact,
            flightTime: trajectory.flightTime,
            maxAltitude: trajectory.maxAltitude,
            observation: obs,
          },
        ]);

        if (obs.status === 'hit' || obs.status === 'destroyed') {
          manager.markTargetDamaged(target.position);
        }

        if (obs.status === 'destroyed') {
          window.setTimeout(() => {
            setPhase('gameover');
          }, 900);
        }
      },
    });

    sceneRef.current = manager;
    manager.setTitleOrbit(phase === 'title');
    manager.setOrientation(orientation);
    manager.setMortarSettings(settings, weather);
    manager.setTimeScale(timeScale);
    manager.setDroneVisible(droneVisible);
    if (droneViewportRef.current) {
      manager.attachDroneViewport(droneViewportRef.current);
    }

    return () => {
      manager.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-attach drone viewport whenever visibility changes
  useEffect(() => {
    const mgr = sceneRef.current;
    if (!mgr) return;
    mgr.setDroneVisible(droneVisible);
    if (droneVisible && droneViewportRef.current) {
      mgr.attachDroneViewport(droneViewportRef.current);
    }
  }, [droneVisible]);

  const handleSettingsChange = useCallback(
    (next: MortarSettings) => {
      const ori = orientationRef.current;
      const resolved: MortarSettings = {
        ...next,
        azimuthMils: goniometerToWorldAzimuth(
          next.goniometerMils,
          ori.mainDirectionMils,
          ori.aimPointAngleMils
        ),
      };
      setSettings(resolved);
      mortarAudio.playDialClick(0.95 + Math.random() * 0.1);
      sceneRef.current?.setMortarSettings(resolved, weatherRef.current);
    },
    []
  );

  const handleOrientationChange = useCallback(
    (nextOrientation: OrientationSettings) => {
      setOrientation(nextOrientation);
      orientationRef.current = nextOrientation;
      sceneRef.current?.setOrientation(nextOrientation);
      setSettings((prev) => {
        const resolved: MortarSettings = {
          ...prev,
          azimuthMils: goniometerToWorldAzimuth(
            prev.goniometerMils,
            nextOrientation.mainDirectionMils,
            nextOrientation.aimPointAngleMils
          ),
        };
        sceneRef.current?.setMortarSettings(resolved, weatherRef.current);
        return resolved;
      });
    },
    []
  );

  const handleAimPointAngleChange = useCallback((nextAimPointAngleMils: number) => {
    const prevOri = orientationRef.current;
    setSettings((prevSettings) => {
      const { nextOrientation, nextSettings } = applyAimPointGoniometerChange(
        prevOri,
        prevSettings,
        nextAimPointAngleMils
      );
      setOrientation(nextOrientation);
      orientationRef.current = nextOrientation;
      sceneRef.current?.setOrientation(nextOrientation);
      sceneRef.current?.setMortarSettings(nextSettings, weatherRef.current);
      mortarAudio.playDialClick(0.95 + Math.random() * 0.1);
      return nextSettings;
    });
  }, []);

  const handleWeatherChange = useCallback(
    (next: WeatherState) => {
      setWeather(next);
      sceneRef.current?.updateTrajectoryPreview(settings, next);
    },
    [settings]
  );

  const handleTargetChange = useCallback((next: TargetInfo) => {
    setActiveTarget(next);
    setShots([]);
    setPhase('playing');
    sceneRef.current?.clearCraters();
    sceneRef.current?.focusDroneOnTarget(next);
  }, []);

  const handleFire = useCallback(() => {
    if (flightState.active || !sceneRef.current) return;
    mortarAudio.unlock();
    setFlightState({ active: true, elapsed: 0, total: 10, altM: 0 });
    sceneRef.current.fireShot(settings, weather);
  }, [flightState.active, settings, weather]);

  const handleResetMission = useCallback(() => {
    setShots([]);
    setFlightState({ active: false, elapsed: 0, total: 0, altM: 0 });
    sceneRef.current?.clearCraters();
    sceneRef.current?.focusDroneOnTarget(activeTarget);
    if (phase === 'gameover') setPhase('playing');
  }, [activeTarget, phase]);

  const handleNextMission = useCallback(() => {
    const idx = TRAINING_TARGETS.findIndex((t) => t.id === activeTarget.id);
    const nextTarget = TRAINING_TARGETS[(idx + 1) % TRAINING_TARGETS.length];
    const nextWeather = WEATHER_PRESETS[(idx + 2) % WEATHER_PRESETS.length];
    setActiveTarget(nextTarget);
    setWeather(nextWeather);
    setShots([]);
    setPhase('playing');
    sceneRef.current?.clearCraters();
    sceneRef.current?.focusDroneOnTarget(nextTarget);
    sceneRef.current?.updateTrajectoryPreview(settings, nextWeather);
  }, [activeTarget.id, settings]);

  const lastShot = shots.length > 0 ? shots[shots.length - 1] : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#111413]">
      {/* Isolated WebGL Canvas Mount */}
      <div
        ref={mountRef}
        data-testid="main-3d-viewport"
        className="fixed inset-0 z-0 w-full h-full"
      />

      {/* Top Navigation & Mission Bar (hidden on Title screen so 3D view is uncluttered) */}
      {phase !== 'title' && (
        <TopBar
          mode={mode}
          onModeChange={(m) => {
            setMode(m);
            if (m === 'combat' && trajectoryPreview) {
              setTrajectoryPreview(false);
              sceneRef.current?.setTrajectoryPreview(false, settings, weather);
            }
          }}
          weather={weather}
          activeTarget={activeTarget}
          muted={muted}
          onToggleMute={() => {
            const next = !muted;
            setMuted(next);
            mortarAudio.muted = next;
          }}
          onOpenTables={() => setTablesOpen(true)}
          onResetMission={handleResetMission}
        />
      )}

      {/* Separate UAV Drone Video Window */}
      {phase === 'playing' && (
        <DroneWindow
          visible={droneVisible}
          onToggleVisible={setDroneVisible}
          viewportRef={droneViewportRef}
          visionMode={droneVisionMode}
          onVisionModeChange={(vm) => {
            setDroneVisionMode(vm);
            sceneRef.current?.setDroneVisionMode(vm);
          }}
          zoom={droneZoom}
          onZoomChange={(z) => {
            setDroneZoom(z);
            sceneRef.current?.setDroneZoom(z);
          }}
          activeTarget={activeTarget}
          lastShot={lastShot}
          onFocusTarget={() => sceneRef.current?.focusDroneOnTarget(activeTarget)}
          onFocusImpact={() => {
            if (lastShot) sceneRef.current?.focusDroneOnImpact(lastShot.impact);
          }}
          flightActive={flightState.active}
        />
      )}

      {/* Collapsible Fire Direction Calculator & Aiming Console */}
      {phase === 'playing' && (
        <CalculatorConsole
          mode={mode}
          settings={settings}
          onSettingsChange={handleSettingsChange}
          orientation={orientation}
          onOrientationChange={handleOrientationChange}
          onAimPointAngleChange={handleAimPointAngleChange}
          weather={weather}
          onWeatherChange={handleWeatherChange}
          activeTarget={activeTarget}
          onTargetChange={handleTargetChange}
          shots={shots}
          onFire={handleFire}
          flightState={flightState}
          timeScale={timeScale}
          onTimeScaleChange={(s) => {
            setTimeScale(s);
            sceneRef.current?.setTimeScale(s);
          }}
          cameraPreset={cameraPreset}
          onCameraPresetChange={(p) => {
            setCameraPreset(p);
            sceneRef.current?.setCameraPreset(p, activeTarget);
          }}
          trajectoryPreview={trajectoryPreview}
          onToggleTrajectoryPreview={(val) => {
            setTrajectoryPreview(val);
            sceneRef.current?.setTrajectoryPreview(val, settings, weather);
          }}
          showAzimuthGrid={showAzimuthGrid}
          onToggleAzimuthGrid={(val) => {
            setShowAzimuthGrid(val);
            sceneRef.current?.setShowAzimuthGrid(val);
          }}
          showMainDirection={showMainDirection}
          onToggleMainDirection={(val) => {
            setShowMainDirection(val);
            sceneRef.current?.setShowMainDirection(val);
          }}
          showOthDirection={showOthDirection}
          onToggleOthDirection={(val) => {
            setShowOthDirection(val);
            sceneRef.current?.setShowOthDirection(val);
          }}
        />
      )}

      {/* Firing Table Modal */}
      <FiringTableModal
        open={tablesOpen}
        initialCharge={settings.charge}
        onClose={() => setTablesOpen(false)}
        onSelectRow={(charge: ChargeIndex, elevMils: number) => {
          handleSettingsChange({ ...settings, charge, elevationMils: elevMils });
        }}
      />

      {/* Title Briefing & Mission Complete Overlay */}
      {(phase === 'title' || phase === 'gameover') && (
        <BriefingOverlay
          phase={phase}
          activeTarget={activeTarget}
          weather={weather}
          shots={shots}
          onStart={() => {
            setPhase('playing');
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }}
          onNextMission={handleNextMission}
          onReplayMission={handleResetMission}
        />
      )}
    </div>
  );
}

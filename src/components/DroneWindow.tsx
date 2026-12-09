import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Target,
} from 'lucide-react';
import { DroneVisionMode } from '../engine/MortarSceneManager';
import { ShotRecord, TargetInfo } from '../simulation/types';
import { worldToTacticalGrid } from '../simulation/units';

interface DroneWindowProps {
  visible: boolean;
  onToggleVisible: (v: boolean) => void;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  visionMode: DroneVisionMode;
  onVisionModeChange: (m: DroneVisionMode) => void;
  zoom: 1 | 2 | 4;
  onZoomChange: (z: 1 | 2 | 4) => void;
  activeTarget: TargetInfo;
  lastShot: ShotRecord | null;
  onFocusTarget: () => void;
  onFocusImpact: () => void;
  flightActive: boolean;
}

export const DroneWindow: React.FC<DroneWindowProps> = ({
  visible,
  onToggleVisible,
  viewportRef,
  visionMode,
  onVisionModeChange,
  zoom,
  onZoomChange,
  activeTarget,
  lastShot,
  onFocusTarget,
  onFocusImpact,
  flightActive,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragState = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragState.current.dragging) return;
      const dx = e.clientX - dragState.current.startX;
      const dy = e.clientY - dragState.current.startY;
      setOffset({
        x: dragState.current.origX + dx,
        y: dragState.current.origY + dy,
      });
    };
    const onUp = () => {
      dragState.current.dragging = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  if (!visible) {
    return (
      <button
        type="button"
        onClick={() => onToggleVisible(true)}
        className="fixed top-16 right-4 z-20 flex items-center gap-2 px-3 py-2 rounded bg-[#191e1c] hover:bg-[#212825] border border-white/15 text-xs font-medium text-[#eef2ee] shadow-lg"
      >
        <Eye className="w-4 h-4 text-[#d99b26]" />
        <span>Відкрити вікно БПЛА</span>
      </button>
    );
  }

  const grid = worldToTacticalGrid(activeTarget.position);
  const obs = lastShot?.observation;

  const latLabel = obs
    ? obs.lateralMeters === 0
      ? 'По осі 0 м'
      : obs.lateralMeters > 0
      ? `Вправо ${obs.lateralMeters} м`
      : `Вліво ${Math.abs(obs.lateralMeters)} м`
    : 'Очікування розриву';

  const rngLabel = obs
    ? obs.rangeMeters === 0
      ? 'Дальність точна'
      : obs.rangeMeters > 0
      ? `Переліт ${obs.rangeMeters} м`
      : `Недоліт ${Math.abs(obs.rangeMeters)} м`
    : '';

  return (
    <section
      aria-label="Окреме вікно відеопотоку БПЛА"
      data-testid="drone-window"
      style={{
        transform: `translate(${offset.x}px, ${offset.y}px)`,
      }}
      className={`fixed top-16 right-4 z-20 flex flex-col rounded border border-white/20 shadow-2xl overflow-hidden pointer-events-auto transition-[width,height] duration-150 ${
        expanded
          ? 'w-[min(560px,calc(100vw-32px))] h-[390px]'
          : 'w-[min(390px,calc(100vw-32px))] h-[275px]'
      }`}
    >
      {/* Window Title Bar (Draggable) */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragState.current = {
            dragging: true,
            startX: e.clientX,
            startY: e.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#151917] border-b border-white/15 cursor-move select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-[#a1aba2] shrink-0" />
          <span className="text-xs font-semibold text-[#eef2ee] truncate">
            Вікно БПЛА «Лелека-100» · Канал спостереження
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Зменшити вікно БПЛА' : 'Розширити вікно БПЛА'}
            title={expanded ? 'Зменшити вікно' : 'Розширити вікно'}
            className="p-1 rounded hover:bg-white/10 text-[#a1aba2] hover:text-[#eef2ee]"
          >
            {expanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onToggleVisible(false)}
            aria-label="Згорнути вікно БПЛА"
            title="Згорнути вікно БПЛА"
            className="p-1 rounded hover:bg-white/10 text-[#a1aba2] hover:text-[#eef2ee]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Transparent WebGL Scissor Viewport + Optical Reticle Overlay */}
      <div
        ref={viewportRef}
        data-testid="drone-viewport"
        className="relative flex-1 bg-transparent cursor-grab active:cursor-grabbing overflow-hidden"
      >
        {/* Optical Crosshair & Mil-Grid Overlay */}
        <svg
          viewBox="0 0 200 120"
          className="absolute inset-0 w-full h-full pointer-events-none"
          preserveAspectRatio="none"
        >
          <g
            stroke={visionMode === 'flir' ? '#e5f5ec' : '#fef3c7'}
            strokeOpacity="0.68"
            strokeWidth="0.45"
            fill="none"
          >
            {/* Center Crosshair */}
            <line x1="88" y1="60" x2="96" y2="60" />
            <line x1="104" y1="60" x2="112" y2="60" />
            <line x1="100" y1="50" x2="100" y2="56" />
            <line x1="100" y1="64" x2="100" y2="70" />
            <circle cx="100" cy="60" r="14" strokeDasharray="2 2" strokeOpacity="0.4" />
            {/* Horizontal mil ticks */}
            <line x1="65" y1="58.5" x2="65" y2="61.5" />
            <line x1="77" y1="59" x2="77" y2="61" />
            <line x1="123" y1="59" x2="123" y2="61" />
            <line x1="135" y1="58.5" x2="135" y2="61.5" />
            {/* Corner bracket */}
            <path d="M 10 18 L 10 10 L 20 10" />
            <path d="M 180 10 L 190 10 L 190 18" />
            <path d="M 10 102 L 10 110 L 20 110" />
            <path d="M 180 110 L 190 110 L 190 102" />
          </g>
        </svg>

        {/* Top-left coordinate readout inside drone feed */}
        <div className="absolute top-2 left-2.5 px-2 py-0.5 rounded bg-[#111413]/80 text-[11px] font-mono-tabular text-[#eef2ee] pointer-events-none">
          X:{grid.northX} Y:{grid.eastY} H:{grid.altH}м · {zoom}x{' '}
          {visionMode === 'flir' ? 'FLIR' : 'EO'}
        </div>

        {/* Top-right flight status */}
        {flightActive && (
          <div className="absolute top-2 right-2.5 px-2 py-0.5 rounded bg-[#d99b26] text-[#111413] text-[11px] font-semibold pointer-events-none">
            МІНА В ПОЛЬОТІ
          </div>
        )}

        {/* Bottom laser rangefinder / burst offset readout */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[#111413]/85 border border-white/10 text-[11px] pointer-events-none">
          <div className="font-mono-tabular text-[#eef2ee] truncate">
            {obs ? (
              <>
                <span className="text-[#d99b26] font-semibold">Розрив:</span>{' '}
                <span>{latLabel}</span>
                <span aria-hidden="true"> · </span>
                <span>{rngLabel}</span>
                <span aria-hidden="true"> · </span>
                <span>({obs.radialDistance} м)</span>
              </>
            ) : (
              <span className="text-[#a1aba2]">{latLabel}</span>
            )}
          </div>
          {obs && (
            <span
              className={`font-semibold shrink-0 ${
                obs.status === 'destroyed'
                  ? 'text-[#5ea86b]'
                  : obs.status === 'hit'
                  ? 'text-[#d99b26]'
                  : 'text-[#dc4a38]'
              }`}
            >
              {obs.status === 'destroyed'
                ? 'ЗНИЩЕНО'
                : obs.status === 'hit'
                ? 'УРАЖЕНО'
                : 'ПРОМАХ'}
            </span>
          )}
        </div>
      </div>

      {/* Drone Camera Toolbar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#151917] border-t border-white/15">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onVisionModeChange('eo')}
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              visionMode === 'eo'
                ? 'bg-[#2a332e] text-[#d99b26]'
                : 'text-[#a1aba2] hover:text-[#eef2ee]'
            }`}
          >
            EO День
          </button>
          <button
            type="button"
            onClick={() => onVisionModeChange('flir')}
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
              visionMode === 'flir'
                ? 'bg-[#2a332e] text-[#d99b26]'
                : 'text-[#a1aba2] hover:text-[#eef2ee]'
            }`}
          >
            FLIR Тепло
          </button>
        </div>

        <div className="flex items-center gap-1">
          {([1, 2, 4] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => onZoomChange(z)}
              className={`px-2 py-1 text-[11px] font-mono-tabular rounded transition-colors ${
                zoom === z
                  ? 'bg-[#2a332e] text-[#eef2ee]'
                  : 'text-[#a1aba2] hover:text-[#eef2ee]'
              }`}
            >
              {z}x
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onFocusTarget}
            title="Навести камеру БПЛА на ціль"
            className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10"
          >
            <Target className="w-3 h-3 text-[#d99b26]" />
            <span>Ціль</span>
          </button>
          {lastShot && (
            <button
              type="button"
              onClick={onFocusImpact}
              title="Навести камеру БПЛА на останній розрив"
              className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10"
            >
              <Crosshair className="w-3 h-3 text-[#dc4a38]" />
              <span>Розрив</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

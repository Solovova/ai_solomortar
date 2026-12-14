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
        className="fixed top-15 right-4 z-20 flex items-center gap-2 px-3 py-2 rounded bg-[#171c1a] hover:bg-[#202724] border border-white/15 text-xs font-medium text-[#eef2ee] shadow-lg transition-colors cursor-pointer"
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
      className={`fixed top-15 right-4 z-20 flex flex-col rounded border border-white/20 shadow-2xl overflow-hidden pointer-events-auto transition-[width,height] duration-150 ${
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
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#141816] border-b border-white/12 cursor-move select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-[#9ea89f] shrink-0" />
          <span className="text-xs font-semibold text-[#eef2ee] truncate">
            Вікно БПЛА «Лелека-100» · EO/FLIR
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Зменшити вікно БПЛА' : 'Розширити вікно БПЛА'}
            title={expanded ? 'Зменшити вікно' : 'Розширити вікно'}
            className="p-1 rounded hover:bg-white/10 text-[#9ea89f] hover:text-[#eef2ee] cursor-pointer"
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
            className="p-1 rounded hover:bg-white/10 text-[#9ea89f] hover:text-[#eef2ee] cursor-pointer"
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
        {/* Optical Vignette + FLIR Scanline Filter */}
        <div
          className={`absolute inset-0 pointer-events-none ${
            visionMode === 'flir' ? 'flir-scanlines' : ''
          }`}
          style={{
            background:
              visionMode === 'flir'
                ? 'radial-gradient(circle at center, transparent 58%, rgba(8,12,11,0.52) 100%)'
                : 'radial-gradient(circle at center, transparent 65%, rgba(12,16,14,0.34) 100%)',
          }}
        />

        {/* Optical Crosshair, Stadia & Mil-Grid Overlay */}
        <svg
          viewBox="0 0 200 120"
          className="absolute inset-0 w-full h-full pointer-events-none"
          preserveAspectRatio="none"
        >
          <g
            stroke={visionMode === 'flir' ? '#e5f5ec' : '#fef3c7'}
            strokeOpacity="0.72"
            strokeWidth="0.45"
            fill="none"
          >
            {/* Center Crosshair */}
            <line x1="86" y1="60" x2="96" y2="60" />
            <line x1="104" y1="60" x2="114" y2="60" />
            <line x1="100" y1="48" x2="100" y2="56" />
            <line x1="100" y1="64" x2="100" y2="72" />
            <circle cx="100" cy="60" r="14" strokeDasharray="2 2" strokeOpacity="0.42" />
            <circle cx="100" cy="60" r="0.8" fill={visionMode === 'flir' ? '#e5f5ec' : '#fef3c7'} />
            {/* Horizontal stadia mil ticks (every 10mrad) */}
            <line x1="65" y1="58" x2="65" y2="62" />
            <line x1="77" y1="58.8" x2="77" y2="61.2" />
            <line x1="123" y1="58.8" x2="123" y2="61.2" />
            <line x1="135" y1="58" x2="135" y2="62" />
            {/* Vertical stadia ticks */}
            <line x1="98.5" y1="44" x2="101.5" y2="44" />
            <line x1="98.5" y1="76" x2="101.5" y2="76" />
            {/* Corner brackets */}
            <path d="M 10 18 L 10 10 L 20 10" strokeWidth="0.65" />
            <path d="M 180 10 L 190 10 L 190 18" strokeWidth="0.65" />
            <path d="M 10 102 L 10 110 L 20 110" strokeWidth="0.65" />
            <path d="M 180 110 L 190 110 L 190 102" strokeWidth="0.65" />
          </g>
        </svg>

        {/* Top-left MGRS coordinate readout inside drone feed */}
        <div className="absolute top-2 left-2.5 px-2 py-0.5 rounded bg-[#101312]/82 text-[11px] font-mono-tabular text-[#eef2ee] pointer-events-none">
          MGRS {grid.mgrs} · H:{grid.altH}м · {zoom}x{' '}
          {visionMode === 'flir' ? 'FLIR' : 'EO'}
        </div>

        {/* Top-right flight status */}
        {flightActive && (
          <div className="absolute top-2 right-2.5 px-2 py-0.5 rounded bg-[#d99b26] text-[#101312] text-[11px] font-semibold pointer-events-none">
            МІНА В ПОЛЬОТІ
          </div>
        )}

        {/* Bottom laser rangefinder / burst offset readout */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[#101312]/88 border border-white/10 text-[11px] pointer-events-none">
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
              <span className="text-[#9ea89f]">{latLabel}</span>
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
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#141816] border-t border-white/12">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onVisionModeChange('eo')}
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              visionMode === 'eo'
                ? 'bg-[#28312c] text-[#d99b26]'
                : 'text-[#9ea89f] hover:text-[#eef2ee]'
            }`}
          >
            EO День
          </button>
          <button
            type="button"
            onClick={() => onVisionModeChange('flir')}
            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              visionMode === 'flir'
                ? 'bg-[#28312c] text-[#d99b26]'
                : 'text-[#9ea89f] hover:text-[#eef2ee]'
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
              className={`px-2 py-1 text-[11px] font-mono-tabular rounded transition-colors cursor-pointer ${
                zoom === z
                  ? 'bg-[#28312c] text-[#eef2ee]'
                  : 'text-[#9ea89f] hover:text-[#eef2ee]'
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
            className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 cursor-pointer"
          >
            <Target className="w-3 h-3 text-[#d99b26]" />
            <span>Ціль</span>
          </button>
          {lastShot && (
            <button
              type="button"
              onClick={onFocusImpact}
              title="Навести камеру БПЛА на останній розрив"
              className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 cursor-pointer"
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

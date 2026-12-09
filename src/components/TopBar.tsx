import React from 'react';
import { BookOpen, Code2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { TargetInfo, TrainingMode, WeatherState } from '../simulation/types';
import { formatMils } from '../simulation/units';

interface TopBarProps {
  mode: TrainingMode;
  onModeChange: (mode: TrainingMode) => void;
  weather: WeatherState;
  activeTarget: TargetInfo;
  muted: boolean;
  onToggleMute: () => void;
  onOpenTables: () => void;
  onOpenPython: () => void;
  onResetMission: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  onModeChange,
  weather,
  activeTarget,
  muted,
  onToggleMute,
  onOpenTables,
  onOpenPython,
  onResetMission,
}) => {
  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-6 px-4 h-13 bg-[#151917] border-b border-white/10">
      {/* Zone 1: Single-element brand wordmark */}
      <span className="font-display text-lg font-semibold tracking-wide text-[#eef2ee] whitespace-nowrap shrink-0">
        СКВ «Грім-120»
      </span>

      {/* Zone 2: Unboxed live mission & weather readout */}
      <div className="hidden lg:flex items-center gap-2.5 text-xs text-[#a1aba2] truncate">
        <span className="text-[#eef2ee] font-medium truncate max-w-[220px]">
          {activeTarget.name}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tabular whitespace-nowrap">
          Вітер {weather.windSpeed} м/с ({formatMils(weather.windDirMils)})
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tabular whitespace-nowrap">
          {weather.temperatureC > 0 ? `+${weather.temperatureC}` : weather.temperatureC}°C
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tabular whitespace-nowrap">
          {weather.pressureMmHg} мм рт. ст.
        </span>
      </div>

      {/* Zone 3: Functional controls */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="flex items-center p-0.5 rounded bg-[#101312] border border-white/10"
          role="group"
          aria-label="Режим підготовки"
        >
          <button
            type="button"
            onClick={() => onModeChange('training')}
            className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
              mode === 'training'
                ? 'bg-[#2a332e] text-[#d99b26]'
                : 'text-[#a1aba2] hover:text-[#eef2ee]'
            }`}
          >
            Навчання
          </button>
          <button
            type="button"
            onClick={() => onModeChange('combat')}
            className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
              mode === 'combat'
                ? 'bg-[#2a332e] text-[#d99b26]'
                : 'text-[#a1aba2] hover:text-[#eef2ee]'
            }`}
          >
            Контроль
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenTables}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 whitespace-nowrap shrink-0 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-[#d99b26]" />
          <span>Таблиці стрільби</span>
        </button>

        <button
          type="button"
          onClick={onOpenPython}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 whitespace-nowrap shrink-0 transition-colors"
        >
          <Code2 className="w-3.5 h-3.5 text-[#d99b26]" />
          <span>Python-код</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
          title={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
          className="p-1.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[#a1aba2] hover:text-[#eef2ee] border border-white/10 transition-colors"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onResetMission}
          aria-label="Скинути стрільбу"
          title="Скинути стрільбу"
          className="p-1.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[#a1aba2] hover:text-[#eef2ee] border border-white/10 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

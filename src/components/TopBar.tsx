import React from 'react';
import { BookOpen, RotateCcw, Volume2, VolumeX } from 'lucide-react';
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
  onResetMission,
}) => {
  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-6 px-4 h-12 bg-[#141816] border-b border-white/12">
      {/* Zone 1: Custom emblem + wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" stroke="#d99b26" strokeWidth="1.5" />
          <line x1="12" y1="1" x2="12" y2="6" stroke="#d99b26" strokeWidth="1.5" />
          <line x1="12" y1="18" x2="12" y2="23" stroke="#d99b26" strokeWidth="1.5" />
          <line x1="1" y1="12" x2="6" y2="12" stroke="#d99b26" strokeWidth="1.5" />
          <line x1="18" y1="12" x2="23" y2="12" stroke="#d99b26" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="1.8" fill="#eef2ee" />
        </svg>
        <span className="font-display text-base font-semibold tracking-wider text-[#eef2ee] whitespace-nowrap">
          SOLO MORTAR
        </span>
      </div>

      {/* Zone 2: Unboxed live mission & weather readout */}
      <div className="hidden lg:flex items-center gap-2.5 text-xs text-[#9ea89f] truncate">
        <span className="text-[#eef2ee] font-medium truncate max-w-[230px]">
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
          className="flex items-center p-0.5 rounded bg-[#0f1211] border border-white/10"
          role="group"
          aria-label="Режим підготовки"
        >
          <button
            type="button"
            onClick={() => onModeChange('training')}
            className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'training'
                ? 'bg-[#28312c] text-[#d99b26]'
                : 'text-[#9ea89f] hover:text-[#eef2ee]'
            }`}
          >
            Навчання
          </button>
          <button
            type="button"
            onClick={() => onModeChange('combat')}
            className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'combat'
                ? 'bg-[#28312c] text-[#d99b26]'
                : 'text-[#9ea89f] hover:text-[#eef2ee]'
            }`}
          >
            Контроль
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenTables}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5 text-[#d99b26]" />
          <span>Таблиці стрільби</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
          title={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
          className="p-1.5 rounded bg-[#202724] hover:bg-[#2a332e] text-[#9ea89f] hover:text-[#eef2ee] border border-white/10 transition-colors cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onResetMission}
          aria-label="Скинути стрільбу"
          title="Скинути стрільбу"
          className="p-1.5 rounded bg-[#202724] hover:bg-[#2a332e] text-[#9ea89f] hover:text-[#eef2ee] border border-white/10 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

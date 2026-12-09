import React from 'react';
import { Award, Crosshair, Play, RotateCcw } from 'lucide-react';
import { ShotRecord, TargetInfo, WeatherState } from '../simulation/types';
import { formatMils, formatSightElev } from '../simulation/units';

interface BriefingOverlayProps {
  phase: 'title' | 'gameover';
  activeTarget: TargetInfo;
  weather: WeatherState;
  shots: ShotRecord[];
  onStart: () => void;
  onNextMission: () => void;
  onReplayMission: () => void;
}

export const BriefingOverlay: React.FC<BriefingOverlayProps> = ({
  phase,
  activeTarget,
  weather,
  shots,
  onStart,
  onNextMission,
  onReplayMission,
}) => {
  if (phase === 'title') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-6 bg-[#111413]/45">
        <div className="w-full max-w-xl p-7 rounded bg-[#191e1c] border border-white/15 shadow-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#d99b26] mb-2">
            <span>3D ТРЕНАЖЕР МІНОМЕТА 120 ММ</span>
            <span aria-hidden="true">·</span>
            <span>ШКАЛА 60-00</span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#eef2ee] tracking-tight leading-tight text-balance">
            Підготовка обчислювача: балістика, метео та коригування вогню
          </h1>

          <p className="mt-3 text-sm text-[#a1aba2] leading-relaxed">
            Розраховуйте установки прицілу й напрямку за координатами цілі та погодними
            умовами, виконуйте пристрілку та коригуйте вогонь за розривами у окремому
            вікні безпілотника.
          </p>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs border-y border-white/10 py-3.5">
            <div>
              <div className="text-[#a1aba2]">Перша ціль</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5 truncate">
                {activeTarget.name}
              </div>
            </div>
            <div>
              <div className="text-[#a1aba2]">Погода</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5 font-mono-tabular">
                {weather.windSpeed} м/с ({formatMils(weather.windDirMils)}) ·{' '}
                {weather.temperatureC}°C
              </div>
            </div>
            <div>
              <div className="text-[#a1aba2]">Канал спостереження</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5">
                БПЛА «Лелека-100» (EO/FLIR)
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="flex items-center gap-2 px-6 py-3 rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] text-sm font-bold transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Розпочати тренування</span>
            </button>

            <span className="text-xs text-[#a1aba2]">
              Enter або Пробіл для старту · Огляд 3D мишею
            </span>
          </div>
        </div>
      </div>
    );
  }

  const bestMiss =
    shots.length > 0
      ? Math.min(...shots.map((s) => s.observation.radialDistance))
      : 0;
  const lastShot = shots[shots.length - 1];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-6 bg-[#111413]/80">
      <div className="w-full max-w-lg p-7 rounded bg-[#191e1c] border border-white/15 shadow-2xl">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#5ea86b] mb-2">
          <Award className="w-4 h-4" />
          <span>ЦІЛЬ УРАЖЕНО · ЗАВДАННЯ ВИКОНАНО</span>
        </div>

        <h2 className="font-display text-2xl font-bold text-[#eef2ee]">
          {activeTarget.name} знищено
        </h2>

        <div className="mt-4 grid grid-cols-3 gap-3 p-3.5 rounded bg-[#151917] border border-white/10 font-mono-tabular">
          <div>
            <div className="text-[11px] font-sans text-[#a1aba2]">Пострілів</div>
            <div className="text-xl font-bold text-[#eef2ee] mt-0.5">{shots.length}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#a1aba2]">Точність влучання</div>
            <div className="text-xl font-bold text-[#5ea86b] mt-0.5">{bestMiss} м</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#a1aba2]">Фінальний приціл</div>
            <div className="text-xl font-bold text-[#d99b26] mt-0.5">
              {lastShot ? formatSightElev(lastShot.settings.elevationMils) : '—'}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onNextMission}
            className="flex items-center gap-2 px-5 py-2.5 rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] text-sm font-bold transition-colors"
          >
            <Crosshair className="w-4 h-4" />
            <span>Наступна ціль</span>
          </button>

          <button
            type="button"
            onClick={onReplayMission}
            className="flex items-center gap-2 px-4 py-2.5 rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 text-sm font-medium transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Повторити ціль</span>
          </button>
        </div>
      </div>
    </div>
  );
};

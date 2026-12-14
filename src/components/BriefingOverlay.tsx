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
      <div className="fixed inset-0 z-30 flex items-center pointer-events-auto">
        {/* Asymmetric left scrim leaves right 55%+ clear to showcase live 3D mortar pit */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(13,16,15,0.94) 0%, rgba(13,16,15,0.82) 38%, rgba(13,16,15,0.28) 65%, rgba(13,16,15,0.06) 100%)',
          }}
        />

        <div className="relative z-10 w-full max-w-xl px-7 sm:px-12 py-8">
          {/* Custom SVG Artillery Reticle Crest */}
          <div className="flex items-center gap-3 mb-4">
            <svg
              width="34"
              height="34"
              viewBox="0 0 36 36"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <circle cx="18" cy="18" r="15" stroke="#d99b26" strokeWidth="1.5" strokeOpacity="0.85" />
              <circle cx="18" cy="18" r="7" stroke="#d99b26" strokeWidth="1.2" strokeDasharray="3 2" />
              <line x1="18" y1="1" x2="18" y2="9" stroke="#d99b26" strokeWidth="1.6" />
              <line x1="18" y1="27" x2="18" y2="35" stroke="#d99b26" strokeWidth="1.6" />
              <line x1="1" y1="18" x2="9" y2="18" stroke="#d99b26" strokeWidth="1.6" />
              <line x1="27" y1="18" x2="35" y2="18" stroke="#d99b26" strokeWidth="1.6" />
              <circle cx="18" cy="18" r="2" fill="#eef2ee" />
            </svg>
            <div className="text-xs font-mono-tabular tracking-widest uppercase text-[#d99b26]">
              Тренажер 120-мм міномета · Шкала 60-00
            </div>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#eef2ee] tracking-tight leading-[1.08] uppercase">
            SOLO MORTAR
          </h1>
          <p className="mt-2 font-display text-lg sm:text-xl text-[#d8dfd8] tracking-wide font-normal">
            Балістика, метеопоправки та коригування вогню
          </p>

          <p className="mt-4 text-sm text-[#a6b0a7] leading-relaxed max-w-md">
            Розраховуйте установки прицілу й кутоміра за координатами цілі та метеоумовами,
            наводьте міномет за панорамою МПМ-44М та коригуйте вогонь за розривами з БПЛА.
          </p>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs border-y border-white/12 py-3.5 max-w-lg">
            <div>
              <div className="text-[#9ea89f]">Перша ціль</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5 truncate">
                {activeTarget.name.split('—')[0].trim()}
              </div>
            </div>
            <div>
              <div className="text-[#9ea89f]">Метео</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5 font-mono-tabular">
                {weather.windSpeed} м/с ({formatMils(weather.windDirMils)}) ·{' '}
                {weather.temperatureC > 0 ? `+${weather.temperatureC}` : weather.temperatureC}°C
              </div>
            </div>
            <div>
              <div className="text-[#9ea89f]">Розвідка</div>
              <div className="text-[#eef2ee] font-semibold mt-0.5">
                БПЛА «Лелека-100»
              </div>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-5">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="flex items-center gap-2.5 px-7 py-3.5 rounded bg-[#d99b26] hover:bg-[#e8aa35] active:translate-y-px text-[#101312] text-sm font-bold tracking-wide transition-colors shadow-lg cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Розпочати тренування</span>
            </button>

            <span className="text-xs text-[#9ea89f]">
              Enter або Пробіл · Огляд 3D мишею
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
    <div className="fixed inset-0 z-30 flex items-center justify-center p-6 bg-[#101312]/80">
      <div className="w-full max-w-lg p-7 rounded bg-[#171c1a] border border-white/15 shadow-2xl">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#5ea86b] mb-2">
          <Award className="w-4 h-4" />
          <span>ЦІЛЬ УРАЖЕНО · ЗАВДАННЯ ВИКОНАНО</span>
        </div>

        <h2 className="font-display text-2xl font-bold text-[#eef2ee]">
          {activeTarget.name} знищено
        </h2>

        <div className="mt-4 grid grid-cols-3 gap-3 p-3.5 rounded bg-[#121614] border border-white/10 font-mono-tabular">
          <div>
            <div className="text-[11px] font-sans text-[#9ea89f]">Пострілів</div>
            <div className="text-xl font-bold text-[#eef2ee] mt-0.5">{shots.length}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#9ea89f]">Точність влучання</div>
            <div className="text-xl font-bold text-[#5ea86b] mt-0.5">{bestMiss} м</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#9ea89f]">Фінальний приціл</div>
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
            className="flex items-center gap-2 px-5 py-2.5 rounded bg-[#d99b26] hover:bg-[#e8aa35] text-[#101312] text-sm font-bold transition-colors cursor-pointer"
          >
            <Crosshair className="w-4 h-4" />
            <span>Наступна ціль</span>
          </button>

          <button
            type="button"
            onClick={onReplayMission}
            className="flex items-center gap-2 px-4 py-2.5 rounded bg-[#202724] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 text-sm font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Повторити ціль</span>
          </button>
        </div>
      </div>
    </div>
  );
};

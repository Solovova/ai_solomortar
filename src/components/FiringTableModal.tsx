import React, { useState } from 'react';
import { X } from 'lucide-react';
import { CHARGES } from '../simulation/ballistics';
import { getFiringTableForCharge } from '../simulation/fireControl';
import { ChargeIndex } from '../simulation/types';
import { formatSightElev, sightElevToDeg } from '../simulation/units';

interface FiringTableModalProps {
  open: boolean;
  initialCharge: ChargeIndex;
  onClose: () => void;
  onSelectRow: (charge: ChargeIndex, elevationMils: number) => void;
}

export const FiringTableModal: React.FC<FiringTableModalProps> = ({
  open,
  initialCharge,
  onClose,
  onSelectRow,
}) => {
  const [tabCharge, setTabCharge] = useState<ChargeIndex>(initialCharge);

  if (!open) return null;

  const rows = getFiringTableForCharge(tabCharge);
  const spec = CHARGES[tabCharge];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="firing-table-title"
    >
      <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded bg-[#171c1a] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#141816] border-b border-white/10">
          <div>
            <h2
              id="firing-table-title"
              className="font-display text-lg font-semibold text-[#eef2ee]"
            >
              Таблиці стрільби 120-мм міномета (ОФ-843Б)
            </h2>
            <p className="text-xs text-[#9ea89f] mt-0.5">
              Шкала прицілу (зменшення при збільшенні кута): 1000 = 45° · 900 = 51° · 333 = 85° · Умови: +15°C · 750 мм рт. ст. · штиль
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити таблиці стрільби"
            className="p-1.5 rounded hover:bg-white/10 text-[#9ea89f] hover:text-[#eef2ee] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Charge Selector */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 bg-[#141816]/80 border-b border-white/10 overflow-x-auto">
          {CHARGES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setTabCharge(c.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                tabCharge === c.id
                  ? 'bg-[#d99b26] text-[#101312] font-semibold'
                  : 'bg-[#202724] text-[#9ea89f] hover:text-[#eef2ee]'
              }`}
            >
              {c.shortName} ({c.muzzleVelocity} м/с)
            </button>
          ))}
        </div>

        <div className="px-5 py-2.5 text-xs text-[#9ea89f] bg-[#171c1a] border-b border-white/10 flex flex-wrap gap-x-4 gap-y-1">
          <span>
            <strong className="text-[#eef2ee]">{spec.name}</strong>
          </span>
          <span>Початкова швидкість: {spec.muzzleVelocity} м/с</span>
          <span>
            Діапазон дальностей: {spec.minRange} – {spec.maxRange} м
          </span>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-y-auto px-5 pb-3">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[#171c1a] z-10">
              <tr className="border-b border-white/15 text-[#9ea89f]">
                <th className="py-2.5 pr-3 font-medium">Дальність (м)</th>
                <th className="py-2.5 pr-3 font-medium">Приціл (тис)</th>
                <th className="py-2.5 pr-3 font-medium">Час польоту (с)</th>
                <th className="py-2.5 pr-3 font-medium">Висота траєкт. (м)</th>
                <th className="py-2.5 pr-3 font-medium">ΔD на 0-10 тис (м)</th>
                <th className="py-2.5 text-right font-medium">Дія</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono-tabular">
              {rows.map((r) => (
                <tr key={r.rangeMeters} className="hover:bg-white/5">
                  <td className="py-1.5 pr-3 text-[#eef2ee] font-semibold">
                    {r.rangeMeters}
                  </td>
                  <td className="py-1.5 pr-3 text-[#d99b26] font-semibold">
                    {formatSightElev(r.elevationMils)}{' '}
                    <span className="text-[10px] font-normal text-[#a1aba2]">
                      ({sightElevToDeg(r.elevationMils).toFixed(1)}°)
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-[#a1aba2]">{r.flightTimeSec.toFixed(1)}</td>
                  <td className="py-1.5 pr-3 text-[#a1aba2]">{r.maxOrdinateM}</td>
                  <td className="py-1.5 pr-3 text-[#a1aba2]">{r.dRangePer10Mils}</td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectRow(tabCharge, r.elevationMils);
                        onClose();
                      }}
                      className="px-2 py-0.5 text-[11px] font-sans rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10"
                    >
                      Установити
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Meteo Rule Reference */}
        <div className="px-5 py-3 bg-[#151917] border-t border-white/10 text-xs text-[#a1aba2]">
          <strong className="text-[#eef2ee]">Правила метеопоправок для обчислювача:</strong>{' '}
          Тепліше +15°C → дальність більша (зменшити дальність ~0.22% на 1°C). Вищий тиск
          &gt;750 мм → щільніше повітря, дальність менша (+1.2% на 100 мм). Вітер в обличчя →
          додати дальність; боковий вітер справа → доворот вправо за поправкою «на вітер».
        </div>
      </div>
    </div>
  );
};

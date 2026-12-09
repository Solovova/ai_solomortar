import React, { useState } from 'react';
import { Archive, Check, Copy, Download, FileCode2, X } from 'lucide-react';
import { buildZipBytes } from '../utils/zipBuilder';

import readmeMd from '../../python_simulator/README.md?raw';
import requirementsTxt from '../../python_simulator/requirements.txt?raw';
import mainPy from '../../python_simulator/main.py?raw';
import initPy from '../../python_simulator/mortar_sim/__init__.py?raw';
import modelsPy from '../../python_simulator/mortar_sim/models.py?raw';
import unitsPy from '../../python_simulator/mortar_sim/units.py?raw';
import terrainPy from '../../python_simulator/mortar_sim/terrain.py?raw';
import ballisticsPy from '../../python_simulator/mortar_sim/ballistics.py?raw';
import fireControlPy from '../../python_simulator/mortar_sim/fire_control.py?raw';
import scene3dPy from '../../python_simulator/mortar_sim/scene_3d.py?raw';
import texturesPandaPy from '../../python_simulator/mortar_sim/textures_panda.py?raw';
import geomPandaPy from '../../python_simulator/mortar_sim/geom_panda.py?raw';
import uiTkPy from '../../python_simulator/mortar_sim/ui_tk.py?raw';
import audioPy from '../../python_simulator/mortar_sim/audio.py?raw';
import testBallisticsPy from '../../python_simulator/tests/test_ballistics.py?raw';

interface PythonFileEntry {
  path: string;
  fileName: string;
  role: string;
  content: string;
}

const PYTHON_FILES: PythonFileEntry[] = [
  {
    path: 'python_simulator/README.md',
    fileName: 'README.md',
    role: 'Інструкція запуску та архітектура',
    content: readmeMd,
  },
  {
    path: 'python_simulator/requirements.txt',
    fileName: 'requirements.txt',
    role: 'Залежності (Panda3D)',
    content: requirementsTxt,
  },
  {
    path: 'python_simulator/main.py',
    fileName: 'main.py',
    role: 'Точка входу симулятора',
    content: mainPy,
  },
  {
    path: 'python_simulator/mortar_sim/__init__.py',
    fileName: '__init__.py',
    role: 'Експорт пакету mortar_sim',
    content: initPy,
  },
  {
    path: 'python_simulator/mortar_sim/models.py',
    fileName: 'models.py',
    role: 'Dataclasses стану, погоди та пострілів',
    content: modelsPy,
  },
  {
    path: 'python_simulator/mortar_sim/units.py',
    fileName: 'units.py',
    role: 'Тисячні (60-00) та дирекційні кути',
    content: unitsPy,
  },
  {
    path: 'python_simulator/mortar_sim/terrain.py',
    fileName: 'terrain.py',
    role: 'Рельєф степової місцевості',
    content: terrainPy,
  },
  {
    path: 'python_simulator/mortar_sim/ballistics.py',
    fileName: 'ballistics.py',
    role: 'RK4-балістика ОФ-843Б (З-0..З-6)',
    content: ballisticsPy,
  },
  {
    path: 'python_simulator/mortar_sim/fire_control.py',
    fileName: 'fire_control.py',
    role: 'Таблиці, метеопоправки, коректура',
    content: fireControlPy,
  },
  {
    path: 'python_simulator/mortar_sim/textures_panda.py',
    fileName: 'textures_panda.py',
    role: 'Процедурні текстури PNMImage для 3D-сцени',
    content: texturesPandaPy,
  },
  {
    path: 'python_simulator/mortar_sim/geom_panda.py',
    fileName: 'geom_panda.py',
    role: 'Гладка 3D-геометрія міномета, міни, мішків і неба',
    content: geomPandaPy,
  },
  {
    path: 'python_simulator/mortar_sim/scene_3d.py',
    fileName: 'scene_3d.py',
    role: 'Panda3D сцена з тінями + окреме вікно БПЛА',
    content: scene3dPy,
  },
  {
    path: 'python_simulator/mortar_sim/ui_tk.py',
    fileName: 'ui_tk.py',
    role: 'Пульт обчислювача (Tkinter)',
    content: uiTkPy,
  },
  {
    path: 'python_simulator/mortar_sim/audio.py',
    fileName: 'audio.py',
    role: 'Процедурний синтез WAV-звуків',
    content: audioPy,
  },
  {
    path: 'python_simulator/tests/test_ballistics.py',
    fileName: 'test_ballistics.py',
    role: 'Модульні тести (unittest)',
    content: testBallisticsPy,
  },
];

interface PythonExportModalProps {
  open: boolean;
  onClose: () => void;
}

export const PythonExportModal: React.FC<PythonExportModalProps> = ({ open, onClose }) => {
  const [selectedPath, setSelectedPath] = useState<string>(PYTHON_FILES[2].path);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  if (!open) return null;

  const activeFile =
    PYTHON_FILES.find((f) => f.path === selectedPath) ?? PYTHON_FILES[0];
  const lineCount = activeFile.content.split('\n').length;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      window.setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard fallback not needed in headless/sandbox environments
    }
  };

  const handleDownloadFile = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = () => {
    const zipBytes = buildZipBytes(
      PYTHON_FILES.map((f) => ({ path: f.path, content: f.content }))
    );
    const copy = new Uint8Array(zipBytes.length);
    copy.set(zipBytes);
    const blob = new Blob([copy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'grom-120-python-simulator.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="python-modal-title"
    >
      <div className="w-full max-w-5xl h-[86vh] flex flex-col rounded bg-[#191e1c] border border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-[#151917] border-b border-white/10">
          <div>
            <h2
              id="python-modal-title"
              className="font-display text-lg font-semibold text-[#eef2ee]"
            >
              Python-версія тренажера (Panda3D + Tkinter)
            </h2>
            <p className="text-xs text-[#a1aba2] mt-0.5">
              Повний настільний проєкт у директорії <span className="font-mono-tabular text-[#eef2ee]">python_simulator/</span> з окремим ОС-вікном БПЛА та RK4-балістикою
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] transition-colors"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Завантажити весь ZIP</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрити вікно Python-коду"
              className="p-1.5 rounded hover:bg-white/10 text-[#a1aba2] hover:text-[#eef2ee]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* File Explorer Sidebar */}
          <aside className="w-full md:w-72 shrink-0 bg-[#151917] border-b md:border-b-0 md:border-r border-white/10 overflow-y-auto p-2.5 max-h-48 md:max-h-none">
            <div className="px-2 pb-2 text-[11px] font-medium uppercase tracking-wider text-[#a1aba2]">
              Файли проєкту ({PYTHON_FILES.length})
            </div>
            <div className="space-y-1">
              {PYTHON_FILES.map((file) => {
                const active = file.path === activeFile.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full text-left px-2.5 py-2 rounded transition-colors flex items-start gap-2 ${
                      active
                        ? 'bg-[#2a332e] text-[#eef2ee] border border-[#d99b26]/50'
                        : 'text-[#a1aba2] hover:bg-[#212825] hover:text-[#eef2ee] border border-transparent'
                    }`}
                  >
                    <FileCode2
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        active ? 'text-[#d99b26]' : 'text-[#a1aba2]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-mono-tabular font-medium truncate">
                        {file.path.replace('python_simulator/', '')}
                      </div>
                      <div className="text-[11px] text-[#a1aba2] truncate">
                        {file.role}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Code Viewer */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#111413]">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#191e1c] border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-mono-tabular text-[#eef2ee] truncate">
                  {activeFile.path}
                </span>
                <span className="text-[11px] font-mono-tabular text-[#a1aba2] whitespace-nowrap">
                  {lineCount} рядків
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#212825] hover:bg-[#2a332e] text-[#eef2ee] border border-white/10 transition-colors"
                >
                  {copiedPath === activeFile.path ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#3fb968]" />
                      <span>Скопійовано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#d99b26]" />
                      <span>Копіювати</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadFile}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-[#d99b26] hover:bg-[#e5a832] text-[#111413] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Завантажити файл</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <pre className="text-xs leading-relaxed font-mono-tabular text-[#dce3dd] whitespace-pre">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </div>
        </div>

        {/* Footer Launch Reference */}
        <div className="px-5 py-3 bg-[#151917] border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#a1aba2]">
          <div>
            <strong className="text-[#eef2ee]">Локальний запуск (Python 3.11+):</strong>{' '}
            <code className="font-mono-tabular text-[#d99b26]">
              cd python_simulator && pip install -r requirements.txt && python main.py
            </code>
          </div>
          <div>
            Тести:{' '}
            <code className="font-mono-tabular text-[#eef2ee]">
              python -m unittest discover -s tests -v
            </code>
          </div>
        </div>
      </div>
    </div>
  );
};

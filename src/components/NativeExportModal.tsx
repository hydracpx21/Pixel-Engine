import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Laptop,
  Package,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import {
  NativeExportPreset,
  NativePlatformId,
  ProjectData,
} from '../types/engine';
import {
  exportNativePlatformBundle,
  NATIVE_PLATFORM_META,
} from '../engine/nativeExporter';
import { resolveProjectSettings } from '../engine/projectStorage';
import { PixelSelect } from './PixelSelect';

interface NativeExportModalProps {
  project: ProjectData;
  onUpdateProject: (updated: ProjectData) => void;
  onClose: () => void;
  onExportSuccess?: (msg: string) => void;
}

const PLATFORM_ORDER: NativePlatformId[] = [
  'android',
  'ios',
  'windows',
  'linux',
  'macos',
];

const PLATFORM_ICONS: Record<NativePlatformId, React.ComponentType<{ className?: string }>> = {
  android: Smartphone,
  ios: Smartphone,
  windows: Laptop,
  linux: Terminal,
  macos: Laptop,
};

export const NativeExportModal: React.FC<NativeExportModalProps> = ({
  project,
  onUpdateProject,
  onClose,
  onExportSuccess,
}) => {
  const resolved = useMemo(() => resolveProjectSettings(project), [project]);
  const presets = resolved.exportPresets!;

  const [selectedPlatform, setSelectedPlatform] =
    useState<NativePlatformId>('windows');
  const [exporting, setExporting] = useState(false);
  const [lastExportMsg, setLastExportMsg] = useState<string | null>(null);

  const activePreset = presets[selectedPlatform];
  const meta = NATIVE_PLATFORM_META[selectedPlatform];

  const chunkCount = useMemo(() => {
    let total = 0;
    for (const sc of project.scenes) {
      for (const obj of sc.objects) {
        if (obj.terrain?.worldPartition?.enabled) {
          total += Object.keys(obj.terrain.worldPartition.chunks).length;
        }
      }
    }
    return total;
  }, [project.scenes]);

  const updateActivePreset = (patch: Partial<NativeExportPreset>) => {
    const nextPresets = {
      ...presets,
      [selectedPlatform]: {
        ...activePreset,
        ...patch,
      },
    };
    onUpdateProject({
      ...project,
      settings: {
        ...resolved,
        exportPresets: nextPresets,
      },
    });
  };

  const handleExportNative = async () => {
    setExporting(true);
    setLastExportMsg(null);
    try {
      const res = await exportNativePlatformBundle(
        project,
        selectedPlatform,
        activePreset
      );
      const kb = Math.max(1, Math.round(res.byteSize / 1024));
      const msg = `Pacote ${meta.label} (${res.fileName}) gerado com ${res.fileCount} arquivos (${kb} KB).`;
      setLastExportMsg(msg);
      onExportSuccess?.(msg);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-4xl h-[540px] bg-[#0B0B0E] border border-white/15 rounded-xl overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="h-11 px-5 border-b border-white/10 bg-[#070709] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-white" />
            <h2 className="font-display text-sm font-semibold text-white">
              Exportação Nativa Multiplataforma — {project.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-row min-h-0 overflow-hidden text-xs">
          {/* Left Presets List (Android, iOS, Windows, Linux, macOS — NO WEB) */}
          <aside className="w-56 border-r border-white/10 bg-[#08080B] p-2.5 flex flex-col gap-1.5 shrink-0">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Alvos Nativos
            </div>
            {PLATFORM_ORDER.map((pid) => {
              const Icon = PLATFORM_ICONS[pid];
              const pMeta = NATIVE_PLATFORM_META[pid];
              const active = selectedPlatform === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setSelectedPlatform(pid)}
                  className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-zinc-300 hover:bg-white/6 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{pMeta.label}</span>
                  </span>
                  <span
                    className={`text-[10px] font-mono-tabular ${
                      active ? 'text-[#070709]/70' : 'text-zinc-500'
                    }`}
                  >
                    {presets[pid].architecture}
                  </span>
                </button>
              );
            })}

            <div className="mt-auto p-2.5 rounded-lg bg-[#0D0D12] border border-white/10 text-[11px] text-zinc-400 space-y-1">
              <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
                <HardDrive className="w-3 h-3" />
                Conteúdo do Pacote
              </div>
              <div>Cenas: {project.scenes.length}</div>
              <div>Chunks Mundo: {chunkCount}</div>
              <div>Clipes Esqueleto: {(project.animations || []).length}</div>
              <div>Scripts C#/JS: {project.scripts.length}</div>
              <div>Modelos 3D: {(project.models || []).length}</div>
            </div>
          </aside>

          {/* Right Platform Preset Config */}
          <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-4 bg-[#0B0B0E]">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  {meta.label} — {meta.extension}
                </h3>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Backend Gráfico: {meta.runtimeName}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded bg-[#14141A] border border-white/15 font-mono-tabular text-[11px] text-zinc-200">
                {activePreset.minOsVersion}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Nome do Aplicativo
                </label>
                <input
                  type="text"
                  value={activePreset.appName}
                  onChange={(e) => updateActivePreset({ appName: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Package / Bundle Identifier
                </label>
                <input
                  type="text"
                  value={activePreset.packageIdentifier}
                  onChange={(e) =>
                    updateActivePreset({ packageIdentifier: e.target.value })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 font-mono-tabular text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Versão (Semantic)
                </label>
                <input
                  type="text"
                  value={activePreset.versionName}
                  onChange={(e) =>
                    updateActivePreset({ versionName: e.target.value })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 font-mono-tabular text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Build / Version Code
                </label>
                <input
                  type="number"
                  min={1}
                  value={activePreset.versionCode}
                  onChange={(e) =>
                    updateActivePreset({
                      versionCode: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 font-mono-tabular text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Arquitetura CPU
                </label>
                <PixelSelect
                  value={activePreset.architecture}
                  onChange={(val) =>
                    updateActivePreset({
                      architecture: val as NativeExportPreset['architecture'],
                    })
                  }
                  options={[
                    { value: 'arm64', label: 'ARM64 (aarch64)' },
                    { value: 'x86_64', label: 'x86_64 (64-bit)' },
                    ...(selectedPlatform === 'macos'
                      ? [{ value: 'universal', label: 'Universal (arm64 + x86_64)' }]
                      : []),
                  ]}
                  className="w-full h-9 px-3 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Backend Gráfico Nativo
                </label>
                <PixelSelect
                  value={activePreset.graphicsApi}
                  onChange={(val) =>
                    updateActivePreset({
                      graphicsApi: val as NativeExportPreset['graphicsApi'],
                    })
                  }
                  options={[
                    ...(selectedPlatform === 'android' ||
                    selectedPlatform === 'windows' ||
                    selectedPlatform === 'linux'
                      ? [{ value: 'vulkan', label: 'Vulkan 1.3 (Forward+)' }]
                      : []),
                    ...(selectedPlatform === 'ios' || selectedPlatform === 'macos'
                      ? [{ value: 'metal', label: 'Apple Metal / MoltenVK' }]
                      : []),
                    ...(selectedPlatform === 'windows'
                      ? [{ value: 'direct3d12', label: 'Direct3D 12' }]
                      : []),
                    ...(selectedPlatform === 'android'
                      ? [{ value: 'opengl_es3', label: 'OpenGL ES 3.2 (Compatibilidade)' }]
                      : []),
                  ]}
                  className="w-full h-9 px-3 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-lg bg-[#08080B] border border-white/10 cursor-pointer">
                <span className="text-zinc-200">Comprimir Assets res:// (DEFLATE)</span>
                <input
                  type="checkbox"
                  checked={activePreset.compressAssets}
                  onChange={(e) =>
                    updateActivePreset({ compressAssets: e.target.checked })
                  }
                  className="accent-white"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-lg bg-[#08080B] border border-white/10 cursor-pointer">
                <span className="text-zinc-200">Iniciar em Tela Cheia</span>
                <input
                  type="checkbox"
                  checked={activePreset.fullscreen}
                  onChange={(e) =>
                    updateActivePreset({ fullscreen: e.target.checked })
                  }
                  className="accent-white"
                />
              </label>
            </div>

            {lastExportMsg && (
              <div className="p-3 rounded-lg bg-[#111512] border border-white/25 text-zinc-100 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
                <span>{lastExportMsg}</span>
              </div>
            )}

            <div className="mt-auto pt-3 border-t border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                <Cpu className="w-3.5 h-3.5" />
                <span>Inclui scaffolds CMake/Gradle/Xcode + Scripts compilados + Chunks</span>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportNative()}
                className="h-9 px-5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting
                  ? 'Empacotando Build...'
                  : `Exportar Projeto ${meta.label} (.zip)`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

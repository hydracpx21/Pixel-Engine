import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  Layers,
  Package,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_GODOT_IMPORT_OPTIONS,
  executeGodotImport,
  GodotImportOptions,
  ImportInspectionSummary,
  inspectFilesForGodotImport,
  ImportedAssetBundleResult,
} from '../engine/godotImporter';
import { PixelSelect } from './PixelSelect';

interface GodotImportModalProps {
  mode: 'project' | 'assets';
  onClose: () => void;
  onImportComplete: (res: ImportedAssetBundleResult, opts: GodotImportOptions) => void;
}

export const GodotImportModal: React.FC<GodotImportModalProps> = ({
  mode,
  onClose,
  onImportComplete,
}) => {
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);
  const [summary, setSummary] = useState<ImportInspectionSummary | null>(null);
  const [options, setOptions] = useState<GodotImportOptions>(
    DEFAULT_GODOT_IMPORT_OPTIONS
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleInspect = async (files: FileList) => {
    setError(null);
    setBusy(true);
    try {
      const info = await inspectFilesForGodotImport(files);
      setSelectedFiles(files);
      setSummary(info);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao inspecionar arquivos.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedFiles) return;
    setError(null);
    setBusy(true);
    try {
      const result = await executeGodotImport(selectedFiles, options);
      onImportComplete(result, options);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro durante importação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 select-none">
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept={
          mode === 'project'
            ? '.bm,.pixelproj.json,.json,.zip,.godot,.tscn,.tres,.gd,.gdshader,.fbx,.obj,.gltf,.glb,.mtl,.bin,.tga,.anim.json'
            : '.bm,.fbx,.obj,.gltf,.glb,.mtl,.bin,.tga,.anim.json,.tscn,.tres,.png,.jpg,.jpeg,.webp,.bmp,.svg,.cs,.js,.gd,.gdshader,.zip'
        }
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleInspect(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleInspect(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <div className="w-full max-w-2xl bg-[#0C0C10] border border-white/15 rounded-xl overflow-hidden shadow-2xl flex flex-col">
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#070709] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-white" />
            <h2 className="font-display text-sm font-semibold text-white">
              {mode === 'project'
                ? 'Importar Projeto (Godot 4 / .bm / .zip / .pixelproj)'
                : 'Importar Assets sem Perdas (res://)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 text-xs">
          {/* Picker Bar */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="p-4 rounded-lg bg-[#08080B] border border-dashed border-white/20 hover:border-white/50 flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-5 h-5 text-white" />
              <span className="font-semibold text-white">
                Selecionar Arquivo(s) / .ZIP / .TSCN
              </span>
              <span className="text-[11px] text-zinc-400">
                .bm, .godot, .zip, .tscn, .gd, .pixelproj.json, .glb
              </span>
            </button>

            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="p-4 rounded-lg bg-[#08080B] border border-dashed border-white/20 hover:border-white/50 flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-5 h-5 text-white" />
              <span className="font-semibold text-white">
                Selecionar Pasta de Projeto
              </span>
              <span className="text-[11px] text-zinc-400">
                Lê manifesto de projeto, cenas .tscn e subpastas res://
              </span>
            </button>
          </div>

          {summary && (
            <div className="p-3.5 rounded-lg bg-[#08080B] border border-white/12 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-white">
                  <CheckCircle2 className="w-4 h-4 text-white" />
                  <span>{summary.title}</span>
                </div>
                <span className="text-[10px] font-mono-tabular px-2 py-0.5 rounded bg-white text-[#070709] font-semibold uppercase">
                  {summary.kind === 'godot_project'
                    ? 'GODOT 4'
                    : summary.kind === 'bm_bundle'
                    ? 'PACOTE .BM'
                    : summary.kind === 'pixel_json'
                    ? 'PIXEL JSON'
                    : summary.kind === 'zip_bundle'
                    ? 'PACOTE ZIP'
                    : 'ASSETS'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular text-zinc-300 pt-1">
                <div>Cenas: {summary.detectedFiles.scenes.length}</div>
                <div>Modelos 3D: {summary.detectedFiles.models.length}</div>
                <div>Texturas: {summary.detectedFiles.textures.length}</div>
                <div>Animações: {summary.detectedFiles.animations.length}</div>
                <div>Scripts (.gd/.cs/.js): {summary.detectedFiles.scripts.length}</div>
                <div>Outros res://: {summary.detectedFiles.other.length}</div>
              </div>
              <div className="text-[10px] font-mono-tabular text-zinc-400 pt-1 border-t border-white/10">
                Preservação sem perdas: {summary.totalRawFiles} arquivo(s) serão mantidos em res://
              </div>
            </div>
          )}

          {/* Reimport Configuration Dock */}
          <div className="p-3.5 rounded-lg bg-[#08080B] border border-white/10 flex flex-col gap-3">
            <div className="flex items-center gap-1.5 font-display font-semibold text-zinc-200">
              <Sliders className="w-3.5 h-3.5" />
              <span>Configuração de Importação (Pipeline res://)</span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <span className="block text-[11px] text-zinc-400 mb-1">
                  Pasta Destino (res://)
                </span>
                <input
                  type="text"
                  value={options.destinationFolder}
                  onChange={(e) =>
                    setOptions({ ...options, destinationFolder: e.target.value })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#060608] border border-white/12 font-mono-tabular text-white"
                />
              </div>

              <div>
                <span className="block text-[11px] text-zinc-400 mb-1">
                  Escala Global
                </span>
                <input
                  type="number"
                  step="0.1"
                  value={options.modelScale}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      modelScale: Math.max(0.01, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full h-8 px-2.5 rounded bg-[#060608] border border-white/12 font-mono-tabular text-white"
                />
              </div>

              <div>
                <span className="block text-[11px] text-zinc-400 mb-1">
                  Filtro de Texturas
                </span>
                <PixelSelect
                  value={options.textureFilter}
                  onChange={(val) =>
                    setOptions({
                      ...options,
                      textureFilter: val as 'linear' | 'nearest',
                    })
                  }
                  options={[
                    { value: 'linear', label: 'Linear Mipmap (3D PBR)' },
                    { value: 'nearest', label: 'Nearest (Pixel Art)' },
                  ]}
                  className="w-full h-8 px-2 rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                <span>Normalizar Bounds (2m)</span>
                <input
                  type="checkbox"
                  checked={options.normalizeModelBounds}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      normalizeModelBounds: e.target.checked,
                    })
                  }
                  className="accent-white"
                />
              </label>

              <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                <span>Extrair Esqueleto & Clipes</span>
                <input
                  type="checkbox"
                  checked={options.extractSkeletonAnimations}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      extractSkeletonAnimations: e.target.checked,
                    })
                  }
                  className="accent-white"
                />
              </label>

              <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                <span>Gerar Colisor na Importação</span>
                <input
                  type="checkbox"
                  checked={options.generateColliders}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      generateColliders: e.target.checked,
                    })
                  }
                  className="accent-white"
                />
              </label>

              <div className="flex items-center gap-2">
                <span className="text-zinc-400 shrink-0">Shape:</span>
                <PixelSelect
                  disabled={!options.generateColliders}
                  value={options.colliderShape}
                  onChange={(val) =>
                    setOptions({
                      ...options,
                      colliderShape: val as GodotImportOptions['colliderShape'],
                    })
                  }
                  options={[
                    { value: 'box', label: 'BoxShape3D' },
                    { value: 'sphere', label: 'SphereShape3D' },
                    { value: 'capsule', label: 'CapsuleShape3D' },
                    { value: 'mesh_bounds', label: 'MeshBounds3D' },
                  ]}
                  className="flex-1 h-7 px-2 rounded"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded bg-red-950/50 border border-red-500/35 text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-[#14141A] border border-white/15 text-zinc-300 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!selectedFiles || busy}
              onClick={() => void handleConfirmImport()}
              className="h-9 px-5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              {busy ? 'Importando...' : 'Reimportar & Carregar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

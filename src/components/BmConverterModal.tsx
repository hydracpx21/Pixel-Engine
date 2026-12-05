import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  Package,
  Upload,
  X,
} from 'lucide-react';
import { ProjectData } from '../types/engine';
import {
  BmConversionReport,
  convertBmFileToGodotZip,
  downloadProjectAsBm,
  downloadProjectAsGodotZip,
  downloadProjectGodotIni,
  formatBytes,
  importBmFileToProject,
  triggerBlobDownload,
} from '../engine/bmFormat';
import { convertGodotFilesToBmBlob } from '../engine/godotImporter';

interface BmConverterModalProps {
  activeProject?: ProjectData | null;
  onImportConvertedProject?: (project: ProjectData) => void;
  onClose: () => void;
}

export const BmConverterModal: React.FC<BmConverterModalProps> = ({
  activeProject,
  onImportConvertedProject,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BmConversionReport | null>(null);
  const [lastConvertedProject, setLastConvertedProject] =
    useState<ProjectData | null>(null);

  const bmToGodotRef = useRef<HTMLInputElement>(null);
  const bmImportRef = useRef<HTMLInputElement>(null);
  const godotZipToBmRef = useRef<HTMLInputElement>(null);
  const godotFolderToBmRef = useRef<HTMLInputElement>(null);

  const runAction = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha durante a conversão.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 select-none"
      onClick={onClose}
    >
      {/* Hidden inputs */}
      <input
        ref={bmToGodotRef}
        type="file"
        accept=".bm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void runAction(async () => {
            const { blob, report: rep, project } =
              await convertBmFileToGodotZip(f);
            triggerBlobDownload(blob, rep.outputName);
            setReport(rep);
            setLastConvertedProject(project);
          });
        }}
      />
      <input
        ref={bmImportRef}
        type="file"
        accept=".bm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void runAction(async () => {
            const { project, entries } = await importBmFileToProject(f);
            setLastConvertedProject(project);
            setReport({
              sourceName: f.name,
              outputName: `${project.name} (carregado)`,
              outputBytes: f.size,
              projectName: project.name,
              sceneCount: project.scenes.length,
              materialCount: project.materials.length,
              scriptCount: project.scripts.length,
              pluginCount: (project.plugins || []).length,
              rawFileCount: (project.projectFiles || []).length,
              entries,
            });
            if (onImportConvertedProject) {
              onImportConvertedProject(project);
            }
          });
        }}
      />
      <input
        ref={godotZipToBmRef}
        type="file"
        multiple
        accept=".zip,.godot,.tscn,.tres,.gd,.gdshader,.cs,.js,.glb,.gltf,.fbx,.obj,.png,.jpg,.jpeg,.webp,.cfg,.json"
        className="hidden"
        onChange={(e) => {
          const list = e.target.files;
          if (!list || list.length === 0) return;
          const dt = new DataTransfer();
          for (const f of Array.from(list)) dt.items.add(f);
          e.target.value = '';
          void runAction(async () => {
            const { blob, report: rep, project } =
              await convertGodotFilesToBmBlob(dt.files);
            triggerBlobDownload(blob, rep.outputName);
            setReport(rep);
            setLastConvertedProject(project);
          });
        }}
      />
      <input
        ref={godotFolderToBmRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          const list = e.target.files;
          if (!list || list.length === 0) return;
          const dt = new DataTransfer();
          for (const f of Array.from(list)) dt.items.add(f);
          e.target.value = '';
          void runAction(async () => {
            const { blob, report: rep, project } =
              await convertGodotFilesToBmBlob(dt.files);
            triggerBlobDownload(blob, rep.outputName);
            setReport(rep);
            setLastConvertedProject(project);
          });
        }}
      />

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] bg-[#0B0B10] border border-white/15 rounded-lg overflow-hidden shadow-2xl flex flex-col text-xs"
      >
        <div className="px-4 py-3 border-b border-white/10 bg-[#07070A] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight className="w-4 h-4 text-white shrink-0" />
            <h2 className="font-display text-sm font-semibold text-white truncate">
              Formato .bm ↔ Godot 4 (.godot / .tscn / .tres)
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

        <div className="p-4 overflow-y-auto flex flex-col gap-3.5">
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            O formato binário <span className="font-mono-tabular text-zinc-200">.bm</span>{' '}
            (cabeçalho <span className="font-mono-tabular text-zinc-200">PXBM v1</span>)
            empacota projeto, cenas <span className="font-mono-tabular">.tscn</span>,
            materiais <span className="font-mono-tabular">.tres</span>, scripts, plugins e
            100% dos arquivos originais <span className="font-mono-tabular">res://</span>{' '}
            sem perdas, com conversão bidirecional para projetos Godot 4.
          </p>

          {/* Active project quick export */}
          {activeProject && (
            <div className="p-3 rounded bg-[#08080C] border border-white/12 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-semibold text-white truncate">
                  Projeto Atual: {activeProject.name}
                </span>
                <span className="text-[10px] font-mono-tabular text-zinc-400 shrink-0">
                  {activeProject.scenes.length} cena(s) ·{' '}
                  {(activeProject.projectFiles || []).length} res:// brutos
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      const rep = await downloadProjectAsBm(activeProject);
                      setReport(rep);
                    })
                  }
                  className="h-9 px-3 rounded bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar .bm
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      const rep = await downloadProjectAsGodotZip(activeProject);
                      setReport(rep);
                    })
                  }
                  className="h-9 px-3 rounded bg-[#16161F] border border-white/15 text-white hover:bg-white hover:text-[#070709] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Package className="w-3.5 h-3.5" />
                  Exportar Godot 4 (.zip)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => downloadProjectGodotIni(activeProject)}
                  className="h-9 px-3 rounded bg-[#16161F] border border-white/15 text-zinc-200 hover:text-white hover:border-white/35 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Baixar project.godot
                </button>
              </div>
            </div>
          )}

          {/* Bidirectional file converter */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded bg-[#08080C] border border-white/12 flex flex-col gap-2">
              <div className="font-display font-semibold text-white">
                .bm → Projeto Godot 4 (.godot)
              </div>
              <p className="text-[11px] text-zinc-400">
                Converte um arquivo .bm em um pacote ZIP pronto para abrir no Godot 4
                (project.godot v5, .tscn, .tres, scripts, addons e arquivos res://).
              </p>
              <div className="flex flex-col gap-1.5 mt-auto pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => bmToGodotRef.current?.click()}
                  className="h-8 px-3 rounded bg-[#16161F] border border-white/15 hover:bg-white hover:text-[#070709] text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Selecionar .bm e Converter
                </button>
                {onImportConvertedProject && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => bmImportRef.current?.click()}
                    className="h-8 px-3 rounded bg-transparent border border-white/12 hover:border-white/35 text-zinc-300 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Abrir .bm na Engine
                  </button>
                )}
              </div>
            </div>

            <div className="p-3 rounded bg-[#08080C] border border-white/12 flex flex-col gap-2">
              <div className="font-display font-semibold text-white">
                Godot 4 (.godot / Pasta / ZIP) → .bm
              </div>
              <p className="text-[11px] text-zinc-400">
                Empacota um projeto Godot 4 inteiro em um único arquivo .bm
                preservando 100% dos arquivos originais sem perdas.
              </p>
              <div className="flex flex-col gap-1.5 mt-auto pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => godotZipToBmRef.current?.click()}
                  className="h-8 px-3 rounded bg-[#16161F] border border-white/15 hover:bg-white hover:text-[#070709] text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Selecionar .zip / .godot / .tscn
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => godotFolderToBmRef.current?.click()}
                  className="h-8 px-3 rounded bg-transparent border border-white/12 hover:border-white/35 text-zinc-300 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Selecionar Pasta Godot 4
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200">
              {error}
            </div>
          )}

          {report && (
            <div className="p-3 rounded bg-[#090B0E] border border-white/18 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-white font-semibold truncate">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{report.outputName}</span>
                </div>
                <span className="text-[10px] font-mono-tabular text-zinc-300 shrink-0">
                  {formatBytes(report.outputBytes)}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono-tabular text-zinc-300">
                <div>Cenas: {report.sceneCount}</div>
                <div>Materiais: {report.materialCount}</div>
                <div>Scripts: {report.scriptCount}</div>
                <div>Plugins: {report.pluginCount}</div>
                <div>res://: {report.rawFileCount}</div>
              </div>
              {lastConvertedProject && onImportConvertedProject && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onImportConvertedProject(lastConvertedProject);
                      onClose();
                    }}
                    className="h-7 px-3 rounded bg-white text-[#070709] font-semibold text-[11px] hover:bg-zinc-200 cursor-pointer"
                  >
                    Abrir Projeto Convertido
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

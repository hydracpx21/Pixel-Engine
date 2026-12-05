import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Code2,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Mountain,
  Package,
  Palette,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AnimationClipAsset,
  MaterialAsset,
  ModelAsset,
  ProjectFileEntry,
  SceneData,
  ScriptAsset,
  TextureAsset,
} from '../types/engine';
import { AddEntityPreset } from './HierarchyPanel';
import { formatBytes, triggerBlobDownload } from '../engine/bmFormat';
import {
  ACCEPTED_MODEL_IMPORT_EXTENSIONS,
  isImageFileName,
  isZipFileName,
} from '../engine/modelLoader';

export type AssetFolder =
  | 'All'
  | 'Models'
  | 'Textures'
  | 'Materials'
  | 'Animations'
  | 'Scenes'
  | 'Scripts'
  | 'World'
  | 'RawFiles';

interface AssetsBrowserPanelProps {
  materials: MaterialAsset[];
  scripts: ScriptAsset[];
  scenes: SceneData[];
  animations?: AnimationClipAsset[];
  models: ModelAsset[];
  textures: TextureAsset[];
  projectFiles?: ProjectFileEntry[];
  activeSceneId: string;
  selectedObjectId: string | null;
  onSpawnPrimitive: (preset: AddEntityPreset) => void;
  onSpawnImportedModel: (modelId: string) => void;
  onImportModelFiles: (files: FileList) => void;
  onDeleteModel: (modelId: string) => void;
  onApplyMaterial: (materialId: string) => void;
  onApplyTexture: (textureId: string) => void;
  onImportTextureFiles: (files: FileList) => void;
  onDeleteTexture: (textureId: string) => void;
  onOpenMaterialEditor: () => void;
  onOpenScript: (scriptId: string) => void;
  onOpenAnimationClip?: (clipId: string) => void;
  onOpenAnimationStudio?: () => void;
  onCreateAnimationClip?: () => void;
  onOpenGodotImport?: () => void;
  onSelectScene: (sceneId: string) => void;
  onClose?: () => void;
  hideHeader?: boolean;
}

const FOLDERS: AssetFolder[] = [
  'All',
  'Models',
  'Textures',
  'Materials',
  'Animations',
  'Scenes',
  'Scripts',
  'World',
  'RawFiles',
];

const PRIMITIVE_ASSETS: { label: string; preset: AddEntityPreset }[] = [
  { label: 'Cubo', preset: 'box' },
  { label: 'Esfera', preset: 'sphere' },
  { label: 'Cilindro', preset: 'cylinder' },
  { label: 'Cone', preset: 'cone' },
  { label: 'Cápsula', preset: 'capsule' },
  { label: 'Torus', preset: 'torus' },
  { label: 'Plano', preset: 'plane' },
];

export const AssetsBrowserPanel: React.FC<AssetsBrowserPanelProps> = ({
  materials,
  scripts,
  scenes,
  animations = [],
  models,
  textures,
  projectFiles = [],
  activeSceneId,
  selectedObjectId,
  onSpawnPrimitive,
  onSpawnImportedModel,
  onImportModelFiles,
  onDeleteModel,
  onApplyMaterial,
  onApplyTexture,
  onImportTextureFiles,
  onDeleteTexture,
  onOpenMaterialEditor,
  onOpenScript,
  onOpenAnimationClip,
  onOpenAnimationStudio,
  onCreateAnimationClip,
  onOpenGodotImport,
  onSelectScene,
  onClose,
  hideHeader = false,
}) => {
  const [folder, setFolder] = useState<AssetFolder>('All');
  const [query, setQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [previewFile, setPreviewFile] = useState<ProjectFileEntry | null>(null);

  const modelInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);

  const matches = (name: string) =>
    !query.trim() || name.toLowerCase().includes(query.toLowerCase());

  const showFolderOverview = folder === 'All' && !query.trim();

  const visibleImportedModels = useMemo(
    () =>
      folder === 'Models' || folder === 'All'
        ? models.filter((m) => matches(m.name))
        : [],
    [folder, query, models]
  );

  const visiblePrimitives = useMemo(
    () =>
      folder === 'Models' || (folder === 'All' && query.trim())
        ? PRIMITIVE_ASSETS.filter((m) => matches(m.label))
        : [],
    [folder, query]
  );

  const visibleMaterials = useMemo(
    () =>
      folder === 'Materials' || (folder === 'All' && query.trim())
        ? materials.filter((m) => matches(m.name))
        : [],
    [folder, query, materials]
  );

  const visibleScripts = useMemo(
    () =>
      folder === 'Scripts' || (folder === 'All' && query.trim())
        ? scripts.filter((s) => matches(s.name))
        : [],
    [folder, query, scripts]
  );

  const visibleTextures = useMemo(
    () =>
      folder === 'Textures' || folder === 'All'
        ? textures.filter((t) => matches(t.name))
        : [],
    [folder, query, textures]
  );

  const visibleScenes = useMemo(
    () =>
      folder === 'Scenes' || (folder === 'All' && query.trim())
        ? scenes.filter((sc) => matches(sc.name))
        : [],
    [folder, query, scenes]
  );

  const visibleAnimations = useMemo(
    () =>
      folder === 'Animations' || (folder === 'All' && query.trim())
        ? animations.filter((a) => matches(a.name))
        : [],
    [folder, query, animations]
  );

  const worldChunkFiles = useMemo(() => {
    const list: { key: string; sceneName: string; segments: number; nonZero: number }[] = [];
    for (const sc of scenes) {
      for (const obj of sc.objects) {
        if (obj.terrain?.worldPartition?.enabled) {
          for (const [key, deltas] of Object.entries(obj.terrain.worldPartition.chunks)) {
            if (matches(`chunk_${key}.json`)) {
              list.push({
                key,
                sceneName: sc.name,
                segments: obj.terrain.worldPartition.segmentsPerChunk,
                nonZero: deltas.filter((v) => Math.abs(v) > 0.01).length,
              });
            }
          }
        }
      }
    }
    return list;
  }, [scenes, query]);

  const handleDropFiles = (files: FileList) => {
    const all = Array.from(files);
    const hasModelOrZip = all.some((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase();
      return (
        isZipFileName(f.name) ||
        ext === 'fbx' ||
        ext === 'obj' ||
        ext === 'gltf' ||
        ext === 'glb' ||
        ext === 'mtl' ||
        ext === 'bin'
      );
    });

    // When a drop contains any 3D model, .zip, .mtl, or .bin, forward ALL files together
    // so companion textures and materials are automatically paired with the model.
    if (hasModelOrZip) {
      onImportModelFiles(files);
      return;
    }

    const textureFiles = all.filter(
      (f) => f.type.startsWith('image/') || isImageFileName(f.name)
    );
    if (textureFiles.length > 0) {
      const dt = new DataTransfer();
      textureFiles.forEach((f) => dt.items.add(f));
      onImportTextureFiles(dt.files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          handleDropFiles(e.dataTransfer.files);
        }
      }}
      className={`bg-[#0B0B0E] ${
        hideHeader ? '' : 'border rounded-lg'
      } flex flex-col overflow-hidden h-full select-none transition-colors ${
        dragActive ? 'border-white' : 'border-white/10'
      }`}
    >
      <input
        ref={modelInputRef}
        type="file"
        accept={ACCEPTED_MODEL_IMPORT_EXTENSIONS}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onImportModelFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={textureInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onImportTextureFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Header with inline search & import actions */}
      <div className="min-h-9 px-3 py-1 border-b border-white/10 flex items-center justify-between gap-2.5 shrink-0 bg-[#0B0B0F] overflow-x-auto no-scrollbar">
        {!hideHeader && (
          <div className="flex items-center gap-2 shrink-0">
            <Box className="w-3.5 h-3.5 text-zinc-300" />
            <span className="font-display text-xs font-semibold text-white whitespace-nowrap">
              Assets Browser
            </span>
          </div>
        )}

        <div className="relative flex-1 min-w-[140px] max-w-md">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar ou arraste .zip, .glb, .gltf, .fbx, .obj, .mtl, texturas..."
            className="w-full h-7 pl-8 pr-2.5 rounded-[3px] bg-[#060608] border border-white/12 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenGodotImport && (
            <button
              type="button"
              onClick={onOpenGodotImport}
              title="Importar Assets / Projeto (.zip, .tscn, .fbx, .glb, .anim.json)"
              className="h-7 px-2.5 rounded-[3px] bg-[#14141A] border border-white/15 text-zinc-200 hover:text-white hover:border-white/40 text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-3 h-3" />
              Pacote / ZIP
            </button>
          )}
          <button
            type="button"
            onClick={() => modelInputRef.current?.click()}
            title="Importar Modelo 3D ou ZIP com texturas/materiais (.zip, .glb, .gltf, .fbx, .obj, .mtl, .png, .tga). Blender: exporte como glTF 2.0 (.glb) ou FBX."
            className="h-7 px-2.5 rounded-[3px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3 h-3" />
            Modelo 3D
          </button>
          <button
            type="button"
            onClick={() => textureInputRef.current?.click()}
            title="Importar Textura (.png, .jpg, .webp, .bmp). Suporta texturas 4K."
            className="h-7 px-2.5 rounded-[3px] bg-[#14141A] border border-white/15 text-zinc-200 hover:text-white hover:border-white/40 text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ImageIcon className="w-3 h-3" />
            Textura
          </button>
          {onClose && !hideHeader && (
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-white p-1 hover:bg-white/10 cursor-pointer"
              title="Recolher Assets Browser"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal split: Folder Tree + Asset Grid */}
      <div className="flex-1 flex flex-row overflow-hidden min-h-0">
        <div className="w-36 sm:w-44 md:w-48 border-r border-white/10 py-1.5 overflow-y-auto shrink-0 bg-[#08080B]">
          {FOLDERS.map((f) => {
            const active = folder === f;
            const label =
              f === 'All'
                ? 'res://'
                : f === 'RawFiles'
                ? 'Arquivos (res://)'
                : f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFolder(f)}
                className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between border-l-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-l-white bg-[#131318] text-white font-semibold'
                    : 'border-l-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#0E0E13]'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  {active ? (
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-white" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                  )}
                  <span className="truncate">{label}</span>
                </span>
                {f === 'Models' && models.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {models.length}
                  </span>
                )}
                {f === 'Textures' && textures.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {textures.length}
                  </span>
                )}
                {f === 'Materials' && materials.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {materials.length}
                  </span>
                )}
                {f === 'Animations' && animations.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {animations.length}
                  </span>
                )}
                {f === 'Scripts' && scripts.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {scripts.length}
                  </span>
                )}
                {f === 'World' && worldChunkFiles.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {worldChunkFiles.length}
                  </span>
                )}
                {f === 'RawFiles' && projectFiles.length > 0 && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {projectFiles.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex-1 p-2.5 overflow-y-auto">
          <div className="grid grid-cols-4 gap-2">
            {showFolderOverview && (
              <>
                <button
                  type="button"
                  onClick={() => setFolder('Models')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Folder className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Models ({models.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('Materials')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <div
                      className="w-8 h-8 rounded-full border border-white/25"
                      style={{
                        background:
                          'radial-gradient(circle at 32% 28%, #a1a1aa 0%, #3f3f46 45%, #09090b 100%)',
                      }}
                    />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Materials ({materials.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('Textures')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <ImageIcon className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Textures ({textures.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('Animations')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Activity className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Animations ({animations.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('Scripts')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Code2 className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Scripts ({scripts.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('Scenes')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Layers className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    Scenes ({scenes.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFolder('World')}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Mountain className="w-7 h-7 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center">
                    World Chunks ({worldChunkFiles.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenGodotImport ? onOpenGodotImport() : modelInputRef.current?.click()
                  }
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-dashed border-white/25 hover:border-white/60 flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                    <Upload className="w-6 h-6 text-zinc-300 group-hover:text-white" />
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center font-medium">
                    + Importar Assets
                  </span>
                </button>
              </>
            )}

            {/* Folder Action Headers (Models / Materials / Animations) */}
            {folder === 'Models' && (
              <div className="col-span-4 px-2.5 py-2 rounded-[3px] bg-[#0D0D12] border border-white/12 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300 font-medium">
                  Malhas 3D e Primitivas (<span className="font-mono-tabular">{models.length}</span> importados)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => modelInputRef.current?.click()}
                    className="h-6 px-2.5 rounded-[2px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Importar .FBX / .OBJ / .GLTF / .GLB
                  </button>
                </div>
              </div>
            )}

            {folder === 'Materials' && (
              <div className="col-span-4 px-2.5 py-2 rounded-[3px] bg-[#0D0D12] border border-white/12 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300 font-medium">
                  Materiais PBR & Shaders GLSL ({materials.length})
                </span>
                <button
                  type="button"
                  onClick={onOpenMaterialEditor}
                  className="h-6 px-2.5 rounded-[2px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Palette className="w-3 h-3" />
                  Abrir Editor de Materiais & Shaders
                </button>
              </div>
            )}

            {folder === 'Animations' && (
              <div className="col-span-4 px-2.5 py-2 rounded-[3px] bg-[#0D0D12] border border-white/12 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-white font-semibold">
                    AnimationPlayer & AnimationTree
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Clipes, trilhas e state machines em res://animations
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onCreateAnimationClip && (
                    <button
                      type="button"
                      onClick={onCreateAnimationClip}
                      className="h-6 px-2.5 rounded-[2px] bg-[#15151C] border border-white/20 text-zinc-100 hover:border-white/45 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Novo Clipe
                    </button>
                  )}
                  {onOpenAnimationStudio && (
                    <button
                      type="button"
                      onClick={onOpenAnimationStudio}
                      className="h-6 px-2.5 rounded-[2px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Activity className="w-3 h-3" />
                      Abrir Estúdio de Animação
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Real Imported 3D Models (FBX, OBJ, GLTF, GLB) */}
            {visibleImportedModels.map((mod) => (
              <div
                key={mod.id}
                className="relative group p-2 rounded-[3px] bg-[#0D0D12] border border-white/15 hover:border-white/45 flex flex-col items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => onSpawnImportedModel(mod.id)}
                  title={`Adicionar ${mod.name} (${mod.triangleCount.toLocaleString('pt-BR')} tris) à cena`}
                  className="w-full flex flex-col items-center gap-1.5 cursor-pointer"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#14141B] flex flex-col items-center justify-between pt-3 pb-1.5">
                    <Box className="w-7 h-7 text-white" />
                    <span className="text-[9px] font-mono-tabular text-zinc-300 uppercase tracking-wider">
                      {mod.format}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-200 truncate w-full text-center font-medium">
                    {mod.name}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteModel(mod.id)}
                  title="Remover modelo"
                  className="absolute top-1.5 right-1.5 p-1 bg-black/75 text-zinc-400 hover:text-red-400 opacity-0 group-hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Geometric Primitives */}
            {visiblePrimitives.map((m) => (
              <button
                key={m.preset}
                type="button"
                onClick={() => onSpawnPrimitive(m.preset)}
                title={`Adicionar primitiva ${m.label} à cena`}
                className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                  <Box className="w-7 h-7 text-zinc-300" />
                </div>
                <span className="text-[11px] text-zinc-300 truncate w-full text-center">
                  {m.label}
                </span>
              </button>
            ))}

            {/* Real Imported Textures */}
            {visibleTextures.map((tex) => (
              <div
                key={tex.id}
                className="relative group p-2 rounded-[3px] bg-[#0D0D12] border border-white/12 hover:border-white/40 flex flex-col items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => onApplyTexture(tex.id)}
                  title={
                    selectedObjectId
                      ? `Aplicar textura ${tex.name} no objeto selecionado`
                      : `Selecione um objeto para aplicar ${tex.name}`
                  }
                  className="w-full flex flex-col items-center gap-1.5 cursor-pointer"
                >
                  <div className="w-full aspect-square rounded-[2px] overflow-hidden border border-white/10 bg-[#131319]">
                    <img
                      src={tex.dataUrl}
                      alt={tex.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="text-[11px] text-zinc-300 truncate w-full text-center">
                    {tex.name}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTexture(tex.id)}
                  title="Remover textura"
                  className="absolute top-1.5 right-1.5 p-1 bg-black/75 text-zinc-400 hover:text-red-400 opacity-0 group-hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}

            {folder === 'Textures' && textures.length === 0 && (
              <button
                type="button"
                onClick={() => textureInputRef.current?.click()}
                className="col-span-4 p-4 rounded-[3px] bg-[#0D0D12] border border-dashed border-white/15 hover:border-white/40 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <ImageIcon className="w-6 h-6" />
                <span className="text-xs font-medium">
                  Clique para importar texturas (.png, .jpg, .webp)
                </span>
              </button>
            )}

            {/* Materials */}
            {visibleMaterials.map((mat) => (
              <button
                key={mat.id}
                type="button"
                onClick={() => {
                  if (selectedObjectId) {
                    onApplyMaterial(mat.id);
                  } else {
                    onOpenMaterialEditor();
                  }
                }}
                title={
                  selectedObjectId
                    ? `Aplicar ${mat.name} ao objeto selecionado`
                    : `Editar ${mat.name}`
                }
                className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                  <div
                    className="w-8 h-8 rounded-full border border-white/25"
                    style={{
                      background: `radial-gradient(circle at 30% 30%, #ffffff55 0%, ${mat.color} 55%, #09090b 100%)`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-zinc-300 truncate w-full text-center">
                  {mat.name}
                </span>
              </button>
            ))}

            {/* Scripts */}
            {visibleScripts.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onOpenScript(sc.id)}
                title={`Abrir ${sc.name} no editor`}
                className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/35 flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex items-center justify-center">
                  <Code2 className="w-7 h-7 text-zinc-200" />
                </div>
                <span className="text-[11px] text-zinc-300 truncate w-full text-center">
                  {sc.name}
                </span>
              </button>
            ))}

            {/* Skeletal & Godot AnimationPlayer Clips */}
            {visibleAnimations.map((clip) => (
              <button
                key={clip.id}
                type="button"
                onClick={() => onOpenAnimationClip?.(clip.id)}
                title={`${clip.resourcePath || clip.name} (${clip.duration.toFixed(2)}s · ${clip.source}) — Editar no AnimationPlayer`}
                className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/12 hover:border-white/45 flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <div className="w-full aspect-square rounded-[2px] bg-[#14141B] flex flex-col items-center justify-between pt-3 pb-1.5">
                  <Activity className="w-6 h-6 text-zinc-200 group-hover:text-white" />
                  <span className="text-[9px] font-mono-tabular text-zinc-400 uppercase tracking-wider">
                    {clip.duration.toFixed(1)}s · {clip.source}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-200 truncate w-full text-center font-medium">
                  {clip.name}
                </span>
              </button>
            ))}

            {/* World Partition Chunks */}
            {folder === 'World' &&
              worldChunkFiles.map((chunk) => (
                <div
                  key={`${chunk.sceneName}_${chunk.key}`}
                  className="p-2 rounded-[3px] bg-[#0D0D12] border border-white/10 flex flex-col items-center gap-1.5"
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#131319] flex flex-col items-center justify-center">
                    <Mountain className="w-6 h-6 text-zinc-300" />
                    <span className="mt-1 text-[9px] font-mono-tabular text-zinc-400">
                      {chunk.segments}×{chunk.segments}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-300 truncate w-full text-center font-mono-tabular">
                    chunk_{chunk.key}.json
                  </span>
                </div>
              ))}

            {folder === 'World' && worldChunkFiles.length === 0 && (
              <div className="col-span-4 p-4 rounded-[3px] bg-[#0D0D12] border border-white/10 text-center text-xs text-zinc-400">
                Nenhum chunk esculpido em disco ainda. Ative World Partition em um Terreno para salvar chunks em res://world/chunks.
              </div>
            )}

            {/* Scenes */}
            {visibleScenes.map((sc) => {
              const isActive = sc.id === activeSceneId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectScene(sc.id)}
                  className={`p-2 rounded-[3px] border flex flex-col items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-[#171720] text-white border-white border-b-2'
                      : 'bg-[#0D0D12] border-white/10 hover:border-white/35 text-zinc-300'
                  }`}
                >
                  <div className="w-full aspect-square rounded-[2px] bg-[#121218] flex flex-col items-center justify-between pt-3 pb-1.5">
                    <Layers className={`w-7 h-7 ${isActive ? 'text-white' : 'text-zinc-400'}`} />
                    <span className="text-[9px] font-mono-tabular text-zinc-400 uppercase">
                      {isActive ? 'ATIVA' : 'CENA'}
                    </span>
                  </div>
                  <span className="text-[11px] truncate w-full text-center font-medium">
                    {sc.name}
                  </span>
                </button>
              );
            })}
            {/* Lossless Preserved Raw res:// Files (Godot 4 / .bm imports) */}
            {folder === 'RawFiles' && (
              <div className="col-span-4 flex flex-col gap-1">
                {projectFiles.length === 0 ? (
                  <div className="p-4 rounded-[3px] bg-[#0D0D12] border border-white/10 text-center text-xs text-zinc-400">
                    Nenhum arquivo bruto importado ainda. Ao importar um projeto Godot 4 (.zip/pasta) ou .bm, 100% dos arquivos originais ficam preservados aqui.
                  </div>
                ) : (
                  projectFiles
                    .filter((pf) => matches(pf.path))
                    .map((pf) => (
                      <div
                        key={pf.path}
                        className="px-2.5 py-1.5 rounded-[3px] bg-[#0D0D12] border border-white/10 hover:border-white/25 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => pf.encoding === 'utf8' && setPreviewFile(pf)}
                          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className="font-mono-tabular text-zinc-200 truncate">
                            {pf.path}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] font-mono-tabular text-zinc-500">
                            {formatBytes(pf.size)}
                          </span>
                          <button
                            type="button"
                            title="Baixar arquivo original"
                            onClick={() => {
                              const fileName = pf.path.split('/').pop() || 'file';
                              if (pf.encoding === 'utf8') {
                                triggerBlobDownload(
                                  new Blob([pf.content], { type: pf.mimeType }),
                                  fileName
                                );
                              } else {
                                const bin = atob(pf.content);
                                const arr = new Uint8Array(bin.length);
                                for (let i = 0; i < bin.length; i++) {
                                  arr[i] = bin.charCodeAt(i);
                                }
                                triggerBlobDownload(
                                  new Blob([arr], { type: pf.mimeType }),
                                  fileName
                                );
                              }
                            }}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline preview modal for raw UTF-8 res:// files */}
      {previewFile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewFile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[80dvh] bg-[#0B0B10] border border-white/18 rounded-lg flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-3.5 py-2 border-b border-white/10 bg-[#07070A] flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs text-white truncate">
                {previewFile.path}
              </span>
              <button
                type="button"
                onClick={() => setPreviewFile(null)}
                className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-3 text-[11px] font-mono-tabular text-zinc-200 whitespace-pre-wrap break-words">
              {previewFile.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

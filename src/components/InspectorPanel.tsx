import React, { useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  ImagePlus,
  Lock,
  Palette,
  Plus,
  Sliders,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  AnimationClipAsset,
  BlueprintAsset,
  ColliderShape,
  DimensionMode,
  GameObject,
  GeometryKind,
  MaterialAsset,
  MetricScaleCategory,
  ModelAsset,
  ScriptAsset,
  ShaderPreset,
  TextureAsset,
} from '../types/engine';
import { createDefaultWorldPartition } from '../engine/worldStreaming';
import { PixelSelect } from './PixelSelect';
import { PixelColorPicker } from './PixelColorPicker';
import {
  createDefaultAnimationPlayer,
  createDefaultAnimationTree,
} from '../engine/skeletalAnimation';
import { getGodotNodeClass } from '../engine/bmFormat';
import { ACCEPTED_MODEL_IMPORT_EXTENSIONS } from '../engine/modelLoader';
import {
  computeRealWorldMetricScale,
  METRIC_PRESET_LABELS,
} from '../engine/metricScale';
import {
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
} from '../engine/templates';

interface InspectorPanelProps {
  selectedObject: GameObject | null;
  allObjects: GameObject[];
  materials: MaterialAsset[];
  models: ModelAsset[];
  textures: TextureAsset[];
  animations?: AnimationClipAsset[];
  blueprints?: BlueprintAsset[];
  scripts?: ScriptAsset[];
  dimension?: DimensionMode;
  defaultGravityY: number;
  onUpdateObject: (updated: GameObject) => void;
  onUpdateMaterial?: (updated: MaterialAsset) => void;
  onCreateMaterial?: (mat: MaterialAsset, assignToSelected?: boolean) => void;
  onImportModelFiles: (files: FileList, attachToSelected?: boolean) => void;
  onImportTextureFiles: (files: FileList, attachToSelected?: boolean) => void;
  onOpenMaterialEditor: (materialId?: string) => void;
  onOpenScript?: (scriptId: string) => void;
  onOpenAnimationStudio?: () => void;
  onOpenBlueprintEditor?: (blueprintId?: string) => void;
  onClose?: () => void;
  fullWidth?: boolean;
  hideHeader?: boolean;
}

const NumberField: React.FC<{
  label: string;
  value: number;
  step?: number;
  disabled?: boolean;
  onChange: (val: number) => void;
}> = ({ label, value, step = 0.1, disabled = false, onChange }) => (
  <div className="flex items-center gap-1.5 bg-[#060608] border border-white/12 rounded px-2 h-7">
    <span className="text-[10px] font-mono-tabular text-zinc-400 shrink-0">
      {label}
    </span>
    <input
      type="number"
      step={step}
      disabled={disabled}
      value={Number.isFinite(value) ? Number(value.toFixed(3)) : 0}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-full bg-transparent text-xs font-mono-tabular text-zinc-100 focus:outline-none text-right disabled:opacity-50"
    />
  </div>
);

const SectionHeader: React.FC<{
  title: string;
  open: boolean;
  onToggle: () => void;
  onRemove?: () => void;
}> = ({ title, open, onToggle, onRemove }) => (
  <div className="flex items-center justify-between py-1.5">
    <button
      type="button"
      onClick={onToggle}
      className="flex items-center gap-1.5 text-xs font-display font-semibold text-white cursor-pointer"
    >
      {open ? (
        <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
      ) : (
        <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
      )}
      {title}
    </button>
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        className="text-zinc-500 hover:text-red-400 cursor-pointer"
        title="Remover componente"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  selectedObject,
  allObjects,
  materials,
  models,
  textures,
  animations = [],
  blueprints = [],
  scripts = [],
  dimension = '3D',
  defaultGravityY,
  onUpdateObject,
  onUpdateMaterial,
  onCreateMaterial,
  onImportModelFiles,
  onImportTextureFiles,
  onOpenMaterialEditor,
  onOpenScript,
  onOpenAnimationStudio,
  onOpenBlueprintEditor,
  onClose,
  fullWidth = false,
  hideHeader = false,
}) => {
  const [addCompOpen, setAddCompOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [subMeshesOpen, setSubMeshesOpen] = useState(false);
  const [inlineMatOpen, setInlineMatOpen] = useState(true);
  const [inlineMatMapsOpen, setInlineMatMapsOpen] = useState(false);
  const [openSections, setOpenSections] = useState({
    transform: true,
    mesh: true,
    physics: true,
  });

  const modelInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const addComponent = (
    comp:
      | 'mesh'
      | 'rigidbody'
      | 'collider'
      | 'skeleton'
      | 'animationPlayer'
      | 'animationTree'
      | 'blueprint'
      | 'script'
  ) => {
    if (!selectedObject || locked) return;
    const copy: GameObject = { ...selectedObject };
    if (comp === 'mesh' && !copy.mesh) {
      copy.mesh = {
        geometry: models[0] ? 'imported_model' : 'box',
        modelId: models[0]?.id,
        materialId: materials[0]?.id || '',
        castShadow: true,
        receiveShadow: true,
        useModelMaterials: true,
        normalizeScale: true,
      };
    } else if (comp === 'rigidbody' && !copy.rigidbody) {
      copy.rigidbody = {
        enabled: true,
        bodyType: 'dynamic',
        mass: 1,
        useGravity: true,
        drag: 0.1,
        bounciness: 0.2,
      };
      if (!copy.collider) {
        copy.collider = {
          shape: 'box',
          size: { x: 1, y: 1, z: 1 },
          radius: 0.5,
          isTrigger: false,
          friction: 0.5,
          layer: 0,
          collisionMask: 255,
        };
      }
    } else if (comp === 'collider' && !copy.collider) {
      copy.collider = {
        shape: 'box',
        size: { x: 1, y: 1, z: 1 },
        radius: 0.5,
        isTrigger: false,
        friction: 0.5,
        layer: 0,
        collisionMask: 255,
      };
    } else if (comp === 'skeleton' && !copy.skeletonRig) {
      copy.skeletonRig = {
        enabled: true,
        rigType: 'biped',
        showSkeleton: true,
        activeClipId: animations[0]?.id,
        playing: true,
        loop: true,
        speed: 1,
        bonePoses: {},
      };
    } else if (comp === 'animationPlayer' && !copy.animationPlayer) {
      copy.animationPlayer = createDefaultAnimationPlayer(animations);
    } else if (comp === 'animationTree' && !copy.animationTree) {
      if (!copy.animationPlayer) {
        copy.animationPlayer = createDefaultAnimationPlayer(animations);
      }
      copy.animationTree = createDefaultAnimationTree(animations);
    } else if (comp === 'blueprint' && !copy.blueprint) {
      copy.blueprint = {
        blueprintId: blueprints[0]?.id || '',
        enabled: true,
      };
    } else if (comp === 'script' && !copy.script) {
      copy.script = {
        scriptId: scripts[0]?.id || '',
        enabled: true,
      };
    }
    onUpdateObject(copy);
    setAddCompOpen(false);
  };

  const activeMaterial = selectedObject?.mesh
    ? materials.find((m) => m.id === selectedObject.mesh?.materialId)
    : undefined;

  // Tracks an in-flight auto-cloned unique material across rapid 60fps drag frames before React re-renders
  const pendingUniqueMatRef = useRef<{
    objectId: string;
    sourceMatId: string;
    createdMat: MaterialAsset;
  } | null>(null);

  const isBuiltinBaseMaterial = (matId: string) =>
    matId === 'mat_arctic_white' ||
    matId === 'mat_light_gray_floor' ||
    matId === 'mat_obsidian_metal' ||
    matId === 'mat_amber_crystal' ||
    matId === 'mat_timber_crate' ||
    matId === 'mat_hologram' ||
    matId.startsWith('mat_pbr_') ||
    matId.startsWith('mat_shader_');

  const materialSharedCount = useMemo(() => {
    if (!activeMaterial) return 0;
    return allObjects.filter((o) => o.mesh?.materialId === activeMaterial.id).length;
  }, [activeMaterial, allObjects]);

  const shouldAutoIsolateMaterial = Boolean(
    activeMaterial &&
      selectedObject?.mesh &&
      onCreateMaterial &&
      (isBuiltinBaseMaterial(activeMaterial.id) || materialSharedCount > 1)
  );

  // Sync/clear pending ref once React switches the object to the newly created unique material
  if (
    pendingUniqueMatRef.current &&
    (!selectedObject ||
      pendingUniqueMatRef.current.objectId !== selectedObject.id ||
      activeMaterial?.id === pendingUniqueMatRef.current.createdMat.id)
  ) {
    pendingUniqueMatRef.current = null;
  }

  /**
   * Updates the selected object's material. When the material is a shared material
   * (used by another object) or a built-in default template material, it automatically
   * forks a unique per-object instance so changing one cube's color never alters others
   * or newly added cubes.
   */
  const updateSelectedMaterial = (patch: Partial<MaterialAsset>) => {
    if (!activeMaterial || !selectedObject?.mesh || locked) return;

    const pending = pendingUniqueMatRef.current;
    if (
      pending &&
      pending.objectId === selectedObject.id &&
      pending.sourceMatId === activeMaterial.id
    ) {
      const merged: MaterialAsset = {
        ...pending.createdMat,
        ...patch,
      };
      pending.createdMat = merged;
      onUpdateMaterial?.(merged);
      return;
    }

    if (shouldAutoIsolateMaterial && onCreateMaterial) {
      const uniqueMat: MaterialAsset = {
        ...activeMaterial,
        ...patch,
        id: `mat_inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${selectedObject.name} Material`,
        uvRepeat: patch.uvRepeat
          ? { ...patch.uvRepeat }
          : activeMaterial.uvRepeat
          ? { ...activeMaterial.uvRepeat }
          : { x: 1, y: 1 },
        shaderParams: patch.shaderParams
          ? { ...patch.shaderParams }
          : activeMaterial.shaderParams
          ? { ...activeMaterial.shaderParams }
          : undefined,
      };
      pendingUniqueMatRef.current = {
        objectId: selectedObject.id,
        sourceMatId: activeMaterial.id,
        createdMat: uniqueMat,
      };
      onCreateMaterial(uniqueMat, true);
      return;
    }

    onUpdateMaterial?.({
      ...activeMaterial,
      ...patch,
    });
  };

  const handleCreateNewMaterial = () => {
    if (!selectedObject?.mesh || !onCreateMaterial || locked) return;
    const newMat: MaterialAsset = {
      id: `mat_inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${selectedObject.name} Material`,
      color: '#d8dce3',
      roughness: 0.45,
      metalness: 0.08,
      emissive: '#000000',
      emissiveIntensity: 0,
      opacity: 1,
      clearcoat: 0,
      wireframe: false,
      doubleSided: false,
      envMapIntensity: 1,
      uvRepeat: { x: 1, y: 1 },
      shaderPreset: 'standard',
      vertexShader: DEFAULT_VERTEX_SHADER,
      fragmentShader: DEFAULT_FRAGMENT_SHADER,
    };
    pendingUniqueMatRef.current = null;
    onCreateMaterial(newMat, true);
    setInlineMatOpen(true);
  };

  const handleMakeMaterialUnique = () => {
    if (!selectedObject?.mesh || !activeMaterial || !onCreateMaterial || locked) return;
    const clone: MaterialAsset = {
      ...activeMaterial,
      id: `mat_inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${selectedObject.name} (Único)`,
      uvRepeat: activeMaterial.uvRepeat ? { ...activeMaterial.uvRepeat } : { x: 1, y: 1 },
      shaderParams: activeMaterial.shaderParams ? { ...activeMaterial.shaderParams } : undefined,
    };
    pendingUniqueMatRef.current = null;
    onCreateMaterial(clone, true);
    setInlineMatOpen(true);
  };

  const activeImportedModel =
    selectedObject?.mesh?.geometry === 'imported_model'
      ? models.find((m) => m.id === selectedObject.mesh?.modelId)
      : undefined;

  const meshSelectValue =
    selectedObject?.mesh?.geometry === 'imported_model' &&
    selectedObject.mesh.modelId
      ? `model:${selectedObject.mesh.modelId}`
      : selectedObject?.mesh?.geometry || 'box';

  return (
    <aside
      className={`${
        fullWidth ? 'w-full' : 'w-[292px] xl:w-[316px] shrink-0'
      } bg-[#0B0B0E] ${
        hideHeader ? '' : 'border border-white/10 rounded-lg'
      } flex flex-col h-full select-none overflow-hidden`}
    >
      {/* Hidden local file inputs for quick model/texture import from Inspector */}
      <input
        ref={modelInputRef}
        type="file"
        accept={ACCEPTED_MODEL_IMPORT_EXTENSIONS}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportModelFiles(e.target.files, true);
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
          if (e.target.files && e.target.files.length > 0) {
            onImportTextureFiles(e.target.files, true);
            e.target.value = '';
          }
        }}
      />

      {/* Dedicated Inspetor Tab Header */}
      {!hideHeader && (
        <div className="h-9 px-2 border-b border-white/10 flex items-center justify-between gap-1 shrink-0 bg-[#0D0D11]">
          <div className="h-7 px-3 rounded bg-white text-[#070709] text-xs font-semibold flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5" />
            Inspetor
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-white p-1 cursor-pointer"
              title="Ocultar Inspetor"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {!selectedObject ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-zinc-500">
          <Box className="w-7 h-7 text-zinc-600 mb-2" />
          <p className="text-zinc-300 font-medium mb-1">
            Nenhum objeto selecionado
          </p>
          <p>Selecione um item na Hierarquia ou clique na Viewport.</p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3 text-xs">
          {/* Selected Object Header Row */}
          <div className="flex flex-col gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Box className="w-4 h-4 text-zinc-300 shrink-0" />
              <input
                type="text"
                disabled={locked}
                value={selectedObject.name}
                onChange={(e) =>
                  onUpdateObject({ ...selectedObject, name: e.target.value })
                }
                className="flex-1 h-7 px-2.5 rounded bg-[#060608] border border-white/12 text-xs font-medium text-white focus:outline-none focus:border-white/40 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateObject({
                    ...selectedObject,
                    active: !selectedObject.active,
                  })
                }
                title={selectedObject.active ? 'Ativo' : 'Oculto'}
                className="p-1 rounded text-zinc-300 hover:text-white cursor-pointer"
              >
                {selectedObject.active ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-zinc-500" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLocked((v) => !v)}
                title={locked ? 'Desbloquear edição' : 'Bloquear edição'}
                className="p-1 rounded text-zinc-300 hover:text-white cursor-pointer"
              >
                {locked ? (
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-400 px-0.5">
              <span>Classe: {getGodotNodeClass(selectedObject, dimension)}</span>
              <span className="text-zinc-500 truncate max-w-[120px]">
                #{selectedObject.id.slice(-6)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <PixelSelect
                disabled={locked}
                value={selectedObject.tag}
                onChange={(val) =>
                  onUpdateObject({ ...selectedObject, tag: val })
                }
                options={[
                  'Untagged',
                  'Player',
                  'Ground',
                  'Collectible',
                  'Enemy',
                  'Prop',
                  'Model3D',
                  'Light',
                  'MainCamera',
                ].map((t) => ({ value: t, label: `Tag: ${t}` }))}
                className="w-full h-7 px-2 rounded"
              />

              <PixelSelect
                disabled={locked}
                value={selectedObject.parentId || ''}
                onChange={(val) =>
                  onUpdateObject({
                    ...selectedObject,
                    parentId: val || null,
                  })
                }
                options={[
                  { value: '', label: 'Raiz da Cena' },
                  ...allObjects
                    .filter((o) => o.id !== selectedObject.id)
                    .map((o) => ({ value: o.id, label: `Pai: ${o.name}` })),
                ]}
                className="w-full h-7 px-2 rounded"
              />
            </div>
          </div>

          {/* 1. Transformação */}
          <div className="pb-3 border-b border-white/10">
            <SectionHeader
              title="Transformação"
              open={openSections.transform}
              onToggle={() => toggleSection('transform')}
            />
            {openSections.transform && (
              <div className="flex flex-col gap-2 mt-1">
                <div>
                  <span className="text-[11px] text-zinc-400 block mb-1">
                    Posição
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <NumberField
                        key={axis}
                        label={axis.toUpperCase()}
                        disabled={locked}
                        value={selectedObject.transform.position[axis]}
                        onChange={(val) =>
                          onUpdateObject({
                            ...selectedObject,
                            transform: {
                              ...selectedObject.transform,
                              position: {
                                ...selectedObject.transform.position,
                                [axis]: val,
                              },
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[11px] text-zinc-400 block mb-1">
                    Rotação
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <NumberField
                        key={axis}
                        label={axis.toUpperCase()}
                        step={1}
                        disabled={locked}
                        value={selectedObject.transform.rotation[axis]}
                        onChange={(val) =>
                          onUpdateObject({
                            ...selectedObject,
                            transform: {
                              ...selectedObject.transform,
                              rotation: {
                                ...selectedObject.transform.rotation,
                                [axis]: val,
                              },
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[11px] text-zinc-400 block mb-1">
                    Escala
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <NumberField
                        key={axis}
                        label={axis.toUpperCase()}
                        disabled={locked}
                        value={selectedObject.transform.scale[axis]}
                        onChange={(val) =>
                          onUpdateObject({
                            ...selectedObject,
                            transform: {
                              ...selectedObject.transform,
                              scale: {
                                ...selectedObject.transform.scale,
                                [axis]: val,
                              },
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Componentes */}
          <div className="pb-2 border-b border-white/10">
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-display text-xs font-semibold text-white">
                Componentes
              </span>
              <button
                type="button"
                disabled={locked}
                onClick={() => setAddCompOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
              >
                Adicionar Componente
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {addCompOpen && (
              <div className="mt-1 rounded bg-[#131318] border border-white/15 py-1 flex flex-col">
                {!selectedObject.mesh && (
                  <button
                    type="button"
                    onClick={() => addComponent('mesh')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Malha (Mesh / Modelo 3D)
                  </button>
                )}
                {!selectedObject.rigidbody && (
                  <button
                    type="button"
                    onClick={() => addComponent('rigidbody')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Física (RigidBody + Colisor)
                  </button>
                )}
                {!selectedObject.collider && (
                  <button
                    type="button"
                    onClick={() => addComponent('collider')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Colisor Independente (Collider)
                  </button>
                )}
                {!selectedObject.skeletonRig && (
                  <button
                    type="button"
                    onClick={() => addComponent('skeleton')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Esqueleto & Rigging (Skeleton3D)
                  </button>
                )}
                {!selectedObject.animationPlayer && (
                  <button
                    type="button"
                    onClick={() => addComponent('animationPlayer')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    AnimationPlayer (Timeline & Trilhas)
                  </button>
                )}
                {!selectedObject.animationTree && (
                  <button
                    type="button"
                    onClick={() => addComponent('animationTree')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    AnimationTree (StateMachine / Blend)
                  </button>
                )}
                {!selectedObject.blueprint && (
                  <button
                    type="button"
                    onClick={() => addComponent('blueprint')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Blueprint Visual (UE5 Nós)
                  </button>
                )}
                {!selectedObject.script && (
                  <button
                    type="button"
                    onClick={() => addComponent('script')}
                    className="px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    Script (.gd / .cs / .js)
                  </button>
                )}
                {selectedObject.mesh &&
                  selectedObject.rigidbody &&
                  selectedObject.collider &&
                  selectedObject.skeletonRig &&
                  selectedObject.animationPlayer &&
                  selectedObject.animationTree &&
                  selectedObject.blueprint &&
                  selectedObject.script && (
                    <span className="px-3 py-1.5 text-[11px] text-zinc-400">
                      Todos os componentes principais adicionados.
                    </span>
                  )}
              </div>
            )}

            {/* Inline SkeletonRig Summary inside Componentes */}
            {selectedObject.skeletonRig && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    Esqueleto & Rigging
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateObject({ ...selectedObject, skeletonRig: undefined })
                    }
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Remover Esqueleto"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400 shrink-0">Clipe</span>
                  <PixelSelect
                    disabled={locked}
                    value={selectedObject.skeletonRig.activeClipId || ''}
                    onChange={(val) =>
                      onUpdateObject({
                        ...selectedObject,
                        skeletonRig: {
                          ...selectedObject.skeletonRig!,
                          activeClipId: val || undefined,
                        },
                      })
                    }
                    options={[
                      { value: '', label: 'Pose Manual / T-Pose' },
                      ...animations.map((c) => ({
                        value: c.id,
                        label: `${c.name} (${c.duration.toFixed(1)}s)`,
                      })),
                    ]}
                    className="flex-1 min-w-0 h-7 px-2 rounded"
                  />
                </div>

                <div className="flex items-center justify-between text-zinc-300">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={selectedObject.skeletonRig.showSkeleton}
                      onChange={(e) =>
                        onUpdateObject({
                          ...selectedObject,
                          skeletonRig: {
                            ...selectedObject.skeletonRig!,
                            showSkeleton: e.target.checked,
                          },
                        })
                      }
                      className="accent-white"
                    />
                    Mostrar Ossos
                  </label>

                  {onOpenAnimationStudio && (
                    <button
                      type="button"
                      onClick={onOpenAnimationStudio}
                      className="px-2 py-1 rounded bg-white text-[#070709] text-[10px] font-semibold hover:bg-zinc-200 cursor-pointer"
                    >
                      AnimationPlayer / Tree
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedObject.animationPlayer && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    AnimationPlayer
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateObject({
                        ...selectedObject,
                        animationPlayer: undefined,
                      })
                    }
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Remover AnimationPlayer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <PixelSelect
                  disabled={locked}
                  value={selectedObject.animationPlayer.currentClipId || ''}
                  onChange={(val) =>
                    onUpdateObject({
                      ...selectedObject,
                      animationPlayer: {
                        ...selectedObject.animationPlayer!,
                        currentClipId: val || undefined,
                      },
                    })
                  }
                  options={[
                    { value: '', label: 'Sem Clipe Ativo' },
                    ...animations.map((c) => ({
                      value: c.id,
                      label: `${c.name} (${c.duration.toFixed(1)}s)`,
                    })),
                  ]}
                  className="w-full h-7 px-2 rounded"
                />
                {onOpenAnimationStudio && (
                  <button
                    type="button"
                    onClick={onOpenAnimationStudio}
                    className="h-7 px-2 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer"
                  >
                    Abrir Timeline / Trilhas
                  </button>
                )}
              </div>
            )}

            {selectedObject.animationTree && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    AnimationTree ({selectedObject.animationTree.rootType})
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateObject({
                        ...selectedObject,
                        animationTree: undefined,
                      })
                    }
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Remover AnimationTree"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                  <span>Tree Active</span>
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={selectedObject.animationTree.active}
                    onChange={(e) =>
                      onUpdateObject({
                        ...selectedObject,
                        animationTree: {
                          ...selectedObject.animationTree!,
                          active: e.target.checked,
                        },
                      })
                    }
                    className="accent-white"
                  />
                </label>
              </div>
            )}

            {/* Inline Blueprint (UE5 Visual Nodes) inside Componentes */}
            {selectedObject.blueprint && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    Blueprint Visual (UE5)
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateObject({
                        ...selectedObject,
                        blueprint: undefined,
                      })
                    }
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Remover Blueprint"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                  <span>Ativo no Play Mode</span>
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={selectedObject.blueprint.enabled}
                    onChange={(e) =>
                      onUpdateObject({
                        ...selectedObject,
                        blueprint: {
                          ...selectedObject.blueprint!,
                          enabled: e.target.checked,
                        },
                      })
                    }
                    className="accent-white"
                  />
                </label>

                <PixelSelect
                  disabled={locked}
                  value={selectedObject.blueprint.blueprintId}
                  onChange={(val) =>
                    onUpdateObject({
                      ...selectedObject,
                      blueprint: {
                        ...selectedObject.blueprint!,
                        blueprintId: val,
                      },
                    })
                  }
                  options={
                    blueprints.length > 0
                      ? blueprints.map((b) => ({
                          value: b.id,
                          label: `${b.name} (${b.nodes.length} nós)`,
                        }))
                      : [{ value: '', label: 'Nenhum Blueprint no projeto' }]
                  }
                  className="w-full h-7 px-2 rounded"
                />

                {onOpenBlueprintEditor && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenBlueprintEditor(selectedObject.blueprint?.blueprintId)
                    }
                    className="h-7 px-2 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer"
                  >
                    Abrir Grafo Blueprint (UE5)
                  </button>
                )}
              </div>
            )}

            {/* Inline Script Component (.gd / .cs / .js) */}
            {selectedObject.script && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                    <Code2 className="w-3 h-3" />
                    Script Anexado
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateObject({ ...selectedObject, script: undefined })
                    }
                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Remover Script"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                <PixelSelect
                  disabled={locked}
                  value={selectedObject.script.scriptId}
                  onChange={(val) =>
                    onUpdateObject({
                      ...selectedObject,
                      script: {
                        ...selectedObject.script!,
                        scriptId: val,
                      },
                    })
                  }
                  options={
                    scripts.length > 0
                      ? scripts.map((s) => ({
                          value: s.id,
                          label: `${s.name} [${
                            s.language === 'gdscript'
                              ? 'GDScript'
                              : s.language === 'csharp'
                              ? 'C#'
                              : 'JS'
                          }]`,
                        }))
                      : [{ value: '', label: 'Nenhum script no projeto' }]
                  }
                  className="w-full h-7 px-2 rounded"
                />

                {onOpenScript && selectedObject.script.scriptId && (
                  <button
                    type="button"
                    onClick={() => onOpenScript(selectedObject.script!.scriptId)}
                    className="h-7 px-2 rounded bg-[#16161F] border border-white/15 text-zinc-100 hover:bg-white hover:text-[#070709] text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    Editar Script
                  </button>
                )}
              </div>
            )}

            {/* Inline Terrain Streaming / World Partition inside Componentes */}
            {selectedObject.terrain && (
              <div className="mt-2 rounded bg-[#08080B] border border-white/10 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    Terreno & Streaming (Chunks)
                  </span>
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {selectedObject.terrain.worldPartition?.enabled
                      ? `${selectedObject.terrain.worldPartition.totalSize}m`
                      : `${selectedObject.terrain.size}m`}
                  </span>
                </div>

                <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                  <span>Mundo Gigante (World Partition)</span>
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={Boolean(selectedObject.terrain.worldPartition?.enabled)}
                    onChange={(e) => {
                      const wp = e.target.checked
                        ? selectedObject.terrain!.worldPartition?.enabled
                          ? selectedObject.terrain!.worldPartition
                          : createDefaultWorldPartition(2048, 64)
                        : {
                            ...(selectedObject.terrain!.worldPartition ||
                              createDefaultWorldPartition(2048, 64)),
                            enabled: false,
                          };
                      onUpdateObject({
                        ...selectedObject,
                        terrain: {
                          ...selectedObject.terrain!,
                          worldPartition: wp,
                        },
                      });
                    }}
                    className="accent-white"
                  />
                </label>

                {selectedObject.terrain.worldPartition?.enabled && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <div>
                      <span className="block text-[10px] text-zinc-400 mb-0.5">
                        Tamanho Mapa
                      </span>
                      <PixelSelect
                        disabled={locked}
                        value={String(selectedObject.terrain.worldPartition.totalSize)}
                        onChange={(val) => {
                          const totalSize = Number(val);
                          const wp = selectedObject.terrain!.worldPartition!;
                          onUpdateObject({
                            ...selectedObject,
                            terrain: {
                              ...selectedObject.terrain!,
                              worldPartition: {
                                ...wp,
                                totalSize,
                                viewDistance: Math.min(1100, Math.max(384, totalSize * 0.35)),
                              },
                            },
                          });
                        }}
                        options={[
                          { value: '1024', label: '1024 × 1024m' },
                          { value: '2048', label: '2048 × 2048m' },
                          { value: '4096', label: '4096 × 4096m' },
                          { value: '8192', label: '8192 × 8192m' },
                        ]}
                        className="w-full h-7 px-1.5 rounded text-[11px] font-mono-tabular"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-zinc-400 mb-0.5">
                        Chunk Size
                      </span>
                      <PixelSelect
                        disabled={locked}
                        value={String(selectedObject.terrain.worldPartition.chunkSize)}
                        onChange={(val) => {
                          const chunkSize = Number(val);
                          const wp = selectedObject.terrain!.worldPartition!;
                          onUpdateObject({
                            ...selectedObject,
                            terrain: {
                              ...selectedObject.terrain!,
                              worldPartition: {
                                ...wp,
                                chunkSize,
                                chunks: {},
                              },
                            },
                          });
                        }}
                        options={[
                          { value: '64', label: '64m / chunk' },
                          { value: '128', label: '128m / chunk' },
                        ]}
                        className="w-full h-7 px-1.5 rounded text-[11px] font-mono-tabular"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Malha */}
          {selectedObject.mesh && (
            <div className="pb-3 border-b border-white/10">
              <SectionHeader
                title="Malha"
                open={openSections.mesh}
                onToggle={() => toggleSection('mesh')}
                onRemove={() =>
                  !locked && onUpdateObject({ ...selectedObject, mesh: undefined })
                }
              />
              {openSections.mesh && (
                <div className="flex flex-col gap-2.5 mt-1">
                  {/* Mesh / 3D Model selector + direct import button */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-zinc-400 w-16 shrink-0">Malha</span>
                    <PixelSelect
                      disabled={locked}
                      value={meshSelectValue}
                      onChange={(val) => {
                        if (val.startsWith('model:')) {
                          const modelId = val.slice(6);
                          onUpdateObject({
                            ...selectedObject,
                            mesh: {
                              ...selectedObject.mesh!,
                              geometry: 'imported_model',
                              modelId,
                              useModelMaterials:
                                selectedObject.mesh!.useModelMaterials ?? true,
                              normalizeScale:
                                selectedObject.mesh!.normalizeScale ?? true,
                            },
                          });
                        } else {
                          onUpdateObject({
                            ...selectedObject,
                            mesh: {
                              ...selectedObject.mesh!,
                              geometry: val as GeometryKind,
                              modelId: undefined,
                            },
                          });
                        }
                      }}
                      options={[
                        ...models.map((mod) => ({
                          value: `model:${mod.id}`,
                          label: `${mod.name} [${mod.format.toUpperCase()}]`,
                          group: 'Modelos 3D Importados',
                        })),
                        { value: 'box', label: 'Cubo (Box)', group: 'Primitivas Geométricas' },
                        { value: 'sphere', label: 'Esfera (Sphere)', group: 'Primitivas Geométricas' },
                        { value: 'cylinder', label: 'Cilindro', group: 'Primitivas Geométricas' },
                        { value: 'cone', label: 'Cone', group: 'Primitivas Geométricas' },
                        { value: 'capsule', label: 'Cápsula', group: 'Primitivas Geométricas' },
                        { value: 'torus', label: 'Torus', group: 'Primitivas Geométricas' },
                        { value: 'plane', label: 'Plano', group: 'Primitivas Geométricas' },
                        { value: 'sprite2d', label: 'Sprite 2D', group: 'Primitivas Geométricas' },
                        { value: 'composite_character', label: 'Personagem (1.80m)', group: 'Prefabs Métricos' },
                        { value: 'composite_car', label: 'Carro (4.50m)', group: 'Prefabs Métricos' },
                        { value: 'composite_door', label: 'Porta (2.20m)', group: 'Prefabs Métricos' },
                        { value: 'composite_stairs', label: 'Escada (0.18m/degrau)', group: 'Prefabs Métricos' },
                      ]}
                      className="flex-1 min-w-0 h-7 px-2 rounded"
                    />
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => modelInputRef.current?.click()}
                      title="Importar Modelo 3D ou ZIP com texturas (.zip, .glb, .gltf, .fbx, .obj, .mtl)"
                      className="w-7 h-7 shrink-0 rounded bg-[#060608] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Material selector + integrated StandardMaterial3D PBR Inspector */}
                  <div className="flex flex-col gap-2 rounded bg-[#08080C] border border-white/10 p-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInlineMatOpen((v) => !v)}
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200 cursor-pointer min-w-0"
                      >
                        {inlineMatOpen ? (
                          <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" />
                        )}
                        <span
                          className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: activeMaterial?.color || '#999999' }}
                        />
                        <span className="truncate">Material (PBR)</span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {onCreateMaterial && (
                          <>
                            <button
                              type="button"
                              disabled={locked}
                              onClick={handleCreateNewMaterial}
                              title="Criar novo StandardMaterial3D"
                              className="w-6 h-6 rounded bg-[#121218] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            {activeMaterial && (
                              <button
                                type="button"
                                disabled={locked}
                                onClick={handleMakeMaterialUnique}
                                title="Tornar Material Único para este nó"
                                className="w-6 h-6 rounded bg-[#121218] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onOpenMaterialEditor(selectedObject.mesh?.materialId)
                          }
                          title="Abrir Editor GLSL / Shader Completo"
                          className="w-6 h-6 rounded bg-[#121218] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                        >
                          <Palette className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <PixelSelect
                      disabled={locked}
                      value={selectedObject.mesh.materialId}
                      onChange={(val) =>
                        onUpdateObject({
                          ...selectedObject,
                          mesh: {
                            ...selectedObject.mesh!,
                            materialId: val,
                            useModelMaterials: false,
                          },
                        })
                      }
                      options={materials.map((m) => ({
                        value: m.id,
                        label: m.name,
                      }))}
                      className="w-full h-7 px-2 rounded"
                    />

                    {inlineMatOpen && activeMaterial && onUpdateMaterial && (
                      <div className="flex flex-col gap-2 pt-1.5 border-t border-white/8 text-[11px]">
                        {shouldAutoIsolateMaterial && (
                          <div className="text-[10px] text-zinc-400 bg-white/[0.04] border border-white/8 rounded px-2 py-1 leading-tight">
                            Material isolado automaticamente ao editar este objeto.
                          </div>
                        )}
                        {/* Albedo Color */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-400">Albedo</span>
                          <PixelColorPicker
                            label="Cor Albedo"
                            disabled={locked}
                            value={activeMaterial.color}
                            showHex
                            size="sm"
                            onChange={(hex) => updateSelectedMaterial({ color: hex })}
                          />
                        </div>

                        {/* Roughness */}
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-zinc-400">
                            <span>Roughness</span>
                            <span className="font-mono-tabular text-zinc-200">
                              {activeMaterial.roughness.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={locked}
                            value={activeMaterial.roughness}
                            onChange={(e) =>
                              updateSelectedMaterial({
                                roughness: parseFloat(e.target.value),
                              })
                            }
                            className="w-full accent-white h-1.5 cursor-pointer"
                          />
                        </div>

                        {/* Metallic */}
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-zinc-400">
                            <span>Metallic</span>
                            <span className="font-mono-tabular text-zinc-200">
                              {activeMaterial.metalness.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={locked}
                            value={activeMaterial.metalness}
                            onChange={(e) =>
                              updateSelectedMaterial({
                                metalness: parseFloat(e.target.value),
                              })
                            }
                            className="w-full accent-white h-1.5 cursor-pointer"
                          />
                        </div>

                        {/* Opacity & Clearcoat */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span>Opacidade</span>
                              <span className="font-mono-tabular text-zinc-200">
                                {(activeMaterial.opacity ?? 1).toFixed(2)}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              disabled={locked}
                              value={activeMaterial.opacity ?? 1}
                              onChange={(e) =>
                                updateSelectedMaterial({
                                  opacity: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-white h-1.5 cursor-pointer"
                            />
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span>Clearcoat</span>
                              <span className="font-mono-tabular text-zinc-200">
                                {(activeMaterial.clearcoat ?? 0).toFixed(2)}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              disabled={locked}
                              value={activeMaterial.clearcoat ?? 0}
                              onChange={(e) =>
                                updateSelectedMaterial({
                                  clearcoat: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-white h-1.5 cursor-pointer"
                            />
                          </div>
                        </div>

                        {/* Emission */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-400">Emissão</span>
                          <div className="flex items-center gap-1.5 flex-1 justify-end">
                            <PixelColorPicker
                              label="Cor Emissiva"
                              disabled={locked}
                              size="xs"
                              value={activeMaterial.emissive || '#000000'}
                              onChange={(hex) =>
                                updateSelectedMaterial({ emissive: hex })
                              }
                            />
                            <input
                              type="range"
                              min={0}
                              max={3}
                              step={0.05}
                              disabled={locked}
                              value={activeMaterial.emissiveIntensity ?? 0}
                              onChange={(e) =>
                                updateSelectedMaterial({
                                  emissiveIntensity: parseFloat(e.target.value),
                                })
                              }
                              className="w-20 accent-white h-1.5 cursor-pointer"
                            />
                            <span className="font-mono-tabular text-[10px] text-zinc-300 w-7 text-right">
                              {(activeMaterial.emissiveIntensity ?? 0).toFixed(1)}
                            </span>
                          </div>
                        </div>

                        {/* Shader Preset */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-400 shrink-0">Shader</span>
                          <PixelSelect
                            disabled={locked}
                            value={activeMaterial.shaderPreset || 'standard'}
                            onChange={(val) =>
                              updateSelectedMaterial({
                                shaderPreset: val as ShaderPreset,
                              })
                            }
                            options={[
                              { value: 'standard', label: 'Standard PBR' },
                              { value: 'toon', label: 'Toon / Cel' },
                              { value: 'fresnel', label: 'Fresnel Rim' },
                              { value: 'hologram', label: 'Holograma' },
                              { value: 'lava', label: 'Lava / Fluxo' },
                              { value: 'dissolve', label: 'Dissolve' },
                              { value: 'custom', label: 'GLSL Custom' },
                            ]}
                            className="flex-1 h-6 px-2 rounded text-[11px]"
                          />
                        </div>

                        {/* Flags */}
                        <div className="flex items-center justify-between text-[10px] text-zinc-300 pt-0.5">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={Boolean(activeMaterial.doubleSided)}
                              onChange={(e) =>
                                updateSelectedMaterial({
                                  doubleSided: e.target.checked,
                                })
                              }
                              className="accent-white"
                            />
                            Dupla Face
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={Boolean(activeMaterial.wireframe)}
                              onChange={(e) =>
                                updateSelectedMaterial({
                                  wireframe: e.target.checked,
                                })
                              }
                              className="accent-white"
                            />
                            Wireframe
                          </label>
                        </div>

                        {/* Collapsible PBR Maps + UV Tiling */}
                        <button
                          type="button"
                          onClick={() => setInlineMatMapsOpen((v) => !v)}
                          className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-white pt-1 border-t border-white/8 cursor-pointer"
                        >
                          {inlineMatMapsOpen ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                          Mapas PBR & UV Repeat
                        </button>
                        {inlineMatMapsOpen && (
                          <div className="flex flex-col gap-1.5 pl-1">
                            {(
                              [
                                { key: 'mapTextureId', label: 'Albedo Map' },
                                { key: 'normalMapTextureId', label: 'Normal Map' },
                                { key: 'roughnessMapTextureId', label: 'Roughness' },
                                { key: 'metalnessMapTextureId', label: 'Metallic' },
                              ] as const
                            ).map((slot) => (
                              <div
                                key={slot.key}
                                className="flex items-center justify-between gap-1.5"
                              >
                                <span className="text-[10px] text-zinc-400 w-16 shrink-0">
                                  {slot.label}
                                </span>
                                <PixelSelect
                                  disabled={locked}
                                  value={activeMaterial[slot.key] || ''}
                                  onChange={(val) =>
                                    updateSelectedMaterial({
                                      [slot.key]: val || undefined,
                                    })
                                  }
                                  options={[
                                    { value: '', label: 'Nenhum' },
                                    ...textures.map((t) => ({
                                      value: t.id,
                                      label: t.name,
                                    })),
                                  ]}
                                  className="flex-1 h-6 px-1.5 rounded text-[10px]"
                                />
                              </div>
                            ))}
                            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                              <NumberField
                                label="UV X"
                                step={0.25}
                                disabled={locked}
                                value={activeMaterial.uvRepeat?.x ?? 1}
                                onChange={(val) =>
                                  updateSelectedMaterial({
                                    uvRepeat: {
                                      x: Math.max(0.1, val),
                                      y: activeMaterial.uvRepeat?.y ?? 1,
                                    },
                                  })
                                }
                              />
                              <NumberField
                                label="UV Y"
                                step={0.25}
                                disabled={locked}
                                value={activeMaterial.uvRepeat?.y ?? 1}
                                onChange={(val) =>
                                  updateSelectedMaterial({
                                    uvRepeat: {
                                      x: activeMaterial.uvRepeat?.x ?? 1,
                                      y: Math.max(0.1, val),
                                    },
                                  })
                                }
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Texture selector + import */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-zinc-400 w-16 shrink-0">Textura</span>
                    <PixelSelect
                      disabled={locked}
                      value={selectedObject.mesh.textureId || ''}
                      onChange={(val) =>
                        onUpdateObject({
                          ...selectedObject,
                          mesh: {
                            ...selectedObject.mesh!,
                            textureId: val || undefined,
                          },
                        })
                      }
                      options={[
                        { value: '', label: 'Padrão do Material' },
                        ...textures.map((t) => ({
                          value: t.id,
                          label: t.name,
                        })),
                      ]}
                      className="flex-1 min-w-0 h-7 px-2 rounded"
                    />
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => textureInputRef.current?.click()}
                      title="Importar Textura (.png, .jpg, .webp)"
                      className="w-7 h-7 shrink-0 rounded bg-[#060608] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {selectedObject.mesh.textureId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400 w-16 shrink-0">
                        Tiling UV
                      </span>
                      <NumberField
                        label="UV"
                        step={0.25}
                        disabled={locked}
                        value={selectedObject.mesh.uvScale ?? 1}
                        onChange={(v) =>
                          onUpdateObject({
                            ...selectedObject,
                            mesh: {
                              ...selectedObject.mesh!,
                              uvScale: Math.max(0.05, v),
                            },
                          })
                        }
                      />
                    </div>
                  )}

                  {/* Imported Model editing controls */}
                  {activeImportedModel && (
                    <div className="rounded-md bg-[#060608] border border-white/10 p-2.5 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-white font-semibold uppercase tracking-wider">
                          {activeImportedModel.format}
                        </span>
                        <span className="font-mono-tabular text-zinc-400">
                          {activeImportedModel.vertexCount.toLocaleString('pt-BR')} verts ·{' '}
                          {activeImportedModel.triangleCount.toLocaleString('pt-BR')} tris
                        </span>
                      </div>

                      <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                        <span>Manter Materiais Originais</span>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={selectedObject.mesh.useModelMaterials !== false}
                          onChange={(e) =>
                            onUpdateObject({
                              ...selectedObject,
                              mesh: {
                                ...selectedObject.mesh!,
                                useModelMaterials: e.target.checked,
                              },
                            })
                          }
                          className="accent-white"
                        />
                      </label>

                      <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                        <span>Escala Métrica Real (m)</span>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={selectedObject.mesh.normalizeScale !== false}
                          onChange={(e) =>
                            onUpdateObject({
                              ...selectedObject,
                              mesh: {
                                ...selectedObject.mesh!,
                                normalizeScale: e.target.checked,
                              },
                            })
                          }
                          className="accent-white"
                        />
                      </label>

                      {selectedObject.mesh.normalizeScale !== false && (
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] text-zinc-400 w-16 shrink-0">
                            Padrão
                          </span>
                          <PixelSelect
                            disabled={locked}
                            value={selectedObject.mesh.metricPreset || 'auto'}
                            onChange={(val) =>
                              onUpdateObject({
                                ...selectedObject,
                                mesh: {
                                  ...selectedObject.mesh!,
                                  metricPreset: val as MetricScaleCategory,
                                },
                              })
                            }
                            options={(
                              Object.keys(METRIC_PRESET_LABELS) as MetricScaleCategory[]
                            ).map((key) => ({
                              value: key,
                              label: METRIC_PRESET_LABELS[key],
                            }))}
                            className="flex-1 min-w-0 h-6 px-1.5 rounded text-[11px]"
                          />
                        </div>
                      )}

                      {(() => {
                        const raw = activeImportedModel.rawBoundsSize;
                        const impScale = selectedObject.mesh!.importScale ?? 1;
                        const sc = selectedObject.transform.scale;
                        const computed = raw
                          ? selectedObject.mesh!.normalizeScale !== false
                            ? computeRealWorldMetricScale(
                                selectedObject.mesh!.metricPreset || 'auto',
                                raw,
                                activeImportedModel.format,
                                {
                                  detectedCategory: activeImportedModel.metricCategory,
                                  stepCount: activeImportedModel.detectedStepCount,
                                }
                              )
                            : {
                                targetSize: raw,
                                summary: 'Escala original',
                              }
                          : activeImportedModel.metricBoundsSize
                            ? {
                                targetSize: activeImportedModel.metricBoundsSize,
                                summary:
                                  activeImportedModel.metricCategory &&
                                  activeImportedModel.metricCategory !== 'generic'
                                    ? METRIC_PRESET_LABELS[activeImportedModel.metricCategory]
                                    : 'Métrico',
                              }
                            : null;
                        if (!computed) return null;
                        const dx = (computed.targetSize.x * impScale * Math.abs(sc.x)).toFixed(2);
                        const dy = (computed.targetSize.y * impScale * Math.abs(sc.y)).toFixed(2);
                        const dz = (computed.targetSize.z * impScale * Math.abs(sc.z)).toFixed(2);
                        const texCount = activeImportedModel.textureMapIds
                          ? new Set(Object.values(activeImportedModel.textureMapIds)).size
                          : 0;
                        return (
                          <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-400 bg-[#0B0B10] border border-white/8 rounded px-2 py-1">
                            <span>
                              {dx}×{dy}×{dz}m
                            </span>
                            <span className="text-zinc-500 truncate ml-2">
                              {texCount > 0 ? `${texCount} tex · ` : ''}
                              {computed.summary}
                            </span>
                          </div>
                        );
                      })()}

                      <div className="flex items-center justify-between text-zinc-300">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={Boolean(selectedObject.mesh.doubleSided)}
                            onChange={(e) =>
                              onUpdateObject({
                                ...selectedObject,
                                mesh: {
                                  ...selectedObject.mesh!,
                                  doubleSided: e.target.checked,
                                },
                              })
                            }
                            className="accent-white"
                          />
                          Dupla Face
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={Boolean(selectedObject.mesh.wireframe)}
                            onChange={(e) =>
                              onUpdateObject({
                                ...selectedObject,
                                mesh: {
                                  ...selectedObject.mesh!,
                                  wireframe: e.target.checked,
                                },
                              })
                            }
                            className="accent-white"
                          />
                          Wireframe
                        </label>
                      </div>

                      {activeImportedModel.subMeshNames.length > 0 && (
                        <div className="pt-1.5 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() => setSubMeshesOpen((v) => !v)}
                            className="w-full flex items-center justify-between text-[11px] text-zinc-200 hover:text-white cursor-pointer"
                          >
                            <span>
                              Sub-malhas ({activeImportedModel.subMeshNames.length})
                            </span>
                            {subMeshesOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {subMeshesOpen && (
                            <div className="mt-2 max-h-40 overflow-y-auto flex flex-col gap-1.5 pr-1">
                              {activeImportedModel.subMeshNames.map((subName) => {
                                const hidden = (
                                  selectedObject.mesh?.hiddenSubMeshes || []
                                ).includes(subName);
                                const subMat =
                                  selectedObject.mesh?.subMeshMaterials?.[
                                    subName
                                  ] || '';
                                return (
                                  <div
                                    key={subName}
                                    className="flex items-center gap-1.5 bg-[#0C0C10] border border-white/8 rounded px-1.5 py-1"
                                  >
                                    <button
                                      type="button"
                                      disabled={locked}
                                      onClick={() => {
                                        const cur =
                                          selectedObject.mesh?.hiddenSubMeshes ||
                                          [];
                                        const next = hidden
                                          ? cur.filter((n) => n !== subName)
                                          : [...cur, subName];
                                        onUpdateObject({
                                          ...selectedObject,
                                          mesh: {
                                            ...selectedObject.mesh!,
                                            hiddenSubMeshes: next,
                                          },
                                        });
                                      }}
                                      className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
                                      title={hidden ? 'Mostrar sub-malha' : 'Ocultar sub-malha'}
                                    >
                                      {hidden ? (
                                        <EyeOff className="w-3 h-3 text-zinc-600" />
                                      ) : (
                                        <Eye className="w-3 h-3" />
                                      )}
                                    </button>
                                    <span
                                      className={`text-[11px] truncate flex-1 ${
                                        hidden ? 'text-zinc-600 line-through' : 'text-zinc-200'
                                      }`}
                                      title={subName}
                                    >
                                      {subName}
                                    </span>
                                    <PixelSelect
                                      disabled={locked}
                                      value={subMat}
                                      onChange={(val) => {
                                        const nextMap = {
                                          ...(selectedObject.mesh?.subMeshMaterials ||
                                            {}),
                                        };
                                        if (val) {
                                          nextMap[subName] = val;
                                        } else {
                                          delete nextMap[subName];
                                        }
                                        onUpdateObject({
                                          ...selectedObject,
                                          mesh: {
                                            ...selectedObject.mesh!,
                                            subMeshMaterials: nextMap,
                                          },
                                        });
                                      }}
                                      options={[
                                        { value: '', label: 'Padrão' },
                                        ...materials.map((m) => ({
                                          value: m.id,
                                          label: m.name,
                                        })),
                                      ]}
                                      menuMinWidth={160}
                                      className="w-24 h-6 px-1.5 rounded text-[10px]"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Shadow flags */}
                  <div className="flex items-center justify-between text-zinc-300 pt-0.5">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={selectedObject.mesh.castShadow}
                        onChange={(e) =>
                          onUpdateObject({
                            ...selectedObject,
                            mesh: {
                              ...selectedObject.mesh!,
                              castShadow: e.target.checked,
                            },
                          })
                        }
                        className="accent-white"
                      />
                      Projeta Sombra
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={selectedObject.mesh.receiveShadow}
                        onChange={(e) =>
                          onUpdateObject({
                            ...selectedObject,
                            mesh: {
                              ...selectedObject.mesh!,
                              receiveShadow: e.target.checked,
                            },
                          })
                        }
                        className="accent-white"
                      />
                      Recebe Sombra
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. Física */}
          {(selectedObject.rigidbody || selectedObject.collider) && (
            <div className="pb-2">
              <SectionHeader
                title="Física"
                open={openSections.physics}
                onToggle={() => toggleSection('physics')}
                onRemove={() =>
                  !locked &&
                  onUpdateObject({
                    ...selectedObject,
                    rigidbody: undefined,
                    collider: undefined,
                  })
                }
              />
              {openSections.physics && (
                <div className="flex flex-col gap-2.5 mt-1">
                  {selectedObject.rigidbody && (
                    <div className="flex flex-col gap-2 pb-2 border-b border-white/8">
                      <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                        <span>Ativar Física (RigidBody)</span>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={selectedObject.rigidbody.enabled !== false}
                          onChange={(e) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: {
                                ...selectedObject.rigidbody!,
                                enabled: e.target.checked,
                              },
                            })
                          }
                          className="accent-white"
                        />
                      </label>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400 shrink-0">Tipo de Corpo</span>
                        <PixelSelect
                          disabled={locked || selectedObject.rigidbody.enabled === false}
                          value={selectedObject.rigidbody.bodyType}
                          onChange={(val) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: {
                                ...selectedObject.rigidbody!,
                                bodyType: val as
                                  | 'dynamic'
                                  | 'static'
                                  | 'kinematic',
                              },
                            })
                          }
                          options={[
                            { value: 'dynamic', label: 'Dinâmico' },
                            { value: 'static', label: 'Estático' },
                            { value: 'kinematic', label: 'Cinemático' },
                          ]}
                          className="flex-1 min-w-0 h-7 px-2 rounded"
                        />
                      </div>

                      <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                        <span>Usar Gravidade ({defaultGravityY.toFixed(2)} m/s²)</span>
                        <input
                          type="checkbox"
                          disabled={locked || selectedObject.rigidbody.enabled === false}
                          checked={selectedObject.rigidbody.useGravity}
                          onChange={(e) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: {
                                ...selectedObject.rigidbody!,
                                useGravity: e.target.checked,
                              },
                            })
                          }
                          className="accent-white"
                        />
                      </label>

                      <div className="grid grid-cols-3 gap-1.5">
                        <NumberField
                          label="MASSA"
                          disabled={locked || selectedObject.rigidbody.enabled === false}
                          value={selectedObject.rigidbody.mass}
                          onChange={(v) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: { ...selectedObject.rigidbody!, mass: Math.max(0.05, v) },
                            })
                          }
                        />
                        <NumberField
                          label="QUICAR"
                          disabled={locked || selectedObject.rigidbody.enabled === false}
                          value={selectedObject.rigidbody.bounciness}
                          onChange={(v) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: {
                                ...selectedObject.rigidbody!,
                                bounciness: Math.max(0, Math.min(1, v)),
                              },
                            })
                          }
                        />
                        <NumberField
                          label="DRAG"
                          disabled={locked || selectedObject.rigidbody.enabled === false}
                          value={selectedObject.rigidbody.drag}
                          onChange={(v) =>
                            onUpdateObject({
                              ...selectedObject,
                              rigidbody: {
                                ...selectedObject.rigidbody!,
                                drag: Math.max(0, v),
                              },
                            })
                          }
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span>Travar Posição:</span>
                        <div className="flex items-center gap-2">
                          {(['x', 'y', 'z'] as const).map((ax) => (
                            <label key={ax} className="flex items-center gap-1 cursor-pointer text-zinc-200 uppercase">
                              <input
                                type="checkbox"
                                disabled={locked}
                                checked={Boolean(selectedObject.rigidbody?.freezePosition?.[ax])}
                                onChange={(e) =>
                                  onUpdateObject({
                                    ...selectedObject,
                                    rigidbody: {
                                      ...selectedObject.rigidbody!,
                                      freezePosition: {
                                        x: Boolean(selectedObject.rigidbody?.freezePosition?.x),
                                        y: Boolean(selectedObject.rigidbody?.freezePosition?.y),
                                        z: Boolean(selectedObject.rigidbody?.freezePosition?.z),
                                        [ax]: e.target.checked,
                                      },
                                    },
                                  })
                                }
                                className="accent-white"
                              />
                              {ax}
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedObject.collider && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-zinc-200">
                          Colisor (Collider)
                        </span>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            onUpdateObject({ ...selectedObject, collider: undefined })
                          }
                          className="text-zinc-500 hover:text-red-400 cursor-pointer"
                          title="Remover colisor"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400 shrink-0">Shape</span>
                        <PixelSelect
                          disabled={locked}
                          value={selectedObject.collider.shape}
                          onChange={(val) =>
                            onUpdateObject({
                              ...selectedObject,
                              collider: {
                                ...selectedObject.collider!,
                                shape: val as ColliderShape,
                              },
                            })
                          }
                          options={[
                            { value: 'box', label: 'Caixa (Box)' },
                            { value: 'sphere', label: 'Esfera (Sphere)' },
                            { value: 'capsule', label: 'Cápsula (Capsule)' },
                            { value: 'mesh_bounds', label: 'Bounds da Malha' },
                          ]}
                          className="flex-1 min-w-0 h-7 px-2 rounded"
                        />
                      </div>

                      {(selectedObject.collider.shape === 'box' ||
                        selectedObject.collider.shape === 'mesh_bounds') && (
                        <div>
                          <span className="text-[10px] text-zinc-400 block mb-1">
                            Tamanho (Extents)
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(['x', 'y', 'z'] as const).map((ax) => (
                              <NumberField
                                key={ax}
                                label={ax.toUpperCase()}
                                disabled={locked}
                                value={selectedObject.collider!.size[ax]}
                                onChange={(val) =>
                                  onUpdateObject({
                                    ...selectedObject,
                                    collider: {
                                      ...selectedObject.collider!,
                                      size: {
                                        ...selectedObject.collider!.size,
                                        [ax]: Math.max(0.05, val),
                                      },
                                    },
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {(selectedObject.collider.shape === 'sphere' ||
                        selectedObject.collider.shape === 'capsule') && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <NumberField
                            label="RAIO"
                            disabled={locked}
                            value={selectedObject.collider.radius}
                            onChange={(val) =>
                              onUpdateObject({
                                ...selectedObject,
                                collider: {
                                  ...selectedObject.collider!,
                                  radius: Math.max(0.05, val),
                                },
                              })
                            }
                          />
                          {selectedObject.collider.shape === 'capsule' && (
                            <NumberField
                              label="ALTURA"
                              disabled={locked}
                              value={selectedObject.collider.height ?? 1.8}
                              onChange={(val) =>
                                onUpdateObject({
                                  ...selectedObject,
                                  collider: {
                                    ...selectedObject.collider!,
                                    height: Math.max(0.2, val),
                                  },
                                })
                              }
                            />
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <NumberField
                          label="ATRITO"
                          disabled={locked}
                          value={selectedObject.collider.friction ?? 0.5}
                          onChange={(val) =>
                            onUpdateObject({
                              ...selectedObject,
                              collider: {
                                ...selectedObject.collider!,
                                friction: Math.max(0, Math.min(1, val)),
                              },
                            })
                          }
                        />
                        <NumberField
                          label="LAYER"
                          step={1}
                          disabled={locked}
                          value={selectedObject.collider.layer ?? 0}
                          onChange={(val) =>
                            onUpdateObject({
                              ...selectedObject,
                              collider: {
                                ...selectedObject.collider!,
                                layer: Math.max(0, Math.min(7, Math.round(val))),
                              },
                            })
                          }
                        />
                      </div>

                      <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                        <span>Trigger (Sensor OnTriggerEnter)</span>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={selectedObject.collider.isTrigger}
                          onChange={(e) =>
                            onUpdateObject({
                              ...selectedObject,
                              collider: {
                                ...selectedObject.collider!,
                                isTrigger: e.target.checked,
                              },
                            })
                          }
                          className="accent-white"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};

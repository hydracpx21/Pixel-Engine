import React, { useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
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
  GameObject,
  GeometryKind,
  MaterialAsset,
  ModelAsset,
  TextureAsset,
} from '../types/engine';
import { createDefaultWorldPartition } from '../engine/worldStreaming';
import { PixelSelect } from './PixelSelect';
import {
  createDefaultAnimationPlayer,
  createDefaultAnimationTree,
} from '../engine/skeletalAnimation';

interface InspectorPanelProps {
  selectedObject: GameObject | null;
  allObjects: GameObject[];
  materials: MaterialAsset[];
  models: ModelAsset[];
  textures: TextureAsset[];
  animations?: AnimationClipAsset[];
  blueprints?: BlueprintAsset[];
  defaultGravityY: number;
  onUpdateObject: (updated: GameObject) => void;
  onImportModelFiles: (files: FileList, attachToSelected?: boolean) => void;
  onImportTextureFiles: (files: FileList, attachToSelected?: boolean) => void;
  onOpenMaterialEditor: (materialId?: string) => void;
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
  defaultGravityY,
  onUpdateObject,
  onImportModelFiles,
  onImportTextureFiles,
  onOpenMaterialEditor,
  onOpenAnimationStudio,
  onOpenBlueprintEditor,
  onClose,
  fullWidth = false,
  hideHeader = false,
}) => {
  const [addCompOpen, setAddCompOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [subMeshesOpen, setSubMeshesOpen] = useState(false);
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
    }
    onUpdateObject(copy);
    setAddCompOpen(false);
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
        accept=".fbx,.obj,.gltf,.glb"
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
                    AnimationPlayer (Godot 4)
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
                {selectedObject.mesh &&
                  selectedObject.rigidbody &&
                  selectedObject.collider &&
                  selectedObject.skeletonRig &&
                  selectedObject.animationPlayer &&
                  selectedObject.animationTree &&
                  selectedObject.blueprint && (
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
                      ]}
                      className="flex-1 min-w-0 h-7 px-2 rounded"
                    />
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => modelInputRef.current?.click()}
                      title="Importar Modelo 3D (.fbx, .obj, .gltf, .glb)"
                      className="w-7 h-7 shrink-0 rounded bg-[#060608] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Material selector */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-zinc-400 w-16 shrink-0">Material</span>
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
                      className="flex-1 min-w-0 h-7 px-2 rounded"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onOpenMaterialEditor(selectedObject.mesh?.materialId)
                      }
                      title="Editar Material / Shader"
                      className="w-7 h-7 shrink-0 rounded bg-[#060608] border border-white/12 hover:border-white/35 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <Palette className="w-3.5 h-3.5" />
                    </button>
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
                        <span>Ajustar Escala Auto (2m)</span>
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

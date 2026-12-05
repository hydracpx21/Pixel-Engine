import React, { useMemo, useState } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Mountain,
  Plus,
  Search,
  Sun,
  Trash2,
  Trees,
  Waves,
  X,
} from 'lucide-react';
import { DimensionMode, GameObject, GeometryKind } from '../types/engine';
import { getGodotNodeClass } from '../engine/bmFormat';

interface HierarchyPanelProps {
  sceneName: string;
  objects: GameObject[];
  selectedId: string | null;
  dimension?: DimensionMode;
  onSelect: (id: string | null) => void;
  onToggleActive: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddEntity: (kind: AddEntityPreset) => void;
  onReparent?: (childId: string, newParentId: string | null) => void;
  onClose?: () => void;
  fullWidth?: boolean;
  hideHeader?: boolean;
}

export type AddEntityPreset =
  | GeometryKind
  | 'rigged_character'
  | 'point_light'
  | 'spot_light'
  | 'dir_light'
  | 'camera'
  | 'terrain'
  | 'world_terrain'
  | 'water'
  | 'vegetation'
  | 'empty';

const ADD_OPTIONS: { label: string; nodeClass: string; preset: AddEntityPreset; group: string }[] = [
  { label: 'Node3D / Vazio', nodeClass: 'Node3D', preset: 'empty', group: 'Nós' },
  { label: 'Sprite 2D', nodeClass: 'Sprite2D', preset: 'sprite2d', group: '2D' },
  { label: 'Cubo (Box)', nodeClass: 'MeshInstance3D', preset: 'box', group: '3D' },
  { label: 'Esfera (Sphere)', nodeClass: 'MeshInstance3D', preset: 'sphere', group: '3D' },
  { label: 'Cilindro', nodeClass: 'MeshInstance3D', preset: 'cylinder', group: '3D' },
  { label: 'Cone', nodeClass: 'MeshInstance3D', preset: 'cone', group: '3D' },
  { label: 'Cápsula', nodeClass: 'MeshInstance3D', preset: 'capsule', group: '3D' },
  { label: 'Plano (Chão)', nodeClass: 'MeshInstance3D', preset: 'plane', group: '3D' },
  { label: 'Torus', nodeClass: 'MeshInstance3D', preset: 'torus', group: '3D' },
  { label: 'Personagem Rigged (1.80m)', nodeClass: 'Skeleton3D', preset: 'rigged_character', group: 'Prefabs' },
  { label: 'Explorer Bot (1.80m)', nodeClass: 'CharacterBody3D', preset: 'composite_character', group: 'Prefabs' },
  { label: 'Carro (4.50m)', nodeClass: 'VehicleBody3D', preset: 'composite_car', group: 'Prefabs' },
  { label: 'Porta (2.20m)', nodeClass: 'StaticBody3D', preset: 'composite_door', group: 'Prefabs' },
  { label: 'Escada (0.18m/degrau)', nodeClass: 'StaticBody3D', preset: 'composite_stairs', group: 'Prefabs' },
  { label: 'Caixa Industrial', nodeClass: 'RigidBody3D', preset: 'composite_crate', group: 'Prefabs' },
  { label: 'Cristal Energético', nodeClass: 'MeshInstance3D', preset: 'composite_crystal', group: 'Prefabs' },
  { label: 'Árvore Composta', nodeClass: 'Node3D', preset: 'composite_tree', group: 'Prefabs' },
  { label: 'Directional Light', nodeClass: 'DirectionalLight3D', preset: 'dir_light', group: 'Luz' },
  { label: 'Omni / Point Light', nodeClass: 'OmniLight3D', preset: 'point_light', group: 'Luz' },
  { label: 'Spot Light', nodeClass: 'SpotLight3D', preset: 'spot_light', group: 'Luz' },
  { label: 'Camera', nodeClass: 'Camera3D', preset: 'camera', group: 'Câmera' },
  { label: 'Terreno Procedural', nodeClass: 'Terrain3D', preset: 'terrain', group: 'Mundo' },
  { label: 'Mundo Gigante (2048m)', nodeClass: 'WorldPartition', preset: 'world_terrain', group: 'Mundo' },
  { label: 'Água Shader', nodeClass: 'Water3D', preset: 'water', group: 'Mundo' },
  { label: 'Vegetação Instanciada', nodeClass: 'MultiMesh3D', preset: 'vegetation', group: 'Mundo' },
];

function getEntityIcon(obj: GameObject) {
  if (obj.terrain) return <Mountain className="w-3.5 h-3.5 shrink-0" />;
  if (obj.water) return <Waves className="w-3.5 h-3.5 shrink-0" />;
  if (obj.vegetation) return <Trees className="w-3.5 h-3.5 shrink-0" />;
  if (obj.light) return <Sun className="w-3.5 h-3.5 shrink-0" />;
  if (obj.camera) return <Camera className="w-3.5 h-3.5 shrink-0" />;
  if (obj.mesh) return <Box className="w-3.5 h-3.5 shrink-0" />;
  return <Layers className="w-3.5 h-3.5 shrink-0" />;
}

function isDescendant(
  objects: GameObject[],
  possibleParentId: string,
  nodeId: string
): boolean {
  const byId = new Map(objects.map((o) => [o.id, o]));
  let cur: string | null = possibleParentId;
  const guard = new Set<string>();
  while (cur && !guard.has(cur)) {
    if (cur === nodeId) return true;
    guard.add(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}

export const HierarchyPanel: React.FC<HierarchyPanelProps> = ({
  sceneName,
  objects,
  selectedId,
  dimension = '3D',
  onSelect,
  onToggleActive,
  onDuplicate,
  onDelete,
  onAddEntity,
  onReparent,
  onClose,
  fullWidth = false,
  hideHeader = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sceneExpanded, setSceneExpanded] = useState(true);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | '__root__' | null>(null);
  const [query, setQuery] = useState('');

  const childrenCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of objects) {
      if (o.parentId) {
        map.set(o.parentId, (map.get(o.parentId) || 0) + 1);
      }
    }
    return map;
  }, [objects]);

  const orderedRows = useMemo(() => {
    const result: { obj: GameObject; depth: number; hasChildren: boolean }[] = [];
    const visited = new Set<string>();
    const isFiltering = Boolean(query.trim());

    const walk = (parentId: string | null, depth: number) => {
      const children = objects.filter((o) => o.parentId === parentId);
      for (const c of children) {
        if (visited.has(c.id)) continue;
        visited.add(c.id);
        const hasChildren = (childrenCountMap.get(c.id) || 0) > 0;
        result.push({ obj: c, depth, hasChildren });
        if (isFiltering || !collapsedIds.has(c.id)) {
          walk(c.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    for (const o of objects) {
      if (!visited.has(o.id)) {
        result.push({
          obj: o,
          depth: 0,
          hasChildren: (childrenCountMap.get(o.id) || 0) > 0,
        });
      }
    }

    if (!isFiltering) return result;
    const q = query.toLowerCase();
    return result.filter(
      (r) =>
        r.obj.name.toLowerCase().includes(q) ||
        getGodotNodeClass(r.obj, dimension).toLowerCase().includes(q)
    );
  }, [objects, query, collapsedIds, childrenCountMap, dimension]);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDropOnTarget = (targetParentId: string | null) => {
    if (!onReparent || !draggedId) return;
    if (draggedId === targetParentId) return;
    if (targetParentId && isDescendant(objects, targetParentId, draggedId)) return;
    onReparent(draggedId, targetParentId);
    setDraggedId(null);
    setDropTargetId(null);
  };

  return (
    <aside
      className={`${
        fullWidth ? 'w-full' : 'w-[252px] xl:w-[272px] shrink-0'
      } bg-[#0B0B0E] ${
        hideHeader ? '' : 'border border-white/10 rounded-lg'
      } flex flex-col h-full select-none relative overflow-hidden`}
    >
      {/* Header */}
      {!hideHeader ? (
        <div className="h-9 px-3 border-b border-white/10 flex items-center justify-between shrink-0 bg-[#0D0D11]">
          <div className="flex items-center gap-2 min-w-0">
            <Box className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span className="font-display text-xs font-semibold text-white truncate">
              Árvore de Cena
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="Adicionar Nó"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
                title="Ocultar painel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="px-2 pt-1.5 pb-1 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-zinc-400 truncate">
            Nós ({objects.length})
          </span>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2 h-6 rounded-[2px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Nó
          </button>
        </div>
      )}

      {/* Search */}
      <div className="p-1.5 border-b border-white/10 shrink-0">
        <div className="relative">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar nós..."
            className="w-full h-6 pl-7 pr-2 rounded-[2px] bg-[#070709] border border-white/10 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35"
          />
        </div>
      </div>

      {/* Add Node Dropdown */}
      {menuOpen && (
        <div className="absolute top-10 right-2 left-2 z-30 max-h-72 overflow-y-auto rounded-[4px] bg-[#131318] border border-white/18 py-1 shadow-2xl">
          {ADD_OPTIONS.map((opt) => (
            <button
              key={opt.preset}
              type="button"
              onClick={() => {
                onAddEntity(opt.preset);
                setMenuOpen(false);
              }}
              className="w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="truncate">{opt.label}</span>
              <span className="text-[9px] font-mono-tabular opacity-60 shrink-0">
                {opt.nodeClass}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Scene Tree with drag-and-drop reparenting */}
      <div
        className="flex-1 overflow-y-auto py-1"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        {/* Root Scene Row (drop zone to move to root) */}
        <div
          onClick={() => setSceneExpanded((v) => !v)}
          onDragOver={(e) => {
            if (!onReparent || !draggedId) return;
            e.preventDefault();
            setDropTargetId('__root__');
          }}
          onDragLeave={() => {
            if (dropTargetId === '__root__') setDropTargetId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDropOnTarget(null);
          }}
          className={`px-2 h-7 flex items-center justify-between text-xs text-zinc-200 hover:bg-white/5 cursor-pointer font-medium ${
            dropTargetId === '__root__' ? 'bg-white/15 ring-1 ring-inset ring-white/50' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {sceneExpanded ? (
              <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" />
            )}
            <Globe className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span className="truncate">{sceneName}</span>
          </div>
          <span className="text-[9px] font-mono-tabular text-zinc-500">
            {dimension === '2D' ? 'Node2D' : 'Node3D'}
          </span>
        </div>

        {sceneExpanded &&
          orderedRows.map(({ obj, depth, hasChildren }) => {
            const isSelected = obj.id === selectedId;
            const isCollapsed = collapsedIds.has(obj.id);
            const isDrop = dropTargetId === obj.id;
            const nodeClass = getGodotNodeClass(obj, dimension);
            return (
              <div
                key={obj.id}
                draggable={Boolean(onReparent)}
                onDragStart={(e) => {
                  if (!onReparent) return;
                  setDraggedId(obj.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDropTargetId(null);
                }}
                onDragOver={(e) => {
                  if (!onReparent || !draggedId || draggedId === obj.id) return;
                  if (isDescendant(objects, obj.id, draggedId)) return;
                  e.preventDefault();
                  setDropTargetId(obj.id);
                }}
                onDragLeave={() => {
                  if (dropTargetId === obj.id) setDropTargetId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleDropOnTarget(obj.id);
                }}
                onClick={() => onSelect(obj.id)}
                title={`${obj.name} (${nodeClass})${onReparent ? ' — arraste para reparentear' : ''}`}
                style={{ paddingLeft: `${12 + depth * 14}px` }}
                className={`group pr-1.5 h-7 flex items-center justify-between gap-1 text-xs cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-white text-[#070709] font-medium'
                    : 'text-zinc-300 hover:bg-white/6'
                } ${!obj.active && !isSelected ? 'opacity-45' : ''} ${
                  isDrop ? 'ring-1 ring-inset ring-white bg-white/15' : ''
                }`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCollapse(obj.id);
                      }}
                      className="w-3.5 h-3.5 flex items-center justify-center shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  ) : (
                    <span className="w-3.5 shrink-0" />
                  )}
                  <span
                    className={isSelected ? 'text-[#070709]' : 'text-zinc-400'}
                  >
                    {getEntityIcon(obj)}
                  </span>
                  <span className="truncate ml-0.5">{obj.name}</span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="Duplicar"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicate(obj.id);
                    }}
                    className={`p-0.5 rounded hover:bg-black/15 cursor-pointer ${
                      isSelected
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Excluir"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(obj.id);
                    }}
                    className={`p-0.5 rounded hover:bg-red-500/20 hover:text-red-500 cursor-pointer ${
                      isSelected
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title={obj.active ? 'Ocultar' : 'Mostrar'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleActive(obj.id);
                    }}
                    className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
                  >
                    {obj.active ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
      </div>
    </aside>
  );
};

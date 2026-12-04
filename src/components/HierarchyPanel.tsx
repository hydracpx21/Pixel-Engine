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
import { GameObject, GeometryKind } from '../types/engine';

interface HierarchyPanelProps {
  sceneName: string;
  objects: GameObject[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onToggleActive: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddEntity: (kind: AddEntityPreset) => void;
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

const ADD_OPTIONS: { label: string; preset: AddEntityPreset; group: string }[] = [
  { label: 'Personagem Rigged (Esqueleto 19 Ossos)', preset: 'rigged_character', group: 'Prefabs' },
  { label: 'Explorer Bot (Hero)', preset: 'composite_character', group: 'Prefabs' },
  { label: 'Caixa Industrial', preset: 'composite_crate', group: 'Prefabs' },
  { label: 'Cristal Energético', preset: 'composite_crystal', group: 'Prefabs' },
  { label: 'Árvore Composta', preset: 'composite_tree', group: 'Prefabs' },
  { label: 'Cubo (Box)', preset: 'box', group: 'Primitivas' },
  { label: 'Esfera (Sphere)', preset: 'sphere', group: 'Primitivas' },
  { label: 'Cilindro', preset: 'cylinder', group: 'Primitivas' },
  { label: 'Cone', preset: 'cone', group: 'Primitivas' },
  { label: 'Cápsula', preset: 'capsule', group: 'Primitivas' },
  { label: 'Torus', preset: 'torus', group: 'Primitivas' },
  { label: 'Sprite 2D', preset: 'sprite2d', group: 'Primitivas' },
  { label: 'Point Light', preset: 'point_light', group: 'Luz & Câmera' },
  { label: 'Spot Light', preset: 'spot_light', group: 'Luz & Câmera' },
  { label: 'Directional Light', preset: 'dir_light', group: 'Luz & Câmera' },
  { label: 'Camera', preset: 'camera', group: 'Luz & Câmera' },
  { label: 'Terreno Procedural', preset: 'terrain', group: 'Mundo' },
  { label: 'Mundo Gigante (2048m Chunks)', preset: 'world_terrain', group: 'Mundo' },
  { label: 'Água Shader', preset: 'water', group: 'Mundo' },
  { label: 'Vegetação Instanciada', preset: 'vegetation', group: 'Mundo' },
  { label: 'Objeto Vazio', preset: 'empty', group: 'Outros' },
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

export const HierarchyPanel: React.FC<HierarchyPanelProps> = ({
  sceneName,
  objects,
  selectedId,
  onSelect,
  onToggleActive,
  onDuplicate,
  onDelete,
  onAddEntity,
  onClose,
  fullWidth = false,
  hideHeader = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sceneExpanded, setSceneExpanded] = useState(true);
  const [query, setQuery] = useState('');

  const orderedRows = useMemo(() => {
    const result: { obj: GameObject; depth: number }[] = [];
    const visited = new Set<string>();

    const walk = (parentId: string | null, depth: number) => {
      const children = objects.filter((o) => o.parentId === parentId);
      for (const c of children) {
        if (visited.has(c.id)) continue;
        visited.add(c.id);
        result.push({ obj: c, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    for (const o of objects) {
      if (!visited.has(o.id)) result.push({ obj: o, depth: 0 });
    }

    if (!query.trim()) return result;
    const q = query.toLowerCase();
    return result.filter((r) => r.obj.name.toLowerCase().includes(q));
  }, [objects, query]);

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
              Hierarquia de Cena
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="Adicionar Objeto"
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
        <div className="px-2 pt-2 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-zinc-400 truncate">
            Objetos da Cena ({objects.length})
          </span>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 h-7 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Adicionar
          </button>
        </div>
      )}

      {/* Search */}
      <div className="p-2 border-b border-white/10 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar..."
            className="w-full h-7 pl-8 pr-2 rounded bg-[#070709] border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/35"
          />
        </div>
      </div>

      {/* Add Object Dropdown */}
      {menuOpen && (
        <div className="absolute top-10 right-2 left-2 z-30 max-h-80 overflow-y-auto rounded-md bg-[#131318] border border-white/15 py-1.5 shadow-2xl">
          {ADD_OPTIONS.map((opt) => (
            <button
              key={opt.preset}
              type="button"
              onClick={() => {
                onAddEntity(opt.preset);
                setMenuOpen(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center justify-between transition-colors cursor-pointer"
            >
              <span>{opt.label}</span>
              <span className="text-[10px] opacity-60">{opt.group}</span>
            </button>
          ))}
        </div>
      )}

      {/* Scene Tree */}
      <div
        className="flex-1 overflow-y-auto py-1.5"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        {/* Root Scene Row */}
        <div
          onClick={() => setSceneExpanded((v) => !v)}
          className="px-2.5 h-7 flex items-center justify-between text-xs text-zinc-200 hover:bg-white/5 cursor-pointer font-medium"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {sceneExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            )}
            <Globe className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span className="truncate">{sceneName}</span>
          </div>
          <span className="text-[10px] font-mono-tabular text-zinc-500">
            {objects.length}
          </span>
        </div>

        {sceneExpanded &&
          orderedRows.map(({ obj, depth }) => {
            const isSelected = obj.id === selectedId;
            return (
              <div
                key={obj.id}
                onClick={() => onSelect(obj.id)}
                style={{ paddingLeft: `${24 + depth * 14}px` }}
                className={`group pr-2 h-7 flex items-center justify-between gap-1 text-xs cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-white text-[#070709] font-medium'
                    : 'text-zinc-300 hover:bg-white/6'
                } ${!obj.active && !isSelected ? 'opacity-45' : ''}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={isSelected ? 'text-[#070709]' : 'text-zinc-400'}
                  >
                    {getEntityIcon(obj)}
                  </span>
                  <span className="truncate">{obj.name}</span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="Duplicar"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicate(obj.id);
                    }}
                    className={`p-1 rounded hover:bg-black/15 cursor-pointer ${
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
                    className={`p-1 rounded hover:bg-red-500/20 hover:text-red-500 cursor-pointer ${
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
                    className="p-1 rounded hover:bg-black/15 cursor-pointer"
                  >
                    {obj.active ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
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

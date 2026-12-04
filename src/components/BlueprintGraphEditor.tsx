import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  GitBranch,
  Link2,
  Play,
  Plus,
  Trash2,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BlueprintAsset,
  BlueprintConnection,
  BlueprintNode,
  BlueprintNodeType,
  BlueprintPinKind,
  GameObject,
} from '../types/engine';
import {
  arePinsCompatible,
  BLUEPRINT_NODE_CATALOG,
  BLUEPRINT_PIN_COLORS,
  BlueprintCategory,
  BlueprintPinSpec,
  compileBlueprintAsset,
  createBlueprintNode,
} from '../engine/blueprintRuntime';
import { PixelSelect } from './PixelSelect';

interface BlueprintGraphEditorProps {
  blueprints: BlueprintAsset[];
  activeBlueprintId: string | null;
  selectedObject: GameObject | null;
  compact?: boolean;
  onSelectBlueprint: (id: string) => void;
  onCreateBlueprint: () => void;
  onUpdateBlueprint: (updated: BlueprintAsset) => void;
  onDeleteBlueprint: (id: string) => void;
  onAttachBlueprintToSelected?: (blueprintId: string) => void;
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

interface PendingWire {
  fromNodeId: string;
  fromPin: string;
  kind: BlueprintPinKind;
  cursorX: number;
  cursorY: number;
}

const NODE_HEADER_HEIGHT = 36;
const NODE_ROW_HEIGHT = 30;
const NODE_BODY_TOP_PAD = 8;

function getNodePinPoint(
  node: BlueprintNode,
  direction: 'input' | 'output',
  pinId: string
): { x: number; y: number } {
  const spec = BLUEPRINT_NODE_CATALOG[node.type];
  const width = spec?.width || 210;
  const list = direction === 'input' ? spec?.inputs || [] : spec?.outputs || [];
  const idx = Math.max(
    0,
    list.findIndex((p) => p.id === pinId)
  );
  const y =
    node.y +
    NODE_HEADER_HEIGHT +
    NODE_BODY_TOP_PAD +
    idx * NODE_ROW_HEIGHT +
    NODE_ROW_HEIGHT / 2;
  const x = direction === 'input' ? node.x + 12 : node.x + width - 12;
  return { x, y };
}

function makeBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.52);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

const NODE_CATEGORIES: BlueprintCategory[] = [
  'Eventos',
  'Fluxo',
  'Ações & Física',
  'Input & Mundo',
  'Matemática',
];

export const BlueprintGraphEditor: React.FC<BlueprintGraphEditorProps> = ({
  blueprints,
  activeBlueprintId,
  selectedObject,
  compact = false,
  onSelectBlueprint,
  onCreateBlueprint,
  onUpdateBlueprint,
  onDeleteBlueprint,
  onAttachBlueprintToSelected,
  onLog,
}) => {
  const currentBp = useMemo(
    () =>
      blueprints.find((b) => b.id === activeBlueprintId) ||
      blueprints[0] ||
      null,
    [blueprints, activeBlueprintId]
  );

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const [zoom, setZoom] = useState<number>(compact ? 0.85 : 1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [compileMsg, setCompileMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [pendingWire, setPendingWire] = useState<PendingWire | null>(null);
  const [tapSourcePin, setTapSourcePin] = useState<{
    fromNodeId: string;
    fromPin: string;
    kind: BlueprintPinKind;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<
    | {
        mode: 'node';
        nodeId: string;
        startPointerX: number;
        startPointerY: number;
        startNodeX: number;
        startNodeY: number;
      }
    | {
        mode: 'pan';
        startPointerX: number;
        startPointerY: number;
        startPanX: number;
        startPanY: number;
      }
    | null
  >(null);

  const clientToGraph = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const compilation = useMemo(() => {
    if (!currentBp) return null;
    return compileBlueprintAsset(currentBp, {
      input: {
        GetKey: () => false,
        GetKeyDown: () => false,
        GetAxis: () => 0,
      },
      debug: {
        log: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
      time: { deltaTime: 0.016, elapsed: 0 },
      findByName: () => null,
    });
  }, [currentBp]);

  const handleCompileClick = () => {
    if (!currentBp || !compilation) return;
    if (compilation.error) {
      setCompileMsg({ ok: false, text: compilation.error });
      onLog?.('warn', `Blueprint "${currentBp.name}": ${compilation.error}`);
    } else {
      const msg = `Blueprint "${currentBp.name}" compilado (${compilation.nodeCount} nós, ${compilation.connectionCount} conexões).`;
      setCompileMsg({ ok: true, text: msg });
      onLog?.('info', msg);
    }
  };

  const handleAddNode = (type: BlueprintNodeType) => {
    if (!currentBp) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    const centerX = rect ? (rect.width * 0.45 - pan.x) / zoom : 220;
    const centerY = rect ? (rect.height * 0.4 - pan.y) / zoom : 160;
    const jitter = (currentBp.nodes.length % 5) * 22;
    const node = createBlueprintNode(
      type,
      Math.round(centerX + jitter),
      Math.round(centerY + jitter)
    );
    onUpdateBlueprint({
      ...currentBp,
      nodes: [...currentBp.nodes, node],
    });
    setSelectedNodeId(node.id);
    setPaletteOpen(false);
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!currentBp) return;
    onUpdateBlueprint({
      ...currentBp,
      nodes: currentBp.nodes.filter((n) => n.id !== nodeId),
      connections: currentBp.connections.filter(
        (c) => c.fromNodeId !== nodeId && c.toNodeId !== nodeId
      ),
    });
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const connectPins = (
    fromNodeId: string,
    fromPin: string,
    fromKind: BlueprintPinKind,
    toNodeId: string,
    toPin: string,
    toKind: BlueprintPinKind
  ) => {
    if (!currentBp) return;
    if (fromNodeId === toNodeId) return;
    if (!arePinsCompatible(fromKind, toKind)) {
      onLog?.(
        'warn',
        `Pinos incompatíveis: ${fromKind.toUpperCase()} → ${toKind.toUpperCase()}`
      );
      return;
    }

    // One output exec pin fans to one target; one input data pin accepts one wire
    const filtered = currentBp.connections.filter((c) => {
      if (fromKind === 'exec' && c.fromNodeId === fromNodeId && c.fromPin === fromPin) {
        return false;
      }
      if (toKind !== 'exec' && c.toNodeId === toNodeId && c.toPin === toPin) {
        return false;
      }
      if (
        c.fromNodeId === fromNodeId &&
        c.fromPin === fromPin &&
        c.toNodeId === toNodeId &&
        c.toPin === toPin
      ) {
        return false;
      }
      return true;
    });

    const newConn: BlueprintConnection = {
      id: `bpc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fromNodeId,
      fromPin,
      toNodeId,
      toPin,
      kind: fromKind,
    };

    onUpdateBlueprint({
      ...currentBp,
      connections: [...filtered, newConn],
    });
    setTapSourcePin(null);
    setPendingWire(null);
  };

  const removeConnection = (connId: string) => {
    if (!currentBp) return;
    onUpdateBlueprint({
      ...currentBp,
      connections: currentBp.connections.filter((c) => c.id !== connId),
    });
    if (selectedConnId === connId) setSelectedConnId(null);
  };

  const isAttachedToSelected = Boolean(
    selectedObject &&
      currentBp &&
      selectedObject.blueprint?.blueprintId === currentBp.id &&
      selectedObject.blueprint?.enabled !== false
  );

  if (!currentBp) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#060608] text-zinc-400 p-6 gap-3">
        <GitBranch className="w-8 h-8 text-zinc-500" />
        <p className="text-xs text-zinc-300">
          Nenhum Blueprint visual criado neste projeto.
        </p>
        <button
          type="button"
          onClick={onCreateBlueprint}
          className="h-9 px-4 rounded-lg bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Criar Blueprint UE5
        </button>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-[#060608] overflow-hidden select-none relative">
      {/* Top Blueprint Toolbar */}
      <div className="px-2.5 py-1.5 border-b border-white/10 bg-[#0B0B0F] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onCreateBlueprint}
            className="h-7 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo BP
          </button>

          <PixelSelect
            value={currentBp.id}
            onChange={(val) => {
              onSelectBlueprint(val);
              setSelectedNodeId(null);
              setSelectedConnId(null);
              setTapSourcePin(null);
            }}
            options={blueprints.map((b) => ({
              value: b.id,
              label: b.name,
            }))}
            menuMinWidth={180}
            className="h-7 px-2 rounded min-w-[130px] max-w-[200px]"
          />

          <input
            type="text"
            value={currentBp.name}
            onChange={(e) =>
              onUpdateBlueprint({ ...currentBp, name: e.target.value })
            }
            className="h-7 px-2 rounded bg-[#060608] border border-white/12 text-[11px] font-mono-tabular text-white w-32 sm:w-40 focus:outline-none focus:border-white/40"
          />

          <button
            type="button"
            onClick={() => setPaletteOpen((v) => !v)}
            className={`h-7 px-2.5 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
              paletteOpen
                ? 'bg-white text-[#070709] border-white'
                : 'bg-[#14141B] border-white/15 text-white hover:border-white/35'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Cubo / Nó
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {selectedObject && onAttachBlueprintToSelected && (
            <button
              type="button"
              onClick={() => onAttachBlueprintToSelected(currentBp.id)}
              className={`h-7 px-2.5 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                isAttachedToSelected
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#14141B] border-white/15 text-zinc-200 hover:border-white/40 hover:text-white'
              }`}
              title={`Conectar este Blueprint ao objeto ${selectedObject.name}`}
            >
              {isAttachedToSelected ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span className="truncate max-w-[140px]">
                {isAttachedToSelected
                  ? `Ativo em ${selectedObject.name}`
                  : `Anexar em ${selectedObject.name}`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCompileClick}
            className="h-7 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <Play className="w-3 h-3 fill-current" />
            Compilar
          </button>

          <button
            type="button"
            onClick={() => setShowCodePreview((v) => !v)}
            className={`h-7 px-2 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
              showCodePreview
                ? 'bg-white text-[#070709] border-white font-semibold'
                : 'bg-[#14141B] border-white/15 text-zinc-300 hover:text-white'
            }`}
            title="Visualizar fluxo compilado"
          >
            <Code2 className="w-3.5 h-3.5" />
          </button>

          {blueprints.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteBlueprint(currentBp.id)}
              className="h-7 px-2 rounded bg-[#14141B] border border-white/15 text-zinc-400 hover:text-red-400 cursor-pointer"
              title="Excluir Blueprint"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Status / Tap-to-Connect Hint Banner */}
      {(compileMsg || tapSourcePin || selectedConnId) && (
        <div className="px-3 py-1 border-b border-white/10 bg-[#0D0D14] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 truncate">
            {tapSourcePin ? (
              <span className="text-sky-300">
                Toque/clique em um pino de entrada compatível ({tapSourcePin.kind}) para conectar ou clique fora para cancelar.
              </span>
            ) : selectedConnId ? (
              <span className="text-zinc-200">
                Conexão selecionada — clique no botão para desconectar.
              </span>
            ) : compileMsg ? (
              <span className={compileMsg.ok ? 'text-emerald-300' : 'text-amber-300'}>
                {compileMsg.text}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {selectedConnId && (
              <button
                type="button"
                onClick={() => removeConnection(selectedConnId)}
                className="px-2 py-0.5 rounded bg-red-500/20 border border-red-400/40 text-red-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Unlink className="w-3 h-3" />
                Desconectar
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTapSourcePin(null);
                setSelectedConnId(null);
                setCompileMsg(null);
              }}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Graph Canvas + Optional Palette/Code Drawer */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Node Catalog Drawer */}
        {paletteOpen && (
          <div className="w-60 sm:w-64 h-full border-r border-white/12 bg-[#0A0A0F] overflow-y-auto p-2.5 flex flex-col gap-3 z-30 shrink-0">
            <div className="flex items-center justify-between pb-1 border-b border-white/10">
              <span className="text-xs font-display font-semibold text-white">
                Catálogo de Nós (UE5)
              </span>
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {NODE_CATEGORIES.map((cat) => {
              const items = Object.values(BLUEPRINT_NODE_CATALOG).filter(
                (n) => n.category === cat
              );
              return (
                <div key={cat} className="flex flex-col gap-1">
                  <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-500 px-1">
                    {cat}
                  </div>
                  {items.map((spec) => (
                    <button
                      key={spec.type}
                      type="button"
                      onClick={() => handleAddNode(spec.type)}
                      className="w-full px-2.5 py-1.5 rounded border border-white/10 bg-[#111118] hover:border-white/35 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: spec.headerColor }}
                        />
                        <span className="text-xs font-medium text-white truncate">
                          {spec.title}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate mt-0.5 pl-4">
                        {spec.subtitle}
                      </div>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        )}

        {/* Interactive Graph Viewport */}
        <div
          ref={canvasRef}
          className="flex-1 h-full relative overflow-hidden touch-none cursor-grab active:cursor-grabbing"
          style={{
            backgroundColor: '#07080C',
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)',
            backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
          onPointerDown={(e) => {
            if (e.target !== canvasRef.current && e.target !== e.currentTarget) {
              return;
            }
            setSelectedNodeId(null);
            setSelectedConnId(null);
            setTapSourcePin(null);
            dragRef.current = {
              mode: 'pan',
              startPointerX: e.clientX,
              startPointerY: e.clientY,
              startPanX: pan.x,
              startPanY: pan.y,
            };
          }}
          onPointerMove={(e) => {
            if (pendingWire) {
              const pt = clientToGraph(e.clientX, e.clientY);
              setPendingWire((prev) =>
                prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null
              );
            }
            const drag = dragRef.current;
            if (!drag) return;
            if (drag.mode === 'pan') {
              setPan({
                x: drag.startPanX + (e.clientX - drag.startPointerX),
                y: drag.startPanY + (e.clientY - drag.startPointerY),
              });
            } else if (drag.mode === 'node') {
              const dx = (e.clientX - drag.startPointerX) / zoom;
              const dy = (e.clientY - drag.startPointerY) / zoom;
              onUpdateBlueprint({
                ...currentBp,
                nodes: currentBp.nodes.map((n) =>
                  n.id === drag.nodeId
                    ? {
                        ...n,
                        x: Math.round(drag.startNodeX + dx),
                        y: Math.round(drag.startNodeY + dy),
                      }
                    : n
                ),
              });
            }
          }}
          onPointerUp={() => {
            dragRef.current = null;
            if (pendingWire) {
              setPendingWire(null);
            }
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setPendingWire(null);
          }}
        >
          {/* Transformed Graph Layer */}
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
            }}
            className="absolute inset-0 pointer-events-none"
          >
            {/* SVG Connections Layer */}
            <svg
              className="overflow-visible absolute top-0 left-0 w-px h-px pointer-events-auto"
              style={{ zIndex: 1 }}
            >
              {currentBp.connections.map((conn) => {
                const fromNode = currentBp.nodes.find((n) => n.id === conn.fromNodeId);
                const toNode = currentBp.nodes.find((n) => n.id === conn.toNodeId);
                if (!fromNode || !toNode) return null;
                const p1 = getNodePinPoint(fromNode, 'output', conn.fromPin);
                const p2 = getNodePinPoint(toNode, 'input', conn.toPin);
                const d = makeBezierPath(p1.x, p1.y, p2.x, p2.y);
                const color = BLUEPRINT_PIN_COLORS[conn.kind] || '#ffffff';
                const isSel = selectedConnId === conn.id;
                return (
                  <g
                    key={conn.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedConnId(conn.id);
                    }}
                    className="cursor-pointer"
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSel ? '#facc15' : color}
                      strokeWidth={isSel ? 3.5 : conn.kind === 'exec' ? 2.8 : 2.2}
                      strokeOpacity={isSel ? 1 : 0.92}
                    />
                  </g>
                );
              })}

              {pendingWire &&
                (() => {
                  const fromNode = currentBp.nodes.find(
                    (n) => n.id === pendingWire.fromNodeId
                  );
                  if (!fromNode) return null;
                  const p1 = getNodePinPoint(
                    fromNode,
                    'output',
                    pendingWire.fromPin
                  );
                  const d = makeBezierPath(
                    p1.x,
                    p1.y,
                    pendingWire.cursorX,
                    pendingWire.cursorY
                  );
                  return (
                    <path
                      d={d}
                      fill="none"
                      stroke={BLUEPRINT_PIN_COLORS[pendingWire.kind]}
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      className="pointer-events-none"
                    />
                  );
                })()}
            </svg>

            {/* Draggable UE5 Node Cubes */}
            {currentBp.nodes.map((node) => {
              const spec = BLUEPRINT_NODE_CATALOG[node.type];
              if (!spec) return null;
              const width = spec.width || 210;
              const rowCount = Math.max(spec.inputs.length, spec.outputs.length);
              const isSelected = selectedNodeId === node.id;

              return (
                <div
                  key={node.id}
                  style={{
                    left: node.x,
                    top: node.y,
                    width,
                    zIndex: isSelected ? 10 : 5,
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                  }}
                  className={`absolute rounded-lg bg-[#101218]/95 border shadow-[0_12px_30px_rgba(0,0,0,0.65)] pointer-events-auto ${
                    isSelected ? 'border-white ring-1 ring-white/40' : 'border-white/20'
                  }`}
                >
                  {/* Node Header (Drag Handle) */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      dragRef.current = {
                        mode: 'node',
                        nodeId: node.id,
                        startPointerX: e.clientX,
                        startPointerY: e.clientY,
                        startNodeX: node.x,
                        startNodeY: node.y,
                      };
                    }}
                    style={{
                      height: NODE_HEADER_HEIGHT,
                      background: `linear-gradient(135deg, ${spec.headerColor}, #14161f)`,
                    }}
                    className="px-2.5 rounded-t-[7px] border-b border-white/15 flex items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-display font-bold text-white truncate leading-tight">
                        {spec.title}
                      </div>
                      <div className="text-[9px] text-white/65 truncate leading-tight">
                        {spec.subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteNode(node.id);
                      }}
                      className="text-white/50 hover:text-white p-0.5 cursor-pointer shrink-0"
                      title="Remover nó"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Node Pins Body */}
                  <div
                    style={{ paddingTop: NODE_BODY_TOP_PAD, paddingBottom: 8 }}
                    className="flex flex-col"
                  >
                    {Array.from({ length: rowCount }).map((_, rowIdx) => {
                      const inPin: BlueprintPinSpec | undefined = spec.inputs[rowIdx];
                      const outPin: BlueprintPinSpec | undefined = spec.outputs[rowIdx];
                      const inConn = inPin
                        ? currentBp.connections.find(
                            (c) => c.toNodeId === node.id && c.toPin === inPin.id
                          )
                        : undefined;
                      const outConnected = outPin
                        ? currentBp.connections.some(
                            (c) => c.fromNodeId === node.id && c.fromPin === outPin.id
                          )
                        : false;

                      return (
                        <div
                          key={rowIdx}
                          style={{ height: NODE_ROW_HEIGHT }}
                          className="px-2 flex items-center justify-between gap-2 text-[10px]"
                        >
                          {/* Input Pin Left */}
                          {inPin ? (
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <button
                                type="button"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  if (tapSourcePin) {
                                    connectPins(
                                      tapSourcePin.fromNodeId,
                                      tapSourcePin.fromPin,
                                      tapSourcePin.kind,
                                      node.id,
                                      inPin.id,
                                      inPin.kind
                                    );
                                  } else if (inConn) {
                                    removeConnection(inConn.id);
                                  }
                                }}
                                onPointerUp={(e) => {
                                  e.stopPropagation();
                                  if (pendingWire) {
                                    connectPins(
                                      pendingWire.fromNodeId,
                                      pendingWire.fromPin,
                                      pendingWire.kind,
                                      node.id,
                                      inPin.id,
                                      inPin.kind
                                    );
                                  }
                                }}
                                title={
                                  inConn
                                    ? 'Clique para desconectar'
                                    : `Entrada (${inPin.kind})`
                                }
                                className="w-4 h-4 flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                {inPin.kind === 'exec' ? (
                                  <span
                                    className="inline-block w-0 h-0 border-t-[5px] border-b-[5px] border-l-[8px] border-t-transparent border-b-transparent"
                                    style={{
                                      borderLeftColor: inConn
                                        ? '#ffffff'
                                        : 'rgba(255,255,255,0.65)',
                                    }}
                                  />
                                ) : (
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border-[1.5px]"
                                    style={{
                                      borderColor: BLUEPRINT_PIN_COLORS[inPin.kind],
                                      backgroundColor: inConn
                                        ? BLUEPRINT_PIN_COLORS[inPin.kind]
                                        : '#060608',
                                    }}
                                  />
                                )}
                              </button>

                              {inPin.label && (
                                <span className="text-zinc-300 truncate shrink-0">
                                  {inPin.label}
                                </span>
                              )}

                              {/* Inline literal editor when not wired */}
                              {inPin.kind !== 'exec' &&
                                !inConn &&
                                !inPin.hideInlineWhenUnwired && (
                                  <div
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className="min-w-0 flex-1 flex justify-end"
                                  >
                                    {inPin.enumOptions ? (
                                      <PixelSelect
                                        value={String(
                                          node.inputs[inPin.id] ?? inPin.defaultValue ?? ''
                                        )}
                                        onChange={(val) =>
                                          onUpdateBlueprint({
                                            ...currentBp,
                                            nodes: currentBp.nodes.map((n) =>
                                              n.id === node.id
                                                ? {
                                                    ...n,
                                                    inputs: {
                                                      ...n.inputs,
                                                      [inPin.id]: val,
                                                    },
                                                  }
                                                : n
                                            ),
                                          })
                                        }
                                        options={inPin.enumOptions}
                                        menuMinWidth={135}
                                        className="h-5 px-1.5 rounded text-[9px] max-w-[96px]"
                                      />
                                    ) : inPin.kind === 'bool' ? (
                                      <input
                                        type="checkbox"
                                        checked={Boolean(
                                          node.inputs[inPin.id] ?? inPin.defaultValue
                                        )}
                                        onChange={(e) =>
                                          onUpdateBlueprint({
                                            ...currentBp,
                                            nodes: currentBp.nodes.map((n) =>
                                              n.id === node.id
                                                ? {
                                                    ...n,
                                                    inputs: {
                                                      ...n.inputs,
                                                      [inPin.id]: e.target.checked,
                                                    },
                                                  }
                                                : n
                                            ),
                                          })
                                        }
                                        className="accent-red-400 cursor-pointer"
                                      />
                                    ) : inPin.kind === 'float' ? (
                                      <input
                                        type="number"
                                        step="0.1"
                                        value={Number(
                                          node.inputs[inPin.id] ?? inPin.defaultValue ?? 0
                                        )}
                                        onChange={(e) =>
                                          onUpdateBlueprint({
                                            ...currentBp,
                                            nodes: currentBp.nodes.map((n) =>
                                              n.id === node.id
                                                ? {
                                                    ...n,
                                                    inputs: {
                                                      ...n.inputs,
                                                      [inPin.id]:
                                                        parseFloat(e.target.value) || 0,
                                                    },
                                                  }
                                                : n
                                            ),
                                          })
                                        }
                                        className="w-12 h-5 px-1 rounded bg-[#060608] border border-white/15 font-mono-tabular text-[10px] text-white text-right focus:outline-none focus:border-white/50"
                                      />
                                    ) : (
                                      <input
                                        type="text"
                                        value={String(
                                          node.inputs[inPin.id] ?? inPin.defaultValue ?? ''
                                        )}
                                        onChange={(e) =>
                                          onUpdateBlueprint({
                                            ...currentBp,
                                            nodes: currentBp.nodes.map((n) =>
                                              n.id === node.id
                                                ? {
                                                    ...n,
                                                    inputs: {
                                                      ...n.inputs,
                                                      [inPin.id]: e.target.value,
                                                    },
                                                  }
                                                : n
                                            ),
                                          })
                                        }
                                        className="w-20 h-5 px-1.5 rounded bg-[#060608] border border-white/15 text-[10px] text-white focus:outline-none focus:border-white/50"
                                      />
                                    )}
                                  </div>
                                )}
                            </div>
                          ) : (
                            <div />
                          )}

                          {/* Output Pin Right */}
                          {outPin && (
                            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                              {outPin.label && (
                                <span className="text-zinc-300">{outPin.label}</span>
                              )}
                              <button
                                type="button"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  const pt = clientToGraph(e.clientX, e.clientY);
                                  setPendingWire({
                                    fromNodeId: node.id,
                                    fromPin: outPin.id,
                                    kind: outPin.kind,
                                    cursorX: pt.x,
                                    cursorY: pt.y,
                                  });
                                  setTapSourcePin((prev) =>
                                    prev &&
                                    prev.fromNodeId === node.id &&
                                    prev.fromPin === outPin.id
                                      ? null
                                      : {
                                          fromNodeId: node.id,
                                          fromPin: outPin.id,
                                          kind: outPin.kind,
                                        }
                                  );
                                }}
                                title={`Arraste ou toque para conectar (${outPin.kind})`}
                                className="w-4 h-4 flex items-center justify-center shrink-0 cursor-crosshair"
                              >
                                {outPin.kind === 'exec' ? (
                                  <span
                                    className="inline-block w-0 h-0 border-t-[5px] border-b-[5px] border-l-[8px] border-t-transparent border-b-transparent"
                                    style={{
                                      borderLeftColor:
                                        tapSourcePin?.fromNodeId === node.id &&
                                        tapSourcePin.fromPin === outPin.id
                                          ? '#38bdf8'
                                          : outConnected
                                          ? '#ffffff'
                                          : 'rgba(255,255,255,0.75)',
                                    }}
                                  />
                                ) : (
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border-[1.5px]"
                                    style={{
                                      borderColor:
                                        tapSourcePin?.fromNodeId === node.id &&
                                        tapSourcePin.fromPin === outPin.id
                                          ? '#ffffff'
                                          : BLUEPRINT_PIN_COLORS[outPin.kind],
                                      backgroundColor: outConnected
                                        ? BLUEPRINT_PIN_COLORS[outPin.kind]
                                        : '#060608',
                                    }}
                                  />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Floating Zoom Controls */}
          <div className="absolute bottom-3 right-3 flex items-center gap-1 p-1 rounded-lg bg-[#0B0B0F]/90 border border-white/15 z-20">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.1).toFixed(2))))}
              className="w-7 h-7 rounded flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/10 cursor-pointer"
              title="Diminuir Zoom"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 24, y: 24 });
              }}
              className="px-2 h-7 rounded text-[10px] font-mono-tabular text-zinc-200 hover:bg-white/10 cursor-pointer"
              title="Resetar Visão"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
              className="w-7 h-7 rounded flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/10 cursor-pointer"
              title="Ampliar Zoom"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Compiled Flow Side Drawer */}
        {showCodePreview && compilation && (
          <div className="w-64 sm:w-72 h-full border-l border-white/12 bg-[#09090D] p-3 flex flex-col gap-2 z-30 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-display font-semibold text-white">
                Fluxo Compilado (UE5)
              </span>
              <button
                type="button"
                onClick={() => setShowCodePreview(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-2.5 rounded bg-[#050507] border border-white/10 font-mono-tabular text-[11px] text-zinc-300 leading-relaxed whitespace-pre-wrap">
              {compilation.generatedCode}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

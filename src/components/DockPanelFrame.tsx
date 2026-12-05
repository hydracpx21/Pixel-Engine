import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripHorizontal,
  Minus,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  Sliders,
  Terminal,
  X,
} from 'lucide-react';

export type StudioPanelId =
  | 'hierarchy'
  | 'inspector'
  | 'assets'
  | 'console'
  | 'materials';

export type DockSide = 'left' | 'right' | 'bottom' | 'floating';

export interface PanelDockState {
  open: boolean;
  minimized: boolean;
  side: DockSide;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type DockLayoutMap = Record<StudioPanelId, PanelDockState>;

const DOCK_STORAGE_KEY = 'pixel_engine_dock_layout_v1';

export const PANEL_METADATA: Record<
  StudioPanelId,
  { title: string; shortTitle: string; icon: React.ComponentType<{ className?: string }> }
> = {
  hierarchy: { title: 'Hierarquia de Cena', shortTitle: 'Hierarquia', icon: Box },
  inspector: { title: 'Inspetor', shortTitle: 'Inspetor', icon: Sliders },
  assets: { title: 'Assets Browser', shortTitle: 'Assets', icon: Box },
  console: { title: 'Console', shortTitle: 'Console', icon: Terminal },
  materials: { title: 'Materiais PBR & Shaders', shortTitle: 'Materiais', icon: Palette },
};

export const DEFAULT_DOCK_LAYOUT: DockLayoutMap = {
  hierarchy: {
    open: true,
    minimized: false,
    side: 'left',
    x: 40,
    y: 80,
    width: 280,
    height: 480,
  },
  inspector: {
    open: true,
    minimized: false,
    side: 'right',
    x: 720,
    y: 80,
    width: 320,
    height: 520,
  },
  assets: {
    open: false,
    minimized: false,
    side: 'bottom',
    x: 160,
    y: 360,
    width: 680,
    height: 280,
  },
  console: {
    open: false,
    minimized: false,
    side: 'bottom',
    x: 200,
    y: 380,
    width: 600,
    height: 260,
  },
  materials: {
    open: false,
    minimized: false,
    side: 'floating',
    x: 120,
    y: 72,
    width: 780,
    height: 500,
  },
};

export function loadDockLayout(): DockLayoutMap {
  try {
    const raw = localStorage.getItem(DOCK_STORAGE_KEY);
    if (!raw) return DEFAULT_DOCK_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<DockLayoutMap>;
    const merged: DockLayoutMap = { ...DEFAULT_DOCK_LAYOUT };
    (Object.keys(DEFAULT_DOCK_LAYOUT) as StudioPanelId[]).forEach((key) => {
      if (parsed[key]) {
        merged[key] = { ...DEFAULT_DOCK_LAYOUT[key], ...parsed[key] };
      }
    });
    // Always start with Arquivos (assets) collapsed until the user opens it
    merged.assets = { ...merged.assets, open: false, minimized: false };
    return merged;
  } catch {
    return DEFAULT_DOCK_LAYOUT;
  }
}

export function saveDockLayout(layout: DockLayoutMap): void {
  try {
    localStorage.setItem(DOCK_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // ignore storage limits
  }
}

interface DockPanelFrameProps {
  panelId: StudioPanelId;
  state: PanelDockState;
  extraHeaderAction?: React.ReactNode;
  onMoveSide: (id: StudioPanelId, side: DockSide) => void;
  onToggleMinimize: (id: StudioPanelId) => void;
  onClose: (id: StudioPanelId) => void;
  onUpdateFloatingRect: (
    id: StudioPanelId,
    rect: Partial<Pick<PanelDockState, 'x' | 'y' | 'width' | 'height'>>
  ) => void;
  onDragStartPanel?: (id: StudioPanelId) => void;
  onDragEndPanel?: () => void;
  children: React.ReactNode;
}

export const DockPanelFrame: React.FC<DockPanelFrameProps> = ({
  panelId,
  state,
  extraHeaderAction,
  onMoveSide,
  onToggleMinimize,
  onClose,
  onUpdateFloatingRect,
  onDragStartPanel,
  onDragEndPanel,
  children,
}) => {
  const meta = PANEL_METADATA[panelId];
  const Icon = meta.icon;
  const isFloating = state.side === 'floating';
  const [draggingFloat, setDraggingFloat] = useState(false);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    if (!isFloating) return;
    const onPointerMove = (e: PointerEvent) => {
      if (dragStartRef.current) {
        const dx = e.clientX - dragStartRef.current.pointerX;
        const dy = e.clientY - dragStartRef.current.pointerY;
        const maxX = Math.max(24, window.innerWidth - 180);
        const maxY = Math.max(48, window.innerHeight - 60);
        onUpdateFloatingRect(panelId, {
          x: Math.max(8, Math.min(maxX, dragStartRef.current.origX + dx)),
          y: Math.max(46, Math.min(maxY, dragStartRef.current.origY + dy)),
        });
      } else if (resizeStartRef.current) {
        const dx = e.clientX - resizeStartRef.current.pointerX;
        const dy = e.clientY - resizeStartRef.current.pointerY;
        onUpdateFloatingRect(panelId, {
          width: Math.max(280, Math.min(window.innerWidth - 24, resizeStartRef.current.origW + dx)),
          height: Math.max(220, Math.min(window.innerHeight - 64, resizeStartRef.current.origH + dy)),
        });
      }
    };
    const onPointerUp = () => {
      dragStartRef.current = null;
      resizeStartRef.current = null;
      setDraggingFloat(false);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isFloating, onUpdateFloatingRect, panelId]);

  const minimizeIcon =
    state.side === 'left' ? (
      <ChevronLeft className="w-3.5 h-3.5" />
    ) : state.side === 'right' ? (
      <ChevronRight className="w-3.5 h-3.5" />
    ) : state.side === 'bottom' ? (
      <ChevronDown className="w-3.5 h-3.5" />
    ) : (
      <Minus className="w-3.5 h-3.5" />
    );

  const frameContent = (
    <div
      className={`bg-[#09090C] border ${
        draggingFloat ? 'border-white/55 shadow-2xl' : 'border-white/12'
      } rounded-[3px] flex flex-col overflow-hidden h-full w-full select-none`}
    >
      {/* Pixel Engine Dock Titlebar */}
      <div
        draggable={!isFloating}
        onDragStart={(e) => {
          if (isFloating) return;
          e.dataTransfer.setData('text/pixel-panel', panelId);
          e.dataTransfer.effectAllowed = 'move';
          onDragStartPanel?.(panelId);
        }}
        onDragEnd={() => onDragEndPanel?.()}
        onPointerDown={(e) => {
          if (!isFloating) return;
          if ((e.target as HTMLElement).closest('button')) return;
          dragStartRef.current = {
            pointerX: e.clientX,
            pointerY: e.clientY,
            origX: state.x,
            origY: state.y,
          };
          setDraggingFloat(true);
        }}
        className={`h-8 px-2.5 border-b border-white/10 bg-[#0D0D12] flex items-center justify-between gap-1.5 shrink-0 ${
          isFloating ? 'cursor-move' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3 h-3 text-zinc-500 shrink-0" />
          <span className="w-1 h-1 bg-white/80 shrink-0" aria-hidden="true" />
          <Icon className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
          <span className="font-display text-[11px] font-semibold tracking-wide text-white truncate">
            {meta.title}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {extraHeaderAction}

          {/* Side reposition controls (dock left / bottom / right / float) */}
          <div className="flex items-center bg-[#050507] border border-white/10 divide-x divide-white/8 mr-1">
            <button
              type="button"
              onClick={() => onMoveSide(panelId, 'left')}
              title="Fixar na Esquerda"
              className={`p-1 cursor-pointer transition-colors ${
                state.side === 'left'
                  ? 'bg-[#181820] text-white border-b border-b-white'
                  : 'text-zinc-500 hover:text-white'
              }`}
            >
              <PanelLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onMoveSide(panelId, 'bottom')}
              title="Fixar em Baixo"
              className={`p-1 cursor-pointer transition-colors ${
                state.side === 'bottom'
                  ? 'bg-[#181820] text-white border-b border-b-white'
                  : 'text-zinc-500 hover:text-white'
              }`}
            >
              <PanelBottom className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onMoveSide(panelId, 'right')}
              title="Fixar na Direita"
              className={`p-1 cursor-pointer transition-colors ${
                state.side === 'right'
                  ? 'bg-[#181820] text-white border-b border-b-white'
                  : 'text-zinc-500 hover:text-white'
              }`}
            >
              <PanelRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onMoveSide(panelId, 'floating')}
              title="Soltar como Janela Flutuante"
              className={`p-1 cursor-pointer transition-colors ${
                state.side === 'floating'
                  ? 'bg-[#181820] text-white border-b border-b-white'
                  : 'text-zinc-500 hover:text-white'
              }`}
            >
              <PictureInPicture2 className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleMinimize(panelId)}
            title={
              isFloating && state.minimized
                ? 'Restaurar janela'
                : 'Recolher / Minimizar para lateral'
            }
            className="p-1 text-zinc-400 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            {minimizeIcon}
          </button>

          <button
            type="button"
            onClick={() => onClose(panelId)}
            title="Fechar painel"
            className="p-1 text-zinc-400 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body (hidden if floating & minimized) */}
      {!(isFloating && state.minimized) && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
          {children}
          {isFloating && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                resizeStartRef.current = {
                  pointerX: e.clientX,
                  pointerY: e.clientY,
                  origW: state.width,
                  origH: state.height,
                };
              }}
              title="Redimensionar janela"
              className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 z-30"
            >
              <span className="w-2 h-2 border-r-2 border-b-2 border-white/40" />
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (isFloating) {
    return (
      <div
        className="fixed z-40 shadow-2xl"
        style={{
          left: Math.min(state.x, Math.max(16, window.innerWidth - 300)),
          top: Math.min(state.y, Math.max(52, window.innerHeight - 60)),
          width: state.width,
          height: state.minimized ? 34 : state.height,
        }}
      >
        {frameContent}
      </div>
    );
  }

  return frameContent;
};

interface MinimizedLateralRailProps {
  side: 'left' | 'right';
  panelIds: StudioPanelId[];
  onRestorePanel: (id: StudioPanelId) => void;
}

export const MinimizedLateralRail: React.FC<MinimizedLateralRailProps> = ({
  side,
  panelIds,
  onRestorePanel,
}) => {
  if (panelIds.length === 0) return null;

  return (
    <div
      className={`w-9 shrink-0 bg-[#08080B] border border-white/10 rounded-[3px] py-1.5 flex flex-col items-center gap-1.5 select-none ${
        side === 'left' ? 'order-none' : ''
      }`}
    >
      {panelIds.map((id) => {
        const meta = PANEL_METADATA[id];
        const Icon = meta.icon;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onRestorePanel(id)}
            title={`Expandir ${meta.title}`}
            className={`w-7 py-2.5 px-1 bg-[#0E0E13] border border-white/12 hover:bg-[#17171F] hover:text-white text-zinc-300 flex flex-col items-center gap-2 transition-colors cursor-pointer ${
              side === 'left' ? 'border-l-2 border-l-white/70' : 'border-r-2 border-r-white/70'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span
              className="text-[10px] font-semibold tracking-wide"
              style={{
                writingMode: 'vertical-rl',
                transform: side === 'left' ? 'rotate(180deg)' : undefined,
              }}
            >
              {meta.shortTitle}
            </span>
          </button>
        );
      })}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Info,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  ConsoleLogEntry,
  EngineViewportMetrics,
  GameObject,
} from '../types/engine';

interface ConsolePanelProps {
  logs: ConsoleLogEntry[];
  onClear: () => void;
  onExecuteCommand: (cmd: string) => void;
  onClose?: () => void;
  hideHeader?: boolean;
  metrics?: EngineViewportMetrics;
  isPlaying?: boolean;
  isPaused?: boolean;
  sceneObjects?: GameObject[];
  selectedObject?: GameObject | null;
}

export const ConsolePanel: React.FC<ConsolePanelProps> = ({
  logs,
  onClear,
  onExecuteCommand,
  onClose,
  hideHeader = false,
  metrics,
  isPlaying = false,
  isPaused = false,
  sceneObjects = [],
  selectedObject = null,
}) => {
  const [command, setCommand] = useState('');
  const [subTab, setSubTab] = useState<'output' | 'debugger'>('output');
  const [levelFilter, setLevelFilter] = useState<'all' | 'error' | 'warn'>('all');

  const counts = useMemo(() => {
    let errors = 0;
    let warns = 0;
    for (const l of logs) {
      if (l.level === 'error') errors++;
      else if (l.level === 'warn') warns++;
    }
    return { errors, warns };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    if (levelFilter === 'all') return logs;
    return logs.filter((l) => l.level === levelFilter);
  }, [logs, levelFilter]);

  const runtimeStats = useMemo(() => {
    let activeCount = 0;
    let physicsCount = 0;
    let scriptCount = 0;
    let bpCount = 0;
    for (const o of sceneObjects) {
      if (o.active) activeCount++;
      if (o.rigidbody || o.collider) physicsCount++;
      if (o.script?.enabled && o.script.scriptId) scriptCount++;
      if (o.blueprint?.enabled && o.blueprint.blueprintId) bpCount++;
    }
    return { activeCount, physicsCount, scriptCount, bpCount };
  }, [sceneObjects]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed) return;
    onExecuteCommand(trimmed);
    setCommand('');
  };

  return (
    <div
      className={`bg-[#0B0B0E] ${
        hideHeader ? '' : 'border border-white/10 rounded-lg'
      } flex flex-col overflow-hidden h-full`}
    >
      {/* Header */}
      {!hideHeader ? (
        <div className="h-9 px-3 border-b border-white/10 flex items-center justify-between shrink-0 bg-[#0D0D11] select-none">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('output')}
              className={`inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded cursor-pointer ${
                subTab === 'output'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Terminal className="w-3 h-3" />
              Saída
            </button>
            <button
              type="button"
              onClick={() => setSubTab('debugger')}
              className={`inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded cursor-pointer ${
                subTab === 'debugger'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Activity className="w-3 h-3" />
              Depurador
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {subTab === 'output' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLevelFilter((f) => (f === 'error' ? 'all' : 'error'))
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular inline-flex items-center gap-1 cursor-pointer ${
                    levelFilter === 'error'
                      ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                      : 'text-zinc-400 hover:text-red-300'
                  }`}
                >
                  <XCircle className="w-3 h-3" />
                  {counts.errors}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLevelFilter((f) => (f === 'warn' ? 'all' : 'warn'))
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular inline-flex items-center gap-1 cursor-pointer ${
                    levelFilter === 'warn'
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                      : 'text-zinc-400 hover:text-amber-300'
                  }`}
                >
                  <AlertTriangle className="w-3 h-3" />
                  {counts.warns}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClear}
              title="Limpar saída"
              className="text-zinc-400 hover:text-white p-1 rounded hover:bg-white/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title="Ocultar painel"
                className="text-zinc-400 hover:text-white p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="px-2 py-1 border-b border-white/10 flex items-center justify-between bg-[#09090C] shrink-0 gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSubTab('output')}
              className={`px-2 py-0.5 rounded-[2px] text-[10px] cursor-pointer ${
                subTab === 'output'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Saída ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('debugger')}
              className={`px-2 py-0.5 rounded-[2px] text-[10px] cursor-pointer ${
                subTab === 'debugger'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Depurador
            </button>
            {counts.errors > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSubTab('output');
                  setLevelFilter((f) => (f === 'error' ? 'all' : 'error'));
                }}
                className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-mono-tabular text-red-300 bg-red-500/15 cursor-pointer"
              >
                {counts.errors} erro(s)
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClear}
            title="Limpar saída"
            className="text-zinc-400 hover:text-white px-1.5 py-0.5 rounded hover:bg-white/10 text-[10px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Limpar
          </button>
        </div>
      )}

      {subTab === 'output' ? (
        <>
          {/* Log Stream */}
          <div className="flex-1 overflow-y-auto p-2.5 font-mono-tabular text-xs flex flex-col gap-1.5">
            {filteredLogs.length === 0 ? (
              <div className="text-zinc-500 text-xs">
                {levelFilter === 'all' ? (
                  <>
                    Digite <span className="text-zinc-300">help</span> para ver os comandos da engine.
                  </>
                ) : (
                  'Nenhuma entrada para este filtro.'
                )}
              </div>
            ) : (
              filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-start gap-2 leading-snug ${
                    entry.level === 'error'
                      ? 'text-red-400'
                      : entry.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-zinc-300'
                  }`}
                >
                  {entry.level === 'error' ? (
                    <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
                  ) : entry.level === 'warn' ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
                  ) : (
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-400" />
                  )}
                  <span className="break-words">
                    <span className="text-zinc-500 mr-1.5">
                      [{entry.source || entry.level.toUpperCase()}]
                    </span>
                    {entry.message}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Command Input */}
          <form
            onSubmit={handleSubmit}
            className="h-8 border-t border-white/10 px-3 flex items-center bg-[#08080B] shrink-0"
          >
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Comando (help, clear, play, stop, list)..."
              className="w-full bg-transparent text-xs font-mono-tabular text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
            />
          </form>
        </>
      ) : (
        /* Live Runtime Debugger / Profiler */
        <div className="flex-1 overflow-y-auto p-2.5 text-[11px] font-mono-tabular flex flex-col gap-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <div className="p-2 rounded bg-[#07070A] border border-white/10">
              <div className="text-[9px] text-zinc-500 uppercase">Estado</div>
              <div className="text-white font-semibold mt-0.5">
                {isPlaying ? (isPaused ? 'PAUSADO' : 'EM EXECUÇÃO') : 'EDITOR'}
              </div>
            </div>
            <div className="p-2 rounded bg-[#07070A] border border-white/10">
              <div className="text-[9px] text-zinc-500 uppercase">FPS / Draw</div>
              <div className="text-white font-semibold mt-0.5">
                {metrics?.fps ?? 0} FPS · {metrics?.drawCalls ?? 0} DC
              </div>
            </div>
            <div className="p-2 rounded bg-[#07070A] border border-white/10">
              <div className="text-[9px] text-zinc-500 uppercase">Triângulos</div>
              <div className="text-white font-semibold mt-0.5">
                {(metrics?.triangles ?? 0).toLocaleString('pt-BR')}
              </div>
            </div>
            <div className="p-2 rounded bg-[#07070A] border border-white/10">
              <div className="text-[9px] text-zinc-500 uppercase">Nós / Física</div>
              <div className="text-white font-semibold mt-0.5">
                {runtimeStats.activeCount}/{sceneObjects.length} · {runtimeStats.physicsCount} phys
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <div className="p-2 rounded bg-[#07070A] border border-white/10 flex flex-col gap-1">
              <div className="text-[10px] text-zinc-400 font-semibold">
                Runtime & Lógica
              </div>
              <div className="text-zinc-300">
                Scripts ativos: {runtimeStats.scriptCount} · Blueprints: {runtimeStats.bpCount}
              </div>
              <div className="text-zinc-400">
                Erros: <span className={counts.errors > 0 ? 'text-red-400' : 'text-zinc-200'}>{counts.errors}</span> · Avisos:{' '}
                <span className={counts.warns > 0 ? 'text-amber-300' : 'text-zinc-200'}>{counts.warns}</span>
              </div>
            </div>

            <div className="p-2 rounded bg-[#07070A] border border-white/10 flex flex-col gap-1">
              <div className="text-[10px] text-zinc-400 font-semibold">
                Nó Inspecionado
              </div>
              {selectedObject ? (
                <>
                  <div className="text-white truncate">{selectedObject.name}</div>
                  <div className="text-zinc-400 text-[10px] truncate">
                    Pos ({selectedObject.transform.position.x.toFixed(2)},{' '}
                    {selectedObject.transform.position.y.toFixed(2)},{' '}
                    {selectedObject.transform.position.z.toFixed(2)}) · Rot (
                    {selectedObject.transform.rotation.x.toFixed(0)}°,{' '}
                    {selectedObject.transform.rotation.y.toFixed(0)}°,{' '}
                    {selectedObject.transform.rotation.z.toFixed(0)}°)
                  </div>
                </>
              ) : (
                <div className="text-zinc-500">Nenhum nó selecionado.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

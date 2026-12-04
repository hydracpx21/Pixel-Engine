import React, { useState } from 'react';
import { Info, AlertTriangle, XCircle, Terminal, Trash2, X } from 'lucide-react';
import { ConsoleLogEntry } from '../types/engine';

interface ConsolePanelProps {
  logs: ConsoleLogEntry[];
  onClear: () => void;
  onExecuteCommand: (cmd: string) => void;
  onClose?: () => void;
  hideHeader?: boolean;
}

export const ConsolePanel: React.FC<ConsolePanelProps> = ({
  logs,
  onClear,
  onExecuteCommand,
  onClose,
  hideHeader = false,
}) => {
  const [command, setCommand] = useState('');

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
            <Terminal className="w-3.5 h-3.5 text-zinc-300" />
            <span className="font-display text-xs font-semibold text-white">
              Console
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClear}
              title="Limpar console"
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
        <div className="px-2.5 py-1 border-b border-white/10 flex items-center justify-between bg-[#09090C] shrink-0">
          <span className="text-[10px] text-zinc-500 font-mono-tabular">
            {logs.length} entradas
          </span>
          <button
            type="button"
            onClick={onClear}
            title="Limpar console"
            className="text-zinc-400 hover:text-white px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Limpar
          </button>
        </div>
      )}

      {/* Log Stream */}
      <div className="flex-1 overflow-y-auto p-2.5 font-mono-tabular text-xs flex flex-col gap-1.5">
        {logs.length === 0 ? (
          <div className="text-zinc-500 text-xs">
            Digite <span className="text-zinc-300">help</span> para ver os comandos da engine.
          </div>
        ) : (
          logs.map((entry) => (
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
              <span>
                <span className="text-zinc-500 mr-1.5">
                  [{entry.level.toUpperCase()}]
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
          placeholder="Digite um comando..."
          className="w-full bg-transparent text-xs font-mono-tabular text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
        />
      </form>
    </div>
  );
};

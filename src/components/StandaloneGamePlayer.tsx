import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-react';
import { ProjectData } from '../types/engine';
import { resolveProjectSettings } from '../engine/projectStorage';
import { EngineViewport } from './EngineViewport';

interface StandaloneGamePlayerProps {
  project: ProjectData;
  onExit: () => void;
}

const noop = () => {};

/**
 * Full-screen standalone PlayCanvas game runtime launched directly from the
 * Project Manager "Executar" button — runs the real developed game (physics,
 * scripts, blueprints, animations, lighting, cameras & imported assets)
 * without opening the editor UI.
 */
export const StandaloneGamePlayer: React.FC<StandaloneGamePlayerProps> = ({
  project,
  onExit,
}) => {
  const [activeSceneId, setActiveSceneId] = useState<string>(
    () => project.activeSceneId || project.scenes[0]?.id || ''
  );
  const [runNonce, setRunNonce] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const activeScene = useMemo(
    () =>
      project.scenes.find((s) => s.id === activeSceneId) ?? project.scenes[0],
    [project.scenes, activeSceneId]
  );

  const resolvedSettings = useMemo(
    () => resolveProjectSettings(project),
    [project]
  );

  const handleRestart = useCallback(() => {
    setIsPaused(false);
    setRunNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!activeScene) {
    return (
      <div className="px-stage-enter h-[100dvh] w-full bg-[#050507] text-white flex flex-col items-center justify-center gap-4 p-6">
        <div className="font-display text-lg font-semibold">
          Nenhuma cena disponível neste projeto
        </div>
        <button
          type="button"
          onClick={onExit}
          className="h-9 px-4 rounded-[3px] bg-white text-[#070709] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-zinc-200 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Voltar aos Projetos
        </button>
      </div>
    );
  }

  return (
    <div className="px-stage-enter h-[100dvh] w-full bg-[#050507] relative overflow-hidden select-none">
      <EngineViewport
        key={`play_${project.id}_${activeScene.id}_${runNonce}`}
        sceneData={activeScene}
        materials={project.materials}
        scripts={project.scripts}
        blueprints={project.blueprints || []}
        animations={project.animations || []}
        models={project.models || []}
        textures={project.textures || []}
        dimension={project.dimension}
        projectSettings={resolvedSettings}
        viewMode="game"
        selectedId={null}
        isPlaying={true}
        isPaused={isPaused}
        toolMode="translate"
        terrainBrush="raise"
        brushRadius={6}
        brushStrength={2}
        focusTrigger={0}
        showColliders={false}
        hidePlayControlsBanner={true}
        onSelectObject={noop}
        onUpdateTransform={noop}
        onSculptTerrain={noop}
        onSculptWorldChunks={noop}
        onChangeToolMode={noop}
        onChangeTerrainBrush={noop}
        onLog={noop}
        onMetrics={noop}
      />

      {/* Compact corner runtime controls (non-intrusive over live game) */}
      <div className="fixed top-3 right-3 z-40 flex items-center gap-1.5 pt-safe">
        <button
          type="button"
          onClick={() => setIsPaused((p) => !p)}
          title={isPaused ? 'Continuar jogo' : 'Pausar jogo (Esc)'}
          className="h-8 w-8 rounded-[4px] bg-black/55 hover:bg-black/80 border border-white/15 text-zinc-100 flex items-center justify-center backdrop-blur-sm transition-all duration-150 active:scale-95 cursor-pointer"
        >
          {isPaused ? (
            <Play className="w-3.5 h-3.5" />
          ) : (
            <Pause className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={handleRestart}
          title="Reiniciar jogo"
          className="h-8 w-8 rounded-[4px] bg-black/55 hover:bg-black/80 border border-white/15 text-zinc-100 flex items-center justify-center backdrop-blur-sm transition-all duration-150 active:scale-95 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onExit}
          title="Sair do jogo"
          className="h-8 px-2.5 rounded-[4px] bg-black/55 hover:bg-white hover:text-[#070709] border border-white/15 text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-sm transition-all duration-150 active:scale-95 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Sair</span>
        </button>
      </div>

      {/* Pause menu overlay */}
      {isPaused && (
        <div className="px-modal-backdrop fixed inset-0 z-30 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="px-modal-enter w-full max-w-xs rounded-lg bg-[#0B0B0F] border border-white/15 p-5 flex flex-col gap-3 shadow-2xl">
            <div className="text-center pb-2 border-b border-white/10">
              <div className="font-display text-base font-bold text-white truncate">
                {project.name}
              </div>
            </div>

            {project.scenes.length > 1 && (
              <div className="flex flex-col gap-1">
                <div className="text-[11px] text-zinc-400">Cena</div>
                <div className="flex flex-wrap gap-1">
                  {project.scenes.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        setActiveSceneId(sc.id);
                        setIsPaused(false);
                        setRunNonce((n) => n + 1);
                      }}
                      className={`px-2 py-1 rounded-[3px] text-[11px] border transition-colors cursor-pointer ${
                        sc.id === activeScene.id
                          ? 'bg-white text-[#070709] border-white font-semibold'
                          : 'bg-[#14141A] text-zinc-300 border-white/12 hover:text-white'
                      }`}
                    >
                      {sc.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsPaused(false)}
              className="h-9 rounded-[4px] bg-white text-[#070709] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Continuar
            </button>

            <button
              type="button"
              onClick={handleRestart}
              className="h-9 rounded-[4px] bg-[#15151C] hover:bg-[#1E1E28] border border-white/12 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar
            </button>

            <button
              type="button"
              onClick={onExit}
              className="h-9 rounded-[4px] bg-[#15151C] hover:bg-red-950/60 hover:text-red-200 border border-white/12 text-zinc-300 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar aos Projetos
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

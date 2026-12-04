import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Box,
  Check,
  Code2,
  Cpu,
  FolderCog,
  Layers,
  Sun,
} from 'lucide-react';
import { ProjectData, ProjectTemplateId } from '../types/engine';
import { PixelLogoMark } from './ProjectArtwork';

const TEMPLATE_LABELS: Record<ProjectTemplateId, string> = {
  terrain_sandbox: 'Mundo 3D com Terreno',
  physics_platformer: 'Arena Física 3D',
  game_2d: 'Plataforma 2D Ortográfica',
  empty: 'Cena Vazia Base',
};

function useExactTimer(durationMs: number, onComplete: () => void) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    completedRef.current = false;
    setElapsedMs(0);
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const next = Math.min(durationMs, now - start);
      setElapsedMs(next);
      if (next >= durationMs) {
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [durationMs]);

  const progress = Math.min(1, elapsedMs / durationMs);
  const elapsedSec = elapsedMs / 1000;
  const totalSec = durationMs / 1000;

  return { elapsedMs, elapsedSec, totalSec, progress };
}

/* -------------------------------------------------------------------------- */
/* 1. STARTUP LOGO INTRO — 20 SEGUNDOS                                        */
/* -------------------------------------------------------------------------- */
export const StartupLogoIntro: React.FC<{ onComplete: () => void }> = ({
  onComplete,
}) => {
  const reducedMotion = useReducedMotion();
  const { elapsedSec, totalSec, progress } = useExactTimer(20000, onComplete);

  const stageLabel =
    elapsedSec < 4
      ? 'Traçando Geometria e Núcleo Gráfico'
      : elapsedSec < 9
      ? 'Inicializando Identidade Pixel Engine'
      : elapsedSec < 15
      ? 'Carregando Subsistemas Forward+ e Física'
      : 'Preparando Autenticação do Estúdio';

  const pillars = [
    {
      title: 'Renderização Forward+',
      sub: 'Iluminação PBR, sombras PCF e pós-processamento GPU',
      threshold: 9.2,
    },
    {
      title: 'Motor 2D & 3D Nativo',
      sub: 'Hierarquia unificada, câmeras ortográfica e perspectiva',
      threshold: 10.6,
    },
    {
      title: 'Importação Real 3D',
      sub: 'Carregamento direto de FBX, OBJ, GLTF, GLB e texturas',
      threshold: 12.0,
    },
    {
      title: 'Scripts C# & JavaScript',
      sub: 'Compilação integrada com simulação imediata na viewport',
      threshold: 13.4,
    },
  ];

  return (
    <div className="h-[100dvh] w-full bg-[#050507] text-zinc-100 overflow-x-hidden overflow-y-auto md:overflow-hidden select-none pt-safe pb-safe">
      <div className="min-h-full md:h-full w-full relative flex flex-col justify-between px-4 py-5 sm:px-8 lg:px-12 lg:py-8 overflow-hidden">
        {/* Subtle precision coordinate grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />

        {/* Ambient stage radial glow */}
        <motion.div
          className="absolute inset-0 pointer-events-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: elapsedSec >= 2 ? 0.9 : 0.25 }}
          transition={{ duration: 2.2, ease: 'easeOut' }}
          style={{
            background:
              'radial-gradient(circle at 50% 44%, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.02) 28%, rgba(5,5,7,0) 64%)',
          }}
        />

        {/* Top Chrome Telemetry */}
        <header className="relative z-10 flex items-center justify-between text-xs text-zinc-500 border-b border-white/8 pb-3 sm:pb-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <PixelLogoMark className="w-4 h-4 text-white/80 shrink-0" />
            <span className="font-display font-semibold text-zinc-300 tracking-wide truncate">
              PIXEL ENGINE
            </span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">Sequência de Inicialização</span>
          </div>
          <div className="font-mono-tabular text-zinc-400 shrink-0">
            <span>{elapsedSec.toFixed(1)}s</span>
            <span className="text-zinc-600"> / </span>
            <span>{totalSec.toFixed(1)}s</span>
          </div>
        </header>

        {/* Center Brand Choreography */}
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center gap-6 sm:gap-10 py-4">
          <div className="flex flex-col sm:flex-row items-center gap-5 sm:gap-10 text-center sm:text-left">
            {/* Faceted Logo Chamber */}
            <div className="relative w-28 h-28 sm:w-36 sm:h-36 flex items-center justify-center">
              {/* Outer rotating wireframe rings */}
              <motion.svg
                viewBox="0 0 160 160"
                className="absolute inset-0 w-full h-full text-white/25"
                animate={
                  reducedMotion
                    ? undefined
                    : { rotate: 360 }
                }
                transition={{
                  duration: 20,
                  ease: 'linear',
                  repeat: Infinity,
                }}
              >
                <circle
                  cx="80"
                  cy="80"
                  r="74"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.75"
                  strokeDasharray="6 10"
                />
                <polygon
                  points="80,10 144,45 144,115 80,150 16,115 16,45"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.75"
                  opacity="0.6"
                />
              </motion.svg>

              {/* Wireframe SVG path draw -> solidifies into white PixelLogoMark */}
              <motion.svg
                viewBox="0 0 64 64"
                className="w-24 h-24 absolute text-white"
                fill="none"
              >
                <motion.path
                  d="M14 10H41L54 21L44 37H25L18 54H8L19 25H37L41 19H11L14 10Z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  initial={{ pathLength: 0, opacity: 0.25 }}
                  animate={{ pathLength: 1, opacity: elapsedSec > 4.5 ? 0 : 0.9 }}
                  transition={{ duration: 3.4, ease: 'easeInOut' }}
                />
              </motion.svg>

              <motion.div
                initial={{ opacity: 0, scale: 0.86 }}
                animate={{
                  opacity: elapsedSec >= 3.2 ? 1 : 0,
                  scale: elapsedSec >= 3.2 ? 1 : 0.86,
                }}
                transition={{ duration: 1.4, ease: 'easeOut' }}
                className="relative overflow-hidden rounded-lg p-1"
              >
                <PixelLogoMark className="w-24 h-24 text-white" />
                {/* Specular light sweep across logo */}
                {!reducedMotion && elapsedSec >= 4.5 && elapsedSec <= 18 && (
                  <motion.div
                    className="absolute inset-y-0 -left-16 w-12 bg-gradient-to-r from-transparent via-white/35 to-transparent pointer-events-none skew-x-[-20deg]"
                    animate={{ x: [0, 220] }}
                    transition={{
                      duration: 2.6,
                      repeat: Infinity,
                      repeatDelay: 2.4,
                      ease: 'easeInOut',
                    }}
                  />
                )}
              </motion.div>
            </div>

            {/* Wordmark & Tagline */}
            <div className="space-y-3">
              <motion.div
                initial={{ opacity: 0, x: 24 }}
                animate={{
                  opacity: elapsedSec >= 4.0 ? 1 : 0,
                  x: elapsedSec >= 4.0 ? 0 : 24,
                }}
                transition={{ duration: 1.1, ease: 'easeOut' }}
                className="space-y-1"
              >
                <div className="font-display text-3xl sm:text-5xl lg:text-6xl font-bold tracking-[0.14em] text-white leading-none">
                  PIXEL
                </div>
                <div className="font-display text-3xl sm:text-5xl lg:text-6xl font-bold tracking-[0.14em] text-white/85 leading-none">
                  ENGINE
                </div>
              </motion.div>

              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{
                  opacity: elapsedSec >= 6.0 ? 1 : 0,
                  y: elapsedSec >= 6.0 ? 0 : 10,
                }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
                className="text-sm sm:text-base text-zinc-300 tracking-wide"
              >
                Crie. Desenvolva. Jogue.
              </motion.p>
            </div>
          </div>

          {/* Sequenced Architecture Columns */}
          <div className="w-full max-w-4xl grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 pt-2 sm:pt-4">
            {pillars.map((pillar) => {
              const visible = elapsedSec >= pillar.threshold;
              return (
                <motion.div
                  key={pillar.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{
                    opacity: visible ? 1 : 0.14,
                    y: visible ? 0 : 8,
                  }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                  className="p-4 rounded-xl bg-[#0B0B0E] border border-white/10 space-y-1.5"
                >
                  <div className="text-xs font-semibold text-white">
                    {pillar.title}
                  </div>
                  <div className="text-[11px] text-zinc-400 leading-relaxed">
                    {pillar.sub}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </main>

        {/* Bottom Progress Rail */}
        <footer className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 font-medium">{stageLabel}</span>
            <span className="font-mono-tabular text-white font-semibold">
              {Math.round(progress * 100)}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-white transition-none"
              style={{ width: `${(progress * 100).toFixed(2)}%` }}
            />
          </div>
        </footer>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. PROJECT CREATION INTRO — 21 SEGUNDOS                                    */
/* -------------------------------------------------------------------------- */
export const ProjectCreationIntro: React.FC<{
  project: ProjectData;
  onComplete: () => void;
}> = ({ project, onComplete }) => {
  const reducedMotion = useReducedMotion();
  const { elapsedSec, totalSec, progress } = useExactTimer(21000, onComplete);

  const steps = [
    {
      time: 0,
      title: 'Estruturando manifesto e diretório local do projeto',
      icon: FolderCog,
    },
    {
      time: 3.5,
      title: 'Construindo Cena Principal, câmera e hierarquia base',
      icon: Layers,
    },
    {
      time: 7.0,
      title: 'Configurando iluminação direcional e mapa de sombras PCF',
      icon: Sun,
    },
    {
      time: 10.5,
      title: `Gerando scripts iniciais (${project.settings?.defaultScriptLanguage === 'javascript' ? 'JavaScript' : 'C#'})`,
      icon: Code2,
    },
    {
      time: 14.0,
      title: 'Inicializando materiais PBR e malhas padrão do template',
      icon: Box,
    },
    {
      time: 17.5,
      title: 'Validando mundo físico e abrindo pipeline do editor',
      icon: Cpu,
    },
  ];

  const activeIdx = steps.reduce(
    (acc, step, idx) => (elapsedSec >= step.time ? idx : acc),
    0
  );

  return (
    <div className="h-[100dvh] w-full bg-[#050507] text-zinc-100 overflow-x-hidden overflow-y-auto md:overflow-hidden select-none pt-safe pb-safe">
      <div className="min-h-full md:h-full w-full flex flex-col justify-between px-4 py-5 sm:px-8 lg:px-12 lg:py-8 relative overflow-hidden">
        {/* Blueprint Architectural Background */}
        <div
          className="absolute inset-0 pointer-events-none opacity-35"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />

        {/* Header */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/10 pb-3 sm:pb-4 text-xs">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <PixelLogoMark className="w-4 h-4 text-white shrink-0" />
            <span className="font-display font-semibold text-white tracking-wide truncate">
              PIXEL ENGINE
            </span>
            <span className="hidden sm:inline text-zinc-600">·</span>
            <span className="hidden sm:inline text-zinc-300">Criação de Novo Projeto</span>
          </div>
          <div className="font-mono-tabular text-zinc-400 shrink-0">
            <span>{elapsedSec.toFixed(1)}s</span>
            <span className="text-zinc-600"> / </span>
            <span>{totalSec.toFixed(1)}s</span>
          </div>
        </header>

        {/* Responsive Dual Stage */}
        <main className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 items-center py-4 sm:py-6">
          {/* Left Blueprint Preview & Project Metadata */}
          <section className="lg:col-span-6 space-y-4 sm:space-y-6">
            <div className="p-4 sm:p-6 rounded-2xl bg-[#0B0B0E] border border-white/12 space-y-4 sm:space-y-6">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                    Novo Projeto
                  </div>
                  <h1 className="font-display text-xl sm:text-3xl font-bold text-white tracking-tight mt-1 truncate">
                    {project.name}
                  </h1>
                </div>
                <div className="w-12 h-12 rounded-xl bg-white/6 border border-white/12 flex items-center justify-center">
                  <PixelLogoMark className="w-7 h-7 text-white" />
                </div>
              </div>

              {/* Animated Wireframe Scene Assembly Graphic */}
              <div className="h-44 rounded-xl bg-[#060608] border border-white/10 relative overflow-hidden flex items-center justify-center">
                <svg
                  viewBox="0 0 420 170"
                  className="w-full h-full"
                  aria-hidden="true"
                >
                  {/* Perspective floor grid */}
                  <motion.g
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="0.8"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: elapsedSec >= 1 ? 1 : 0.2 }}
                    transition={{ duration: 1.2 }}
                  >
                    <line x1="40" y1="145" x2="380" y2="145" />
                    <line x1="75" y1="125" x2="345" y2="125" />
                    <line x1="110" y1="105" x2="310" y2="105" />
                    <line x1="110" y1="105" x2="40" y2="145" />
                    <line x1="160" y1="105" x2="125" y2="145" />
                    <line x1="210" y1="105" x2="210" y2="145" />
                    <line x1="260" y1="105" x2="295" y2="145" />
                    <line x1="310" y1="105" x2="380" y2="145" />
                  </motion.g>

                  {/* Isometric Wireframe Center Cube */}
                  <motion.g
                    stroke="#ffffff"
                    strokeWidth="1.4"
                    fill="rgba(255,255,255,0.04)"
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{
                      opacity: elapsedSec >= 3.5 ? 1 : 0.15,
                      scale: elapsedSec >= 3.5 ? 1 : 0.7,
                      y: reducedMotion
                        ? 0
                        : elapsedSec >= 7
                        ? [0, -4, 0]
                        : 0,
                    }}
                    transition={{
                      opacity: { duration: 1.1 },
                      scale: { duration: 1.1 },
                      y: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' },
                    }}
                    style={{ transformOrigin: '210px 86px' }}
                  >
                    <polygon points="210,42 252,66 210,90 168,66" />
                    <polygon points="168,66 210,90 210,132 168,108" />
                    <polygon points="252,66 210,90 210,132 252,108" />
                  </motion.g>

                  {/* Light Rays */}
                  <motion.g
                    stroke="rgba(255,255,255,0.4)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: elapsedSec >= 7 ? 0.85 : 0 }}
                    transition={{ duration: 0.9 }}
                  >
                    <line x1="320" y1="22" x2="245" y2="62" />
                    <line x1="335" y1="36" x2="256" y2="78" />
                    <circle cx="332" cy="24" r="6" fill="#ffffff" />
                  </motion.g>

                  {/* Axis Gizmo Vectors */}
                  <motion.g
                    initial={{ opacity: 0 }}
                    animate={{ opacity: elapsedSec >= 10.5 ? 1 : 0 }}
                    transition={{ duration: 0.8 }}
                  >
                    <line
                      x1="64"
                      y1="82"
                      x2="64"
                      y2="46"
                      stroke="#22c55e"
                      strokeWidth="2"
                    />
                    <line
                      x1="64"
                      y1="82"
                      x2="96"
                      y2="82"
                      stroke="#ef4444"
                      strokeWidth="2"
                    />
                    <line
                      x1="64"
                      y1="82"
                      x2="44"
                      y2="98"
                      stroke="#3b82f6"
                      strokeWidth="2"
                    />
                  </motion.g>
                </svg>

                <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono-tabular text-zinc-400">
                  <span>Cena Principal · {project.dimension}</span>
                  <span>
                    {project.scenes[0]?.objects.length ?? 0} objetos base
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1 text-xs border-t border-white/10">
                <div>
                  <div className="text-zinc-500">Modelo Inicial</div>
                  <div className="text-zinc-200 font-medium mt-0.5">
                    {TEMPLATE_LABELS[project.template]}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Modo & Linguagem</div>
                  <div className="text-zinc-200 font-medium mt-0.5">
                    {project.dimension} ·{' '}
                    {project.settings?.defaultScriptLanguage === 'javascript'
                      ? 'JavaScript'
                      : 'C#'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-zinc-500">Diretório de Destino</div>
                  <div className="font-mono-tabular text-zinc-300 mt-0.5 truncate">
                    {project.settings?.localPath || `PixelProjects/${project.name}`}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Right Construction Timeline */}
          <section className="lg:col-span-6 space-y-2.5 sm:space-y-3">
            <div className="text-xs uppercase tracking-wider text-zinc-500 font-semibold pb-1">
              Pipeline de Construção do Projeto
            </div>
            {steps.map((step, idx) => {
              const Icon = step.icon;
              const isDone = idx < activeIdx || progress >= 0.995;
              const isCurrent = idx === activeIdx && progress < 0.995;
              return (
                <motion.div
                  key={step.title}
                  initial={{ opacity: 0.35, x: 8 }}
                  animate={{
                    opacity: isDone || isCurrent ? 1 : 0.38,
                    x: 0,
                  }}
                  transition={{ duration: 0.45 }}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-4 ${
                    isCurrent
                      ? 'bg-white/6 border-white/30'
                      : isDone
                      ? 'bg-[#0B0B0E] border-white/12'
                      : 'bg-[#08080B] border-white/6'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-white text-[#070709]'
                          : isCurrent
                          ? 'bg-white/15 text-white border border-white/25'
                          : 'bg-white/5 text-zinc-500'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Icon className="w-4 h-4" />
                      )}
                    </div>
                    <span
                      className={`text-xs truncate ${
                        isCurrent
                          ? 'text-white font-semibold'
                          : isDone
                          ? 'text-zinc-200'
                          : 'text-zinc-500'
                      }`}
                    >
                      {step.title}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-zinc-400 shrink-0">
                    {isDone ? 'Concluído' : isCurrent ? 'Executando' : 'Aguardando'}
                  </span>
                </motion.div>
              );
            })}
          </section>
        </main>

        {/* Bottom Progress Rail */}
        <footer className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 font-medium">
              {steps[activeIdx]?.title}
            </span>
            <span className="font-mono-tabular text-white font-semibold">
              {Math.round(progress * 100)}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-white transition-none"
              style={{ width: `${(progress * 100).toFixed(2)}%` }}
            />
          </div>
        </footer>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. EDITOR RESOURCE LOADING INTRO — 10 SEGUNDOS                             */
/* -------------------------------------------------------------------------- */
export const EditorResourcesIntro: React.FC<{
  project: ProjectData;
  onComplete: () => void;
}> = ({ project, onComplete }) => {
  const { elapsedSec, totalSec, progress } = useExactTimer(10000, onComplete);

  const activeScene =
    project.scenes.find((s) => s.id === project.activeSceneId) ??
    project.scenes[0];
  const objectCount = activeScene?.objects.length ?? 0;
  const materialCount = project.materials.length;
  const scriptCount = project.scripts.length;
  const modelCount = project.models?.length ?? 0;
  const textureCount = project.textures?.length ?? 0;

  const stages = [
    {
      time: 0,
      label: 'Inicializando RenderServer WebGL2 / Forward+ HDR',
      detail: 'Pipeline de iluminação clusterizada e tone mapping',
    },
    {
      time: 2.0,
      label: 'Compilando shaders PBR e mapas de sombras dinâmicas',
      detail: `${materialCount} materiais carregados na GPU`,
    },
    {
      time: 4.0,
      label: 'Indexando modelos 3D (FBX/OBJ/GLTF/GLB) e texturas',
      detail: `${modelCount} modelos · ${textureCount} texturas · ${objectCount} objetos`,
    },
    {
      time: 6.2,
      label: 'Preparando física AABB/Esfera e runtime C# / JavaScript',
      detail: `${scriptCount} scripts prontos para compilação`,
    },
    {
      time: 8.2,
      label: 'Montando Hierarquia, Inspetor e Viewport do Editor',
      detail: `${project.name} · ${project.dimension}`,
    },
  ];

  const activeIdx = stages.reduce(
    (acc, stage, idx) => (elapsedSec >= stage.time ? idx : acc),
    0
  );

  return (
    <div className="h-[100dvh] w-full bg-[#050507] text-zinc-100 overflow-x-hidden overflow-y-auto md:overflow-hidden select-none pt-safe pb-safe">
      <div className="min-h-full md:h-full w-full flex flex-col justify-between px-4 py-5 sm:px-8 lg:px-12 lg:py-8 relative overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Header */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/10 pb-3 sm:pb-4 text-xs">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <PixelLogoMark className="w-4 h-4 text-white shrink-0" />
            <span className="font-display font-semibold text-white tracking-wide truncate">
              PIXEL ENGINE
            </span>
            <span className="hidden sm:inline text-zinc-600">·</span>
            <span className="hidden sm:inline text-zinc-300">
              Carregando Recursos do Editor
            </span>
          </div>
          <div className="font-mono-tabular text-zinc-400 shrink-0">
            <span>{elapsedSec.toFixed(1)}s</span>
            <span className="text-zinc-600"> / </span>
            <span>{totalSec.toFixed(1)}s</span>
          </div>
        </header>

        {/* Center Responsive Resource Loader */}
        <main className="relative z-10 flex-1 flex flex-col lg:flex-row items-stretch lg:items-center gap-5 lg:gap-10 py-4 sm:py-6">
          {/* Left Identity & Project Summary */}
          <section className="w-full lg:w-[380px] shrink-0 p-5 sm:p-7 rounded-2xl bg-[#0B0B0E] border border-white/12 space-y-5">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-white text-[#070709] flex items-center justify-center shrink-0">
                <PixelLogoMark className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Abrindo Estúdio
                </div>
                <h1 className="font-display text-2xl font-bold text-white truncate">
                  {project.name}
                </h1>
                <div className="text-xs text-zinc-400">
                  Modo {project.dimension} · {project.settings?.targetFps ?? 60}{' '}
                  FPS
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/10 text-xs">
              <div className="p-3 rounded-lg bg-[#070709] border border-white/8">
                <div className="text-zinc-500">Objetos na Cena</div>
                <div className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
                  {objectCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#070709] border border-white/8">
                <div className="text-zinc-500">Materiais PBR</div>
                <div className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
                  {materialCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#070709] border border-white/8">
                <div className="text-zinc-500">Modelos & Texturas</div>
                <div className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
                  {modelCount + textureCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#070709] border border-white/8">
                <div className="text-zinc-500">Scripts C# / JS</div>
                <div className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
                  {scriptCount}
                </div>
              </div>
            </div>
          </section>

          {/* Right Live Subsystem Checklist */}
          <section className="flex-1 space-y-3">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs uppercase tracking-wider text-zinc-500 font-semibold">
                Recursos da Engine em Carregamento
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <Cpu className="w-3.5 h-3.5 text-white" />
                Forward+ WebGL2
              </span>
            </div>

            {stages.map((stage, idx) => {
              const isDone = idx < activeIdx || progress >= 0.995;
              const isCurrent = idx === activeIdx && progress < 0.995;
              return (
                <motion.div
                  key={stage.label}
                  initial={{ opacity: 0.4 }}
                  animate={{ opacity: isDone || isCurrent ? 1 : 0.36 }}
                  transition={{ duration: 0.3 }}
                  className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
                    isCurrent
                      ? 'bg-white/6 border-white/30'
                      : isDone
                      ? 'bg-[#0B0B0E] border-white/12'
                      : 'bg-[#08080B] border-white/6'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div
                      className={`text-sm truncate ${
                        isCurrent
                          ? 'text-white font-semibold'
                          : isDone
                          ? 'text-zinc-200 font-medium'
                          : 'text-zinc-500'
                      }`}
                    >
                      {stage.label}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {stage.detail}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-2 text-xs font-mono-tabular">
                    {isDone ? (
                      <span className="w-6 h-6 rounded-md bg-white text-[#070709] flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    ) : isCurrent ? (
                      <span className="text-white">Carregando</span>
                    ) : (
                      <span className="text-zinc-600">Fila</span>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </section>
        </main>

        {/* Bottom Progress Rail */}
        <footer className="relative z-10 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 font-medium">
              {stages[activeIdx]?.label}
            </span>
            <span className="font-mono-tabular text-white font-semibold">
              {Math.round(progress * 100)}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-white transition-none"
              style={{ width: `${(progress * 100).toFixed(2)}%` }}
            />
          </div>
        </footer>
      </div>
    </div>
  );
};

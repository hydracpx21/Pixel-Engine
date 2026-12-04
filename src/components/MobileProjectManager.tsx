import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Clock,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Home,
  Info,
  LogOut,
  MoreVertical,
  Plus,
  Search,
  Settings,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DimensionMode,
  ProjectData,
  ProjectSettings,
  ProjectTemplateId,
  ScriptLanguage,
} from '../types/engine';
import { buildNewProject } from '../engine/templates';
import {
  downloadProjectJson,
  EngineGlobalSettings,
  loadEngineSettings,
  resolveProjectSettings,
} from '../engine/projectStorage';
import { sanitizeFolderName } from '../engine/localDirectory';
import {
  HeroCastleBackdrop,
  PixelLogoMark,
  ProjectCardArtwork,
} from './ProjectArtwork';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';
import { GodotImportModal } from './GodotImportModal';
import { NativeExportModal } from './NativeExportModal';
import { EngineUser } from '../engine/authStorage';
import { PixelSelect } from './PixelSelect';

interface MobileProjectManagerProps {
  projects: ProjectData[];
  currentUser?: EngineUser | null;
  lastActiveProjectId?: string | null;
  onLogout?: () => void;
  onOpenProject: (project: ProjectData) => void;
  onCreateProject: (project: ProjectData) => void;
  onUpdateProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (project: ProjectData) => void;
  onImportProject: (project: ProjectData) => void;
}

type MobileSection = 'projects' | 'learn' | 'settings' | 'about';

const TEMPLATE_OPTIONS: {
  id: ProjectTemplateId;
  title: string;
  dimension: DimensionMode;
  desc: string;
}[] = [
  {
    id: 'terrain_sandbox',
    title: 'Mundo 3D + Terreno',
    dimension: '3D',
    desc: 'Terreno esculpível, água, vegetação e player C#.',
  },
  {
    id: 'physics_platformer',
    title: 'Arena Física 3D',
    dimension: '3D',
    desc: 'Corpos rígidos, colisões e sombras.',
  },
  {
    id: 'game_2d',
    title: 'Plataforma 2D',
    dimension: '2D',
    desc: 'Câmera ortográfica e física 2D.',
  },
  {
    id: 'empty',
    title: 'Cena Vazia Base',
    dimension: '3D',
    desc: 'Câmera, luz direcional e plano base.',
  },
];

function formatProjectTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    const hm = d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    if (sameDay) return `Hoje, ${hm}`;
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const MobileProjectManager: React.FC<MobileProjectManagerProps> = ({
  projects,
  currentUser,
  lastActiveProjectId,
  onLogout,
  onOpenProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onDuplicateProject,
  onImportProject,
}) => {
  const [section, setSection] = useState<MobileSection>('projects');
  const [search, setSearch] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [godotImportOpen, setGodotImportOpen] = useState(false);
  const [exportTargetProject, setExportTargetProject] = useState<ProjectData | null>(
    null
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [settingsProjectId, setSettingsProjectId] = useState<string | null>(
    projects[0]?.id || null
  );

  const [settings] = useState<EngineGlobalSettings>(() => loadEngineSettings());
  const [newName, setNewName] = useState('Meu Jogo Mobile 3D');
  const [newDesc, setNewDesc] = useState('');
  const [newLocation, setNewLocation] = useState(
    settings.defaultLocationPath || 'PixelProjects'
  );
  const [newDimension, setNewDimension] = useState<DimensionMode>(
    settings.defaultDimension
  );
  const [newTemplate, setNewTemplate] =
    useState<ProjectTemplateId>('terrain_sandbox');
  const [newResolution, setNewResolution] =
    useState<ProjectSettings['targetResolution']>('1080p');
  const [newFps, setNewFps] = useState<30 | 60 | 120>(settings.targetFps || 60);
  const [newGravityY, setNewGravityY] = useState(-19.6);
  const [newScriptLang, setNewScriptLang] = useState<ScriptLanguage>(
    settings.defaultLanguage || 'csharp'
  );

  const fileInputRef = useRef<HTMLInputElement>(null);

  const lastActiveProject = useMemo(
    () => projects.find((p) => p.id === lastActiveProjectId) || null,
    [projects, lastActiveProjectId]
  );

  const selectedConfigProject = useMemo(
    () => projects.find((p) => p.id === settingsProjectId) || projects[0] || null,
    [projects, settingsProjectId]
  );

  const filteredProjects = useMemo(() => {
    if (!search.trim()) return projects;
    const q = search.toLowerCase();
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, search]);

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectData;
        if (!parsed.id || !Array.isArray(parsed.scenes)) {
          throw new Error('Arquivo .pixelproj.json inválido.');
        }
        onImportProject({
          ...parsed,
          id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          updatedAt: new Date().toISOString(),
          settings: resolveProjectSettings(parsed),
        });
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : 'Falha ao importar projeto.'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const folderSlug = sanitizeFolderName(newName);
    const fullLocalPath = newLocation.trim()
      ? `${newLocation.replace(/[\\/]+$/, '')}/${folderSlug}`
      : `PixelProjects/${folderSlug}`;
    const proj = buildNewProject({
      name: newName,
      description: newDesc,
      dimension: newDimension,
      template: newTemplate,
      localPath: fullLocalPath,
      settings: {
        targetResolution: newResolution,
        targetFps: newFps,
        defaultScriptLanguage: newScriptLang,
        gravity: { x: 0, y: newGravityY, z: 0 },
      },
    });
    onCreateProject(proj);
    setIsCreateOpen(false);
  };

  return (
    <div
      className="h-[100dvh] w-full bg-[#050507] text-zinc-100 flex flex-col overflow-hidden pt-safe pb-safe"
      onClick={() => openMenuId && setOpenMenuId(null)}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.pixelproj.json"
        className="hidden"
        onChange={handleImportJsonFile}
      />

      {/* Sticky Mobile Top Chrome Bar */}
      <header className="h-12 px-3 bg-[#060608] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <PixelLogoMark className="w-5 h-5 text-white shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-xs font-bold tracking-wider text-white truncate">
              PIXEL ENGINE
            </div>
            <div className="text-[10px] text-zinc-400 truncate">
              Versão Mobile {currentUser ? `· ${currentUser.name}` : ''}
            </div>
          </div>
        </div>

      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-4">
        {section === 'projects' && (
          <>
            {/* Compact Hero Strip */}
            <section className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#09090D] p-4 min-h-[124px] flex flex-col justify-between">
              <div className="absolute inset-0 opacity-35 pointer-events-none">
                <HeroCastleBackdrop />
              </div>
              <div className="relative z-10 flex items-start justify-between gap-2">
                <div>
                  <h1 className="font-display text-xl font-bold text-white">
                    Seus Projetos
                  </h1>
                  <p className="text-xs text-zinc-300 mt-0.5">
                    Crie e edite jogos 2D/3D em tela cheia no celular.
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[11px] font-mono-tabular text-white shrink-0">
                  {projects.length}
                </span>
              </div>

              <div className="relative z-10 flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="flex-1 h-11 px-3 rounded-xl bg-white text-[#070709] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Novo Projeto
                </button>
                <button
                  type="button"
                  onClick={() => setGodotImportOpen(true)}
                  className="h-11 px-3.5 rounded-xl bg-[#111116]/95 border border-white/20 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Importar
                </button>
              </div>
            </section>

            {lastActiveProject && (
              <button
                type="button"
                onClick={() => onOpenProject(lastActiveProject)}
                className="w-full p-3.5 rounded-xl bg-[#0D0D12] border border-white/20 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                    Continuar Último Projeto
                  </div>
                  <div className="text-sm font-semibold text-white truncate">
                    {lastActiveProject.name}
                  </div>
                </div>
                <span className="h-9 px-3 rounded-lg bg-white text-[#070709] text-xs font-semibold inline-flex items-center shrink-0">
                  Abrir
                </span>
              </button>
            )}

            {/* Search */}
            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar projetos..."
                className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#0B0B0F] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              />
            </div>

            {importError && (
              <div className="p-3 rounded-xl bg-red-950/50 border border-red-500/35 text-xs text-red-200 flex items-center justify-between">
                <span>{importError}</span>
                <button
                  type="button"
                  onClick={() => setImportError(null)}
                  className="text-red-300 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            )}

            {/* Mobile Cards */}
            {filteredProjects.length === 0 ? (
              <div className="rounded-xl border border-white/12 bg-[#0C0C10] p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-white">
                  {search ? 'Nenhum projeto encontrado' : 'Nenhum projeto criado ainda'}
                </p>
                <p className="text-xs text-zinc-400">
                  Toque em Novo Projeto para iniciar ou importe um arquivo .pixelproj.json ou Godot 4.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 px-4 rounded-xl bg-[#15151B] border border-white/15 text-xs text-white cursor-pointer"
                >
                  Importar .pixelproj.json
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2">
                {filteredProjects.map((proj) => (
                  <div
                    key={proj.id}
                    onClick={() => onOpenProject(proj)}
                    className="rounded-xl bg-[#0C0C10] border border-white/12 active:border-white/50 flex flex-col overflow-visible relative cursor-pointer"
                  >
                    <div className="h-28 w-full overflow-hidden rounded-t-[11px] bg-[#070709] border-b border-white/10 relative">
                      <ProjectCardArtwork template={proj.template} />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-mono-tabular text-white">
                        {proj.dimension}
                      </span>
                    </div>

                    <div className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-semibold text-white truncate">
                          {proj.name}
                        </h3>
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5 font-mono-tabular">
                          <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
                          <span className="truncate">
                            {formatProjectTime(proj.updatedAt)}
                          </span>
                        </div>
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId((cur) =>
                              cur === proj.id ? null : proj.id
                            );
                          }}
                          className="w-11 h-11 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openMenuId === proj.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 bottom-12 z-30 w-52 rounded-xl bg-[#141419] border border-white/15 py-1 shadow-2xl text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setSettingsProjectId(proj.id);
                                setSection('settings');
                              }}
                              className="w-full h-11 px-3 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              Configurações
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onDuplicateProject(proj);
                              }}
                              className="w-full h-11 px-3 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Duplicar Projeto
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                downloadProjectJson(proj);
                              }}
                              className="w-full h-11 px-3 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Baixar .pixelproj.json
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setExportTargetProject(proj);
                              }}
                              className="w-full h-11 px-3 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                            >
                              <FileCode2 className="w-3.5 h-3.5" />
                              Exportar Build Nativa
                            </button>
                            <div className="my-1 border-t border-white/10" />
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onDeleteProject(proj.id);
                              }}
                              className="w-full h-11 px-3 text-left text-red-400 hover:bg-red-500 hover:text-white flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Excluir Projeto
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {section === 'learn' && (
          <section className="space-y-3">
            <h2 className="font-display text-lg font-bold text-white">
              Controles Mobile & API C#
            </h2>
            <div className="p-4 rounded-xl bg-[#0C0C10] border border-white/12 space-y-2 text-xs text-zinc-300">
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Girar Câmera 3D</span>
                <span className="text-white font-medium">Arrastar 1 dedo</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Zoom & Pan</span>
                <span className="text-white font-medium">Pinça 2 dedos</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Lógica no Play Mode</span>
                <span className="text-white font-medium">Blueprints & Scripts C#/JS</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span>Painéis Roblox-Style</span>
                <span className="text-white font-medium">Minimizar & Mover Lados</span>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#0C0C10] border border-white/12 space-y-2">
              <div className="text-xs font-semibold text-white">
                PlayerController.cs
              </div>
              <pre className="p-3 rounded-lg bg-[#060608] border border-white/10 font-mono-tabular text-[11px] text-zinc-300 overflow-x-auto">{`public class PlayerController : PixelBehaviour {
    public float speed = 7.5f;
    void Update(float dt) {
        float h = Input.GetAxis("Horizontal");
        float v = Input.GetAxis("Vertical");
        transform.Translate(h * speed * dt, 0f, -v * speed * dt);
        if (Input.GetKeyDown("Space"))
            rigidbody.AddForce(0f, 7f, 0f);
    }
}`}</pre>
            </div>
          </section>
        )}

        {section === 'settings' && (
          <section className="flex-1 flex flex-col gap-3 min-h-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">
                Configurações
              </h2>
              {projects.length > 0 && (
                <PixelSelect
                  value={selectedConfigProject?.id || ''}
                  onChange={(val) => setSettingsProjectId(val)}
                  options={projects.map((p) => ({
                    value: p.id,
                    label: p.name,
                  }))}
                  menuMinWidth={180}
                  className="h-10 px-2.5 rounded-lg bg-[#0C0C10] max-w-[180px] min-w-[120px]"
                />
              )}
            </div>
            {selectedConfigProject ? (
              <div className="flex-1 min-h-[420px]">
                <ProjectSettingsPanel
                  project={selectedConfigProject}
                  onUpdateProject={onUpdateProject}
                  onSaveProjectNow={onUpdateProject}
                />
              </div>
            ) : (
              <div className="p-6 rounded-xl bg-[#0C0C10] border border-white/12 text-xs text-zinc-400">
                Crie um projeto para configurar física, gráficos e exportação.
              </div>
            )}
          </section>
        )}

        {section === 'about' && (
          <section className="space-y-4">
            <div className="p-4 rounded-xl bg-[#0C0C10] border border-white/12 flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white text-[#070709] flex items-center justify-center shrink-0">
                <PixelLogoMark className="w-7 h-7" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Pixel Engine Mobile
                </h2>
                <p className="text-xs text-zinc-400">
                  Motor 2D/3D PBR, Shaders GLSL e C#/JS completo no celular.
                </p>
              </div>
            </div>

            {currentUser && (
              <div className="p-4 rounded-xl bg-[#0C0C10] border border-white/12 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {currentUser.name}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {currentUser.email}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-zinc-200">
                    Login Salvo
                  </span>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full h-11 rounded-xl border border-white/15 text-xs text-zinc-200 hover:bg-white/10 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sair da Conta
                  </button>
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Bottom Mobile Thumb Navigation */}
      <nav className="h-14 px-2 bg-[#070709] border-t border-white/10 grid grid-cols-4 gap-1 shrink-0 select-none">
        {(
          [
            { id: 'projects', label: 'Projetos', icon: Home },
            { id: 'learn', label: 'Aprender', icon: BookOpen },
            { id: 'settings', label: 'Config', icon: Settings },
            { id: 'about', label: 'Conta', icon: Info },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`h-11 my-auto rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer ${
                active
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Create Project Sheet */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92dvh] bg-[#0C0C10] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between shrink-0">
              <h2 className="font-display text-sm font-bold text-white">
                Criar Novo Projeto
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="p-4 flex flex-col gap-3.5 overflow-y-auto"
            >
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Nome do Projeto
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#060608] border border-white/15 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(['3D', '2D'] as const).map((dim) => (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => {
                      setNewDimension(dim);
                      if (dim === '2D' && newTemplate !== 'empty') {
                        setNewTemplate('game_2d');
                      } else if (dim === '3D' && newTemplate === 'game_2d') {
                        setNewTemplate('terrain_sandbox');
                      }
                    }}
                    className={`h-11 rounded-xl border text-xs font-semibold cursor-pointer ${
                      newDimension === dim
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-[#060608] text-zinc-300 border-white/15'
                    }`}
                  >
                    Modo {dim}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Pasta Local
                </label>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#060608] border border-white/15 text-xs font-mono-tabular text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Resolução
                  </span>
                  <PixelSelect
                    value={newResolution}
                    onChange={(val) =>
                      setNewResolution(
                        val as ProjectSettings['targetResolution']
                      )
                    }
                    options={[
                      { value: '1080p', label: '1080p' },
                      { value: '720p', label: '720p' },
                      { value: '1440p', label: '1440p' },
                      { value: 'Livre', label: 'Livre' },
                    ]}
                    className="w-full h-10 px-2.5 rounded-xl"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Taxa de FPS
                  </span>
                  <PixelSelect
                    value={String(newFps)}
                    onChange={(val) =>
                      setNewFps(Number(val) as 30 | 60 | 120)
                    }
                    options={[
                      { value: '30', label: '30 FPS' },
                      { value: '60', label: '60 FPS' },
                      { value: '120', label: '120 FPS' },
                    ]}
                    className="w-full h-10 px-2.5 rounded-xl font-mono-tabular"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Gravidade Y
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    value={newGravityY}
                    onChange={(e) => setNewGravityY(Number(e.target.value))}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#060608] border border-white/15 text-xs text-white font-mono-tabular"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Linguagem
                  </span>
                  <PixelSelect
                    value={newScriptLang}
                    onChange={(val) =>
                      setNewScriptLang(val as ScriptLanguage)
                    }
                    options={[
                      { value: 'csharp', label: 'C#' },
                      { value: 'javascript', label: 'JS' },
                    ]}
                    className="w-full h-10 px-2.5 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Cena Base
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setNewTemplate(tpl.id);
                        if (tpl.id !== 'empty') setNewDimension(tpl.dimension);
                      }}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                        newTemplate === tpl.id
                          ? 'bg-[#17171D] border-white text-white'
                          : 'bg-[#060608] border-white/12 text-zinc-400'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">
                        {tpl.title}
                      </div>
                      <div className="text-[10px] opacity-75 line-clamp-2 mt-0.5">
                        {tpl.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-white text-[#070709] text-sm font-bold cursor-pointer mt-1"
              >
                Criar e Abrir na Engine
              </button>
            </form>
          </div>
        </div>
      )}

      {godotImportOpen && (
        <GodotImportModal
          mode="project"
          onClose={() => setGodotImportOpen(false)}
          onImportComplete={(res) => {
            if (res.project) {
              onImportProject(res.project);
            }
          }}
        />
      )}

      {exportTargetProject && (
        <NativeExportModal
          project={exportTargetProject}
          onUpdateProject={onUpdateProject}
          onClose={() => setExportTargetProject(null)}
          onExportSuccess={() => {}}
        />
      )}
    </div>
  );
};

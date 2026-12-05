import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Home,
  Info,
  MoreVertical,
  Play,
  Plus,
  Search,
  Settings,
  Sliders,
  Trash2,
  Upload,
  X,
  BookOpen,
  LogOut,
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
  saveEngineSettings,
} from '../engine/projectStorage';
import {
  pickLocalDirectory,
  readProjectFromFolderFiles,
  sanitizeFolderName,
} from '../engine/localDirectory';
import {
  HeroCastleBackdrop,
  PixelLogoMark,
  ProjectCardArtwork,
} from './ProjectArtwork';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';
import { GodotImportModal } from './GodotImportModal';
import { BmConverterModal } from './BmConverterModal';
import { EngineUser } from '../engine/authStorage';
import {
  checkForEngineUpdate,
  EngineUpdateInfo,
  isNativeApp,
  openUpdateDownload,
} from '../engine/appUpdates';
import { APP_VERSION } from '../version';
import { PixelSelect } from './PixelSelect';
import { LegalDoc, LegalModal } from './LegalModal';

interface ProjectManagerProps {
  projects: ProjectData[];
  currentUser?: EngineUser | null;
  onLogout?: () => void;
  onOpenProject: (project: ProjectData) => void;
  onRunProject: (project: ProjectData) => void;
  onCreateProject: (project: ProjectData) => void;
  onUpdateProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (project: ProjectData) => void;
  onImportProject: (project: ProjectData) => void;
}

type SidebarSection = 'projects' | 'learn' | 'settings' | 'about';

const TEMPLATE_OPTIONS: {
  id: ProjectTemplateId;
  title: string;
  dimension: DimensionMode;
  desc: string;
}[] = [
  {
    id: 'terrain_sandbox',
    title: 'Mundo 3D com Terreno',
    dimension: '3D',
    desc: 'Terreno esculpível, água, vegetação instanciada, céu dinâmico e player C#.',
  },
  {
    id: 'physics_platformer',
    title: 'Arena Física 3D',
    dimension: '3D',
    desc: 'Corpos rígidos, colisões, pontes móveis e sombras direcionais.',
  },
  {
    id: 'game_2d',
    title: 'Plataforma 2D Ortográfica',
    dimension: '2D',
    desc: 'Câmera 2D ortográfica, gravidade lateral e scripts de movimento.',
  },
  {
    id: 'empty',
    title: 'Cena Vazia Base',
    dimension: '3D',
    desc: 'Comece do zero com câmera principal, luz solar e plano base.',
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

export const ProjectManager: React.FC<ProjectManagerProps> = ({
  projects,
  currentUser,
  onLogout,
  onOpenProject,
  onRunProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onDuplicateProject,
  onImportProject,
}) => {
  const [section, setSection] = useState<SidebarSection>('projects');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [godotImportOpen, setGodotImportOpen] = useState(false);
  const [bmConverterOpen, setBmConverterOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [settingsProjectId, setSettingsProjectId] = useState<string | null>(
    projects[0]?.id || null
  );
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<EngineUpdateInfo | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);

  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    checkForEngineUpdate(APP_VERSION).then((info) => {
      if (!cancelled && info) setUpdateInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [settings, setSettings] = useState<EngineGlobalSettings>(() =>
    loadEngineSettings()
  );

  // New project modal state
  const [newName, setNewName] = useState('Meu Jogo 3D');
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
  const folderPickerRef = useRef<HTMLInputElement>(null);
  const workspacePickerRef = useRef<HTMLInputElement>(null);

  const selectedConfigProject = useMemo(() => {
    return (
      projects.find((p) => p.id === settingsProjectId) || projects[0] || null
    );
  }, [projects, settingsProjectId]);

  const filteredProjects = useMemo(() => {
    const list = projects.filter((p) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
    return showAll ? list : list.slice(0, 8);
  }, [projects, search, showAll]);

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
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
        const imported: ProjectData = {
          ...parsed,
          id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          updatedAt: new Date().toISOString(),
          settings: resolveProjectSettings(parsed),
        };
        onImportProject(imported);
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : 'Falha ao importar arquivo.'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePickNewProjectLocation = async () => {
    const res = await pickLocalDirectory('workspace_root');
    if (res) {
      setNewLocation(res.path);
      return;
    }
    folderPickerRef.current?.click();
  };

  const handleNewFolderFallback = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const { folderName, project } = await readProjectFromFolderFiles(files);
    if (project) {
      onImportProject({
        ...project,
        settings: resolveProjectSettings({
          ...project,
          settings: {
            ...resolveProjectSettings(project),
            localPath: folderName,
          },
        }),
      });
      setIsCreateOpen(false);
    } else {
      setNewLocation(folderName);
    }
    e.target.value = '';
  };

  const handlePickDefaultWorkspace = async () => {
    const res = await pickLocalDirectory('workspace_root');
    if (res) {
      handleUpdateSettings({ ...settings, defaultLocationPath: res.path });
      setNewLocation(res.path);
      setWorkspaceNotice(`Pasta raiz vinculada: "${res.path}".`);
      return;
    }
    workspacePickerRef.current?.click();
  };

  const handleWorkspaceFolderFallback = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const { folderName } = await readProjectFromFolderFiles(files);
    handleUpdateSettings({ ...settings, defaultLocationPath: folderName });
    setNewLocation(folderName);
    setWorkspaceNotice(`Local padrão definido como "${folderName}".`);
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

  const handleUpdateSettings = (next: EngineGlobalSettings) => {
    setSettings(next);
    saveEngineSettings(next);
  };

  return (
    <div
      className="h-[100dvh] w-full bg-[#050507] text-zinc-100 overflow-x-auto overflow-y-hidden pt-safe pb-safe"
      onClick={() => openMenuId && setOpenMenuId(null)}
    >
      <div className="h-full w-full min-w-[900px] flex flex-col overflow-hidden">
      {/* Top Window Chrome Bar */}
      <header className="h-9 px-4 bg-[#060608] border-b border-white/10 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2.5">
          <PixelLogoMark className="w-4 h-4 text-white" />
          <span className="font-display text-xs font-semibold text-zinc-200 tracking-tight">
            Pixel Studio Pictures
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-zinc-500">
            {isNativeApp() ? `App v${APP_VERSION}` : `Versão PC v${APP_VERSION}`} · Workspace Horizontal
          </span>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.pixelproj.json"
        className="hidden"
        onChange={handleImportFile}
      />
      <input
        ref={folderPickerRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={handleNewFolderFallback}
      />
      <input
        ref={workspacePickerRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={handleWorkspaceFolderFallback}
      />

      {/* Horizontal Split: Left Sidebar + Right Main Canvas */}
      <div className="flex-1 flex flex-row overflow-hidden">
        {/* Left Navigation Sidebar */}
        <aside className="w-60 shrink-0 bg-[#070709] border-r border-white/10 flex flex-col justify-between p-4 relative overflow-hidden select-none">
          {/* Subtle geometric background facet */}
          <svg
            viewBox="0 0 240 240"
            className="absolute -bottom-6 -left-6 w-56 h-56 text-white/[0.03] pointer-events-none"
            aria-hidden="true"
          >
            <polygon points="0,240 0,80 180,240" fill="currentColor" />
            <polygon points="40,240 220,120 220,240" fill="currentColor" />
          </svg>

          <div className="flex flex-col gap-6 relative z-10">
            {/* Brand Lockup */}
            <div className="flex flex-col items-center py-4 gap-2">
              <PixelLogoMark className="w-11 h-11 text-white" />
              <div className="text-center leading-tight">
                <div className="font-display font-bold text-sm tracking-wider text-white">
                  PIXEL
                </div>
                <div className="font-display font-bold text-sm tracking-wider text-white">
                  STUDIO
                </div>
                <div className="font-display font-bold text-[10px] tracking-[0.2em] text-zinc-400">
                  PICTURES
                </div>
              </div>
            </div>

            {/* Sidebar Nav Items */}
            <nav className="flex flex-col gap-1.5">
              {(
                [
                  { id: 'projects', label: 'Projetos', icon: Home },
                  { id: 'learn', label: 'Aprender', icon: BookOpen },
                  { id: 'settings', label: 'Configurações', icon: Settings },
                  { id: 'about', label: 'Sobre', icon: Info },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`w-full h-10 px-3.5 rounded-lg flex items-center gap-3 text-sm transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#070709] font-semibold'
                        : 'text-zinc-300 hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="relative z-10 space-y-3 pt-3 border-t border-white/8">
            <div className="text-[11px] text-zinc-500 flex items-center justify-between">
              <span>Projetos salvos</span>
              <span className="font-mono-tabular text-zinc-300">
                {projects.length}
              </span>
            </div>

            {updateInfo && (
              <div className="pt-2.5 border-t border-white/8 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Atualização disponível
                </div>
                <div className="text-[11px] text-zinc-300">
                  Versão {updateInfo.version}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openUpdateDownload(updateInfo.url)}
                    className="flex-1 h-7 rounded-[3px] bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3 h-3" />
                    Baixar APK
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpdateInfo(null)}
                    className="h-7 px-2 rounded-[3px] border border-white/15 text-[11px] text-zinc-400 hover:text-white hover:border-white/40 cursor-pointer"
                  >
                    Depois
                  </button>
                </div>
              </div>
            )}

            {currentUser && (
              <div className="pt-2.5 border-t border-white/8 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-[10px] text-zinc-500 truncate">
                    {currentUser.studio || currentUser.email}
                  </div>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Sair da conta"
                    className="h-7 px-2 rounded-md border border-white/12 text-[11px] text-zinc-300 hover:bg-white/8 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sair</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Content */}
        <main className="flex-1 bg-[#09090C] overflow-y-auto p-6 lg:p-8 flex flex-col gap-6">
          {section === 'projects' && (
            <div key="pc_sec_projects" className="px-tab-enter flex flex-col gap-6">
              {/* Hero Banner Card */}
              <section className="relative h-52 rounded-xl overflow-hidden border border-white/15 bg-[#050507] shrink-0">
                <HeroCastleBackdrop />
                <div className="absolute inset-0 p-8 flex flex-col justify-center">
                  <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-white">
                    Pixel Studio Pictures
                  </h1>
                  <p className="text-base text-zinc-200 mt-2">
                    Crie. Desenvolva. Jogue.
                  </p>
                </div>
              </section>

              {/* Horizontal Action Toolbar */}
              <section className="flex flex-row items-center justify-between gap-4 shrink-0">
                <div className="flex flex-row items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(true)}
                    className="h-10 px-5 rounded-lg bg-white text-[#070709] text-sm font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Novo Projeto
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (projects.length > 0) {
                        onOpenProject(projects[0]);
                      } else {
                        setGodotImportOpen(true);
                      }
                    }}
                    className="h-10 px-4 rounded-lg bg-[#0D0D11] border border-white/15 text-sm font-medium text-zinc-200 hover:border-white/35 hover:text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Abrir Projeto
                  </button>

                  <button
                    type="button"
                    onClick={() => setGodotImportOpen(true)}
                    className="h-10 px-4 rounded-lg bg-[#0D0D11] border border-white/15 text-sm font-medium text-zinc-200 hover:border-white/35 hover:text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    Importar (Godot 4 / .bm / ZIP)
                  </button>

                  <button
                    type="button"
                    onClick={() => setBmConverterOpen(true)}
                    className="h-10 px-4 rounded-lg bg-[#0D0D11] border border-white/15 text-sm font-medium text-zinc-200 hover:border-white/35 hover:text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Converter pacotes .bm e projetos Godot 4 (.godot / .tscn / .tres)"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    .bm ↔ .godot
                  </button>
                </div>

                <div className="relative w-72 shrink-0">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Pesquisar projetos..."
                    className="w-full h-10 pl-10 pr-3 rounded-lg bg-[#0B0B0F] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                  />
                </div>
              </section>

              {importError && (
                <div className="px-4 py-2.5 rounded-lg bg-red-950/50 border border-red-500/35 text-xs text-red-200 flex items-center justify-between">
                  <span>{importError}</span>
                  <button
                    type="button"
                    onClick={() => setImportError(null)}
                    className="text-red-300 hover:text-white cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              )}

              {/* Recent Projects Section */}
              <section className="flex flex-col gap-4 flex-1">
                <div className="flex items-center gap-3">
                  <span className="w-[3px] h-5 bg-white rounded-full shrink-0" />
                  <h2 className="font-display text-base font-semibold text-white whitespace-nowrap">
                    Projetos Recentes
                  </h2>
                  <div className="flex-1 h-px bg-white/12" />
                  {projects.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAll((v) => !v)}
                      className="text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {showAll ? 'Mostrar Menos' : 'Ver Todos'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {filteredProjects.length === 0 ? (
                  <div className="flex-1 min-h-[240px] rounded-xl border border-white/12 bg-[#0C0C10] p-10 flex flex-row items-center justify-between gap-8">
                    <div className="max-w-lg">
                      <h3 className="font-display text-lg font-semibold text-white mb-1.5">
                        {search
                          ? 'Nenhum projeto corresponde à pesquisa'
                          : 'Nenhum projeto criado ainda'}
                      </h3>
                      <p className="text-sm text-zinc-400">
                        {search
                          ? 'Tente outro termo de pesquisa ou limpe o filtro.'
                          : 'Crie seu primeiro jogo 2D ou 3D na Pixel Studio Pictures ou importe um arquivo .pixelproj.json existente.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setGodotImportOpen(true)}
                        className="h-10 px-4 rounded-lg bg-[#141419] border border-white/15 text-sm text-zinc-200 hover:text-white hover:border-white/35 cursor-pointer whitespace-nowrap"
                      >
                        Importar ZIP / JSON / Cena
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCreateOpen(true)}
                        className="h-10 px-5 rounded-lg bg-white text-[#070709] text-sm font-semibold hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                      >
                        + Criar Primeiro Projeto
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-4">
                    {filteredProjects.map((proj) => (
                      <div
                        key={proj.id}
                        onClick={() => onOpenProject(proj)}
                        className="group relative rounded-xl bg-[#0C0C10] border border-white/12 hover:border-white/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col overflow-visible"
                      >
                        <div className="relative aspect-video w-full overflow-hidden rounded-t-[11px] bg-[#070709] border-b border-white/10">
                          <ProjectCardArtwork template={proj.template} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRunProject(proj);
                            }}
                            title="Executar jogo"
                            className="absolute bottom-2 right-2 h-7 px-2.5 rounded-md bg-black/75 hover:bg-emerald-500 hover:text-[#050507] text-white border border-white/20 text-[11px] font-semibold inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all duration-200 backdrop-blur-sm cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Executar
                          </button>
                        </div>

                        <div className="p-3.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-display text-sm font-semibold text-white truncate">
                              {proj.name}
                            </h3>
                            <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-1 font-mono-tabular">
                              <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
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
                              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                              title="Opções do projeto"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {openMenuId === proj.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 bottom-8 z-30 w-52 rounded-lg bg-[#141419] border border-white/15 py-1 shadow-2xl text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onRunProject(proj);
                                  }}
                                  className="w-full px-3 py-2 text-left text-emerald-300 hover:bg-emerald-500 hover:text-[#050507] flex items-center gap-2 font-semibold cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  Executar Jogo
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setSettingsProjectId(proj.id);
                                    setSection('settings');
                                  }}
                                  className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                                >
                                  <Sliders className="w-3.5 h-3.5" />
                                  Configurações do Projeto
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onDuplicateProject(proj);
                                  }}
                                  className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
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
                                  className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Salvar .pixelproj.json
                                </button>
                                <div className="my-1 border-t border-white/10" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onDeleteProject(proj.id);
                                  }}
                                  className="w-full px-3 py-2 text-left text-red-400 hover:bg-red-500 hover:text-white flex items-center gap-2 cursor-pointer"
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
              </section>
            </div>
          )}

          {section === 'learn' && (
            <section key="pc_sec_learn" className="px-tab-enter flex flex-col gap-6">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">
                  Aprender Pixel Studio Pictures
                </h2>
                <p className="text-sm text-zinc-400 mt-1">
                  Guias práticos para criação de cenas, física, escultura de terrenos e scripts em C# ou JavaScript.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="p-5 rounded-xl bg-[#0C0C10] border border-white/12 flex flex-col gap-3">
                  <h3 className="font-display text-sm font-semibold text-white">
                    API de Scripts C# (PixelBehaviour)
                  </h3>
                  <pre className="p-3 rounded-lg bg-[#060608] border border-white/10 font-mono-tabular text-xs text-zinc-300 overflow-x-auto">{`public class PlayerController : PixelBehaviour {
    public float speed = 7.5f;
    void Update(float dt) {
        float h = Input.GetAxis("Horizontal");
        transform.Translate(h * speed * dt, 0f, 0f);
        if (Input.GetKeyDown("Space"))
            rigidbody.AddForce(0f, 7f, 0f);
    }
}`}</pre>
                </div>
                <div className="p-5 rounded-xl bg-[#0C0C10] border border-white/12 flex flex-col gap-3">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Atalhos do Editor & Viewport
                  </h3>
                  <div className="flex flex-col gap-2 text-xs text-zinc-300">
                    <div className="flex justify-between py-1.5 border-b border-white/8">
                      <span>Ferramenta Mover / Girar / Escalar</span>
                      <span className="font-mono-tabular text-white">W / E / R</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-white/8">
                      <span>Focar Objeto Selecionado</span>
                      <span className="font-mono-tabular text-white">F</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-white/8">
                      <span>Desfazer / Refazer</span>
                      <span className="font-mono-tabular text-white">Ctrl+Z / Ctrl+Y</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span>Mover Player no Play Mode</span>
                      <span className="font-mono-tabular text-white">WASD + Espaço</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {section === 'settings' && (
            <section key="pc_sec_settings" className="px-tab-enter flex flex-col gap-5 flex-1 min-h-0">
              <div className="flex flex-row items-center justify-between gap-4 shrink-0">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Configurações do Projeto
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Defina o local de salvamento no disco, renderizador WebGL, física, plugins e mapeamento de teclas.
                  </p>
                </div>

                {projects.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-zinc-400">Projeto:</span>
                    <PixelSelect
                      value={selectedConfigProject?.id || ''}
                      onChange={(val) => setSettingsProjectId(val)}
                      options={projects.map((p) => ({
                        value: p.id,
                        label: `${p.name} (${p.dimension})`,
                      }))}
                      menuMinWidth={220}
                      className="h-9 px-3 rounded-lg bg-[#0C0C10] min-w-[180px]"
                    />
                  </div>
                )}
              </div>

              {/* Workspace Default Directory Bar */}
              <div className="p-4 rounded-xl bg-[#0C0C10] border border-white/12 flex flex-row items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white/8 border border-white/10 flex items-center justify-center shrink-0">
                    <HardDrive className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      Local Padrão de Salvamento dos Projetos
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono-tabular truncate">
                      {settings.defaultLocationPath || 'PixelProjects'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={settings.defaultLocationPath}
                    onChange={(e) =>
                      handleUpdateSettings({
                        ...settings,
                        defaultLocationPath: e.target.value,
                      })
                    }
                    className="w-56 h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-xs text-white font-mono-tabular focus:outline-none focus:border-white"
                    placeholder="Caminho da pasta"
                  />
                  <button
                    type="button"
                    onClick={handlePickDefaultWorkspace}
                    className="h-9 px-4 rounded-lg bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Selecionar Local
                  </button>
                </div>
              </div>

              {workspaceNotice && (
                <div className="px-4 py-2 rounded-lg bg-[#121218] border border-white/20 text-xs text-zinc-200 flex items-center justify-between shrink-0">
                  <span>{workspaceNotice}</span>
                  <button
                    type="button"
                    onClick={() => setWorkspaceNotice(null)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              )}

              {selectedConfigProject ? (
                <div className="flex-1 min-h-0">
                  <ProjectSettingsPanel
                    project={selectedConfigProject}
                    onUpdateProject={onUpdateProject}
                    onSaveProjectNow={onUpdateProject}
                    hideExport
                  />
                </div>
              ) : (
                <div className="flex-1 rounded-xl border border-white/12 bg-[#0C0C10] p-8 flex flex-row items-center justify-between gap-6">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">
                      Nenhum projeto selecionado para configurar
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      Crie um projeto ou importe um existente para editar as configurações de física, gráficos, input e build.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(true)}
                    className="h-10 px-5 rounded-lg bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    + Novo Projeto
                  </button>
                </div>
              )}
            </section>
          )}

          {section === 'about' && (
            <section key="pc_sec_about" className="px-tab-enter flex flex-col gap-5 max-w-2xl">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-white text-[#070709] flex items-center justify-center">
                  <PixelLogoMark className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Pixel Studio Pictures
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Estúdio e motor completo para criação de jogos 2D e 3D em WebGL PBR
                  </p>
                </div>
              </div>
              <div className="p-6 rounded-xl bg-[#0C0C10] border border-white/12 text-sm text-zinc-300 leading-relaxed flex flex-col gap-3">
                <p>
                  Desenvolvida com arquitetura modular de cena, esqueletos humanoides com rigging, AnimationPlayer e AnimationTree profissionais, física AABB/Esfera/Cápsula com raycast e triggers, mundos gigantes por chunks (LOD0/1/2), programação visual por nós (Blueprints), shaders GLSL customizáveis, água animada e compilador integrado para C# e JavaScript.
                </p>
                <p>
                  Todos os projetos são persistidos localmente com organização res:// e exportáveis com scaffolds e pacotes nativos para Android, iOS, Windows, Linux e macOS.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-[#0C0C10] border border-white/12 flex flex-col gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Legal</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Termos de uso e política de privacidade do aplicativo.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setLegalDoc('terms')}
                    className="h-8 px-3 rounded-[3px] bg-[#14141A] border border-white/15 text-xs text-zinc-200 hover:text-white hover:border-white/40 cursor-pointer"
                  >
                    Termos de Uso
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalDoc('privacy')}
                    className="h-8 px-3 rounded-[3px] bg-[#14141A] border border-white/15 text-xs text-zinc-200 hover:text-white hover:border-white/40 cursor-pointer"
                  >
                    Política de Privacidade
                  </button>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* New Project Modal */}
      {isCreateOpen && (
        <div className="px-modal-backdrop fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="px-modal-enter w-full max-w-2xl bg-[#0C0C10] border border-white/15 rounded-xl overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Criar Novo Projeto
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Nome do Projeto
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#060608] border border-white/15 text-sm text-white focus:outline-none focus:border-white"
                    placeholder="Ex: Meu Jogo 3D"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Dimensão da Engine
                  </label>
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
                        className={`h-10 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          newDimension === dim
                            ? 'bg-white text-[#070709] border-white'
                            : 'bg-[#060608] text-zinc-300 border-white/15 hover:border-white/35'
                        }`}
                      >
                        Modo {dim}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Local do Projeto + Botão Selecionar Local */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Local do Projeto (Pasta no Dispositivo)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    className="flex-1 h-10 px-3 rounded-lg bg-[#060608] border border-white/15 text-xs font-mono-tabular text-white focus:outline-none focus:border-white"
                    placeholder="Ex: C:/MeusJogos ou PixelProjects"
                  />
                  <button
                    type="button"
                    onClick={handlePickNewProjectLocation}
                    className="h-10 px-4 rounded-lg bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Selecionar Local
                  </button>
                </div>
                <div className="text-[11px] text-zinc-500 mt-1 font-mono-tabular truncate">
                  Destino final: {newLocation.replace(/[\\/]+$/, '') || 'PixelProjects'}/
                  {sanitizeFolderName(newName)}
                </div>
              </div>

              {/* Configuração Real do Projeto */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-2">
                  Configurações Reais do Projeto
                </label>
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <span className="block text-[11px] text-zinc-400 mb-1">
                      Resolução Alvo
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
                      className="w-full h-9 px-2.5 rounded-lg"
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
                      className="w-full h-9 px-2.5 rounded-lg font-mono-tabular"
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
                      className="w-full h-9 px-2.5 rounded-lg bg-[#060608] border border-white/15 text-xs text-white font-mono-tabular"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] text-zinc-400 mb-1">
                      Linguagem Base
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
                      className="w-full h-9 px-2.5 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-2">
                  Cena Base do Novo Projeto
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {TEMPLATE_OPTIONS.map((tpl) => {
                    const selected = newTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setNewTemplate(tpl.id);
                          if (tpl.id !== 'empty') setNewDimension(tpl.dimension);
                        }}
                        className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-3 ${
                          selected
                            ? 'bg-[#17171D] border-white text-white'
                            : 'bg-[#060608] border-white/12 text-zinc-400 hover:border-white/30'
                        }`}
                      >
                        <div className="w-16 h-10 rounded overflow-hidden shrink-0 border border-white/10">
                          <ProjectCardArtwork template={tpl.id} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {tpl.title}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {tpl.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="h-10 px-4 rounded-lg bg-[#141419] border border-white/12 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="h-10 px-6 rounded-lg bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  Criar e Abrir no Editor
                </button>
              </div>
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
            } else {
              const proj = buildNewProject({
                name: res.scenes[0]?.name || 'Projeto Importado',
                description: 'Projeto importado via pipeline res://',
                dimension: '3D',
                template: 'empty',
              });
              const extraMats = res.extraMaterials || [];
              const mergedMats = [
                ...proj.materials,
                ...extraMats.filter((nm) => !proj.materials.some((pm) => pm.id === nm.id)),
              ];
              let scenes = res.scenes.length > 0 ? res.scenes : proj.scenes;
              if (res.scenes.length === 0 && res.models.length > 0) {
                const defaultMatId = mergedMats[0]?.id || 'mat_arctic_white';
                const spawned = res.models.slice(0, 24).map((m, i) => ({
                  id: `obj_imp_${Date.now()}_${i}`,
                  name: m.name.replace(/\.[^.]+$/, ''),
                  parentId: null,
                  active: true,
                  tag: 'Untagged',
                  transform: {
                    position: { x: i * 3, y: 0, z: 0 },
                    rotation: { x: 0, y: 0, z: 0 },
                    scale: { x: 1, y: 1, z: 1 },
                  },
                  mesh: {
                    geometry: 'imported_model' as const,
                    modelId: m.id,
                    materialId: defaultMatId,
                    castShadow: true,
                    receiveShadow: true,
                    useModelMaterials: true,
                    normalizeScale: true,
                    importScale: 1,
                  },
                }));
                scenes = [{ ...proj.scenes[0], objects: [...proj.scenes[0].objects, ...spawned] }];
              }
              const merged: ProjectData = {
                ...proj,
                scenes,
                activeSceneId: scenes[0].id,
                materials: mergedMats,
                models: [...(proj.models || []), ...res.models],
                textures: [...(proj.textures || []), ...res.textures],
                animations: [...(proj.animations || []), ...res.animations],
                scripts: [...proj.scripts, ...res.scripts],
                projectFiles: res.projectFiles || [],
              };
              onImportProject(merged);
            }
          }}
        />
      )}

      {bmConverterOpen && (
        <BmConverterModal
          activeProject={projects[0] || null}
          onImportConvertedProject={(proj) => {
            onImportProject(proj);
            setBmConverterOpen(false);
          }}
          onClose={() => setBmConverterOpen(false)}
        />
      )}

      <LegalModal
        open={legalDoc !== null}
        initialDoc={legalDoc ?? 'terms'}
        onClose={() => setLegalDoc(null)}
      />
      </div>
    </div>
  );
};

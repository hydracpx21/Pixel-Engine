import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  Copy,
  Download,
  Edit3,
  FolderKanban,
  FolderOpen,
  LogOut,
  Pencil,
  Play,
  Plus,
  Search,
  Settings,
  Sliders,
  Trash2,
  Upload,
  User,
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

interface MobileProjectManagerProps {
  projects: ProjectData[];
  currentUser?: EngineUser | null;
  lastActiveProjectId?: string | null;
  onLogout?: () => void;
  onOpenProject: (project: ProjectData) => void;
  onRunProject: (project: ProjectData) => void;
  onCreateProject: (project: ProjectData) => void;
  onUpdateProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (project: ProjectData) => void;
  onImportProject: (project: ProjectData) => void;
}

type MobileSection = 'projects' | 'library' | 'settings' | 'account';
type SortMode = 'updated' | 'name' | 'dimension';

const TEMPLATE_OPTIONS: {
  id: ProjectTemplateId;
  title: string;
  dimension: DimensionMode;
  desc: string;
}[] = [
  {
    id: 'terrain_sandbox',
    title: 'World 3D + Terrain',
    dimension: '3D',
    desc: 'Sculptable terrain, water, vegetation and C# player.',
  },
  {
    id: 'physics_platformer',
    title: '3D Physics Arena',
    dimension: '3D',
    desc: 'Rigid bodies, collisions and shadows.',
  },
  {
    id: 'game_2d',
    title: '2D Platformer',
    dimension: '2D',
    desc: 'Orthographic camera and 2D physics.',
  },
  {
    id: 'empty',
    title: 'Empty Base Scene',
    dimension: '3D',
    desc: 'Camera, directional light and base plane.',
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
    if (sameDay) return `Today, ${hm}`;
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
  onRunProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onDuplicateProject,
  onImportProject,
}) => {
  const [section, setSection] = useState<MobileSection>('projects');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => lastActiveProjectId || projects[0]?.id || null
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [bmConverterOpen, setBmConverterOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [settingsProjectId, setSettingsProjectId] = useState<string | null>(
    projects[0]?.id || null
  );

  const [settings] = useState<EngineGlobalSettings>(() => loadEngineSettings());
  const [newName, setNewName] = useState('New Project');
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

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? projects.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            (p.settings?.localPath || '').toLowerCase().includes(q)
        )
      : [...projects];

    list.sort((a, b) => {
      if (sortMode === 'name') return a.name.localeCompare(b.name, 'pt-BR');
      if (sortMode === 'dimension') return a.dimension.localeCompare(b.dimension);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return list;
  }, [projects, search, sortMode]);

  const selectedProject = useMemo(() => {
    if (!filteredProjects.length) return null;
    return (
      filteredProjects.find((p) => p.id === selectedProjectId) ||
      filteredProjects[0] ||
      null
    );
  }, [filteredProjects, selectedProjectId]);

  const selectedConfigProject = useMemo(
    () =>
      projects.find((p) => p.id === settingsProjectId) ||
      selectedProject ||
      projects[0] ||
      null,
    [projects, settingsProjectId, selectedProject]
  );

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectData;
        if (!parsed.id || !Array.isArray(parsed.scenes)) {
          throw new Error('Invalid .pixelproj.json file.');
        }
        const imported: ProjectData = {
          ...parsed,
          id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          updatedAt: new Date().toISOString(),
          settings: resolveProjectSettings(parsed),
        };
        onImportProject(imported);
        setSelectedProjectId(imported.id);
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : 'Failed to import project.'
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
    setSelectedProjectId(proj.id);
    setIsCreateOpen(false);
  };

  const handleCommitRename = () => {
    if (!renamingId || !selectedProject) {
      setRenamingId(null);
      return;
    }
    const clean = renameDraft.trim();
    if (clean && clean !== selectedProject.name) {
      onUpdateProject({
        ...selectedProject,
        name: clean,
        updatedAt: new Date().toISOString(),
      });
    }
    setRenamingId(null);
  };

  return (
    <div className="h-[100dvh] w-full bg-[#09090C] text-zinc-100 flex flex-col overflow-hidden pt-safe pb-safe select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.pixelproj.json"
        className="hidden"
        onChange={handleImportJsonFile}
      />

      {/* TOP BAR INSPIRED BY DESKTOP/MOBILE PROJECT MANAGER (NO GODOT NAME) */}
      <header className="h-11 px-2.5 bg-[#060608] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        {/* Left Brand */}
        <div className="flex items-center gap-2 shrink-0">
          <PixelLogoMark className="w-5 h-5 text-white shrink-0" />
          <span className="font-display text-xs font-bold tracking-wider text-white whitespace-nowrap">
            PIXEL ENGINE
          </span>
        </div>

        {/* Center Main Navigation */}
        <nav className="h-full flex items-stretch divide-x divide-white/8 border-x border-white/10 bg-[#050507] overflow-x-auto">
          <button
            type="button"
            onClick={() => setSection('projects')}
            className={`relative px-3 h-full flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all duration-200 active:scale-[0.97] ${
              section === 'projects'
                ? 'bg-[#131318] text-white font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {section === 'projects' && (
              <span aria-hidden="true" className="px-tab-indicator absolute left-0 right-0 bottom-0 h-[2px] bg-white" />
            )}
            <FolderKanban className="w-3.5 h-3.5" />
            <span>Projects</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('library')}
            className={`relative px-3 h-full flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all duration-200 active:scale-[0.97] ${
              section === 'library'
                ? 'bg-[#131318] text-white font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {section === 'library' && (
              <span aria-hidden="true" className="px-tab-indicator absolute left-0 right-0 bottom-0 h-[2px] bg-white" />
            )}
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Asset Library</span>
            <span className="xs:hidden sm:hidden">Recursos</span>
          </button>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {updateInfo && (
            <button
              type="button"
              onClick={() => openUpdateDownload(updateInfo.url)}
              title={`Update available: v${updateInfo.version}`}
              className="h-8 px-2.5 rounded-[3px] bg-white text-[#070709] border border-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all duration-200 active:scale-[0.97]"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Update</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSection(section === 'settings' ? 'projects' : 'settings')}
            className={`h-8 px-2.5 rounded-[3px] border text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all duration-200 active:scale-[0.97] ${
              section === 'settings'
                ? 'bg-white text-[#070709] border-white font-semibold'
                : 'bg-[#111116] border-white/12 text-zinc-200 hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setSection(section === 'account' ? 'projects' : 'account')}
            title={currentUser ? currentUser.name : 'Account'}
            className={`h-8 px-2.5 rounded-[3px] border text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all duration-200 active:scale-[0.97] ${
              section === 'account'
                ? 'bg-white text-[#070709] border-white font-semibold'
                : 'bg-[#111116] border-white/12 text-zinc-200 hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span className="hidden md:inline max-w-[90px] truncate">
              {currentUser?.name || 'Account'}
            </span>
          </button>
        </div>
      </header>

      {/* PROJECTS TAB */}
      {section === 'projects' && (
        <div key="mob_sec_projects" className="px-tab-enter flex-1 min-h-0 flex flex-col p-2.5 gap-2 overflow-hidden">
          {/* Action + Filter + Sort Bar */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="h-9 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="h-9 px-3 rounded-[3px] bg-[#14141A] border border-white/12 text-xs text-zinc-100 hover:border-white/30 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              title="Import Godot 4 project, .bm, ZIP or scene"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => setBmConverterOpen(true)}
              className="h-9 px-3 rounded-[3px] bg-[#14141A] border border-white/12 text-xs text-zinc-100 hover:border-white/30 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              title="Convert and export between .bm and Godot 4 (.godot)"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>.bm ↔ .godot</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3 rounded-[3px] bg-[#14141A] border border-white/12 text-xs text-zinc-100 hover:border-white/30 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>

            <div className="relative flex-1 min-w-[140px]">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter Projects"
                className="w-full h-9 pl-3 pr-8 rounded-[3px] bg-[#060608] border border-white/12 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              />
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] text-zinc-400 hidden sm:inline">
                Ordenar:
              </span>
              <PixelSelect
                value={sortMode}
                onChange={(val) => setSortMode(val as SortMode)}
                options={[
                  { value: 'updated', label: 'Last Modified' },
                  { value: 'name', label: 'Name (A-Z)' },
                  { value: 'dimension', label: 'Dimension (3D/2D)' },
                ]}
                menuMinWidth={165}
                className="h-9 px-2.5 rounded-[3px] bg-[#14141A]"
              />
            </div>
          </div>

          {importError && (
            <div className="px-3 py-2 rounded-[3px] bg-red-950/50 border border-red-500/35 text-xs text-red-200 flex items-center justify-between shrink-0">
              <span>{importError}</span>
              <button
                type="button"
                onClick={() => setImportError(null)}
                className="text-red-300 cursor-pointer"
              >
                Close
              </button>
            </div>
          )}

          {/* Main 2-Column Split: Project List Pane + Right Action Rail */}
          <div className="flex-1 min-h-0 flex flex-col sm:flex-row gap-2 overflow-hidden">
            {/* Project List Pane */}
            <div className="flex-1 min-h-0 bg-[#101014] border border-white/10 rounded-[4px] overflow-y-auto flex flex-col">
              {filteredProjects.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
                  <div className="max-w-md space-y-1">
                    <p className="text-sm font-semibold text-white">
                      {search
                        ? 'No projects found for this filter.'
                        : "You don't have any projects yet."}
                    </p>
                    <p className="text-xs text-zinc-400">
                      Start by creating a new project, importing an existing one, or choosing a template from the Asset Library.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCreateOpen(true)}
                      className="h-10 px-3.5 rounded-[3px] bg-[#1B1B22] hover:bg-white hover:text-[#070709] border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create New Project
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="h-10 px-3.5 rounded-[3px] bg-[#1B1B22] hover:bg-[#25252E] border border-white/15 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Import Existing Project
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('library')}
                      className="h-10 px-3.5 rounded-[3px] bg-[#1B1B22] hover:bg-[#25252E] border border-white/15 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Open Asset Library
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/8">
                  {filteredProjects.map((proj) => {
                    const isSelected = selectedProject?.id === proj.id;
                    const isRenaming = renamingId === proj.id;
                    return (
                      <div
                        key={proj.id}
                        onClick={() => {
                          setSelectedProjectId(proj.id);
                          if (confirmDeleteId && confirmDeleteId !== proj.id) {
                            setConfirmDeleteId(null);
                          }
                        }}
                        onDoubleClick={() => onOpenProject(proj)}
                        className={`px-3 py-2.5 flex items-center gap-3 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#191922] ring-1 ring-inset ring-white/25'
                            : 'hover:bg-[#14141B]'
                        }`}
                      >
                        <div className="relative w-16 h-11 rounded-[3px] overflow-hidden bg-[#070709] border border-white/12 shrink-0">
                          {resolveProjectSettings(proj).gameIcon ? (
                            <img
                              src={resolveProjectSettings(proj).gameIcon}
                              alt=""
                              className="absolute inset-0 w-full h-full object-contain p-1"
                            />
                          ) : (
                            <ProjectCardArtwork template={proj.template} />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          {isRenaming ? (
                            <div
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitRename();
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                className="h-7 px-2 rounded-[3px] bg-[#060608] border border-white/30 text-xs text-white flex-1 min-w-0 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={handleCommitRename}
                                className="h-7 px-2 rounded-[3px] bg-white text-[#070709] text-xs font-semibold cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="font-display text-sm font-semibold text-white truncate">
                                {proj.name}
                              </h3>
                              {isSelected && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenProject(proj);
                                  }}
                                  className="sm:hidden h-7 px-2.5 rounded-[3px] bg-white text-[#070709] text-[11px] font-semibold shrink-0 cursor-pointer"
                                >
                                  Open
                                </button>
                              )}
                            </div>
                          )}

                          <div className="text-[11px] font-mono-tabular text-zinc-400 truncate mt-0.5">
                            {proj.dimension} · {proj.settings?.localPath || 'PixelProjects'} ·{' '}
                            {formatProjectTime(proj.updatedAt)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Action Rail (Inspired by screenshot, responsive bottom bar on ultra-narrow portrait) */}
            <aside className="w-full sm:w-44 md:w-48 shrink-0 bg-[#0D0D11] border border-white/10 rounded-[4px] p-2 flex flex-row sm:flex-col gap-1.5 overflow-x-auto sm:overflow-y-auto">
              <button
                type="button"
                disabled={!selectedProject}
                onClick={() => selectedProject && onOpenProject(selectedProject)}
                className="h-9 px-3 rounded-[3px] bg-[#1B1B24] hover:bg-white hover:text-[#070709] disabled:opacity-40 disabled:pointer-events-none border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                disabled={!selectedProject}
                onClick={() => selectedProject && onRunProject(selectedProject)}
                className="h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-emerald-500 hover:text-[#050507] disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5 shrink-0" />
                <span>Run</span>
              </button>

              <button
                type="button"
                disabled={!selectedProject}
                onClick={() => {
                  if (!selectedProject) return;
                  setRenamingId(selectedProject.id);
                  setRenameDraft(selectedProject.name);
                }}
                className="h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-[#1E1E28] disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span>Rename</span>
              </button>

              <button
                type="button"
                disabled={!selectedProject}
                onClick={() => selectedProject && onDuplicateProject(selectedProject)}
                className="h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-[#1E1E28] disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Duplicate</span>
              </button>

              <button
                type="button"
                disabled={!selectedProject}
                onClick={() => {
                  if (!selectedProject) return;
                  setSettingsProjectId(selectedProject.id);
                  setSection('settings');
                }}
                className="h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-[#1E1E28] disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
              >
                <Sliders className="w-3.5 h-3.5 shrink-0" />
                <span>Configurar</span>
              </button>

              <button
                type="button"
                disabled={!selectedProject}
                onClick={() =>
                  selectedProject && downloadProjectJson(selectedProject)
                }
                className="h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-[#1E1E28] disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Backup JSON</span>
              </button>

              <div className="sm:mt-auto sm:pt-2 sm:border-t sm:border-white/10 flex shrink-0">
                {confirmDeleteId === selectedProject?.id && selectedProject ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteProject(selectedProject.id);
                      setConfirmDeleteId(null);
                    }}
                    className="w-full h-9 px-3 rounded-[3px] bg-red-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Confirm Delete</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!selectedProject}
                    onClick={() =>
                      selectedProject && setConfirmDeleteId(selectedProject.id)
                    }
                    className="w-full h-9 px-3 rounded-[3px] bg-[#14141A] hover:bg-red-950/60 hover:text-red-300 disabled:opacity-40 disabled:pointer-events-none border border-white/10 text-xs text-zinc-300 inline-flex items-center gap-2 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* ASSET / TEMPLATE LIBRARY TAB */}
      {section === 'library' && (
        <div key="mob_sec_library" className="px-tab-enter flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Asset & Model Library
              </h2>
              <p className="text-xs text-zinc-400">
                Create a new project from ready-made starter scenes or check the C# / Blueprints reference.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {TEMPLATE_OPTIONS.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-[4px] bg-[#0D0D12] border border-white/12 overflow-hidden flex flex-col"
              >
                <div className="h-24 w-full bg-[#060608] border-b border-white/10">
                  <ProjectCardArtwork template={tpl.id} />
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-white truncate">
                        {tpl.title}
                      </h3>
                      <span className="text-[11px] font-mono-tabular text-zinc-400">
                        {tpl.dimension}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">{tpl.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewTemplate(tpl.id);
                      setNewDimension(tpl.dimension);
                      setNewName(tpl.title);
                      setIsCreateOpen(true);
                    }}
                    className="w-full h-9 rounded-[3px] bg-white text-[#070709] text-xs font-semibold cursor-pointer"
                  >
                    Use Template
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-[4px] bg-[#0D0D12] border border-white/12 space-y-2 text-xs text-zinc-300">
              <div className="font-display font-semibold text-white">
                Touch Controls in the Editor
              </div>
              <div className="flex justify-between py-1 border-b border-white/8">
                <span>Orbit 3D Camera</span>
                <span className="text-white font-medium">Drag with 1 finger</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/8">
                <span>Zoom & Pan</span>
                <span className="text-white font-medium">Two-finger pinch</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/8">
                <span>Logic in Play Mode</span>
                <span className="text-white font-medium">Blueprints & Scripts C#/JS</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Side Panels</span>
                <span className="text-white font-medium">Minimize & Move Sides</span>
              </div>
            </div>

            <div className="p-3.5 rounded-[4px] bg-[#0D0D12] border border-white/12 space-y-2">
              <div className="text-xs font-semibold text-white">
                PlayerController.cs
              </div>
              <pre className="p-2.5 rounded-[3px] bg-[#060608] border border-white/10 font-mono-tabular text-[11px] text-zinc-300 overflow-x-auto">{`public class PlayerController : PixelBehaviour {
    public float speed = 7.5f;
    void Update(float dt) {
        float h = Input.GetAxis("Horizontal");
        float v = Input.GetAxis("Vertical");
        transform.Translate(h * speed * dt, 0f, -v * speed * dt);
    }
}`}</pre>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {section === 'settings' && (
        <div key="mob_sec_settings" className="px-tab-enter flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <h2 className="font-display text-sm font-bold text-white">
              Project Settings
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
                className="h-9 px-2.5 rounded-[3px] bg-[#0D0D12] max-w-[200px] min-w-[130px]"
              />
            )}
          </div>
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
            <div className="p-6 rounded-[4px] bg-[#0D0D12] border border-white/12 text-xs text-zinc-400">
              Create a project to configure physics, graphics and plugins.
            </div>
          )}
        </div>
      )}

      {/* ACCOUNT TAB */}
      {section === 'account' && (
        <div key="mob_sec_account" className="px-tab-enter flex-1 min-h-0 overflow-y-auto p-3.5">
          <div className="max-w-lg mx-auto space-y-3">
            <div className="p-4 rounded-[4px] bg-[#0D0D12] border border-white/12 flex items-center gap-3">
              <div className="w-10 h-10 rounded-[3px] bg-white text-[#070709] flex items-center justify-center shrink-0">
                <PixelLogoMark className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Pixel Engine Mobile
                </h2>
                <p className="text-xs text-zinc-400">
                  PBR 2D/3D engine, Blueprints, GLSL shaders and C#/JS in full screen on mobile.
                </p>
              </div>
            </div>

            {currentUser && (
              <div className="p-4 rounded-[4px] bg-[#0D0D12] border border-white/12 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {currentUser.name}
                    </div>
                    <div className="text-xs text-zinc-400">
                      {currentUser.email}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-zinc-300">
                    Session Saved
                  </span>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full h-10 rounded-[3px] border border-white/15 text-xs text-zinc-200 hover:bg-white/10 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                )}
              </div>
            )}

            <div className="p-4 rounded-[4px] bg-[#0D0D12] border border-white/12 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Legal</h3>
                <p className="text-xs text-zinc-400">
                  Terms of use and privacy policy.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLegalDoc('terms')}
                  className="h-9 rounded-[3px] border border-white/15 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Terms of Use
                </button>
                <button
                  type="button"
                  onClick={() => setLegalDoc('privacy')}
                  className="h-9 rounded-[3px] border border-white/15 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Privacy Policy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE PROJECT SHEET */}
      {isCreateOpen && (
        <div className="px-modal-backdrop fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="px-modal-enter w-full sm:max-w-lg max-h-[92dvh] bg-[#0C0C10] border-t sm:border border-white/15 rounded-t-2xl sm:rounded-[4px] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
              <h2 className="font-display text-sm font-bold text-white">
                Create New Project
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="w-9 h-9 rounded-[3px] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="p-4 flex flex-col gap-3 overflow-y-auto"
            >
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full h-10 px-3 rounded-[3px] bg-[#060608] border border-white/15 text-sm text-white"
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
                    className={`h-10 rounded-[3px] border text-xs font-semibold cursor-pointer ${
                      newDimension === dim
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-[#060608] text-zinc-300 border-white/15'
                    }`}
                  >
                    Mode {dim}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Local Folder
                </label>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full h-10 px-3 rounded-[3px] bg-[#060608] border border-white/15 text-xs font-mono-tabular text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Resolution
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
                      { value: 'Free', label: 'Free' },
                    ]}
                    className="w-full h-9 px-2.5 rounded-[3px]"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Frame Rate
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
                    className="w-full h-9 px-2.5 rounded-[3px] font-mono-tabular"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">
                    Gravity Y
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    value={newGravityY}
                    onChange={(e) => setNewGravityY(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-[3px] bg-[#060608] border border-white/15 text-xs text-white font-mono-tabular"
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
                      { value: 'gdscript', label: 'GDScript' },
                      { value: 'csharp', label: 'C#' },
                      { value: 'javascript', label: 'JS' },
                    ]}
                    className="w-full h-9 px-2.5 rounded-[3px]"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Base Scene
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
                      className={`p-2.5 rounded-[3px] border text-left cursor-pointer ${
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
                className="w-full h-11 rounded-[3px] bg-white text-[#070709] text-sm font-bold cursor-pointer mt-1"
              >
                Create e Edit
              </button>
            </form>
          </div>
        </div>
      )}

      {importModalOpen && (
        <GodotImportModal
          mode="project"
          onClose={() => setImportModalOpen(false)}
          onImportComplete={(res) => {
            if (res.project) {
              onImportProject(res.project);
              setSelectedProjectId(res.project.id);
            } else {
              const proj = buildNewProject({
                name: res.scenes[0]?.name || 'Imported Project',
                description: 'Project imported via res:// pipeline (lossless files)',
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
              setSelectedProjectId(merged.id);
            }
          }}
        />
      )}

      {bmConverterOpen && (
        <BmConverterModal
          activeProject={selectedProject}
          onImportConvertedProject={(proj) => {
            onImportProject(proj);
            setSelectedProjectId(proj.id);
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
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  FileCode2,
  FolderInput,
  FolderOpen,
  Gamepad2,
  Gauge,
  Globe,
  HardDrive,
  ImageIcon,
  Monitor,
  Package,
  Plus,
  Puzzle,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EnginePluginAsset,
  EnginePluginLanguage,
  ProjectData,
  ProjectInputBindings,
  ProjectSettings,
  ScriptLanguage,
} from '../types/engine';
import {
  createDefaultProjectSettings,
} from '../engine/templates';
import {
  downloadProjectJson,
  resolveProjectSettings,
} from '../engine/projectStorage';
import {
  pickLocalDirectory,
  readProjectFromFolderFiles,
  saveProjectToDirectoryHandle,
} from '../engine/localDirectory';
import {
  createPluginAsset,
  downloadPluginAsGodotZip,
  importGodotPluginsFromFiles,
  parseGodotPluginCfg,
  sanitizePluginSlug,
  serializeGodotPluginCfg,
} from '../engine/pluginSystem';
import { NativeExportModal } from './NativeExportModal';
import { PixelSelect } from './PixelSelect';

export type SettingsCategory =
  | 'general'
  | 'graphics'
  | 'physics'
  | 'input'
  | 'plugins'
  | 'build';

interface ProjectSettingsPanelProps {
  project: ProjectData;
  onUpdateProject: (updated: ProjectData) => void;
  onSaveProjectNow?: (project: ProjectData) => void;
  initialCategory?: SettingsCategory;
  hideExport?: boolean;
  onPluginLog?: (level: 'info' | 'warn' | 'error', msg: string) => void;
}

const INPUT_LABELS: { key: keyof ProjectInputBindings; label: string }[] = [
  { key: 'moveForward', label: 'Forward (Vertical Axis +)' },
  { key: 'moveBackward', label: 'Backward (Vertical Axis -)' },
  { key: 'moveLeft', label: 'Left (Horizontal Axis -)' },
  { key: 'moveRight', label: 'Right (Horizontal Axis +)' },
  { key: 'jump', label: 'Jump' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'interact', label: 'Interact' },
];

function readGameIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const raw = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

export const ProjectSettingsPanel: React.FC<ProjectSettingsPanelProps> = ({
  project,
  onUpdateProject,
  onSaveProjectNow,
  initialCategory,
  hideExport = false,
  onPluginLog,
}) => {
  const [category, setCategory] = useState<SettingsCategory>(
    initialCategory && !(hideExport && initialCategory === 'build')
      ? initialCategory
      : 'general'
  );
  const [listeningKey, setListeningKey] = useState<
    keyof ProjectInputBindings | null
  >(null);
  const [diskFeedback, setDiskFeedback] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const folderFallbackRef = useRef<HTMLInputElement>(null);
  const gameIconInputRef = useRef<HTMLInputElement>(null);

  // Godot 4 Plugins state
  const pluginFileInputRef = useRef<HTMLInputElement>(null);
  const pluginFolderInputRef = useRef<HTMLInputElement>(null);
  const [creatingPlugin, setCreatingPlugin] = useState(false);
  const [newPluginName, setNewPluginName] = useState('');
  const [newPluginSlug, setNewPluginSlug] = useState('');
  const [newPluginAuthor, setNewPluginAuthor] = useState('Studio');
  const [newPluginVersion, setNewPluginVersion] = useState('1.0.0');
  const [newPluginLang, setNewPluginLang] =
    useState<EnginePluginLanguage>('gdscript');
  const [newPluginScript, setNewPluginScript] = useState('plugin.gd');
  const [newPluginDesc, setNewPluginDesc] = useState(
    'Editor extension and custom tools (EditorPlugin).'
  );
  const [newPluginAutoEnable, setNewPluginAutoEnable] = useState(true);

  const [editingPluginId, setEditingPluginId] = useState<string | null>(null);
  const [editPluginTab, setEditPluginTab] = useState<'script' | 'cfg'>('script');
  const [editScriptDraft, setEditScriptDraft] = useState('');
  const [editCfgDraft, setEditCfgDraft] = useState('');

  useEffect(() => {
    if (initialCategory) {
      setCategory(initialCategory);
    }
  }, [initialCategory]);

  const settings = resolveProjectSettings(project);
  const plugins = project.plugins || [];

  const patchSettings = (patch: Partial<ProjectSettings>) => {
    onUpdateProject({
      ...project,
      settings: {
        ...settings,
        ...patch,
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSelectLocalFolder = async () => {
    setDiskFeedback(null);
    const res = await pickLocalDirectory(`proj_dir_${project.id}`);
    if (res) {
      patchSettings({ localPath: res.path });
      setDiskFeedback(
        `Linked local folder: "${res.path}" (direct write enabled).`
      );
      return;
    }
    // Fallback when running in sandboxed iframe where showDirectoryPicker is restricted
    folderFallbackRef.current?.click();
  };

  const handleFolderFallbackChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const { folderName } = await readProjectFromFolderFiles(files);
    patchSettings({ localPath: folderName });
    setDiskFeedback(
      `Location set to "${folderName}". Use Save to Location or .pixelproj.json to write the files.`
    );
    e.target.value = '';
  };

  const handleGameIconChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readGameIcon(file);
      patchSettings({ gameIcon: dataUrl });
    } catch {
      // Invalid image; keep the previous icon.
    }
    e.target.value = '';
  };

  const handleWriteToDiskNow = async () => {
    onSaveProjectNow?.(project);
    const res = await saveProjectToDirectoryHandle(
      `proj_dir_${project.id}`,
      project
    );
    if (res.ok && res.target === 'fs_api') {
      setDiskFeedback(
        `Project saved na pasta "${settings.localPath}" (${res.fileName}).`
      );
    } else if (res.ok && res.target === 'opfs') {
      setDiskFeedback(
        `Project synced to secure local storage (${settings.localPath}/${res.fileName}).`
      );
    } else {
      downloadProjectJson(project);
      setDiskFeedback('Downloaded .pixelproj.json file.');
    }
  };

  const handleCaptureKey = (
    bindingKey: keyof ProjectInputBindings,
    e: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    patchSettings({
      input: {
        ...settings.input,
        [bindingKey]: e.code,
      },
    });
    setListeningKey(null);
  };

  const updatePluginsList = (nextPlugins: EnginePluginAsset[]) => {
    onUpdateProject({
      ...project,
      plugins: nextPlugins,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleImportPluginFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const imported = await importGodotPluginsFromFiles(files);
      const merged = [...plugins];
      for (const item of imported) {
        const existingIdx = merged.findIndex((p) => p.slug === item.slug);
        if (existingIdx >= 0) {
          merged[existingIdx] = { ...item, id: merged[existingIdx].id };
        } else {
          merged.push(item);
        }
      }
      updatePluginsList(merged);
      const msg = `${imported.length} plugin(s) installed in res://addons/.`;
      setDiskFeedback(msg);
      onPluginLog?.('info', msg);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to import plugin.';
      setDiskFeedback(msg);
      onPluginLog?.('error', msg);
    }
  };

  const handleCreateNewPlugin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPluginName.trim() || 'My Plugin';
    const cleanSlug = sanitizePluginSlug(newPluginSlug || cleanName);
    const created = createPluginAsset({
      name: cleanName,
      slug: cleanSlug,
      author: newPluginAuthor,
      version: newPluginVersion,
      language: newPluginLang,
      scriptPath:
        newPluginScript.trim() ||
        (newPluginLang === 'javascript' ? 'plugin.js' : 'plugin.gd'),
      description: newPluginDesc,
      enabled: newPluginAutoEnable,
    });
    const next = [...plugins.filter((p) => p.slug !== created.slug), created];
    updatePluginsList(next);
    setCreatingPlugin(false);
    setNewPluginName('');
    setNewPluginSlug('');
    setEditingPluginId(created.id);
    setEditPluginTab('script');
    setEditScriptDraft(created.scriptCode);
    setEditCfgDraft(created.cfgSource);
    const msg = `Plugin "${created.name}" created at res://addons/${created.slug}/plugin.cfg.`;
    setDiskFeedback(msg);
    onPluginLog?.('info', msg);
  };

  const handleTogglePlugin = (pluginId: string) => {
    const next = plugins.map((p) =>
      p.id === pluginId ? { ...p, enabled: !p.enabled } : p
    );
    updatePluginsList(next);
    const target = next.find((p) => p.id === pluginId);
    if (target) {
      onPluginLog?.(
        'info',
        `Plugin "${target.name}" ${target.enabled ? 'ativado' : 'desativado'}.`
      );
    }
  };

  const handleStartEditPlugin = (plugin: EnginePluginAsset) => {
    setEditingPluginId(plugin.id);
    setEditPluginTab('script');
    setEditScriptDraft(plugin.scriptCode);
    setEditCfgDraft(plugin.cfgSource);
  };

  const handleSaveEditedPlugin = () => {
    if (!editingPluginId) return;
    const target = plugins.find((p) => p.id === editingPluginId);
    if (!target) return;

    const parsedCfg = parseGodotPluginCfg(editCfgDraft);
    const updatedCfg = editCfgDraft.trim()
      ? editCfgDraft
      : serializeGodotPluginCfg({
          name: parsedCfg.name || target.name,
          description: parsedCfg.description || target.description,
          author: parsedCfg.author || target.author,
          version: parsedCfg.version || target.version,
          scriptPath: parsedCfg.script || target.scriptPath,
        });

    const nextLanguage: EnginePluginLanguage = parsedCfg.script
      .toLowerCase()
      .endsWith('.js')
      ? 'javascript'
      : target.language;

    const next = plugins.map((p) =>
      p.id === editingPluginId
        ? {
            ...p,
            name: parsedCfg.name || p.name,
            description: parsedCfg.description,
            author: parsedCfg.author || p.author,
            version: parsedCfg.version || p.version,
            scriptPath: parsedCfg.script || p.scriptPath,
            language: nextLanguage,
            cfgSource: updatedCfg,
            scriptCode: editScriptDraft,
          }
        : p
    );
    updatePluginsList(next);
    const msg = `Code and plugin.cfg for "${parsedCfg.name || target.name}" saved.`;
    setDiskFeedback(msg);
    onPluginLog?.('info', msg);
  };

  const handleDeletePlugin = (plugin: EnginePluginAsset) => {
    updatePluginsList(plugins.filter((p) => p.id !== plugin.id));
    if (editingPluginId === plugin.id) setEditingPluginId(null);
    onPluginLog?.('info', `Plugin "${plugin.name}" removed from the project.`);
  };

  return (
    <div className="flex flex-col md:flex-row h-full min-h-[420px] bg-[#0B0B0E] border border-white/12 rounded-xl overflow-hidden text-xs">
      <input
        ref={folderFallbackRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={handleFolderFallbackChange}
      />
      <input
        ref={pluginFileInputRef}
        type="file"
        multiple
        accept=".zip,.cfg,.gd,.js,.mjs"
        className="hidden"
        onChange={(e) => {
          void handleImportPluginFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={pluginFolderInputRef}
        type="file"
        multiple
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          void handleImportPluginFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Category Navigation (Sidebar on PC, Compact Bar on Mobile) */}
      <aside className="w-full md:w-52 shrink-0 bg-[#070709] border-b md:border-b-0 md:border-r border-white/10 p-2 md:p-3 flex md:flex-col justify-between gap-2 overflow-x-auto">
        <div className="flex md:flex-col gap-1 items-center md:items-stretch">
          <div className="hidden md:block px-2.5 py-2 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider truncate">
            Project: {project.name}
          </div>
          {(
            [
              { id: 'general', label: 'General & Local', icon: HardDrive },
              { id: 'graphics', label: 'Graphics & Render', icon: Monitor },
              { id: 'physics', label: 'Physics & Time', icon: Gauge },
              { id: 'input', label: 'Controls (Input)', icon: Gamepad2 },
              { id: 'plugins', label: `Plugins (${plugins.length})`, icon: Puzzle },
              ...(hideExport
                ? []
                : [{ id: 'build', label: 'Build & Export', icon: FileCode2 } as const]),
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`h-8 md:h-9 px-2.5 md:px-3 rounded-lg flex items-center gap-2 transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#070709] font-semibold'
                    : 'text-zinc-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() =>
            patchSettings(
              createDefaultProjectSettings({ localPath: settings.localPath })
            )
          }
          className="hidden md:flex w-full h-8 px-3 rounded-lg bg-[#121216] border border-white/10 text-zinc-300 hover:text-white hover:border-white/30 items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Defaults
        </button>
      </aside>

      {/* Right Settings Content */}
      <div
        key={category}
        className="px-tab-enter flex-1 p-4 md:p-6 overflow-y-auto flex flex-col gap-5 bg-[#09090C]"
      >
        {diskFeedback && (
          <div className="px-3.5 py-2 rounded-lg bg-[#121218] border border-white/20 text-zinc-100 flex items-center justify-between gap-3">
            <span>{diskFeedback}</span>
            <button
              type="button"
              onClick={() => setDiskFeedback(null)}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {category === 'general' && (
          <div className="flex flex-col gap-4 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
              <Sliders className="w-4 h-4" />
              Project Identity and Location
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">Game Name</label>
                <input
                  type="text"
                  value={project.name}
                  onChange={(e) =>
                    onUpdateProject({
                      ...project,
                      name: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white focus:outline-none focus:border-white"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Version</label>
                <input
                  type="text"
                  value={settings.version}
                  onChange={(e) => patchSettings({ version: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white font-mono-tabular focus:outline-none focus:border-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">Game Icon / Logo</label>
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-[#060608] border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
                  {settings.gameIcon ? (
                    <img
                      src={settings.gameIcon}
                      alt="Game icon"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-zinc-600" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => gameIconInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Icon
                </button>
                {settings.gameIcon && (
                  <button
                    type="button"
                    onClick={() => patchSettings({ gameIcon: undefined })}
                    className="h-9 px-3 rounded-lg bg-[#14141A] border border-white/15 text-zinc-200 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
                <input
                  ref={gameIconInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={handleGameIconChange}
                />
              </div>
              <p className="text-[11px] text-zinc-500 mt-1.5">
                App icon used by exported games. PNG, JPG, WebP or SVG; 512×512 recommended.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">
                  Studio / Author
                </label>
                <input
                  type="text"
                  value={settings.companyName}
                  onChange={(e) =>
                    patchSettings({ companyName: e.target.value })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white focus:outline-none focus:border-white"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Default Script Language
                </label>
                <PixelSelect
                  value={settings.defaultScriptLanguage}
                  onChange={(val) =>
                    patchSettings({
                      defaultScriptLanguage: val as ScriptLanguage,
                    })
                  }
                  options={[
                    { value: 'csharp', label: 'C# (PixelBehaviour)' },
                    { value: 'javascript', label: 'JavaScript' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">
                Save Location (Project Folder)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={settings.localPath}
                  onChange={(e) => patchSettings({ localPath: e.target.value })}
                  placeholder="e.g. C:/MyGames/Project3D"
                  className="flex-1 h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white font-mono-tabular focus:outline-none focus:border-white"
                />
                <button
                  type="button"
                  onClick={handleSelectLocalFolder}
                  className="h-9 px-3.5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Select Location
                </button>
                <button
                  type="button"
                  onClick={handleWriteToDiskNow}
                  className="h-9 px-3 rounded-lg bg-[#14141A] border border-white/15 text-zinc-200 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Now
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-lg bg-[#0C0C10] border border-white/10 cursor-pointer">
              <div>
                <div className="font-medium text-white">
                  Automatic Auto-Save
                </div>
                <div className="text-[11px] text-zinc-400">
                  Automatically persists scene changes and scripts to the configured location.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSave}
                onChange={(e) => patchSettings({ autoSave: e.target.checked })}
                className="accent-white w-4 h-4"
              />
            </label>
          </div>
        )}

        {category === 'graphics' && (
          <div className="flex flex-col gap-4 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
              <Monitor className="w-4 h-4" />
              Graphics Pipeline & GPU Renderer
            </div>

            <div>
              <label className="block text-zinc-400 mb-1.5">
                Rendering Method (PBR/HDR Architecture)
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    {
                      id: 'forward_plus',
                      title: 'Forward+ HDR',
                      desc: 'Clustered Lights, GTAO (SSAO), Bloom HDR and IBL.',
                    },
                    {
                      id: 'mobile',
                      title: 'Mobile PBR',
                      desc: 'Lightweight HDR with Bloom and up to 16 dynamic lights.',
                    },
                    {
                      id: 'compatibility',
                      title: 'Compatibility GL2',
                      desc: 'Direct low-latency WebGL2 rendering.',
                    },
                  ] as const
                ).map((rm) => {
                  const active = settings.renderMethod === rm.id;
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      onClick={() => patchSettings({ renderMethod: rm.id })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-[#060608] text-zinc-300 border-white/15 hover:border-white/35'
                      }`}
                    >
                      <div className="font-semibold text-xs">{rm.title}</div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          active ? 'text-zinc-700' : 'text-zinc-500'
                        }`}
                      >
                        {rm.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">
                  Target Resolution (Game View)
                </label>
                <PixelSelect
                  value={settings.targetResolution}
                  onChange={(val) =>
                    patchSettings({
                      targetResolution: val as ProjectSettings['targetResolution'],
                    })
                  }
                  options={[
                    { value: '1080p', label: '1920 × 1080 (Full HD)' },
                    { value: '720p', label: '1280 × 720 (HD)' },
                    { value: '1440p', label: '2560 × 1440 (QHD)' },
                    { value: 'Free', label: 'Free (Responsive Viewport)' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Frame Rate Target (FPS)
                </label>
                <PixelSelect
                  value={String(settings.targetFps)}
                  onChange={(val) =>
                    patchSettings({
                      targetFps: Number(val) as 30 | 60 | 120,
                    })
                  }
                  options={[
                    { value: '30', label: '30 FPS (Economia)' },
                    { value: '60', label: '60 FPS (Default)' },
                    { value: '120', label: '120 FPS (Alta Taxa)' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg font-mono-tabular"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-zinc-400 mb-1">
                  Shadow Resolution
                </label>
                <PixelSelect
                  value={String(settings.shadowMapSize)}
                  onChange={(val) =>
                    patchSettings({
                      shadowMapSize: Number(val) as 512 | 1024 | 2048,
                    })
                  }
                  options={[
                    { value: '512', label: '512 × 512 (Baixa)' },
                    { value: '1024', label: '1024 × 1024 (Medium)' },
                    { value: '2048', label: '2048 × 2048 (Alta)' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Pixel Scale (DPR)
                </label>
                <PixelSelect
                  value={String(settings.pixelRatio)}
                  onChange={(val) =>
                    patchSettings({
                      pixelRatio: Number(val) as 1 | 1.5 | 2,
                    })
                  }
                  options={[
                    { value: '1', label: '1.0× (Performance)' },
                    { value: '1.5', label: '1.5× (Balanced)' },
                    { value: '2', label: '2.0× (Retina / Ultra)' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Tone Mapping</label>
                <PixelSelect
                  value={settings.toneMapping}
                  onChange={(val) =>
                    patchSettings({
                      toneMapping: val as ProjectSettings['toneMapping'],
                    })
                  }
                  options={[
                    { value: 'agx', label: 'AgX (Filmic PBR)' },
                    { value: 'aces', label: 'ACES Filmic' },
                    { value: 'neutral', label: 'Neutral PBR' },
                    { value: 'linear', label: 'Linear' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#0C0C10] border border-white/10 flex flex-col gap-2">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-white">SSAO / GTAO (Forward+)</span>
                  <input
                    type="checkbox"
                    checked={settings.ssaoEnabled}
                    onChange={(e) =>
                      patchSettings({ ssaoEnabled: e.target.checked })
                    }
                    className="accent-white w-4 h-4"
                  />
                </label>
                {settings.ssaoEnabled && (
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-400 mb-0.5">
                      <span>AO Intensity</span>
                      <span className="font-mono-tabular">
                        {settings.ssaoIntensity.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={2}
                      step={0.05}
                      value={settings.ssaoIntensity}
                      onChange={(e) =>
                        patchSettings({ ssaoIntensity: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#0C0C10] border border-white/10 flex flex-col gap-2">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-white">HDR Bloom (Glow)</span>
                  <input
                    type="checkbox"
                    checked={settings.bloomEnabled}
                    onChange={(e) =>
                      patchSettings({ bloomEnabled: e.target.checked })
                    }
                    className="accent-white w-4 h-4"
                  />
                </label>
                {settings.bloomEnabled && (
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-400 mb-0.5">
                      <span>Bloom Strength</span>
                      <span className="font-mono-tabular">
                        {settings.bloomIntensity.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1.5}
                      step={0.05}
                      value={settings.bloomIntensity}
                      onChange={(e) =>
                        patchSettings({ bloomIntensity: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                )}
              </div>
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-lg bg-[#0C0C10] border border-white/10 cursor-pointer">
              <div>
                <div className="font-medium text-white">Antialiasing (MSAA)</div>
                <div className="text-[11px] text-zinc-400">
                  Smooths jagged edges in the HDR Forward+ render target and native targets.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.antialias}
                onChange={(e) => patchSettings({ antialias: e.target.checked })}
                className="accent-white w-4 h-4"
              />
            </label>
          </div>
        )}

        {category === 'physics' && (
          <div className="flex flex-col gap-4 max-w-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
                <Globe className="w-4 h-4" />
                Gravity and Physics Simulation
              </div>
              <div className="flex items-center gap-1.5">
                {[
                  { label: 'Arcade (-19.6)', y: -19.6 },
                  { label: 'Earth (-9.81)', y: -9.81 },
                  { label: 'Moon (-3.2)', y: -3.2 },
                  { label: 'Zero-G (0)', y: 0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      patchSettings({
                        gravity: { x: 0, y: preset.y, z: 0 },
                      })
                    }
                    className="px-2.5 py-1 rounded bg-[#141419] border border-white/12 text-[11px] text-zinc-200 hover:bg-white hover:text-[#070709] cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-zinc-400 mb-1.5">
                Global Gravity Vector (m/s²)
              </label>
              <div className="grid grid-cols-3 gap-3">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <div
                    key={axis}
                    className="flex items-center bg-[#060608] border border-white/15 rounded-lg px-3 h-9"
                  >
                    <span className="text-zinc-400 font-mono-tabular uppercase mr-2">
                      {axis}
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      value={settings.gravity[axis]}
                      onChange={(e) =>
                        patchSettings({
                          gravity: {
                            ...settings.gravity,
                            [axis]: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full bg-transparent text-white font-mono-tabular focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <div className="flex justify-between text-zinc-400 mb-1">
                  <span>Time Scale (TimeScale)</span>
                  <span className="font-mono-tabular text-white">
                    {settings.timeScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.05}
                  value={settings.timeScale}
                  onChange={(e) =>
                    patchSettings({ timeScale: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Collision Substeps
                </label>
                <PixelSelect
                  value={String(settings.physicsSubsteps)}
                  onChange={(val) =>
                    patchSettings({ physicsSubsteps: Number(val) })
                  }
                  options={[
                    { value: '1', label: '1× (Default)' },
                    { value: '2', label: '2× (Preciso)' },
                    { value: '4', label: '4× (High Precision)' },
                  ]}
                  className="w-full h-9 px-3 rounded-lg font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">
                  Fixed TimeStep (s)
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.004"
                  max="0.05"
                  value={settings.fixedTimeStep}
                  onChange={(e) =>
                    patchSettings({ fixedTimeStep: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#060608] border border-white/15 text-white font-mono-tabular"
                />
              </div>
            </div>
          </div>
        )}

        {category === 'input' && (
          <div className="flex flex-col gap-3 max-w-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
                <Gamepad2 className="w-4 h-4" />
                Controls Mapping (Input Manager)
              </div>
              <span className="text-[11px] text-zinc-400">
                Click a key and press the new desired key
              </span>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#0C0C10] divide-y divide-white/8">
              {INPUT_LABELS.map((item) => {
                const isListening = listeningKey === item.key;
                return (
                  <div
                    key={item.key}
                    className="px-4 py-2.5 flex items-center justify-between"
                  >
                    <span className="text-zinc-200">{item.label}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setListeningKey(isListening ? null : item.key)
                      }
                      onKeyDown={(e) => {
                        if (isListening) handleCaptureKey(item.key, e);
                      }}
                      className={`min-w-[110px] h-8 px-3 rounded-md font-mono-tabular text-xs border transition-colors cursor-pointer ${
                        isListening
                          ? 'bg-white text-[#070709] border-white font-semibold'
                          : 'bg-[#060608] text-zinc-200 border-white/15 hover:border-white/40'
                      }`}
                    >
                      {isListening
                        ? 'Press key...'
                        : settings.input[item.key]}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {category === 'plugins' && (
          <div className="flex flex-col gap-4 max-w-3xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
                  <Puzzle className="w-4 h-4" />
                  Installed Plugins (Addons)
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Virtual directory <span className="font-mono-tabular text-zinc-300">res://addons/</span> · Compatible with <span className="font-mono-tabular text-zinc-300">plugin.cfg</span> and <span className="font-mono-tabular text-zinc-300">EditorPlugin</span> (.gd / .js).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => pluginFileInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-[#141419] border border-white/15 text-zinc-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import (.zip / .cfg / .gd)
                </button>
                <button
                  type="button"
                  onClick={() => pluginFolderInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-[#141419] border border-white/15 text-zinc-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  addons/ folder
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingPlugin((v) => !v)}
                  className="h-8 px-3.5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create New Plugin
                </button>
              </div>
            </div>

            {creatingPlugin && (
              <form
                onSubmit={handleCreateNewPlugin}
                className="p-4 rounded-xl bg-[#0C0C10] border border-white/20 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-semibold text-white text-xs">
                    Create New Plugin (EditorPlugin Structure)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreatingPlugin(false)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-zinc-400 mb-1">
                      Plugin Name
                    </label>
                    <input
                      type="text"
                      required
                      value={newPluginName}
                      onChange={(e) => {
                        setNewPluginName(e.target.value);
                        if (!newPluginSlug) {
                          // keep live preview via placeholder
                        }
                      }}
                      placeholder="e.g. Road Generator"
                      className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white focus:outline-none focus:border-white"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-400 mb-1">
                      Subfolder (res://addons/...)
                    </label>
                    <input
                      type="text"
                      value={newPluginSlug}
                      onChange={(e) => setNewPluginSlug(e.target.value)}
                      placeholder={sanitizePluginSlug(newPluginName || 'meu_plugin')}
                      className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white font-mono-tabular focus:outline-none focus:border-white"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-400 mb-1">Autor</label>
                    <input
                      type="text"
                      value={newPluginAuthor}
                      onChange={(e) => setNewPluginAuthor(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white focus:outline-none focus:border-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-zinc-400 mb-1">Version</label>
                      <input
                        type="text"
                        value={newPluginVersion}
                        onChange={(e) => setNewPluginVersion(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white font-mono-tabular focus:outline-none focus:border-white"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Linguagem</label>
                      <PixelSelect
                        value={newPluginLang}
                        onChange={(val) => {
                          const lang = val as EnginePluginLanguage;
                          setNewPluginLang(lang);
                          setNewPluginScript(
                            lang === 'javascript' ? 'plugin.js' : 'plugin.gd'
                          );
                        }}
                        options={[
                          { value: 'gdscript', label: 'GDScript (.gd)' },
                          { value: 'javascript', label: 'JavaScript (.js)' },
                        ]}
                        className="w-full h-8 px-2 rounded-md"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-400 mb-1">
                      Script Name (EditorPlugin)
                    </label>
                    <input
                      type="text"
                      value={newPluginScript}
                      onChange={(e) => setNewPluginScript(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white font-mono-tabular focus:outline-none focus:border-white"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-400 mb-1">Description</label>
                    <input
                      type="text"
                      value={newPluginDesc}
                      onChange={(e) => setNewPluginDesc(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-md bg-[#060608] border border-white/15 text-white focus:outline-none focus:border-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newPluginAutoEnable}
                      onChange={(e) => setNewPluginAutoEnable(e.target.checked)}
                      className="accent-white w-4 h-4"
                    />
                    Enable plugin immediately after creating
                  </label>
                  <button
                    type="submit"
                    className="h-8 px-4 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Create & Install
                  </button>
                </div>
              </form>
            )}

            {plugins.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#0C0C10] border border-dashed border-white/15 text-center flex flex-col items-center gap-2">
                <Puzzle className="w-6 h-6 text-zinc-500" />
                <div className="text-zinc-200 font-medium">
                  No plugin installed in res://addons/
                </div>
                <div className="text-[11px] text-zinc-400 max-w-md">
                  Import an addon .zip package (containing plugin.cfg and an EditorPlugin script), select an addons/ folder, or create a new plugin directly here.
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-white/12 bg-[#0C0C10] overflow-hidden">
                <div className="grid grid-cols-[1fr_72px_90px_76px_112px] gap-2 px-3.5 py-2 bg-[#070709] border-b border-white/10 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <span>Plugin / Path</span>
                  <span>Version</span>
                  <span>Autor</span>
                  <span>Status</span>
                  <span className="text-right">Actions</span>
                </div>
                <div className="divide-y divide-white/8">
                  {plugins.map((plg) => (
                    <div
                      key={plg.id}
                      className="grid grid-cols-[1fr_72px_90px_76px_112px] gap-2 px-3.5 py-2.5 items-center hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white truncate">
                            {plg.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white/8 text-[10px] font-mono-tabular text-zinc-300 shrink-0">
                            {plg.language === 'gdscript' ? 'GDScript' : 'JS'}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {plg.description || 'No description'}
                        </div>
                        <div className="text-[10px] text-zinc-500 font-mono-tabular truncate">
                          res://addons/{plg.slug}/plugin.cfg · {plg.scriptPath}
                        </div>
                      </div>

                      <div className="font-mono-tabular text-zinc-300 truncate">
                        {plg.version}
                      </div>

                      <div className="text-zinc-300 truncate">{plg.author}</div>

                      <div>
                        <button
                          type="button"
                          onClick={() => handleTogglePlugin(plg.id)}
                          className={`h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                            plg.enabled
                              ? 'bg-white text-[#070709] border-white font-semibold'
                              : 'bg-[#060608] text-zinc-400 border-white/15 hover:text-white'
                          }`}
                        >
                          {plg.enabled ? 'Active' : 'Inactive'}
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="Edit script and plugin.cfg"
                          onClick={() => handleStartEditPlugin(plg)}
                          className={`w-7 h-7 rounded-md border flex items-center justify-center cursor-pointer ${
                            editingPluginId === plg.id
                              ? 'bg-white text-[#070709] border-white'
                              : 'bg-[#121216] border-white/12 text-zinc-300 hover:text-white'
                          }`}
                        >
                          <Code2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Export as Plugin ZIP"
                          onClick={() => void downloadPluginAsGodotZip(plg)}
                          className="w-7 h-7 rounded-md bg-[#121216] border border-white/12 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Remove plugin"
                          onClick={() => handleDeletePlugin(plg)}
                          className="w-7 h-7 rounded-md bg-[#121216] border border-white/12 text-zinc-400 hover:text-red-400 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {editingPluginId &&
              (() => {
                const activePlg = plugins.find((p) => p.id === editingPluginId);
                if (!activePlg) return null;
                return (
                  <div className="rounded-xl border border-white/20 bg-[#070709] overflow-hidden flex flex-col">
                    <div className="px-3.5 py-2 border-b border-white/10 bg-[#0D0D12] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          Editando: {activePlg.name}
                        </span>
                        <div className="flex items-center gap-1 bg-[#060608] p-0.5 rounded-md border border-white/10">
                          <button
                            type="button"
                            onClick={() => setEditPluginTab('script')}
                            className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                              editPluginTab === 'script'
                                ? 'bg-white text-[#070709] font-semibold'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {activePlg.scriptPath}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditPluginTab('cfg')}
                            className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                              editPluginTab === 'cfg'
                                ? 'bg-white text-[#070709] font-semibold'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            plugin.cfg
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingPluginId(null)}
                          className="h-7 px-2.5 rounded-md border border-white/12 text-zinc-300 hover:text-white cursor-pointer"
                        >
                          Close Editor
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveEditedPlugin}
                          className="h-7 px-3 rounded-md bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          Save & Reload
                        </button>
                      </div>
                    </div>

                    <textarea
                      value={
                        editPluginTab === 'script'
                          ? editScriptDraft
                          : editCfgDraft
                      }
                      onChange={(e) =>
                        editPluginTab === 'script'
                          ? setEditScriptDraft(e.target.value)
                          : setEditCfgDraft(e.target.value)
                      }
                      spellCheck={false}
                      rows={10}
                      className="w-full p-3 bg-[#050507] text-zinc-100 font-mono-tabular text-[11px] leading-relaxed focus:outline-none resize-y"
                    />
                  </div>
                );
              })()}
          </div>
        )}

        {category === 'build' && (
          <div className="flex flex-col gap-4 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-display font-semibold text-white">
              <Package className="w-4 h-4" />
              Native Export (Android, iOS, Windows, Linux, macOS)
            </div>

            <div className="p-3.5 rounded-lg bg-[#0C0C10] border border-white/10 text-xs text-zinc-300 leading-relaxed">
              Package complete projects with transpiled C# scripts, scenes, skeletons, 3D models and world chunks exclusively for native platforms (Android, iOS, Windows, Linux and macOS) with Vulkan, Metal and Direct3D 12.
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-lg bg-[#0C0C10] border border-white/10 cursor-pointer">
              <div>
                <div className="font-medium text-white">
                  Show Info HUD in Native Build
                </div>
                <div className="text-[11px] text-zinc-400">
                  Includes an optional overlay with game name, version and controls in the executable.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showHudInBuild}
                onChange={(e) =>
                  patchSettings({ showHudInBuild: e.target.checked })
                }
                className="accent-white w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between p-3.5 rounded-lg bg-[#0C0C10] border border-white/10 cursor-pointer">
              <div>
                <div className="font-medium text-white">
                  Start in Native Fullscreen
                </div>
                <div className="text-[11px] text-zinc-400">
                  Sets exclusive fullscreen mode for desktop and immersive mode for mobile.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.fullscreenOnStart}
                onChange={(e) =>
                  patchSettings({ fullscreenOnStart: e.target.checked })
                }
                className="accent-white w-4 h-4"
              />
            </label>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => downloadProjectJson(project)}
                className="h-9 px-4 rounded-lg bg-[#141419] border border-white/15 text-zinc-200 hover:text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download .pixelproj.json
              </button>
              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="h-9 px-5 rounded-lg bg-white text-[#070709] font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                Configure & Export Native
              </button>
            </div>
          </div>
        )}
      </div>

      {exportModalOpen && (
        <NativeExportModal
          project={project}
          onUpdateProject={onUpdateProject}
          onClose={() => setExportModalOpen(false)}
          onExportSuccess={(msg) => setDiskFeedback(msg)}
        />
      )}
    </div>
  );
};

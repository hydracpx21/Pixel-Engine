import { ProjectData, ProjectSettings } from '../types/engine';
import { createDefaultNativeExportPresets } from './nativeExporter';
import { createDefaultHumanoidClips } from './skeletalAnimation';
import { createDefaultProjectSettings } from './templates';
import { saveProjectToDirectoryHandle } from './localDirectory';

const STORAGE_KEY = 'pixel_engine_user_projects_v2';
const SETTINGS_KEY = 'pixel_engine_settings_v1';
const PERSIST_DB_NAME = 'pixel_engine_persistence_v1';
const PROJECTS_STORE = 'projects';

export interface EngineGlobalSettings {
  defaultDimension: '3D' | '2D';
  defaultLanguage: 'csharp' | 'javascript';
  autoSave: boolean;
  targetFps: 30 | 60 | 120;
  defaultShadows: boolean;
  defaultLocationPath: string;
}

export const DEFAULT_ENGINE_SETTINGS: EngineGlobalSettings = {
  defaultDimension: '3D',
  defaultLanguage: 'csharp',
  autoSave: true,
  targetFps: 60,
  defaultShadows: true,
  defaultLocationPath: 'PixelProjects',
};

function openProjectsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PERSIST_DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv_store')) {
        db.createObjectStore('kv_store');
      }
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function syncProjectsToIndexedDb(projects: ProjectData[]): Promise<void> {
  try {
    const db = await openProjectsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = tx.objectStore(PROJECTS_STORE);
      store.clear();
      for (const proj of projects) {
        store.put(proj);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IDB unavailable
  }
}

export async function hydrateProjectsFromIndexedDb(): Promise<ProjectData[] | null> {
  try {
    const db = await openProjectsDb();
    const idbList = await new Promise<ProjectData[]>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(PROJECTS_STORE).getAll();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? (req.result as ProjectData[]) : []);
      req.onerror = () => reject(req.error);
    });
    if (idbList.length === 0) return null;

    const localList = loadAllProjects();
    const mergedMap = new Map<string, ProjectData>();
    for (const p of localList) mergedMap.set(p.id, p);
    for (const p of idbList) {
      const existing = mergedMap.get(p.id);
      if (
        !existing ||
        new Date(p.updatedAt).getTime() > new Date(existing.updatedAt).getTime()
      ) {
        mergedMap.set(p.id, {
          ...p,
          animations:
            p.animations && p.animations.length > 0
              ? p.animations
              : createDefaultHumanoidClips(),
          settings: resolveProjectSettings(p),
        });
      }
    }
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // If localStorage is tight because of large models/textures, IDB remains canonical
    }
    return merged;
  } catch {
    return null;
  }
}

export function resolveProjectSettings(project?: ProjectData | null): ProjectSettings {
  const base = createDefaultProjectSettings({
    localPath: project
      ? `PixelProjects/${project.name.replace(/\s+/g, '_')}`
      : 'PixelProjects',
  });
  const appName = project?.name || 'MyGame';
  const company = project?.settings?.companyName || base.companyName;
  const ver = project?.settings?.version || base.version;
  const defaultPresets = createDefaultNativeExportPresets(appName, company, ver);

  if (!project?.settings) {
    return {
      ...base,
      exportPresets: defaultPresets,
    };
  }
  return {
    ...base,
    ...project.settings,
    targetResolution:
      (project.settings.targetResolution as string) === 'Livre'
        ? 'Free'
        : project.settings.targetResolution,
    gravity: {
      ...base.gravity,
      ...(project.settings.gravity || {}),
    },
    input: {
      ...base.input,
      ...(project.settings.input || {}),
    },
    exportPresets: {
      android: { ...defaultPresets.android, ...(project.settings.exportPresets?.android || {}) },
      ios: { ...defaultPresets.ios, ...(project.settings.exportPresets?.ios || {}) },
      windows: { ...defaultPresets.windows, ...(project.settings.exportPresets?.windows || {}) },
      linux: { ...defaultPresets.linux, ...(project.settings.exportPresets?.linux || {}) },
      macos: { ...defaultPresets.macos, ...(project.settings.exportPresets?.macos || {}) },
    },
  };
}

export function loadEngineSettings(): EngineGlobalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_ENGINE_SETTINGS;
    return { ...DEFAULT_ENGINE_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ENGINE_SETTINGS;
  }
}

export function saveEngineSettings(settings: EngineGlobalSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to save settings', err);
  }
}

export function loadAllProjects(): ProjectData[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ProjectData[];
    return Array.isArray(parsed)
      ? parsed.map((p) => ({
          ...p,
          animations:
            p.animations && p.animations.length > 0
              ? p.animations
              : createDefaultHumanoidClips(),
          settings: resolveProjectSettings(p),
        }))
      : [];
  } catch {
    return [];
  }
}

export function saveAllProjects(projects: ProjectData[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch (err) {
    console.warn('localStorage quota reached, persisting full projects in IndexedDB', err);
  }
  void syncProjectsToIndexedDb(projects);
}

export function saveProject(
  project: ProjectData,
  existingProjects?: ProjectData[]
): ProjectData[] {
  const projects = existingProjects ? [...existingProjects] : loadAllProjects();
  const updated: ProjectData = {
    ...project,
    settings: resolveProjectSettings(project),
    updatedAt: new Date().toISOString(),
  };
  const idx = projects.findIndex((p) => p.id === project.id);
  if (idx >= 0) {
    projects[idx] = updated;
  } else {
    projects.unshift(updated);
  }
  saveAllProjects(projects);
  void saveProjectToDirectoryHandle(`proj_dir_${updated.id}`, updated);
  return projects;
}

export function deleteProjectById(
  id: string,
  existingProjects?: ProjectData[]
): ProjectData[] {
  const base = existingProjects ?? loadAllProjects();
  const projects = base.filter((p) => p.id !== id);
  saveAllProjects(projects);
  return projects;
}

export function duplicateProject(
  project: ProjectData,
  existingProjects?: ProjectData[]
): ProjectData[] {
  const now = new Date().toISOString();
  const copy: ProjectData = {
    ...JSON.parse(JSON.stringify(project)),
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: `${project.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  copy.settings = resolveProjectSettings(copy);
  const base = existingProjects ?? loadAllProjects();
  const projects = [copy, ...base];
  saveAllProjects(projects);
  return projects;
}

export function downloadProjectJson(project: ProjectData): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pixelproj.json`;
  a.click();
  URL.revokeObjectURL(url);
}

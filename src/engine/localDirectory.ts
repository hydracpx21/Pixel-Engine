import { ProjectData } from '../types/engine';

const DB_NAME = 'pixel_engine_fs_handles_v1';
const STORE_NAME = 'directories';
const WORKSPACE_DEFAULT_KEY = 'workspace_default_location';

export interface SelectedLocationResult {
  path: string;
  mode: 'fs_api' | 'opfs' | 'virtual';
  handleStored: boolean;
  importedProject?: ProjectData;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeDirectoryHandle(
  key: string,
  handle: FileSystemDirectoryHandle
): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Could not persist directory handle in IndexedDB', err);
  }
}

export async function getDirectoryHandle(
  key: string
): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandlesDb();
    return await new Promise<FileSystemDirectoryHandle | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () =>
          resolve((req.result as FileSystemDirectoryHandle) || null);
        req.onerror = () => reject(req.error);
      }
    );
  } catch {
    return null;
  }
}

export function getSavedDefaultWorkspacePath(): string {
  try {
    return (
      localStorage.getItem(WORKSPACE_DEFAULT_KEY) || 'PixelProjects'
    );
  } catch {
    return 'PixelProjects';
  }
}

export function setSavedDefaultWorkspacePath(path: string): void {
  try {
    localStorage.setItem(WORKSPACE_DEFAULT_KEY, path.trim() || 'PixelProjects');
  } catch {
    // ignore storage failures
  }
}

export function sanitizeFolderName(name: string): string {
  return (
    name
      .trim()
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/\s+/g, '_') || 'PixelGame'
  );
}

export async function pickLocalDirectory(
  storageKey: string
): Promise<SelectedLocationResult | null> {
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker({
        id: 'pixel_engine_projects',
        mode: 'readwrite',
      });
      await storeDirectoryHandle(storageKey, handle);
      return {
        path: handle.name,
        mode: 'fs_api',
        handleStored: true,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      // Fall through to OPFS / webkitdirectory when sandboxed iframe restricts showDirectoryPicker
    }
  }

  return null;
}

export async function saveProjectToDirectoryHandle(
  storageKey: string,
  project: ProjectData
): Promise<{ ok: boolean; target: 'fs_api' | 'opfs' | 'none'; fileName: string }> {
  const slug = sanitizeFolderName(project.name).toLowerCase();
  const jsonFileName = `${slug}.pixelproj.json`;
  const jsonText = JSON.stringify(project, null, 2);

  const writeOrganizedFiles = async (projSubdir: FileSystemDirectoryHandle) => {
    const fileHandle = await projSubdir.getFileHandle(jsonFileName, {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(jsonText);
    await writable.close();

    // Organize res://scenes and res://world/chunks on disk
    const resDir = await projSubdir.getDirectoryHandle('res', { create: true });
    const scenesDir = await resDir.getDirectoryHandle('scenes', { create: true });
    for (const sc of project.scenes) {
      const sfh = await scenesDir.getFileHandle(
        `${sanitizeFolderName(sc.name)}.tscn.json`,
        { create: true }
      );
      const sw = await sfh.createWritable();
      await sw.write(JSON.stringify(sc, null, 2));
      await sw.close();

      for (const obj of sc.objects) {
        if (obj.terrain?.worldPartition?.enabled) {
          const worldDir = await resDir.getDirectoryHandle('world', { create: true });
          const chunksDir = await worldDir.getDirectoryHandle('chunks', { create: true });
          for (const [key, heightDeltas] of Object.entries(obj.terrain.worldPartition.chunks)) {
            const cfh = await chunksDir.getFileHandle(`chunk_${key}.json`, { create: true });
            const cw = await cfh.createWritable();
            await cw.write(JSON.stringify({ key, heightDeltas }));
            await cw.close();
          }
        }
      }
    }
  };

  // 1. Try linked native FileSystemDirectoryHandle
  try {
    const handle =
      (await getDirectoryHandle(storageKey)) ||
      (await getDirectoryHandle('workspace_root'));

    if (handle) {
      const perm = await (
        handle as FileSystemDirectoryHandle & {
          queryPermission?: (opts: { mode: string }) => Promise<string>;
          requestPermission?: (opts: { mode: string }) => Promise<string>;
        }
      ).queryPermission?.({ mode: 'readwrite' });

      if (perm === 'granted') {
        const projSubdir = await handle.getDirectoryHandle(
          sanitizeFolderName(project.name),
          { create: true }
        );
        await writeOrganizedFiles(projSubdir);
        return { ok: true, target: 'fs_api', fileName: jsonFileName };
      }
    }
  } catch (err) {
    console.warn('FS API directory write fallback to OPFS:', err);
  }

  // 2. Fallback to browser Origin Private File System (OPFS) so real virtual project files always persist on local origin storage
  try {
    if (navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      const projDir = await root.getDirectoryHandle(
        sanitizeFolderName(project.name),
        { create: true }
      );
      await writeOrganizedFiles(projDir);
      return { ok: true, target: 'opfs', fileName: jsonFileName };
    }
  } catch {
    // ignore OPFS unavailable
  }

  return { ok: false, target: 'none', fileName: jsonFileName };
}

export async function readProjectFromFolderFiles(
  files: FileList
): Promise<{ folderName: string; project?: ProjectData }> {
  const arr = Array.from(files);
  const firstPath =
    (arr[0] as File & { webkitRelativePath?: string })?.webkitRelativePath ||
    '';
  const folderName = firstPath.split('/')[0] || 'PastaLocal';

  const projFile = arr.find(
    (f) => f.name.endsWith('.pixelproj.json') || f.name.endsWith('.json')
  );
  if (!projFile) {
    return { folderName };
  }

  try {
    const txt = await projFile.text();
    const parsed = JSON.parse(txt) as ProjectData;
    if (parsed && parsed.id && Array.isArray(parsed.scenes)) {
      return { folderName, project: parsed };
    }
  } catch {
    // invalid json
  }
  return { folderName };
}

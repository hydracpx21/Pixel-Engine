export interface EngineUser {
  id: string;
  name: string;
  studio?: string;
  email: string;
  createdAt: string;
}

interface StoredUserRecord extends EngineUser {
  salt: string;
  passwordHash: string;
}

const USERS_KEY = 'pixel_engine_users_v1';
const SESSION_KEY = 'pixel_engine_session_v1';
const ACTIVE_PROJECT_KEY = 'pixel_engine_last_project_v1';
const BACKUP_DB_NAME = 'pixel_engine_persistence_v1';
const BACKUP_STORE_KV = 'kv_store';

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BACKUP_DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BACKUP_STORE_KV)) {
        db.createObjectStore(BACKUP_STORE_KV);
      }
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putBackupKv(key: string, value: unknown): Promise<void> {
  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_KV, 'readwrite');
      tx.objectStore(BACKUP_STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IDB unavailable
  }
}

async function getBackupKv<T>(key: string): Promise<T | null> {
  try {
    const db = await openBackupDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE_KV, 'readonly');
      const req = tx.objectStore(BACKUP_STORE_KV).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bufferToHex(bytes.buffer);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bufferToHex(digest);
}

function loadUsers(): StoredUserRecord[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users: StoredUserRecord[]): void {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // ignore storage quota
  }
  void putBackupKv(USERS_KEY, users);
}

export function getSavedUserSession(): EngineUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EngineUser;
    if (parsed && parsed.id && parsed.email && parsed.name) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function hydrateAuthBackup(): Promise<EngineUser | null> {
  const local = getSavedUserSession();
  const backedUsers = await getBackupKv<StoredUserRecord[]>(USERS_KEY);
  if (backedUsers && Array.isArray(backedUsers) && loadUsers().length === 0) {
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(backedUsers));
    } catch {
      // ignore
    }
  }
  if (local) return local;
  const backedSession = await getBackupKv<EngineUser>(SESSION_KEY);
  if (backedSession && backedSession.id && backedSession.email) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(backedSession));
    } catch {
      // ignore
    }
    return backedSession;
  }
  return null;
}

export function clearUserSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(ACTIVE_PROJECT_KEY);
  } catch {
    // Ignore storage error
  }
  void putBackupKv(SESSION_KEY, null);
  void putBackupKv(ACTIVE_PROJECT_KEY, null);
}

function saveUserSession(user: EngineUser): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage error
  }
  void putBackupKv(SESSION_KEY, user);
}

export function getLastActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function setLastActiveProjectId(projectId: string | null): void {
  try {
    if (projectId) {
      localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
    } else {
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
  } catch {
    // Ignore
  }
  void putBackupKv(ACTIVE_PROJECT_KEY, projectId);
}

export function hasRegisteredUsers(): boolean {
  return loadUsers().length > 0;
}

export async function registerEngineUser(input: {
  name: string;
  studio?: string;
  email: string;
  password: string;
}): Promise<{ ok: true; user: EngineUser } | { ok: false; error: string }> {
  const name = input.name.trim();
  const studio = input.studio?.trim() || undefined;
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (name.length < 2) {
    return { ok: false, error: 'Informe um nome válido (mínimo 2 caracteres).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Informe um endereço de e-mail válido.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'A senha deve ter pelo menos 6 caracteres.' };
  }

  const users = loadUsers();
  if (users.some((u) => u.email === email)) {
    return {
      ok: false,
      error: 'Já existe uma conta cadastrada com este e-mail.',
    };
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(password, salt);
  const user: EngineUser = {
    id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    studio,
    email,
    createdAt: new Date().toISOString(),
  };

  const record: StoredUserRecord = {
    ...user,
    salt,
    passwordHash,
  };

  saveUsers([...users, record]);
  saveUserSession(user);
  return { ok: true, user };
}

export async function loginEngineUser(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; user: EngineUser } | { ok: false; error: string }> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!email || !password) {
    return { ok: false, error: 'Preencha seu e-mail e sua senha.' };
  }

  const users = loadUsers();
  const found = users.find((u) => u.email === email);
  if (!found) {
    return {
      ok: false,
      error: 'Conta não encontrada. Verifique o e-mail ou faça seu cadastro.',
    };
  }

  const candidateHash = await hashPassword(password, found.salt);
  if (candidateHash !== found.passwordHash) {
    return { ok: false, error: 'Senha incorreta. Tente novamente.' };
  }

  const user: EngineUser = {
    id: found.id,
    name: found.name,
    studio: found.studio,
    email: found.email,
    createdAt: found.createdAt,
  };

  saveUserSession(user);
  return { ok: true, user };
}

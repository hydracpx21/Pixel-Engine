import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { APP_REPO } from '../version';

export interface EngineUpdateInfo {
  version: string;
  url: string;
  notes?: string;
  publishedAt?: string;
}

const RELEASES_API = `https://api.github.com/repos/${APP_REPO}/releases/latest`;

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function parseVersion(value: string): number[] {
  return value
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => parseInt(part, 10))
    .filter((part) => Number.isFinite(part));
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const next = a[i] ?? 0;
    const curr = b[i] ?? 0;
    if (next > curr) return true;
    if (next < curr) return false;
  }
  return false;
}

/**
 * Checks the project's latest GitHub Release for a newer Android APK.
 * Returns null on the web build and when no newer installable asset exists.
 */
export async function checkForEngineUpdate(
  currentVersion: string
): Promise<EngineUpdateInfo | null> {
  if (!isNativeApp()) return null;
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      tag_name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const version = String(data.tag_name || '').replace(/^v/i, '');
    if (!version || !isNewerVersion(version, currentVersion)) return null;
    const apk = (data.assets || []).find(
      (asset) => /\.apk$/i.test(asset.name || '') && asset.browser_download_url
    );
    if (!apk?.browser_download_url) return null;
    return {
      version,
      url: apk.browser_download_url,
      notes: typeof data.body === 'string' ? data.body : undefined,
      publishedAt: data.published_at,
    };
  } catch {
    return null;
  }
}

export async function openUpdateDownload(url: string): Promise<void> {
  if (isNativeApp()) {
    await Browser.open({ url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

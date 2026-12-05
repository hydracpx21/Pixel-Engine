import JSZip from 'jszip';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  AnimationClipAsset,
  MaterialAsset,
  MeshRendererComponent,
  MetricScaleCategory,
  ModelAsset,
  ModelFormat,
  TextureAsset,
  Vec3Tuple,
} from '../types/engine';
import { AnimatedShaderHandle, buildThreeMaterial } from './threeBuilders';
import { convertThreeClipToAsset } from './skeletalAnimation';
import {
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
} from './templates';
import {
  computeRealWorldMetricScale,
  detectMetricCategory,
  estimateStairStepCount,
} from './metricScale';

export interface ParsedModelCache {
  id: string;
  templateRoot: THREE.Group;
  subMeshNames: string[];
  boneNames: string[];
  animations: THREE.AnimationClip[];
  vertexCount: number;
  triangleCount: number;
  boundsCenter: THREE.Vector3;
  boundsSize: THREE.Vector3;
  boundsMin: THREE.Vector3;
  autoScaleFactor: number;
  metricCategory: MetricScaleCategory;
  detectedStepCount?: number;
  hasSkinnedMesh: boolean;
}

type TaggedModelPromise = Promise<ParsedModelCache> & {
  __resolved?: ParsedModelCache;
  __failed?: boolean;
};

const modelCache = new Map<string, TaggedModelPromise>();
const textureCache = new Map<string, THREE.Texture>();
const textureListeners = new Map<string, Set<() => void>>();

// 1x1 neutral white PNG for truly missing external paths inside imported FBX/OBJ files
const FALLBACK_PIXEL_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|bmp|gif|svg|tga)$/i;
const MODEL_EXT_RE = /\.(fbx|obj|gltf|glb)$/i;

export const ACCEPTED_MODEL_IMPORT_EXTENSIONS =
  '.zip,.fbx,.obj,.gltf,.glb,.blend,.blend1,.mtl,.bin,.png,.jpg,.jpeg,.webp,.bmp,.svg,.tga';

export function isImageFileName(name: string): boolean {
  return IMAGE_EXT_RE.test(name.trim());
}

export function isZipFileName(name: string): boolean {
  return name.trim().toLowerCase().endsWith('.zip');
}

export function detectModelFormat(fileName: string): ModelFormat | null {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'fbx' || ext === 'obj' || ext === 'gltf' || ext === 'glb') {
    return ext;
  }
  return null;
}

export function guessImageMime(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.tga')) return 'image/png'; // converted to PNG
  return 'image/jpeg';
}

function normalizePathKey(raw: string): string {
  let s = raw.trim().replace(/^["']|["']$/g, '');
  try {
    s = decodeURIComponent(s);
  } catch {
    // Keep original if malformed URI sequence
  }
  // Strip query string / hash
  s = s.split('?')[0].split('#')[0];
  // Strip file:// and Windows drive letters (C:\Users\...\foo.png -> users/.../foo.png)
  s = s.replace(/^file:\/+/i, '').replace(/\\/g, '/').replace(/^[a-zA-Z]:\//, '');
  // Collapse relative segments
  const parts = s.replace(/^res:\/\//i, '').replace(/^\.\//, '').replace(/^\/+/, '').split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/').toLowerCase();
}

function getBaseName(path: string): string {
  const clean = path.replace(/\\/g, '/').split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function getDirName(path: string): string {
  const norm = normalizePathKey(path);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

function getStemLower(path: string): string {
  return getBaseName(path).replace(/\.[^/.]+$/, '').toLowerCase();
}

function shouldSkipArchiveEntry(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  if (!lower || lower.endsWith('/')) return true;
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) return true;
  if (lower.startsWith('.git/') || lower.includes('/.git/')) return true;
  const base = getBaseName(lower);
  if (base === '.ds_store' || base === 'thumbs.db' || base.startsWith('._')) return true;
  return false;
}

export function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function arrayBufferToDataUrl(buffer: ArrayBuffer | Uint8Array, mime: string): string {
  return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo como DataURL.'));
      }
    };
    reader.onerror = () =>
      reject(reader.error || new Error('Erro de leitura de arquivo.'));
    reader.readAsDataURL(file);
  });
}

export function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function readImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined') {
    return Promise.resolve({ width: 0, height: 0 });
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = dataUrl;
  });
}

/**
 * Converts a TGA image binary into a browser/PlayCanvas-ready PNG dataUrl.
 */
export function convertTgaBufferToPngDataUrl(buffer: ArrayBuffer): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const loader = new TGALoader();
    const parsed = loader.parse(buffer);
    const width = parsed.width;
    const height = parsed.height;
    const data = parsed.data;
    if (!width || !height || !data) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const imgData = ctx.createImageData(width, height);
    imgData.data.set(data);
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Resolves a relative/absolute texture, .mtl, or .bin reference against an extracted dependency map.
 */
export function resolveDependencyEntry<T>(
  rawRef: string,
  byPath: Map<string, T>,
  baseDir = ''
): T | undefined {
  if (!rawRef || rawRef.startsWith('data:') || rawRef.startsWith('blob:')) return undefined;
  const normRef = normalizePathKey(rawRef);
  if (!normRef) return undefined;

  // 1. Relative to model directory
  if (baseDir) {
    const joined = normalizePathKey(`${baseDir}/${rawRef}`);
    const hitJoined = byPath.get(joined);
    if (hitJoined !== undefined) return hitJoined;
  }

  // 2. Exact normalized path
  const exact = byPath.get(normRef);
  if (exact !== undefined) return exact;

  // 3. Trailing path suffix match (handles C:\Users\Artist\project\textures\albedo.png -> textures/albedo.png)
  const refSegs = normRef.split('/').filter(Boolean);
  for (let start = 1; start < refSegs.length; start++) {
    const suffix = refSegs.slice(start).join('/');
    const hit = byPath.get(suffix);
    if (hit !== undefined) return hit;
    for (const [k, v] of byPath.entries()) {
      if (k.endsWith(`/${suffix}`) || k === suffix) return v;
    }
  }

  // 4. Case-insensitive basename match
  const baseLower = getBaseName(normRef).toLowerCase();
  if (baseLower) {
    const hitBase = byPath.get(baseLower);
    if (hitBase !== undefined) return hitBase;
    for (const [k, v] of byPath.entries()) {
      if (getBaseName(k).toLowerCase() === baseLower) return v;
    }
  }

  // 5. Same stem with alternate image extension (e.g. .tga/.psd/.tif referenced in FBX/MTL, .png provided in ZIP)
  const stem = getStemLower(normRef);
  if (stem && /\.(png|jpe?g|webp|bmp|tga|tif|tiff|psd|dds)$/i.test(normRef)) {
    for (const [k, v] of byPath.entries()) {
      if (IMAGE_EXT_RE.test(k) && getStemLower(k) === stem) {
        return v;
      }
    }
  }

  return undefined;
}

/**
 * Inlines external .bin buffers and image texture URIs into a self-contained .gltf JSON string
 * so PlayCanvas's native ContainerHandler & Three.js GLTFLoader preserve 100% of geometry & textures.
 */
export function inlineGltfDependencies(
  gltfText: string,
  modelRelPath: string,
  binaryDataUrls: Map<string, string>,
  imageDataUrls: Map<string, string>
): { jsonText: string; inlinedBuffers: number; inlinedImages: number; missingRefs: string[] } {
  const missingRefs: string[] = [];
  let inlinedBuffers = 0;
  let inlinedImages = 0;
  try {
    const doc = JSON.parse(gltfText) as {
      buffers?: Array<{ uri?: string; byteLength?: number }>;
      images?: Array<{ uri?: string; mimeType?: string; bufferView?: number }>;
    };
    const baseDir = getDirName(modelRelPath);

    if (Array.isArray(doc.buffers)) {
      for (const buf of doc.buffers) {
        if (buf.uri && !buf.uri.startsWith('data:')) {
          const resolved = resolveDependencyEntry(buf.uri, binaryDataUrls, baseDir);
          if (resolved) {
            buf.uri = resolved;
            inlinedBuffers++;
          } else {
            missingRefs.push(buf.uri);
          }
        }
      }
    }

    if (Array.isArray(doc.images)) {
      for (const img of doc.images) {
        if (img.uri && !img.uri.startsWith('data:')) {
          const resolved = resolveDependencyEntry(img.uri, imageDataUrls, baseDir);
          if (resolved) {
            img.uri = resolved;
            inlinedImages++;
          } else {
            missingRefs.push(img.uri);
          }
        }
      }
    }

    return {
      jsonText: JSON.stringify(doc),
      inlinedBuffers,
      inlinedImages,
      missingRefs,
    };
  } catch {
    return { jsonText: gltfText, inlinedBuffers: 0, inlinedImages: 0, missingRefs };
  }
}

export interface ModelDependencyMap {
  /** Normalized relative path or lowercase basename -> image dataUrl */
  imageDataUrls?: Map<string, string>;
  /** Normalized relative path or lowercase basename -> binary dataUrl (.bin) */
  binaryDataUrls?: Map<string, string>;
  /** Normalized relative path or lowercase basename -> MTL text */
  mtlTexts?: Map<string, string>;
  /** Direct companion MTL text for an OBJ */
  companionMtlText?: string;
  /** Model's relative path inside ZIP/folder */
  modelRelPath?: string;
  /** Available TextureAsset map (normalized path / basename -> TextureAsset) */
  textureAssetsByPath?: Map<string, TextureAsset>;
}

function createDependencyLoadingManager(
  imageDataUrls?: Map<string, string>,
  binaryDataUrls?: Map<string, string>,
  baseDir = ''
): THREE.LoadingManager {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('http://') ||
      url.startsWith('https://')
    ) {
      return url;
    }
    if (imageDataUrls && imageDataUrls.size > 0) {
      const hitImg = resolveDependencyEntry(url, imageDataUrls, baseDir);
      if (hitImg) return hitImg;
    }
    if (binaryDataUrls && binaryDataUrls.size > 0) {
      const hitBin = resolveDependencyEntry(url, binaryDataUrls, baseDir);
      if (hitBin) return hitBin;
    }
    return FALLBACK_PIXEL_DATA_URL;
  });
  return manager;
}

function buildImageMapFromModelAsset(
  model: ModelAsset,
  projectTextures: TextureAsset[]
): Map<string, string> {
  const map = new Map<string, string>();
  const texById = new Map(projectTextures.map((t) => [t.id, t]));

  if (model.textureMapIds) {
    for (const [k, texId] of Object.entries(model.textureMapIds)) {
      const t = texById.get(texId);
      if (t?.dataUrl) {
        map.set(k.toLowerCase(), t.dataUrl);
      }
    }
  }
  for (const t of projectTextures) {
    if (!t.dataUrl) continue;
    const base = getBaseName(t.name).toLowerCase();
    if (!map.has(base)) map.set(base, t.dataUrl);
    if (t.resourcePath) {
      const norm = normalizePathKey(t.resourcePath);
      if (!map.has(norm)) map.set(norm, t.dataUrl);
    }
  }
  return map;
}

/**
 * Extracts a usable image dataUrl from a THREE.Texture (embedded FBX/GLB or loaded external map).
 */
export function threeTextureToDataUrl(tex: THREE.Texture | null | undefined): string | null {
  if (!tex) return null;
  const img = (tex.image || tex.source?.data) as
    | (HTMLImageElement & { currentSrc?: string })
    | HTMLCanvasElement
    | ImageBitmap
    | { width: number; height: number; data?: Uint8Array | Uint8ClampedArray }
    | undefined;
  if (!img) return null;

  // Already an <img> with a real data: URL (skip our 1x1 fallback white pixel!)
  if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) {
    const src = img.src || img.currentSrc || '';
    if (src === FALLBACK_PIXEL_DATA_URL) return null;
    if (src.startsWith('data:image/')) return src;
    if (img.complete && img.naturalWidth > 1 && img.naturalHeight > 1 && typeof document !== 'undefined') {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          return c.toDataURL('image/png');
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
    if (img.width <= 1 && img.height <= 1) return null;
    try {
      return img.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    if (img.width <= 1 && img.height <= 1) return null;
    if (typeof document === 'undefined') return null;
    try {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        return c.toDataURL('image/png');
      }
    } catch {
      return null;
    }
  }

  // Raw DataTexture pixels (e.g. TGA or embedded binary)
  if (
    typeof img === 'object' &&
    'data' in img &&
    img.data &&
    img.width > 1 &&
    img.height > 1 &&
    typeof document !== 'undefined'
  ) {
    try {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        const id = ctx.createImageData(img.width, img.height);
        const src = img.data;
        if (src.length === img.width * img.height * 4) {
          id.data.set(src);
        } else if (src.length === img.width * img.height * 3) {
          for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
            id.data[j] = src[i];
            id.data[j + 1] = src[i + 1];
            id.data[j + 2] = src[i + 2];
            id.data[j + 3] = 255;
          }
        } else {
          return null;
        }
        ctx.putImageData(id, 0, 0);
        return c.toDataURL('image/png');
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Classifies a loose texture filename into a PBR channel slot.
 */
export type PbrTextureSlot =
  | 'albedo'
  | 'normal'
  | 'roughness'
  | 'metalness'
  | 'ao'
  | 'emissive'
  | 'opacity'
  | 'unknown';

export function classifyPbrTextureSlot(fileName: string): PbrTextureSlot {
  const stem = getStemLower(fileName);
  const tokens = stem
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[^a-z0-9]+/g, '_')
    .split('_')
    .filter(Boolean);
  const has = (list: string[]) =>
    list.some((k) => tokens.includes(k) || stem.endsWith(k));

  if (has(['normal', 'norm', 'nrm', 'nor', 'normalmap', 'bump', 'bmp', 'normalgl', 'normaldx', '_n'])) {
    return 'normal';
  }
  if (has(['roughness', 'rough', 'rgh', 'gloss', 'glossiness', 'smoothness', '_r'])) {
    return 'roughness';
  }
  if (has(['metallic', 'metalness', 'metal', 'met', 'mtl', 'spec', 'specular', '_m'])) {
    return 'metalness';
  }
  if (has(['ao', 'occlusion', 'ambient', 'ambientocclusion', 'cavity'])) {
    return 'ao';
  }
  if (has(['emissive', 'emission', 'emit', 'glow', 'illum', 'selfillum', '_e'])) {
    return 'emissive';
  }
  if (has(['opacity', 'alpha', 'mask', 'transp', 'transparency'])) {
    return 'opacity';
  }
  if (
    has([
      'albedo', 'basecolor', 'base_color', 'base', 'diffuse', 'diff', 'color',
      'colour', 'col', 'bc', 'tex', 'texture', 'skin', 'body', 'mat', '_d', '_c',
    ])
  ) {
    return 'albedo';
  }
  return 'unknown';
}

function analyzeAndNormalizeParsedGroup(
  id: string,
  root: THREE.Group,
  animations: THREE.AnimationClip[] = [],
  meta?: { modelName?: string; format?: ModelFormat; resourcePath?: string }
): ParsedModelCache {
  const subMeshNames: string[] = [];
  const usedNames = new Set<string>();
  const boneNames: string[] = [];
  const usedBones = new Set<string>();
  const upwardFaceYs: number[] = [];
  let vertexCount = 0;
  let triangleCount = 0;
  let meshIndex = 0;
  let hasSkinnedMesh = false;

  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmpV0 = new THREE.Vector3();
  const tmpV1 = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpE1 = new THREE.Vector3();
  const tmpE2 = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  root.traverse((child) => {
    if (child instanceof THREE.Bone) {
      const bName = (child.name || '').trim() || `Bone_${boneNames.length + 1}`;
      if (!usedBones.has(bName)) {
        usedBones.add(bName);
        boneNames.push(bName);
      }
    }
    if (child instanceof THREE.SkinnedMesh) {
      hasSkinnedMesh = true;
    }
    if (child instanceof THREE.Mesh) {
      meshIndex++;
      let rawName = (child.name || '').trim() || `SubMesh_${meshIndex}`;
      if (usedNames.has(rawName)) {
        rawName = `${rawName}_${meshIndex}`;
      }
      usedNames.add(rawName);
      child.name = rawName;
      child.userData.subMeshName = rawName;
      subMeshNames.push(rawName);

      const geom = child.geometry as THREE.BufferGeometry | undefined;
      if (geom) {
        if (!geom.attributes.normal) {
          geom.computeVertexNormals();
        }
        const pos = geom.attributes.position;
        if (pos && pos.count > 0) {
          vertexCount += pos.count;
          const triCount = geom.index
            ? Math.floor(geom.index.count / 3)
            : Math.floor(pos.count / 3);
          triangleCount += triCount;

          // Compute exact world-transformed bounds (more reliable than Box3.setFromObject for SkinnedMesh)
          for (let i = 0; i < pos.count; i++) {
            tmpV0.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
            if (Number.isFinite(tmpV0.x) && Number.isFinite(tmpV0.y) && Number.isFinite(tmpV0.z)) {
              box.expandByPoint(tmpV0);
            }
          }

          // Sample upward-facing horizontal triangles for stair riser detection (bounded cost)
          if (upwardFaceYs.length < 4000 && triCount > 0) {
            const step = Math.max(1, Math.floor(triCount / 800));
            for (let t = 0; t < triCount; t += step) {
              const i0 = geom.index ? geom.index.getX(t * 3) : t * 3;
              const i1 = geom.index ? geom.index.getX(t * 3 + 1) : t * 3 + 1;
              const i2 = geom.index ? geom.index.getX(t * 3 + 2) : t * 3 + 2;
              tmpV0.fromBufferAttribute(pos, i0).applyMatrix4(child.matrixWorld);
              tmpV1.fromBufferAttribute(pos, i1).applyMatrix4(child.matrixWorld);
              tmpV2.fromBufferAttribute(pos, i2).applyMatrix4(child.matrixWorld);
              tmpE1.subVectors(tmpV1, tmpV0);
              tmpE2.subVectors(tmpV2, tmpV0);
              tmpN.crossVectors(tmpE1, tmpE2);
              const len = tmpN.length();
              if (len > 1e-8 && Math.abs(tmpN.y / len) > 0.92) {
                upwardFaceYs.push((tmpV0.y + tmpV1.y + tmpV2.y) / 3);
              }
            }
          }
        }
      }
    }
  });

  if (box.isEmpty()) {
    box.setFromObject(root);
  }

  const boundsSize = new THREE.Vector3();
  const boundsCenter = new THREE.Vector3();
  const boundsMin = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(boundsSize);
    box.getCenter(boundsCenter);
    boundsMin.copy(box.min);
  } else {
    boundsSize.set(1, 1, 1);
    boundsMin.set(-0.5, -0.5, -0.5);
  }

  const format = meta?.format || 'glb';
  const modelName = meta?.modelName || id;
  const rawSize: Vec3Tuple = { x: boundsSize.x, y: boundsSize.y, z: boundsSize.z };
  const metricCategory = detectMetricCategory(modelName, rawSize, {
    boneNames,
    hasSkinnedMesh,
    resourcePath: meta?.resourcePath,
    subMeshNames,
  });
  const detectedStepCount =
    metricCategory === 'stairs'
      ? estimateStairStepCount(upwardFaceYs, boundsSize.y, rawSize, modelName, format)
      : undefined;

  const metric = computeRealWorldMetricScale(metricCategory, rawSize, format, {
    stepCount: detectedStepCount,
  });

  return {
    id,
    templateRoot: root,
    subMeshNames,
    boneNames,
    animations,
    vertexCount,
    triangleCount,
    boundsCenter,
    boundsSize,
    boundsMin,
    autoScaleFactor: metric.scaleFactor,
    metricCategory: metric.appliedCategory,
    detectedStepCount: metric.stepCount,
    hasSkinnedMesh,
  };
}

function findObjMtlReference(objText: string): string | null {
  const match = objText.match(/^\s*mtllib\s+(.+?)\s*$/im);
  return match ? match[1].trim() : null;
}

export async function parseModelFromDataUrl(
  id: string,
  format: ModelFormat,
  dataUrl: string,
  deps?: ModelDependencyMap,
  meta?: { modelName?: string; resourcePath?: string }
): Promise<ParsedModelCache> {
  const buffer = dataUrlToArrayBuffer(dataUrl);
  const baseDir = deps?.modelRelPath ? getDirName(deps.modelRelPath) : '';
  const manager = createDependencyLoadingManager(
    deps?.imageDataUrls,
    deps?.binaryDataUrls,
    baseDir
  );
  let group: THREE.Group;
  let animations: THREE.AnimationClip[] = [];

  if (format === 'fbx') {
    const loader = new FBXLoader(manager);
    group = loader.parse(buffer, '');
    animations = (group as THREE.Group & { animations?: THREE.AnimationClip[] }).animations || [];
  } else if (format === 'obj') {
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader(manager);

    let mtlText = deps?.companionMtlText;
    if (!mtlText && deps?.mtlTexts && deps.mtlTexts.size > 0) {
      const mtlRef = findObjMtlReference(text);
      if (mtlRef) {
        mtlText = resolveDependencyEntry(mtlRef, deps.mtlTexts, baseDir);
      }
      if (!mtlText && meta?.modelName) {
        const stem = getStemLower(meta.modelName);
        mtlText = resolveDependencyEntry(`${stem}.mtl`, deps.mtlTexts, baseDir);
      }
      if (!mtlText && deps.mtlTexts.size === 1) {
        mtlText = Array.from(deps.mtlTexts.values())[0];
      }
    }

    if (mtlText) {
      try {
        const mtlLoader = new MTLLoader(manager);
        const matCreator = mtlLoader.parse(mtlText, '');
        matCreator.preload();
        loader.setMaterials(matCreator);
      } catch {
        // Continue with raw OBJ geometry if MTL contains exotic vendor tokens
      }
    }

    group = loader.parse(text);
  } else if (format === 'gltf') {
    let text = new TextDecoder().decode(buffer);
    if (
      (deps?.binaryDataUrls && deps.binaryDataUrls.size > 0) ||
      (deps?.imageDataUrls && deps.imageDataUrls.size > 0)
    ) {
      const inlined = inlineGltfDependencies(
        text,
        deps.modelRelPath || meta?.modelName || '',
        deps.binaryDataUrls || new Map(),
        deps.imageDataUrls || new Map()
      );
      text = inlined.jsonText;
    }
    const loader = new GLTFLoader(manager);
    const gltf = await loader.parseAsync(text, '');
    group = gltf.scene || new THREE.Group();
    animations = gltf.animations || [];
  } else {
    // glb
    const loader = new GLTFLoader(manager);
    const gltf = await loader.parseAsync(buffer, '');
    group = gltf.scene || new THREE.Group();
    animations = gltf.animations || [];
  }

  return analyzeAndNormalizeParsedGroup(id, group, animations, {
    modelName: meta?.modelName || id,
    format,
    resourcePath: meta?.resourcePath,
  });
}

function waitBrieflyForImages(root: THREE.Group, timeoutMs = 450): Promise<void> {
  if (typeof HTMLImageElement === 'undefined') return Promise.resolve();
  const pending: Promise<void>[] = [];
  const seen = new Set<HTMLImageElement>();

  const checkTex = (t: unknown) => {
    if (!t || !(t instanceof THREE.Texture)) return;
    const img = t.image;
    if (img instanceof HTMLImageElement && !img.complete && !seen.has(img)) {
      seen.add(img);
      pending.push(
        new Promise<void>((res) => {
          const done = () => res();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        })
      );
    }
  };

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (!m) continue;
      const rec = m as unknown as Record<string, unknown>;
      checkTex(rec.map);
      checkTex(rec.normalMap);
      checkTex(rec.bumpMap);
      checkTex(rec.roughnessMap);
      checkTex(rec.metalnessMap);
      checkTex(rec.aoMap);
      checkTex(rec.emissiveMap);
      checkTex(rec.alphaMap);
    }
  });

  if (pending.length === 0) return Promise.resolve();
  return Promise.race([
    Promise.all(pending).then(() => undefined),
    new Promise<void>((res) => setTimeout(res, timeoutMs)),
  ]);
}

function colorToHex(col: THREE.Color | undefined, fallback = '#e4e4e7'): string {
  if (!col) return fallback;
  const r = Math.max(0, Math.min(255, Math.round(col.r * 255)));
  const g = Math.max(0, Math.min(255, Math.round(col.g * 255)));
  const b = Math.max(0, Math.min(255, Math.round(col.b * 255)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Extracts embedded & external PBR textures and builds real MaterialAssets for a parsed 3D model.
 */
async function extractModelTexturesAndMaterials(
  parsed: ParsedModelCache,
  modelBaseName: string,
  modelRelPath: string,
  existingTextures: TextureAsset[],
  looseCandidateTextures: TextureAsset[]
): Promise<{
  newTextures: TextureAsset[];
  newMaterials: MaterialAsset[];
  defaultSubMeshMaterialIds: Record<string, string>;
  primaryMaterialId?: string;
}> {
  await waitBrieflyForImages(parsed.templateRoot, 450);

  const newTextures: TextureAsset[] = [];
  const newMaterials: MaterialAsset[] = [];
  const defaultSubMeshMaterialIds: Record<string, string> = {};
  const dataUrlToTexId = new Map<string, string>();

  for (const t of existingTextures) {
    if (t.dataUrl) dataUrlToTexId.set(t.dataUrl, t.id);
  }

  const registerTex = (
    threeTex: THREE.Texture | null | undefined,
    hintLabel: string
  ): string | undefined => {
    const dataUrl = threeTextureToDataUrl(threeTex);
    if (!dataUrl || dataUrl === FALLBACK_PIXEL_DATA_URL) return undefined;
    const prev = dataUrlToTexId.get(dataUrl);
    if (prev) return prev;
    const rawName = (threeTex?.name || '').trim();
    const cleanName = rawName
      ? getBaseName(rawName)
      : `${modelBaseName}_${hintLabel}_${newTextures.length + 1}.png`;
    const texAsset: TextureAsset = {
      id: `tex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      dataUrl,
      filter: 'linear',
      resourcePath: `res://textures/${cleanName}`,
    };
    dataUrlToTexId.set(dataUrl, texAsset.id);
    newTextures.push(texAsset);
    return texAsset.id;
  };

  const matCache = new Map<THREE.Material, MaterialAsset>();
  let anyTextureLinked = false;
  let matCounter = 0;

  parsed.templateRoot.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const subName = (child.userData.subMeshName as string) || child.name || 'SubMesh';
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    const primaryThreeMat = mats[0];
    if (!primaryThreeMat) return;

    let matAsset = matCache.get(primaryThreeMat);
    if (!matAsset) {
      matCounter++;
      const mAny = primaryThreeMat as unknown as {
        name?: string;
        color?: THREE.Color;
        roughness?: number;
        metalness?: number;
        shininess?: number;
        emissive?: THREE.Color;
        emissiveIntensity?: number;
        opacity?: number;
        transparent?: boolean;
        side?: THREE.Side;
        map?: THREE.Texture;
        normalMap?: THREE.Texture;
        bumpMap?: THREE.Texture;
        roughnessMap?: THREE.Texture;
        metalnessMap?: THREE.Texture;
        aoMap?: THREE.Texture;
        emissiveMap?: THREE.Texture;
        alphaMap?: THREE.Texture;
      };

      const mapId = registerTex(mAny.map, 'albedo');
      const normalId = registerTex(mAny.normalMap || mAny.bumpMap, 'normal');
      const roughId = registerTex(mAny.roughnessMap, 'roughness');
      const metalId = registerTex(mAny.metalnessMap, 'metalness');
      const aoId = registerTex(mAny.aoMap, 'ao');
      const emissiveId = registerTex(mAny.emissiveMap, 'emissive');

      if (mapId || normalId || roughId || metalId || aoId || emissiveId) {
        anyTextureLinked = true;
      }

      // Compute realistic PBR roughness/metalness (convert Phong shininess when coming from FBX/MTL)
      let roughness = typeof mAny.roughness === 'number' ? mAny.roughness : 0.55;
      if (typeof mAny.roughness !== 'number' && typeof mAny.shininess === 'number') {
        roughness = Math.max(0.08, Math.min(0.95, 1 - Math.sqrt(Math.max(0, mAny.shininess)) / 12));
      }
      const metalness = typeof mAny.metalness === 'number' ? mAny.metalness : 0.06;

      // Guard against Maya/Blender FBX inverted TransparencyFactor = 0 making solid meshes invisible!
      let opacity = typeof mAny.opacity === 'number' ? mAny.opacity : 1;
      if (opacity <= 0.01 && !mAny.alphaMap) {
        opacity = 1;
      }

      const rawColorHex = colorToHex(mAny.color, '#e4e4e7');
      // If albedo map is attached and color is pure black (legacy exporter quirk), lift tint to white so texture shows!
      const colorHex = mapId && rawColorHex === '#000000' ? '#ffffff' : rawColorHex;
      const emissiveHex = colorToHex(mAny.emissive, '#000000');
      const hasEmissive = emissiveHex !== '#000000' || Boolean(emissiveId);

      const matName =
        (mAny.name || '').trim() ||
        `${modelBaseName}_Mat${matCounter > 1 ? `_${matCounter}` : ''}`;

      const repeatX = mAny.map?.repeat?.x || 1;
      const repeatY = mAny.map?.repeat?.y || 1;

      matAsset = {
        id: `mat_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: matName,
        color: colorHex,
        roughness: Math.max(0.04, Math.min(1, roughness)),
        metalness: Math.max(0, Math.min(1, metalness)),
        emissive: emissiveHex,
        emissiveIntensity: hasEmissive
          ? typeof mAny.emissiveIntensity === 'number'
            ? mAny.emissiveIntensity
            : 1
          : 0,
        opacity: Math.max(0.02, Math.min(1, opacity)),
        clearcoat: 0.04,
        wireframe: false,
        doubleSided: mAny.side === THREE.DoubleSide,
        mapTextureId: mapId,
        normalMapTextureId: normalId,
        roughnessMapTextureId: roughId,
        metalnessMapTextureId: metalId,
        aoMapTextureId: aoId,
        emissiveMapTextureId: emissiveId,
        uvRepeat: { x: repeatX, y: repeatY },
        shaderPreset: 'standard',
        vertexShader: DEFAULT_VERTEX_SHADER,
        fragmentShader: DEFAULT_FRAGMENT_SHADER,
        resourcePath: `res://materials/${matName.replace(/[^a-zA-Z0-9._-]/g, '_')}.tres`,
      };
      matCache.set(primaryThreeMat, matAsset);
      newMaterials.push(matAsset);
    }

    defaultSubMeshMaterialIds[subName] = matAsset.id;
  });

  // Smart PBR auto-pairing when loose companion textures exist in the same ZIP/selection
  // and the model's OBJ/FBX didn't reference them (missing .mtl or broken artist paths)
  if (!anyTextureLinked && looseCandidateTextures.length > 0) {
    const modelStem = getStemLower(modelRelPath || modelBaseName);
    const modelDir = getDirName(modelRelPath);

    // Prefer textures in same directory or sharing name stem
    const scored = looseCandidateTextures.map((tex) => {
      const tStem = getStemLower(tex.name);
      const tDir = tex.resourcePath ? getDirName(tex.resourcePath) : '';
      let score = 1;
      if (modelDir && (tDir === modelDir || tDir.startsWith(`${modelDir}/`))) score += 3;
      if (modelStem && (tStem.includes(modelStem) || modelStem.includes(tStem))) score += 4;
      return { tex, score, slot: classifyPbrTextureSlot(tex.name) };
    });
    scored.sort((a, b) => b.score - a.score);

    const pickSlot = (slot: PbrTextureSlot): TextureAsset | undefined =>
      scored.find((s) => s.slot === slot)?.tex;

    const albedo =
      pickSlot('albedo') ||
      scored.find((s) => s.slot === 'unknown')?.tex;
    const normal = pickSlot('normal');
    const roughness = pickSlot('roughness');
    const metalness = pickSlot('metalness');
    const ao = pickSlot('ao');
    const emissive = pickSlot('emissive');

    if (albedo || normal || roughness || metalness || ao || emissive) {
      if (newMaterials.length === 0) {
        const autoMat: MaterialAsset = {
          id: `mat_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: `${modelBaseName}_PBR`,
          color: '#ffffff',
          roughness: roughness ? 1.0 : 0.55,
          metalness: metalness ? 1.0 : 0.08,
          emissive: emissive ? '#ffffff' : '#000000',
          emissiveIntensity: emissive ? 1.0 : 0,
          opacity: 1,
          clearcoat: 0.04,
          wireframe: false,
          doubleSided: false,
          mapTextureId: albedo?.id,
          normalMapTextureId: normal?.id,
          roughnessMapTextureId: roughness?.id,
          metalnessMapTextureId: metalness?.id,
          aoMapTextureId: ao?.id,
          emissiveMapTextureId: emissive?.id,
          uvRepeat: { x: 1, y: 1 },
          shaderPreset: 'standard',
          vertexShader: DEFAULT_VERTEX_SHADER,
          fragmentShader: DEFAULT_FRAGMENT_SHADER,
          resourcePath: `res://materials/${modelBaseName}_PBR.tres`,
        };
        newMaterials.push(autoMat);
        for (const sub of parsed.subMeshNames) {
          defaultSubMeshMaterialIds[sub] = autoMat.id;
        }
      } else {
        // Assign matching textures per material name first, fallback to shared PBR maps
        for (const mat of newMaterials) {
          const mStem = mat.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
          const matSpecific = scored.filter((s) => {
            const ts = getStemLower(s.tex.name).replace(/[^a-z0-9]+/g, '');
            return mStem.length >= 3 && (ts.includes(mStem) || mStem.includes(ts));
          });
          const pickForMat = (slot: PbrTextureSlot, fallback?: TextureAsset) =>
            matSpecific.find((s) => s.slot === slot)?.tex || fallback;

          const aTex = pickForMat('albedo', newMaterials.length === 1 ? albedo : matSpecific.find((s) => s.slot === 'unknown')?.tex || albedo);
          const nTex = pickForMat('normal', newMaterials.length === 1 ? normal : undefined);
          const rTex = pickForMat('roughness', newMaterials.length === 1 ? roughness : undefined);
          const mTex = pickForMat('metalness', newMaterials.length === 1 ? metalness : undefined);
          const aoTex = pickForMat('ao', newMaterials.length === 1 ? ao : undefined);
          const eTex = pickForMat('emissive', newMaterials.length === 1 ? emissive : undefined);

          if (aTex && !mat.mapTextureId) {
            mat.mapTextureId = aTex.id;
            mat.color = '#ffffff';
          }
          if (nTex && !mat.normalMapTextureId) mat.normalMapTextureId = nTex.id;
          if (rTex && !mat.roughnessMapTextureId) mat.roughnessMapTextureId = rTex.id;
          if (mTex && !mat.metalnessMapTextureId) mat.metalnessMapTextureId = mTex.id;
          if (aoTex && !mat.aoMapTextureId) mat.aoMapTextureId = aoTex.id;
          if (eTex && !mat.emissiveMapTextureId) {
            mat.emissiveMapTextureId = eTex.id;
            mat.emissive = '#ffffff';
            mat.emissiveIntensity = Math.max(1, mat.emissiveIntensity);
          }
        }
      }
    }
  }

  return {
    newTextures,
    newMaterials,
    defaultSubMeshMaterialIds,
    primaryMaterialId: newMaterials[0]?.id,
  };
}

export interface ImportedModelResult {
  model: ModelAsset;
  extractedClips: AnimationClipAsset[];
  extractedTextures: TextureAsset[];
  extractedMaterials: MaterialAsset[];
  boundsSize: Vec3Tuple;
  metricSummary: string;
  warnings: string[];
}

export async function importModelFileWithMeta(
  file: File,
  resourceFolder = 'res://models',
  deps?: ModelDependencyMap,
  looseCandidateTextures: TextureAsset[] = []
): Promise<ImportedModelResult> {
  const format = detectModelFormat(file.name);
  if (!format) {
    const isBlend = /\.blend\d*$/i.test(file.name);
    throw new Error(
      isBlend
        ? `Arquivo Blender (${file.name}) não é lido diretamente. No Blender use Arquivo → Exportar → glTF 2.0 (.glb) ou FBX e importe o arquivo exportado aqui.`
        : `Formato não suportado (${file.name}). Use ZIP, FBX, OBJ, GLTF ou GLB.`
    );
  }
  const warnings: string[] = [];
  let dataUrl = await readFileAsDataUrl(file);
  const modelRelPath = deps?.modelRelPath || file.name;
  const baseDir = getDirName(modelRelPath);

  // Self-contain external .bin and image textures directly inside .gltf JSON
  if (
    format === 'gltf' &&
    ((deps?.binaryDataUrls && deps.binaryDataUrls.size > 0) ||
      (deps?.imageDataUrls && deps.imageDataUrls.size > 0))
  ) {
    const rawText = new TextDecoder().decode(dataUrlToArrayBuffer(dataUrl));
    const inlined = inlineGltfDependencies(
      rawText,
      modelRelPath,
      deps.binaryDataUrls || new Map(),
      deps.imageDataUrls || new Map()
    );
    const bytes = new TextEncoder().encode(inlined.jsonText);
    dataUrl = arrayBufferToDataUrl(bytes, 'model/gltf+json');
    if (inlined.missingRefs.length > 0) {
      warnings.push(
        `${file.name}: ${inlined.missingRefs.length} arquivo(s) referenciado(s) não encontrado(s) (${inlined.missingRefs.slice(0, 3).join(', ')}).`
      );
    }
  }

  // Resolve companion .mtl text for .obj files so it persists cleanly on reload
  let companionMtlText = deps?.companionMtlText;
  if (format === 'obj' && !companionMtlText && deps?.mtlTexts && deps.mtlTexts.size > 0) {
    const objText = new TextDecoder().decode(dataUrlToArrayBuffer(dataUrl));
    const mtlRef = findObjMtlReference(objText);
    if (mtlRef) {
      companionMtlText = resolveDependencyEntry(mtlRef, deps.mtlTexts, baseDir);
    }
    if (!companionMtlText) {
      const stem = getStemLower(file.name);
      companionMtlText = resolveDependencyEntry(`${stem}.mtl`, deps.mtlTexts, baseDir);
    }
    if (!companionMtlText && deps.mtlTexts.size === 1) {
      companionMtlText = Array.from(deps.mtlTexts.values())[0];
    }
  }

  const id = `model_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const resourcePath = `${resourceFolder.replace(/\/+$/, '')}/${file.name}`;
  const effectiveDeps: ModelDependencyMap = {
    ...deps,
    companionMtlText,
    modelRelPath,
  };

  const parsed = await parseModelFromDataUrl(id, format, dataUrl, effectiveDeps, {
    modelName: file.name,
    resourcePath,
  });

  // Tag resolved immediately so synchronous getOrParseModelAsset() NEVER returns null!
  const resolvedPromise: TaggedModelPromise = Promise.resolve(parsed);
  resolvedPromise.__resolved = parsed;
  modelCache.set(id, resolvedPromise);

  const cleanBaseName = file.name.replace(/\.[^/.]+$/, '');
  const extractedClips = parsed.animations.map((clip, i) =>
    convertThreeClipToAsset(
      clip,
      'model',
      `${cleanBaseName}_${clip.name || `Clip${i + 1}`}`
    )
  );

  // Extract embedded/referenced textures and build MaterialAssets
  const existingPool: TextureAsset[] = [];
  if (deps?.textureAssetsByPath) {
    const seen = new Set<string>();
    for (const t of deps.textureAssetsByPath.values()) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        existingPool.push(t);
      }
    }
  }
  for (const t of looseCandidateTextures) {
    if (!existingPool.some((e) => e.id === t.id)) existingPool.push(t);
  }

  const {
    newTextures,
    newMaterials,
    defaultSubMeshMaterialIds,
    primaryMaterialId,
  } = await extractModelTexturesAndMaterials(
    parsed,
    cleanBaseName,
    modelRelPath,
    existingPool,
    looseCandidateTextures
  );

  // Save compact relative path -> TextureAsset.id lookup for FBX/OBJ reload persistence
  const textureMapIds: Record<string, string> = {};
  if (deps?.textureAssetsByPath) {
    for (const [k, t] of deps.textureAssetsByPath.entries()) {
      textureMapIds[k] = t.id;
    }
  }
  for (const t of newTextures) {
    textureMapIds[getBaseName(t.name).toLowerCase()] = t.id;
  }

  const rawBoundsSize: Vec3Tuple = {
    x: Number(parsed.boundsSize.x.toFixed(4)),
    y: Number(parsed.boundsSize.y.toFixed(4)),
    z: Number(parsed.boundsSize.z.toFixed(4)),
  };
  const metric = computeRealWorldMetricScale(
    parsed.metricCategory,
    rawBoundsSize,
    format,
    { stepCount: parsed.detectedStepCount }
  );

  const model: ModelAsset = {
    id,
    name: file.name,
    format,
    dataUrl,
    fileSize: file.size,
    subMeshNames: parsed.subMeshNames,
    vertexCount: parsed.vertexCount,
    triangleCount: parsed.triangleCount,
    boneNames: parsed.boneNames,
    animationClipNames: extractedClips.map((c) => c.name),
    resourcePath,
    rawBoundsSize,
    metricBoundsSize: metric.targetSize,
    metricCategory: metric.appliedCategory,
    metricScaleFactor: metric.scaleFactor,
    detectedStepCount: metric.stepCount,
    companionMtlText: companionMtlText || undefined,
    textureMapIds: Object.keys(textureMapIds).length > 0 ? textureMapIds : undefined,
    defaultSubMeshMaterialIds:
      Object.keys(defaultSubMeshMaterialIds).length > 0
        ? defaultSubMeshMaterialIds
        : undefined,
    primaryMaterialId,
  };

  return {
    model,
    extractedClips,
    extractedTextures: newTextures,
    extractedMaterials: newMaterials,
    boundsSize: metric.targetSize,
    metricSummary: metric.summary,
    warnings,
  };
}

export async function importModelFile(file: File): Promise<ModelAsset> {
  const res = await importModelFileWithMeta(file);
  return res.model;
}

export async function importTextureFile(
  file: File,
  filter: 'linear' | 'nearest' = 'linear',
  resourceFolder = 'res://textures'
): Promise<TextureAsset> {
  const isTga = file.name.toLowerCase().endsWith('.tga');
  const isImg = file.type.startsWith('image/') || isImageFileName(file.name);
  if (!isImg) {
    throw new Error(`Arquivo inválido (${file.name}). Envie uma imagem PNG, JPG, WEBP ou TGA.`);
  }
  let dataUrl: string;
  if (isTga) {
    const buf = await file.arrayBuffer();
    const converted = convertTgaBufferToPngDataUrl(buf);
    if (!converted) {
      throw new Error(`Não foi possível converter a textura TGA (${file.name}).`);
    }
    dataUrl = converted;
  } else {
    dataUrl = await readFileAsDataUrl(file);
    // Ensure proper image MIME header when browser passes application/octet-stream (common inside ZIPs)
    if (dataUrl.startsWith('data:application/octet-stream;') || dataUrl.startsWith('data:;')) {
      const comma = dataUrl.indexOf(',');
      dataUrl = `data:${guessImageMime(file.name)};base64,${dataUrl.slice(comma + 1)}`;
    }
  }
  const dims = await readImageDimensions(dataUrl);
  const finalName = isTga ? file.name.replace(/\.tga$/i, '.png') : file.name;
  return {
    id: `tex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: finalName,
    dataUrl,
    width: dims.width,
    height: dims.height,
    filter,
    resourcePath: `${resourceFolder.replace(/\/+$/, '')}/${finalName}`,
  };
}

export interface ImportedModelPackageResult {
  models: ModelAsset[];
  textures: TextureAsset[];
  materials: MaterialAsset[];
  animations: AnimationClipAsset[];
  spawnInfos: Array<{
    model: ModelAsset;
    metricSummary: string;
    boundsSize: Vec3Tuple;
  }>;
  extractedFileCount: number;
  warnings: string[];
}

interface RawExtractedEntry {
  relPath: string;
  name: string;
  getBlob: () => Promise<Blob>;
}

async function collectEntriesFromFilesAndZips(
  files: File[],
  maxZipDepth = 2
): Promise<{ entries: RawExtractedEntry[]; warnings: string[] }> {
  const entries: RawExtractedEntry[] = [];
  const warnings: string[] = [];

  const extractZip = async (blob: Blob, prefix: string, depth: number) => {
    try {
      const zip = await JSZip.loadAsync(blob);
      const paths = Object.keys(zip.files).filter(
        (p) => !zip.files[p].dir && !shouldSkipArchiveEntry(p)
      );
      for (const p of paths) {
        const cleanRel = prefix ? `${prefix}/${p}` : p;
        const name = getBaseName(p);
        const zEntry = zip.files[p];
        if (isZipFileName(name) && depth < maxZipDepth) {
          const innerBlob = await zEntry.async('blob');
          const innerPrefix = cleanRel.replace(/\.zip$/i, '');
          await extractZip(innerBlob, innerPrefix, depth + 1);
        } else {
          entries.push({
            relPath: cleanRel.replace(/\\/g, '/').replace(/^\/+/, ''),
            name,
            getBlob: () => zEntry.async('blob'),
          });
        }
      }
    } catch (err) {
      warnings.push(
        `Falha ao extrair ZIP (${prefix || 'arquivo'}): ${err instanceof Error ? err.message : 'arquivo inválido'}.`
      );
    }
  };

  for (const file of files) {
    if (shouldSkipArchiveEntry(file.name)) continue;
    if (isZipFileName(file.name)) {
      const zipStem = file.name.replace(/\.zip$/i, '');
      await extractZip(file, files.length > 1 ? zipStem : '', 1);
    } else {
      const rel =
        ((file as File & { webkitRelativePath?: string }).webkitRelativePath || '').trim() ||
        file.name;
      entries.push({
        relPath: rel.replace(/\\/g, '/').replace(/^\/+/, ''),
        name: file.name,
        getBlob: async () => file,
      });
    }
  }

  return { entries, warnings };
}

/**
 * Unified 2-pass package importer for 3D models:
 * - Handles single models (.glb, .gltf, .fbx, .obj)
 * - Handles multi-file selections (e.g. .obj + .mtl + .png, .gltf + .bin + textures)
 * - Handles .zip model packages (Sketchfab, Mixamo, PolyHaven, Quaternius, TurboSquid, etc.)
 *   including nested folders, TGA texture conversion, and 1-level nested ZIPs.
 * - Preserves all original materials, PBR textures, animations, and applies real-world metric scale.
 */
export async function importModelPackageFiles(
  fileList: FileList | File[],
  options?: {
    textureFilter?: 'linear' | 'nearest';
    resourceFolder?: string;
    existingTextures?: TextureAsset[];
  }
): Promise<ImportedModelPackageResult> {
  const inputFiles = Array.from(fileList);
  const texFilter = options?.textureFilter || 'linear';
  const modelFolder = options?.resourceFolder || 'res://models';

  const { entries, warnings } = await collectEntriesFromFilesAndZips(inputFiles);

  const imageDataUrls = new Map<string, string>();
  const binaryDataUrls = new Map<string, string>();
  const mtlTexts = new Map<string, string>();
  const textureAssetsByPath = new Map<string, TextureAsset>();

  const importedTextures: TextureAsset[] = [];
  const importedMaterials: MaterialAsset[] = [];
  const importedModels: ModelAsset[] = [];
  const importedAnimations: AnimationClipAsset[] = [];
  const spawnInfos: ImportedModelPackageResult['spawnInfos'] = [];
  const modelEntries: RawExtractedEntry[] = [];

  // Seed existing project textures as fallback lookup (lower priority than package textures)
  if (options?.existingTextures) {
    for (const t of options.existingTextures) {
      if (t.dataUrl) {
        const base = getBaseName(t.name).toLowerCase();
        imageDataUrls.set(base, t.dataUrl);
        textureAssetsByPath.set(base, t);
      }
    }
  }

  // PASS 1: Extract all textures, .mtl material libraries, and .bin binary buffers first
  for (const entry of entries) {
    const normRel = normalizePathKey(entry.relPath);
    const baseLower = entry.name.toLowerCase();

    if (MODEL_EXT_RE.test(baseLower)) {
      modelEntries.push(entry);
      continue;
    }

    if (baseLower.endsWith('.mtl')) {
      try {
        const txt = await (await entry.getBlob()).text();
        mtlTexts.set(normRel, txt);
        if (!mtlTexts.has(baseLower)) mtlTexts.set(baseLower, txt);
      } catch {
        warnings.push(`Falha ao ler material ${entry.name}.`);
      }
      continue;
    }

    if (baseLower.endsWith('.bin') || baseLower.endsWith('.buffer')) {
      try {
        const buf = await (await entry.getBlob()).arrayBuffer();
        const dataUrl = arrayBufferToDataUrl(buf, 'application/octet-stream');
        binaryDataUrls.set(normRel, dataUrl);
        if (!binaryDataUrls.has(baseLower)) binaryDataUrls.set(baseLower, dataUrl);
      } catch {
        warnings.push(`Falha ao ler buffer binário ${entry.name}.`);
      }
      continue;
    }

    if (isImageFileName(baseLower)) {
      try {
        const rawBlob = await entry.getBlob();
        const mime = rawBlob.type?.startsWith('image/')
          ? rawBlob.type
          : guessImageMime(entry.name);
        const texFile = new File([rawBlob], entry.name, { type: mime });
        const dir = getDirName(entry.relPath);
        const texFolder = dir ? `res://textures/${dir}` : 'res://textures';
        const texAsset = await importTextureFile(texFile, texFilter, texFolder);
        importedTextures.push(texAsset);

        // Register under both original path (including .tga!) and converted name
        imageDataUrls.set(normRel, texAsset.dataUrl);
        imageDataUrls.set(baseLower, texAsset.dataUrl);
        imageDataUrls.set(texAsset.name.toLowerCase(), texAsset.dataUrl);
        textureAssetsByPath.set(normRel, texAsset);
        textureAssetsByPath.set(baseLower, texAsset);
        textureAssetsByPath.set(texAsset.name.toLowerCase(), texAsset);
      } catch {
        warnings.push(`Textura ignorada (${entry.name}): formato não suportado.`);
      }
    }
  }

  // PASS 2: Parse every 3D model with full resolved dependency maps
  for (const mEntry of modelEntries) {
    try {
      const blob = await mEntry.getBlob();
      const file = new File([blob], mEntry.name, { type: blob.type || 'application/octet-stream' });
      const dir = getDirName(mEntry.relPath);
      const targetFolder = dir ? `${modelFolder.replace(/\/+$/, '')}/${dir}` : modelFolder;

      // Filter loose candidate textures for smart pairing (prefer same subtree when ZIP has many models)
      let candidates = importedTextures;
      if (modelEntries.length > 1 && dir) {
        const sameTree = importedTextures.filter((t) => {
          const td = t.resourcePath ? getDirName(t.resourcePath.replace(/^res:\/\/textures\/?/i, '')) : '';
          return td === dir || td.startsWith(`${dir}/`) || dir.startsWith(`${td}/`);
        });
        if (sameTree.length > 0) candidates = sameTree;
      }

      const res = await importModelFileWithMeta(
        file,
        targetFolder,
        {
          imageDataUrls,
          binaryDataUrls,
          mtlTexts,
          modelRelPath: mEntry.relPath,
          textureAssetsByPath,
        },
        candidates
      );

      importedModels.push(res.model);
      importedAnimations.push(...res.extractedClips);
      for (const nt of res.extractedTextures) {
        if (!importedTextures.some((t) => t.id === nt.id || t.dataUrl === nt.dataUrl)) {
          importedTextures.push(nt);
        }
      }
      for (const nm of res.extractedMaterials) {
        if (!importedMaterials.some((m) => m.id === nm.id)) {
          importedMaterials.push(nm);
        }
      }
      spawnInfos.push({
        model: res.model,
        metricSummary: res.metricSummary,
        boundsSize: res.boundsSize,
      });
      warnings.push(...res.warnings);
    } catch (err) {
      warnings.push(
        `Erro ao importar ${mEntry.name}: ${err instanceof Error ? err.message : 'arquivo inválido'}.`
      );
    }
  }

  if (modelEntries.length === 0 && importedTextures.length === 0) {
    warnings.push(
      'Nenhum modelo 3D (.glb, .gltf, .fbx, .obj) ou textura foi encontrado no arquivo.'
    );
  }

  return {
    models: importedModels,
    textures: importedTextures,
    materials: importedMaterials,
    animations: importedAnimations,
    spawnInfos,
    extractedFileCount: entries.length,
    warnings,
  };
}

/**
 * Truly async model parser + cache lookup (ALWAYS awaits completion — fixes invisible FBX/OBJ models!).
 */
export async function awaitModelParsed(
  model: ModelAsset,
  projectTextures: TextureAsset[] = []
): Promise<ParsedModelCache | null> {
  let cachedPromise = modelCache.get(model.id);
  if (!cachedPromise) {
    const imageDataUrls = buildImageMapFromModelAsset(model, projectTextures);
    const created = parseModelFromDataUrl(
      model.id,
      model.format,
      model.dataUrl,
      {
        imageDataUrls,
        companionMtlText: model.companionMtlText,
        modelRelPath: model.resourcePath?.replace(/^res:\/\//i, '') || model.name,
      },
      {
        modelName: model.name,
        resourcePath: model.resourcePath,
      }
    ) as TaggedModelPromise;
    created
      .then((res) => {
        created.__resolved = res;
      })
      .catch(() => {
        created.__failed = true;
      });
    modelCache.set(model.id, created);
    cachedPromise = created;
  }

  if (cachedPromise.__resolved) {
    return cachedPromise.__resolved;
  }

  try {
    const res = await cachedPromise;
    cachedPromise.__resolved = res;
    return res;
  } catch (err) {
    cachedPromise.__failed = true;
    console.error('Erro ao decodificar modelo 3D:', model.name, err);
    return null;
  }
}

export function getOrParseModelAsset(
  model: ModelAsset,
  onLoaded?: () => void,
  projectTextures: TextureAsset[] = []
): ParsedModelCache | null {
  const existing = modelCache.get(model.id);
  if (existing?.__resolved) {
    return existing.__resolved;
  }
  void awaitModelParsed(model, projectTextures).then((res) => {
    if (res) onLoaded?.();
  });
  return null;
}

export function getOrLoadTextureAsset(
  texAsset: TextureAsset,
  uvScale = 1,
  onReady?: () => void
): THREE.Texture {
  const safeUv = Math.max(0.05, uvScale || 1);
  const filterKey = texAsset.filter || 'linear';
  const cacheKey = `${texAsset.id}:${safeUv}:${filterKey}`;
  const existing = textureCache.get(cacheKey);
  if (existing) return existing;

  if (onReady) {
    if (!textureListeners.has(cacheKey)) {
      textureListeners.set(cacheKey, new Set());
    }
    textureListeners.get(cacheKey)!.add(onReady);
  }

  const loader = new THREE.TextureLoader();
  const tex = loader.load(texAsset.dataUrl, () => {
    tex.needsUpdate = true;
    const listeners = textureListeners.get(cacheKey);
    if (listeners) {
      listeners.forEach((cb) => cb());
      listeners.clear();
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(safeUv, safeUv);
  if (filterKey === 'nearest') {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestMipmapLinearFilter;
  } else {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  textureCache.set(cacheKey, tex);
  return tex;
}

export function applyTextureAndOverridesToMaterial(
  mat: THREE.Material,
  options: {
    texture?: THREE.Texture | null;
    doubleSided?: boolean;
    wireframe?: boolean;
  }
): THREE.Material {
  if (options.doubleSided !== undefined) {
    mat.side = options.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  }
  if (options.wireframe && 'wireframe' in mat) {
    (mat as THREE.MeshStandardMaterial).wireframe = true;
  }
  if (options.texture && 'map' in mat) {
    const std = mat as THREE.MeshStandardMaterial;
    std.map = options.texture;
    std.needsUpdate = true;
  }
  return mat;
}

export function buildImportedModelNode(
  parsed: ParsedModelCache,
  meshComp: MeshRendererComponent,
  materials: MaterialAsset[],
  textures: TextureAsset[],
  animatedHandles: AnimatedShaderHandle[],
  onTextureReady?: () => void
): THREE.Group {
  const container = new THREE.Group();
  const clone = parsed.hasSkinnedMesh
    ? (SkeletonUtils.clone(parsed.templateRoot) as THREE.Group)
    : parsed.templateRoot.clone(true);

  const shouldNormalize = meshComp.normalizeScale !== false;
  const userScale = meshComp.importScale ?? 1;
  if (shouldNormalize) {
    const preset = meshComp.metricPreset || 'auto';
    const rawSize: Vec3Tuple = {
      x: parsed.boundsSize.x,
      y: parsed.boundsSize.y,
      z: parsed.boundsSize.z,
    };
    const metric = computeRealWorldMetricScale(preset, rawSize, 'glb', {
      detectedCategory: parsed.metricCategory,
      stepCount: parsed.detectedStepCount,
    });
    const finalScale = metric.scaleFactor * userScale;
    clone.scale.multiplyScalar(finalScale);
    clone.position.set(
      -parsed.boundsCenter.x * finalScale,
      -parsed.boundsMin.y * finalScale,
      -parsed.boundsCenter.z * finalScale
    );
  } else if (userScale !== 1) {
    clone.scale.multiplyScalar(userScale);
  }

  const globalTexAsset = meshComp.textureId
    ? textures.find((t) => t.id === meshComp.textureId)
    : undefined;
  const globalThreeTex = globalTexAsset
    ? getOrLoadTextureAsset(globalTexAsset, meshComp.uvScale ?? 1, onTextureReady)
    : null;

  const resolveMatTexture = (texId?: string) => {
    if (!texId) return null;
    const found = textures.find((t) => t.id === texId);
    return found
      ? getOrLoadTextureAsset(found, meshComp.uvScale ?? 1, onTextureReady)
      : null;
  };

  const hiddenSet = new Set(meshComp.hiddenSubMeshes || []);
  const subMats = meshComp.subMeshMaterials || {};
  const globalMatAsset = materials.find((m) => m.id === meshComp.materialId);
  const useModelOriginalMats = meshComp.useModelMaterials !== false;

  clone.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const subName = (child.userData.subMeshName as string) || child.name;
      child.visible = !hiddenSet.has(subName);
      child.castShadow = meshComp.castShadow;
      child.receiveShadow = meshComp.receiveShadow;

      const overrideMatId = subMats[subName];
      if (overrideMatId) {
        const asset = materials.find((m) => m.id === overrideMatId);
        const built = buildThreeMaterial(asset, animatedHandles, {
          texture: globalThreeTex,
          resolveTexture: resolveMatTexture,
          doubleSided: meshComp.doubleSided,
          wireframe: meshComp.wireframe,
        });
        child.material = built;
      } else if (!useModelOriginalMats) {
        const built = buildThreeMaterial(globalMatAsset, animatedHandles, {
          texture: globalThreeTex,
          resolveTexture: resolveMatTexture,
          doubleSided: meshComp.doubleSided,
          wireframe: meshComp.wireframe,
        });
        child.material = built;
      } else {
        const cloneSingleMat = (orig: THREE.Material | undefined) => {
          if (!orig) {
            return buildThreeMaterial(globalMatAsset, animatedHandles, {
              texture: globalThreeTex,
              resolveTexture: resolveMatTexture,
              doubleSided: meshComp.doubleSided,
              wireframe: meshComp.wireframe,
            });
          }
          const m = orig.clone();
          if (m.opacity <= 0.01 && !('alphaMap' in m && (m as THREE.MeshStandardMaterial).alphaMap)) {
            m.opacity = 1;
            m.transparent = false;
          }
          return applyTextureAndOverridesToMaterial(m, {
            texture: globalThreeTex,
            doubleSided: meshComp.doubleSided,
            wireframe: meshComp.wireframe,
          });
        };

        if (Array.isArray(child.material)) {
          child.material = child.material.map((m) => cloneSingleMat(m));
        } else {
          child.material = cloneSingleMat(child.material);
        }
      }
    }
  });

  container.add(clone);
  return container;
}

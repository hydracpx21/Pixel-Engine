import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  AnimationClipAsset,
  MaterialAsset,
  MeshRendererComponent,
  ModelAsset,
  ModelFormat,
  TextureAsset,
} from '../types/engine';
import { AnimatedShaderHandle, buildThreeMaterial } from './threeBuilders';
import { convertThreeClipToAsset } from './skeletalAnimation';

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
  autoScaleFactor: number;
  hasSkinnedMesh: boolean;
}

const modelCache = new Map<string, Promise<ParsedModelCache>>();
const textureCache = new Map<string, THREE.Texture>();
const textureListeners = new Map<string, Set<() => void>>();

// 1x1 neutral white PNG for unresolved external paths inside imported FBX/OBJ files
const FALLBACK_PIXEL_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createSafeLoadingManager(): THREE.LoadingManager {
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
    return FALLBACK_PIXEL_DATA_URL;
  });
  return manager;
}

export function detectModelFormat(fileName: string): ModelFormat | null {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'fbx' || ext === 'obj' || ext === 'gltf' || ext === 'glb') {
    return ext;
  }
  return null;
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
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = dataUrl;
  });
}

function analyzeAndNormalizeParsedGroup(
  id: string,
  root: THREE.Group,
  animations: THREE.AnimationClip[] = []
): ParsedModelCache {
  const subMeshNames: string[] = [];
  const usedNames = new Set<string>();
  const boneNames: string[] = [];
  const usedBones = new Set<string>();
  let vertexCount = 0;
  let triangleCount = 0;
  let meshIndex = 0;
  let hasSkinnedMesh = false;

  root.updateMatrixWorld(true);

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
        if (pos) {
          vertexCount += pos.count;
          if (geom.index) {
            triangleCount += Math.round(geom.index.count / 3);
          } else {
            triangleCount += Math.round(pos.count / 3);
          }
        }
      }
    }
  });

  const box = new THREE.Box3().setFromObject(root);
  const boundsSize = new THREE.Vector3();
  const boundsCenter = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(boundsSize);
    box.getCenter(boundsCenter);
  } else {
    boundsSize.set(1, 1, 1);
  }

  const maxDim = Math.max(boundsSize.x, boundsSize.y, boundsSize.z, 0.0001);
  const autoScaleFactor = 2.0 / maxDim;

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
    autoScaleFactor,
    hasSkinnedMesh,
  };
}

export async function parseModelFromDataUrl(
  id: string,
  format: ModelFormat,
  dataUrl: string
): Promise<ParsedModelCache> {
  const buffer = dataUrlToArrayBuffer(dataUrl);
  const manager = createSafeLoadingManager();
  let group: THREE.Group;
  let animations: THREE.AnimationClip[] = [];

  if (format === 'fbx') {
    const loader = new FBXLoader(manager);
    group = loader.parse(buffer, '');
    animations = (group as THREE.Group & { animations?: THREE.AnimationClip[] }).animations || [];
  } else if (format === 'obj') {
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader(manager);
    group = loader.parse(text);
  } else if (format === 'gltf') {
    const text = new TextDecoder().decode(buffer);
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

  return analyzeAndNormalizeParsedGroup(id, group, animations);
}

export interface ImportedModelResult {
  model: ModelAsset;
  extractedClips: AnimationClipAsset[];
  boundsSize: Vec3TupleLike;
}

interface Vec3TupleLike {
  x: number;
  y: number;
  z: number;
}

export async function importModelFileWithMeta(
  file: File,
  resourceFolder = 'res://models'
): Promise<ImportedModelResult> {
  const format = detectModelFormat(file.name);
  if (!format) {
    throw new Error(
      `Formato não suportado (${file.name}). Use FBX, OBJ, GLTF ou GLB.`
    );
  }
  const dataUrl = await readFileAsDataUrl(file);
  const id = `model_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const parsed = await parseModelFromDataUrl(id, format, dataUrl);
  modelCache.set(id, Promise.resolve(parsed));

  const extractedClips = parsed.animations.map((clip, i) =>
    convertThreeClipToAsset(
      clip,
      'model',
      `${file.name.replace(/\.[^/.]+$/, '')}_${clip.name || `Clip${i + 1}`}`
    )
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
    resourcePath: `${resourceFolder.replace(/\/+$/, '')}/${file.name}`,
  };

  return {
    model,
    extractedClips,
    boundsSize: {
      x: Number((parsed.boundsSize.x * parsed.autoScaleFactor).toFixed(3)),
      y: Number((parsed.boundsSize.y * parsed.autoScaleFactor).toFixed(3)),
      z: Number((parsed.boundsSize.z * parsed.autoScaleFactor).toFixed(3)),
    },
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
  if (!file.type.startsWith('image/')) {
    throw new Error(`Arquivo inválido (${file.name}). Envie uma imagem PNG, JPG ou WEBP.`);
  }
  const dataUrl = await readFileAsDataUrl(file);
  const dims = await readImageDimensions(dataUrl);
  return {
    id: `tex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    dataUrl,
    width: dims.width,
    height: dims.height,
    filter,
    resourcePath: `${resourceFolder.replace(/\/+$/, '')}/${file.name}`,
  };
}

export function getOrParseModelAsset(
  model: ModelAsset,
  onLoaded?: () => void
): ParsedModelCache | null {
  let cachedPromise = modelCache.get(model.id);
  if (!cachedPromise) {
    cachedPromise = parseModelFromDataUrl(model.id, model.format, model.dataUrl);
    modelCache.set(model.id, cachedPromise);
  }

  // Track synchronous readiness via attached property
  const tagged = cachedPromise as Promise<ParsedModelCache> & {
    __resolved?: ParsedModelCache;
    __failed?: boolean;
  };
  if (tagged.__resolved) {
    return tagged.__resolved;
  }
  if (!tagged.__failed) {
    cachedPromise
      .then((res) => {
        tagged.__resolved = res;
        onLoaded?.();
      })
      .catch((err) => {
        tagged.__failed = true;
        console.error('Erro ao decodificar modelo 3D:', model.name, err);
      });
  }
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
    clone.scale.multiplyScalar(parsed.autoScaleFactor * userScale);
    clone.position.set(
      -parsed.boundsCenter.x * parsed.autoScaleFactor * userScale,
      -parsed.boundsCenter.y * parsed.autoScaleFactor * userScale,
      -parsed.boundsCenter.z * parsed.autoScaleFactor * userScale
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
        // Clone original materials so per-entity edits don't mutate cached template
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

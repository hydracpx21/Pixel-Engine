import JSZip from 'jszip';
import * as THREE from 'three';
import {
  AnimationClipAsset,
  DimensionMode,
  EnginePluginAsset,
  EnvironmentSettings,
  GameObject,
  GeometryKind,
  MaterialAsset,
  ModelAsset,
  ProjectData,
  ProjectFileEntry,
  SceneData,
  ScriptAsset,
  TextureAsset,
} from '../types/engine';
import { createDefaultHumanoidClips } from './skeletalAnimation';
import {
  createDefaultMaterials,
  createDefaultProjectSettings,
  createDefaultScripts,
  DEFAULT_ENVIRONMENT,
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
} from './templates';
import {
  arrayBufferToDataUrl,
  convertTgaBufferToPngDataUrl,
  guessImageMime,
  importModelFileWithMeta,
  importTextureFile,
  ModelDependencyMap,
} from './modelLoader';
import {
  importGodotPluginsFromFiles,
  importGodotPluginsFromZip,
} from './pluginSystem';
import {
  BmConversionReport,
  exportProjectToBmBlob,
  guessMimeType,
  importBmFileToProject,
  isLikelyTextPath,
} from './bmFormat';

function normalizeResPath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\/g, '/')
    .replace(/^res:\/\//i, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  return `res://${cleaned}`;
}

function getBaseNameLower(path: string): string {
  const norm = path.replace(/\\/g, '/').replace(/^res:\/\//i, '');
  const idx = norm.lastIndexOf('/');
  return (idx >= 0 ? norm.slice(idx + 1) : norm).toLowerCase();
}

function shouldSkipGodotInternalCache(relPath: string): boolean {
  const lower = relPath.replace(/\\/g, '/').toLowerCase();
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) return true;
  if (lower.endsWith('.ds_store') || lower.endsWith('thumbs.db')) return true;
  if (
    lower.startsWith('.godot/shader_cache/') ||
    lower.startsWith('.godot/editor/') ||
    lower.startsWith('.godot/mono/') ||
    lower.startsWith('.git/') ||
    lower.includes('/.git/')
  ) {
    return true;
  }
  // Skip large compiled binary cache files inside .godot/imported/ so browser memory doesn't stall
  if (lower.startsWith('.godot/imported/')) return true;
  return false;
}

function stripCommonRootPrefix(paths: string[]): Map<string, string> {
  const cleaned = paths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
  const result = new Map<string, string>();
  if (cleaned.length === 0) return result;

  // Prefer stripping up to the directory that holds project.godot (shallowest if multiple)
  const godotPaths = cleaned
    .filter((p) => p.toLowerCase().endsWith('/project.godot') || p.toLowerCase() === 'project.godot')
    .sort((a, b) => a.split('/').length - b.split('/').length);

  let prefix = '';
  if (godotPaths.length > 0) {
    const gp = godotPaths[0];
    const idx = gp.lastIndexOf('/');
    if (idx >= 0) prefix = gp.slice(0, idx + 1);
  } else {
    const firstSegs = cleaned[0].split('/');
    if (firstSegs.length > 1) {
      const candidate = `${firstSegs[0]}/`;
      if (cleaned.every((p) => p.startsWith(candidate))) {
        prefix = candidate;
      }
    }
  }

  for (let i = 0; i < paths.length; i++) {
    const c = cleaned[i];
    const rel = prefix && c.startsWith(prefix) ? c.slice(prefix.length) : c;
    result.set(paths[i], rel || c);
  }
  return result;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface GodotImportOptions {
  modelScale: number;
  normalizeModelBounds: boolean;
  generateColliders: boolean;
  colliderShape: 'box' | 'sphere' | 'capsule' | 'mesh_bounds';
  extractSkeletonAnimations: boolean;
  textureFilter: 'linear' | 'nearest';
  destinationFolder: string;
}

export const DEFAULT_GODOT_IMPORT_OPTIONS: GodotImportOptions = {
  modelScale: 1,
  normalizeModelBounds: true,
  generateColliders: true,
  colliderShape: 'box',
  extractSkeletonAnimations: true,
  textureFilter: 'linear',
  destinationFolder: 'res://models',
};

export interface GodotProjectConfigParsed {
  name: string;
  mainScenePath?: string;
  dimension: DimensionMode;
  renderMethod: 'forward_plus' | 'mobile' | 'compatibility';
  gravityY: number;
  targetFps: 30 | 60 | 120;
  viewportWidth?: number;
  viewportHeight?: number;
}

/**
 * Parses a real Godot 4 `project.godot` INI configuration file.
 */
export function parseGodotProjectIni(text: string): GodotProjectConfigParsed {
  let section = '';
  const values: Record<string, string> = {};

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1).trim();
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = `${section}.${line.slice(0, eq).trim()}`;
      const v = line.slice(eq + 1).trim();
      values[k] = v;
    }
  }

  const stripQuotes = (s?: string) =>
    s ? s.replace(/^["']|["']$/g, '') : undefined;

  const name = stripQuotes(values['application.config/name']) || 'Projeto Importado';
  const mainScenePath = stripQuotes(values['application.run/main_scene']);
  const renderer =
    stripQuotes(values['rendering.renderer/rendering_method']) ||
    stripQuotes(values['rendering.renderer/rendering_method.mobile']) ||
    'forward_plus';
  const renderMethod =
    renderer === 'mobile'
      ? 'mobile'
      : renderer === 'gl_compatibility' || renderer === 'compatibility'
        ? 'compatibility'
        : 'forward_plus';

  const gravityRaw = parseFloat(values['physics.3d/default_gravity'] || '9.8');
  const gravityY = Number.isFinite(gravityRaw) ? -Math.abs(gravityRaw) : -9.81;

  const vw = parseInt(values['display.window/size/viewport_width'] || '1152', 10);
  const vh = parseInt(values['display.window/size/viewport_height'] || '648', 10);

  const is2D =
    stripQuotes(values['display.window/stretch/mode']) === 'canvas_items' &&
    !values['physics.3d/default_gravity'];

  const fpsRaw = parseInt(values['application.run/max_fps'] || '60', 10);
  const targetFps: 30 | 60 | 120 = fpsRaw >= 100 ? 120 : fpsRaw <= 35 ? 30 : 60;

  return {
    name,
    mainScenePath,
    dimension: is2D ? '2D' : '3D',
    renderMethod,
    gravityY,
    targetFps,
    viewportWidth: Number.isFinite(vw) ? vw : 1152,
    viewportHeight: Number.isFinite(vh) ? vh : 648,
  };
}

function parseHeaderAttr(line: string, attr: string): string | undefined {
  // Matches attr="value" or attr=123
  const qRe = new RegExp(`\\b${attr}\\s*=\\s*"([^"]*)"`);
  const qm = line.match(qRe);
  if (qm) return qm[1];
  const bareRe = new RegExp(`\\b${attr}\\s*=\\s*([^\\s\\]]+)`);
  const bm = line.match(bareRe);
  return bm?.[1];
}

function extractSubResourceId(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(/SubResource\s*\(\s*"?([^"\s)]+)"?\s*\)/);
  return m?.[1];
}

function extractExtResourceId(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(/ExtResource\s*\(\s*"?([^"\s)]+)"?\s*\)/);
  return m?.[1];
}

function parseVector3Tuple(raw?: string): [number, number, number] | null {
  if (!raw) return null;
  const m = raw.match(/Vector3i?\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/);
  if (!m) return null;
  const x = parseFloat(m[1]);
  const y = parseFloat(m[2]);
  const z = parseFloat(m[3]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

function parseVector2Tuple(raw?: string): [number, number] | null {
  if (!raw) return null;
  const m = raw.match(/Vector2i?\s*\(\s*([^,]+),\s*([^)]+)\)/);
  if (!m) return null;
  const x = parseFloat(m[1]);
  const y = parseFloat(m[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

function parseGodotColor(raw?: string): { hex: string; alpha: number } | null {
  if (!raw) return null;
  const m = raw.match(/Color\s*\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(',').map((n) => parseFloat(n.trim()));
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) {
    return null;
  }
  const r = Math.max(0, Math.min(1, parts[0]));
  const g = Math.max(0, Math.min(1, parts[1]));
  const b = Math.max(0, Math.min(1, parts[2]));
  const a = parts.length >= 4 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1;
  const toHex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return { hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`, alpha: a };
}

function parseTransform3D(raw: string): {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
} | null {
  const m = raw.match(/(?:Transform3D|Transform)\s*\(([^)]+)\)/);
  if (!m) return null;
  const nums = m[1].split(',').map((n) => parseFloat(n.trim()));
  if (nums.length < 12 || nums.some((n) => !Number.isFinite(n))) return null;

  // Godot Transform3D stores basis rows: xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz
  const mat = new THREE.Matrix4().set(
    nums[0], nums[1], nums[2], nums[9],
    nums[3], nums[4], nums[5], nums[10],
    nums[6], nums[7], nums[8], nums[11],
    0, 0, 0, 1
  );
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  mat.decompose(pos, quat, scl);
  const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ');

  return {
    position: [Number(pos.x.toFixed(3)), Number(pos.y.toFixed(3)), Number(pos.z.toFixed(3))],
    rotation: [
      Number(THREE.MathUtils.radToDeg(euler.x).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(euler.y).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(euler.z).toFixed(2)),
    ],
    scale: [
      Math.max(0.001, Number(Math.abs(scl.x).toFixed(3))),
      Math.max(0.001, Number(Math.abs(scl.y).toFixed(3))),
      Math.max(0.001, Number(Math.abs(scl.z).toFixed(3))),
    ],
  };
}

interface ExtResourceEntry {
  id: string;
  type: string;
  path: string;
  uid?: string;
}

export interface GodotTscnResolverContext {
  modelsByPath: Map<string, ModelAsset>;
  modelsByName: Map<string, ModelAsset>;
  texturesByPath: Map<string, TextureAsset>;
  texturesByName: Map<string, TextureAsset>;
  scriptsByPath: Map<string, ScriptAsset>;
  scriptsByName: Map<string, ScriptAsset>;
  materialsByPath: Map<string, MaterialAsset>;
  materialsByName: Map<string, MaterialAsset>;
  rawScenesByPath: Map<string, { text: string; fileName: string; resPath: string; uid?: string }>;
  rawScenesByName: Map<string, { text: string; fileName: string; resPath: string; uid?: string }>;
  uidToResPath: Map<string, string>;
  importScale: number;
  viewportWidth: number;
  viewportHeight: number;
  depth?: number;
  visitedScenes?: Set<string>;
}

function resolveByPathOrUid<T>(
  ext: ExtResourceEntry | undefined,
  byPath: Map<string, T>,
  byName: Map<string, T>,
  uidToResPath?: Map<string, string>
): T | undefined {
  if (!ext) return undefined;
  if (ext.path) {
    const norm = normalizeResPath(ext.path).toLowerCase();
    const hit = byPath.get(norm);
    if (hit) return hit;
    const base = getBaseNameLower(ext.path);
    const byB = byName.get(base);
    if (byB) return byB;
  }
  if (ext.uid && uidToResPath) {
    const mapped = uidToResPath.get(ext.uid.toLowerCase());
    if (mapped) {
      const hit = byPath.get(mapped.toLowerCase());
      if (hit) return hit;
      const byB = byName.get(getBaseNameLower(mapped));
      if (byB) return byB;
    }
  }
  return undefined;
}

function buildMaterialFromGodotProps(
  matId: string,
  name: string,
  props: Record<string, string>,
  extResources: Map<string, ExtResourceEntry>,
  resolver: GodotTscnResolverContext | undefined,
  resourcePath: string
): MaterialAsset {
  const parsedCol = parseGodotColor(props['albedo_color']);
  const parsedEm = parseGodotColor(props['emission']);
  const emissionEnabled = props['emission_enabled'] === 'true';
  const emEnergy = parseFloat(props['emission_energy_multiplier'] || '1');
  const rough = parseFloat(props['roughness'] ?? '0.5');
  const metal = parseFloat(props['metallic'] ?? '0.08');
  const clearcoatEnabled = props['clearcoat_enabled'] === 'true';
  const clearcoatVal = parseFloat(props['clearcoat'] || '0');
  const cullMode = parseInt(props['cull_mode'] || '0', 10);
  const uvScale = parseVector3Tuple(props['uv1_scale']);

  const resolveTexId = (propKey: string): string | undefined => {
    const extId = extractExtResourceId(props[propKey]);
    if (!extId || !resolver) return undefined;
    const tex = resolveByPathOrUid(
      extResources.get(extId),
      resolver.texturesByPath,
      resolver.texturesByName,
      resolver.uidToResPath
    );
    return tex?.id;
  };

  return {
    id: matId,
    name,
    color: parsedCol?.hex || '#e4e4e7',
    roughness: Number.isFinite(rough) ? Math.max(0.02, Math.min(1, rough)) : 0.5,
    metalness: Number.isFinite(metal) ? Math.max(0, Math.min(1, metal)) : 0.08,
    emissive: emissionEnabled && parsedEm ? parsedEm.hex : '#000000',
    emissiveIntensity:
      emissionEnabled && Number.isFinite(emEnergy) ? Math.max(0, emEnergy) : 0,
    opacity: parsedCol ? parsedCol.alpha : 1,
    clearcoat:
      clearcoatEnabled && Number.isFinite(clearcoatVal)
        ? Math.max(0, Math.min(1, clearcoatVal))
        : 0.05,
    wireframe: false,
    doubleSided: cullMode === 2,
    mapTextureId: resolveTexId('albedo_texture'),
    normalMapTextureId: resolveTexId('normal_texture'),
    roughnessMapTextureId: resolveTexId('roughness_texture'),
    metalnessMapTextureId: resolveTexId('metallic_texture'),
    aoMapTextureId: resolveTexId('ao_texture'),
    emissiveMapTextureId: resolveTexId('emission_texture'),
    uvRepeat: uvScale ? { x: Math.abs(uvScale[0]) || 1, y: Math.abs(uvScale[1]) || 1 } : { x: 1, y: 1 },
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath,
  };
}

/**
 * Parses an external Godot 4 `.tres` material resource (StandardMaterial3D / ORMMaterial3D).
 */
export function parseGodotTresMaterial(
  tresText: string,
  resPath: string,
  resolver?: GodotTscnResolverContext
): MaterialAsset | null {
  const headerLine = tresText.split(/\r?\n/).find((l) => l.trim().startsWith('[gd_resource'));
  if (!headerLine) return null;
  const resType = parseHeaderAttr(headerLine, 'type') || '';
  if (
    resType !== 'StandardMaterial3D' &&
    resType !== 'ORMMaterial3D' &&
    resType !== 'SpatialMaterial'
  ) {
    return null;
  }

  const extResources = new Map<string, ExtResourceEntry>();
  const props: Record<string, string> = {};
  let inResource = false;

  for (const rawLine of tresText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[ext_resource')) {
      const id = parseHeaderAttr(line, 'id');
      const path = parseHeaderAttr(line, 'path') || '';
      const type = parseHeaderAttr(line, 'type') || '';
      const uid = parseHeaderAttr(line, 'uid');
      if (id) extResources.set(id, { id, type, path, uid });
      continue;
    }
    if (line === '[resource]') {
      inResource = true;
      continue;
    }
    if (line.startsWith('[')) {
      inResource = false;
      continue;
    }
    if (inResource) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        props[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
    }
  }

  const baseName =
    props['resource_name']?.replace(/^["']|["']$/g, '') ||
    getBaseNameLower(resPath).replace(/\.tres$/i, '') ||
    'MaterialTRES';
  const matId = `mat_tres_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return buildMaterialFromGodotProps(
    matId,
    baseName,
    props,
    extResources,
    resolver,
    normalizeResPath(resPath)
  );
}

const GODOT_2D_NODE_TYPES = new Set([
  'Node2D',
  'Sprite2D',
  'AnimatedSprite2D',
  'CharacterBody2D',
  'RigidBody2D',
  'StaticBody2D',
  'AnimatableBody2D',
  'Area2D',
  'Camera2D',
  'CollisionShape2D',
  'CollisionPolygon2D',
  'TileMap',
  'TileMapLayer',
  'Polygon2D',
  'Line2D',
  'ColorRect',
  'TextureRect',
  'Control',
  'Panel',
  'CanvasLayer',
  'PointLight2D',
  'DirectionalLight2D',
]);

const GODOT_3D_NODE_TYPES = new Set([
  'Node3D',
  'MeshInstance3D',
  'MultiMeshInstance3D',
  'CSGBox3D',
  'CSGSphere3D',
  'CSGCylinder3D',
  'CSGTorus3D',
  'CSGMesh3D',
  'CSGPolygon3D',
  'CSGCombiner3D',
  'CharacterBody3D',
  'RigidBody3D',
  'StaticBody3D',
  'AnimatableBody3D',
  'VehicleBody3D',
  'Area3D',
  'Camera3D',
  'DirectionalLight3D',
  'OmniLight3D',
  'SpotLight3D',
  'CollisionShape3D',
  'WorldEnvironment',
  'GridMap',
  'Sprite3D',
  'Label3D',
  'Skeleton3D',
]);

/**
 * Parses a real Godot 4 `.tscn` scene file into Pixel Engine `SceneData` + `MaterialAsset[]`,
 * resolving `[ext_resource]`, nested `PackedScene` `.tscn` instances, `.glb/.gltf/.obj/.fbx`
 * models, textures, `.tres` materials, `.gd/.cs` scripts, 3D meshes & CSG dimensions, and 2D nodes.
 */
export function parseGodotTscnScene(
  tscnText: string,
  fileName: string,
  defaultMatId: string,
  resolver?: GodotTscnResolverContext,
  sceneResPath?: string
): {
  scene: SceneData;
  extraMaterials: MaterialAsset[];
  detectedDimension: DimensionMode | null;
  uid?: string;
} {
  const sceneId = `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = fileName.replace(/\.tscn$/i, '') || 'CenaImportada';
  const normalizedScenePath = sceneResPath
    ? normalizeResPath(sceneResPath)
    : `res://scenes/${cleanName}.tscn`;

  const depth = resolver?.depth ?? 0;
  const visited = new Set<string>(resolver?.visitedScenes || []);
  visited.add(normalizedScenePath.toLowerCase());

  const extResources = new Map<string, ExtResourceEntry>();
  const subResources = new Map<string, { type: string; props: Record<string, string> }>();
  const nodes: Array<{
    name: string;
    type: string;
    parent: string;
    instanceExtId?: string;
    isIndexOverride?: boolean;
    props: Record<string, string>;
  }> = [];

  let sceneUid: string | undefined;
  let currentBlock:
    | { kind: 'sub'; id: string }
    | { kind: 'node'; idx: number }
    | null = null;
  let lastPropKey: string | null = null;

  for (const rawLine of tscnText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;

    if (line.startsWith('[gd_scene')) {
      sceneUid = parseHeaderAttr(line, 'uid');
      currentBlock = null;
      lastPropKey = null;
      continue;
    }

    if (line.startsWith('[ext_resource')) {
      const id = parseHeaderAttr(line, 'id');
      const type = parseHeaderAttr(line, 'type') || '';
      const path = parseHeaderAttr(line, 'path') || '';
      const uid = parseHeaderAttr(line, 'uid');
      if (id) {
        extResources.set(id, { id, type, path, uid });
      }
      currentBlock = null;
      lastPropKey = null;
      continue;
    }

    if (line.startsWith('[sub_resource')) {
      const id = parseHeaderAttr(line, 'id');
      const type = parseHeaderAttr(line, 'type');
      if (id && type) {
        subResources.set(id, { type, props: {} });
        currentBlock = { kind: 'sub', id };
      } else {
        currentBlock = null;
      }
      lastPropKey = null;
      continue;
    }

    if (line.startsWith('[node')) {
      const name = parseHeaderAttr(line, 'name') || `Node_${nodes.length + 1}`;
      const type = parseHeaderAttr(line, 'type') || '';
      const parent = parseHeaderAttr(line, 'parent') || '';
      const instAttr = line.match(/\binstance\s*=\s*(ExtResource\s*\([^)]+\))/)?.[1];
      const instanceExtId = extractExtResourceId(instAttr);
      const hasIndex = /\bindex\s*=/.test(line);

      nodes.push({
        name,
        type: type || (instanceExtId ? 'PackedSceneInstance' : 'Node3D'),
        parent,
        instanceExtId,
        isIndexOverride: hasIndex && !type && !instanceExtId,
        props: {},
      });
      currentBlock = { kind: 'node', idx: nodes.length - 1 };
      lastPropKey = null;
      continue;
    }

    if (line.startsWith('[')) {
      currentBlock = null;
      lastPropKey = null;
      continue;
    }

    const eq = line.indexOf('=');
    if (eq > 0 && currentBlock && /^[A-Za-z0-9_/:.-]+$/.test(line.slice(0, eq).trim())) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      lastPropKey = k;
      if (currentBlock.kind === 'sub') {
        subResources.get(currentBlock.id)!.props[k] = v;
      } else {
        nodes[currentBlock.idx].props[k] = v;
      }
    } else if (currentBlock && lastPropKey) {
      // Handle multi-line Transform3D / PackedVector / Color definitions
      if (currentBlock.kind === 'sub') {
        subResources.get(currentBlock.id)!.props[lastPropKey] += ' ' + line;
      } else {
        nodes[currentBlock.idx].props[lastPropKey] += ' ' + line;
      }
    }
  }

  // Count 2D vs 3D nodes for accurate dimension detection
  let count2D = 0;
  let count3D = 0;
  for (const n of nodes) {
    if (GODOT_2D_NODE_TYPES.has(n.type)) count2D++;
    else if (GODOT_3D_NODE_TYPES.has(n.type)) count3D++;
  }
  const is2DScene = count2D > 0 && count3D === 0;
  const detectedDimension: DimensionMode | null =
    count3D > 0 ? '3D' : count2D > 0 ? '2D' : null;

  // Build inline StandardMaterial3D / ORMMaterial3D sub-resources
  const extraMaterials: MaterialAsset[] = [];
  const subMatIds = new Map<string, string>();
  subResources.forEach((res, id) => {
    if (
      res.type === 'StandardMaterial3D' ||
      res.type === 'ORMMaterial3D' ||
      res.type === 'SpatialMaterial'
    ) {
      const matId = `mat_godot_${cleanName}_${id}_${Math.random().toString(36).slice(2, 5)}`;
      const matName =
        res.props['resource_name']?.replace(/^["']|["']$/g, '') ||
        `${cleanName}_${id}`;
      const mat = buildMaterialFromGodotProps(
        matId,
        matName,
        res.props,
        extResources,
        resolver,
        `res://materials/${cleanName}_${id}.mat.json`
      );
      extraMaterials.push(mat);
      subMatIds.set(id, matId);
    }
  });

  // Extract WorldEnvironment settings if present
  const environment: EnvironmentSettings = { ...DEFAULT_ENVIRONMENT };
  for (const n of nodes) {
    if (n.type === 'WorldEnvironment') {
      const envSubId = extractSubResourceId(n.props['environment']);
      const envSub = envSubId ? subResources.get(envSubId) : undefined;
      if (envSub) {
        if (envSub.props['fog_enabled'] === 'true') {
          environment.fogEnabled = true;
          const fd = parseFloat(envSub.props['fog_density'] || '0.008');
          if (Number.isFinite(fd)) environment.fogDensity = Math.max(0.001, Math.min(0.08, fd));
          const fc = parseGodotColor(envSub.props['fog_light_color']);
          if (fc) environment.fogColor = fc.hex;
        }
        const exp = parseFloat(envSub.props['tonemap_exposure'] || '');
        if (Number.isFinite(exp) && exp > 0.1 && exp < 3) {
          environment.exposure = exp;
        }
      }
    }
  }

  // Track which parent node paths already have visual children (so physics bodies don't spawn redundant cubes over them)
  const parentPathsWithVisual = new Set<string>();
  const getNodeFullPath = (idx: number, node: (typeof nodes)[number]) => {
    if (idx === 0 && node.parent === '') return '.';
    if (node.parent === '.') return node.name;
    return node.parent ? `${node.parent}/${node.name}` : node.name;
  };
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const isVisual =
      n.type === 'MeshInstance3D' ||
      n.type === 'MultiMeshInstance3D' ||
      n.type.startsWith('CSG') ||
      n.type === 'Sprite2D' ||
      n.type === 'AnimatedSprite2D' ||
      n.type === 'Sprite3D' ||
      n.type === 'ColorRect' ||
      n.type === 'TextureRect' ||
      n.type === 'Polygon2D' ||
      Boolean(n.instanceExtId);
    if (isVisual && n.parent) {
      parentPathsWithVisual.add(n.parent);
    }
  }

  const resolveMaterialRef = (raw?: string): string | undefined => {
    if (!raw) return undefined;
    const subId = extractSubResourceId(raw);
    if (subId && subMatIds.has(subId)) return subMatIds.get(subId);
    const extId = extractExtResourceId(raw);
    if (extId && resolver) {
      const m = resolveByPathOrUid(
        extResources.get(extId),
        resolver.materialsByPath,
        resolver.materialsByName,
        resolver.uidToResPath
      );
      if (m) return m.id;
    }
    return undefined;
  };

  const resolveTextureRef = (raw?: string): TextureAsset | undefined => {
    if (!raw || !resolver) return undefined;
    const extId = extractExtResourceId(raw);
    if (!extId) return undefined;
    return resolveByPathOrUid(
      extResources.get(extId),
      resolver.texturesByPath,
      resolver.texturesByName,
      resolver.uidToResPath
    );
  };

  const resolveScriptRef = (raw?: string): ScriptAsset | undefined => {
    if (!raw || !resolver) return undefined;
    const extId = extractExtResourceId(raw);
    if (!extId) return undefined;
    return resolveByPathOrUid(
      extResources.get(extId),
      resolver.scriptsByPath,
      resolver.scriptsByName,
      resolver.uidToResPath
    );
  };

  const objects: GameObject[] = [];
  const pathToObjId = new Map<string, string>();
  const pxToWorld = 1 / 64;
  const vpCenterX = (resolver?.viewportWidth ?? 1152) * 0.5;
  const vpCenterY = (resolver?.viewportHeight ?? 648) * 0.5;

  nodes.forEach((node, idx) => {
    const isRootContainer = idx === 0 && node.parent === '';
    const fullPath = getNodeFullPath(idx, node);

    // Ignore internal override-only blocks for instanced children
    if (node.isIndexOverride) {
      return;
    }

    // Attach CollisionShape3D / CollisionShape2D onto parent GameObject
    if ((node.type === 'CollisionShape3D' || node.type === 'CollisionShape2D') && node.parent) {
      const parentId = pathToObjId.get(node.parent);
      const parentObj = objects.find((o) => o.id === parentId);
      const shapeRef = extractSubResourceId(node.props['shape']);
      const subShape = shapeRef ? subResources.get(shapeRef) : undefined;
      if (parentObj) {
        const isTrigger = parentObj.tag === 'Trigger';
        if (subShape?.type === 'SphereShape3D' || subShape?.type === 'CircleShape2D') {
          const rawR = parseFloat(subShape.props['radius'] || '0.5') || 0.5;
          const r = subShape.type === 'CircleShape2D' ? rawR * pxToWorld : rawR;
          parentObj.collider = {
            shape: 'sphere',
            size: { x: r * 2, y: r * 2, z: r * 2 },
            radius: r,
            isTrigger,
          };
        } else if (subShape?.type === 'CapsuleShape3D' || subShape?.type === 'CapsuleShape2D') {
          const mult = subShape.type === 'CapsuleShape2D' ? pxToWorld : 1;
          const r = (parseFloat(subShape.props['radius'] || '0.4') || 0.4) * mult;
          const h = (parseFloat(subShape.props['height'] || '1.8') || 1.8) * mult;
          parentObj.collider = {
            shape: 'capsule',
            size: { x: r * 2, y: h, z: r * 2 },
            radius: r,
            height: h,
            isTrigger,
          };
        } else if (subShape?.type === 'RectangleShape2D') {
          const sz2 = parseVector2Tuple(subShape.props['size']);
          parentObj.collider = {
            shape: 'box',
            size: sz2
              ? { x: Math.max(0.1, sz2[0] * pxToWorld), y: Math.max(0.1, sz2[1] * pxToWorld), z: 1 }
              : { x: 1, y: 1, z: 1 },
            radius: 0.5,
            isTrigger,
          };
        } else if (subShape?.type === 'WorldBoundaryShape3D') {
          parentObj.collider = {
            shape: 'box',
            size: { x: 100, y: 0.2, z: 100 },
            radius: 0.5,
            isTrigger,
          };
        } else {
          const sz = parseVector3Tuple(subShape?.props['size']);
          parentObj.collider = {
            shape: 'box',
            size: sz ? { x: sz[0], y: sz[1], z: sz[2] } : { x: 1, y: 1, z: 1 },
            radius: 0.5,
            isTrigger,
          };
        }
      }
      return;
    }

    // Skip non-visual WorldEnvironment node after extracting its settings above
    if (node.type === 'WorldEnvironment') return;

    // Skip bare scene root container when top-level
    if (
      isRootContainer &&
      !node.instanceExtId &&
      (node.type === 'Node3D' || node.type === 'Node2D' || node.type === 'Node' || node.type === 'Control')
    ) {
      return;
    }

    const id = `obj_${Date.now()}_${depth}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    pathToObjId.set(fullPath, id);

    // Parse 3D or 2D transform cleanly
    const isNode2D = is2DScene || GODOT_2D_NODE_TYPES.has(node.type);
    const t3d = node.props['transform'] ? parseTransform3D(node.props['transform']) : null;
    const pos3 = parseVector3Tuple(node.props['position']);
    const rot3 = parseVector3Tuple(node.props['rotation']); // radians in Godot 4
    const scl3 = parseVector3Tuple(node.props['scale']);
    const pos2 = parseVector2Tuple(node.props['position']);
    const scl2 = parseVector2Tuple(node.props['scale']);
    const rot2Rad = node.props['rotation'] && !rot3 ? parseFloat(node.props['rotation']) : NaN;

    let position = { x: 0, y: 0, z: 0 };
    let rotation = { x: 0, y: 0, z: 0 };
    let scale = { x: 1, y: 1, z: 1 };

    if (t3d) {
      position = { x: t3d.position[0], y: t3d.position[1], z: t3d.position[2] };
      rotation = { x: t3d.rotation[0], y: t3d.rotation[1], z: t3d.rotation[2] };
      scale = { x: t3d.scale[0], y: t3d.scale[1], z: t3d.scale[2] };
    } else if (isNode2D) {
      const isTopChild = !node.parent || node.parent === '.';
      if (pos2) {
        position = {
          x: Number(((pos2[0] - (isTopChild && depth === 0 ? vpCenterX : 0)) * pxToWorld).toFixed(3)),
          y: Number(((-(pos2[1] - (isTopChild && depth === 0 ? vpCenterY : 0))) * pxToWorld).toFixed(3)),
          z: 0,
        };
      } else if (
        node.props['offset_left'] ||
        node.props['offset_top'] ||
        node.props['offset_right'] ||
        node.props['offset_bottom']
      ) {
        const l = parseFloat(node.props['offset_left'] || '0') || 0;
        const t = parseFloat(node.props['offset_top'] || '0') || 0;
        const r = parseFloat(node.props['offset_right'] || String(l + 64)) || l + 64;
        const b = parseFloat(node.props['offset_bottom'] || String(t + 64)) || t + 64;
        const w = Math.max(8, Math.abs(r - l));
        const h = Math.max(8, Math.abs(b - t));
        position = {
          x: Number((((l + w * 0.5) - (isTopChild && depth === 0 ? vpCenterX : 0)) * pxToWorld).toFixed(3)),
          y: Number((-((t + h * 0.5) - (isTopChild && depth === 0 ? vpCenterY : 0)) * pxToWorld).toFixed(3)),
          z: 0,
        };
        scale = {
          x: Number((w * pxToWorld).toFixed(3)),
          y: Number((h * pxToWorld).toFixed(3)),
          z: 1,
        };
      }
      if (Number.isFinite(rot2Rad)) {
        rotation = { x: 0, y: 0, z: Number(((-rot2Rad * 180) / Math.PI).toFixed(2)) };
      }
      if (scl2) {
        scale = {
          x: Math.max(0.01, Number((scale.x * Math.abs(scl2[0])).toFixed(3))),
          y: Math.max(0.01, Number((scale.y * Math.abs(scl2[1])).toFixed(3))),
          z: 1,
        };
      }
    } else {
      if (pos3) position = { x: pos3[0], y: pos3[1], z: pos3[2] };
      if (rot3) {
        rotation = {
          x: Number(THREE.MathUtils.radToDeg(rot3[0]).toFixed(2)),
          y: Number(THREE.MathUtils.radToDeg(rot3[1]).toFixed(2)),
          z: Number(THREE.MathUtils.radToDeg(rot3[2]).toFixed(2)),
        };
      }
      if (scl3) {
        scale = {
          x: Math.max(0.001, Math.abs(scl3[0])),
          y: Math.max(0.001, Math.abs(scl3[1])),
          z: Math.max(0.001, Math.abs(scl3[2])),
        };
      }
    }

    const parentId =
      node.parent && node.parent !== '.' ? pathToObjId.get(node.parent) || null : null;

    const go: GameObject = {
      id,
      name: node.name,
      parentId,
      active: node.props['visible'] !== 'false',
      tag: 'Untagged',
      transform: { position, rotation, scale },
    };

    // Attach external GDScript / C# script if referenced
    const scriptAsset = resolveScriptRef(node.props['script']);
    if (scriptAsset) {
      go.script = { scriptId: scriptAsset.id, enabled: true };
    }

    // 1. PackedScene / Imported 3D model instances (`instance=ExtResource("...")`)
    if (node.instanceExtId && resolver) {
      const ext = extResources.get(node.instanceExtId);
      const modelHit = resolveByPathOrUid(
        ext,
        resolver.modelsByPath,
        resolver.modelsByName,
        resolver.uidToResPath
      );
      if (modelHit) {
        go.mesh = {
          geometry: 'imported_model',
          modelId: modelHit.id,
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
          useModelMaterials: true,
          normalizeScale: false,
          importScale: resolver.importScale || 1,
        };
        objects.push(go);
        return;
      }

      const subSceneHit = resolveByPathOrUid(
        ext,
        resolver.rawScenesByPath,
        resolver.rawScenesByName,
        resolver.uidToResPath
      );
      if (subSceneHit && depth < 6 && !visited.has(subSceneHit.resPath.toLowerCase())) {
        objects.push(go);
        const subParsed = parseGodotTscnScene(
          subSceneHit.text,
          subSceneHit.fileName,
          defaultMatId,
          {
            ...resolver,
            depth: depth + 1,
            visitedScenes: visited,
          },
          subSceneHit.resPath
        );
        extraMaterials.push(...subParsed.extraMaterials);
        for (const childObj of subParsed.scene.objects) {
          if (childObj.parentId === null) {
            childObj.parentId = go.id;
          }
          objects.push(childObj);
        }
        return;
      }

      // Check if an unparsed 3D path is referenced — leave clean node container
      objects.push(go);
      return;
    }

    // 2. Lights
    if (
      node.type === 'DirectionalLight3D' ||
      node.type === 'OmniLight3D' ||
      node.type === 'SpotLight3D'
    ) {
      const lCol = parseGodotColor(node.props['light_color']);
      go.tag = 'Light';
      go.light = {
        kind:
          node.type === 'DirectionalLight3D'
            ? 'directional'
            : node.type === 'SpotLight3D'
              ? 'spot'
              : 'point',
        color: lCol?.hex || '#ffffff',
        intensity: parseFloat(node.props['light_energy'] || '1.5') || 1.5,
        distance: parseFloat(node.props['omni_range'] || node.props['spot_range'] || '25') || 25,
        angle: parseFloat(node.props['spot_angle'] || '45') || 45,
        castShadow: node.props['shadow_enabled'] !== 'false',
      };
    }
    // 3. Cameras
    else if (node.type === 'Camera3D' || node.type === 'Camera2D') {
      go.tag = 'MainCamera';
      const isOrtho = node.type === 'Camera2D' || node.props['projection'] === '1';
      go.camera = {
        projection: isOrtho ? 'orthographic' : 'perspective',
        fov: parseFloat(node.props['fov'] || '65') || 65,
        orthoSize: parseFloat(node.props['size'] || '8') || 8,
        near: parseFloat(node.props['near'] || '0.1') || 0.1,
        far: parseFloat(node.props['far'] || '1200') || 1200,
        isMain: node.props['current'] !== 'false',
      };
    }
    // 4. MeshInstance3D / MultiMeshInstance3D / CSG3D
    else if (
      node.type === 'MeshInstance3D' ||
      node.type === 'MultiMeshInstance3D' ||
      node.type === 'CSGBox3D' ||
      node.type === 'CSGSphere3D' ||
      node.type === 'CSGCylinder3D' ||
      node.type === 'CSGTorus3D' ||
      node.type === 'CSGMesh3D' ||
      node.type === 'CSGPolygon3D'
    ) {
      const meshRaw = node.props['mesh'];
      const meshExtId = extractExtResourceId(meshRaw);
      const meshModel =
        meshExtId && resolver
          ? resolveByPathOrUid(
              extResources.get(meshExtId),
              resolver.modelsByPath,
              resolver.modelsByName,
              resolver.uidToResPath
            )
          : undefined;

      const meshSubId = extractSubResourceId(meshRaw);
      const subMesh = meshSubId ? subResources.get(meshSubId) : undefined;

      const matId =
        resolveMaterialRef(node.props['material_override']) ||
        resolveMaterialRef(node.props['surface_material_override/0']) ||
        resolveMaterialRef(node.props['material']) ||
        resolveMaterialRef(subMesh?.props['material']) ||
        defaultMatId;

      if (meshModel) {
        go.mesh = {
          geometry: 'imported_model',
          modelId: meshModel.id,
          materialId: matId,
          castShadow: node.props['cast_shadow'] !== '0',
          receiveShadow: true,
          useModelMaterials: matId === defaultMatId,
          normalizeScale: false,
          importScale: resolver?.importScale || 1,
        };
      } else {
        let geometry: GeometryKind = 'box';
        if (node.type === 'CSGSphere3D' || subMesh?.type === 'SphereMesh') {
          geometry = 'sphere';
          const r = parseFloat(node.props['radius'] || subMesh?.props['radius'] || '0.5') || 0.5;
          const h = parseFloat(subMesh?.props['height'] || String(r * 2)) || r * 2;
          go.transform.scale.x *= r * 2;
          go.transform.scale.y *= h;
          go.transform.scale.z *= r * 2;
        } else if (node.type === 'CSGCylinder3D' || subMesh?.type === 'CylinderMesh') {
          const isCone =
            node.props['cone'] === 'true' ||
            parseFloat(subMesh?.props['top_radius'] ?? '0.5') <= 0.01;
          geometry = isCone ? 'cone' : 'cylinder';
          const r =
            parseFloat(
              node.props['radius'] ||
                subMesh?.props['bottom_radius'] ||
                subMesh?.props['top_radius'] ||
                '0.5'
            ) || 0.5;
          const h = parseFloat(node.props['height'] || subMesh?.props['height'] || '1') || 1;
          go.transform.scale.x *= r * 2;
          go.transform.scale.y *= h;
          go.transform.scale.z *= r * 2;
        } else if (subMesh?.type === 'CapsuleMesh') {
          geometry = 'capsule';
          const r = parseFloat(subMesh.props['radius'] || '0.5') || 0.5;
          const h = parseFloat(subMesh.props['height'] || '2') || 2;
          go.transform.scale.x *= r / 0.35;
          go.transform.scale.y *= h / 1.4;
          go.transform.scale.z *= r / 0.35;
        } else if (subMesh?.type === 'PlaneMesh' || subMesh?.type === 'QuadMesh') {
          geometry = subMesh.type === 'QuadMesh' ? 'sprite2d' : 'plane';
          const sz2 = parseVector2Tuple(subMesh.props['size']);
          if (sz2) {
            go.transform.scale.x *= sz2[0];
            if (subMesh.type === 'QuadMesh') go.transform.scale.y *= sz2[1];
            else go.transform.scale.z *= sz2[1];
          } else {
            // Godot PlaneMesh defaults to 2x2m
            go.transform.scale.x *= 2;
            if (subMesh.type === 'QuadMesh') go.transform.scale.y *= 1;
            else go.transform.scale.z *= 2;
          }
        } else if (node.type === 'CSGTorus3D' || subMesh?.type === 'TorusMesh') {
          geometry = 'torus';
          const outer = parseFloat(node.props['outer_radius'] || subMesh?.props['outer_radius'] || '1') || 1;
          go.transform.scale.x *= outer;
          go.transform.scale.y *= outer;
          go.transform.scale.z *= outer;
        } else if (subMesh?.type === 'PrismMesh') {
          geometry = 'cone';
          const sz3 = parseVector3Tuple(subMesh.props['size']);
          if (sz3) {
            go.transform.scale.x *= sz3[0];
            go.transform.scale.y *= sz3[1];
            go.transform.scale.z *= sz3[2];
          }
        } else {
          // BoxMesh / CSGBox3D / CSGPolygon3D
          geometry = 'box';
          const sz3 = parseVector3Tuple(node.props['size'] || subMesh?.props['size']);
          if (sz3) {
            go.transform.scale.x *= sz3[0];
            go.transform.scale.y *= sz3[1];
            go.transform.scale.z *= sz3[2];
          }
        }

        // Tag huge flat meshes nicely so clicking them feels natural
        if (
          (geometry === 'plane' || (geometry === 'box' && go.transform.scale.y <= 1.2)) &&
          go.transform.scale.x >= 18 &&
          go.transform.scale.z >= 18 &&
          /floor|ground|chao|terrain|base|plane/i.test(node.name)
        ) {
          go.tag = 'Ground';
        }

        go.mesh = {
          geometry,
          materialId: matId,
          castShadow: node.props['cast_shadow'] !== '0',
          receiveShadow: true,
        };
      }
    }
    // 5. 3D Sprite3D / GridMap
    else if (node.type === 'Sprite3D') {
      const tex = resolveTextureRef(node.props['texture']);
      const pxSize = parseFloat(node.props['pixel_size'] || '0.01') || 0.01;
      if (tex?.width && tex?.height) {
        go.transform.scale.x *= tex.width * pxSize;
        go.transform.scale.y *= tex.height * pxSize;
      }
      go.mesh = {
        geometry: 'sprite2d',
        materialId: defaultMatId,
        textureId: tex?.id,
        castShadow: false,
        receiveShadow: true,
        doubleSided: true,
      };
    }
    // 6. 2D Visual nodes (Sprite2D, AnimatedSprite2D, TextureRect, ColorRect, Polygon2D, Panel)
    else if (
      node.type === 'Sprite2D' ||
      node.type === 'AnimatedSprite2D' ||
      node.type === 'TextureRect' ||
      node.type === 'ColorRect' ||
      node.type === 'Polygon2D' ||
      node.type === 'Panel'
    ) {
      const tex = resolveTextureRef(node.props['texture']);
      const modCol =
        parseGodotColor(node.props['color']) ||
        parseGodotColor(node.props['modulate']) ||
        parseGodotColor(node.props['self_modulate']);

      let matId = defaultMatId;
      if (modCol) {
        const cmId = `mat_2d_${cleanName}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
        extraMaterials.push({
          id: cmId,
          name: `${node.name}_Color`,
          color: modCol.hex,
          roughness: 0.9,
          metalness: 0,
          emissive: '#000000',
          emissiveIntensity: 0,
          opacity: modCol.alpha,
          clearcoat: 0,
          wireframe: false,
          doubleSided: true,
          shaderPreset: 'standard',
          vertexShader: DEFAULT_VERTEX_SHADER,
          fragmentShader: DEFAULT_FRAGMENT_SHADER,
        });
        matId = cmId;
      }

      if (tex?.width && tex?.height && node.type !== 'TextureRect') {
        go.transform.scale.x *= tex.width * pxToWorld;
        go.transform.scale.y *= tex.height * pxToWorld;
      }

      go.mesh = {
        geometry: 'sprite2d',
        materialId: matId,
        textureId: tex?.id,
        castShadow: false,
        receiveShadow: false,
        doubleSided: true,
      };
    }
    // 7. 3D Physics Bodies & Area3D
    else if (
      node.type === 'CharacterBody3D' ||
      node.type === 'RigidBody3D' ||
      node.type === 'StaticBody3D' ||
      node.type === 'AnimatableBody3D' ||
      node.type === 'VehicleBody3D' ||
      node.type === 'Area3D'
    ) {
      if (node.type === 'CharacterBody3D' || /player|hero|jogador/i.test(node.name)) {
        go.tag = 'Player';
      } else if (node.type === 'Area3D') {
        go.tag = 'Trigger';
      }

      if (node.type !== 'Area3D') {
        go.rigidbody = {
          enabled: true,
          bodyType:
            node.type === 'StaticBody3D'
              ? 'static'
              : node.type === 'AnimatableBody3D'
                ? 'kinematic'
                : 'dynamic',
          mass: parseFloat(node.props['mass'] || '1') || 1,
          useGravity: node.type !== 'StaticBody3D' && node.type !== 'AnimatableBody3D',
          drag: 0.1,
          bounciness: 0.12,
        };
      }

      go.collider = {
        shape: node.type === 'CharacterBody3D' ? 'capsule' : 'box',
        size: { x: 1, y: node.type === 'CharacterBody3D' ? 1.8 : 1, z: 1 },
        radius: 0.45,
        height: 1.8,
        isTrigger: node.type === 'Area3D',
      };

      // Only add fallback mesh if this physics body does NOT already have a child visual mesh/instance
      const hasChildVisual = parentPathsWithVisual.has(fullPath);
      if (!hasChildVisual && node.type !== 'Area3D') {
        go.mesh = {
          geometry: node.type === 'CharacterBody3D' ? 'capsule' : 'box',
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
        };
      }
    }
    // 8. 2D Physics Bodies & Area2D
    else if (
      node.type === 'CharacterBody2D' ||
      node.type === 'RigidBody2D' ||
      node.type === 'StaticBody2D' ||
      node.type === 'AnimatableBody2D' ||
      node.type === 'Area2D'
    ) {
      if (node.type === 'CharacterBody2D' || /player|hero|jogador/i.test(node.name)) {
        go.tag = 'Player';
      } else if (node.type === 'Area2D') {
        go.tag = 'Trigger';
      }
      if (node.type !== 'Area2D') {
        go.rigidbody = {
          enabled: true,
          bodyType:
            node.type === 'StaticBody2D'
              ? 'static'
              : node.type === 'AnimatableBody2D'
                ? 'kinematic'
                : 'dynamic',
          mass: parseFloat(node.props['mass'] || '1') || 1,
          useGravity: node.type !== 'StaticBody2D' && node.type !== 'AnimatableBody2D',
          drag: 0.12,
          bounciness: 0.08,
        };
      }
      go.collider = {
        shape: 'box',
        size: { x: 1, y: 1, z: 1 },
        radius: 0.5,
        isTrigger: node.type === 'Area2D',
      };
      if (!parentPathsWithVisual.has(fullPath) && node.type !== 'Area2D') {
        go.mesh = {
          geometry: 'sprite2d',
          materialId: defaultMatId,
          castShadow: false,
          receiveShadow: false,
          doubleSided: true,
        };
      }
    }

    objects.push(go);
  });

  return {
    scene: {
      id: sceneId,
      name: cleanName,
      objects,
      environment,
      resourcePath: normalizedScenePath,
    },
    extraMaterials,
    detectedDimension,
    uid: sceneUid,
  };
}

export interface ImportInspectionSummary {
  kind: 'pixel_json' | 'bm_bundle' | 'godot_project' | 'zip_bundle' | 'asset_batch';
  title: string;
  totalRawFiles: number;
  detectedFiles: {
    scenes: string[];
    models: string[];
    textures: string[];
    animations: string[];
    scripts: string[];
    chunks: string[];
    other: string[];
  };
  godotConfig?: GodotProjectConfigParsed;
}

export async function inspectFilesForGodotImport(
  fileList: FileList
): Promise<ImportInspectionSummary> {
  const files = Array.from(fileList);
  const summary: ImportInspectionSummary = {
    kind: 'asset_batch',
    title: files.length === 1 ? files[0].name : `${files.length} arquivos selecionados`,
    totalRawFiles: 0,
    detectedFiles: {
      scenes: [],
      models: [],
      textures: [],
      animations: [],
      scripts: [],
      chunks: [],
      other: [],
    },
  };

  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.bm')) {
    const { project, manifest, entries } = await importBmFileToProject(files[0]);
    summary.kind = 'bm_bundle';
    summary.title = project.name || files[0].name;
    summary.totalRawFiles = manifest?.rawFileCount ?? (project.projectFiles?.length || entries.length);
    summary.detectedFiles.scenes = project.scenes.map((s) => `${s.name}.tscn`);
    summary.detectedFiles.models = (project.models || []).map((m) => m.name);
    summary.detectedFiles.textures = (project.textures || []).map((t) => t.name);
    summary.detectedFiles.animations = (project.animations || []).map((a) => a.name);
    summary.detectedFiles.scripts = project.scripts.map((s) => s.name);
    summary.detectedFiles.other = (project.projectFiles || []).map((f) => f.path);
    return summary;
  }

  const classify = (path: string) => {
    const lower = path.toLowerCase();
    summary.totalRawFiles++;
    if (lower.endsWith('.tscn') || lower.endsWith('.tscn.json') || lower.endsWith('.scn')) {
      summary.detectedFiles.scenes.push(path);
    } else if (/\.(fbx|obj|gltf|glb)$/.test(lower)) {
      summary.detectedFiles.models.push(path);
    } else if (/\.(png|jpe?g|webp|bmp|svg)$/.test(lower)) {
      summary.detectedFiles.textures.push(path);
    } else if (lower.endsWith('.anim.json')) {
      summary.detectedFiles.animations.push(path);
    } else if (/\.(cs|js|gd|gdshader|shader)$/.test(lower)) {
      summary.detectedFiles.scripts.push(path);
    } else if (/chunk_.*\.json$/.test(lower)) {
      summary.detectedFiles.chunks.push(path);
    } else {
      summary.detectedFiles.other.push(path);
    }
  };

  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    summary.kind = 'zip_bundle';
    const zip = await JSZip.loadAsync(files[0]);
    const validPaths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
    const relMap = stripCommonRootPrefix(validPaths);
    for (const path of validPaths) {
      const rel = relMap.get(path) || path;
      if (shouldSkipGodotInternalCache(rel)) continue;
      const entry = zip.files[path];
      const lower = rel.toLowerCase();
      if (lower === 'project.godot' || lower.endsWith('/project.godot')) {
        summary.kind = 'godot_project';
        const txt = await entry.async('string');
        summary.godotConfig = parseGodotProjectIni(txt);
        summary.title = summary.godotConfig.name;
        summary.totalRawFiles++;
        summary.detectedFiles.other.push(rel);
      } else if (lower.endsWith('.pixelproj.json')) {
        summary.kind = 'pixel_json';
        summary.totalRawFiles++;
      } else {
        classify(rel);
      }
    }
    return summary;
  }

  const rawPaths = files.map(
    (f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
  );
  const relMap = stripCommonRootPrefix(rawPaths);

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const rel = relMap.get(rawPaths[i]) || f.name;
    if (shouldSkipGodotInternalCache(rel)) continue;
    const lower = rel.toLowerCase();
    if (lower === 'project.godot' || lower.endsWith('/project.godot')) {
      summary.kind = 'godot_project';
      summary.godotConfig = parseGodotProjectIni(await f.text());
      summary.title = summary.godotConfig.name;
      summary.totalRawFiles++;
      summary.detectedFiles.other.push(rel);
    } else if (lower.endsWith('.pixelproj.json') || (files.length === 1 && lower.endsWith('.json'))) {
      summary.kind = 'pixel_json';
      summary.totalRawFiles++;
    } else {
      classify(rel);
    }
  }

  return summary;
}

export interface ImportedAssetBundleResult {
  project?: ProjectData;
  models: ModelAsset[];
  textures: TextureAsset[];
  animations: AnimationClipAsset[];
  scripts: ScriptAsset[];
  scenes: SceneData[];
  extraMaterials: MaterialAsset[];
  plugins: EnginePluginAsset[];
  /** Every raw source file preserved losslessly at its res:// path */
  projectFiles: ProjectFileEntry[];
}

function scoreSceneVisuals(scene: SceneData): number {
  let score = 0;
  for (const o of scene.objects) {
    if (!o.active) continue;
    if (o.mesh) score += 4;
    if (o.terrain) score += 6;
    if (o.light) score += 1;
    if (o.camera) score += 1;
    if (o.rigidbody) score += 1;
  }
  return score;
}

function buildFallbackSceneObjectsFromAssets(
  models: ModelAsset[],
  textures: TextureAsset[],
  defaultMatId: string,
  dimension: DimensionMode,
  importScale: number
): GameObject[] {
  const objs: GameObject[] = [];
  const now = Date.now();

  if (models.length > 0) {
    const maxStage = Math.min(models.length, 24);
    const cols = Math.ceil(Math.sqrt(maxStage));
    const spacing = 4.0;
    for (let i = 0; i < maxStage; i++) {
      const m = models[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      objs.push({
        id: `obj_imp_m_${now}_${i}`,
        name: m.name.replace(/\.[^.]+$/, ''),
        parentId: null,
        active: true,
        tag: 'Untagged',
        transform: {
          position: {
            x: (col - (cols - 1) * 0.5) * spacing,
            y: 0,
            z: (row - (Math.ceil(maxStage / cols) - 1) * 0.5) * spacing,
          },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        mesh: {
          geometry: 'imported_model',
          modelId: m.id,
          materialId: m.primaryMaterialId || defaultMatId,
          subMeshMaterials: m.defaultSubMeshMaterialIds
            ? { ...m.defaultSubMeshMaterialIds }
            : undefined,
          castShadow: true,
          receiveShadow: true,
          useModelMaterials: true,
          normalizeScale: true,
          importScale: importScale || 1,
        },
      });
    }
    return objs;
  }

  if (dimension === '2D' && textures.length > 0) {
    const maxStage = Math.min(textures.length, 16);
    const cols = Math.ceil(Math.sqrt(maxStage));
    const spacing = 2.6;
    for (let i = 0; i < maxStage; i++) {
      const t = textures[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const aspect = t.width && t.height ? t.width / Math.max(1, t.height) : 1;
      objs.push({
        id: `obj_imp_t_${now}_${i}`,
        name: t.name.replace(/\.[^.]+$/, ''),
        parentId: null,
        active: true,
        tag: 'Untagged',
        transform: {
          position: {
            x: (col - (cols - 1) * 0.5) * spacing,
            y: -(row - (Math.ceil(maxStage / cols) - 1) * 0.5) * spacing,
            z: 0,
          },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: Math.min(3, Math.max(0.5, aspect * 1.6)), y: 1.6, z: 1 },
        },
        mesh: {
          geometry: 'sprite2d',
          materialId: defaultMatId,
          textureId: t.id,
          castShadow: false,
          receiveShadow: false,
          doubleSided: true,
        },
      });
    }
  }

  return objs;
}

/**
 * Executes a full 2-pass lossless Godot 4 / .bm / ZIP / Folder / Asset import.
 * Pass 1 collects raw res:// files, models (.glb/.gltf/.obj/.fbx), textures (.png/.jpg/.webp/.bmp/.svg),
 * scripts (.gd/.cs/.js), animations, and raw .tres/.tscn texts.
 * Pass 2 resolves `.tres` materials and parses all `.tscn` scenes with complete `[ext_resource]`,
 * nested `PackedScene` instancing, UID lookup, and `application/run/main_scene` activation.
 */
export async function executeGodotImport(
  fileList: FileList,
  options: GodotImportOptions
): Promise<ImportedAssetBundleResult> {
  const files = Array.from(fileList);

  // Direct `.bm` bundle import
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.bm')) {
    const { project } = await importBmFileToProject(files[0]);
    return {
      project,
      models: project.models || [],
      textures: project.textures || [],
      animations: project.animations || [],
      scripts: project.scripts || [],
      scenes: project.scenes || [],
      extraMaterials: project.materials || [],
      plugins: project.plugins || [],
      projectFiles: project.projectFiles || [],
    };
  }

  const result: ImportedAssetBundleResult = {
    models: [],
    textures: [],
    animations: [],
    scripts: [],
    scenes: [],
    extraMaterials: [],
    plugins: [],
    projectFiles: [],
  };

  const baseMaterials = createDefaultMaterials();
  const defaultMatId = baseMaterials[0].id;

  const rawTresFiles: Array<{ resPath: string; text: string }> = [];
  const rawTscnFiles: Array<{ resPath: string; fileName: string; text: string; uid?: string }> = [];
  const uidToResPath = new Map<string, string>();
  const modelsByPath = new Map<string, ModelAsset>();
  const modelsByName = new Map<string, ModelAsset>();
  const texturesByPath = new Map<string, TextureAsset>();
  const texturesByName = new Map<string, TextureAsset>();
  const scriptsByPath = new Map<string, ScriptAsset>();
  const scriptsByName = new Map<string, ScriptAsset>();
  const depImageDataUrls = new Map<string, string>();
  const depBinaryDataUrls = new Map<string, string>();
  const depMtlTexts = new Map<string, string>();
  const depTextureAssets = new Map<string, TextureAsset>();
  const pendingModelEntries: Array<{
    cleanRel: string;
    resPath: string;
    shortName: string;
    parentDir: string;
    blob: Blob;
  }> = [];

  const processPass1File = async (relPath: string, getBlob: () => Promise<Blob>) => {
    const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const resPath = normalizeResPath(cleanRel);
    const lower = cleanRel.toLowerCase();
    const shortName = cleanRel.split('/').pop() || cleanRel;
    const parentDir = cleanRel.includes('/')
      ? `res://${cleanRel.slice(0, cleanRel.lastIndexOf('/'))}`
      : options.destinationFolder;

    if (lower.endsWith('.pixelproj.json')) {
      const txt = await (await getBlob()).text();
      const parsed = JSON.parse(txt) as ProjectData;
      if (parsed && Array.isArray(parsed.scenes)) {
        result.project = {
          ...parsed,
          id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          updatedAt: new Date().toISOString(),
          settings: createDefaultProjectSettings(parsed.settings),
        };
      }
      return;
    }

    // Track Godot `.import` companion files to map `uid="uid://..."` -> real source `res://` path!
    if (lower.endsWith('.import')) {
      const txt = await (await getBlob()).text();
      const uidMatch = txt.match(/\buid\s*=\s*"(uid:\/\/[^"]+)"/);
      const srcMatch = txt.match(/\bsource_file\s*=\s*"(res:\/\/[^"]+)"/);
      if (uidMatch) {
        const target = srcMatch?.[1] || resPath.replace(/\.import$/i, '');
        uidToResPath.set(uidMatch[1].toLowerCase(), normalizeResPath(target));
      }
      return;
    }

    if (lower.endsWith('.uid')) {
      const txt = (await (await getBlob()).text()).trim();
      if (txt.startsWith('uid://')) {
        uidToResPath.set(txt.toLowerCase(), resPath.replace(/\.uid$/i, ''));
      }
      return;
    }

    if (lower.endsWith('.tscn')) {
      const txt = await (await getBlob()).text();
      const header = txt.split(/\r?\n/).find((l) => l.trim().startsWith('[gd_scene'));
      const uid = header ? parseHeaderAttr(header, 'uid') : undefined;
      if (uid) uidToResPath.set(uid.toLowerCase(), resPath);
      rawTscnFiles.push({ resPath, fileName: shortName, text: txt, uid });
      return;
    }

    if (lower.endsWith('.tres')) {
      const txt = await (await getBlob()).text();
      const header = txt.split(/\r?\n/).find((l) => l.trim().startsWith('[gd_resource'));
      const uid = header ? parseHeaderAttr(header, 'uid') : undefined;
      if (uid) uidToResPath.set(uid.toLowerCase(), resPath);
      rawTresFiles.push({ resPath, text: txt });
      return;
    }

    if (/\.(fbx|obj|gltf|glb)$/.test(lower)) {
      // Defer model parsing until Pass 1 finishes collecting all companion .bin, .mtl, .tga, and textures
      const blob = await getBlob();
      pendingModelEntries.push({ cleanRel, resPath, shortName, parentDir, blob });
      return;
    }

    if (lower.endsWith('.mtl')) {
      const txt = await (await getBlob()).text();
      depMtlTexts.set(cleanRel.toLowerCase(), txt);
      if (!depMtlTexts.has(shortName.toLowerCase())) {
        depMtlTexts.set(shortName.toLowerCase(), txt);
      }
      return;
    }

    if (lower.endsWith('.bin')) {
      const buf = await (await getBlob()).arrayBuffer();
      const dUrl = arrayBufferToDataUrl(buf, 'application/octet-stream');
      depBinaryDataUrls.set(cleanRel.toLowerCase(), dUrl);
      if (!depBinaryDataUrls.has(shortName.toLowerCase())) {
        depBinaryDataUrls.set(shortName.toLowerCase(), dUrl);
      }
      return;
    }

    if (/\.(png|jpe?g|webp|bmp|svg|tga)$/.test(lower)) {
      const blob = await getBlob();
      const texDir = cleanRel.includes('/') ? parentDir : 'res://textures';
      let tex: TextureAsset | null = null;
      if (lower.endsWith('.tga')) {
        const buf = await blob.arrayBuffer();
        const pngDataUrl = convertTgaBufferToPngDataUrl(buf);
        if (pngDataUrl) {
          tex = {
            id: `tex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: shortName.replace(/\.tga$/i, '.png'),
            dataUrl: pngDataUrl,
            width: 0,
            height: 0,
            filter: options.textureFilter,
            resourcePath: resPath,
          };
        }
      } else {
        const mime = guessImageMime(shortName);
        const file = new File([blob], shortName, { type: blob.type || mime });
        tex = await importTextureFile(file, options.textureFilter, texDir);
        tex.resourcePath = resPath;
      }
      if (tex) {
        result.textures.push(tex);
        texturesByPath.set(resPath.toLowerCase(), tex);
        texturesByName.set(shortName.toLowerCase(), tex);
        depImageDataUrls.set(cleanRel.toLowerCase(), tex.dataUrl);
        depTextureAssets.set(cleanRel.toLowerCase(), tex);
        if (!depImageDataUrls.has(shortName.toLowerCase())) {
          depImageDataUrls.set(shortName.toLowerCase(), tex.dataUrl);
          depTextureAssets.set(shortName.toLowerCase(), tex);
        }
      }
      return;
    }

    if (lower.endsWith('.anim.json')) {
      const txt = await (await getBlob()).text();
      try {
        const parsed = JSON.parse(txt) as AnimationClipAsset;
        if (parsed && Array.isArray(parsed.tracks)) {
          result.animations.push({
            ...parsed,
            id: parsed.id || `anim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            source: 'imported',
            resourcePath: parsed.resourcePath || resPath,
          });
        }
      } catch {
        // Ignore malformed animation json
      }
      return;
    }

    if (/\.(cs|js|gd)$/.test(lower)) {
      const txt = await (await getBlob()).text();
      const lang = lower.endsWith('.gd')
        ? 'gdscript'
        : lower.endsWith('.cs')
          ? 'csharp'
          : 'javascript';
      const script: ScriptAsset = {
        id: `script_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: shortName,
        language: lang,
        code: txt,
        resourcePath: cleanRel.includes('/') ? resPath : `res://scripts/${shortName}`,
      };
      result.scripts.push(script);
      scriptsByPath.set(resPath.toLowerCase(), script);
      scriptsByName.set(shortName.toLowerCase(), script);
    }
  };

  const nowIso = new Date().toISOString();
  const captureRawFile = async (relPath: string, getBlob: () => Promise<Blob>) => {
    const normalized = normalizeResPath(relPath);
    const blob = await getBlob();
    if (isLikelyTextPath(relPath)) {
      const content = await blob.text();
      result.projectFiles.push({
        path: normalized,
        mimeType: guessMimeType(relPath),
        encoding: 'utf8',
        content,
        size: blob.size,
        updatedAt: nowIso,
      });
    } else {
      // Avoid blowing browser memory on huge >18MB binary blobs inside raw VFS mirror (models/textures already stored above)
      if (blob.size > 18 * 1024 * 1024) return;
      const b64 = await blobToBase64(blob);
      result.projectFiles.push({
        path: normalized,
        mimeType: blob.type || guessMimeType(relPath),
        encoding: 'base64',
        content: b64,
        size: blob.size,
        updatedAt: nowIso,
      });
    }
  };

  let godotCfg: GodotProjectConfigParsed | null = null;

  // PASS 1: Read ZIP or FileList
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(files[0]);
    const filePaths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
    const relMap = stripCommonRootPrefix(filePaths);
    let hasPluginCfg = false;

    for (const path of filePaths) {
      const rel = relMap.get(path) || path;
      if (shouldSkipGodotInternalCache(rel)) continue;
      const entry = zip.files[path];
      const blob = await entry.async('blob');
      await captureRawFile(rel, async () => blob);

      const lower = rel.toLowerCase();
      if (lower.endsWith('plugin.cfg')) hasPluginCfg = true;
      if (lower === 'project.godot' || lower.endsWith('/project.godot')) {
        if (!godotCfg || lower === 'project.godot') {
          godotCfg = parseGodotProjectIni(await blob.text());
        }
      } else {
        try {
          await processPass1File(rel, async () => blob);
        } catch {
          // Raw file remains preserved in result.projectFiles
        }
      }
    }
    if (hasPluginCfg) {
      try {
        result.plugins = await importGodotPluginsFromZip(files[0]);
      } catch {
        // Ignore invalid plugin archive entries
      }
    }
  } else {
    const rawPaths = files.map(
      (f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
    );
    const relMap = stripCommonRootPrefix(rawPaths);
    const hasPluginCfg = files.some((f) => f.name.toLowerCase() === 'plugin.cfg');

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const rel = relMap.get(rawPaths[i]) || f.name;
      if (shouldSkipGodotInternalCache(rel)) continue;
      await captureRawFile(rel, async () => f);

      const lower = rel.toLowerCase();
      if (lower === 'project.godot' || lower.endsWith('/project.godot')) {
        if (!godotCfg || lower === 'project.godot') {
          godotCfg = parseGodotProjectIni(await f.text());
        }
      } else if (
        files.length === 1 &&
        lower.endsWith('.json') &&
        !lower.endsWith('.pixelproj.json')
      ) {
        await processPass1File(`${f.name}.pixelproj.json`, async () => f);
      } else {
        try {
          await processPass1File(rel, async () => f);
        } catch {
          // Raw file stays preserved losslessly in result.projectFiles
        }
      }
    }
    if (hasPluginCfg) {
      try {
        result.plugins = await importGodotPluginsFromFiles(fileList);
      } catch {
        // Ignore invalid plugin cfg entries
      }
    }
  }

  // PASS 1.5: Now that all sibling .bin, .mtl, .tga, and image textures are indexed, parse every 3D model with full dependencies
  const existingTexIds = new Set(result.textures.map((t) => t.id));
  const existingMatIds = new Set(result.extraMaterials.map((m) => m.id));
  for (const entry of pendingModelEntries) {
    try {
      const file = new File([entry.blob], entry.shortName, { type: entry.blob.type });
      const modelDir = entry.cleanRel.includes('/')
        ? entry.cleanRel.slice(0, entry.cleanRel.lastIndexOf('/')).toLowerCase()
        : '';
      // Offer sibling folder textures for smart PBR auto-pairing when a model lacks embedded/MTL maps
      const looseCandidates = result.textures.filter((t) => {
        const tp = (t.resourcePath || '').replace(/^res:\/\//i, '').toLowerCase();
        if (!modelDir) return true;
        return tp.startsWith(`${modelDir}/`) || tp.startsWith(`${modelDir.split('/')[0]}/`);
      });
      const deps: ModelDependencyMap = {
        imageDataUrls: depImageDataUrls,
        binaryDataUrls: depBinaryDataUrls,
        mtlTexts: depMtlTexts,
        modelRelPath: entry.cleanRel,
        textureAssetsByPath: depTextureAssets,
      };
      const meta = await importModelFileWithMeta(file, entry.parentDir, deps, looseCandidates);
      meta.model.resourcePath = entry.resPath;
      result.models.push(meta.model);
      modelsByPath.set(entry.resPath.toLowerCase(), meta.model);
      modelsByName.set(entry.shortName.toLowerCase(), meta.model);
      for (const tex of meta.extractedTextures) {
        if (!existingTexIds.has(tex.id)) {
          existingTexIds.add(tex.id);
          result.textures.push(tex);
          if (tex.resourcePath) texturesByPath.set(tex.resourcePath.toLowerCase(), tex);
          texturesByName.set(tex.name.toLowerCase(), tex);
        }
      }
      for (const mat of meta.extractedMaterials) {
        if (!existingMatIds.has(mat.id)) {
          existingMatIds.add(mat.id);
          result.extraMaterials.push(mat);
        }
      }
      if (options.extractSkeletonAnimations && meta.extractedClips.length > 0) {
        result.animations.push(...meta.extractedClips);
      }
    } catch {
      // Raw model file remains preserved in result.projectFiles
    }
  }

  // PASS 2: Build resolver context, parse external `.tres` materials, then parse all `.tscn` scenes
  const materialsByPath = new Map<string, MaterialAsset>();
  const materialsByName = new Map<string, MaterialAsset>();
  const rawScenesByPath = new Map<string, { text: string; fileName: string; resPath: string; uid?: string }>();
  const rawScenesByName = new Map<string, { text: string; fileName: string; resPath: string; uid?: string }>();

  for (const sc of rawTscnFiles) {
    rawScenesByPath.set(sc.resPath.toLowerCase(), sc);
    if (!rawScenesByName.has(sc.fileName.toLowerCase())) {
      rawScenesByName.set(sc.fileName.toLowerCase(), sc);
    }
  }

  const resolver: GodotTscnResolverContext = {
    modelsByPath,
    modelsByName,
    texturesByPath,
    texturesByName,
    scriptsByPath,
    scriptsByName,
    materialsByPath,
    materialsByName,
    rawScenesByPath,
    rawScenesByName,
    uidToResPath,
    importScale: options.modelScale || 1,
    viewportWidth: godotCfg?.viewportWidth ?? 1152,
    viewportHeight: godotCfg?.viewportHeight ?? 648,
    depth: 0,
  };

  for (const tf of rawTresFiles) {
    try {
      const mat = parseGodotTresMaterial(tf.text, tf.resPath, resolver);
      if (mat) {
        result.extraMaterials.push(mat);
        materialsByPath.set(tf.resPath.toLowerCase(), mat);
        materialsByName.set(getBaseNameLower(tf.resPath), mat);
      }
    } catch {
      // Ignore non-material .tres resources
    }
  }

  const parsedScenesMeta: Array<{
    scene: SceneData;
    resPath: string;
    uid?: string;
    detectedDimension: DimensionMode | null;
  }> = [];

  for (const sc of rawTscnFiles) {
    try {
      const parsed = parseGodotTscnScene(
        sc.text,
        sc.fileName,
        defaultMatId,
        resolver,
        sc.resPath
      );
      result.scenes.push(parsed.scene);
      result.extraMaterials.push(...parsed.extraMaterials);
      parsedScenesMeta.push({
        scene: parsed.scene,
        resPath: sc.resPath,
        uid: parsed.uid,
        detectedDimension: parsed.detectedDimension,
      });
    } catch {
      // Raw .tscn remains preserved in result.projectFiles
    }
  }

  // Merge captured raw files into imported .pixelproj.json if present
  if (result.project && result.projectFiles.length > 0) {
    const existing = new Map(
      (result.project.projectFiles || []).map((pf) => [pf.path, pf])
    );
    for (const pf of result.projectFiles) {
      existing.set(pf.path, pf);
    }
    result.project.projectFiles = Array.from(existing.values());
  }

  // Assemble Godot project if project.godot, .tscn scenes, or a ZIP bundle with assets was imported
  if (!result.project && (godotCfg || result.scenes.length > 0)) {
    const cfg = godotCfg || {
      name: result.scenes[0]?.name || 'Projeto Importado',
      dimension: '3D' as DimensionMode,
      renderMethod: 'forward_plus' as const,
      gravityY: -9.81,
      targetFps: 60 as const,
    };

    // Resolve the real main scene from `project.godot` (res:// path, uid://, or filename)
    let mainMeta: (typeof parsedScenesMeta)[number] | undefined;
    if (cfg.mainScenePath && parsedScenesMeta.length > 0) {
      const rawMain = cfg.mainScenePath.trim();
      const lowerMain = rawMain.toLowerCase();
      if (lowerMain.startsWith('uid://')) {
        const mappedPath = uidToResPath.get(lowerMain)?.toLowerCase();
        mainMeta = parsedScenesMeta.find(
          (m) =>
            m.uid?.toLowerCase() === lowerMain ||
            (mappedPath && m.resPath.toLowerCase() === mappedPath)
        );
      }
      if (!mainMeta) {
        const normMain = normalizeResPath(rawMain).toLowerCase();
        mainMeta = parsedScenesMeta.find((m) => m.resPath.toLowerCase() === normMain);
      }
      if (!mainMeta) {
        const baseMain = getBaseNameLower(rawMain);
        mainMeta = parsedScenesMeta.find(
          (m) => getBaseNameLower(m.resPath) === baseMain
        );
      }
    }

    // Fallback: pick the scene (preferring non-addon scenes) with the most visible objects
    if (!mainMeta && parsedScenesMeta.length > 0) {
      mainMeta = [...parsedScenesMeta].sort((a, b) => {
        const aAddon = a.resPath.toLowerCase().includes('/addons/') || a.resPath.toLowerCase().startsWith('res://addons/') ? 1 : 0;
        const bAddon = b.resPath.toLowerCase().includes('/addons/') || b.resPath.toLowerCase().startsWith('res://addons/') ? 1 : 0;
        if (aAddon !== bAddon) return aAddon - bAddon;
        return scoreSceneVisuals(b.scene) - scoreSceneVisuals(a.scene);
      })[0];
    }

    // If the resolved main scene is empty (e.g. a splash/loader script) but another scene has real visuals, keep main first if non-empty, else switch active to richest scene
    let activeMeta = mainMeta;
    if (activeMeta && scoreSceneVisuals(activeMeta.scene) === 0 && parsedScenesMeta.length > 1) {
      const richest = [...parsedScenesMeta]
        .filter((m) => !m.resPath.toLowerCase().startsWith('res://addons/'))
        .sort((a, b) => scoreSceneVisuals(b.scene) - scoreSceneVisuals(a.scene))[0];
      if (richest && scoreSceneVisuals(richest.scene) > 0) {
        activeMeta = richest;
      }
    }

    // Accurately infer 2D vs 3D from actual parsed scene nodes
    const finalDimension: DimensionMode =
      activeMeta?.detectedDimension ||
      parsedScenesMeta.find((m) => m.detectedDimension)?.detectedDimension ||
      (result.models.length > 0 ? '3D' : cfg.dimension);

    let scenes: SceneData[] =
      result.scenes.length > 0
        ? result.scenes
        : [
            {
              id: `scene_${Date.now()}`,
              name: 'MainScene',
              objects: [],
              environment: { ...DEFAULT_ENVIRONMENT },
              resourcePath: 'res://scenes/MainScene.tscn',
            },
          ];

    // Reorder so active main scene sits first in the tab bar
    let activeSceneId = activeMeta?.scene.id || scenes[0].id;
    if (activeMeta && scenes[0].id !== activeMeta.scene.id) {
      scenes = [
        activeMeta.scene,
        ...scenes.filter((s) => s.id !== activeMeta!.scene.id),
      ];
    }

    // If the active scene still has zero renderable meshes (e.g. binary .scn or script-spawned models),
    // automatically place the imported 3D models / 2D sprites so the user immediately sees their game assets.
    const activeSceneObj = scenes.find((s) => s.id === activeSceneId) || scenes[0];
    if (scoreSceneVisuals(activeSceneObj) === 0 && (result.models.length > 0 || (finalDimension === '2D' && result.textures.length > 0))) {
      const staged = buildFallbackSceneObjectsFromAssets(
        result.models,
        result.textures,
        defaultMatId,
        finalDimension,
        options.modelScale || 1
      );
      if (staged.length > 0) {
        activeSceneObj.objects = [...activeSceneObj.objects, ...staged];
      }
    }

    const now = new Date().toISOString();
    result.project = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cfg.name,
      description: `Projeto Godot 4 importado (${scenes.length} cena(s), ${result.models.length} modelo(s), ${result.projectFiles.length} arquivo(s) res://).`,
      dimension: finalDimension,
      template: finalDimension === '2D' ? 'game_2d' : 'empty',
      createdAt: now,
      updatedAt: now,
      scenes,
      activeSceneId,
      materials: [...baseMaterials, ...result.extraMaterials],
      scripts:
        result.scripts.length > 0
          ? result.scripts
          : createDefaultScripts(finalDimension),
      animations:
        result.animations.length > 0
          ? result.animations
          : createDefaultHumanoidClips(),
      models: result.models,
      textures: result.textures,
      plugins: result.plugins.length > 0 ? result.plugins : undefined,
      projectFiles: result.projectFiles,
      settings: createDefaultProjectSettings({
        renderMethod: cfg.renderMethod,
        targetFps: cfg.targetFps,
        gravity: { x: 0, y: cfg.gravityY, z: 0 },
        localPath: `PixelProjects/${cfg.name.replace(/\s+/g, '_')}`,
      }),
    };
  }

  return result;
}

/**
 * Converts a Godot 4 project folder / .zip / project.godot / .tscn directly into a lossless `.bm` bundle.
 */
export async function convertGodotFilesToBmBlob(
  fileList: FileList
): Promise<{ blob: Blob; report: BmConversionReport; project: ProjectData }> {
  const res = await executeGodotImport(fileList, DEFAULT_GODOT_IMPORT_OPTIONS);
  if (!res.project) {
    const now = new Date().toISOString();
    const baseMaterials = createDefaultMaterials();
    const fallbackName =
      fileList[0]?.name.replace(/\.(zip|godot|tscn|json)$/i, '') || 'ConvertedBundle';
    const staged = buildFallbackSceneObjectsFromAssets(
      res.models,
      res.textures,
      baseMaterials[0].id,
      '3D',
      1
    );
    res.project = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: fallbackName,
      description: `Convertido para .bm (${res.projectFiles.length} arquivo(s) res:// preservados).`,
      dimension: '3D',
      template: 'empty',
      createdAt: now,
      updatedAt: now,
      scenes: [
        {
          id: `scene_${Date.now()}`,
          name: 'MainScene',
          objects: staged,
          environment: { ...DEFAULT_ENVIRONMENT },
          resourcePath: 'res://scenes/MainScene.tscn',
        },
      ],
      activeSceneId: '',
      materials: [...baseMaterials, ...res.extraMaterials],
      scripts: res.scripts.length > 0 ? res.scripts : createDefaultScripts('3D'),
      models: res.models,
      textures: res.textures,
      animations: res.animations,
      plugins: res.plugins.length > 0 ? res.plugins : undefined,
      projectFiles: res.projectFiles,
      settings: createDefaultProjectSettings(),
    };
    res.project.activeSceneId = res.project.scenes[0].id;
  }

  const { blob, manifest } = await exportProjectToBmBlob(res.project);
  const slug =
    res.project.name
      .trim()
      .replace(/[^a-zA-Z0-9_\-.]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'project';
  return {
    blob,
    project: res.project,
    report: {
      sourceName:
        fileList.length === 1
          ? fileList[0].name
          : `${fileList.length} arquivos`,
      outputName: `${slug}.bm`,
      outputBytes: blob.size,
      projectName: res.project.name,
      sceneCount: manifest.sceneCount,
      materialCount: manifest.materialCount,
      scriptCount: manifest.scriptCount,
      pluginCount: manifest.pluginCount,
      rawFileCount: manifest.rawFileCount,
      entries: [...manifest.scenes, ...manifest.rawFiles],
    },
  };
}

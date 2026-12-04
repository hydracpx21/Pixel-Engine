import JSZip from 'jszip';
import * as THREE from 'three';
import {
  AnimationClipAsset,
  DimensionMode,
  EnginePluginAsset,
  GameObject,
  GeometryKind,
  MaterialAsset,
  ModelAsset,
  ProjectData,
  SceneData,
  ScriptAsset,
  TextureAsset,
} from '../types/engine';
import {
  createDefaultHumanoidClips,
} from './skeletalAnimation';
import {
  createDefaultMaterials,
  createDefaultProjectSettings,
  createDefaultScripts,
  DEFAULT_ENVIRONMENT,
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
} from './templates';
import { importModelFileWithMeta, importTextureFile } from './modelLoader';
import {
  importGodotPluginsFromFiles,
  importGodotPluginsFromZip,
} from './pluginSystem';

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

  const name = stripQuotes(values['application.config/name']) || 'Projeto Godot Importado';
  const mainScenePath = stripQuotes(values['application.run/main_scene']);
  const renderer = stripQuotes(values['rendering.renderer/rendering_method']) || 'forward_plus';
  const renderMethod =
    renderer === 'mobile'
      ? 'mobile'
      : renderer === 'gl_compatibility' || renderer === 'compatibility'
      ? 'compatibility'
      : 'forward_plus';

  const gravityRaw = parseFloat(values['physics.3d/default_gravity'] || '-9.8');
  const gravityY = Number.isFinite(gravityRaw) ? -Math.abs(gravityRaw) : -9.81;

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
  };
}

function parseVector3Tuple(raw: string): [number, number, number] | null {
  const m = raw.match(/Vector3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/);
  if (!m) return null;
  const x = parseFloat(m[1]);
  const y = parseFloat(m[2]);
  const z = parseFloat(m[3]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

function parseTransform3D(raw: string): {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
} | null {
  const m = raw.match(/Transform3D\s*\(([^)]+)\)/);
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
  const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ');

  return {
    position: [Number(pos.x.toFixed(3)), Number(pos.y.toFixed(3)), Number(pos.z.toFixed(3))],
    rotation: [
      Number(THREE.MathUtils.radToDeg(euler.x).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(euler.y).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(euler.z).toFixed(2)),
    ],
    scale: [Number(scl.x.toFixed(3)), Number(scl.y.toFixed(3)), Number(scl.z.toFixed(3))],
  };
}

/**
 * Parses a real Godot 4 `.tscn` scene file into a Pixel Engine SceneData + Materials.
 */
export function parseGodotTscnScene(
  tscnText: string,
  fileName: string,
  defaultMatId: string
): { scene: SceneData; extraMaterials: MaterialAsset[] } {
  const sceneId = `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanName = fileName.replace(/\.tscn$/i, '') || 'GodotScene';

  const subResources = new Map<string, { type: string; props: Record<string, string> }>();
  const nodes: Array<{
    name: string;
    type: string;
    parent: string;
    props: Record<string, string>;
  }> = [];

  let currentBlock:
    | { kind: 'sub'; id: string }
    | { kind: 'node'; idx: number }
    | null = null;

  for (const rawLine of tscnText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;

    if (line.startsWith('[sub_resource')) {
      const idMatch = line.match(/id="([^"]+)"/);
      const typeMatch = line.match(/type="([^"]+)"/);
      if (idMatch && typeMatch) {
        subResources.set(idMatch[1], { type: typeMatch[1], props: {} });
        currentBlock = { kind: 'sub', id: idMatch[1] };
      }
      continue;
    }

    if (line.startsWith('[node')) {
      const nameMatch = line.match(/name="([^"]+)"/);
      const typeMatch = line.match(/type="([^"]+)"/);
      const parentMatch = line.match(/parent="([^"]+)"/);
      nodes.push({
        name: nameMatch?.[1] || `Node_${nodes.length + 1}`,
        type: typeMatch?.[1] || 'Node3D',
        parent: parentMatch?.[1] || '',
        props: {},
      });
      currentBlock = { kind: 'node', idx: nodes.length - 1 };
      continue;
    }

    if (line.startsWith('[')) {
      currentBlock = null;
      continue;
    }

    const eq = line.indexOf('=');
    if (eq > 0 && currentBlock) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (currentBlock.kind === 'sub') {
        subResources.get(currentBlock.id)!.props[k] = v;
      } else {
        nodes[currentBlock.idx].props[k] = v;
      }
    }
  }

  const extraMaterials: MaterialAsset[] = [];
  const subMatIds = new Map<string, string>();
  subResources.forEach((res, id) => {
    if (res.type === 'StandardMaterial3D' || res.type === 'ORMMaterial3D') {
      const matId = `mat_godot_${id}_${Math.random().toString(36).slice(2, 5)}`;
      const colMatch = res.props['albedo_color']?.match(/Color\s*\(([^)]+)\)/);
      let hex = '#e4e4e7';
      if (colMatch) {
        const parts = colMatch[1].split(',').map((n) => parseFloat(n.trim()));
        if (parts.length >= 3) {
          const c = new THREE.Color(parts[0], parts[1], parts[2]);
          hex = `#${c.getHexString()}`;
        }
      }
      extraMaterials.push({
        id: matId,
        name: `GodotMat_${id}`,
        color: hex,
        roughness: parseFloat(res.props['roughness'] || '0.5') || 0.5,
        metalness: parseFloat(res.props['metallic'] || '0.1') || 0.1,
        emissive: '#000000',
        emissiveIntensity: 0,
        opacity: 1,
        clearcoat: 0.1,
        wireframe: false,
        shaderPreset: 'standard',
        vertexShader: DEFAULT_VERTEX_SHADER,
        fragmentShader: DEFAULT_FRAGMENT_SHADER,
        resourcePath: `res://materials/${cleanName}_${id}.mat.json`,
      });
      subMatIds.set(id, matId);
    }
  });

  const objects: GameObject[] = [];
  const pathToObjId = new Map<string, string>();

  // Skip root node if it's only a scene container without visual/physics type, or map hierarchy cleanly
  nodes.forEach((node, idx) => {
    const isRootContainer = idx === 0 && node.parent === '';
    const fullPath = isRootContainer
      ? '.'
      : node.parent === '.'
      ? node.name
      : node.parent
      ? `${node.parent}/${node.name}`
      : node.name;

    // If node is a CollisionShape3D child of a PhysicsBody, attach collider to parent object directly
    if (node.type === 'CollisionShape3D' && node.parent) {
      const parentId = pathToObjId.get(node.parent);
      const parentObj = objects.find((o) => o.id === parentId);
      const shapeRef = node.props['shape']?.match(/SubResource\s*\(\s*"([^"]+)"/)?.[1];
      const subShape = shapeRef ? subResources.get(shapeRef) : undefined;
      if (parentObj) {
        if (subShape?.type === 'SphereShape3D') {
          const r = parseFloat(subShape.props['radius'] || '0.5') || 0.5;
          parentObj.collider = {
            shape: 'sphere',
            size: { x: r * 2, y: r * 2, z: r * 2 },
            radius: r,
            isTrigger: false,
          };
        } else if (subShape?.type === 'CapsuleShape3D') {
          const r = parseFloat(subShape.props['radius'] || '0.4') || 0.4;
          const h = parseFloat(subShape.props['height'] || '1.8') || 1.8;
          parentObj.collider = {
            shape: 'capsule',
            size: { x: r * 2, y: h, z: r * 2 },
            radius: r,
            height: h,
            isTrigger: false,
          };
        } else {
          const sz = subShape?.props['size'] ? parseVector3Tuple(subShape.props['size']) : null;
          parentObj.collider = {
            shape: 'box',
            size: sz ? { x: sz[0], y: sz[1], z: sz[2] } : { x: 1, y: 1, z: 1 },
            radius: 0.5,
            isTrigger: false,
          };
        }
      }
      return;
    }

    if (isRootContainer && (node.type === 'Node3D' || node.type === 'Node2D' || node.type === 'Node')) {
      return;
    }

    const id = `obj_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    pathToObjId.set(fullPath, id);

    const t3d = node.props['transform'] ? parseTransform3D(node.props['transform']) : null;
    const posTuple = node.props['position'] ? parseVector3Tuple(node.props['position']) : null;

    const position = t3d
      ? { x: t3d.position[0], y: t3d.position[1], z: t3d.position[2] }
      : posTuple
      ? { x: posTuple[0], y: posTuple[1], z: posTuple[2] }
      : { x: 0, y: 0, z: 0 };

    const rotation = t3d
      ? { x: t3d.rotation[0], y: t3d.rotation[1], z: t3d.rotation[2] }
      : { x: 0, y: 0, z: 0 };

    const scale = t3d
      ? { x: t3d.scale[0], y: t3d.scale[1], z: t3d.scale[2] }
      : { x: 1, y: 1, z: 1 };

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

    if (node.type === 'DirectionalLight3D' || node.type === 'OmniLight3D' || node.type === 'SpotLight3D') {
      go.tag = 'Light';
      go.light = {
        kind:
          node.type === 'DirectionalLight3D'
            ? 'directional'
            : node.type === 'SpotLight3D'
            ? 'spot'
            : 'point',
        color: '#ffffff',
        intensity: parseFloat(node.props['light_energy'] || '1.8') || 1.8,
        distance: parseFloat(node.props['omni_range'] || node.props['spot_range'] || '25') || 25,
        angle: parseFloat(node.props['spot_angle'] || '45') || 45,
        castShadow: node.props['shadow_enabled'] !== 'false',
      };
    } else if (node.type === 'Camera3D' || node.type === 'Camera2D') {
      go.tag = 'MainCamera';
      go.camera = {
        projection: node.type === 'Camera2D' ? 'orthographic' : 'perspective',
        fov: parseFloat(node.props['fov'] || '60') || 60,
        orthoSize: 8,
        near: parseFloat(node.props['near'] || '0.1') || 0.1,
        far: parseFloat(node.props['far'] || '1500') || 1500,
        isMain: true,
      };
    } else if (node.type === 'MeshInstance3D' || node.type === 'CSGBox3D' || node.type === 'Sprite2D') {
      const meshRef = node.props['mesh']?.match(/SubResource\s*\(\s*"([^"]+)"/)?.[1];
      const subMesh = meshRef ? subResources.get(meshRef) : undefined;
      let geometry: GeometryKind = 'box';
      if (node.type === 'Sprite2D') geometry = 'sprite2d';
      else if (subMesh?.type === 'SphereMesh') geometry = 'sphere';
      else if (subMesh?.type === 'CylinderMesh') geometry = 'cylinder';
      else if (subMesh?.type === 'CapsuleMesh') geometry = 'capsule';
      else if (subMesh?.type === 'PlaneMesh') geometry = 'plane';
      else if (subMesh?.type === 'TorusMesh') geometry = 'torus';

      const matRef = node.props['surface_material_override/0']?.match(/SubResource\s*\(\s*"([^"]+)"/)?.[1];
      const materialId = (matRef && subMatIds.get(matRef)) || defaultMatId;

      go.mesh = {
        geometry,
        materialId,
        castShadow: true,
        receiveShadow: true,
      };
    } else if (node.type === 'CharacterBody3D' || node.type === 'RigidBody3D' || node.type === 'StaticBody3D') {
      if (node.type === 'CharacterBody3D') go.tag = 'Player';
      go.rigidbody = {
        enabled: true,
        bodyType: node.type === 'StaticBody3D' ? 'static' : 'dynamic',
        mass: parseFloat(node.props['mass'] || '1') || 1,
        useGravity: node.type !== 'StaticBody3D',
        drag: 0.1,
        bounciness: 0.15,
      };
      go.mesh = {
        geometry: node.type === 'CharacterBody3D' ? 'capsule' : 'box',
        materialId: defaultMatId,
        castShadow: true,
        receiveShadow: true,
      };
      go.collider = {
        shape: node.type === 'CharacterBody3D' ? 'capsule' : 'box',
        size: { x: 1, y: node.type === 'CharacterBody3D' ? 1.8 : 1, z: 1 },
        radius: 0.45,
        height: 1.8,
        isTrigger: false,
      };
    }

    objects.push(go);
  });

  return {
    scene: {
      id: sceneId,
      name: cleanName,
      objects,
      environment: { ...DEFAULT_ENVIRONMENT },
      resourcePath: `res://scenes/${cleanName}.tscn.json`,
    },
    extraMaterials,
  };
}

export interface ImportInspectionSummary {
  kind: 'pixel_json' | 'godot_project' | 'zip_bundle' | 'asset_batch';
  title: string;
  detectedFiles: {
    scenes: string[];
    models: string[];
    textures: string[];
    animations: string[];
    scripts: string[];
    chunks: string[];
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
    detectedFiles: {
      scenes: [],
      models: [],
      textures: [],
      animations: [],
      scripts: [],
      chunks: [],
    },
  };

  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    summary.kind = 'zip_bundle';
    const zip = await JSZip.loadAsync(files[0]);
    for (const [path, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      const lower = path.toLowerCase();
      if (lower.endsWith('project.godot')) {
        summary.kind = 'godot_project';
        const txt = await entry.async('string');
        summary.godotConfig = parseGodotProjectIni(txt);
        summary.title = summary.godotConfig.name;
      } else if (lower.endsWith('.pixelproj.json')) {
        summary.kind = 'pixel_json';
      } else if (lower.endsWith('.tscn') || lower.endsWith('.tscn.json')) {
        summary.detectedFiles.scenes.push(path);
      } else if (/\.(fbx|obj|gltf|glb)$/.test(lower)) {
        summary.detectedFiles.models.push(path);
      } else if (/\.(png|jpe?g|webp|bmp)$/.test(lower)) {
        summary.detectedFiles.textures.push(path);
      } else if (lower.endsWith('.anim.json')) {
        summary.detectedFiles.animations.push(path);
      } else if (/\.(cs|js|gd)$/.test(lower)) {
        summary.detectedFiles.scripts.push(path);
      } else if (/chunk_.*\.json$/.test(lower)) {
        summary.detectedFiles.chunks.push(path);
      }
    }
    return summary;
  }

  for (const f of files) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const lower = rel.toLowerCase();
    if (lower.endsWith('project.godot')) {
      summary.kind = 'godot_project';
      summary.godotConfig = parseGodotProjectIni(await f.text());
      summary.title = summary.godotConfig.name;
    } else if (lower.endsWith('.pixelproj.json') || (files.length === 1 && lower.endsWith('.json'))) {
      summary.kind = 'pixel_json';
    } else if (lower.endsWith('.tscn')) {
      summary.detectedFiles.scenes.push(rel);
    } else if (/\.(fbx|obj|gltf|glb)$/.test(lower)) {
      summary.detectedFiles.models.push(rel);
    } else if (/\.(png|jpe?g|webp|bmp)$/.test(lower)) {
      summary.detectedFiles.textures.push(rel);
    } else if (lower.endsWith('.anim.json')) {
      summary.detectedFiles.animations.push(rel);
    } else if (/\.(cs|js|gd)$/.test(lower)) {
      summary.detectedFiles.scripts.push(rel);
    } else if (/chunk_.*\.json$/.test(lower)) {
      summary.detectedFiles.chunks.push(rel);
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
}

/**
 * Executes a full Godot 4-style import from Files, Zip Archive, Godot project, or Pixel Engine JSON.
 */
export async function executeGodotImport(
  fileList: FileList,
  options: GodotImportOptions
): Promise<ImportedAssetBundleResult> {
  const result: ImportedAssetBundleResult = {
    models: [],
    textures: [],
    animations: [],
    scripts: [],
    scenes: [],
    extraMaterials: [],
    plugins: [],
  };

  const baseMaterials = createDefaultMaterials();
  const defaultMatId = baseMaterials[0].id;

  const processVirtualFile = async (name: string, blobOrText: () => Promise<Blob>) => {
    const lower = name.toLowerCase();
    const shortName = name.split('/').pop() || name;

    if (lower.endsWith('.pixelproj.json')) {
      const txt = await (await blobOrText()).text();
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

    if (lower.endsWith('.tscn')) {
      const txt = await (await blobOrText()).text();
      const { scene, extraMaterials } = parseGodotTscnScene(txt, shortName, defaultMatId);
      result.scenes.push(scene);
      result.extraMaterials.push(...extraMaterials);
      return;
    }

    if (/\.(fbx|obj|gltf|glb)$/.test(lower)) {
      const blob = await blobOrText();
      const file = new File([blob], shortName, { type: blob.type });
      const meta = await importModelFileWithMeta(file, options.destinationFolder);
      result.models.push(meta.model);
      if (options.extractSkeletonAnimations && meta.extractedClips.length > 0) {
        result.animations.push(...meta.extractedClips);
      }
      return;
    }

    if (/\.(png|jpe?g|webp|bmp)$/.test(lower)) {
      const blob = await blobOrText();
      const mime =
        lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      const file = new File([blob], shortName, { type: blob.type || mime });
      const tex = await importTextureFile(file, options.textureFilter, 'res://textures');
      result.textures.push(tex);
      return;
    }

    if (lower.endsWith('.anim.json')) {
      const txt = await (await blobOrText()).text();
      try {
        const parsed = JSON.parse(txt) as AnimationClipAsset;
        if (parsed && Array.isArray(parsed.tracks)) {
          result.animations.push({
            ...parsed,
            id: parsed.id || `anim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            source: 'imported',
            resourcePath: parsed.resourcePath || `res://animations/${shortName}`,
          });
        }
      } catch {
        // Ignore malformed animation json
      }
      return;
    }

    if (/\.(cs|js)$/.test(lower)) {
      const txt = await (await blobOrText()).text();
      const isCs = lower.endsWith('.cs');
      result.scripts.push({
        id: `script_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: shortName,
        language: isCs ? 'csharp' : 'javascript',
        code: txt,
        resourcePath: `res://scripts/${shortName}`,
      });
    }
  };

  let godotCfg: GodotProjectConfigParsed | null = null;
  const files = Array.from(fileList);

  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(files[0]);
    let hasPluginCfg = false;
    for (const [path, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      if (path.toLowerCase().endsWith('plugin.cfg')) {
        hasPluginCfg = true;
      }
      if (path.toLowerCase().endsWith('project.godot')) {
        godotCfg = parseGodotProjectIni(await entry.async('string'));
      } else {
        await processVirtualFile(path, () => entry.async('blob'));
      }
    }
    if (hasPluginCfg) {
      try {
        result.plugins = await importGodotPluginsFromZip(files[0]);
      } catch {
        // ignore invalid plugin archive entries
      }
    }
  } else {
    const hasPluginCfg = files.some((f) => f.name.toLowerCase() === 'plugin.cfg');
    for (const f of files) {
      if (f.name.toLowerCase() === 'project.godot') {
        godotCfg = parseGodotProjectIni(await f.text());
      } else if (
        files.length === 1 &&
        f.name.toLowerCase().endsWith('.json') &&
        !f.name.toLowerCase().endsWith('.pixelproj.json')
      ) {
        await processVirtualFile(`${f.name}.pixelproj.json`, async () => f);
      } else {
        await processVirtualFile(f.name, async () => f);
      }
    }
    if (hasPluginCfg) {
      try {
        result.plugins = await importGodotPluginsFromFiles(fileList);
      } catch {
        // ignore invalid plugin cfg entries
      }
    }
  }

  // Assemble Godot project if project.godot or .tscn scenes were imported without .pixelproj.json
  if (!result.project && (godotCfg || result.scenes.length > 0)) {
    const cfg = godotCfg || {
      name: result.scenes[0]?.name || 'Projeto Godot 4',
      dimension: '3D' as DimensionMode,
      renderMethod: 'forward_plus' as const,
      gravityY: -9.81,
      targetFps: 60 as const,
    };

    const scenes =
      result.scenes.length > 0
        ? result.scenes
        : [
            {
              id: `scene_${Date.now()}`,
              name: 'MainScene',
              objects: [],
              environment: { ...DEFAULT_ENVIRONMENT },
              resourcePath: 'res://scenes/MainScene.tscn.json',
            },
          ];

    const now = new Date().toISOString();
    result.project = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cfg.name,
      description: `Projeto importado via fluxo Godot 4 (${scenes.length} cena(s), ${result.models.length} modelos).`,
      dimension: cfg.dimension,
      template: cfg.dimension === '2D' ? 'game_2d' : 'empty',
      createdAt: now,
      updatedAt: now,
      scenes,
      activeSceneId: scenes[0].id,
      materials: [...baseMaterials, ...result.extraMaterials],
      scripts:
        result.scripts.length > 0
          ? result.scripts
          : createDefaultScripts(cfg.dimension),
      animations:
        result.animations.length > 0
          ? result.animations
          : createDefaultHumanoidClips(),
      models: result.models,
      textures: result.textures,
      plugins: result.plugins.length > 0 ? result.plugins : undefined,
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

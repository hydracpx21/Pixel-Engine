import JSZip from 'jszip';
import {
  DimensionMode,
  GameObject,
  MaterialAsset,
  ProjectData,
  ProjectFileEntry,
  SceneData,
  ScriptAsset,
} from '../types/engine';
import { createDefaultProjectSettings } from './templates';

/**
 * Pixel Engine `.bm` Binary Module container format (v1):
 *   Bytes 0..3 : ASCII magic "PXBM" (0x50 0x58 0x42 0x4D)
 *   Bytes 4..5 : uint16 LE format version (1)
 *   Bytes 6..7 : uint16 LE flags (0 = standard DEFLATE ZIP payload)
 *   Bytes 8..N : ZIP archive containing:
 *     - bm.manifest.json       (integrity metadata, counts, timestamps)
 *     - project.pixelproj.json (full Pixel Engine lossless ProjectData JSON)
 *     - project.godot          (valid Godot 4 config_version=5 INI)
 *     - scenes/*.tscn          (valid Godot 4 format=3 scene files)
 *     - materials/*.tres       (valid Godot 4 format=3 StandardMaterial3D resources)
 *     - scripts/*              (source .gd / .cs / .js files)
 *     - addons/<slug>/*        (Godot 4 compatible plugin.cfg + scripts)
 *     - raw/<res_path>         (100% lossless preserved raw imported files)
 */

const BM_MAGIC = [0x50, 0x58, 0x42, 0x4d] as const; // "PXBM"
const BM_VERSION = 1;
const BM_HEADER_BYTES = 8;

export interface BmManifest {
  format: 'PXBM';
  version: number;
  engine: 'Pixel Engine';
  godotConfigVersion: 5;
  projectName: string;
  dimension: DimensionMode;
  createdAt: string;
  sceneCount: number;
  materialCount: number;
  scriptCount: number;
  pluginCount: number;
  rawFileCount: number;
  scenes: string[];
  rawFiles: string[];
}

export interface BmConversionReport {
  sourceName: string;
  outputName: string;
  outputBytes: number;
  projectName: string;
  sceneCount: number;
  materialCount: number;
  scriptCount: number;
  pluginCount: number;
  rawFileCount: number;
  entries: string[];
}

function sanitizeFileSlug(name: string, fallback = 'project'): string {
  const clean = name
    .trim()
    .replace(/[^a-zA-Z0-9_\-.]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || fallback;
}

function sanitizeNodeName(name: string, fallback = 'Node'): string {
  const clean = name
    .trim()
    .replace(/[:/@"%\\.\n\r]/g, '_')
    .replace(/\s+/g, '_');
  return clean || fallback;
}

function hexToGodotColor(hex: string, alpha = 1): string {
  const clean = (hex || '#cccccc').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'c').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const safe = (v: number) => (Number.isFinite(v) ? Number(v.toFixed(4)) : 0.8);
  return `Color(${safe(r)}, ${safe(g)}, ${safe(b)}, ${safe(alpha)})`;
}

/**
 * Computes a Godot 4 `Transform3D(bx.x, by.x, bz.x, bx.y, by.y, bz.y, bx.z, by.z, bz.z, ox, oy, oz)`
 * from Euler degrees (YXZ order matching Godot) + scale + position.
 */
function buildGodotTransform3D(obj: GameObject): string {
  const deg = Math.PI / 180;
  const rx = (obj.transform.rotation.x || 0) * deg;
  const ry = (obj.transform.rotation.y || 0) * deg;
  const rz = (obj.transform.rotation.z || 0) * deg;
  const sx = obj.transform.scale.x ?? 1;
  const sy = obj.transform.scale.y ?? 1;
  const sz = obj.transform.scale.z ?? 1;

  const cx = Math.cos(rx),
    sxr = Math.sin(rx);
  const cy = Math.cos(ry),
    syr = Math.sin(ry);
  const cz = Math.cos(rz),
    szr = Math.sin(rz);

  // YXZ rotation matrix basis columns scaled by (sx, sy, sz)
  const m00 = (cy * cz + syr * sxr * szr) * sx;
  const m01 = (cz * syr * sxr - cy * szr) * sy;
  const m02 = cx * syr * sz;

  const m10 = cx * szr * sx;
  const m11 = cx * cz * sy;
  const m12 = -sxr * sz;

  const m20 = (cy * sxr * szr - cz * syr) * sx;
  const m21 = (cy * cz * sxr + syr * szr) * sy;
  const m22 = cy * cx * sz;

  const f = (n: number) => {
    const rounded = Math.abs(n) < 1e-6 ? 0 : Number(n.toFixed(5));
    return String(rounded);
  };

  return `Transform3D(${f(m00)}, ${f(m01)}, ${f(m02)}, ${f(m10)}, ${f(m11)}, ${f(m12)}, ${f(m20)}, ${f(m21)}, ${f(m22)}, ${f(obj.transform.position.x || 0)}, ${f(obj.transform.position.y || 0)}, ${f(obj.transform.position.z || 0)})`;
}

export function getGodotNodeClass(
  obj: GameObject,
  dimension: DimensionMode = '3D'
): string {
  if (obj.camera) return dimension === '2D' ? 'Camera2D' : 'Camera3D';
  if (obj.light) {
    if (obj.light.kind === 'directional') return 'DirectionalLight3D';
    if (obj.light.kind === 'spot') return 'SpotLight3D';
    return dimension === '2D' ? 'PointLight2D' : 'OmniLight3D';
  }
  if (obj.rigidbody) {
    if (obj.rigidbody.bodyType === 'static') {
      return dimension === '2D' ? 'StaticBody2D' : 'StaticBody3D';
    }
    if (obj.rigidbody.bodyType === 'kinematic') {
      return dimension === '2D' ? 'CharacterBody2D' : 'CharacterBody3D';
    }
    return dimension === '2D' ? 'RigidBody2D' : 'RigidBody3D';
  }
  if (obj.mesh?.geometry === 'sprite2d') return 'Sprite2D';
  if (obj.mesh) return 'MeshInstance3D';
  if (obj.collider) return dimension === '2D' ? 'CollisionShape2D' : 'CollisionShape3D';
  if (obj.terrain) return 'MeshInstance3D';
  if (obj.water) return 'MeshInstance3D';
  if (obj.vegetation) return 'MultiMeshInstance3D';
  if (obj.animationPlayer) return 'AnimationPlayer';
  if (obj.animationTree) return 'AnimationTree';
  return dimension === '2D' ? 'Node2D' : 'Node3D';
}

/**
 * Generates a valid Godot 4.x `project.godot` (config_version=5) INI file.
 */
export function serializeProjectToGodotIni(project: ProjectData): string {
  const s = createDefaultProjectSettings(project.settings);
  const activeScene =
    project.scenes.find((sc) => sc.id === project.activeSceneId) ||
    project.scenes[0];
  const mainSceneSlug = sanitizeFileSlug(activeScene?.name || 'MainScene', 'MainScene');

  const resMap: Record<string, [number, number]> = {
    '720p': [1280, 720],
    '1080p': [1920, 1080],
    '1440p': [2560, 1440],
    Free: [1280, 720],
  };
  const [vw, vh] = resMap[s.targetResolution] || [1280, 720];

  const rendererName =
    s.renderMethod === 'compatibility'
      ? 'gl_compatibility'
      : s.renderMethod === 'mobile'
      ? 'mobile'
      : 'forward_plus';

  const enabledPlugins = (project.plugins || [])
    .filter((p) => p.enabled)
    .map((p) => `"res://addons/${sanitizeFileSlug(p.slug, 'plugin')}/plugin.cfg"`);

  const lines: string[] = [
    '; Engine configuration file.',
    '; Generated by Pixel Engine (.bm <-> .godot converter).',
    '; Format compatible with Godot 4.x (config_version=5).',
    '',
    'config_version=5',
    '',
    '[application]',
    '',
    `config/name="${project.name.replace(/"/g, '\\"')}"`,
    `config/description="${(project.description || '').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`,
    `config/version="${s.version || '1.0.0'}"`,
    `run/main_scene="res://scenes/${mainSceneSlug}.tscn"`,
    `config/features=PackedStringArray("4.3", "${rendererName === 'forward_plus' ? 'Forward Plus' : rendererName === 'mobile' ? 'Mobile' : 'GL Compatibility'}")`,
    '',
    '[display]',
    '',
    `window/size/viewport_width=${vw}`,
    `window/size/viewport_height=${vh}`,
    `window/size/mode=${s.fullscreenOnStart ? 3 : 0}`,
    'window/handheld/orientation=0',
    '',
    '[physics]',
    '',
    `common/physics_ticks_per_second=${Math.round(1 / Math.max(0.001, s.fixedTimeStep || 1 / 60))}`,
    `3d/default_gravity=${Math.abs(s.gravity?.y ?? 9.81).toFixed(3)}`,
    '3d/default_gravity_vector=Vector3(0, -1, 0)',
    '',
    '[rendering]',
    '',
    `renderer/rendering_method="${rendererName}"`,
    `renderer/rendering_method.mobile="${rendererName === 'gl_compatibility' ? 'gl_compatibility' : 'mobile'}"`,
    `anti_aliasing/quality/msaa_3d=${s.antialias ? 2 : 0}`,
    `lights_and_shadows/directional_shadow/size=${s.shadowMapSize || 2048}`,
  ];

  if (enabledPlugins.length > 0) {
    lines.push(
      '',
      '[editor_plugins]',
      '',
      `enabled=PackedStringArray(${enabledPlugins.join(', ')})`
    );
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Generates a valid Godot 4 `.tres` StandardMaterial3D resource file.
 */
export function serializeMaterialToTres(mat: MaterialAsset): string {
  const lines: string[] = [
    '[gd_resource type="StandardMaterial3D" format=3]',
    '',
    '[resource]',
    `resource_name = "${mat.name.replace(/"/g, '\\"')}"`,
  ];

  if (mat.opacity < 0.999) {
    lines.push('transparency = 1');
  }
  if (mat.doubleSided) {
    lines.push('cull_mode = 2');
  }
  lines.push(`albedo_color = ${hexToGodotColor(mat.color, mat.opacity ?? 1)}`);
  lines.push(`metallic = ${Number((mat.metalness ?? 0).toFixed(4))}`);
  lines.push(`roughness = ${Number((mat.roughness ?? 0.5).toFixed(4))}`);

  if ((mat.emissiveIntensity ?? 0) > 0.001) {
    lines.push('emission_enabled = true');
    lines.push(`emission = ${hexToGodotColor(mat.emissive || '#000000', 1)}`);
    lines.push(
      `emission_energy_multiplier = ${Number((mat.emissiveIntensity ?? 0).toFixed(4))}`
    );
  }
  if ((mat.clearcoat ?? 0) > 0.001) {
    lines.push('clearcoat_enabled = true');
    lines.push(`clearcoat = ${Number((mat.clearcoat ?? 0).toFixed(4))}`);
  }
  if (mat.uvRepeat && (mat.uvRepeat.x !== 1 || mat.uvRepeat.y !== 1)) {
    lines.push(
      `uv1_scale = Vector3(${Number(mat.uvRepeat.x.toFixed(4))}, ${Number(mat.uvRepeat.y.toFixed(4))}, 1)`
    );
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Generates a valid Godot 4 `.tscn` (format=3) scene file with hierarchy, transforms,
 * meshes, StandardMaterial3D sub-resources, lights, cameras, rigidbodies & colliders.
 */
export function serializeSceneToTscn(
  scene: SceneData,
  materials: MaterialAsset[],
  scripts: ScriptAsset[],
  dimension: DimensionMode = '3D'
): string {
  const extResources: string[] = [];
  const subResources: string[] = [];
  const nodeBlocks: string[] = [];

  const extIdByScriptId = new Map<string, string>();
  const subIdByMatId = new Map<string, string>();
  let extCounter = 1;
  let subCounter = 1;

  // Register used scripts as ext_resource
  for (const obj of scene.objects) {
    const sid = obj.script?.scriptId;
    if (sid && !extIdByScriptId.has(sid)) {
      const asset = scripts.find((s) => s.id === sid);
      if (asset) {
        const eid = `${extCounter++}_${sanitizeFileSlug(asset.id).slice(0, 6)}`;
        const path =
          asset.resourcePath && asset.resourcePath.startsWith('res://')
            ? asset.resourcePath
            : `res://scripts/${sanitizeFileSlug(asset.name, 'script.gd')}`;
        extResources.push(
          `[ext_resource type="Script" path="${path}" id="${eid}"]`
        );
        extIdByScriptId.set(sid, eid);
      }
    }
  }

  // Helper to get or register a StandardMaterial3D sub_resource
  const ensureMaterialSub = (matId?: string): string | null => {
    if (!matId) return null;
    if (subIdByMatId.has(matId)) return subIdByMatId.get(matId)!;
    const mat = materials.find((m) => m.id === matId);
    if (!mat) return null;
    const sid = `StandardMaterial3D_${subCounter++}`;
    const lines = [
      `[sub_resource type="StandardMaterial3D" id="${sid}"]`,
      `resource_name = "${mat.name.replace(/"/g, '\\"')}"`,
      `albedo_color = ${hexToGodotColor(mat.color, mat.opacity ?? 1)}`,
      `metallic = ${Number((mat.metalness ?? 0).toFixed(4))}`,
      `roughness = ${Number((mat.roughness ?? 0.5).toFixed(4))}`,
    ];
    if (mat.opacity < 0.999) lines.push('transparency = 1');
    if (mat.doubleSided) lines.push('cull_mode = 2');
    if ((mat.emissiveIntensity ?? 0) > 0.001) {
      lines.push('emission_enabled = true');
      lines.push(`emission = ${hexToGodotColor(mat.emissive, 1)}`);
      lines.push(
        `emission_energy_multiplier = ${Number(mat.emissiveIntensity.toFixed(4))}`
      );
    }
    subResources.push(lines.join('\n'));
    subIdByMatId.set(matId, sid);
    return sid;
  };

  // Deduplicate unique node names per parent so Godot node paths remain valid
  const uniqueNameById = new Map<string, string>();
  const usedByParent = new Map<string, Set<string>>();
  for (const obj of scene.objects) {
    const pk = obj.parentId || '__root__';
    if (!usedByParent.has(pk)) usedByParent.set(pk, new Set());
    const set = usedByParent.get(pk)!;
    const base = sanitizeNodeName(obj.name, 'Node');
    let candidate = base;
    let idx = 2;
    while (set.has(candidate)) {
      candidate = `${base}_${idx++}`;
    }
    set.add(candidate);
    uniqueNameById.set(obj.id, candidate);
  }

  const byId = new Map(scene.objects.map((o) => [o.id, o]));
  const getParentPath = (obj: GameObject): string => {
    if (!obj.parentId || !byId.has(obj.parentId)) return '.';
    const chain: string[] = [];
    let cur: string | null = obj.parentId;
    const guard = new Set<string>();
    while (cur && byId.has(cur) && !guard.has(cur)) {
      guard.add(cur);
      chain.unshift(uniqueNameById.get(cur) || 'Node');
      cur = byId.get(cur)!.parentId;
    }
    return chain.length > 0 ? chain.join('/') : '.';
  };

  // Topological order (parents before children)
  const ordered: GameObject[] = [];
  const visited = new Set<string>();
  const visit = (parentId: string | null) => {
    for (const o of scene.objects) {
      if (o.parentId === parentId && !visited.has(o.id)) {
        visited.add(o.id);
        ordered.push(o);
        visit(o.id);
      }
    }
  };
  visit(null);
  for (const o of scene.objects) {
    if (!visited.has(o.id)) ordered.push(o);
  }

  const rootType = dimension === '2D' ? 'Node2D' : 'Node3D';
  const rootName = sanitizeNodeName(scene.name, 'MainScene');
  nodeBlocks.push(`[node name="${rootName}" type="${rootType}"]`);

  // Environment node if 3D
  if (dimension === '3D') {
    const envId = `Environment_${subCounter++}`;
    const bgHex =
      scene.environment.skyPreset === 'night'
        ? '#0d1322'
        : scene.environment.skyPreset === 'sunset'
        ? '#3b2434'
        : scene.environment.skyPreset === 'studio'
        ? '#1c1f26'
        : '#6b94c4';
    subResources.push(
      [
        `[sub_resource type="Environment" id="${envId}"]`,
        'background_mode = 1',
        `background_color = ${hexToGodotColor(bgHex, 1)}`,
        `ambient_light_energy = ${Number((scene.environment.ambientIntensity ?? 0.5).toFixed(3))}`,
        `tonemap_exposure = ${Number((scene.environment.exposure ?? 1).toFixed(3))}`,
        ...(scene.environment.fogEnabled
          ? [
              'fog_enabled = true',
              `fog_light_color = ${hexToGodotColor(scene.environment.fogColor || '#8899aa', 1)}`,
              `fog_density = ${Number((scene.environment.fogDensity ?? 0.01).toFixed(4))}`,
            ]
          : []),
      ].join('\n')
    );
    nodeBlocks.push(
      [
        '[node name="WorldEnvironment" type="WorldEnvironment" parent="."]',
        `environment = SubResource("${envId}")`,
      ].join('\n')
    );
  }

  for (const obj of ordered) {
    const nName = uniqueNameById.get(obj.id) || 'Node';
    const parentPath = getParentPath(obj);
    const nodeType = getGodotNodeClass(obj, dimension);
    const lines: string[] = [
      `[node name="${nName}" type="${nodeType}" parent="${parentPath}"]`,
    ];

    if (dimension === '2D' && nodeType.endsWith('2D')) {
      lines.push(
        `position = Vector2(${Number((obj.transform.position.x * 32).toFixed(2))}, ${Number((-obj.transform.position.y * 32).toFixed(2))})`
      );
      if (obj.transform.rotation.z) {
        lines.push(
          `rotation = ${Number(((obj.transform.rotation.z * Math.PI) / 180).toFixed(5))}`
        );
      }
      lines.push(
        `scale = Vector2(${Number((obj.transform.scale.x ?? 1).toFixed(4))}, ${Number((obj.transform.scale.y ?? 1).toFixed(4))})`
      );
    } else {
      lines.push(`transform = ${buildGodotTransform3D(obj)}`);
    }

    if (!obj.active) {
      lines.push('visible = false');
    }

    if (obj.tag && obj.tag !== 'Untagged') {
      lines.push(`metadata/pixel_tag = "${obj.tag.replace(/"/g, '\\"')}"`);
    }

    if (obj.script?.scriptId && extIdByScriptId.has(obj.script.scriptId)) {
      lines.push(
        `script = ExtResource("${extIdByScriptId.get(obj.script.scriptId)}")`
      );
    }

    if (obj.camera && nodeType === 'Camera3D') {
      lines.push(`fov = ${Number((obj.camera.fov || 60).toFixed(2))}`);
      lines.push(`near = ${Number((obj.camera.near || 0.05).toFixed(4))}`);
      lines.push(`far = ${Number((obj.camera.far || 1000).toFixed(1))}`);
      if (obj.camera.projection === 'orthographic') {
        lines.push('projection = 1');
        lines.push(`size = ${Number((obj.camera.orthoSize || 10).toFixed(2))}`);
      }
      if (obj.camera.isMain) lines.push('current = true');
    }

    if (obj.light) {
      lines.push(`light_color = ${hexToGodotColor(obj.light.color, 1)}`);
      lines.push(
        `light_energy = ${Number((obj.light.intensity ?? 1).toFixed(3))}`
      );
      lines.push(`shadow_enabled = ${obj.light.castShadow ? 'true' : 'false'}`);
      if (obj.light.kind === 'point') {
        lines.push(`omni_range = ${Number((obj.light.distance || 15).toFixed(2))}`);
      } else if (obj.light.kind === 'spot') {
        lines.push(`spot_range = ${Number((obj.light.distance || 20).toFixed(2))}`);
        lines.push(`spot_angle = ${Number((obj.light.angle || 45).toFixed(2))}`);
      }
    }

    if (obj.rigidbody && nodeType === 'RigidBody3D') {
      lines.push(`mass = ${Number((obj.rigidbody.mass ?? 1).toFixed(3))}`);
      lines.push(
        `gravity_scale = ${obj.rigidbody.useGravity ? '1.0' : '0.0'}`
      );
      lines.push(`linear_damp = ${Number((obj.rigidbody.drag ?? 0.1).toFixed(3))}`);
    }

    // Mesh sub-resource (directly on MeshInstance3D, or as child MeshInstance3D when root is a Body3D)
    const createMeshSub = (geom: string, matId?: string): string => {
      const mSubId = ensureMaterialSub(matId);
      const map: Record<string, string> = {
        box: 'BoxMesh',
        sphere: 'SphereMesh',
        cylinder: 'CylinderMesh',
        capsule: 'CapsuleMesh',
        plane: 'PlaneMesh',
        torus: 'TorusMesh',
        cone: 'CylinderMesh',
      };
      const godotMeshType = map[geom] || 'BoxMesh';
      const id = `${godotMeshType}_${subCounter++}`;
      const mLines = [`[sub_resource type="${godotMeshType}" id="${id}"]`];
      if (geom === 'cone') mLines.push('top_radius = 0.0');
      if (mSubId) mLines.push(`material = SubResource("${mSubId}")`);
      subResources.push(mLines.join('\n'));
      return id;
    };

    if (obj.mesh && nodeType === 'MeshInstance3D') {
      const meshSub = createMeshSub(obj.mesh.geometry, obj.mesh.materialId);
      lines.push(`mesh = SubResource("${meshSub}")`);
      if (!obj.mesh.castShadow) lines.push('cast_shadow = 0');
    }

    nodeBlocks.push(lines.join('\n'));

    const selfPath = parentPath === '.' ? nName : `${parentPath}/${nName}`;

    // If this node became a PhysicsBody3D and ALSO had a mesh, emit child MeshInstance3D
    if (obj.mesh && nodeType !== 'MeshInstance3D' && nodeType.endsWith('3D')) {
      const meshSub = createMeshSub(obj.mesh.geometry, obj.mesh.materialId);
      nodeBlocks.push(
        [
          `[node name="MeshInstance3D" type="MeshInstance3D" parent="${selfPath}"]`,
          `mesh = SubResource("${meshSub}")`,
        ].join('\n')
      );
    }

    // Emit child CollisionShape3D if node has a collider
    if (obj.collider && nodeType.endsWith('3D') && nodeType !== 'CollisionShape3D') {
      const cShapeType =
        obj.collider.shape === 'sphere'
          ? 'SphereShape3D'
          : obj.collider.shape === 'capsule'
          ? 'CapsuleShape3D'
          : 'BoxShape3D';
      const cid = `${cShapeType}_${subCounter++}`;
      const cLines = [`[sub_resource type="${cShapeType}" id="${cid}"]`];
      if (cShapeType === 'BoxShape3D') {
        const sz = obj.collider.size || { x: 1, y: 1, z: 1 };
        cLines.push(
          `size = Vector3(${Number(sz.x.toFixed(4))}, ${Number(sz.y.toFixed(4))}, ${Number(sz.z.toFixed(4))})`
        );
      } else if (cShapeType === 'SphereShape3D') {
        cLines.push(`radius = ${Number((obj.collider.radius || 0.5).toFixed(4))}`);
      } else {
        cLines.push(`radius = ${Number((obj.collider.radius || 0.4).toFixed(4))}`);
        cLines.push(`height = ${Number((obj.collider.height || 1.8).toFixed(4))}`);
      }
      subResources.push(cLines.join('\n'));
      nodeBlocks.push(
        [
          `[node name="CollisionShape3D" type="CollisionShape3D" parent="${selfPath}"]`,
          `shape = SubResource("${cid}")`,
        ].join('\n')
      );
    }
  }

  const loadSteps = extResources.length + subResources.length + 1;
  const sections: string[] = [
    `[gd_scene load_steps=${loadSteps} format=3]`,
  ];
  if (extResources.length > 0) sections.push(extResources.join('\n'));
  if (subResources.length > 0) sections.push(subResources.join('\n\n'));
  sections.push(nodeBlocks.join('\n\n'));

  return `${sections.join('\n\n')}\n`;
}

function writeRawFileToZip(zip: JSZip, relativePath: string, entry: ProjectFileEntry) {
  const clean = relativePath.replace(/^res:\/\//i, '').replace(/^\/+/, '');
  if (!clean) return;
  if (entry.encoding === 'base64') {
    const b64 = entry.content.includes(',')
      ? entry.content.split(',').pop() || ''
      : entry.content;
    zip.file(clean, b64, { base64: true });
  } else {
    zip.file(clean, entry.content);
  }
}

function buildGodotZipInstance(project: ProjectData, includePixelMetadata: boolean): {
  zip: JSZip;
  manifest: BmManifest;
} {
  const zip = new JSZip();
  const writtenPaths = new Set<string>();

  // 1. First write all lossless preserved raw files at their exact original res:// paths
  const rawList: string[] = [];
  for (const rf of project.projectFiles || []) {
    const rel = rf.path.replace(/^res:\/\//i, '').replace(/^\/+/, '');
    if (!rel) continue;
    rawList.push(`res://${rel}`);
    if (includePixelMetadata) {
      writeRawFileToZip(zip, `raw/${rel}`, rf);
    } else {
      writeRawFileToZip(zip, rel, rf);
      writtenPaths.add(rel.toLowerCase());
    }
  }

  // 2. Always write up-to-date project.godot (if raw had one and exporting Godot zip, update cleanly unless user only imported raw)
  const godotIni = serializeProjectToGodotIni(project);
  zip.file('project.godot', godotIni);

  // 3. Write all scenes as real Godot 4 .tscn files
  const scenePaths: string[] = [];
  for (const sc of project.scenes) {
    const slug = sanitizeFileSlug(sc.name, 'Scene');
    const relPath = `scenes/${slug}.tscn`;
    scenePaths.push(`res://${relPath}`);
    const tscn = serializeSceneToTscn(
      sc,
      project.materials,
      project.scripts,
      project.dimension
    );
    zip.file(relPath, tscn);
    writtenPaths.add(relPath.toLowerCase());
  }

  // 4. Write all materials as real .tres StandardMaterial3D resources
  for (const mat of project.materials) {
    const slug = sanitizeFileSlug(mat.name, mat.id);
    const relPath = `materials/${slug}.tres`;
    zip.file(relPath, serializeMaterialToTres(mat));
  }

  // 5. Write all scripts (.gd, .cs, .js)
  for (const scr of project.scripts) {
    const ext =
      scr.language === 'gdscript'
        ? '.gd'
        : scr.language === 'csharp'
        ? '.cs'
        : '.js';
    const baseName = scr.name.endsWith(ext)
      ? sanitizeFileSlug(scr.name)
      : `${sanitizeFileSlug(scr.name)}${ext}`;
    const relPath = `scripts/${baseName}`;
    zip.file(relPath, scr.code);
  }

  // 6. Write all plugins into Godot 4 standard addons/<slug>/
  for (const plg of project.plugins || []) {
    const slug = sanitizeFileSlug(plg.slug, 'plugin');
    zip.file(`addons/${slug}/plugin.cfg`, plg.cfgSource);
    const scriptName = plg.scriptPath.replace(/^\/+/, '') || 'plugin.gd';
    zip.file(`addons/${slug}/${scriptName}`, plg.scriptCode);
    for (const extra of plg.extraFiles || []) {
      const cleanExtra = extra.path.replace(/^\/+/, '');
      if (cleanExtra) zip.file(`addons/${slug}/${cleanExtra}`, extra.content);
    }
  }

  // 7. Write imported binary textures/models if not already in raw res://
  for (const tex of project.textures || []) {
    const rel = (tex.resourcePath || `res://textures/${sanitizeFileSlug(tex.name)}`)
      .replace(/^res:\/\//i, '')
      .replace(/^\/+/, '');
    if (!writtenPaths.has(rel.toLowerCase()) && tex.dataUrl.includes(',')) {
      zip.file(rel, tex.dataUrl.split(',').pop() || '', { base64: true });
      writtenPaths.add(rel.toLowerCase());
    }
  }
  for (const mod of project.models || []) {
    const rel = (mod.resourcePath || `res://models/${sanitizeFileSlug(mod.name)}`)
      .replace(/^res:\/\//i, '')
      .replace(/^\/+/, '');
    if (!writtenPaths.has(rel.toLowerCase()) && mod.dataUrl.includes(',')) {
      zip.file(rel, mod.dataUrl.split(',').pop() || '', { base64: true });
      writtenPaths.add(rel.toLowerCase());
    }
  }

  const manifest: BmManifest = {
    format: 'PXBM',
    version: BM_VERSION,
    engine: 'Pixel Engine',
    godotConfigVersion: 5,
    projectName: project.name,
    dimension: project.dimension,
    createdAt: new Date().toISOString(),
    sceneCount: project.scenes.length,
    materialCount: project.materials.length,
    scriptCount: project.scripts.length,
    pluginCount: (project.plugins || []).length,
    rawFileCount: rawList.length,
    scenes: scenePaths,
    rawFiles: rawList,
  };

  if (includePixelMetadata) {
    zip.file('bm.manifest.json', JSON.stringify(manifest, null, 2));
    // Avoid duplicating huge raw content twice inside .pixelproj.json inside .bm
    const slimProject: ProjectData = {
      ...project,
      projectFiles: undefined,
    };
    zip.file('project.pixelproj.json', JSON.stringify(slimProject));
  }

  return { zip, manifest };
}

/**
 * Checks whether a buffer starts with the `PXBM` binary header.
 */
export function hasBmMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length > BM_HEADER_BYTES &&
    bytes[0] === BM_MAGIC[0] &&
    bytes[1] === BM_MAGIC[1] &&
    bytes[2] === BM_MAGIC[2] &&
    bytes[3] === BM_MAGIC[3]
  );
}

/**
 * Packs a ProjectData (including all lossless res:// raw files) into a real `.bm` binary Uint8Array.
 */
export async function exportProjectToBmBytes(
  project: ProjectData
): Promise<{ bytes: Uint8Array; manifest: BmManifest }> {
  const { zip, manifest } = buildGodotZipInstance(project, true);
  const zipPayload = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const out = new Uint8Array(BM_HEADER_BYTES + zipPayload.length);
  out[0] = BM_MAGIC[0];
  out[1] = BM_MAGIC[1];
  out[2] = BM_MAGIC[2];
  out[3] = BM_MAGIC[3];
  const view = new DataView(out.buffer);
  view.setUint16(4, BM_VERSION, true);
  view.setUint16(6, 0, true);
  out.set(zipPayload, BM_HEADER_BYTES);
  return { bytes: out, manifest };
}

export async function exportProjectToBmBlob(
  project: ProjectData
): Promise<{ blob: Blob; manifest: BmManifest }> {
  const { bytes, manifest } = await exportProjectToBmBytes(project);
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/x-pixel-bm',
    }),
    manifest,
  };
}

/**
 * Unpacks a `.bm` binary Uint8Array (or plain ZIP payload) back into a lossless `ProjectData`.
 */
export async function unpackBmBytesToProject(
  input: Uint8Array
): Promise<{ project: ProjectData; manifest: BmManifest | null; entries: string[] }> {
  let payload = input;
  if (hasBmMagicHeader(input)) {
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const version = view.getUint16(4, true);
    if (version > BM_VERSION) {
      throw new Error(`Unsupported .bm version (v${version}).`);
    }
    payload = input.subarray(BM_HEADER_BYTES);
  }

  const zip = await JSZip.loadAsync(payload);
  const entries = Object.keys(zip.files).filter((k) => !zip.files[k].dir);

  let manifest: BmManifest | null = null;
  const manifestEntry = zip.file('bm.manifest.json');
  if (manifestEntry) {
    try {
      manifest = JSON.parse(await manifestEntry.async('string')) as BmManifest;
    } catch {
      manifest = null;
    }
  }

  const projEntry = zip.file('project.pixelproj.json');
  if (!projEntry) {
    throw new Error(
      'Invalid .bm file: it does not contain an internal project.pixelproj.json.'
    );
  }

  const parsed = JSON.parse(await projEntry.async('string')) as ProjectData;
  if (!parsed || !Array.isArray(parsed.scenes)) {
    throw new Error('Corrupted .bm file: missing scenes.');
  }

  // Restore every lossless raw file from raw/
  const restoredRaw: ProjectFileEntry[] = [];
  const now = new Date().toISOString();
  for (const [path, fileEntry] of Object.entries(zip.files)) {
    if (fileEntry.dir || !path.startsWith('raw/')) continue;
    const rel = path.slice(4);
    if (!rel) continue;
    const isText = isLikelyTextPath(rel);
    if (isText) {
      const content = await fileEntry.async('string');
      restoredRaw.push({
        path: `res://${rel}`,
        mimeType: guessMimeType(rel),
        encoding: 'utf8',
        content,
        size: new TextEncoder().encode(content).length,
        updatedAt: now,
      });
    } else {
      const u8 = await fileEntry.async('uint8array');
      const b64 = await fileEntry.async('base64');
      restoredRaw.push({
        path: `res://${rel}`,
        mimeType: guessMimeType(rel),
        encoding: 'base64',
        content: b64,
        size: u8.length,
        updatedAt: now,
      });
    }
  }

  const project: ProjectData = {
    ...parsed,
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    updatedAt: now,
    projectFiles: restoredRaw.length > 0 ? restoredRaw : parsed.projectFiles,
    settings: createDefaultProjectSettings(parsed.settings),
  };

  return { project, manifest, entries };
}

export async function importBmFileToProject(
  file: File
): Promise<{ project: ProjectData; manifest: BmManifest | null; entries: string[] }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return unpackBmBytesToProject(buf);
}

/**
 * Generates a real Godot 4.x project `.zip` archive containing `project.godot`,
 * `.tscn` scenes, `.tres` materials, scripts, addons, and all lossless raw `res://` files.
 */
export async function exportProjectToGodotZipBlob(
  project: ProjectData
): Promise<{ blob: Blob; report: BmConversionReport }> {
  const { zip, manifest } = buildGodotZipInstance(project, false);
  const entries = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const outputName = `${sanitizeFileSlug(project.name)}_godot4.zip`;
  return {
    blob,
    report: {
      sourceName: project.name,
      outputName,
      outputBytes: blob.size,
      projectName: project.name,
      sceneCount: manifest.sceneCount,
      materialCount: manifest.materialCount,
      scriptCount: manifest.scriptCount,
      pluginCount: manifest.pluginCount,
      rawFileCount: manifest.rawFileCount,
      entries,
    },
  };
}

/**
 * Converts a `.bm` file directly into a real Godot 4.x project `.zip` archive.
 */
export async function convertBmFileToGodotZip(
  bmFile: File
): Promise<{ blob: Blob; report: BmConversionReport; project: ProjectData }> {
  const { project } = await importBmFileToProject(bmFile);
  const { blob, report } = await exportProjectToGodotZipBlob(project);
  return {
    blob,
    project,
    report: {
      ...report,
      sourceName: bmFile.name,
    },
  };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadProjectAsBm(
  project: ProjectData
): Promise<BmConversionReport> {
  const { blob, manifest } = await exportProjectToBmBlob(project);
  const fileName = `${sanitizeFileSlug(project.name)}.bm`;
  triggerBlobDownload(blob, fileName);
  return {
    sourceName: project.name,
    outputName: fileName,
    outputBytes: blob.size,
    projectName: project.name,
    sceneCount: manifest.sceneCount,
    materialCount: manifest.materialCount,
    scriptCount: manifest.scriptCount,
    pluginCount: manifest.pluginCount,
    rawFileCount: manifest.rawFileCount,
    entries: [...manifest.scenes, ...manifest.rawFiles],
  };
}

export async function downloadProjectAsGodotZip(
  project: ProjectData
): Promise<BmConversionReport> {
  const { blob, report } = await exportProjectToGodotZipBlob(project);
  triggerBlobDownload(blob, report.outputName);
  return report;
}

export function downloadProjectGodotIni(project: ProjectData): void {
  const ini = serializeProjectToGodotIni(project);
  const blob = new Blob([ini], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, 'project.godot');
}

export function isLikelyTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  return /\.(godot|tscn|tres|gd|gdshader|shader|cs|js|ts|json|cfg|ini|import|txt|md|xml|svg|csv|yaml|yml|toml|glsl|vert|frag|obj|mtl|uid|gitignore|gitattributes)$/.test(
    lower
  );
}

export function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  if (lower.endsWith('.gltf')) return 'model/gltf+json';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (isLikelyTextPath(lower)) return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

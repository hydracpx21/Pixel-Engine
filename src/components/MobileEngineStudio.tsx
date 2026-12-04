import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Crosshair,
  FolderOpen,
  GitBranch,
  Grid,
  Maximize2,
  Menu,
  Monitor,
  Mountain,
  Move,
  Package,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plus,
  Puzzle,
  Redo2,
  RotateCw,
  Save,
  Settings,
  Shield,
  Sliders,
  Square,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  AnimationClipAsset,
  BlueprintAsset,
  ConsoleLogEntry,
  DimensionMode,
  EngineViewportMetrics,
  GameObject,
  GeometryKind,
  MaterialAsset,
  ProjectData,
  SceneData,
  ScriptAsset,
  ScriptLanguage,
  TerrainBrushMode,
  TransformToolMode,
} from '../types/engine';
import { AddEntityPreset, HierarchyPanel } from './HierarchyPanel';
import { EngineViewport } from './EngineViewport';
import { InspectorPanel } from './InspectorPanel';
import { AssetsBrowserPanel } from './AssetsBrowserPanel';
import { ConsolePanel } from './ConsolePanel';
import { ProjectSettingsPanel, SettingsCategory } from './ProjectSettingsPanel';
import { AnimationStudioPanel } from './AnimationStudioPanel';
import { GodotImportModal } from './GodotImportModal';
import { NativeExportModal } from './NativeExportModal';
import { MaterialShaderStudio } from './MaterialShaderStudio';
import { BlueprintGraphEditor } from './BlueprintGraphEditor';
import { PANEL_METADATA, StudioPanelId } from './DockPanelFrame';
import { PixelTabBar } from './PixelTabBar';
import { PixelSelect } from './PixelSelect';
import {
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
} from '../engine/templates';
import { compileScriptAsset, transpileCSharpToJS } from '../engine/csharpTranspiler';
import { createDefaultBlueprintAsset } from '../engine/blueprintRuntime';
import { importModelFileWithMeta, importTextureFile } from '../engine/modelLoader';
import { createDefaultWorldPartition } from '../engine/worldStreaming';
import {
  downloadProjectJson,
  resolveProjectSettings,
} from '../engine/projectStorage';
import {
  EditorPluginHostBridge,
  PluginRuntimeRegistry,
  runEnabledPlugins,
} from '../engine/pluginSystem';

interface MobileEngineStudioProps {
  project: ProjectData;
  onSaveProject: (project: ProjectData) => void;
  onExitToManager: (project: ProjectData) => void;
}

type MobileDockSide = 'left' | 'right' | 'bottom';
type MobileCenterTab = 'viewport' | 'game' | 'animation' | 'scripts';

interface MobilePanelConfig {
  side: MobileDockSide;
  minimized: boolean;
}

const MOBILE_DOCK_STORAGE_KEY = 'pixel_engine_mobile_dock_v1';

const DEFAULT_MOBILE_DOCKS: Record<StudioPanelId, MobilePanelConfig> = {
  hierarchy: { side: 'left', minimized: false },
  inspector: { side: 'right', minimized: false },
  assets: { side: 'bottom', minimized: false },
  console: { side: 'bottom', minimized: false },
  materials: { side: 'bottom', minimized: false },
};

function loadMobileDocks(): Record<StudioPanelId, MobilePanelConfig> {
  try {
    const raw = localStorage.getItem(MOBILE_DOCK_STORAGE_KEY);
    if (!raw) return DEFAULT_MOBILE_DOCKS;
    return { ...DEFAULT_MOBILE_DOCKS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_MOBILE_DOCKS;
  }
}

export const MobileEngineStudio: React.FC<MobileEngineStudioProps> = ({
  project: initialProject,
  onSaveProject,
  onExitToManager,
}) => {
  const [project, setProject] = useState<ProjectData>(() =>
    initialProject.blueprints && initialProject.blueprints.length > 0
      ? initialProject
      : {
          ...initialProject,
          blueprints: [createDefaultBlueprintAsset('BP_ActorBehavior')],
        }
  );
  const [undoStack, setUndoStack] = useState<ProjectData[]>([]);
  const [redoStack, setRedoStack] = useState<ProjectData[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialProject.scenes[0]?.objects.find((o) => o.tag === 'Player')?.id ||
      initialProject.scenes[0]?.objects.find(
        (o) => o.mesh && o.tag !== 'Ground'
      )?.id ||
      initialProject.scenes[0]?.objects[0]?.id ||
      null
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [centerTab, setCenterTab] = useState<MobileCenterTab>('viewport');
  const [showColliders, setShowColliders] = useState(false);
  const [toolMode, setToolMode] = useState<TransformToolMode>('translate');
  const [terrainBrush, setTerrainBrush] = useState<TerrainBrushMode>('raise');
  const [focusTrigger, setFocusTrigger] = useState(0);

  // Mobile Roblox-style dock state
  const [activePanel, setActivePanel] = useState<StudioPanelId | null>(null);
  const [panelConfigs, setPanelConfigs] = useState<
    Record<StudioPanelId, MobilePanelConfig>
  >(() => loadMobileDocks());
  const [minimizedPanels, setMinimizedPanels] = useState<StudioPanelId[]>([]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialCategory, setSettingsInitialCategory] =
    useState<SettingsCategory>('general');
  const [pluginRegistry, setPluginRegistry] = useState<PluginRuntimeRegistry>({
    tools: [],
    customTypes: [],
    autoloads: [],
    teardowns: [],
  });
  const [godotImportOpen, setGodotImportOpen] = useState(false);
  const [nativeExportOpen, setNativeExportOpen] = useState(false);

  const [activeScriptId, setActiveScriptId] = useState<string | null>(
    initialProject.scripts[0]?.id || null
  );
  const [scriptEditorMode, setScriptEditorMode] = useState<'code' | 'blueprint'>('code');
  const [activeBlueprintId, setActiveBlueprintId] = useState<string | null>(
    () => project.blueprints?.[0]?.id || null
  );
  const [activeMaterialId, setActiveMaterialId] = useState<string>(
    initialProject.materials[0]?.id || ''
  );
  const [showTranspiled, setShowTranspiled] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Pronto');

  const modelInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);

  const [logs, setLogs] = useState<ConsoleLogEntry[]>([
    {
      id: 'init_mob',
      level: 'info',
      message: `Pixel Engine Mobile iniciada ("${initialProject.name}").`,
      timestamp: new Date().toTimeString().slice(0, 8),
      source: 'Engine',
    },
  ]);
  const [metrics, setMetrics] = useState<EngineViewportMetrics>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    objectCount: 0,
  });

  const resolvedSettings = useMemo(
    () => resolveProjectSettings(project),
    [project]
  );

  const activeScene = useMemo(
    () =>
      project.scenes.find((s) => s.id === project.activeSceneId) ||
      project.scenes[0],
    [project]
  );

  const selectedObject = useMemo(
    () => activeScene.objects.find((o) => o.id === selectedId) || null,
    [activeScene, selectedId]
  );

  const currentScript = useMemo(
    () =>
      project.scripts.find((s) => s.id === activeScriptId) ||
      project.scripts[0] ||
      null,
    [project.scripts, activeScriptId]
  );

  useEffect(() => {
    try {
      localStorage.setItem(MOBILE_DOCK_STORAGE_KEY, JSON.stringify(panelConfigs));
    } catch {
      // ignore quota error
    }
  }, [panelConfigs]);

  const pushLog = useCallback(
    (entry: Omit<ConsoleLogEntry, 'id' | 'timestamp'>) => {
      const ts = new Date().toTimeString().slice(0, 8);
      setLogs((prev) => [
        ...prev.slice(-120),
        {
          ...entry,
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: ts,
        },
      ]);
    },
    []
  );

  const commitProjectMutation = useCallback(
    (updater: (prev: ProjectData) => ProjectData, recordUndo = true) => {
      setProject((prev) => {
        if (recordUndo) {
          setUndoStack((st) => [...st.slice(-20), prev]);
          setRedoStack([]);
        }
        return {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((st) => {
      if (st.length === 0) return st;
      const previous = st[st.length - 1];
      setRedoStack((r) => [...r, project]);
      setProject(previous);
      return st.slice(0, -1);
    });
  }, [project]);

  const handleRedo = useCallback(() => {
    setRedoStack((st) => {
      if (st.length === 0) return st;
      const next = st[st.length - 1];
      setUndoStack((u) => [...u, project]);
      setProject(next);
      return st.slice(0, -1);
    });
  }, [project]);

  const updateActiveScene = useCallback(
    (updater: (scene: SceneData) => SceneData, recordUndo = true) => {
      commitProjectMutation(
        (prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId ? updater(s) : s
          ),
        }),
        recordUndo
      );
    },
    [commitProjectMutation]
  );

  // Refs for live EditorPlugin host bridge
  const pluginsRef = useRef(project.plugins || []);
  pluginsRef.current = project.plugins || [];
  const activeSceneRef = useRef(activeScene);
  activeSceneRef.current = activeScene;
  const selectedObjectRef = useRef(selectedObject);
  selectedObjectRef.current = selectedObject;
  const projectMaterialsRef = useRef(project.materials);
  projectMaterialsRef.current = project.materials;
  const updateActiveSceneRef = useRef(updateActiveScene);
  updateActiveSceneRef.current = updateActiveScene;
  const commitProjectMutationRef = useRef(commitProjectMutation);
  commitProjectMutationRef.current = commitProjectMutation;
  const pushLogRef = useRef(pushLog);
  pushLogRef.current = pushLog;

  const enabledPluginsSignature = useMemo(
    () =>
      JSON.stringify(
        (project.plugins || [])
          .filter((p) => p.enabled)
          .map((p) => [p.id, p.name, p.language, p.scriptPath, p.scriptCode])
      ),
    [project.plugins]
  );

  useEffect(() => {
    const bridge: EditorPluginHostBridge = {
      getSceneObjects: () => activeSceneRef.current.objects,
      getSelectedObject: () => selectedObjectRef.current,
      spawnObject: (opts) => {
        const id = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const defaultMatId =
          projectMaterialsRef.current[0]?.id || 'mat_obsidian_metal';
        let matId = defaultMatId;
        if (opts.color) {
          const customMatId = `mat_plg_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 5)}`;
          const newMat: MaterialAsset = {
            id: customMatId,
            name: `${opts.name || 'Plugin'}_Mat`,
            color: opts.color,
            roughness: 0.4,
            metalness: 0.15,
            emissive: '#000000',
            emissiveIntensity: 0,
            opacity: 1,
            clearcoat: 0.1,
            wireframe: false,
            shaderPreset: 'standard',
            vertexShader: DEFAULT_VERTEX_SHADER,
            fragmentShader: DEFAULT_FRAGMENT_SHADER,
          };
          commitProjectMutationRef.current(
            (prev) => ({ ...prev, materials: [...prev.materials, newMat] }),
            false
          );
          matId = customMatId;
        }
        const geom: GeometryKind = opts.geometry || 'box';
        const entity: GameObject = {
          id,
          name: opts.name || 'PluginNode',
          parentId: null,
          active: true,
          tag: opts.tag || 'Plugin',
          transform: {
            position: {
              x: opts.position?.x ?? 0,
              y: opts.position?.y ?? 1,
              z: opts.position?.z ?? 0,
            },
            rotation: {
              x: opts.rotation?.x ?? 0,
              y: opts.rotation?.y ?? 0,
              z: opts.rotation?.z ?? 0,
            },
            scale: {
              x: opts.scale?.x ?? 1,
              y: opts.scale?.y ?? 1,
              z: opts.scale?.z ?? 1,
            },
          },
          mesh: {
            geometry: geom,
            materialId: matId,
            castShadow: true,
            receiveShadow: true,
          },
          collider: {
            shape: geom === 'sphere' ? 'sphere' : geom === 'capsule' ? 'capsule' : 'box',
            size: { x: 1, y: 1, z: 1 },
            radius: 0.5,
            isTrigger: false,
            friction: 0.5,
            layer: 0,
            collisionMask: 255,
          },
        };
        updateActiveSceneRef.current((sc) => ({
          ...sc,
          objects: [...sc.objects, entity],
        }));
        setSelectedId(id);
        return id;
      },
      updateObject: (id, patch) => {
        updateActiveSceneRef.current((sc) => ({
          ...sc,
          objects: sc.objects.map((o) =>
            o.id !== id
              ? o
              : {
                  ...o,
                  name: patch.name ?? o.name,
                  active: patch.active ?? o.active,
                  transform: {
                    position: { ...o.transform.position, ...patch.position },
                    rotation: { ...o.transform.rotation, ...patch.rotation },
                    scale: { ...o.transform.scale, ...patch.scale },
                  },
                }
          ),
        }));
      },
      createMaterial: (opts) => {
        const mat: MaterialAsset = {
          id: `mat_plg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: opts.name || 'PluginMaterial',
          color: opts.color || '#d4d4d8',
          roughness: opts.roughness ?? 0.4,
          metalness: opts.metalness ?? 0.2,
          emissive: '#000000',
          emissiveIntensity: 0,
          opacity: 1,
          clearcoat: 0.1,
          wireframe: false,
          shaderPreset: 'standard',
          vertexShader: DEFAULT_VERTEX_SHADER,
          fragmentShader: DEFAULT_FRAGMENT_SHADER,
        };
        commitProjectMutationRef.current((prev) => ({
          ...prev,
          materials: [...prev.materials, mat],
        }));
        return mat;
      },
      log: (level, message, source) => {
        pushLogRef.current({ level, message, source: source || 'Plugins' });
      },
    };

    const registry = runEnabledPlugins(pluginsRef.current, bridge);
    setPluginRegistry(registry);
    return () => {
      registry.teardowns.forEach((fn) => fn());
    };
  }, [enabledPluginsSignature]);

  const handleUpdateObject = useCallback(
    (updated: GameObject) => {
      updateActiveScene((sc) => ({
        ...sc,
        objects: sc.objects.map((o) => (o.id === updated.id ? updated : o)),
      }));
    },
    [updateActiveScene]
  );

  const handleUpdateTransform = useCallback(
    (id: string, transform: GameObject['transform']) => {
      updateActiveScene((sc) => ({
        ...sc,
        objects: sc.objects.map((o) =>
          o.id === id ? { ...o, transform } : o
        ),
      }));
    },
    [updateActiveScene]
  );

  const handleSculptTerrain = useCallback(
    (terrainObjId: string, heightDeltas: number[]) => {
      updateActiveScene(
        (sc) => ({
          ...sc,
          objects: sc.objects.map((o) =>
            o.id === terrainObjId && o.terrain
              ? { ...o, terrain: { ...o.terrain, heightDeltas } }
              : o
          ),
        }),
        false
      );
    },
    [updateActiveScene]
  );

  const handleSculptWorldChunks = useCallback(
    (terrainObjId: string, chunks: Record<string, number[]>) => {
      updateActiveScene(
        (sc) => ({
          ...sc,
          objects: sc.objects.map((o) =>
            o.id === terrainObjId && o.terrain?.worldPartition
              ? {
                  ...o,
                  terrain: {
                    ...o.terrain,
                    worldPartition: {
                      ...o.terrain.worldPartition,
                      chunks,
                    },
                  },
                }
              : o
          ),
        }),
        false
      );
    },
    [updateActiveScene]
  );

  const handleUpsertClip = useCallback(
    (clip: AnimationClipAsset) => {
      commitProjectMutation((prev) => {
        const list = prev.animations || [];
        const exists = list.some((c) => c.id === clip.id);
        return {
          ...prev,
          animations: exists
            ? list.map((c) => (c.id === clip.id ? clip : c))
            : [...list, clip],
        };
      });
    },
    [commitProjectMutation]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitProjectMutation((prev) => ({
        ...prev,
        animations: (prev.animations || []).filter((c) => c.id !== clipId),
      }));
    },
    [commitProjectMutation]
  );

  const handleCreateAnimationClipFromAssets = useCallback(() => {
    const idx = (project.animations || []).length + 1;
    const newClip: AnimationClipAsset = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `Animacao_${idx}`,
      duration: 1.5,
      loop: true,
      loopMode: 'linear',
      interpolation: 'linear',
      fps: 30,
      source: 'keyframe',
      resourcePath: `res://animations/Animacao_${idx}.tres`,
      tracks: [
        {
          id: `trk_${Date.now()}`,
          boneName: 'position',
          trackType: 'position_3d',
          propertyPath: '.:position',
          interpolation: 'linear',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
            { time: 1.5, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
          ],
        },
      ],
    };
    commitProjectMutation((prev) => ({
      ...prev,
      animations: [...(prev.animations || []), newClip],
    }));
    setActivePanel(null);
    setCenterTab('animation');
  }, [project.animations, commitProjectMutation]);

  const handleAddEntity = useCallback(
    (preset: AddEntityPreset) => {
      const id = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const defaultMatId = project.materials[0]?.id || 'mat_obsidian_metal';
      const base: GameObject = {
        id,
        name: 'GameObject',
        parentId: null,
        active: true,
        tag: 'Untagged',
        transform: {
          position: { x: 0, y: 2, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      };

      if (preset === 'point_light') {
        base.name = 'Point Light';
        base.tag = 'Light';
        base.transform.position = { x: 0, y: 4, z: 0 };
        base.light = {
          kind: 'point',
          color: '#ffffff',
          intensity: 3,
          distance: 18,
          angle: 45,
          castShadow: false,
        };
      } else if (preset === 'spot_light') {
        base.name = 'Spot Light';
        base.tag = 'Light';
        base.transform.position = { x: 0, y: 6, z: 2 };
        base.light = {
          kind: 'spot',
          color: '#fff4dc',
          intensity: 4,
          distance: 25,
          angle: 35,
          castShadow: true,
        };
      } else if (preset === 'dir_light') {
        base.name = 'Luz Direcional';
        base.tag = 'Light';
        base.transform.position = { x: 15, y: 25, z: 12 };
        base.light = {
          kind: 'directional',
          color: '#ffffff',
          intensity: 2,
          distance: 0,
          angle: 45,
          castShadow: true,
        };
      } else if (preset === 'camera') {
        base.name = 'Câmera';
        base.tag = 'MainCamera';
        base.transform.position = { x: 0, y: 5, z: 12 };
        base.camera = {
          projection: project.dimension === '2D' ? 'orthographic' : 'perspective',
          fov: 55,
          orthoSize: 8,
          near: 0.1,
          far: 400,
          isMain: false,
        };
      } else if (preset === 'terrain') {
        const segs = 48;
        base.name = 'Terreno';
        base.tag = 'Terrain';
        base.transform.position = { x: 0, y: 0, z: 0 };
        base.terrain = {
          size: 80,
          segments: segs,
          heightScale: 5.5,
          frequency: 0.045,
          seed: Math.floor(Math.random() * 500),
          heightDeltas: new Array((segs + 1) * (segs + 1)).fill(0),
        };
      } else if (preset === 'world_terrain') {
        base.name = 'Mundo Gigante (2048m)';
        base.tag = 'Terrain';
        base.transform.position = { x: 0, y: 0, z: 0 };
        base.terrain = {
          size: 2048,
          segments: 32,
          heightScale: 16,
          frequency: 0.015,
          seed: Math.floor(Math.random() * 900),
          heightDeltas: [],
          worldPartition: createDefaultWorldPartition(2048, 64),
        };
      } else if (preset === 'rigged_character') {
        base.name = 'Personagem Rigged';
        base.tag = 'Player';
        base.transform.position = { x: 0, y: 0, z: 0 };
        base.mesh = {
          geometry: 'capsule',
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
        };
        base.skeletonRig = {
          enabled: true,
          rigType: 'biped',
          showSkeleton: true,
          activeClipId: (project.animations || [])[0]?.id,
          playing: true,
          loop: true,
          speed: 1,
          bonePoses: {},
        };
        base.collider = {
          shape: 'capsule',
          size: { x: 0.7, y: 1.85, z: 0.7 },
          radius: 0.35,
          height: 1.85,
          offset: { x: 0, y: 0.92, z: 0 },
          isTrigger: false,
          friction: 0.5,
          layer: 0,
          collisionMask: 255,
        };
        base.rigidbody = {
          enabled: true,
          bodyType: 'dynamic',
          mass: 1,
          useGravity: true,
          drag: 0.12,
          bounciness: 0.05,
        };
      } else if (preset === 'water') {
        base.name = 'Água';
        base.tag = 'Water';
        base.transform.position = { x: 0, y: -0.35, z: 0 };
        base.water = {
          size: 100,
          waveSpeed: 1.4,
          waveHeight: 0.18,
          deepColor: '#0c2d48',
          shallowColor: '#1e6b8c',
          opacity: 0.85,
        };
      } else if (preset === 'vegetation') {
        base.name = 'Vegetação';
        base.tag = 'Vegetation';
        base.transform.position = { x: 0, y: 0, z: 0 };
        base.vegetation = {
          count: 65,
          spread: 70,
          minScale: 0.8,
          maxScale: 1.4,
          windStrength: 0.35,
          seed: Math.floor(Math.random() * 400),
        };
      } else if (preset !== 'empty') {
        const labels: Record<GeometryKind, string> = {
          box: 'Cube',
          sphere: 'Sphere',
          cylinder: 'Cylinder',
          cone: 'Cone',
          capsule: 'Capsule',
          torus: 'Torus',
          plane: 'Plane',
          composite_character: 'Player',
          composite_crate: 'Supply Crate',
          composite_crystal: 'Crystal',
          composite_tree: 'Pine Tree',
          sprite2d: 'Sprite 2D',
          imported_model: 'Modelo 3D',
        };
        base.name = labels[preset];
        base.mesh = {
          geometry: preset,
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
        };
        base.collider = {
          shape:
            preset === 'sphere'
              ? 'sphere'
              : preset === 'capsule'
              ? 'capsule'
              : 'box',
          size: { x: 1, y: preset === 'composite_character' ? 1.8 : 1, z: 1 },
          radius: 0.5,
          height: 1.8,
          isTrigger: false,
          friction: 0.5,
          layer: 0,
          collisionMask: 255,
        };
      }

      updateActiveScene((sc) => ({
        ...sc,
        objects: [...sc.objects, base],
      }));
      setSelectedId(id);
      pushLog({
        level: 'info',
        message: `Objeto "${base.name}" adicionado à cena.`,
        source: 'Scene',
      });
    },
    [
      project.materials,
      project.animations,
      project.dimension,
      updateActiveScene,
      pushLog,
    ]
  );

  const handleSpawnImportedModel = useCallback(
    (modelId: string) => {
      const model = (project.models || []).find((m) => m.id === modelId);
      if (!model) return;
      const id = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const defaultMatId = project.materials[0]?.id || 'mat_obsidian_metal';
      const cleanName = model.name.replace(/\.[^/.]+$/, '');
      const entity: GameObject = {
        id,
        name: cleanName || model.name,
        parentId: null,
        active: true,
        tag: 'Model3D',
        transform: {
          position: { x: 0, y: 1, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        mesh: {
          geometry: 'imported_model',
          modelId: model.id,
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
          useModelMaterials: true,
          normalizeScale: true,
          uvScale: 1,
        },
      };
      updateActiveScene((sc) => ({
        ...sc,
        objects: [...sc.objects, entity],
      }));
      setSelectedId(id);
      setActivePanel(null);
      setCenterTab('viewport');
    },
    [project.models, project.materials, updateActiveScene]
  );

  const handleImportModelFiles = useCallback(
    async (files: FileList, attachToSelected = false) => {
      const defaultMatId = project.materials[0]?.id || 'mat_obsidian_metal';
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const { model: imported, extractedClips } =
            await importModelFileWithMeta(file);
          const cleanName = imported.name.replace(/\.[^/.]+$/, '');
          commitProjectMutation((prev) => {
            const nextModels = [...(prev.models || []), imported];
            const nextAnimations = [
              ...(prev.animations || []),
              ...extractedClips,
            ];
            let nextSelectedId = selectedId;

            const updatedScenes = prev.scenes.map((sc) => {
              if (sc.id !== prev.activeSceneId) return sc;
              if (attachToSelected && selectedId) {
                return {
                  ...sc,
                  objects: sc.objects.map((o) =>
                    o.id === selectedId
                      ? {
                          ...o,
                          mesh: {
                            ...(o.mesh || {
                              materialId: defaultMatId,
                              castShadow: true,
                              receiveShadow: true,
                            }),
                            geometry: 'imported_model' as const,
                            modelId: imported.id,
                            useModelMaterials: true,
                            normalizeScale: true,
                            uvScale: o.mesh?.uvScale ?? 1,
                          },
                        }
                      : o
                  ),
                };
              }
              const newObjId = `obj_${Date.now()}_${Math.random()
                .toString(36)
                .slice(2, 6)}`;
              nextSelectedId = newObjId;
              const spawned: GameObject = {
                id: newObjId,
                name: cleanName || imported.name,
                parentId: null,
                active: true,
                tag: 'Model3D',
                transform: {
                  position: { x: 0, y: 1, z: 0 },
                  rotation: { x: 0, y: 0, z: 0 },
                  scale: { x: 1, y: 1, z: 1 },
                },
                mesh: {
                  geometry: 'imported_model',
                  modelId: imported.id,
                  materialId: defaultMatId,
                  castShadow: true,
                  receiveShadow: true,
                  useModelMaterials: true,
                  normalizeScale: true,
                  uvScale: 1,
                },
              };
              return { ...sc, objects: [...sc.objects, spawned] };
            });

            if (nextSelectedId) setSelectedId(nextSelectedId);
            return {
              ...prev,
              models: nextModels,
              animations: nextAnimations,
              scenes: updatedScenes,
            };
          });
          pushLog({
            level: 'info',
            message: `Modelo ${imported.name} importado (${imported.vertexCount} verts).`,
            source: 'Importer',
          });
        } catch (err) {
          pushLog({
            level: 'error',
            message:
              err instanceof Error ? err.message : `Erro ao importar ${file.name}.`,
            source: 'Importer',
          });
        }
      }
    },
    [project.materials, selectedId, commitProjectMutation, pushLog]
  );

  const handleImportTextureFiles = useCallback(
    async (files: FileList, attachToSelected = false) => {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const tex = await importTextureFile(file);
          commitProjectMutation((prev) => ({
            ...prev,
            textures: [...(prev.textures || []), tex],
            scenes:
              attachToSelected && selectedId
                ? prev.scenes.map((sc) =>
                    sc.id !== prev.activeSceneId
                      ? sc
                      : {
                          ...sc,
                          objects: sc.objects.map((o) =>
                            o.id === selectedId && o.mesh
                              ? {
                                  ...o,
                                  mesh: {
                                    ...o.mesh,
                                    textureId: tex.id,
                                    uvScale: o.mesh.uvScale ?? 1,
                                  },
                                }
                              : o
                          ),
                        }
                  )
                : prev.scenes,
          }));
          pushLog({
            level: 'info',
            message: `Textura "${tex.name}" importada.`,
            source: 'Textures',
          });
        } catch (err) {
          pushLog({
            level: 'error',
            message:
              err instanceof Error ? err.message : `Falha em ${file.name}.`,
            source: 'Textures',
          });
        }
      }
    },
    [selectedId, commitProjectMutation, pushLog]
  );

  const handleSave = useCallback(() => {
    onSaveProject(project);
    setStatusLabel('Salvo');
    setTimeout(() => setStatusLabel(isPlaying ? 'Jogando' : 'Pronto'), 1800);
  }, [onSaveProject, project, isPlaying]);

  useEffect(() => {
    if (!resolvedSettings.autoSave) return;
    const t = window.setTimeout(() => {
      onSaveProject(project);
    }, 1800);
    return () => window.clearTimeout(t);
  }, [project, resolvedSettings.autoSave, onSaveProject]);

  useEffect(() => {
    const flushSave = () => onSaveProject(project);
    window.addEventListener('pagehide', flushSave);
    window.addEventListener('beforeunload', flushSave);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      window.removeEventListener('beforeunload', flushSave);
    };
  }, [project, onSaveProject]);

  const handlePlay = () => {
    if (!isPlaying) {
      setIsPlaying(true);
      setIsPaused(false);
      setActivePanel(null);
      setStatusLabel('Jogando');
    } else if (isPaused) {
      setIsPaused(false);
      setStatusLabel('Jogando');
    }
  };

  const handlePause = () => {
    if (!isPlaying) return;
    setIsPaused((p) => !p);
  };

  const handleStop = () => {
    if (!isPlaying) return;
    setIsPlaying(false);
    setIsPaused(false);
    setStatusLabel('Pronto');
  };

  const handleCreateMaterial = (preset?: Omit<MaterialAsset, 'id'>) => {
    const id = `mat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const mat: MaterialAsset = preset
      ? { ...preset, id }
      : {
          id,
          name: `Material_${project.materials.length + 1}`,
          color: '#e4e4e7',
          roughness: 0.35,
          metalness: 0.25,
          emissive: '#000000',
          emissiveIntensity: 0,
          opacity: 1,
          clearcoat: 0.2,
          wireframe: false,
          shaderPreset: 'standard',
          vertexShader: DEFAULT_VERTEX_SHADER,
          fragmentShader: DEFAULT_FRAGMENT_SHADER,
          shaderParams: {
            speed: 1.5,
            scale: 6,
            rimPower: 2.5,
            cutoff: 0.35,
            secondaryColor: '#00d2ff',
          },
        };
    commitProjectMutation((prev) => ({
      ...prev,
      materials: [...prev.materials, mat],
    }));
    setActiveMaterialId(id);
  };

  const handleCreateScript = (lang: ScriptLanguage) => {
    const idx = project.scripts.length + 1;
    const id = `script_${Date.now()}`;
    const asset: ScriptAsset =
      lang === 'csharp'
        ? {
            id,
            name: `Behaviour${idx}.cs`,
            language: 'csharp',
            code: `using PixelEngine;\n\npublic class Behaviour${idx} : PixelBehaviour\n{\n    public float speed = 4.0f;\n\n    void Update(float dt)\n    {\n        transform.Rotate(0f, 45f * dt, 0f);\n    }\n}`,
          }
        : {
            id,
            name: `Script${idx}.js`,
            language: 'javascript',
            code: `function onUpdate(self, dt) {\n  self.transform.rotation.y += 45 * dt;\n}`,
          };
    commitProjectMutation((prev) => ({
      ...prev,
      scripts: [...prev.scripts, asset],
    }));
    setActiveScriptId(id);
  };

  const handleCreateBlueprint = () => {
    const existing = project.blueprints || [];
    const idx = existing.length + 1;
    const bp = createDefaultBlueprintAsset(`BP_Behavior_${idx}`);
    commitProjectMutation((prev) => ({
      ...prev,
      blueprints: [...(prev.blueprints || []), bp],
    }));
    setActiveBlueprintId(bp.id);
    pushLog({
      level: 'info',
      message: `Blueprint "${bp.name}" criado.`,
      source: 'Blueprint',
    });
  };

  const handleUpdateBlueprint = (updated: BlueprintAsset) => {
    commitProjectMutation((prev) => ({
      ...prev,
      blueprints: (prev.blueprints || []).map((bp) =>
        bp.id === updated.id ? updated : bp
      ),
    }));
  };

  const handleDeleteBlueprint = (bpId: string) => {
    const existing = project.blueprints || [];
    if (existing.length <= 1) return;
    const remaining = existing.filter((b) => b.id !== bpId);
    commitProjectMutation((prev) => ({
      ...prev,
      blueprints: remaining,
      scenes: prev.scenes.map((sc) => ({
        ...sc,
        objects: sc.objects.map((o) =>
          o.blueprint?.blueprintId === bpId
            ? { ...o, blueprint: undefined }
            : o
        ),
      })),
    }));
    if (activeBlueprintId === bpId) {
      setActiveBlueprintId(remaining[0]?.id || null);
    }
  };

  const handleAttachBlueprintToSelected = (bpId: string) => {
    if (!selectedObject) return;
    const bpName =
      (project.blueprints || []).find((b) => b.id === bpId)?.name || 'Blueprint';
    handleUpdateObject({
      ...selectedObject,
      blueprint: {
        blueprintId: bpId,
        enabled: true,
      },
    });
    pushLog({
      level: 'info',
      message: `Blueprint "${bpName}" anexado em "${selectedObject.name}".`,
      source: 'Blueprint',
    });
  };

  const handleOpenBlueprintEditor = (bpId?: string) => {
    if (bpId) setActiveBlueprintId(bpId);
    setActivePanel(null);
    setScriptEditorMode('blueprint');
    setCenterTab('scripts');
  };

  const handleCompileScriptCheck = () => {
    if (!currentScript) return;
    const res = compileScriptAsset(currentScript, {
      input: {
        GetKey: () => false,
        GetKeyDown: () => false,
        GetAxis: () => 0,
      },
      debug: { log: () => {}, warn: () => {}, error: () => {} },
      time: { deltaTime: 0.016, elapsed: 0 },
      findByName: () => null,
    });
    pushLog({
      level: res.error ? 'error' : 'info',
      message: res.error
        ? `Erro em ${currentScript.name}: ${res.error}`
        : `${currentScript.name} compilado sem erros.`,
      source: 'Compiler',
    });
  };

  const openMobilePanel = (pid: StudioPanelId) => {
    setMinimizedPanels((prev) => prev.filter((id) => id !== pid));
    setActivePanel((cur) => (cur === pid ? null : pid));
  };

  const minimizeActivePanel = () => {
    if (!activePanel) return;
    const pid = activePanel;
    setMinimizedPanels((prev) => (prev.includes(pid) ? prev : [...prev, pid]));
    setActivePanel(null);
  };

  const moveMobilePanelSide = (pid: StudioPanelId, side: MobileDockSide) => {
    setPanelConfigs((prev) => ({
      ...prev,
      [pid]: { ...prev[pid], side },
    }));
  };

  const hasTerrain = activeScene.objects.some((o) => o.active && o.terrain);
  const activeSide: MobileDockSide = activePanel
    ? panelConfigs[activePanel].side
    : 'bottom';

  const renderMobilePanelBody = (pid: StudioPanelId) => {
    if (pid === 'hierarchy') {
      return (
        <HierarchyPanel
          fullWidth
          hideHeader
          sceneName={activeScene.name}
          objects={activeScene.objects}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
          }}
          onToggleActive={(id) =>
            updateActiveScene((sc) => ({
              ...sc,
              objects: sc.objects.map((o) =>
                o.id === id ? { ...o, active: !o.active } : o
              ),
            }))
          }
          onDuplicate={(id) => {
            const src = activeScene.objects.find((o) => o.id === id);
            if (!src) return;
            const copy: GameObject = {
              ...JSON.parse(JSON.stringify(src)),
              id: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: `${src.name} (Cópia)`,
            };
            updateActiveScene((sc) => ({ ...sc, objects: [...sc.objects, copy] }));
            setSelectedId(copy.id);
          }}
          onDelete={(id) => {
            updateActiveScene((sc) => ({
              ...sc,
              objects: sc.objects.filter((o) => o.id !== id && o.parentId !== id),
            }));
            if (selectedId === id) setSelectedId(null);
          }}
          onAddEntity={handleAddEntity}
        />
      );
    }
    if (pid === 'inspector') {
      return (
        <InspectorPanel
          fullWidth
          hideHeader
          selectedObject={selectedObject}
          allObjects={activeScene.objects}
          materials={project.materials}
          models={project.models || []}
          textures={project.textures || []}
          animations={project.animations || []}
          blueprints={project.blueprints || []}
          defaultGravityY={resolvedSettings.gravity.y}
          onUpdateObject={handleUpdateObject}
          onImportModelFiles={(files, attach) =>
            void handleImportModelFiles(files, attach)
          }
          onImportTextureFiles={(files, attach) =>
            void handleImportTextureFiles(files, attach)
          }
          onOpenMaterialEditor={(matId) => {
            if (matId) setActiveMaterialId(matId);
            openMobilePanel('materials');
          }}
          onOpenAnimationStudio={() => {
            setActivePanel(null);
            setCenterTab('animation');
          }}
          onOpenBlueprintEditor={handleOpenBlueprintEditor}
        />
      );
    }
    if (pid === 'assets') {
      return (
        <AssetsBrowserPanel
          hideHeader
          materials={project.materials}
          scripts={project.scripts}
          scenes={project.scenes}
          animations={project.animations || []}
          models={project.models || []}
          textures={project.textures || []}
          activeSceneId={project.activeSceneId}
          selectedObjectId={selectedId}
          onSpawnPrimitive={handleAddEntity}
          onSpawnImportedModel={handleSpawnImportedModel}
          onImportModelFiles={(files) =>
            void handleImportModelFiles(files, false)
          }
          onDeleteModel={(modelId) =>
            commitProjectMutation((prev) => ({
              ...prev,
              models: (prev.models || []).filter((m) => m.id !== modelId),
            }))
          }
          onApplyMaterial={(matId) => {
            if (!selectedObject?.mesh) return;
            handleUpdateObject({
              ...selectedObject,
              mesh: {
                ...selectedObject.mesh,
                materialId: matId,
                useModelMaterials: false,
              },
            });
          }}
          onApplyTexture={(textureId) => {
            if (!selectedObject?.mesh) return;
            handleUpdateObject({
              ...selectedObject,
              mesh: {
                ...selectedObject.mesh,
                textureId,
                uvScale: selectedObject.mesh.uvScale ?? 1,
              },
            });
          }}
          onImportTextureFiles={(files) =>
            void handleImportTextureFiles(files, Boolean(selectedObject?.mesh))
          }
          onDeleteTexture={(textureId) =>
            commitProjectMutation((prev) => ({
              ...prev,
              textures: (prev.textures || []).filter((t) => t.id !== textureId),
            }))
          }
          onOpenMaterialEditor={() => openMobilePanel('materials')}
          onOpenScript={(scriptId) => {
            setActiveScriptId(scriptId);
            setActivePanel(null);
            setCenterTab('scripts');
          }}
          onOpenAnimationClip={(clipId) => {
            if (selectedObject?.skeletonRig) {
              handleUpdateObject({
                ...selectedObject,
                skeletonRig: {
                  ...selectedObject.skeletonRig,
                  activeClipId: clipId,
                },
              });
            }
            if (selectedObject?.animationPlayer) {
              handleUpdateObject({
                ...selectedObject,
                animationPlayer: {
                  ...selectedObject.animationPlayer,
                  currentClipId: clipId,
                },
              });
            }
            setActivePanel(null);
            setCenterTab('animation');
          }}
          onOpenAnimationStudio={() => {
            setActivePanel(null);
            setCenterTab('animation');
          }}
          onCreateAnimationClip={handleCreateAnimationClipFromAssets}
          onOpenGodotImport={() => setGodotImportOpen(true)}
          onSelectScene={(sceneId) => {
            commitProjectMutation((prev) => ({ ...prev, activeSceneId: sceneId }));
            setSelectedId(null);
          }}
        />
      );
    }
    if (pid === 'console') {
      return (
        <ConsolePanel
          hideHeader
          logs={logs}
          onClear={() => setLogs([])}
          onExecuteCommand={(cmd) => {
            pushLog({ level: 'info', message: `> ${cmd}`, source: 'CMD' });
            if (cmd.toLowerCase() === 'play') handlePlay();
            else if (cmd.toLowerCase() === 'stop') handleStop();
            else if (cmd.toLowerCase() === 'save') handleSave();
            else if (cmd.toLowerCase() === 'clear') setLogs([]);
          }}
        />
      );
    }
    return (
      <MaterialShaderStudio
        compact
        materials={project.materials}
        textures={project.textures || []}
        activeMaterialId={activeMaterialId}
        selectedObjectHasMesh={Boolean(selectedObject?.mesh)}
        onSelectMaterial={setActiveMaterialId}
        onCreateMaterial={handleCreateMaterial}
        onUpdateMaterial={(updated) =>
          commitProjectMutation((prev) => ({
            ...prev,
            materials: prev.materials.map((m) =>
              m.id === updated.id ? updated : m
            ),
          }))
        }
        onDeleteMaterial={(id) =>
          commitProjectMutation((prev) => ({
            ...prev,
            materials: prev.materials.filter((m) => m.id !== id),
          }))
        }
        onApplyMaterialToSelected={(matId) => {
          if (!selectedObject?.mesh) return;
          handleUpdateObject({
            ...selectedObject,
            mesh: {
              ...selectedObject.mesh,
              materialId: matId,
              useModelMaterials: false,
            },
          });
        }}
        onAddEssentialTextures={(newTexs) => {
          commitProjectMutation((prev) => {
            const existing = new Set((prev.textures || []).map((t) => t.name));
            return {
              ...prev,
              textures: [
                ...(prev.textures || []),
                ...newTexs.filter((t) => !existing.has(t.name)),
              ],
            };
          });
        }}
        onImportTextureFiles={(files) =>
          void handleImportTextureFiles(files, false)
        }
      />
    );
  };

  return (
    <div className="h-[100dvh] w-full bg-[#040405] text-zinc-100 flex flex-col overflow-hidden pt-safe pb-safe relative select-none">
      <input
        ref={modelInputRef}
        type="file"
        accept=".fbx,.obj,.gltf,.glb"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleImportModelFiles(e.target.files, false);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={textureInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleImportTextureFiles(
              e.target.files,
              Boolean(selectedObject?.mesh)
            );
            e.target.value = '';
          }
        }}
      />

      {/* COMPACT MOBILE TOP BAR */}
      <header className="h-11 px-2 bg-[#070709] border-b border-white/10 flex items-center justify-between gap-1.5 shrink-0 z-40">
        <div className="h-full flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isPlaying) handleStop();
              onExitToManager(project);
            }}
            title="Voltar para Projetos"
            className="w-8 h-8 rounded-[3px] bg-[#111115] border border-white/12 flex items-center justify-center text-zinc-200 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
          </button>

          {/* Compact Pixel Engine Mode Switch */}
          <PixelTabBar
            variant="top"
            items={[
              { id: 'viewport', icon: Box, label: '3D' },
              { id: 'game', icon: Monitor, label: 'Game' },
              { id: 'scripts', icon: Code2, label: 'Code' },
            ]}
            activeId={centerTab === 'animation' ? null : centerTab}
            onSelect={(tabId) => {
              setCenterTab(tabId);
              setActivePanel(null);
            }}
          />
        </div>

        {/* Transport + Menu */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={isPlaying && !isPaused ? handlePause : handlePlay}
            title={isPlaying && !isPaused ? 'Pausar' : 'Play'}
            className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
              isPlaying
                ? 'bg-white text-[#070709]'
                : 'bg-[#121218] border border-white/15 text-white'
            }`}
          >
            {isPlaying && !isPaused ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current" />
            )}
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={handleStop}
              title="Parar"
              className="w-9 h-9 rounded-lg bg-[#16161C] border border-white/20 flex items-center justify-center text-white cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            title="Salvar"
            className="w-9 h-9 rounded-lg bg-[#111115] border border-white/12 flex items-center justify-center text-zinc-200 cursor-pointer"
          >
            <Save className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Menu da Engine"
            className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${
              menuOpen
                ? 'bg-white text-[#070709] border-white'
                : 'bg-[#111115] border-white/12 text-zinc-200'
            }`}
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* MAIN STAGE (100% FULLSCREEN CANVAS DOMINANT) */}
      <div className="flex-1 min-h-0 relative overflow-hidden bg-[#060608]">
        {(centerTab === 'viewport' || centerTab === 'game') && (
          <div className="w-full h-full relative">
            <EngineViewport
              sceneData={activeScene}
              materials={project.materials}
              scripts={project.scripts}
              blueprints={project.blueprints || []}
              animations={project.animations || []}
              models={project.models || []}
              textures={project.textures || []}
              dimension={project.dimension}
              projectSettings={resolvedSettings}
              viewMode={centerTab === 'game' ? 'game' : 'viewport'}
              selectedId={selectedId}
              isPlaying={isPlaying}
              isPaused={isPaused}
              toolMode={toolMode}
              terrainBrush={terrainBrush}
              brushRadius={6}
              brushStrength={2}
              focusTrigger={focusTrigger}
              showColliders={showColliders}
              hidePlayControlsBanner
              onSelectObject={setSelectedId}
              onUpdateTransform={handleUpdateTransform}
              onSculptTerrain={handleSculptTerrain}
              onSculptWorldChunks={handleSculptWorldChunks}
              onChangeToolMode={setToolMode}
              onChangeTerrainBrush={setTerrainBrush}
              onLog={pushLog}
              onMetrics={setMetrics}
            />

            {/* Compact Floating Mobile Edit Bar (when not playing) */}
            {!isPlaying && !activePanel && (
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none z-10">
                <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-xl bg-black/75 backdrop-blur-md border border-white/12">
                  <button
                    type="button"
                    onClick={() => setToolMode('translate')}
                    className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                      toolMode === 'translate'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-300'
                    }`}
                  >
                    <Move className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setToolMode('rotate')}
                    className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                      toolMode === 'rotate'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-300'
                    }`}
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setToolMode('scale')}
                    className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                      toolMode === 'scale'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-300'
                    }`}
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                  {hasTerrain && (
                    <button
                      type="button"
                      onClick={() => setToolMode('terrain')}
                      className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                        toolMode === 'terrain'
                          ? 'bg-white text-[#070709]'
                          : 'text-zinc-300'
                      }`}
                    >
                      <Mountain className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="pointer-events-auto flex items-center gap-1 p-1 rounded-xl bg-black/75 backdrop-blur-md border border-white/12">
                  <button
                    type="button"
                    onClick={() => handleAddEntity('box')}
                    title="Adicionar Cubo"
                    className="w-9 h-9 rounded-lg text-zinc-200 hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedId}
                    onClick={() => setFocusTrigger((c) => c + 1)}
                    title="Focar"
                    className="w-9 h-9 rounded-lg text-zinc-200 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                  >
                    <Crosshair className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveScene((sc) => ({
                        ...sc,
                        environment: {
                          ...sc.environment,
                          gridVisible: !sc.environment.gridVisible,
                        },
                      }))
                    }
                    className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                      activeScene.environment.gridVisible
                        ? 'bg-white/20 text-white'
                        : 'text-zinc-400'
                    }`}
                  >
                    <Grid className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Telemetry Chip bottom-right when editing */}
            {!isPlaying && !activePanel && (
              <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md border border-white/12 text-[10px] font-mono-tabular text-zinc-300 pointer-events-none">
                {metrics.fps} FPS · {project.dimension} · {statusLabel}
              </div>
            )}
          </div>
        )}

        {centerTab === 'animation' && (
          <AnimationStudioPanel
            selectedObject={selectedObject}
            allObjects={activeScene.objects}
            animations={project.animations || []}
            materials={project.materials}
            models={project.models || []}
            textures={project.textures || []}
            onSelectObject={(id) => setSelectedId(id)}
            onUpdateObject={handleUpdateObject}
            onCreateRiggedCharacter={() => handleAddEntity('rigged_character')}
            onUpsertClip={handleUpsertClip}
            onDeleteClip={handleDeleteClip}
            onBackToViewport={() => setCenterTab('viewport')}
            onLog={(level, msg) =>
              pushLog({ level, message: msg, source: 'Animation' })
            }
          />
        )}

        {centerTab === 'scripts' && (
          <div className="w-full h-full flex flex-col overflow-hidden bg-[#060608]">
            <div className="h-9 px-2 bg-[#08080B] border-b border-white/10 flex items-center justify-between gap-1.5 shrink-0">
              <PixelTabBar
                variant="compact"
                items={[
                  { id: 'code', label: 'Código (C#/JS)', icon: Code2 },
                  {
                    id: 'blueprint',
                    label: 'Blueprints (UE5)',
                    icon: GitBranch,
                    badge: (project.blueprints || []).length,
                  },
                ]}
                activeId={scriptEditorMode}
                onSelect={setScriptEditorMode}
              />
            </div>

            {scriptEditorMode === 'blueprint' ? (
              <div className="flex-1 min-h-0 overflow-hidden">
                <BlueprintGraphEditor
                  compact
                  blueprints={project.blueprints || []}
                  activeBlueprintId={activeBlueprintId}
                  selectedObject={selectedObject}
                  onSelectBlueprint={setActiveBlueprintId}
                  onCreateBlueprint={handleCreateBlueprint}
                  onUpdateBlueprint={handleUpdateBlueprint}
                  onDeleteBlueprint={handleDeleteBlueprint}
                  onAttachBlueprintToSelected={handleAttachBlueprintToSelected}
                  onLog={(level, message) =>
                    pushLog({ level, message, source: 'Blueprint' })
                  }
                />
              </div>
            ) : (
              <>
                <div className="p-2 border-b border-white/10 bg-[#0B0B0E] flex items-center gap-1.5 overflow-x-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCreateScript('csharp')}
                    className="h-9 px-3 rounded-lg bg-white text-[#070709] text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    + C#
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateScript('javascript')}
                    className="h-9 px-3 rounded-lg bg-[#15151B] border border-white/15 text-xs text-white shrink-0 cursor-pointer"
                  >
                    + JS
                  </button>
                  <PixelSelect
                    value={currentScript?.id || ''}
                    onChange={(val) => setActiveScriptId(val)}
                    options={project.scripts.map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.language === 'csharp' ? 'C#' : 'JS'})`,
                    }))}
                    className="flex-1 min-w-[120px] h-9 px-2.5 rounded-lg"
                  />
                  {currentScript?.language === 'csharp' && (
                    <button
                      type="button"
                      onClick={() => setShowTranspiled((v) => !v)}
                      className="h-9 px-2.5 rounded-lg bg-[#14141A] border border-white/15 text-xs text-zinc-200 shrink-0 cursor-pointer"
                    >
                      {showTranspiled ? 'C#' : 'JS'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCompileScriptCheck}
                    className="h-9 px-3 rounded-lg bg-white text-[#070709] text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Compilar
                  </button>
                  {project.scripts.length > 1 && currentScript && (
                    <button
                      type="button"
                      onClick={() =>
                        commitProjectMutation((prev) => ({
                          ...prev,
                          scripts: prev.scripts.filter(
                            (s) => s.id !== currentScript.id
                          ),
                        }))
                      }
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-red-400 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {currentScript && (
                  <textarea
                    spellCheck={false}
                    readOnly={showTranspiled && currentScript.language === 'csharp'}
                    value={
                      showTranspiled && currentScript.language === 'csharp'
                        ? transpileCSharpToJS(currentScript.code)
                        : currentScript.code
                    }
                    onChange={(e) =>
                      commitProjectMutation((prev) => ({
                        ...prev,
                        scripts: prev.scripts.map((s) =>
                          s.id === currentScript.id
                            ? { ...s, code: e.target.value }
                            : s
                        ),
                      }))
                    }
                    className="flex-1 p-3 bg-[#060608] text-zinc-100 font-mono-tabular text-xs leading-relaxed resize-none focus:outline-none"
                  />
                )}
              </>
            )}
          </div>
        )}

        {/* MINIMIZED LATERAL COLLAPSED TABS (ROBLOX-STYLE) */}
        {minimizedPanels.map((pid, idx) => {
          const side = panelConfigs[pid].side;
          const meta = PANEL_METADATA[pid];
          const Icon = meta.icon;
          if (side === 'left') {
            return (
              <button
                key={pid}
                type="button"
                onClick={() => openMobilePanel(pid)}
                style={{ top: `${64 + idx * 52}px` }}
                className="absolute left-0 z-30 h-11 px-2 rounded-r-xl bg-[#0D0D12]/95 border border-l-0 border-white/25 text-white flex items-center gap-1.5 shadow-xl cursor-pointer"
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="text-[11px] font-semibold">
                  {meta.shortTitle}
                </span>
              </button>
            );
          }
          if (side === 'right') {
            return (
              <button
                key={pid}
                type="button"
                onClick={() => openMobilePanel(pid)}
                style={{ top: `${64 + idx * 52}px` }}
                className="absolute right-0 z-30 h-11 px-2 rounded-l-xl bg-[#0D0D12]/95 border border-r-0 border-white/25 text-white flex items-center gap-1.5 shadow-xl cursor-pointer"
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="text-[11px] font-semibold">
                  {meta.shortTitle}
                </span>
              </button>
            );
          }
          return null;
        })}

        {/* ROBLOX-STYLE REPOSITIONABLE & COLLAPSIBLE MOBILE PANEL DRAWER */}
        {activePanel && (
          <div
            className={`absolute z-30 bg-[#0B0B0E] border-white/15 shadow-2xl flex flex-col overflow-hidden ${
              activeSide === 'left'
                ? 'left-0 top-0 bottom-0 w-[86%] max-w-[340px] border-r rounded-r-2xl'
                : activeSide === 'right'
                ? 'right-0 top-0 bottom-0 w-[86%] max-w-[340px] border-l rounded-l-2xl'
                : 'left-0 right-0 bottom-0 h-[66%] border-t rounded-t-3xl'
            }`}
          >
            {/* Panel Header with Side Reposition + Minimize + Close */}
            <div className="h-11 px-3 border-b border-white/10 bg-[#0E0E13] flex items-center justify-between gap-2 shrink-0">
              <span className="font-display text-xs font-bold text-white truncate">
                {PANEL_METADATA[activePanel].title}
              </span>

              <div className="flex items-center gap-1 shrink-0">
                <div className="flex items-center bg-[#070709] border border-white/10 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => moveMobilePanelSide(activePanel, 'left')}
                    title="Mover para Esquerda"
                    className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                      activeSide === 'left'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-400'
                    }`}
                  >
                    <PanelLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveMobilePanelSide(activePanel, 'bottom')}
                    title="Mover para Baixo"
                    className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                      activeSide === 'bottom'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-400'
                    }`}
                  >
                    <PanelBottom className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveMobilePanelSide(activePanel, 'right')}
                    title="Mover para Direita"
                    className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                      activeSide === 'right'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-400'
                    }`}
                  >
                    <PanelRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={minimizeActivePanel}
                  title="Minimizar para lateral"
                  className="w-8 h-8 rounded-lg bg-[#14141A] text-zinc-200 flex items-center justify-center cursor-pointer"
                >
                  {activeSide === 'left' ? (
                    <ChevronLeft className="w-4 h-4" />
                  ) : activeSide === 'right' ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  title="Fechar painel"
                  className="w-8 h-8 rounded-lg text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderMobilePanelBody(activePanel)}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM THUMB DOCK BAR (Pixel Engine Architectural Rail) */}
      <footer className="h-12 bg-[#050507] border-t border-white/10 grid grid-cols-5 divide-x divide-white/8 shrink-0 z-40">
        {(
          [
            { id: 'hierarchy', label: 'Cena', icon: Box },
            { id: 'inspector', label: 'Inspetor', icon: Sliders },
            { id: 'assets', label: 'Assets', icon: Package },
            { id: 'materials', label: 'Materiais', icon: Palette },
            { id: 'console', label: 'Console', icon: Terminal },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activePanel === item.id;
          const isMin = minimizedPanels.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openMobilePanel(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] cursor-pointer relative transition-colors ${
                active
                  ? 'border-t-2 border-t-white bg-[#131318] text-white font-semibold'
                  : 'border-t-2 border-t-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{item.label}</span>
              {isMin && !active && (
                <span className="absolute top-1.5 right-2 w-1.5 h-1.5 bg-white" />
              )}
            </button>
          );
        })}
      </footer>

      {/* MOBILE OVERFLOW ACTION SHEET */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-[#0A0A0E] border-t sm:border border-white/15 rounded-t-xl sm:rounded-[4px] p-4 space-y-3 max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-display text-sm font-bold text-white">
                Menu da Engine · {project.name}
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-400">
                Edição & Cena
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleUndo();
                    setMenuOpen(false);
                  }}
                  disabled={undoStack.length === 0}
                  className="h-10 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" />
                  Desfazer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleRedo();
                    setMenuOpen(false);
                  }}
                  disabled={redoStack.length === 0}
                  className="h-10 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Redo2 className="w-4 h-4" />
                  Refazer
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(['2D', '3D'] as DimensionMode[]).map((dim) => (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => {
                      commitProjectMutation((prev) => ({ ...prev, dimension: dim }));
                      setMenuOpen(false);
                    }}
                    className={`h-10 rounded-[3px] border text-xs font-semibold cursor-pointer ${
                      project.dimension === dim
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-[#131319] border-white/12 text-zinc-300'
                    }`}
                  >
                    Modo {dim}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-white/10">
              <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-400">
                Arquivos & Importação
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  modelInputRef.current?.click();
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold flex items-center gap-2.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Importar Modelo 3D (.fbx / .obj / .gltf / .glb)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  textureInputRef.current?.click();
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Importar Textura (.png / .jpg / .webp)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setGodotImportOpen(true);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Package className="w-4 h-4" />
                Importar Godot 4 / ZIP
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSaveProject(project);
                  setNativeExportOpen(true);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Package className="w-4 h-4" />
                Exportar Build Nativa (Android / iOS / PC)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  downloadProjectJson(project);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                Baixar Backup .pixelproj.json
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsInitialCategory('plugins');
                  setSettingsOpen(true);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Puzzle className="w-4 h-4" />
                  Plugins (Addons Godot 4)
                </span>
                {(project.plugins || []).length > 0 && (
                  <span className="text-[11px] font-mono-tabular text-zinc-300">
                    {(project.plugins || []).filter((p) => p.enabled).length}/
                    {(project.plugins || []).length}
                  </span>
                )}
              </button>
            </div>

            {(pluginRegistry.tools.length > 0 || pluginRegistry.customTypes.length > 0) && (
              <div className="space-y-1.5 pt-1 border-t border-white/10">
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-400">
                  Plugins Ativos
                </div>
                {pluginRegistry.tools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      tool.run();
                    }}
                    className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer truncate"
                  >
                    <Puzzle className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </button>
                ))}
                {pluginRegistry.customTypes.map((ct) => (
                  <button
                    key={`${ct.pluginId}_${ct.name}`}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      handleAddEntity(ct.geometry);
                    }}
                    className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer truncate"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {ct.name} ({ct.baseType})
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1.5 pt-1 border-t border-white/10">
              <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-400">
                Sistema & Visualização
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setShowColliders((v) => !v);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4" />
                  Mostrar Gizmos de Colisor
                </span>
                <span className="text-[11px] font-mono-tabular">
                  {showColliders ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsInitialCategory('general');
                  setSettingsOpen(true);
                }}
                className="w-full h-10 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
                Configurações do Projeto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS MODAL */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3">
          <div className="w-full max-w-2xl h-[86dvh] bg-[#0B0B0E] border border-white/15 rounded-2xl overflow-hidden flex flex-col">
            <div className="h-11 px-4 border-b border-white/10 bg-[#070709] flex items-center justify-between shrink-0">
              <span className="font-display text-xs font-bold text-white">
                Configurações — {project.name}
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-8 h-8 flex items-center justify-center text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 p-2 bg-[#070709]">
              <ProjectSettingsPanel
                project={project}
                initialCategory={settingsInitialCategory}
                onPluginLog={(level, message) =>
                  pushLog({ level, message, source: 'Plugins' })
                }
                onUpdateProject={(updated) => commitProjectMutation(() => updated)}
                onSaveProjectNow={(updated) => {
                  commitProjectMutation(() => updated, false);
                  onSaveProject(updated);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {godotImportOpen && (
        <GodotImportModal
          mode="assets"
          onClose={() => setGodotImportOpen(false)}
          onImportComplete={(res) => {
            commitProjectMutation((prev) => ({
              ...prev,
              models: [...(prev.models || []), ...res.models],
              textures: [...(prev.textures || []), ...res.textures],
              animations: [...(prev.animations || []), ...res.animations],
              scripts: [...prev.scripts, ...res.scripts],
              plugins:
                res.plugins.length > 0
                  ? [
                      ...(prev.plugins || []).filter(
                        (oldP) => !res.plugins.some((newP) => newP.slug === oldP.slug)
                      ),
                      ...res.plugins,
                    ]
                  : prev.plugins,
              scenes:
                res.scenes.length > 0
                  ? [...prev.scenes, ...res.scenes]
                  : prev.scenes,
            }));
          }}
        />
      )}

      {nativeExportOpen && (
        <NativeExportModal
          project={project}
          onUpdateProject={(updated) => commitProjectMutation(() => updated)}
          onClose={() => setNativeExportOpen(false)}
          onExportSuccess={(msg) =>
            pushLog({ level: 'info', message: msg, source: 'NativeExporter' })
          }
        />
      )}
    </div>
  );
};

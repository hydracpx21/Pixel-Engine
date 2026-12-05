import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Crosshair,
  Film,
  FolderOpen,
  GitBranch,
  Grid,
  Layers,
  Maximize2,
  Menu,
  Minimize2,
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
  Sun,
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
import { BmConverterModal } from './BmConverterModal';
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
import {
  compileScriptAsset,
  transpileCSharpToJS,
  transpileGDScriptToJS,
} from '../engine/csharpTranspiler';
import {
  downloadProjectAsBm,
  downloadProjectAsGodotZip,
} from '../engine/bmFormat';
import { createDefaultBlueprintAsset } from '../engine/blueprintRuntime';
import {
  ACCEPTED_MODEL_IMPORT_EXTENSIONS,
  importModelPackageFiles,
  importTextureFile,
} from '../engine/modelLoader';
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
type MobileCenterTab = 'viewport' | 'game' | 'animation' | 'scripts' | 'library';
type LandscapeBottomTab = 'console' | 'assets' | 'animation' | 'materials';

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
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [centerTab, setCenterTab] = useState<MobileCenterTab>('viewport');
  const [showColliders, setShowColliders] = useState(false);
  const [toolMode, setToolMode] = useState<TransformToolMode>('translate');
  const [terrainBrush, setTerrainBrush] = useState<TerrainBrushMode>('raise');
  const [focusTrigger, setFocusTrigger] = useState(0);

  // Mobile portrait repositionable drawer state
  const [activePanel, setActivePanel] = useState<StudioPanelId | null>(null);
  const [panelConfigs, setPanelConfigs] = useState<
    Record<StudioPanelId, MobilePanelConfig>
  >(() => loadMobileDocks());
  const [minimizedPanels, setMinimizedPanels] = useState<StudioPanelId[]>([]);

  // Landscape docked workspace state (inspired by attached editor layout, NO far-left shortcut rail)
  const [leftDockOpen, setLeftDockOpen] = useState(true);
  const [rightDockOpen, setRightDockOpen] = useState(true);
  const [leftTopTab, setLeftTopTab] = useState<'scene' | 'import'>('scene');
  const [bottomDockTab, setBottomDockTab] = useState<LandscapeBottomTab | null>(null);
  const [bottomDockExpanded, setBottomDockExpanded] = useState(false);
  const [bottomDockPct, setBottomDockPct] = useState<number>(35);
  const leftCenterColRef = useRef<HTMLDivElement>(null);
  const [isViewportExpanded, setIsViewportExpanded] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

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
  const [bmConverterOpen, setBmConverterOpen] = useState(false);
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
      message: `Pixel Studio Pictures Mobile iniciada ("${initialProject.name}").`,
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
        setHasUnsavedChanges(true);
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

  const handleMakeLocalObject = useCallback(
    (id: string) => {
      const target = activeScene.objects.find((o) => o.id === id);
      if (!target || target.mesh?.geometry !== 'imported_model' || !target.mesh.modelId) {
        pushLog({
          level: 'warn',
          message: 'Make Local disponível apenas para modelos 3D importados.',
          source: 'Scene',
        });
        return;
      }
      const model = (project.models || []).find((m) => m.id === target.mesh!.modelId);
      if (!model) {
        pushLog({
          level: 'warn',
          message: 'Modelo de origem não encontrado.',
          source: 'Scene',
        });
        return;
      }
      const namedSubMeshes = Array.from(
        new Set((model.subMeshNames || []).filter((n) => Boolean(n && n.trim())))
      );
      if (namedSubMeshes.length > 64) {
        pushLog({
          level: 'warn',
          message: `Modelo com ${namedSubMeshes.length} sub-malhas é grande demais para Make Local (limite 64).`,
          source: 'Scene',
        });
        return;
      }

      const baseMesh = target.mesh;
      const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextMaterials: MaterialAsset[] = [];
      const localMaterialFor = (subName: string): string | undefined => {
        const sourceId =
          baseMesh.subMeshMaterials?.[subName] ||
          model.defaultSubMeshMaterialIds?.[subName] ||
          model.primaryMaterialId;
        const source = sourceId
          ? project.materials.find((m) => m.id === sourceId)
          : undefined;
        if (source) {
          const clone: MaterialAsset = {
            ...source,
            id: `mat_local_${stamp}_${nextMaterials.length}`,
            name: `${source.name} (Local)`,
            uvRepeat: source.uvRepeat ? { ...source.uvRepeat } : source.uvRepeat,
          };
          nextMaterials.push(clone);
          return clone.id;
        }
        const neutral: MaterialAsset = {
          id: `mat_local_${stamp}_${nextMaterials.length}`,
          name: `${model.name} Material (Local)`,
          color: '#d8dce3',
          roughness: 0.42,
          metalness: 0.08,
          emissive: '#000000',
          emissiveIntensity: 0,
          opacity: 1,
          clearcoat: 0.15,
          wireframe: false,
          doubleSided: false,
          envMapIntensity: 1,
          uvRepeat: { x: 1, y: 1 },
          shaderPreset: 'standard',
          vertexShader: DEFAULT_VERTEX_SHADER,
          fragmentShader: DEFAULT_FRAGMENT_SHADER,
        };
        nextMaterials.push(neutral);
        return neutral.id;
      };

      const splitBySubMesh = namedSubMeshes.length > 0;
      const subNames = splitBySubMesh ? namedSubMeshes : [model.name || 'Mesh'];
      const children: GameObject[] = subNames.map((subName, index) => {
        const materialId = splitBySubMesh ? localMaterialFor(subName) : undefined;
        return {
          id: `obj_${stamp}_local_${index}`,
          name: subName,
          parentId: target.id,
          active: true,
          tag: target.tag || 'Model3D',
          transform: {
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          mesh: {
            ...baseMesh,
            subMeshMaterials: materialId ? { [subName]: materialId } : undefined,
            hiddenSubMeshes: splitBySubMesh
              ? subNames.filter((n) => n !== subName)
              : undefined,
          },
        };
      });

      commitProjectMutation((prev) => ({
        ...prev,
        materials: [...prev.materials, ...nextMaterials],
        scenes: prev.scenes.map((sc) =>
          sc.id === prev.activeSceneId
            ? {
                ...sc,
                objects: [
                  ...sc.objects.map((o) =>
                    o.id === target.id
                      ? { ...o, name: `${o.name} (Local)`, mesh: undefined }
                      : o
                  ),
                  ...children,
                ],
              }
            : sc
        ),
      }));
      setSelectedId(target.id);
      pushLog({
        level: 'info',
        message: `Make Local: "${target.name}" expandido em ${children.length} nó(s) com ${nextMaterials.length} material(is) local(is).`,
        source: 'Scene',
      });
    },
    [activeScene.objects, project.models, project.materials, commitProjectMutation, pushLog]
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
      const pristineBase = project.materials.find(
        (m) => m.id === 'mat_arctic_white' && m.color.toLowerCase() === '#d8d8dd'
      );
      const needsFreshNeutralMat =
        !pristineBase &&
        preset !== 'empty' &&
        preset !== 'point_light' &&
        preset !== 'dir_light' &&
        preset !== 'spot_light' &&
        preset !== 'camera' &&
        preset !== 'terrain' &&
        preset !== 'world_terrain' &&
        preset !== 'water' &&
        preset !== 'vegetation';
      const freshNeutralMat: MaterialAsset | null = needsFreshNeutralMat
        ? {
            id: `mat_inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: 'Default PBR',
            color: '#d8dce3',
            roughness: 0.42,
            metalness: 0.08,
            emissive: '#000000',
            emissiveIntensity: 0,
            opacity: 1,
            clearcoat: 0.15,
            wireframe: false,
            doubleSided: false,
            envMapIntensity: 1,
            uvRepeat: { x: 1, y: 1 },
            shaderPreset: 'standard',
            vertexShader: DEFAULT_VERTEX_SHADER,
            fragmentShader: DEFAULT_FRAGMENT_SHADER,
          }
        : null;
      const defaultMatId =
        pristineBase?.id ||
        freshNeutralMat?.id ||
        project.materials[0]?.id ||
        'mat_obsidian_metal';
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
          composite_character: 'Player (1.80m)',
          composite_car: 'Carro (4.50m)',
          composite_door: 'Porta (2.20m)',
          composite_stairs: 'Escada (0.18m)',
          composite_crate: 'Supply Crate',
          composite_crystal: 'Crystal',
          composite_tree: 'Pine Tree',
          sprite2d: 'Sprite 2D',
          imported_model: 'Modelo 3D',
        };
        base.name = labels[preset];
        if (
          preset === 'composite_car' ||
          preset === 'composite_door' ||
          preset === 'composite_stairs' ||
          preset === 'composite_tree'
        ) {
          base.transform.position = {
            x: base.transform.position.x,
            y: 0,
            z: base.transform.position.z,
          };
        } else if (preset === 'composite_character') {
          base.transform.position = {
            x: base.transform.position.x,
            y: 0.9,
            z: base.transform.position.z,
          };
        }
        base.mesh = {
          geometry: preset,
          materialId: defaultMatId,
          castShadow: true,
          receiveShadow: true,
        };
        const colliderSize =
          preset === 'composite_car'
            ? { x: 1.84, y: 1.46, z: 4.5 }
            : preset === 'composite_door'
              ? { x: 1.02, y: 2.2, z: 0.14 }
              : preset === 'composite_stairs'
                ? { x: 1.2, y: 1.8, z: 2.8 }
                : preset === 'composite_character'
                  ? { x: 0.65, y: 1.8, z: 0.65 }
                  : { x: 1, y: 1, z: 1 };
        base.collider = {
          shape:
            preset === 'sphere'
              ? 'sphere'
              : preset === 'capsule'
              ? 'capsule'
              : 'box',
          size: colliderSize,
          radius: 0.5,
          height: 1.8,
          isTrigger: false,
          friction: 0.5,
          layer: 0,
          collisionMask: 255,
        };
      }

      if (freshNeutralMat) {
        freshNeutralMat.name = `${base.name} Material`;
        commitProjectMutation((prev) => ({
          ...prev,
          materials: [...prev.materials, freshNeutralMat],
          scenes: prev.scenes.map((sc) =>
            sc.id === prev.activeSceneId
              ? { ...sc, objects: [...sc.objects, base] }
              : sc
          ),
        }));
      } else {
        updateActiveScene((sc) => ({
          ...sc,
          objects: [...sc.objects, base],
        }));
      }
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
      const defaultMatId = model.primaryMaterialId || project.materials[0]?.id || 'mat_obsidian_metal';
      const cleanName = model.name.replace(/\.[^/.]+$/, '');
      const dims = model.metricBoundsSize || { x: 1.8, y: 1.8, z: 1.8 };
      const entity: GameObject = {
        id,
        name: cleanName || model.name,
        parentId: null,
        active: true,
        tag: 'Model3D',
        transform: {
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        mesh: {
          geometry: 'imported_model',
          modelId: model.id,
          materialId: defaultMatId,
          subMeshMaterials: model.defaultSubMeshMaterialIds
            ? { ...model.defaultSubMeshMaterialIds }
            : undefined,
          castShadow: true,
          receiveShadow: true,
          useModelMaterials: true,
          normalizeScale: true,
          metricPreset: 'auto',
          uvScale: 1,
        },
        collider: {
          shape: 'mesh_bounds',
          size: {
            x: Math.max(0.1, dims.x),
            y: Math.max(0.1, dims.y),
            z: Math.max(0.1, dims.z),
          },
          radius: Math.max(0.25, Math.max(dims.x, dims.z) * 0.5),
          isTrigger: false,
        },
      };
      updateActiveScene((sc) => ({
        ...sc,
        objects: [...sc.objects, entity],
      }));
      setSelectedId(id);
      setActivePanel(null);
      setCenterTab('viewport');
      setFocusTrigger((c) => c + 1);
    },
    [project.models, project.materials, updateActiveScene]
  );

  const handleImportModelFiles = useCallback(
    async (files: FileList, attachToSelected = false) => {
      try {
        const pkg = await importModelPackageFiles(files, {
          existingTextures: project.textures || [],
        });

        for (const w of pkg.warnings) {
          pushLog({ level: 'warn', message: w, source: 'Importer' });
        }

        if (pkg.models.length === 0) {
          if (pkg.textures.length > 0) {
            commitProjectMutation((prev) => {
              const existingIds = new Set((prev.textures || []).map((t) => t.id));
              const addedTex = pkg.textures.filter((t) => !existingIds.has(t.id));
              return {
                ...prev,
                textures: [...(prev.textures || []), ...addedTex],
              };
            });
            pushLog({
              level: 'info',
              message: `${pkg.textures.length} textura(s) extraída(s) e adicionada(s).`,
              source: 'Importer',
            });
          } else {
            pushLog({
              level: 'warn',
              message: 'Nenhum modelo 3D válido (.glb, .gltf, .fbx, .obj ou .zip) encontrado.',
              source: 'Importer',
            });
          }
          return;
        }

        let focusTargetId: string | null = null;
        const baseFallbackMatId = project.materials[0]?.id || 'mat_obsidian_metal';

        commitProjectMutation((prev) => {
          const existingTexIds = new Set((prev.textures || []).map((t) => t.id));
          const existingMatIds = new Set(prev.materials.map((m) => m.id));
          const addedTextures = pkg.textures.filter((t) => !existingTexIds.has(t.id));
          const addedMaterials = pkg.materials.filter((m) => !existingMatIds.has(m.id));
          const nextModels = [...(prev.models || []), ...pkg.models];
          const nextTextures = [...(prev.textures || []), ...addedTextures];
          const nextMaterials = [...prev.materials, ...addedMaterials];
          const nextAnimations = [...(prev.animations || []), ...pkg.animations];

          const updatedScenes = prev.scenes.map((sc) => {
            if (sc.id !== prev.activeSceneId) return sc;
            if (attachToSelected && selectedId && pkg.spawnInfos.length === 1) {
              const first = pkg.spawnInfos[0].model;
              focusTargetId = selectedId;
              return {
                ...sc,
                objects: sc.objects.map((o) =>
                  o.id === selectedId
                    ? {
                        ...o,
                        mesh: {
                          ...(o.mesh || {
                            materialId: first.primaryMaterialId || baseFallbackMatId,
                            castShadow: true,
                            receiveShadow: true,
                          }),
                          geometry: 'imported_model' as const,
                          modelId: first.id,
                          materialId: first.primaryMaterialId || o.mesh?.materialId || baseFallbackMatId,
                          subMeshMaterials: first.defaultSubMeshMaterialIds
                            ? { ...first.defaultSubMeshMaterialIds }
                            : undefined,
                          useModelMaterials: true,
                          normalizeScale: true,
                          metricPreset: 'auto' as const,
                          uvScale: o.mesh?.uvScale ?? 1,
                        },
                      }
                    : o
                ),
              };
            }

            const widths = pkg.spawnInfos.map((info) => Math.max(1.2, info.boundsSize.x));
            const gap = 1.4;
            const totalW =
              widths.reduce((acc, w) => acc + w, 0) + gap * Math.max(0, widths.length - 1);
            let cursorX = -totalW * 0.5;
            const spawnedObjects: GameObject[] = [];

            for (let i = 0; i < pkg.spawnInfos.length; i++) {
              const info = pkg.spawnInfos[i];
              const imported = info.model;
              const w = widths[i];
              const posX = pkg.spawnInfos.length === 1 ? 0 : cursorX + w * 0.5;
              cursorX += w + gap;

              const cleanName = imported.name.replace(/\.[^/.]+$/, '');
              const newObjId = `obj_${Date.now()}_${i}_${Math.random()
                .toString(36)
                .slice(2, 6)}`;
              if (!focusTargetId) focusTargetId = newObjId;

              spawnedObjects.push({
                id: newObjId,
                name: cleanName || imported.name,
                parentId: null,
                active: true,
                tag: 'Model3D',
                transform: {
                  position: { x: Number(posX.toFixed(2)), y: 0, z: 0 },
                  rotation: { x: 0, y: 0, z: 0 },
                  scale: { x: 1, y: 1, z: 1 },
                },
                mesh: {
                  geometry: 'imported_model',
                  modelId: imported.id,
                  materialId: imported.primaryMaterialId || baseFallbackMatId,
                  subMeshMaterials: imported.defaultSubMeshMaterialIds
                    ? { ...imported.defaultSubMeshMaterialIds }
                    : undefined,
                  castShadow: true,
                  receiveShadow: true,
                  useModelMaterials: true,
                  normalizeScale: true,
                  metricPreset: 'auto',
                  uvScale: 1,
                },
                collider: {
                  shape: 'mesh_bounds',
                  size: {
                    x: Math.max(0.1, info.boundsSize.x),
                    y: Math.max(0.1, info.boundsSize.y),
                    z: Math.max(0.1, info.boundsSize.z),
                  },
                  radius: Math.max(0.25, Math.max(info.boundsSize.x, info.boundsSize.z) * 0.5),
                  isTrigger: false,
                },
              });
            }
            return { ...sc, objects: [...sc.objects, ...spawnedObjects] };
          });

          return {
            ...prev,
            models: nextModels,
            textures: nextTextures,
            materials: nextMaterials,
            animations: nextAnimations,
            scenes: updatedScenes,
          };
        });

        if (focusTargetId) setSelectedId(focusTargetId);
        setActivePanel(null);
        setCenterTab('viewport');
        setFocusTrigger((c) => c + 1);

        const summaryList = pkg.spawnInfos
          .slice(0, 2)
          .map((s) => `${s.model.name} [${s.metricSummary}]`)
          .join(', ');
        pushLog({
          level: 'info',
          message: `Importado(s): ${summaryList} · ${pkg.textures.length} tex, ${pkg.materials.length} mat.`,
          source: 'Importer',
        });
      } catch (err) {
        pushLog({
          level: 'error',
          message:
            err instanceof Error ? err.message : 'Erro ao importar modelo/ZIP 3D.',
          source: 'Importer',
        });
      }
    },
    [project.materials, project.textures, selectedId, commitProjectMutation, pushLog]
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
    setHasUnsavedChanges(false);
    setStatusLabel('Salvo');
    setTimeout(() => setStatusLabel(isPlaying ? 'Jogando' : 'Pronto'), 1800);
  }, [onSaveProject, project, isPlaying]);

  useEffect(() => {
    if (!resolvedSettings.autoSave) return;
    const t = window.setTimeout(() => {
      onSaveProject(project);
      setHasUnsavedChanges(false);
    }, 1800);
    return () => window.clearTimeout(t);
  }, [project, resolvedSettings.autoSave, onSaveProject]);

  const handleCreateScene = useCallback(() => {
    const idx = project.scenes.length + 1;
    const sceneId = `scene_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const newScene: SceneData = {
      id: sceneId,
      name: `Cena_${idx}`,
      resourcePath: `res://scenes/Cena_${idx}.tscn.json`,
      environment: { ...activeScene.environment },
      objects: [
        {
          id: `obj_cam_${Date.now()}`,
          name: 'Camera3D',
          parentId: null,
          active: true,
          tag: 'MainCamera',
          transform: {
            position: { x: 0, y: 4, z: 10 },
            rotation: { x: -15, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          camera: {
            projection: project.dimension === '2D' ? 'orthographic' : 'perspective',
            fov: 55,
            orthoSize: 8,
            near: 0.1,
            far: 400,
            isMain: true,
          },
        },
        {
          id: `obj_light_${Date.now()}`,
          name: 'LuzDirecional',
          parentId: null,
          active: true,
          tag: 'Light',
          transform: {
            position: { x: 10, y: 18, z: 8 },
            rotation: { x: -45, y: 30, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          light: {
            kind: 'directional',
            color: '#fff8ec',
            intensity: 2,
            distance: 0,
            angle: 45,
            castShadow: true,
          },
        },
      ],
    };
    commitProjectMutation((prev) => ({
      ...prev,
      scenes: [...prev.scenes, newScene],
      activeSceneId: sceneId,
    }));
    setSelectedId(null);
    pushLog({
      level: 'info',
      message: `Cena "${newScene.name}" criada.`,
      source: 'Scene',
    });
  }, [project.scenes.length, project.dimension, activeScene.environment, commitProjectMutation, pushLog]);

  const handleCloseScene = useCallback(
    (sceneId: string) => {
      if (project.scenes.length <= 1) return;
      const remaining = project.scenes.filter((s) => s.id !== sceneId);
      commitProjectMutation((prev) => ({
        ...prev,
        scenes: remaining,
        activeSceneId:
          prev.activeSceneId === sceneId ? remaining[0].id : prev.activeSceneId,
      }));
      setSelectedId(null);
    },
    [project.scenes, commitProjectMutation]
  );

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
      lang === 'gdscript'
        ? {
            id,
            name: `node_script_${idx}.gd`,
            language: 'gdscript',
            resourcePath: `res://scripts/node_script_${idx}.gd`,
            code: `extends ${project.dimension === '2D' ? 'Node2D' : 'Node3D'}\n\n@export var speed: float = 4.0\n\nfunc _ready():\n\tprint("node_script_${idx}.gd pronto!")\n\nfunc _process(delta: float):\n\trotate_y(deg_to_rad(45.0) * delta)\n`,
          }
        : lang === 'csharp'
        ? {
            id,
            name: `Behaviour${idx}.cs`,
            language: 'csharp',
            resourcePath: `res://scripts/Behaviour${idx}.cs`,
            code: `using PixelEngine;\n\npublic class Behaviour${idx} : PixelBehaviour\n{\n    public float speed = 4.0f;\n\n    void Update(float dt)\n    {\n        transform.Rotate(0f, 45f * dt, 0f);\n    }\n}`,
          }
        : {
            id,
            name: `Script${idx}.js`,
            language: 'javascript',
            resourcePath: `res://scripts/Script${idx}.js`,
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
          dimension={project.dimension}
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
          onReparent={(childId, newParentId) =>
            updateActiveScene((sc) => ({
              ...sc,
              objects: sc.objects.map((o) =>
                o.id === childId ? { ...o, parentId: newParentId } : o
              ),
            }))
          }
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
          scripts={project.scripts}
          dimension={project.dimension}
          defaultGravityY={resolvedSettings.gravity.y}
          onUpdateObject={handleUpdateObject}
          onUpdateMaterial={(updated) =>
            commitProjectMutation((prev) => ({
              ...prev,
              materials: prev.materials.map((m) =>
                m.id === updated.id ? updated : m
              ),
            }))
          }
          onCreateMaterial={(newMat, assignToSelected) => {
            commitProjectMutation((prev) => ({
              ...prev,
              materials: [...prev.materials, newMat],
              scenes:
                assignToSelected && selectedObject
                  ? prev.scenes.map((sc) =>
                      sc.id === prev.activeSceneId
                        ? {
                            ...sc,
                            objects: sc.objects.map((o) =>
                              o.id === selectedObject.id && o.mesh
                                ? {
                                    ...o,
                                    mesh: {
                                      ...o.mesh,
                                      materialId: newMat.id,
                                      useModelMaterials: false,
                                    },
                                  }
                                : o
                            ),
                          }
                        : sc
                    )
                  : prev.scenes,
            }));
            setActiveMaterialId(newMat.id);
          }}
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
          onOpenScript={(scriptId) => {
            setActiveScriptId(scriptId);
            setScriptEditorMode('code');
            setActivePanel(null);
            setCenterTab('scripts');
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
          projectFiles={project.projectFiles || []}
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
          metrics={metrics}
          isPlaying={isPlaying}
          isPaused={isPaused}
          sceneObjects={activeScene.objects}
          selectedObject={selectedObject}
          onExecuteCommand={(cmd) => {
            pushLog({ level: 'info', message: `> ${cmd}`, source: 'CMD' });
            const c = cmd.toLowerCase();
            if (c === 'play') handlePlay();
            else if (c === 'stop') handleStop();
            else if (c === 'save') handleSave();
            else if (c === 'clear') setLogs([]);
            else if (c === 'list') {
              pushLog({
                level: 'info',
                message: `Nós (${activeScene.objects.length}): ${activeScene.objects.map((o) => o.name).join(', ')}`,
                source: 'Cena',
              });
            } else if (c === 'help') {
              pushLog({
                level: 'info',
                message: 'Comandos: play, stop, save, list, clear',
                source: 'CMD',
              });
            }
          }}
        />
      );
    }
    return (
      <MaterialShaderStudio
        compact={Boolean(activePanel === 'materials')}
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

  const errorCount = useMemo(
    () => logs.filter((l) => l.level === 'error').length,
    [logs]
  );
  const warnCount = useMemo(
    () => logs.filter((l) => l.level === 'warn').length,
    [logs]
  );

  const toggleBottomDock = (tab: LandscapeBottomTab) => {
    setBottomDockTab((cur) => (cur === tab ? null : tab));
  };

  const renderImportQuickPanel = () => (
    <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2 text-xs">
      <div className="text-[11px] text-zinc-400">
        Importe modelos 3D, texturas e pacotes de cena diretamente para{' '}
        <span className="font-mono-tabular text-zinc-200">res://</span>.
      </div>

      <button
        type="button"
        onClick={() => modelInputRef.current?.click()}
        className="w-full h-9 px-2.5 rounded-[3px] bg-white text-[#070709] text-xs font-semibold flex items-center gap-2 cursor-pointer"
      >
        <Upload className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Modelo 3D (.glb / .fbx / .obj)</span>
      </button>

      <button
        type="button"
        onClick={() => textureInputRef.current?.click()}
        className="w-full h-9 px-2.5 rounded-[3px] bg-[#14141A] border border-white/12 text-zinc-100 hover:border-white/30 text-xs flex items-center gap-2 cursor-pointer"
      >
        <Upload className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Textura (.png / .jpg / .webp)</span>
      </button>

      <button
        type="button"
        onClick={() => setGodotImportOpen(true)}
        className="w-full h-9 px-2.5 rounded-[3px] bg-[#14141A] border border-white/12 text-zinc-100 hover:border-white/30 text-xs flex items-center gap-2 cursor-pointer"
      >
        <Package className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Pacote / Cena (.zip / .tscn)</span>
      </button>

      <div className="mt-1 pt-2 border-t border-white/10 space-y-1 text-[11px] font-mono-tabular text-zinc-400">
        <div className="flex justify-between">
          <span>Modelos 3D</span>
          <span className="text-zinc-200">{(project.models || []).length}</span>
        </div>
        <div className="flex justify-between">
          <span>Texturas</span>
          <span className="text-zinc-200">{(project.textures || []).length}</span>
        </div>
        <div className="flex justify-between">
          <span>Animações</span>
          <span className="text-zinc-200">{(project.animations || []).length}</span>
        </div>
        <div className="flex justify-between">
          <span>Blueprints</span>
          <span className="text-zinc-200">{(project.blueprints || []).length}</span>
        </div>
        <div className="flex justify-between">
          <span>Plugins Ativos</span>
          <span className="text-zinc-200">
            {(project.plugins || []).filter((p) => p.enabled).length}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="h-[100dvh] w-full bg-[#08080B] text-zinc-100 flex flex-col overflow-hidden pt-safe pb-safe relative select-none"
      onClick={() => quickAddOpen && setQuickAddOpen(false)}
    >
      <input
        ref={modelInputRef}
        type="file"
        accept={ACCEPTED_MODEL_IMPORT_EXTENSIONS}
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

      {/* TOP UNIFIED EDITOR BAR (Menu Principal — 2D | 3D | Script | Jogo | Biblioteca — Transport) */}
      <header className="h-10 px-2 bg-[#060608] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 z-40">
        {/* Left: Menu Principal */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className={`h-8 px-2 rounded-[3px] flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            menuOpen
              ? 'bg-white text-[#070709] font-semibold'
              : 'text-zinc-200 hover:bg-white/8 hover:text-white'
          }`}
        >
          <Menu className="w-4 h-4 shrink-0" />
          <span className="font-medium">
            Arquivo{hasUnsavedChanges ? ' *' : ''}
          </span>
        </button>

        {/* Center: Workspace Switcher (2D | 3D | Script | Jogo | Biblioteca) */}
        <nav className="h-full flex items-stretch overflow-x-auto no-scrollbar">
          {(
            [
              {
                id: '2d',
                label: '2D',
                icon: Layers,
                active: centerTab === 'viewport' && project.dimension === '2D',
                onClick: () => {
                  if (project.dimension !== '2D') {
                    commitProjectMutation((prev) => ({ ...prev, dimension: '2D' }));
                  }
                  setCenterTab('viewport');
                  setActivePanel(null);
                },
              },
              {
                id: '3d',
                label: '3D',
                icon: Box,
                active: centerTab === 'viewport' && project.dimension === '3D',
                onClick: () => {
                  if (project.dimension !== '3D') {
                    commitProjectMutation((prev) => ({ ...prev, dimension: '3D' }));
                  }
                  setCenterTab('viewport');
                  setActivePanel(null);
                },
              },
              {
                id: 'script',
                label: 'Script',
                icon: Code2,
                active: centerTab === 'scripts',
                onClick: () => {
                  setCenterTab('scripts');
                  setActivePanel(null);
                },
              },
              {
                id: 'game',
                label: 'Jogo',
                icon: Monitor,
                active: centerTab === 'game',
                onClick: () => {
                  setCenterTab('game');
                  setActivePanel(null);
                },
              },
              {
                id: 'library',
                label: 'Biblioteca',
                icon: BookOpen,
                active: centerTab === 'library',
                onClick: () => {
                  setCenterTab('library');
                  setActivePanel(null);
                },
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`relative px-2.5 sm:px-3 h-full flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all duration-200 ease-out active:scale-[0.97] ${
                  item.active
                    ? 'text-white font-semibold bg-[#131318]'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.03]'
                }`}
              >
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="px-tab-indicator absolute left-0 right-0 bottom-0 h-[2px] bg-white pointer-events-none"
                  />
                )}
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    item.active ? 'scale-105' : 'scale-100'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Transport Controls (Play, Pause, Stop, Save) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handlePlay}
            title="Executar Projeto"
            className={`w-8 h-8 rounded-[3px] flex items-center justify-center cursor-pointer transition-colors ${
              isPlaying && !isPaused
                ? 'bg-white text-[#070709]'
                : 'text-zinc-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={handlePause}
            disabled={!isPlaying}
            title="Pausar Execução"
            className={`flex w-8 h-8 rounded-[3px] items-center justify-center cursor-pointer transition-colors disabled:opacity-30 ${
              isPlaying && isPaused
                ? 'bg-white text-[#070709]'
                : 'text-zinc-200 hover:bg-white/10'
            }`}
          >
            <Pause className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={handleStop}
            disabled={!isPlaying}
            title="Parar Execução"
            className={`flex w-8 h-8 rounded-[3px] items-center justify-center cursor-pointer transition-colors disabled:opacity-30 ${
              isPlaying
                ? 'text-white hover:bg-white/15'
                : 'text-zinc-500'
            }`}
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>
      </header>

      {/* MAIN LANDSCAPE WORKSPACE: (Left Cena + Wide 3D Viewport) over Full-Width Arquivos/Materiais + Full-Height Right Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative bg-[#08080B]">
        <div
          ref={leftCenterColRef}
          className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        >
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* LEFT DOCK COLUMN: Full-height Cena | Importar (sleek so 3D viewport stays wide) */}
            {!isViewportExpanded && leftDockOpen && (
              <aside className="flex w-[164px] sm:w-[188px] md:w-[214px] lg:w-[236px] shrink-0 bg-[#0B0B0F] border-r border-white/10 flex-col min-h-0 overflow-hidden">
                <div className="h-8 bg-[#07070A] border-b border-white/10 flex items-center justify-between pr-1 shrink-0">
                  <div className="h-full flex items-stretch">
                    <button
                      type="button"
                      onClick={() => setLeftTopTab('scene')}
                      className={`px-3 h-full text-xs cursor-pointer border-t-2 transition-colors ${
                        leftTopTab === 'scene'
                          ? 'bg-[#0B0B0F] text-white font-semibold border-t-white'
                          : 'text-zinc-400 hover:text-zinc-200 border-t-transparent'
                      }`}
                    >
                      Cena
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftTopTab('import')}
                      className={`px-3 h-full text-xs cursor-pointer border-t-2 transition-colors ${
                        leftTopTab === 'import'
                          ? 'bg-[#0B0B0F] text-white font-semibold border-t-white'
                          : 'text-zinc-400 hover:text-zinc-200 border-t-transparent'
                      }`}
                    >
                      Importar
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLeftDockOpen(false)}
                    title="Recolher painel esquerdo"
                    className="w-6 h-6 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  {leftTopTab === 'scene'
                    ? renderMobilePanelBody('hierarchy')
                    : renderImportQuickPanel()}
                </div>
              </aside>
            )}

            {/* CENTER STAGE (Scene Tabs + Spatial Toolbar + Wide 3D Viewport) */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#060608]">
          {/* Scene Tabs Strip */}
          <div className="h-8 bg-[#07070A] border-b border-white/10 flex items-center justify-between gap-1 px-1 shrink-0">
            <div className="h-full flex items-stretch gap-0.5 overflow-x-auto no-scrollbar min-w-0">
              {project.scenes.map((sc) => {
                const isActive = sc.id === activeScene.id;
                return (
                  <div
                    key={sc.id}
                    onClick={() => {
                      commitProjectMutation(
                        (prev) => ({ ...prev, activeSceneId: sc.id }),
                        false
                      );
                      setSelectedId(null);
                    }}
                    className={`h-full px-2.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap shrink-0 cursor-pointer border-t-2 transition-colors ${
                      isActive
                        ? 'bg-[#121217] text-white font-medium border-t-white border-x border-x-white/10'
                        : 'text-zinc-400 hover:text-zinc-200 border-t-transparent hover:bg-white/[0.03]'
                    }`}
                  >
                    <Box className="w-3 h-3 text-zinc-400 shrink-0" />
                    <span className="max-w-[130px] truncate">
                      {sc.name}
                      {isActive && hasUnsavedChanges ? ' (*)' : ''}
                    </span>
                    {project.scenes.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseScene(sc.id);
                        }}
                        title="Fechar cena"
                        className="w-4 h-4 rounded hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={handleCreateScene}
                title="Nova Cena"
                className="w-7 h-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/8 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsViewportExpanded((v) => !v)}
                title={
                  isViewportExpanded ? 'Restaurar painéis' : 'Expandir área central'
                }
                className={`flex w-6 h-6 rounded-[2px] items-center justify-center cursor-pointer ${
                  isViewportExpanded
                    ? 'bg-white text-[#070709]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                {isViewportExpanded ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Slim Spatial Toolbar (Viewport / Game modes) */}
          {(centerTab === 'viewport' || centerTab === 'game') && !isPlaying && (
            <div className="h-8 px-1.5 bg-[#0C0C11] border-b border-white/10 flex items-center justify-between gap-1 shrink-0 relative z-20">
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setToolMode('translate')}
                  title="Mover"
                  className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                    toolMode === 'translate'
                      ? 'bg-white text-[#070709]'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('rotate')}
                  title="Girar"
                  className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                    toolMode === 'rotate'
                      ? 'bg-white text-[#070709]'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('scale')}
                  title="Escalar"
                  className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                    toolMode === 'scale'
                      ? 'bg-white text-[#070709]'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                {hasTerrain && (
                  <button
                    type="button"
                    onClick={() => setToolMode('terrain')}
                    title="Esculpir Terreno"
                    className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                      toolMode === 'terrain'
                        ? 'bg-white text-[#070709]'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <Mountain className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="w-px h-4 bg-white/12 mx-1 shrink-0" />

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
                  title="Alternar Grade"
                  className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                    activeScene.environment.gridVisible
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowColliders((v) => !v)}
                  title="Mostrar Colisores"
                  className={`w-7 h-6 rounded-[2px] flex items-center justify-center shrink-0 cursor-pointer ${
                    showColliders
                      ? 'bg-white text-[#070709]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  disabled={!selectedId}
                  onClick={() => setFocusTrigger((c) => c + 1)}
                  title="Focar Objeto Selecionado"
                  className="w-7 h-6 rounded-[2px] text-zinc-300 hover:bg-white/10 disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-white/12 mx-1 shrink-0" />

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setQuickAddOpen((v) => !v);
                  }}
                  title="Adicionar Objeto à Cena"
                  className={`h-6 px-2 rounded-[2px] text-[11px] flex items-center gap-1 shrink-0 cursor-pointer ${
                    quickAddOpen
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span className="hidden xs:inline sm:inline">Adicionar</span>
                </button>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Desfazer"
                  className="w-7 h-6 rounded-[2px] text-zinc-300 hover:bg-white/10 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Refazer"
                  className="w-7 h-6 rounded-[2px] text-zinc-300 hover:bg-white/10 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {quickAddOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-9 left-2 z-40 w-48 bg-[#0E0E14] border border-white/15 rounded-[4px] py-1 shadow-2xl text-xs"
                >
                  {(
                    [
                      { id: 'box', label: 'Cubo 3D', icon: Box },
                      { id: 'sphere', label: 'Esfera', icon: Box },
                      { id: 'cylinder', label: 'Cilindro', icon: Box },
                      { id: 'plane', label: 'Plano Base', icon: Layers },
                      { id: 'dir_light', label: 'Luz Direcional', icon: Sun },
                      { id: 'point_light', label: 'Luz Pontual', icon: Sun },
                      { id: 'camera', label: 'Câmera', icon: Camera },
                      { id: 'terrain', label: 'Terreno Esculpível', icon: Mountain },
                      { id: 'rigged_character', label: 'Personagem Rigged', icon: Box },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleAddEntity(item.id);
                          setQuickAddOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-zinc-200 hover:bg-white hover:text-[#070709] flex items-center gap-2 cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* MAIN VIEWPORT / MODE BODY */}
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
                  onMakeLocalObject={handleMakeLocalObject}
                />

                {/* Subtle top-left Perspective label inspired by screenshot */}
                {!isPlaying && (
                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded-[3px] bg-black/55 border border-white/10 text-[11px] text-zinc-200 pointer-events-none select-none">
                    {centerTab === 'game'
                      ? 'Câmera do Jogo'
                      : project.dimension === '2D'
                      ? 'Ortográfica 2D'
                      : 'Perspectiva'}
                  </div>
                )}
              </div>
            )}

            {centerTab === 'animation' && (
              <div key="mob_tab_anim" className="px-tab-enter w-full h-full">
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
              </div>
            )}

            {centerTab === 'scripts' && (
              <div key="mob_tab_scripts" className="px-tab-enter w-full h-full flex flex-col overflow-hidden bg-[#060608]">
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
                  <div key="mob_script_bp" className="px-tab-enter flex-1 min-h-0 overflow-hidden">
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
                        onClick={() => handleCreateScript('gdscript')}
                        className="h-8 px-2.5 rounded-[3px] bg-white text-[#070709] text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        + GD
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCreateScript('csharp')}
                        className="h-8 px-2.5 rounded-[3px] bg-[#15151B] border border-white/15 text-xs text-white shrink-0 cursor-pointer"
                      >
                        + C#
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCreateScript('javascript')}
                        className="h-8 px-2.5 rounded-[3px] bg-[#15151B] border border-white/15 text-xs text-white shrink-0 cursor-pointer"
                      >
                        + JS
                      </button>
                      <PixelSelect
                        value={currentScript?.id || ''}
                        onChange={(val) => setActiveScriptId(val)}
                        options={project.scripts.map((s) => ({
                          value: s.id,
                          label: `${s.name} (${
                            s.language === 'gdscript'
                              ? 'GD'
                              : s.language === 'csharp'
                              ? 'C#'
                              : 'JS'
                          })`,
                        }))}
                        className="flex-1 min-w-[120px] h-8 px-2.5 rounded-[3px]"
                      />
                      {(currentScript?.language === 'csharp' ||
                        currentScript?.language === 'gdscript') && (
                        <button
                          type="button"
                          onClick={() => setShowTranspiled((v) => !v)}
                          className="h-8 px-2.5 rounded-[3px] bg-[#14141A] border border-white/15 text-xs text-zinc-200 shrink-0 cursor-pointer"
                        >
                          {showTranspiled
                            ? currentScript.language === 'gdscript'
                              ? 'GD'
                              : 'C#'
                            : 'JS'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleCompileScriptCheck}
                        className="h-8 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold shrink-0 cursor-pointer"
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
                          className="w-8 h-8 rounded-[3px] flex items-center justify-center text-zinc-400 hover:text-red-400 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {currentScript && (
                      <textarea
                        spellCheck={false}
                        readOnly={
                          showTranspiled &&
                          (currentScript.language === 'csharp' ||
                            currentScript.language === 'gdscript')
                        }
                        value={
                          showTranspiled && currentScript.language === 'gdscript'
                            ? transpileGDScriptToJS(currentScript.code)
                            : showTranspiled && currentScript.language === 'csharp'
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

            {centerTab === 'library' && (
              <div key="mob_tab_lib" className="px-tab-enter w-full h-full overflow-y-auto p-3.5 bg-[#09090D] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">
                      Biblioteca de Recursos da Cena
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Instancie primitivas, iluminação, terreno ou importe modelos e pacotes externos.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => modelInputRef.current?.click()}
                      className="h-8 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Importar 3D
                    </button>
                    <button
                      type="button"
                      onClick={() => setGodotImportOpen(true)}
                      className="h-8 px-3 rounded-[3px] bg-[#14141A] border border-white/12 text-xs text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5" />
                      Importar Pacote / ZIP
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'box', name: 'Cubo 3D', desc: 'Malha + colisor Box' },
                      { id: 'sphere', name: 'Esfera 3D', desc: 'Malha + colisor Esfera' },
                      { id: 'cylinder', name: 'Cilindro', desc: 'Primitiva paramétrica' },
                      { id: 'capsule', name: 'Cápsula', desc: 'Colisor cápsula' },
                      { id: 'plane', name: 'Plano Base', desc: 'Superfície de piso' },
                      { id: 'terrain', name: 'Terreno 80m', desc: 'Malha esculpível' },
                      { id: 'world_terrain', name: 'Mundo 2048m', desc: 'Chunks LOD0/1/2' },
                      { id: 'water', name: 'Água Animada', desc: 'Shader de ondas' },
                      { id: 'vegetation', name: 'Vegetação', desc: 'Instâncias com vento' },
                      { id: 'rigged_character', name: 'Personagem Rigged', desc: 'Esqueleto humanoide' },
                      { id: 'dir_light', name: 'Luz Direcional', desc: 'Sol com sombras' },
                      { id: 'point_light', name: 'Luz Pontual', desc: 'Iluminação local' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        handleAddEntity(item.id);
                        setCenterTab('viewport');
                      }}
                      className="p-2.5 rounded-[4px] bg-[#0F0F15] border border-white/10 hover:border-white/35 text-left flex flex-col gap-0.5 cursor-pointer transition-colors"
                    >
                      <span className="text-xs font-semibold text-white truncate">
                        {item.name}
                      </span>
                      <span className="text-[10px] text-zinc-400 truncate">
                        {item.desc}
                      </span>
                    </button>
                  ))}
                </div>

                {(project.models || []).length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-zinc-200">
                      Modelos 3D Importados ({(project.models || []).length})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(project.models || []).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSpawnImportedModel(m.id)}
                          className="p-2.5 rounded-[4px] bg-[#0F0F15] border border-white/10 hover:border-white/35 text-left cursor-pointer"
                        >
                          <div className="text-xs font-medium text-white truncate">
                            {m.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-zinc-400">
                            {m.vertexCount} vértices
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Subtle Landscape Edge Collapse/Expand Handles (Matching attached editor screenshot) */}
            {!isViewportExpanded && (
              <>
                <button
                  type="button"
                  onClick={() => setLeftDockOpen((v) => !v)}
                  title={leftDockOpen ? 'Recolher Cena/Arquivos' : 'Expandir Cena/Arquivos'}
                  className="flex absolute left-0 top-1/2 -translate-y-1/2 z-20 w-3.5 h-12 rounded-r-[3px] bg-white/15 hover:bg-white/30 text-white/80 items-center justify-center cursor-pointer transition-colors"
                >
                  {leftDockOpen ? (
                    <ChevronLeft className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setRightDockOpen((v) => !v)}
                  title={rightDockOpen ? 'Recolher Inspetor' : 'Expandir Inspetor'}
                  className="flex absolute right-0 top-1/2 -translate-y-1/2 z-20 w-3.5 h-12 rounded-l-[3px] bg-white/15 hover:bg-white/30 text-white/80 items-center justify-center cursor-pointer transition-colors"
                >
                  {rightDockOpen ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronLeft className="w-3 h-3" />
                  )}
                </button>
              </>
            )}

            {/* PORTRAIT-ONLY MINIMIZED LATERAL COLLAPSED TABS (< 640px) */}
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
                    style={{ top: `${52 + idx * 48}px` }}
                    className="sm:hidden absolute left-0 z-30 h-10 px-2 rounded-r-[4px] bg-[#0D0D12]/95 border border-l-0 border-white/25 text-white flex items-center gap-1.5 shadow-xl cursor-pointer"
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
                    style={{ top: `${52 + idx * 48}px` }}
                    className="sm:hidden absolute right-0 z-30 h-10 px-2 rounded-l-[4px] bg-[#0D0D12]/95 border border-r-0 border-white/25 text-white flex items-center gap-1.5 shadow-xl cursor-pointer"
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

            {/* PORTRAIT-ONLY REPOSITIONABLE PANEL DRAWER (< 640px) */}
            {activePanel && (
              <div
                className={`sm:hidden absolute z-30 bg-[#0B0B0E] border-white/15 shadow-2xl flex flex-col overflow-hidden ${
                  activeSide === 'left'
                    ? 'left-0 top-0 bottom-0 w-[86%] max-w-[340px] border-r'
                    : activeSide === 'right'
                    ? 'right-0 top-0 bottom-0 w-[86%] max-w-[340px] border-l'
                    : 'left-0 right-0 bottom-0 h-[66%] border-t rounded-t-2xl'
                }`}
              >
                <div className="h-10 px-3 border-b border-white/10 bg-[#0E0E13] flex items-center justify-between gap-2 shrink-0">
                  <span className="font-display text-xs font-bold text-white truncate">
                    {PANEL_METADATA[activePanel].title}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="flex items-center bg-[#070709] border border-white/10 rounded-[3px] p-0.5">
                      <button
                        type="button"
                        onClick={() => moveMobilePanelSide(activePanel, 'left')}
                        title="Mover para Esquerda"
                        className={`w-7 h-7 rounded-[2px] flex items-center justify-center cursor-pointer ${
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
                        className={`w-7 h-7 rounded-[2px] flex items-center justify-center cursor-pointer ${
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
                        className={`w-7 h-7 rounded-[2px] flex items-center justify-center cursor-pointer ${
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
                      className="w-7 h-7 rounded-[3px] bg-[#14141A] text-zinc-200 flex items-center justify-center cursor-pointer"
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
                      className="w-7 h-7 rounded-[3px] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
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
          </div>
          </div>

          {/* WIDE LOWER DOCK AREA (Spans Left Cena + Center 3D Viewport for spacious Arquivos & Materiais) */}
          {!isViewportExpanded && bottomDockTab && (
            <>
              <div
                role="separator"
                aria-orientation="horizontal"
                title="Arraste para redimensionar Arquivos / Materiais"
                onPointerDown={(e) => {
                  e.preventDefault();
                  const container = leftCenterColRef.current;
                  if (!container) return;
                  const totalH = Math.max(200, container.getBoundingClientRect().height);
                  const startY = e.clientY;
                  const startPct = bottomDockExpanded ? 58 : bottomDockPct;
                  const onMove = (ev: PointerEvent) => {
                    const deltaPct = ((startY - ev.clientY) / totalH) * 100;
                    const next = Math.max(22, Math.min(64, startPct + deltaPct));
                    setBottomDockExpanded(false);
                    setBottomDockPct(next);
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
                style={{ touchAction: 'none' }}
                className="h-2 bg-[#07070A] border-t border-white/15 cursor-row-resize flex items-center justify-center shrink-0 group"
              >
                <div className="w-12 h-0.5 rounded-full bg-white/25 group-hover:bg-white/70 transition-colors" />
              </div>

              <div
                style={{
                  height: `${bottomDockExpanded ? 58 : bottomDockPct}%`,
                }}
                className="px-panel-enter w-full min-h-[116px] flex flex-col bg-[#0A0A0E] shrink-0 overflow-hidden"
              >
                <div className="h-7 px-2 bg-[#07070A] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                  <div className="h-full flex items-stretch gap-0.5 overflow-x-auto no-scrollbar">
                    {(
                      [
                        { id: 'assets', label: 'Arquivos' },
                        { id: 'materials', label: 'Materiais' },
                        { id: 'console', label: 'Saída' },
                        { id: 'animation', label: 'Animação' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setBottomDockTab(t.id)}
                        className={`relative px-2.5 h-full text-[11px] whitespace-nowrap cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                          bottomDockTab === t.id
                            ? 'bg-[#121218] text-white font-semibold'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {bottomDockTab === t.id && (
                          <span aria-hidden="true" className="px-tab-indicator absolute left-0 right-0 bottom-0 h-[2px] bg-white" />
                        )}
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setBottomDockExpanded((v) => !v)}
                      title={bottomDockExpanded ? 'Altura normal' : 'Expandir painel'}
                      className="w-5 h-5 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      {bottomDockExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBottomDockTab(null)}
                      title="Recolher painel inferior"
                      className="w-5 h-5 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div key={`mob_dock_${bottomDockTab}`} className="px-tab-enter flex-1 min-h-0 flex flex-col overflow-hidden">
                  {bottomDockTab === 'animation' ? (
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
                      onBackToViewport={() => setBottomDockTab(null)}
                      onLog={(level, msg) =>
                        pushLog({ level, message: msg, source: 'Animation' })
                      }
                    />
                  ) : (
                    renderMobilePanelBody(bottomDockTab)
                  )}
                </div>
              </div>
            </>
          )}

          {/* WIDE BOTTOM TAB RAIL */}
          <footer className="flex h-7 sm:h-8 px-2 bg-[#07070A] border-t border-white/10 items-center justify-between gap-2 shrink-0 z-30">
            <div className="h-full flex items-stretch gap-0.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => toggleBottomDock('assets')}
                className={`px-2.5 h-full text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-t-2 transition-colors ${
                  bottomDockTab === 'assets'
                    ? 'border-t-white bg-[#131318] text-white font-semibold'
                    : 'border-t-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>Arquivos</span>
              </button>

              <button
                type="button"
                onClick={() => toggleBottomDock('materials')}
                className={`px-2.5 h-full text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-t-2 transition-colors ${
                  bottomDockTab === 'materials'
                    ? 'border-t-white bg-[#131318] text-white font-semibold'
                    : 'border-t-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>Materiais</span>
              </button>

              <button
                type="button"
                onClick={() => toggleBottomDock('console')}
                className={`px-2.5 h-full text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-t-2 transition-colors ${
                  bottomDockTab === 'console'
                    ? 'border-t-white bg-[#131318] text-white font-semibold'
                    : 'border-t-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>Saída</span>
                {(errorCount > 0 || warnCount > 0) && (
                  <span
                    className={`font-mono-tabular text-[10px] ${
                      errorCount > 0 ? 'text-red-400' : 'text-amber-300'
                    }`}
                  >
                    [{errorCount > 0 ? errorCount : warnCount}]
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => toggleBottomDock('animation')}
                className={`px-2.5 h-full text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-t-2 transition-colors ${
                  bottomDockTab === 'animation'
                    ? 'border-t-white bg-[#131318] text-white font-semibold'
                    : 'border-t-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Film className="w-3 h-3" />
                <span>Animação</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenBlueprintEditor()}
                className={`px-2.5 h-full text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-t-2 transition-colors ${
                  centerTab === 'scripts' && scriptEditorMode === 'blueprint'
                    ? 'border-t-white bg-[#131318] text-white font-semibold'
                    : 'border-t-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <GitBranch className="w-3 h-3" />
                <span>Blueprints</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-zinc-500 shrink-0">
              <span>{metrics.fps} FPS</span>
              <span aria-hidden="true">·</span>
              <span>{statusLabel}</span>
            </div>
          </footer>
        </div>

        {/* RIGHT DOCK COLUMN: Full-Height Inspetor */}
        {!isViewportExpanded && rightDockOpen && (
          <aside className="flex w-[198px] sm:w-[224px] md:w-[252px] lg:w-[278px] shrink-0 bg-[#0B0B0F] border-l border-white/10 flex-col min-h-0 overflow-hidden">
            <div className="h-8 bg-[#07070A] border-b border-white/10 flex items-center justify-between pr-1 shrink-0">
              <div className="h-full flex items-stretch">
                <div className="px-3 h-full flex items-center text-xs bg-[#0B0B0F] text-white font-semibold border-t-2 border-t-white">
                  Inspetor
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRightDockOpen(false)}
                title="Recolher Inspetor"
                className="w-6 h-6 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderMobilePanelBody('inspector')}
            </div>
          </aside>
        )}
      </div>

      {/* Portrait bottom bar hidden because mobile enforces landscape orientation */}
      <footer className="hidden h-12 bg-[#060608] border-t border-white/10 grid-cols-5 divide-x divide-white/8 shrink-0 z-40">
        {(
          [
            { id: 'hierarchy', label: 'Cena', icon: Box },
            { id: 'inspector', label: 'Inspetor', icon: Sliders },
            { id: 'assets', label: 'Arquivos', icon: Package },
            { id: 'materials', label: 'Shader', icon: Palette },
            { id: 'console', label: 'Saída', icon: Terminal },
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

      {/* MENU PRINCIPAL SHEET / DROPDOWN */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-start sm:justify-start sm:p-2 sm:pt-11"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-80 bg-[#0A0A0E] border-t sm:border border-white/15 rounded-t-xl sm:rounded-[4px] p-3.5 space-y-3 max-h-[84dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-display text-xs font-bold text-white truncate">
                Menu Principal · {project.name}
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono-tabular text-zinc-400">
                Projeto & Cena
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleSave();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Salvar Projeto
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleCreateScene();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nova Cena
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setActivePanel(null);
                  setCenterTab('animation');
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" />
                Abrir Estúdio de Animação
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleOpenBlueprintEditor();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Programação Visual (Blueprints)
              </button>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-mono-tabular text-zinc-400">
                Edição
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    handleUndo();
                    setMenuOpen(false);
                  }}
                  disabled={undoStack.length === 0}
                  className="h-9 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Desfazer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleRedo();
                    setMenuOpen(false);
                  }}
                  disabled={redoStack.length === 0}
                  className="h-9 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  Refazer
                </button>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-mono-tabular text-zinc-400">
                Arquivos & Importação
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  modelInputRef.current?.click();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar Modelo 3D (.fbx / .obj / .glb)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  textureInputRef.current?.click();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar Textura (.png / .jpg / .webp)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleSave();
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-white text-[#070709] text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Salvar Projeto{hasUnsavedChanges ? ' (*)' : ''}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setGodotImportOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                Importar Godot 4 / .bm / ZIP
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void downloadProjectAsBm(project).then((rep) =>
                    pushLog({
                      level: 'info',
                      message: `Exportado ${rep.outputName} (${rep.rawFileCount} res:// preservados).`,
                      source: 'BM',
                    })
                  );
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Exportar Projeto (.bm)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void downloadProjectAsGodotZip(project).then((rep) =>
                    pushLog({
                      level: 'info',
                      message: `Exportado Godot 4: ${rep.outputName}.`,
                      source: 'Godot4',
                    })
                  );
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                Exportar Godot 4 (.zip / .godot)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setBmConverterOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                Conversor .bm ↔ .godot
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSaveProject(project);
                  setNativeExportOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                Exportar Build Nativa (Android / iOS / PC)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  downloadProjectJson(project);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Baixar Backup .pixelproj.json
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsInitialCategory('plugins');
                  setSettingsOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Puzzle className="w-3.5 h-3.5" />
                  Plugins (Addons)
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
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="text-[10px] font-mono-tabular text-zinc-400">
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
                    className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer truncate"
                  >
                    <Puzzle className="w-3.5 h-3.5 shrink-0" />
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
                    className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer truncate"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {ct.name} ({ct.baseType})
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-[10px] font-mono-tabular text-zinc-400">
                Configurações & Painéis
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsInitialCategory('general');
                  setSettingsOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                Configurações do Projeto
              </button>

              <button
                type="button"
                onClick={() => {
                  setLeftDockOpen(true);
                  setRightDockOpen(true);
                  setIsViewportExpanded(false);
                  setBottomDockTab(null);
                  setMenuOpen(false);
                }}
                className="hidden sm:flex w-full h-9 px-3 rounded-[3px] bg-[#131319] border border-white/12 text-xs text-zinc-200 items-center gap-2 cursor-pointer"
              >
                <PanelLeft className="w-3.5 h-3.5" />
                Restaurar Layout de Painéis
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (isPlaying) handleStop();
                  onExitToManager(project);
                }}
                className="w-full h-9 px-3 rounded-[3px] bg-[#131319] hover:bg-white/10 border border-white/15 text-xs text-zinc-200 flex items-center gap-2 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Sair para Lista de Projetos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS MODAL */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-2.5">
          <div className="w-full max-w-2xl h-[88dvh] bg-[#0B0B0E] border border-white/15 rounded-[4px] overflow-hidden flex flex-col">
            <div className="h-10 px-3.5 border-b border-white/10 bg-[#070709] flex items-center justify-between shrink-0">
              <span className="font-display text-xs font-bold text-white">
                Configurações — {project.name}
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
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
                  setHasUnsavedChanges(false);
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
          onImportComplete={(res, opts) => {
            commitProjectMutation((prev) => {
              const mergedFiles = new Map(
                (prev.projectFiles || []).map((pf) => [pf.path, pf])
              );
              for (const pf of res.projectFiles || []) {
                mergedFiles.set(pf.path, pf);
              }
              const mergedMaterials = [
                ...prev.materials,
                ...res.extraMaterials.filter(
                  (nm) => !prev.materials.some((pm) => pm.id === nm.id)
                ),
              ];
              const importedScenes =
                res.project && res.project.scenes.length > 0
                  ? res.project.scenes
                  : res.scenes;

              let nextScenes =
                importedScenes.length > 0
                  ? [...prev.scenes, ...importedScenes]
                  : prev.scenes;
              let nextActiveSceneId = prev.activeSceneId;

              if (importedScenes.length > 0) {
                nextActiveSceneId =
                  res.project?.activeSceneId &&
                  importedScenes.some((s) => s.id === res.project!.activeSceneId)
                    ? res.project.activeSceneId
                    : importedScenes[0].id;
              } else if (res.models.length > 0) {
                const defaultMatId = mergedMaterials[0]?.id || 'mat_arctic_white';
                const spawned: GameObject[] = res.models.map((m, i) => ({
                  id: `obj_imp_${Date.now()}_${i}`,
                  name: m.name.replace(/\.[^.]+$/, ''),
                  parentId: null,
                  active: true,
                  tag: 'Untagged',
                  transform: {
                    position: { x: i * 2.5, y: 0, z: 0 },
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
                    normalizeScale: opts.normalizeModelBounds,
                    metricPreset: 'auto',
                    importScale: opts.modelScale || 1,
                  },
                }));
                nextScenes = prev.scenes.map((sc) =>
                  sc.id === prev.activeSceneId
                    ? { ...sc, objects: [...sc.objects, ...spawned] }
                    : sc
                );
              }

              return {
                ...prev,
                dimension: res.project?.dimension || prev.dimension,
                models: [...(prev.models || []), ...res.models],
                textures: [...(prev.textures || []), ...res.textures],
                animations: [...(prev.animations || []), ...res.animations],
                scripts: [...prev.scripts, ...res.scripts],
                materials: mergedMaterials,
                projectFiles: Array.from(mergedFiles.values()),
                plugins:
                  res.plugins.length > 0
                    ? [
                        ...(prev.plugins || []).filter(
                          (oldP) => !res.plugins.some((newP) => newP.slug === oldP.slug)
                        ),
                        ...res.plugins,
                      ]
                    : prev.plugins,
                scenes: nextScenes,
                activeSceneId: nextActiveSceneId,
              };
            });
            setSelectedId(null);
            setCenterTab('viewport');
            const totalSceneObjs = (res.project?.scenes || res.scenes).reduce(
              (acc, s) => acc + s.objects.length,
              0
            );
            pushLog({
              level: 'info',
              message: `Importação concluída: ${res.scenes.length} cena(s) (${totalSceneObjs} nós), ${res.models.length} modelo(s), ${res.textures.length} textura(s), ${res.projectFiles.length} res://.`,
              source: 'Importer',
            });
          }}
        />
      )}

      {bmConverterOpen && (
        <BmConverterModal
          activeProject={project}
          onImportConvertedProject={(converted) => {
            commitProjectMutation(() => converted);
            onSaveProject(converted);
            pushLog({
              level: 'info',
              message: `Projeto "${converted.name}" carregado (${(converted.projectFiles || []).length} res://).`,
              source: 'BM',
            });
          }}
          onClose={() => setBmConverterOpen(false)}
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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Code2,
  Crosshair,
  FolderOpen,
  GitBranch,
  Grid,
  Maximize2,
  Monitor,
  Mountain,
  Move,
  Package,
  Palette,
  Pause,
  Play,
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
import { PixelLogoMark } from './ProjectArtwork';
import { ProjectSettingsPanel, SettingsCategory } from './ProjectSettingsPanel';
import { AnimationStudioPanel } from './AnimationStudioPanel';
import { GodotImportModal } from './GodotImportModal';
import { BmConverterModal } from './BmConverterModal';
import { NativeExportModal } from './NativeExportModal';
import { MaterialShaderStudio } from './MaterialShaderStudio';
import { BlueprintGraphEditor } from './BlueprintGraphEditor';
import { PixelTabBar } from './PixelTabBar';
import { PixelSelect } from './PixelSelect';
import {
  DEFAULT_DOCK_LAYOUT,
  DockLayoutMap,
  DockPanelFrame,
  DockSide,
  loadDockLayout,
  MinimizedLateralRail,
  PANEL_METADATA,
  saveDockLayout,
  StudioPanelId,
} from './DockPanelFrame';
import {
  DEFAULT_FRAGMENT_SHADER,
  DEFAULT_VERTEX_SHADER,
  createTemplateObjects,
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

interface EngineStudioProps {
  project: ProjectData;
  onSaveProject: (project: ProjectData) => void;
  onExitToManager: (project: ProjectData) => void;
}

type CenterWorkspaceTab = 'viewport' | 'game' | 'animation' | 'scripts';
type OpenMenuKind = 'arquivo' | 'editar' | 'jogo' | 'janela' | 'ajuda' | null;

export const EngineStudio: React.FC<EngineStudioProps> = ({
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
  const [centerTab, setCenterTab] = useState<CenterWorkspaceTab>('viewport');
  const [isFullscreenViewport, setIsFullscreenViewport] = useState(false);

  const [dockLayout, setDockLayout] = useState<DockLayoutMap>(() =>
    loadDockLayout()
  );
  const [activeSideTab, setActiveSideTab] = useState<{
    left: StudioPanelId | null;
    right: StudioPanelId | null;
    bottom: StudioPanelId | null;
  }>({
    left: 'hierarchy',
    right: 'inspector',
    bottom: null,
  });
  const [draggingPanel, setDraggingPanel] = useState<StudioPanelId | null>(null);
  const [dragOverSide, setDragOverSide] = useState<'left' | 'right' | 'bottom' | null>(
    null
  );
  const [bottomDockHeight, setBottomDockHeight] = useState<number>(280);

  const [showColliders, setShowColliders] = useState(false);

  const [toolMode, setToolMode] = useState<TransformToolMode>('translate');
  const [terrainBrush, setTerrainBrush] = useState<TerrainBrushMode>('raise');
  const [brushRadius, setBrushRadius] = useState(6);
  const [brushStrength, setBrushStrength] = useState(2);
  const [focusTrigger, setFocusTrigger] = useState(0);

  const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null);
  const [helpOpen, setHelpOpen] = useState(false);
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
  const toolbarModelInputRef = useRef<HTMLInputElement>(null);
  const toolbarTextureInputRef = useRef<HTMLInputElement>(null);

  const resolvedSettings = useMemo(
    () => resolveProjectSettings(project),
    [project]
  );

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

  const [logs, setLogs] = useState<ConsoleLogEntry[]>([
    {
      id: 'init_1',
      level: 'info',
      message: 'Pixel Studio Pictures iniciada.',
      timestamp: new Date().toTimeString().slice(0, 8),
      source: 'Engine',
    },
    {
      id: 'init_2',
      level: 'info',
      message: `Projeto "${initialProject.name}" carregado (${initialProject.dimension}).`,
      timestamp: new Date().toTimeString().slice(0, 8),
      source: 'Scene',
    },
  ]);

  const [metrics, setMetrics] = useState<EngineViewportMetrics>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    objectCount: 0,
  });

  const activeScene = useMemo(() => {
    return (
      project.scenes.find((s) => s.id === project.activeSceneId) ||
      project.scenes[0]
    );
  }, [project]);

  const selectedObject = useMemo(() => {
    return activeScene.objects.find((o) => o.id === selectedId) || null;
  }, [activeScene, selectedId]);

  const currentScript = useMemo(() => {
    return (
      project.scripts.find((s) => s.id === activeScriptId) ||
      project.scripts[0] ||
      null
    );
  }, [project.scripts, activeScriptId]);

  useEffect(() => {
    saveDockLayout(dockLayout);
  }, [dockLayout]);

  const openPanel = useCallback((id: StudioPanelId) => {
    setDockLayout((prev) => {
      const target = prev[id];
      if (target.side !== 'floating') {
        setActiveSideTab((st) => ({ ...st, [target.side]: id }));
      }
      return {
        ...prev,
        [id]: { ...target, open: true, minimized: false },
      };
    });
  }, []);

  const togglePanelOpen = useCallback((id: StudioPanelId) => {
    setDockLayout((prev) => {
      const target = prev[id];
      const nextOpen = !target.open || target.minimized;
      if (nextOpen && target.side !== 'floating') {
        setActiveSideTab((st) => ({ ...st, [target.side]: id }));
      }
      return {
        ...prev,
        [id]: { ...target, open: nextOpen, minimized: false },
      };
    });
  }, []);

  const closePanel = useCallback((id: StudioPanelId) => {
    setDockLayout((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: false, minimized: false },
    }));
  }, []);

  const toggleMinimizePanel = useCallback((id: StudioPanelId) => {
    setDockLayout((prev) => ({
      ...prev,
      [id]: { ...prev[id], minimized: !prev[id].minimized },
    }));
  }, []);

  const movePanelSide = useCallback((id: StudioPanelId, side: DockSide) => {
    setDockLayout((prev) => {
      const current = prev[id];
      return {
        ...prev,
        [id]: {
          ...current,
          open: true,
          minimized: false,
          side,
        },
      };
    });
    if (side !== 'floating') {
      setActiveSideTab((st) => ({ ...st, [side]: id }));
    }
  }, []);

  const updateFloatingRect = useCallback(
    (
      id: StudioPanelId,
      rect: Partial<{ x: number; y: number; width: number; height: number }>
    ) => {
      setDockLayout((prev) => ({
        ...prev,
        [id]: { ...prev[id], ...rect },
      }));
    },
    []
  );

  const resetDockLayout = useCallback(() => {
    setDockLayout(DEFAULT_DOCK_LAYOUT);
    setActiveSideTab({ left: 'hierarchy', right: 'inspector', bottom: null });
  }, []);

  const pushLog = useCallback(
    (entry: Omit<ConsoleLogEntry, 'id' | 'timestamp'>) => {
      const ts = new Date().toTimeString().slice(0, 8);
      setLogs((prev) => [
        ...prev.slice(-160),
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
          setUndoStack((st) => [...st.slice(-24), prev]);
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
      setStatusLabel('Ação desfeita');
      return st.slice(0, -1);
    });
  }, [project]);

  const handleRedo = useCallback(() => {
    setRedoStack((st) => {
      if (st.length === 0) return st;
      const next = st[st.length - 1];
      setUndoStack((u) => [...u, project]);
      setProject(next);
      setStatusLabel('Ação refeita');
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
    setCenterTab('animation');
    pushLog({
      level: 'info',
      message: `Clipe "${newClip.name}" criado em res://animations.`,
      source: 'Animation',
    });
  }, [project.animations, commitProjectMutation, pushLog]);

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
          shape: preset === 'sphere' ? 'sphere' : preset === 'capsule' ? 'capsule' : 'box',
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
    [project.materials, project.animations, project.dimension, updateActiveScene, pushLog]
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
      setCenterTab('viewport');
      setFocusTrigger((c) => c + 1);
      pushLog({
        level: 'info',
        message: `Modelo "${model.name}" (${model.format.toUpperCase()} · ${dims.x.toFixed(2)}×${dims.y.toFixed(2)}×${dims.z.toFixed(2)}m · ${model.triangleCount.toLocaleString('pt-BR')} tris) adicionado à cena.`,
        source: 'Models',
      });
    },
    [project.models, project.materials, updateActiveScene, pushLog]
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
              message: `${pkg.textures.length} textura(s) extraída(s) e adicionada(s) ao projeto.`,
              source: 'Importer',
            });
          } else {
            pushLog({
              level: 'warn',
              message: 'Nenhum modelo 3D válido (.glb, .gltf, .fbx, .obj ou .zip) encontrado nos arquivos selecionados.',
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
              const hasRig = (first.boneNames?.length || 0) > 0 || pkg.animations.length > 0;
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
                        ...(hasRig && !o.skeletonRig
                          ? {
                              skeletonRig: {
                                enabled: true,
                                rigType: 'imported' as const,
                                showSkeleton: false,
                                activeClipId: pkg.animations[0]?.id,
                                playing: true,
                                loop: true,
                                speed: 1,
                                bonePoses: {},
                              },
                            }
                          : {}),
                      }
                    : o
                ),
              };
            }

            // Spawn grounded at y = 0 with metric spacing when importing multiple models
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
              const hasRig = (imported.boneNames?.length || 0) > 0;
              const newObjId = `obj_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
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
                ...(hasRig
                  ? {
                      skeletonRig: {
                        enabled: true,
                        rigType: 'imported' as const,
                        showSkeleton: false,
                        activeClipId: pkg.animations[0]?.id,
                        playing: true,
                        loop: true,
                        speed: 1,
                        bonePoses: {},
                      },
                    }
                  : {}),
                collider: {
                  shape: 'mesh_bounds',
                  size: {
                    x: Math.max(0.1, info.boundsSize.x),
                    y: Math.max(0.1, info.boundsSize.y),
                    z: Math.max(0.1, info.boundsSize.z),
                  },
                  radius: Math.max(0.25, Math.max(info.boundsSize.x, info.boundsSize.z) * 0.5),
                  isTrigger: false,
                  friction: 0.5,
                  layer: 0,
                  collisionMask: 255,
                },
              });
            }

            return {
              ...sc,
              objects: [...sc.objects, ...spawnedObjects],
            };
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

        if (focusTargetId) {
          setSelectedId(focusTargetId);
        }
        setCenterTab('viewport');
        setFocusTrigger((c) => c + 1);

        const summaryList = pkg.spawnInfos
          .slice(0, 3)
          .map((s) => `${s.model.name} [${s.metricSummary}]`)
          .join(', ');
        const extra = pkg.spawnInfos.length > 3 ? ` +${pkg.spawnInfos.length - 3}` : '';
        pushLog({
          level: 'info',
          message: `Importado(s): ${summaryList}${extra} · ${pkg.textures.length} textura(s), ${pkg.materials.length} material(is), ${pkg.animations.length} clipe(s).`,
          source: 'Importer',
        });
      } catch (err) {
        pushLog({
          level: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Falha ao importar pacote/modelo 3D.',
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
          commitProjectMutation((prev) => {
            const nextTextures = [...(prev.textures || []), tex];
            const updatedScenes =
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
                : prev.scenes;
            return {
              ...prev,
              textures: nextTextures,
              scenes: updatedScenes,
            };
          });
          pushLog({
            level: 'info',
            message: `Textura "${tex.name}" (${tex.width || '?'}×${tex.height || '?'}) importada.`,
            source: 'Textures',
          });
        } catch (err) {
          pushLog({
            level: 'error',
            message:
              err instanceof Error
                ? err.message
                : `Falha ao importar textura ${file.name}.`,
            source: 'Textures',
          });
        }
      }
    },
    [selectedId, commitProjectMutation, pushLog]
  );

  const handleToggleActive = (id: string) => {
    updateActiveScene((sc) => ({
      ...sc,
      objects: sc.objects.map((o) =>
        o.id === id ? { ...o, active: !o.active } : o
      ),
    }));
  };

  const handleDuplicateObject = (id: string) => {
    const src = activeScene.objects.find((o) => o.id === id);
    if (!src) return;
    const copy: GameObject = {
      ...JSON.parse(JSON.stringify(src)),
      id: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name} (Cópia)`,
      transform: {
        ...src.transform,
        position: {
          ...src.transform.position,
          x: src.transform.position.x + 1.5,
        },
      },
    };
    updateActiveScene((sc) => ({
      ...sc,
      objects: [...sc.objects, copy],
    }));
    setSelectedId(copy.id);
  };

  const handleDeleteObject = (id: string) => {
    updateActiveScene((sc) => ({
      ...sc,
      objects: sc.objects.filter((o) => o.id !== id && o.parentId !== id),
    }));
    if (selectedId === id) setSelectedId(null);
  };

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

  const handleSave = useCallback(() => {
    onSaveProject(project);
    setStatusLabel('Projeto salvo');
    pushLog({
      level: 'info',
      message: `Projeto "${project.name}" salvo localmente em ${resolvedSettings.localPath}.`,
      source: 'Storage',
    });
    setTimeout(() => setStatusLabel(isPlaying ? 'Simulando' : 'Pronto'), 2000);
  }, [onSaveProject, project, pushLog, isPlaying, resolvedSettings.localPath]);

  useEffect(() => {
    if (!resolvedSettings.autoSave) return;
    const t = window.setTimeout(() => {
      onSaveProject(project);
    }, 1800);
    return () => window.clearTimeout(t);
  }, [project, resolvedSettings.autoSave, onSaveProject]);

  useEffect(() => {
    const flushSave = () => {
      onSaveProject(project);
    };
    window.addEventListener('pagehide', flushSave);
    window.addEventListener('beforeunload', flushSave);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      window.removeEventListener('beforeunload', flushSave);
    };
  }, [project, onSaveProject]);

  const handlePlay = useCallback(() => {
    if (!isPlaying) {
      setIsPlaying(true);
      setIsPaused(false);
      setStatusLabel('Simulando');
      pushLog({
        level: 'info',
        message: 'Play Mode iniciado (Física + Scripts C#/JS ativos).',
        source: 'Runtime',
      });
    } else if (isPaused) {
      setIsPaused(false);
      setStatusLabel('Simulando');
    }
  }, [isPlaying, isPaused, pushLog]);

  const handlePause = useCallback(() => {
    if (!isPlaying) return;
    setIsPaused((p) => {
      const next = !p;
      setStatusLabel(next ? 'Pausado' : 'Simulando');
      return next;
    });
  }, [isPlaying]);

  const handleStop = useCallback(() => {
    if (!isPlaying) return;
    setIsPlaying(false);
    setIsPaused(false);
    setStatusLabel('Pronto');
    pushLog({
      level: 'info',
      message: 'Simulação encerrada. Cena restaurada.',
      source: 'Runtime',
    });
  }, [isPlaying, pushLog]);

  const handleExecuteConsoleCommand = (cmd: string) => {
    const lower = cmd.toLowerCase();
    pushLog({ level: 'info', message: `> ${cmd}`, source: 'CMD' });

    if (lower === 'help') {
      pushLog({
        level: 'info',
        message:
          'Comandos: play, pause, stop, save, clear, list, spawn box, spawn sphere, spawn light, spawn player',
      });
    } else if (lower === 'clear') {
      setLogs([]);
    } else if (lower === 'play') {
      handlePlay();
    } else if (lower === 'pause') {
      handlePause();
    } else if (lower === 'stop') {
      handleStop();
    } else if (lower === 'save') {
      handleSave();
    } else if (lower === 'list') {
      pushLog({
        level: 'info',
        message: `Objetos (${activeScene.objects.length}): ${activeScene.objects
          .map((o) => o.name)
          .join(', ')}`,
      });
    } else if (lower === 'spawn box') {
      handleAddEntity('box');
    } else if (lower === 'spawn sphere') {
      handleAddEntity('sphere');
    } else if (lower === 'spawn light') {
      handleAddEntity('point_light');
    } else if (lower === 'spawn player') {
      handleAddEntity('composite_character');
    } else {
      pushLog({
        level: 'warn',
        message: `Comando desconhecido: "${cmd}". Digite "help" para ver opções.`,
      });
    }
  };

  // Global Ctrl+Z / Ctrl+Y / Ctrl+S shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSave, handleUndo, handleRedo]);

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
            code: `using PixelEngine;\n\npublic class Behaviour${idx} : PixelBehaviour\n{\n    public float speed = 4.0f;\n\n    void Start()\n    {\n        Debug.Log("Behaviour${idx} iniciado!");\n    }\n\n    void Update(float dt)\n    {\n        transform.Rotate(0f, 45f * dt, 0f);\n    }\n}`,
          }
        : {
            id,
            name: `Script${idx}.js`,
            language: 'javascript',
            resourcePath: `res://scripts/Script${idx}.js`,
            code: `function onStart(self) {\n  debug.log("Script iniciado em " + self.name);\n}\n\nfunction onUpdate(self, dt) {\n  self.transform.rotation.y += 45 * dt;\n}`,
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
    setScriptEditorMode('blueprint');
    setCenterTab('scripts');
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
    pushLog({
      level: 'info',
      message: `Material "${mat.name}" criado.`,
      source: 'Materials',
    });
  };

  const handleCompileScriptCheck = () => {
    if (!currentScript) return;
    const dummyApi = {
      input: {
        GetKey: () => false,
        GetKeyDown: () => false,
        GetAxis: () => 0,
      },
      debug: { log: () => {}, warn: () => {}, error: () => {} },
      time: { deltaTime: 0.016, elapsed: 0 },
      findByName: () => null,
    };
    const res = compileScriptAsset(currentScript, dummyApi);
    if (res.error) {
      pushLog({
        level: 'error',
        message: `Erro em ${currentScript.name}: ${res.error}`,
        source: 'Compiler',
      });
    } else {
      pushLog({
        level: 'info',
        message: `${currentScript.name} compilado sem erros.`,
        source: 'Compiler',
      });
    }
  };

  const hasTerrain = activeScene.objects.some((o) => o.active && o.terrain);
  const errorCount = logs.filter((l) => l.level === 'error').length;

  const panelIds: StudioPanelId[] = [
    'hierarchy',
    'inspector',
    'assets',
    'console',
    'materials',
  ];

  const getActiveDockedForSide = (side: 'left' | 'right' | 'bottom') => {
    const visibleOnSide = panelIds.filter(
      (id) =>
        dockLayout[id].open &&
        !dockLayout[id].minimized &&
        dockLayout[id].side === side
    );
    if (visibleOnSide.length === 0) return { list: visibleOnSide, active: null as StudioPanelId | null };
    const chosen =
      activeSideTab[side] && visibleOnSide.includes(activeSideTab[side]!)
        ? activeSideTab[side]!
        : visibleOnSide[0];
    return { list: visibleOnSide, active: chosen };
  };

  const leftDocked = getActiveDockedForSide('left');
  const rightDocked = getActiveDockedForSide('right');
  const bottomDocked = getActiveDockedForSide('bottom');
  const leftMinimized = panelIds.filter(
    (id) => dockLayout[id].open && dockLayout[id].minimized && dockLayout[id].side === 'left'
  );
  const rightMinimized = panelIds.filter(
    (id) => dockLayout[id].open && dockLayout[id].minimized && dockLayout[id].side === 'right'
  );
  const bottomMinimized = panelIds.filter(
    (id) => dockLayout[id].open && dockLayout[id].minimized && dockLayout[id].side === 'bottom'
  );
  const floatingPanels = panelIds.filter(
    (id) => dockLayout[id].open && dockLayout[id].side === 'floating'
  );

  const renderPanelContent = (id: StudioPanelId) => {
    if (id === 'hierarchy') {
      return (
        <HierarchyPanel
          fullWidth
          hideHeader
          sceneName={activeScene.name}
          objects={activeScene.objects}
          selectedId={selectedId}
          dimension={project.dimension}
          onSelect={setSelectedId}
          onToggleActive={handleToggleActive}
          onDuplicate={handleDuplicateObject}
          onDelete={handleDeleteObject}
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
    if (id === 'inspector') {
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
          onUpdateMaterial={(updated) => {
            commitProjectMutation((prev) => ({
              ...prev,
              materials: prev.materials.map((m) =>
                m.id === updated.id ? updated : m
              ),
            }));
          }}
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
            openPanel('materials');
          }}
          onOpenScript={(scriptId) => {
            setActiveScriptId(scriptId);
            setScriptEditorMode('code');
            setCenterTab('scripts');
          }}
          onOpenAnimationStudio={() => setCenterTab('animation')}
          onOpenBlueprintEditor={handleOpenBlueprintEditor}
        />
      );
    }
    if (id === 'assets') {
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
          onDeleteModel={(modelId) => {
            commitProjectMutation((prev) => ({
              ...prev,
              models: (prev.models || []).filter((m) => m.id !== modelId),
            }));
          }}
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
          onDeleteTexture={(textureId) => {
            commitProjectMutation((prev) => ({
              ...prev,
              textures: (prev.textures || []).filter((t) => t.id !== textureId),
            }));
          }}
          onOpenMaterialEditor={() => openPanel('materials')}
          onOpenScript={(scriptId) => {
            setActiveScriptId(scriptId);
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
            setCenterTab('animation');
          }}
          onOpenAnimationStudio={() => setCenterTab('animation')}
          onCreateAnimationClip={handleCreateAnimationClipFromAssets}
          onOpenGodotImport={() => setGodotImportOpen(true)}
          onSelectScene={(sceneId) => {
            commitProjectMutation((prev) => ({
              ...prev,
              activeSceneId: sceneId,
            }));
            setSelectedId(null);
          }}
        />
      );
    }
    if (id === 'console') {
      return (
        <ConsolePanel
          hideHeader
          logs={logs}
          onClear={() => setLogs([])}
          onExecuteCommand={handleExecuteConsoleCommand}
          metrics={metrics}
          isPlaying={isPlaying}
          isPaused={isPaused}
          sceneObjects={activeScene.objects}
          selectedObject={selectedObject}
        />
      );
    }
    return (
      <MaterialShaderStudio
        materials={project.materials}
        textures={project.textures || []}
        activeMaterialId={activeMaterialId}
        selectedObjectHasMesh={Boolean(selectedObject?.mesh)}
        compact={dockLayout.materials.side === 'left' || dockLayout.materials.side === 'right'}
        onSelectMaterial={setActiveMaterialId}
        onCreateMaterial={handleCreateMaterial}
        onUpdateMaterial={(updated) => {
          commitProjectMutation((prev) => ({
            ...prev,
            materials: prev.materials.map((m) =>
              m.id === updated.id ? updated : m
            ),
          }));
        }}
        onDeleteMaterial={(id) => {
          commitProjectMutation((prev) => {
            const next = prev.materials.filter((m) => m.id !== id);
            if (activeMaterialId === id && next[0]) {
              setActiveMaterialId(next[0].id);
            }
            return { ...prev, materials: next };
          });
        }}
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
          pushLog({
            level: 'info',
            message: `Material aplicado em "${selectedObject.name}".`,
            source: 'Materials',
          });
        }}
        onAddEssentialTextures={(newTexs) => {
          commitProjectMutation((prev) => {
            const existingNames = new Set((prev.textures || []).map((t) => t.name));
            const unique = newTexs.filter((t) => !existingNames.has(t.name));
            return {
              ...prev,
              textures: [...(prev.textures || []), ...unique],
            };
          });
          pushLog({
            level: 'info',
            message: `Pacote de texturas PBR essenciais carregado (${newTexs.length} texturas).`,
            source: 'Textures',
          });
        }}
        onImportTextureFiles={(files) =>
          void handleImportTextureFiles(files, false)
        }
      />
    );
  };

  return (
    <div
      className="h-[100dvh] w-full bg-[#040405] text-zinc-100 overflow-x-auto overflow-y-hidden pt-safe pb-safe"
      onClick={() => openMenu && setOpenMenu(null)}
    >
      <div className="h-full w-full min-w-[960px] flex flex-col overflow-hidden">
      {/* GODOT-STYLE UNIFIED TOP BAR */}
      <header className="h-11 px-3 bg-[#070709] border-b border-white/10 flex items-center justify-between gap-4 shrink-0 select-none relative z-40">
        {/* Left Zone: Back to Manager, Brand, Menus */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isPlaying) handleStop();
              onExitToManager(project);
            }}
            title="Voltar para Projetos"
            className="w-7 h-7 rounded-md bg-[#111115] border border-white/10 hover:border-white/30 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-2 pr-1">
            <PixelLogoMark className="w-4 h-4 text-white" />
            <span className="font-display text-xs font-bold tracking-wider text-white whitespace-nowrap">
              PIXEL STUDIO PICTURES
            </span>
          </div>

          <div className="w-px h-4 bg-white/10" />

          <nav className="flex items-center gap-1 text-xs text-zinc-300">
            {(
              [
                { id: 'arquivo', label: 'Arquivo' },
                { id: 'editar', label: 'Editar' },
                { id: 'jogo', label: 'Jogo' },
                { id: 'janela', label: 'Janela' },
                { id: 'ajuda', label: 'Ajuda' },
              ] as const
            ).map((m) => (
              <div key={m.id} className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenu((cur) => (cur === m.id ? null : m.id));
                  }}
                  className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    openMenu === m.id
                      ? 'bg-white text-[#070709] font-medium'
                      : 'hover:bg-white/8 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>

                {openMenu === m.id && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-8 w-52 rounded-lg bg-[#121216] border border-white/15 py-1 shadow-2xl z-50 text-xs"
                  >
                    {m.id === 'arquivo' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleSave();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Salvar Projeto (Ctrl+S)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            const id = `scene_${Date.now()}`;
                            const tpl = createTemplateObjects('empty', project.dimension);
                            commitProjectMutation((prev) => ({
                              ...prev,
                              scenes: [
                                ...prev.scenes,
                                {
                                  id,
                                  name: `Cena_${prev.scenes.length + 1}`,
                                  objects: tpl.objects,
                                  environment: tpl.environment,
                                },
                              ],
                              activeSceneId: id,
                            }));
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Nova Cena
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            toolbarModelInputRef.current?.click();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Importar Modelo 3D (.fbx/.obj/.gltf/.glb)...
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            toolbarTextureInputRef.current?.click();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Importar Textura (.png/.jpg/.webp)...
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setGodotImportOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Importar Godot 4 / .bm / ZIP...
                        </button>
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            void downloadProjectAsBm(project).then((rep) =>
                              pushLog({
                                level: 'info',
                                message: `Exportado ${rep.outputName} (${rep.sceneCount} cenas, ${rep.rawFileCount} res:// preservados).`,
                                source: 'BM',
                              })
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Exportar Projeto (.bm)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            void downloadProjectAsGodotZip(project).then((rep) =>
                              pushLog({
                                level: 'info',
                                message: `Exportado Godot 4: ${rep.outputName} (project.godot + ${rep.sceneCount} .tscn).`,
                                source: 'Godot4',
                              })
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Exportar Godot 4 (.zip / .godot)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setBmConverterOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Conversor .bm ↔ .godot...
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            downloadProjectJson(project);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Backup .pixelproj.json
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onSaveProject(project);
                            setNativeExportOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Exportar Build Nativa...
                        </button>
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setSettingsInitialCategory('general');
                            setSettingsOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Configurações do Projeto...
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setSettingsInitialCategory('plugins');
                            setSettingsOpen(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer flex items-center justify-between"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Puzzle className="w-3.5 h-3.5" />
                            Plugins (Addons)...
                          </span>
                          {(project.plugins || []).length > 0 && (
                            <span className="text-[10px] font-mono-tabular opacity-75">
                              {(project.plugins || []).filter((p) => p.enabled).length}/
                              {(project.plugins || []).length}
                            </span>
                          )}
                        </button>
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onExitToManager(project);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Voltar ao Project Manager
                        </button>
                      </>
                    )}

                    {m.id === 'editar' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleUndo();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Desfazer (Ctrl+Z)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleRedo();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Refazer (Ctrl+Y)
                        </button>
                        {selectedId && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              handleDuplicateObject(selectedId);
                            }}
                            className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                          >
                            Duplicar Selecionado
                          </button>
                        )}
                      </>
                    )}

                    {m.id === 'jogo' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handlePlay();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Iniciar Play Mode
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleAddEntity('rigged_character');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Adicionar Personagem Rigged
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleAddEntity('terrain');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Adicionar Terreno Procedural
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleAddEntity('world_terrain');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Adicionar Mundo Gigante (Chunks)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleAddEntity('water');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Adicionar Água Shader
                        </button>
                        {pluginRegistry.tools.length > 0 && (
                          <>
                            <div className="my-1 border-t border-white/10" />
                            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-zinc-500">
                              Ferramentas de Plugins
                            </div>
                            {pluginRegistry.tools.map((tool) => (
                              <button
                                key={tool.id}
                                type="button"
                                onClick={() => {
                                  setOpenMenu(null);
                                  tool.run();
                                }}
                                className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer truncate"
                              >
                                {tool.label}
                              </button>
                            ))}
                          </>
                        )}
                        {pluginRegistry.customTypes.length > 0 && (
                          <>
                            <div className="my-1 border-t border-white/10" />
                            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-zinc-500">
                              Nós de Plugins
                            </div>
                            {pluginRegistry.customTypes.map((ct) => (
                              <button
                                key={`${ct.pluginId}_${ct.name}`}
                                type="button"
                                onClick={() => {
                                  setOpenMenu(null);
                                  handleAddEntity(ct.geometry);
                                }}
                                className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer truncate"
                              >
                                + {ct.name} ({ct.baseType})
                              </button>
                            ))}
                          </>
                        )}
                      </>
                    )}

                    {m.id === 'janela' && (
                      <>
                        {panelIds.map((pid) => {
                          const meta = PANEL_METADATA[pid];
                          const isVis = dockLayout[pid].open && !dockLayout[pid].minimized;
                          return (
                            <button
                              key={pid}
                              type="button"
                              onClick={() => {
                                setOpenMenu(null);
                                togglePanelOpen(pid);
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer flex items-center justify-between"
                            >
                              <span>
                                {isVis ? 'Ocultar' : 'Mostrar'} {meta.shortTitle}
                              </span>
                              <span className="text-[10px] opacity-60 uppercase">
                                {dockLayout[pid].side}
                              </span>
                            </button>
                          );
                        })}
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            resetDockLayout();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                        >
                          Resetar Layout de Painéis
                        </button>
                      </>
                    )}

                    {m.id === 'ajuda' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          setHelpOpen(true);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Atalhos & Guia Rápido
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </nav>
        </div>

        {/* Center Zone: Pixel Studio Pictures Mode Switcher (Viewport / Game / Scripts) + 2D/3D */}
        <div className="h-full flex items-center gap-3 shrink-0">
          <PixelTabBar
            variant="top"
            items={[
              { id: 'viewport', label: 'Viewport', icon: Box },
              { id: 'game', label: 'Game', icon: Monitor },
              { id: 'scripts', label: 'Scripts', icon: Code2 },
            ]}
            activeId={centerTab === 'animation' ? null : centerTab}
            onSelect={(id) => setCenterTab(id)}
          />

          <div className="flex items-stretch bg-[#050507] border border-white/12 divide-x divide-white/10">
            {(['2D', '3D'] as DimensionMode[]).map((dim) => (
              <button
                key={dim}
                type="button"
                disabled={isPlaying}
                onClick={() =>
                  commitProjectMutation((prev) => ({ ...prev, dimension: dim }))
                }
                className={`h-7 px-2.5 text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                  project.dimension === dim
                    ? 'bg-[#171720] text-white font-semibold border-b-2 border-b-white'
                    : 'text-zinc-400 hover:text-white border-b-2 border-b-transparent'
                }`}
              >
                {dim}
              </button>
            ))}
          </div>
        </div>

        {/* Right Zone: Playtest Transport, Save, Settings & Export */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0B0E] border border-white/10">
            <button
              type="button"
              onClick={handlePlay}
              title="Play"
              className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
                isPlaying && !isPaused
                  ? 'bg-white text-[#070709]'
                  : 'text-zinc-200 hover:bg-white/10'
              }`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={handlePause}
              disabled={!isPlaying}
              title="Pausar"
              className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 ${
                isPaused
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
              title="Parar"
              className="w-7 h-7 rounded flex items-center justify-center text-zinc-200 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN ROBLOX-STUDIO DOCKABLE WORKSPACE */}
      <div className="flex-1 flex flex-row gap-2 p-2 overflow-hidden min-h-0 relative">
        {/* Left + Center + Wide Bottom Dock Column (gives Arquivos & Materiais full horizontal room) */}
        <div className="flex-1 flex flex-col gap-1.5 min-w-0 min-h-0 overflow-hidden">
          <div className="flex-1 flex flex-row gap-2 min-w-0 min-h-0 overflow-hidden">
            {/* Left Minimized Lateral Rail */}
            {!isFullscreenViewport && (
              <MinimizedLateralRail
                side="left"
                panelIds={leftMinimized}
                onRestorePanel={openPanel}
              />
            )}

            {/* Left Dock Drop Zone + Active Panel */}
            {!isFullscreenViewport &&
              (leftDocked.active || (draggingPanel && dockLayout[draggingPanel].side !== 'left')) && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSide('left');
                  }}
                  onDragLeave={() => setDragOverSide(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const pid = (e.dataTransfer.getData('text/pixel-panel') || draggingPanel) as StudioPanelId;
                    if (pid) movePanelSide(pid, 'left');
                    setDragOverSide(null);
                    setDraggingPanel(null);
                  }}
                  className={`${
                    leftDocked.active
                      ? 'w-[244px] xl:w-[268px] shrink-0 flex flex-col gap-1 min-h-0'
                      : 'w-14 shrink-0 border-2 border-dashed border-white/40 rounded-lg bg-white/5 flex items-center justify-center text-[10px] text-zinc-300'
                  } ${
                    dragOverSide === 'left' && leftDocked.active
                      ? 'ring-2 ring-white rounded-lg'
                      : ''
                  }`}
                >
              {leftDocked.active ? (
                <>
                  {leftDocked.list.length > 1 && (
                    <PixelTabBar
                      variant="dock"
                      items={leftDocked.list.map((pid) => ({
                        id: pid,
                        label: PANEL_METADATA[pid].shortTitle,
                      }))}
                      activeId={leftDocked.active}
                      onSelect={(pid) =>
                        setActiveSideTab((st) => ({ ...st, left: pid }))
                      }
                    />
                  )}
                  <div className="flex-1 min-h-0">
                    <DockPanelFrame
                      panelId={leftDocked.active}
                      state={dockLayout[leftDocked.active]}
                      onMoveSide={movePanelSide}
                      onToggleMinimize={toggleMinimizePanel}
                      onClose={closePanel}
                      onUpdateFloatingRect={updateFloatingRect}
                      onDragStartPanel={setDraggingPanel}
                      onDragEndPanel={() => {
                        setDraggingPanel(null);
                        setDragOverSide(null);
                      }}
                    >
                      <div key={`left_${leftDocked.active}`} className="px-tab-enter h-full w-full flex flex-col min-h-0">
                        {renderPanelContent(leftDocked.active)}
                      </div>
                    </DockPanelFrame>
                  </div>
                </>
              ) : (
                <span className="-rotate-90 whitespace-nowrap font-semibold">
                  Soltar Esquerda
                </span>
              )}
            </div>
          )}

        {/* Center Dock: Maximized Viewport + Collapsible Bottom Drawer */}
        <div className="flex-1 flex flex-col gap-2 min-w-0 min-h-0">
          <div className="flex-1 min-h-0 bg-[#0B0B0E] border border-white/10 rounded-lg flex flex-col overflow-hidden">
            {/* Slim Godot-style Spatial Toolbar */}
            <div className="h-9 px-2.5 border-b border-white/10 bg-[#0D0D11] flex items-center justify-between gap-3 shrink-0 select-none">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title="Desfazer (Ctrl+Z)"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 disabled:opacity-30 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title="Refazer (Ctrl+Y)"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 disabled:opacity-30 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-white/10 mx-1" />

                <button
                  type="button"
                  onClick={() => handleAddEntity('box')}
                  title="Adicionar Cubo"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 cursor-pointer"
                >
                  <Box className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAddEntity('point_light')}
                  title="Adicionar Luz"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 cursor-pointer"
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAddEntity('camera')}
                  title="Adicionar Câmera"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAddEntity('terrain')}
                  title="Adicionar Terreno"
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/8 cursor-pointer"
                >
                  <Mountain className="w-3.5 h-3.5" />
                </button>

                <input
                  ref={toolbarModelInputRef}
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
                  ref={toolbarTextureInputRef}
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
              </div>

              {/* Right Spatial Tools */}
              <div className="flex items-center gap-1 shrink-0">
                {(centerTab === 'viewport' || centerTab === 'game') && (
                  <>
                    <button
                      type="button"
                      onClick={() => setToolMode('translate')}
                      title="Mover (W)"
                      className={`p-1.5 rounded cursor-pointer ${
                        toolMode === 'translate'
                          ? 'bg-white text-[#070709]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Move className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolMode('rotate')}
                      title="Girar (E)"
                      className={`p-1.5 rounded cursor-pointer ${
                        toolMode === 'rotate'
                          ? 'bg-white text-[#070709]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolMode('scale')}
                      title="Escalar (R)"
                      className={`p-1.5 rounded cursor-pointer ${
                        toolMode === 'scale'
                          ? 'bg-white text-[#070709]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    {hasTerrain && (
                      <button
                        type="button"
                        onClick={() => setToolMode('terrain')}
                        title="Esculpir Terreno"
                        className={`p-1.5 rounded cursor-pointer ${
                          toolMode === 'terrain'
                            ? 'bg-white text-[#070709]'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Mountain className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <div className="w-px h-4 bg-white/10 mx-1" />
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
                      title="Mostrar/Ocultar Grade"
                      className={`p-1.5 rounded cursor-pointer ${
                        activeScene.environment.gridVisible
                          ? 'bg-white/15 text-white'
                          : 'text-zinc-500 hover:text-white'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowColliders((v) => !v)}
                      title="Mostrar/Ocultar Gizmos de Colisor"
                      className={`p-1.5 rounded cursor-pointer ${
                        showColliders
                          ? 'bg-white text-[#070709]'
                          : 'text-zinc-500 hover:text-white'
                      }`}
                    >
                      <Shield className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!selectedId}
                      onClick={() => setFocusTrigger((c) => c + 1)}
                      title="Focar Selecionado (F)"
                      className="p-1.5 rounded text-zinc-400 hover:text-white disabled:opacity-35 cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setIsFullscreenViewport((f) => !f)}
                  title={
                    isFullscreenViewport
                      ? 'Restaurar painéis'
                      : 'Expandir Viewport'
                  }
                  className={`p-1.5 rounded cursor-pointer ${
                    isFullscreenViewport
                      ? 'bg-white text-[#070709]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Viewport / Game / Animation / Scripts Body */}
            <div className="flex-1 min-h-0 relative flex items-center justify-center bg-[#060608]">
              {(centerTab === 'viewport' || centerTab === 'game') && (
                <div className="w-full h-full">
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
                    brushRadius={brushRadius}
                    brushStrength={brushStrength}
                    focusTrigger={focusTrigger}
                    showColliders={showColliders}
                    onSelectObject={setSelectedId}
                    onUpdateTransform={handleUpdateTransform}
                    onSculptTerrain={handleSculptTerrain}
                    onSculptWorldChunks={handleSculptWorldChunks}
                    onChangeToolMode={setToolMode}
                    onChangeTerrainBrush={setTerrainBrush}
                    onLog={pushLog}
                    onMetrics={setMetrics}
                    onMakeLocalObject={handleMakeLocalObject}
                    onDuplicateObject={handleDuplicateObject}
                    onDeleteObject={handleDeleteObject}
                  />
                </div>
              )}

              {centerTab === 'animation' && (
                <div key="pc_tab_anim" className="px-tab-enter w-full h-full">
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
                <div key="pc_tab_scripts" className="px-tab-enter w-full h-full flex flex-col overflow-hidden bg-[#060608]">
                  <div className="h-9 px-2.5 bg-[#08080B] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                    <PixelTabBar
                      variant="compact"
                      items={[
                        { id: 'code', label: 'Código (GD / C# / JS)', icon: Code2 },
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
                    <span className="text-[11px] font-mono-tabular text-zinc-500 hidden md:inline">
                      {scriptEditorMode === 'blueprint'
                        ? 'Programação Visual por Nós (Unreal Engine 5 Style)'
                        : 'Scripts GDScript 4 (.gd), C# (PixelBehaviour) & JavaScript'}
                    </span>
                  </div>

                  {scriptEditorMode === 'blueprint' ? (
                    <div key="pc_script_bp" className="px-tab-enter flex-1 min-h-0 overflow-hidden">
                      <BlueprintGraphEditor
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
                    <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
                      <div className="w-56 border-r border-white/10 bg-[#09090C] flex flex-col">
                        <div className="p-2 border-b border-white/10 flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleCreateScript('gdscript')}
                            className="flex-1 py-1.5 rounded bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
                            title="Novo script GDScript 4 (.gd)"
                          >
                            + GD
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCreateScript('csharp')}
                            className="flex-1 py-1.5 rounded bg-[#15151B] border border-white/15 text-xs text-white hover:border-white/35 cursor-pointer"
                            title="Novo script C# (.cs)"
                          >
                            + C#
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCreateScript('javascript')}
                            className="flex-1 py-1.5 rounded bg-[#15151B] border border-white/15 text-xs text-white hover:border-white/35 cursor-pointer"
                            title="Novo script JavaScript (.js)"
                          >
                            + JS
                          </button>
                        </div>
                        <div className="flex-1 overflow-y-auto py-1">
                          {project.scripts.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setActiveScriptId(s.id)}
                              className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                                currentScript?.id === s.id
                                  ? 'bg-white text-[#070709] font-semibold'
                                  : 'text-zinc-300 hover:bg-white/5'
                              }`}
                            >
                              <span className="truncate">{s.name}</span>
                              <span className="text-[10px] font-mono-tabular opacity-70">
                                {s.language === 'gdscript'
                                  ? 'GD'
                                  : s.language === 'csharp'
                                  ? 'C#'
                                  : 'JS'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {currentScript && (
                        <div className="flex-1 flex flex-col overflow-hidden">
                          <div className="h-9 px-3 border-b border-white/10 bg-[#0B0B0E] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={currentScript.name}
                                onChange={(e) =>
                                  commitProjectMutation((prev) => ({
                                    ...prev,
                                    scripts: prev.scripts.map((s) =>
                                      s.id === currentScript.id
                                        ? { ...s, name: e.target.value }
                                        : s
                                    ),
                                  }))
                                }
                                className="h-6 px-2 rounded bg-[#060608] border border-white/12 text-xs font-mono-tabular text-white"
                              />
                              <PixelSelect
                                value={currentScript.language}
                                onChange={(val) =>
                                  commitProjectMutation((prev) => ({
                                    ...prev,
                                    scripts: prev.scripts.map((s) =>
                                      s.id === currentScript.id
                                        ? {
                                            ...s,
                                            language: val as ScriptLanguage,
                                          }
                                        : s
                                    ),
                                  }))
                                }
                                options={[
                                  { value: 'gdscript', label: 'GDScript 4 (.gd)' },
                                  { value: 'csharp', label: 'C# (PixelBehaviour)' },
                                  { value: 'javascript', label: 'JavaScript' },
                                ]}
                                menuMinWidth={165}
                                className="h-6 px-2 rounded"
                              />
                            </div>

                            <div className="flex items-center gap-2">
                              {(currentScript.language === 'csharp' ||
                                currentScript.language === 'gdscript') && (
                                <button
                                  type="button"
                                  onClick={() => setShowTranspiled((v) => !v)}
                                  className="px-2.5 py-1 rounded bg-[#14141A] border border-white/12 text-xs text-zinc-200 hover:text-white cursor-pointer"
                                >
                                  {showTranspiled
                                    ? currentScript.language === 'gdscript'
                                      ? 'Ver GDScript'
                                      : 'Ver C#'
                                    : 'Ver JS Transpilado'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={handleCompileScriptCheck}
                                className="px-3 py-1 rounded bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
                              >
                                Compilar Script
                              </button>
                              {project.scripts.length > 1 && (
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
                                  className="p-1 text-zinc-400 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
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
                            className="flex-1 p-4 bg-[#060608] text-zinc-100 font-mono-tabular text-xs leading-relaxed resize-none focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          </div>
          </div>

          {/* Wide Bottom Dock spanning across Left + Center for spacious Arquivos & Materiais */}
          {!isFullscreenViewport &&
            (bottomDocked.active ||
              (draggingPanel && dockLayout[draggingPanel].side !== 'bottom')) && (
              <>
                {bottomDocked.active && (
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    title="Arraste para redimensionar a área inferior"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      const startY = e.clientY;
                      const startH = bottomDockHeight;
                      const onMove = (ev: PointerEvent) => {
                        const maxH = Math.max(260, Math.round(window.innerHeight * 0.56));
                        const next = Math.max(180, Math.min(maxH, startH + (startY - ev.clientY)));
                        setBottomDockHeight(next);
                      };
                      const onUp = () => {
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                      };
                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                    }}
                    className="h-1.5 -my-0.5 shrink-0 cursor-row-resize flex items-center justify-center group"
                  >
                    <div className="w-12 h-0.5 rounded-full bg-white/15 group-hover:bg-white/60 transition-colors" />
                  </div>
                )}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSide('bottom');
                  }}
                  onDragLeave={() => setDragOverSide(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const pid = (e.dataTransfer.getData('text/pixel-panel') || draggingPanel) as StudioPanelId;
                    if (pid) movePanelSide(pid, 'bottom');
                    setDragOverSide(null);
                    setDraggingPanel(null);
                  }}
                  style={bottomDocked.active ? { height: bottomDockHeight } : undefined}
                  className={`${
                    bottomDocked.active
                      ? 'w-full shrink-0 min-h-[180px] flex flex-col gap-1'
                      : 'h-12 w-full shrink-0 border-2 border-dashed border-white/40 rounded-lg bg-white/5 flex items-center justify-center text-xs text-zinc-200'
                  } ${
                    dragOverSide === 'bottom' && bottomDocked.active
                      ? 'ring-2 ring-white rounded-lg'
                      : ''
                  }`}
                >
                  {bottomDocked.active ? (
                    <>
                      {bottomDocked.list.length > 1 && (
                        <PixelTabBar
                          variant="dock"
                          items={bottomDocked.list.map((pid) => ({
                            id: pid,
                            label: PANEL_METADATA[pid].shortTitle,
                          }))}
                          activeId={bottomDocked.active}
                          onSelect={(pid) =>
                            setActiveSideTab((st) => ({ ...st, bottom: pid }))
                          }
                        />
                      )}
                      <div key={`bottom_${bottomDocked.active}`} className="px-panel-enter flex-1 min-h-0">
                        <DockPanelFrame
                          panelId={bottomDocked.active}
                          state={dockLayout[bottomDocked.active]}
                          onMoveSide={movePanelSide}
                          onToggleMinimize={toggleMinimizePanel}
                          onClose={closePanel}
                          onUpdateFloatingRect={updateFloatingRect}
                          onDragStartPanel={setDraggingPanel}
                          onDragEndPanel={() => {
                            setDraggingPanel(null);
                            setDragOverSide(null);
                          }}
                        >
                          {renderPanelContent(bottomDocked.active)}
                        </DockPanelFrame>
                      </div>
                    </>
                  ) : (
                    <span className="font-semibold">Soltar Painel na Área Inferior</span>
                  )}
                </div>
              </>
            )}
        </div>

        {/* Right Dock Drop Zone + Active Panel */}
        {!isFullscreenViewport &&
          (rightDocked.active || (draggingPanel && dockLayout[draggingPanel].side !== 'right')) && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSide('right');
              }}
              onDragLeave={() => setDragOverSide(null)}
              onDrop={(e) => {
                e.preventDefault();
                const pid = (e.dataTransfer.getData('text/pixel-panel') || draggingPanel) as StudioPanelId;
                if (pid) movePanelSide(pid, 'right');
                setDragOverSide(null);
                setDraggingPanel(null);
              }}
              className={`${
                rightDocked.active
                  ? 'w-[300px] xl:w-[332px] shrink-0 flex flex-col gap-1 min-h-0'
                  : 'w-14 shrink-0 border-2 border-dashed border-white/40 rounded-lg bg-white/5 flex items-center justify-center text-[10px] text-zinc-300'
              } ${
                dragOverSide === 'right' && rightDocked.active
                  ? 'ring-2 ring-white rounded-lg'
                  : ''
              }`}
            >
              {rightDocked.active ? (
                <>
                  {rightDocked.list.length > 1 && (
                    <PixelTabBar
                      variant="dock"
                      items={rightDocked.list.map((pid) => ({
                        id: pid,
                        label: PANEL_METADATA[pid].shortTitle,
                      }))}
                      activeId={rightDocked.active}
                      onSelect={(pid) =>
                        setActiveSideTab((st) => ({ ...st, right: pid }))
                      }
                    />
                  )}
                  <div className="flex-1 min-h-0">
                    <DockPanelFrame
                      panelId={rightDocked.active}
                      state={dockLayout[rightDocked.active]}
                      onMoveSide={movePanelSide}
                      onToggleMinimize={toggleMinimizePanel}
                      onClose={closePanel}
                      onUpdateFloatingRect={updateFloatingRect}
                      onDragStartPanel={setDraggingPanel}
                      onDragEndPanel={() => {
                        setDraggingPanel(null);
                        setDragOverSide(null);
                      }}
                    >
                      <div key={`right_${rightDocked.active}`} className="px-tab-enter h-full w-full flex flex-col min-h-0">
                        {renderPanelContent(rightDocked.active)}
                      </div>
                    </DockPanelFrame>
                  </div>
                </>
              ) : (
                <span className="rotate-90 whitespace-nowrap font-semibold">
                  Soltar Direita
                </span>
              )}
            </div>
          )}

        {/* Right Minimized Lateral Rail */}
        {!isFullscreenViewport && (
          <MinimizedLateralRail
            side="right"
            panelIds={rightMinimized}
            onRestorePanel={openPanel}
          />
        )}
      </div>

      {/* Floating Dock Windows (Roblox Studio style) */}
      {!isFullscreenViewport &&
        floatingPanels.map((pid) => (
          <DockPanelFrame
            key={pid}
            panelId={pid}
            state={dockLayout[pid]}
            onMoveSide={movePanelSide}
            onToggleMinimize={toggleMinimizePanel}
            onClose={closePanel}
            onUpdateFloatingRect={updateFloatingRect}
          >
            {renderPanelContent(pid)}
          </DockPanelFrame>
        ))}

      {/* Bottom Panel Shelf Tabs & Telemetry Strip */}
      <footer className="h-8 pr-3 bg-[#060608] border-t border-white/10 flex items-stretch justify-between gap-4 text-[11px] text-zinc-400 shrink-0 select-none">
        <div className="flex items-stretch">
          <div className="h-full flex items-stretch bg-[#050507] border-r border-white/10 divide-x divide-white/8">
            {(
              [
                { id: 'assets', label: 'Assets Browser', icon: Box },
                {
                  id: 'console',
                  label: 'Console',
                  icon: Terminal,
                  badge: errorCount > 0 ? errorCount : undefined,
                },
                { id: 'materials', label: 'Materiais & Shaders', icon: Palette },
                { id: 'hierarchy', label: 'Hierarquia', icon: Box },
                { id: 'inspector', label: 'Inspetor', icon: Sliders },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isOpen =
                dockLayout[tab.id].open && !dockLayout[tab.id].minimized;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => togglePanelOpen(tab.id)}
                  className={`h-full px-3 text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isOpen
                      ? 'border-t-2 border-t-white bg-[#131318] text-white font-semibold'
                      : 'border-t-2 border-t-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#0B0B0F]'
                  }`}
                >
                  {isOpen && (
                    <span
                      aria-hidden="true"
                      className="w-1 h-1 bg-white shrink-0"
                    />
                  )}
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{tab.label}</span>
                  {'badge' in tab && tab.badge !== undefined && (
                    <span className="font-mono-tabular text-[10px] text-zinc-300">
                      [{tab.badge}]
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {bottomMinimized.map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => openPanel(pid)}
              className="h-full px-2.5 bg-[#0F0F14] border-r border-white/10 text-zinc-200 hover:text-white text-[10px] font-mono-tabular cursor-pointer"
            >
              ↑ {PANEL_METADATA[pid].shortTitle}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 font-mono-tabular text-zinc-400">
          <span className="text-zinc-200">{statusLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[240px]">
            {metrics.gpuBackend || 'Forward+ HDR · WebGL2'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Tris: {metrics.triangles.toLocaleString('pt-BR')}</span>
          <span aria-hidden="true">·</span>
          <span>{activeScene.name}</span>
          <span aria-hidden="true">·</span>
          <span className="text-zinc-200">{project.name}</span>
        </div>
      </footer>

      {/* Help Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#0C0C10] border border-white/15 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-white">
                Atalhos da Pixel Studio Pictures
              </h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col gap-2 text-xs text-zinc-300">
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Mover / Girar / Escalar</span>
                <span className="font-mono-tabular text-white">W / E / R</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Focar objeto selecionado</span>
                <span className="font-mono-tabular text-white">F</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/8">
                <span>Salvar / Desfazer / Refazer</span>
                <span className="font-mono-tabular text-white">Ctrl+S / Z / Y</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span>Controles no Play Mode</span>
                <span className="font-mono-tabular text-white">WASD + Espaço</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real Project Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6">
          <div className="w-full max-w-4xl h-[540px] bg-[#0B0B0E] border border-white/15 rounded-xl overflow-hidden shadow-2xl flex flex-col">
            <div className="h-11 px-5 border-b border-white/10 bg-[#070709] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-white" />
                <h2 className="font-display text-sm font-semibold text-white">
                  Configurações do Projeto — {project.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 p-3 bg-[#070709]">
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
              message: `Importação concluída: ${res.scenes.length} cena(s) (${totalSceneObjs} nós), ${res.models.length} modelo(s), ${res.textures.length} textura(s), ${res.scripts.length} script(s), ${res.projectFiles.length} arquivo(s) res://.`,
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
              message: `Projeto "${converted.name}" carregado (${(converted.projectFiles || []).length} arquivos res://).`,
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
    </div>
  );
};

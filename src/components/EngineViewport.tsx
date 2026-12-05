import React, { useEffect, useRef, useState } from 'react';
import { Copy, Crosshair, Scissors, Trash2 } from 'lucide-react';
import * as pc from 'playcanvas';
import {
  AnimationClipAsset,
  BlueprintAsset,
  ConsoleLogEntry,
  DimensionMode,
  EngineViewportMetrics,
  GameObject,
  MaterialAsset,
  ModelAsset,
  ProjectSettings,
  SceneData,
  ScriptAsset,
  TerrainBrushMode,
  TextureAsset,
  TransformToolMode,
} from '../types/engine';
import {
  AnimatedPcMaterialHandle,
  AnimatedVegetationHandle,
  AnimatedWaterHandle,
  applyPlayCanvasEnvironment,
  attachPlayCanvasCamera,
  attachPlayCanvasLight,
  attachPlayCanvasMeshVisual,
  buildTerrainMaterial,
  buildTerrainPlayCanvasMesh,
  buildVegetationPlayCanvasEntity,
  buildWaterPlayCanvasEntity,
  countPlayCanvasTriangles,
  createInfiniteFloorEntity,
  disposePlayCanvasSkyState,
  drawCameraFrustumHelper,
  drawColliderWireframe,
  drawLightHelper,
  drawPlayCanvasInfiniteGrid,
  drawSelectionBounds,
  hexToPcColor,
  pickPlayCanvasEntity,
  PlayCanvasSkyState,
  PlayCanvasWorldStreamer,
  raycastTerrainHeightmap,
  resolvePlayCanvasToneMapping,
} from '../engine/playcanvasRuntime';
import {
  blendClipSnapshots,
  ClipSampleSnapshot,
  evaluateAnimationTreeWeights,
  sampleClipSnapshotAtTime,
} from '../engine/skeletalAnimation';
import { applyBrushToWorldChunks } from '../engine/worldStreaming';
import {
  compileScriptAsset,
  ScriptGameObjectProxy,
  ScriptRuntimeInstance,
} from '../engine/csharpTranspiler';
import { compileBlueprintAsset } from '../engine/blueprintRuntime';
import {
  PhysicsBodyState,
  raycastPhysicsWorld,
  stepPhysicsWorld,
} from '../engine/physics';

export interface VirtualTouchInputState {
  moveX: number;
  moveY: number;
  jump: boolean;
  sprint: boolean;
}

interface EngineViewportProps {
  sceneData: SceneData;
  materials: MaterialAsset[];
  scripts: ScriptAsset[];
  blueprints?: BlueprintAsset[];
  animations?: AnimationClipAsset[];
  models: ModelAsset[];
  textures: TextureAsset[];
  dimension: DimensionMode;
  projectSettings: ProjectSettings;
  viewMode: 'viewport' | 'game';
  selectedId: string | null;
  isPlaying: boolean;
  isPaused: boolean;
  toolMode: TransformToolMode;
  terrainBrush: TerrainBrushMode;
  brushRadius: number;
  brushStrength: number;
  focusTrigger: number;
  showColliders?: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualTouchInputState>;
  hidePlayControlsBanner?: boolean;
  onSelectObject: (id: string | null) => void;
  onUpdateTransform: (
    id: string,
    transform: GameObject['transform']
  ) => void;
  onSculptTerrain: (terrainObjId: string, heightDeltas: number[]) => void;
  onSculptWorldChunks?: (
    terrainObjId: string,
    chunks: Record<string, number[]>
  ) => void;
  onChangeToolMode: (mode: TransformToolMode) => void;
  onChangeTerrainBrush: (brush: TerrainBrushMode) => void;
  onLog: (entry: Omit<ConsoleLogEntry, 'id' | 'timestamp'>) => void;
  onMetrics: (metrics: EngineViewportMetrics) => void;
  /** Splits an imported model into editable per-sub-mesh child nodes (Godot "Make Local"). */
  onMakeLocalObject?: (id: string) => void;
  onDuplicateObject?: (id: string) => void;
  onDeleteObject?: (id: string) => void;
}

interface AxisScreenCoords {
  x: { x: number; y: number; z: number };
  y: { x: number; y: number; z: number };
  z: { x: number; y: number; z: number };
}

interface PlayCanvasEngineHandle {
  app: pc.Application;
  editorCamEntity: pc.Entity;
  sceneRoot: pc.Entity;
  entityMap: Map<string, pc.Entity>;
  syncScene: () => void;
  syncGizmo: () => void;
  syncCameraMode: (dim: DimensionMode) => void;
  syncActiveCamera: () => void;
  focusObject: (id: string) => void;
  frameSceneBounds: () => void;
  snapAxis: (axis: 'x' | 'y' | 'z') => void;
  startPlay: () => void;
  stopPlay: () => void;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function deepCloneObjects(objs: GameObject[]): GameObject[] {
  return JSON.parse(JSON.stringify(objs)) as GameObject[];
}

function applySnapshotToPlayCanvasEntity(
  obj: GameObject,
  entity: pc.Entity,
  boneMap: Map<string, pc.Entity> | undefined,
  snap: ClipSampleSnapshot
): void {
  if (snap.position) {
    obj.transform.position = { ...snap.position };
    entity.setLocalPosition(snap.position.x, snap.position.y, snap.position.z);
  }
  if (snap.rotation) {
    obj.transform.rotation = { ...snap.rotation };
    entity.setLocalEulerAngles(snap.rotation.x, snap.rotation.y, snap.rotation.z);
  }
  if (snap.scale) {
    obj.transform.scale = { ...snap.scale };
    entity.setLocalScale(snap.scale.x, snap.scale.y, snap.scale.z);
  }
  if (snap.bonePoses && boneMap) {
    for (const [boneName, pose] of Object.entries(snap.bonePoses)) {
      const boneEnt = boneMap.get(boneName);
      if (!boneEnt) continue;
      boneEnt.setLocalEulerAngles(
        pose.rotation.x,
        pose.rotation.y,
        pose.rotation.z
      );
      if (pose.position) {
        boneEnt.setLocalPosition(
          pose.position.x,
          pose.position.y,
          pose.position.z
        );
      }
    }
  }
  if (snap.properties) {
    for (const [propPath, val] of Object.entries(snap.properties)) {
      if (propPath.includes('light.intensity') && entity.light && typeof val === 'number') {
        entity.light.intensity = Math.max(0, val);
      } else if (propPath.includes('active') && typeof val === 'boolean') {
        obj.active = val;
        entity.enabled = val;
      }
    }
  }
}

export const EngineViewport: React.FC<EngineViewportProps> = ({
  sceneData,
  materials,
  scripts,
  blueprints = [],
  animations = [],
  models,
  textures,
  dimension,
  projectSettings,
  viewMode,
  selectedId,
  isPlaying,
  isPaused,
  toolMode,
  terrainBrush,
  brushRadius,
  brushStrength,
  focusTrigger,
  showColliders = false,
  virtualInputRef,
  hidePlayControlsBanner = false,
  onSelectObject,
  onUpdateTransform,
  onSculptTerrain,
  onSculptWorldChunks,
  onChangeToolMode,
  onChangeTerrainBrush,
  onLog,
  onMetrics,
  onMakeLocalObject,
  onDuplicateObject,
  onDeleteObject,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PlayCanvasEngineHandle | null>(null);
  const wasPlayingRef = useRef<boolean>(false);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    objectId: string;
  } | null>(null);

  useEffect(() => {
    if (isPlaying || viewMode !== 'viewport') setContextMenu(null);
  }, [isPlaying, viewMode]);

  const [gpuError, setGpuError] = useState<string | null>(null);
  const [hudStats, setHudStats] = useState({
    fps: 60,
    drawCalls: 0,
    backend: 'PlayCanvas',
    activeChunks: 0,
    lodSummary: '',
  });
  const [axisCoords, setAxisCoords] = useState<AxisScreenCoords>({
    x: { x: 24, y: 0, z: 0 },
    y: { x: 0, y: -24, z: 0 },
    z: { x: -12, y: 12, z: 1 },
  });

  // Stable refs for live access inside PlayCanvas app.on('update') loop
  const propsRef = useRef({
    sceneData,
    materials,
    scripts,
    blueprints,
    animations,
    models,
    textures,
    dimension,
    projectSettings,
    viewMode,
    selectedId,
    isPlaying,
    isPaused,
    toolMode,
    terrainBrush,
    brushRadius,
    brushStrength,
    showColliders,
    virtualInputRef,
    onSelectObject,
    onUpdateTransform,
    onSculptTerrain,
    onSculptWorldChunks,
    onChangeToolMode,
    onLog,
    onMetrics,
  });
  propsRef.current = {
    sceneData,
    materials,
    scripts,
    blueprints,
    animations,
    models,
    textures,
    dimension,
    projectSettings,
    viewMode,
    selectedId,
    isPlaying,
    isPaused,
    toolMode,
    terrainBrush,
    brushRadius,
    brushStrength,
    showColliders,
    virtualInputRef,
    onSelectObject,
    onUpdateTransform,
    onSculptTerrain,
    onSculptWorldChunks,
    onChangeToolMode,
    onLog,
    onMetrics,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let cleanupFn: (() => void) | null = null;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.style.outline = 'none';
    canvas.tabIndex = 0;
    container.innerHTML = '';
    container.appendChild(canvas);

    async function bootPlayCanvas() {
      const p0 = propsRef.current;
      let device: pc.GraphicsDevice;
      try {
        device = await pc.createGraphicsDevice(canvas, {
          deviceTypes: [pc.DEVICETYPE_WEBGPU, pc.DEVICETYPE_WEBGL2],
          antialias: p0.projectSettings.antialias !== false,
          alpha: false,
          depth: true,
          stencil: true,
          powerPreference: 'high-performance',
        });
      } catch (err) {
        if (!disposed) {
          setGpuError(
            `Falha ao inicializar PlayCanvas (WebGPU/WebGL 2): ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
        return;
      }

      if (disposed) {
        device.destroy();
        return;
      }

      const app = new pc.Application(canvas, {
        graphicsDevice: device,
        mouse: new pc.Mouse(canvas),
        touch: new pc.TouchDevice(canvas),
        keyboard: new pc.Keyboard(window),
      });

      const dpr = Math.min(
        window.devicePixelRatio || 1,
        p0.projectSettings.pixelRatio || 1.5
      );
      device.maxPixelRatio = dpr;
      app.setCanvasFillMode(pc.FILLMODE_NONE);
      app.setCanvasResolution(pc.RESOLUTION_AUTO);

      const resizeToContainer = () => {
        if (disposed || !container) return;
        const rect = container.getBoundingClientRect();
        const w = Math.max(1, Math.floor(rect.width));
        const h = Math.max(1, Math.floor(rect.height));
        const nextDpr = Math.min(
          window.devicePixelRatio || 1,
          propsRef.current.projectSettings.pixelRatio || 1.5
        );
        device.maxPixelRatio = nextDpr;
        canvas.width = Math.max(1, Math.floor(w * nextDpr));
        canvas.height = Math.max(1, Math.floor(h * nextDpr));
        app.resizeCanvas(w, h);
      };
      resizeToContainer();

      const isWebGpu = Boolean((device as unknown as { isWebGPU?: boolean }).isWebGPU);
      let gpuRendererName = isWebGpu ? 'WebGPU Hardware' : 'WebGL 2';
      try {
        if (!isWebGpu && 'gl' in device) {
          const gl = (device as unknown as { gl?: WebGL2RenderingContext }).gl;
          const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
          if (dbg && gl) {
            const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
            if (typeof raw === 'string' && raw.trim()) {
              gpuRendererName = raw.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 48);
            }
          }
        }
      } catch {
        // Ignore privacy-masked renderer info
      }
      const backendShort = isWebGpu ? 'PlayCanvas · WebGPU' : 'PlayCanvas · WebGL 2';

      // Create official Gizmo overlay layer
      const gizmoLayer = pc.Gizmo.createLayer(app);

      // Editor Camera Entity (shared across 3D perspective & 2D orthographic modes)
      const editorCamEntity = new pc.Entity('__PixelEditorCamera__');
      editorCamEntity.addComponent('camera', {
        clearColor: hexToPcColor('#d4e4f3'),
        projection:
          p0.dimension === '2D'
            ? pc.PROJECTION_ORTHOGRAPHIC
            : pc.PROJECTION_PERSPECTIVE,
        fov: 52,
        orthoHeight: 7.5,
        nearClip: 0.1,
        farClip: 1200,
        toneMapping: resolvePlayCanvasToneMapping(p0.projectSettings.toneMapping),
        layers: [
          pc.LAYERID_WORLD,
          pc.LAYERID_SKYBOX,
          pc.LAYERID_DEPTH,
          pc.LAYERID_IMMEDIATE,
          gizmoLayer.id,
        ],
      });
      app.root.addChild(editorCamEntity);

      // Default daylight sun & sky bounce fill lights (auto-disabled if user adds directional light)
      const defaultSun = new pc.Entity('__PixelDefaultSun__');
      defaultSun.addComponent('light', {
        type: 'directional',
        color: hexToPcColor('#fff8ec'),
        intensity: 1.65,
        castShadows: true,
        shadowResolution: p0.projectSettings.shadowMapSize || 1024,
        shadowDistance: 70,
        shadowBias: 0.25,
        normalOffsetBias: 0.05,
        shadowType: pc.SHADOW_PCF3_32F,
        shadowUpdateMode: pc.SHADOWUPDATE_REALTIME,
      });
      app.root.addChild(defaultSun);

      const fillLight = new pc.Entity('__PixelSkyFill__');
      fillLight.addComponent('light', {
        type: 'directional',
        color: hexToPcColor('#a8c9f0'),
        intensity: 0.52,
        castShadows: false,
      });
      app.root.addChild(fillLight);

      // Infinite light gray shadow-receiving editor floor
      const { entity: floorEntity, material: floorMat } = createInfiniteFloorEntity(app);

      // Scene Graph Root for all user GameObjects
      const sceneRoot = new pc.Entity('__PixelSceneRoot__');
      app.root.addChild(sceneRoot);

      // Official PlayCanvas Transform Gizmos (strictly detached unless an object is selected!)
      const editorCam = editorCamEntity.camera!;
      const translateGizmo = new pc.TranslateGizmo(editorCam, gizmoLayer);
      const rotateGizmo = new pc.RotateGizmo(editorCam, gizmoLayer);
      const scaleGizmo = new pc.ScaleGizmo(editorCam, gizmoLayer);
      const allGizmos: pc.TransformGizmo[] = [translateGizmo, rotateGizmo, scaleGizmo];

      for (const g of allGizmos) {
        g.size = 1.1;
        g.coordSpace = 'world';
        // Only primary (left/touch) button may grab gizmo arrows; middle/right always orbit/pan freely
        g.mouseButtons[0] = true;
        g.mouseButtons[1] = false;
        g.mouseButtons[2] = false;
        g.detach();
      }
      scaleGizmo.coordSpace = 'local';

      let gizmoDragging = false;
      let gizmoPointerDown = false;
      let gizmoLastEndTime = 0;

      const commitGizmoTransform = () => {
        const sid = propsRef.current.selectedId;
        if (!sid) return;
        const ent = entityMap.get(sid);
        if (!ent || !ent.parent) return;
        const lp = ent.getLocalPosition();
        const lr = ent.getLocalEulerAngles();
        const ls = ent.getLocalScale();
        const is2D = propsRef.current.dimension === '2D';
        propsRef.current.onUpdateTransform(sid, {
          position: {
            x: round3(lp.x),
            y: round3(lp.y),
            z: is2D ? 0 : round3(lp.z),
          },
          rotation: {
            x: is2D ? 0 : round3(lr.x),
            y: is2D ? 0 : round3(lr.y),
            z: round3(lr.z),
          },
          scale: {
            x: Math.max(0.01, round3(ls.x)),
            y: Math.max(0.01, round3(ls.y)),
            z: Math.max(0.01, round3(ls.z)),
          },
        });
      };

      for (const g of allGizmos) {
        // PlayCanvas fires pointer:down for EVERY canvas press while attached — meshInstance is only defined when hitting an arrow handle!
        g.on('pointer:down', (_x: number, _y: number, meshInstance?: pc.MeshInstance) => {
          if (meshInstance) {
            gizmoPointerDown = true;
          }
        });
        g.on('pointer:up', () => {
          gizmoPointerDown = false;
        });
        g.on('transform:start', () => {
          gizmoDragging = true;
          gizmoPointerDown = true;
        });
        g.on('transform:move', () => {
          gizmoDragging = true;
          if (propsRef.current.dimension === '2D') {
            const sid = propsRef.current.selectedId;
            const ent = sid ? entityMap.get(sid) : undefined;
            if (ent) {
              const lp = ent.getLocalPosition();
              if (Math.abs(lp.z) > 1e-4) ent.setLocalPosition(lp.x, lp.y, 0);
            }
          }
        });
        g.on('transform:end', () => {
          gizmoDragging = false;
          gizmoPointerDown = false;
          gizmoLastEndTime = performance.now();
          commitGizmoTransform();
        });
      }

      // Orbit / Pan / Zoom Editor Camera State
      const orbit = {
        target: new pc.Vec3(0, 0.8, 0),
        yaw: 38, // degrees
        pitch: 24, // degrees
        distance: 10.5,
        orthoHeight: 7.5,
      };

      const applyOrbitCamera = () => {
        const is2D = propsRef.current.dimension === '2D';
        if (is2D) {
          editorCamEntity.setPosition(orbit.target.x, orbit.target.y, 26);
          editorCamEntity.lookAt(orbit.target.x, orbit.target.y, 0);
          editorCam.orthoHeight = Math.max(1.2, Math.min(80, orbit.orthoHeight));
        } else {
          const yawRad = (orbit.yaw * Math.PI) / 180;
          const pitchRad = (orbit.pitch * Math.PI) / 180;
          const cosP = Math.cos(pitchRad);
          const cx = orbit.target.x + orbit.distance * cosP * Math.sin(yawRad);
          const cy = orbit.target.y + orbit.distance * Math.sin(pitchRad);
          const cz = orbit.target.z + orbit.distance * cosP * Math.cos(yawRad);
          editorCamEntity.setPosition(cx, cy, cz);
          editorCamEntity.lookAt(orbit.target);
        }
      };

      const syncCameraMode = (dim: DimensionMode) => {
        if (dim === '2D') {
          editorCam.projection = pc.PROJECTION_ORTHOGRAPHIC;
          orbit.target.set(0, 1.5, 0);
          orbit.orthoHeight = 7.5;
        } else {
          editorCam.projection = pc.PROJECTION_PERSPECTIVE;
          editorCam.fov = 52;
        }
        applyOrbitCamera();
      };

      syncCameraMode(p0.dimension);

      // Caches & Scene Tracking
      const skyState: PlayCanvasSkyState = {
        key: '',
        equirectTex: null,
        skyboxCubemap: null,
        lightingSource: null,
        envAtlas: null,
      };
      const texCache = new Map<string, pc.Texture>();
      const containerCache = new Map<string, Promise<pc.ContainerResource | null>>();
      const entityMap = new Map<string, pc.Entity>();
      const boneMaps = new Map<string, Map<string, pc.Entity>>();
      const animatedMats: AnimatedPcMaterialHandle[] = [];
      const animatedWaters: AnimatedWaterHandle[] = [];
      const animatedVegs: AnimatedVegetationHandle[] = [];
      const terrainMeshes = new Map<string, { mesh: pc.Mesh; deltas: number[]; terrainObj: GameObject }>();
      let worldStreamer: PlayCanvasWorldStreamer | null = null;
      let worldStreamerObjId: string | null = null;
      let worldChunkDraft: Record<string, number[]> | null = null;
      let sceneBuildGeneration = 0;

      // Play Mode Runtime State
      let runtimeObjects: GameObject[] = [];
      let runtimeBaseTransforms = new Map<string, GameObject['transform']>();
      let runtimeVelocities = new Map<string, PhysicsBodyState>();
      let runtimeScripts = new Map<string, ScriptRuntimeInstance[]>();
      let runtimeAnimTimes = new Map<string, number>();
      let runtimeActiveClipOverride = new Map<string, string | null>();
      let runtimeElapsed = 0;
      const prevCollisionKeys = new Set<string>();

      // Input state (keyboard + pressed-this-frame)
      const keysDown = new Set<string>();
      const keysPressedThisFrame = new Set<string>();

      const normalizeKey = (code: string) => code.toLowerCase();

      const syncGizmo = () => {
        const p = propsRef.current;
        for (const g of allGizmos) g.detach();
        gizmoDragging = false;
        gizmoPointerDown = false;

        // STRICT RULE: Gizmo arrows NEVER appear when no object is selected, during Play, in Game view, or sculpting terrain
        if (
          !p.selectedId ||
          p.isPlaying ||
          p.viewMode !== 'viewport' ||
          p.toolMode === 'terrain'
        ) {
          return;
        }

        const target = entityMap.get(p.selectedId);
        if (!target || !target.parent || !target.enabled) return;

        if (p.toolMode === 'translate') {
          translateGizmo.attach([target]);
        } else if (p.toolMode === 'rotate') {
          rotateGizmo.attach([target]);
        } else if (p.toolMode === 'scale') {
          scaleGizmo.attach([target]);
        }
      };

      const syncActiveCamera = () => {
        const p = propsRef.current;
        const objs = p.isPlaying ? runtimeObjects : p.sceneData.objects;
        const wantGameCam = p.viewMode === 'game' || p.isPlaying;

        let activeGameCam: pc.CameraComponent | null = null;
        for (const obj of objs) {
          const ent = entityMap.get(obj.id);
          if (!ent?.camera) continue;
          ent.camera.enabled = false;
          if (wantGameCam && obj.active && obj.camera) {
            if (obj.camera.isMain || !activeGameCam) {
              activeGameCam = ent.camera;
            }
          }
        }

        if (wantGameCam && activeGameCam) {
          activeGameCam.toneMapping = resolvePlayCanvasToneMapping(
            p.projectSettings.toneMapping
          );
          activeGameCam.enabled = true;
          editorCam.enabled = false;
        } else {
          editorCam.toneMapping = resolvePlayCanvasToneMapping(
            p.projectSettings.toneMapping
          );
          editorCam.enabled = true;
        }
      };

      const clearSceneEntities = () => {
        for (const g of allGizmos) g.detach();
        worldStreamer?.dispose();
        worldStreamer = null;
        worldStreamerObjId = null;
        worldChunkDraft = null;
        terrainMeshes.clear();
        animatedMats.length = 0;
        animatedWaters.length = 0;
        animatedVegs.length = 0;
        boneMaps.clear();
        entityMap.clear();
        while (sceneRoot.children.length > 0) {
          const child = sceneRoot.children[0];
          child.destroy();
        }
      };

      const syncScene = () => {
        if (disposed) return;
        sceneBuildGeneration++;
        const gen = sceneBuildGeneration;
        const isStale = () => disposed || gen !== sceneBuildGeneration;

        const p = propsRef.current;
        const objs = p.isPlaying ? runtimeObjects : p.sceneData.objects;
        const env = p.sceneData.environment;
        const settings = p.projectSettings;

        clearSceneEntities();

        const hasUserDirLight = objs.some(
          (o) => o.active && o.light && o.light.kind === 'directional'
        );
        const hasTerrain = objs.some((o) => o.active && o.terrain);
        floorEntity.enabled = p.dimension === '3D' && !hasTerrain;

        applyPlayCanvasEnvironment(
          app,
          env,
          skyState,
          defaultSun,
          fillLight,
          hasUserDirLight,
          floorMat
        );

        const palClear = hexToPcColor(
          env.skyPreset === 'night'
            ? '#162540'
            : env.skyPreset === 'sunset'
              ? '#e4b292'
              : '#d4e4f3'
        );
        editorCam.clearColor = palClear;
        editorCam.toneMapping = resolvePlayCanvasToneMapping(settings.toneMapping);

        // Apply shadow map resolution update to default sun
        if (defaultSun.light) {
          defaultSun.light.shadowResolution = settings.shadowMapSize || 1024;
          defaultSun.light.shadowType =
            settings.renderMethod === 'compatibility'
              ? pc.SHADOW_PCF1_32F
              : settings.shadowMapSize >= 2048
                ? pc.SHADOW_PCF5_32F
                : pc.SHADOW_PCF3_32F;
        }

        // First pass: instantiate a real pc.Entity per GameObject
        const terrainObj = objs.find((o) => o.active && o.terrain);
        for (const obj of objs) {
          const ent = new pc.Entity(obj.name);
          ent.tags.add(obj.tag || 'Untagged');
          ent.enabled = obj.active;
          ent.setLocalPosition(
            obj.transform.position.x,
            obj.transform.position.y,
            obj.transform.position.z
          );
          ent.setLocalEulerAngles(
            obj.transform.rotation.x,
            obj.transform.rotation.y,
            obj.transform.rotation.z
          );
          ent.setLocalScale(
            obj.transform.scale.x,
            obj.transform.scale.y,
            obj.transform.scale.z
          );

          if (obj.mesh) {
            const objId = obj.id;
            attachPlayCanvasMeshVisual(
              app,
              ent,
              obj,
              p.materials,
              p.textures,
              p.models,
              texCache,
              containerCache,
              animatedMats,
              boneMaps,
              isStale,
              () => {
                if (isStale() || !ent.parent) return;
                if (pendingFocusId === objId) {
                  pendingFocusId = null;
                  focusObject(objId);
                }
                if (propsRef.current.selectedId === objId) {
                  syncGizmo();
                }
              }
            );
          }

          if (obj.terrain) {
            const tMatAsset = obj.mesh?.materialId
              ? p.materials.find((m) => m.id === obj.mesh!.materialId)
              : undefined;
            const tMat = buildTerrainMaterial(tMatAsset);
            if (obj.terrain.worldPartition?.enabled) {
              worldStreamer = new PlayCanvasWorldStreamer(
                device,
                ent,
                obj.terrain,
                obj.transform.position.y,
                tMat
              );
              worldStreamerObjId = obj.id;
              worldChunkDraft = {};
              for (const [k, arr] of Object.entries(obj.terrain.worldPartition.chunks || {})) {
                worldChunkDraft[k] = [...arr];
              }
              const camP = editorCamEntity.getPosition();
              worldStreamer.update(camP.x, camP.z);
            } else {
              const tMesh = buildTerrainPlayCanvasMesh(device, obj.terrain);
              ent.addComponent('render', {
                meshInstances: [new pc.MeshInstance(tMesh, tMat)],
                castShadows: false,
                receiveShadows: true,
              });
              const expectedLen = (obj.terrain.segments + 1) * (obj.terrain.segments + 1);
              const deltas =
                obj.terrain.heightDeltas?.length === expectedLen
                  ? [...obj.terrain.heightDeltas]
                  : new Array<number>(expectedLen).fill(0);
              terrainMeshes.set(obj.id, { mesh: tMesh, deltas, terrainObj: obj });
            }
          }

          if (obj.water) {
            animatedWaters.push(buildWaterPlayCanvasEntity(device, ent, obj.water));
          }

          if (obj.vegetation) {
            animatedVegs.push(
              buildVegetationPlayCanvasEntity(device, ent, obj.vegetation, terrainObj)
            );
          }

          if (obj.light) {
            attachPlayCanvasLight(ent, obj, env, settings);
            if (obj.light.kind === 'hemisphere' && obj.active) {
              const hc = hexToPcColor(obj.light.color);
              app.scene.ambientLight.set(
                Math.min(1.2, app.scene.ambientLight.r + hc.r * obj.light.intensity * 0.25),
                Math.min(1.2, app.scene.ambientLight.g + hc.g * obj.light.intensity * 0.25),
                Math.min(1.2, app.scene.ambientLight.b + hc.b * obj.light.intensity * 0.25)
              );
            }
          }

          if (obj.camera) {
            attachPlayCanvasCamera(ent, obj, env, settings);
          }

          // Apply static bone poses from SkeletonRig in edit mode
          if (obj.skeletonRig?.bonePoses) {
            const bMap = boneMaps.get(obj.id);
            if (bMap) {
              for (const [bName, pose] of Object.entries(obj.skeletonRig.bonePoses)) {
                const bEnt = bMap.get(bName);
                if (!bEnt) continue;
                bEnt.setLocalEulerAngles(
                  pose.rotation.x,
                  pose.rotation.y,
                  pose.rotation.z
                );
                if (pose.position) {
                  bEnt.setLocalPosition(
                    pose.position.x,
                    pose.position.y,
                    pose.position.z
                  );
                }
              }
            }
          }

          entityMap.set(obj.id, ent);
        }

        // Second pass: wire real PlayCanvas parent-child hierarchy with cycle guard
        const objById = new Map(objs.map((o) => [o.id, o]));
        const hasCycle = (id: string, targetParentId: string): boolean => {
          let curr: string | null = targetParentId;
          const seen = new Set<string>([id]);
          while (curr) {
            if (seen.has(curr)) return true;
            seen.add(curr);
            curr = objById.get(curr)?.parentId ?? null;
          }
          return false;
        };

        for (const obj of objs) {
          const ent = entityMap.get(obj.id);
          if (!ent) continue;
          if (
            obj.parentId &&
            entityMap.has(obj.parentId) &&
            !hasCycle(obj.id, obj.parentId)
          ) {
            entityMap.get(obj.parentId)!.addChild(ent);
          } else {
            sceneRoot.addChild(ent);
          }
        }

        syncActiveCamera();
        syncGizmo();
      };

      // Helper: create live ScriptGameObjectProxy bound to runtime GameObject & PlayCanvas Entity
      const makeProxy = (obj: GameObject): ScriptGameObjectProxy => {
        const ensureVel = () => {
          let v = runtimeVelocities.get(obj.id);
          if (!v) {
            v = { vx: 0, vy: 0, vz: 0, avx: 0, avy: 0, avz: 0, grounded: false };
            runtimeVelocities.set(obj.id, v);
          }
          return v;
        };
        return {
          id: obj.id,
          name: obj.name,
          tag: obj.tag,
          get active() {
            return obj.active;
          },
          set active(val: boolean) {
            obj.active = Boolean(val);
            const ent = entityMap.get(obj.id);
            if (ent) ent.enabled = obj.active;
          },
          transform: {
            position: obj.transform.position,
            rotation: obj.transform.rotation,
            scale: obj.transform.scale,
            Translate: (dx: number, dy: number, dz: number) => {
              obj.transform.position.x += dx;
              obj.transform.position.y += dy;
              if (propsRef.current.dimension === '3D') {
                obj.transform.position.z += dz;
              }
            },
            Rotate: (dx: number, dy: number, dz: number) => {
              obj.transform.rotation.x += dx;
              obj.transform.rotation.y += dy;
              obj.transform.rotation.z += dz;
            },
          },
          rigidbody: {
            get velocity() {
              const v = ensureVel();
              return {
                get x() {
                  return v.vx;
                },
                set x(n: number) {
                  v.vx = n;
                },
                get y() {
                  return v.vy;
                },
                set y(n: number) {
                  v.vy = n;
                },
                get z() {
                  return v.vz;
                },
                set z(n: number) {
                  v.vz = n;
                },
              };
            },
            AddForce: (fx: number, fy: number, fz: number) => {
              const v = ensureVel();
              const mass = Math.max(0.1, obj.rigidbody?.mass ?? 1);
              v.vx += fx / mass;
              v.vy += fy / mass;
              if (propsRef.current.dimension === '3D') {
                v.vz += fz / mass;
              }
            },
          },
          skeleton: {
            Play: (clipName: string) => {
              const found = propsRef.current.animations.find(
                (c) =>
                  c.name.toLowerCase() === clipName.toLowerCase() ||
                  c.id === clipName
              );
              if (found) runtimeActiveClipOverride.set(obj.id, found.id);
            },
            Stop: () => {
              runtimeActiveClipOverride.set(obj.id, null);
            },
          },
        };
      };

      const startPlay = () => {
        const p = propsRef.current;
        for (const g of allGizmos) g.detach();

        runtimeObjects = deepCloneObjects(p.sceneData.objects);
        runtimeBaseTransforms.clear();
        runtimeVelocities.clear();
        runtimeScripts.clear();
        runtimeAnimTimes.clear();
        runtimeActiveClipOverride.clear();
        prevCollisionKeys.clear();
        runtimeElapsed = 0;

        for (const obj of runtimeObjects) {
          runtimeBaseTransforms.set(obj.id, {
            position: { ...obj.transform.position },
            rotation: { ...obj.transform.rotation },
            scale: { ...obj.transform.scale },
          });
          if (obj.rigidbody) {
            runtimeVelocities.set(obj.id, {
              vx: 0,
              vy: 0,
              vz: 0,
              avx: 0,
              avy: 0,
              avz: 0,
              grounded: false,
            });
          }
        }

        // Rebuild scene graph bound to runtime clones
        syncScene();

        const api = {
          input: {
            GetKey: (code: string) => {
              const c = normalizeKey(code);
              if (keysDown.has(c)) return true;
              const vi = propsRef.current.virtualInputRef?.current;
              if (vi) {
                if ((c === 'space' || c === ' ') && vi.jump) return true;
                if ((c === 'shiftleft' || c === 'shift') && vi.sprint) return true;
              }
              return false;
            },
            GetKeyDown: (code: string) => keysPressedThisFrame.has(normalizeKey(code)),
            GetAxis: (axis: string) => {
              const a = axis.toLowerCase();
              const bind = propsRef.current.projectSettings.input;
              const vi = propsRef.current.virtualInputRef?.current;
              let val = 0;
              if (a === 'horizontal' || a === 'x') {
                if (keysDown.has(normalizeKey(bind.moveRight)) || keysDown.has('arrowright') || keysDown.has('keyd')) val += 1;
                if (keysDown.has(normalizeKey(bind.moveLeft)) || keysDown.has('arrowleft') || keysDown.has('keya')) val -= 1;
                if (vi && Math.abs(vi.moveX) > 0.05) val = Math.max(-1, Math.min(1, val + vi.moveX));
              } else if (a === 'vertical' || a === 'y' || a === 'z') {
                if (keysDown.has(normalizeKey(bind.moveForward)) || keysDown.has('arrowup') || keysDown.has('keyw')) val += 1;
                if (keysDown.has(normalizeKey(bind.moveBackward)) || keysDown.has('arrowdown') || keysDown.has('keys')) val -= 1;
                if (vi && Math.abs(vi.moveY) > 0.05) val = Math.max(-1, Math.min(1, val + vi.moveY));
              }
              return val;
            },
          },
          debug: {
            log: (msg: unknown) =>
              propsRef.current.onLog({
                level: 'info',
                message: String(msg),
                source: 'Runtime',
              }),
            warn: (msg: unknown) =>
              propsRef.current.onLog({
                level: 'warn',
                message: String(msg),
                source: 'Runtime',
              }),
            error: (msg: unknown) =>
              propsRef.current.onLog({
                level: 'error',
                message: String(msg),
                source: 'Runtime',
              }),
          },
          physics: {
            Raycast: (
              ox: number,
              oy: number,
              oz: number,
              dx: number,
              dy: number,
              dz: number,
              maxDist = 200
            ) =>
              raycastPhysicsWorld(
                runtimeObjects,
                { x: ox, y: oy, z: oz },
                { x: dx, y: dy, z: dz },
                maxDist
              ),
          },
          time: {
            get deltaTime() {
              return Math.min(0.05, lastFrameDt || 0.016);
            },
            get elapsed() {
              return runtimeElapsed;
            },
          },
          findByName: (name: string) => {
            const target = runtimeObjects.find(
              (o) => o.name.toLowerCase() === name.toLowerCase()
            );
            return target ? makeProxy(target) : null;
          },
        };

        // Compile scripts & visual blueprints for active entities
        for (const obj of runtimeObjects) {
          if (!obj.active) continue;
          const instances: ScriptRuntimeInstance[] = [];

          if (obj.script?.enabled && obj.script.scriptId) {
            const sAsset = p.scripts.find((s) => s.id === obj.script!.scriptId);
            if (sAsset) {
              const res = compileScriptAsset(sAsset, api);
              if (res.error) {
                p.onLog({
                  level: 'error',
                  message: `Erro ao compilar ${sAsset.name}: ${res.error}`,
                  source: sAsset.name,
                });
              } else if (res.instance) {
                instances.push(res.instance);
              }
            }
          }

          if (obj.blueprint?.enabled && obj.blueprint.blueprintId) {
            const bpAsset = p.blueprints.find(
              (b) => b.id === obj.blueprint!.blueprintId
            );
            if (bpAsset) {
              const bpRes = compileBlueprintAsset(bpAsset, api);
              if (bpRes.error) {
                p.onLog({
                  level: 'error',
                  message: `Erro no Blueprint ${bpAsset.name}: ${bpRes.error}`,
                  source: bpAsset.name,
                });
              } else if (bpRes.instance) {
                instances.push(bpRes.instance);
              }
            }
          }

          if (instances.length > 0) {
            runtimeScripts.set(obj.id, instances);
            const proxy = makeProxy(obj);
            for (const inst of instances) {
              try {
                inst.onStart?.(proxy);
              } catch (err) {
                p.onLog({
                  level: 'error',
                  message: `Start() em ${obj.name}: ${err instanceof Error ? err.message : String(err)}`,
                  source: 'Runtime',
                });
              }
            }
          }
        }

        syncActiveCamera();
      };

      const stopPlay = () => {
        runtimeObjects = [];
        runtimeScripts.clear();
        runtimeVelocities.clear();
        runtimeBaseTransforms.clear();
        runtimeAnimTimes.clear();
        runtimeActiveClipOverride.clear();
        prevCollisionKeys.clear();
        syncScene();
      };

      let pendingFocusId: string | null = null;

      const focusObject = (id: string) => {
        const ent = entityMap.get(id);
        if (!ent || !ent.parent) {
          pendingFocusId = id;
          return;
        }
        ent.syncHierarchy();
        const renders = ent.findComponents('render') as pc.RenderComponent[];
        const box = new pc.BoundingBox();
        let hasBox = false;
        for (const rc of renders) {
          for (const mi of rc.meshInstances) {
            if (!hasBox) {
              box.copy(mi.aabb);
              hasBox = true;
            } else {
              box.add(mi.aabb);
            }
          }
        }
        if (hasBox) {
          pendingFocusId = null;
          orbit.target.copy(box.center);
          const radius = Math.max(0.8, box.halfExtents.length());
          orbit.distance = Math.max(3.2, Math.min(80, radius * 2.8));
          orbit.orthoHeight = Math.max(2.5, radius * 2.1);
        } else {
          // If this is an imported_model still loading asynchronously, re-focus once mounted
          const metaObj = propsRef.current.sceneData.objects.find((o) => o.id === id);
          if (metaObj?.mesh?.geometry === 'imported_model') {
            pendingFocusId = id;
          }
          orbit.target.copy(ent.getPosition());
          orbit.distance = 6.5;
        }
        applyOrbitCamera();
      };

      const frameSceneBounds = () => {
        const p = propsRef.current;
        const objs = p.sceneData.objects;
        if (objs.length === 0) return;

        const box = new pc.BoundingBox();
        const tmpBox = new pc.BoundingBox();
        const fallbackExt = new pc.Vec3(0.75, 0.75, 0.75);
        let hasBox = false;
        let visualCount = 0;
        let hasImportedModel = false;

        for (const obj of objs) {
          if (!obj.active) continue;
          if (obj.mesh?.geometry === 'imported_model') hasImportedModel = true;
          const isGroundTag = obj.tag === 'Ground' || /^ground$|^floor$|^ch[aã]o$/i.test(obj.name.trim());
          const sx = Math.abs(obj.transform.scale.x ?? 1);
          const sy = Math.abs(obj.transform.scale.y ?? 1);
          const sz = Math.abs(obj.transform.scale.z ?? 1);
          if (isGroundTag && Math.max(sx, sz) >= 20 && sy <= 2) continue;

          const ent = entityMap.get(obj.id);
          if (!ent || !ent.parent) continue;

          const renders = ent.findComponents('render') as pc.RenderComponent[];
          let addedRender = false;
          for (const rc of renders) {
            for (const mi of rc.meshInstances) {
              const aabb = mi.aabb;
              const hx = aabb.halfExtents.x;
              const hy = aabb.halfExtents.y;
              const hz = aabb.halfExtents.z;
              if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) continue;
              if (!Number.isFinite(aabb.center.x) || !Number.isFinite(aabb.center.y) || !Number.isFinite(aabb.center.z)) continue;
              // Skip huge flat background planes so framing focuses on actual level geometry
              if (Math.max(hx, hz) > 60 && hy < 2) continue;
              if (!hasBox) {
                box.copy(aabb);
                hasBox = true;
              } else {
                box.add(aabb);
              }
              addedRender = true;
            }
          }

          if (addedRender) {
            visualCount += 1;
          } else if (obj.mesh) {
            // Async GLB/FBX may still be mounting — include its world position
            const wp = ent.getPosition();
            if (Number.isFinite(wp.x) && Number.isFinite(wp.y) && Number.isFinite(wp.z)) {
              tmpBox.center.copy(wp);
              tmpBox.halfExtents.copy(fallbackExt);
              if (!hasBox) {
                box.copy(tmpBox);
                hasBox = true;
              } else {
                box.add(tmpBox);
              }
              visualCount += 1;
            }
          }
        }

        if (!hasBox) return;
        const radius = Math.max(1.2, box.halfExtents.length());
        if (!Number.isFinite(radius)) return;
        const distFromOrigin = box.center.length();
        const is2D = p.dimension === '2D';
        const shouldReframe =
          distFromOrigin > 3.5 ||
          radius > 7 ||
          hasImportedModel ||
          visualCount >= 4 ||
          (is2D && (distFromOrigin > 1.5 || radius > 5));

        if (!shouldReframe) return;

        orbit.target.set(box.center.x, box.center.y, is2D ? 0 : box.center.z);
        orbit.distance = Math.max(6, Math.min(180, radius * 2.4));
        orbit.orthoHeight = Math.max(4, Math.min(60, radius * 1.45));
        applyOrbitCamera();
      };

      const snapAxis = (axis: 'x' | 'y' | 'z') => {
        if (propsRef.current.dimension === '2D') return;
        if (axis === 'x') {
          orbit.yaw = 90;
          orbit.pitch = 2;
        } else if (axis === 'y') {
          orbit.yaw = 0;
          orbit.pitch = 88;
        } else {
          orbit.yaw = 0;
          orbit.pitch = 2;
        }
        applyOrbitCamera();
      };

      // Terrain brush sculpting helper
      let sculpting = false;
      let sculptDirtyObjId: string | null = null;
      let sculptWorldDirty = false;

      const applyTerrainBrushAt = (clientX: number, clientY: number) => {
        const p = propsRef.current;
        const tObj = p.sceneData.objects.find((o) => o.active && o.terrain);
        if (!tObj?.terrain) return;
        const rect = canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const hit = raycastTerrainHeightmap(editorCam, sx, sy, tObj);
        if (!hit) return;

        if (tObj.terrain.worldPartition?.enabled && worldStreamer && worldChunkDraft) {
          const nextChunks = applyBrushToWorldChunks(
            hit.x,
            hit.z,
            { ...tObj.terrain.worldPartition, chunks: worldChunkDraft },
            p.brushRadius,
            p.brushStrength * 0.25,
            p.terrainBrush
          );
          const modifiedKeys = Object.keys(nextChunks).filter(
            (k) => nextChunks[k] !== worldChunkDraft![k]
          );
          if (modifiedKeys.length > 0) {
            worldChunkDraft = nextChunks;
            worldStreamer.updateConfig(
              {
                ...tObj.terrain,
                worldPartition: { ...tObj.terrain.worldPartition, chunks: worldChunkDraft },
              },
              tObj.transform.position.y
            );
            worldStreamer.rebuildChunkKeys(modifiedKeys);
            sculptDirtyObjId = tObj.id;
            sculptWorldDirty = true;
          }
          return;
        }

        const entry = terrainMeshes.get(tObj.id);
        if (!entry) return;
        const { size, segments } = tObj.terrain;
        const cols = segments + 1;
        const half = size * 0.5;
        const rad = Math.max(0.5, p.brushRadius);
        const strength = p.brushStrength * 0.16;
        const deltas = entry.deltas;
        let changed = false;

        let targetFlat = 0;
        if (p.terrainBrush === 'flatten' || p.terrainBrush === 'smooth') {
          const cx = Math.max(0, Math.min(segments, Math.round(((hit.x + half) / size) * segments)));
          const cz = Math.max(0, Math.min(segments, Math.round(((hit.z + half) / size) * segments)));
          targetFlat = deltas[cz * cols + cx] || 0;
        }

        for (let z = 0; z < cols; z++) {
          const vz = (z / segments) * size - half;
          const dz = vz - hit.z;
          if (Math.abs(dz) > rad) continue;
          for (let x = 0; x < cols; x++) {
            const vx = (x / segments) * size - half;
            const dx = vx - hit.x;
            const d = Math.hypot(dx, dz);
            if (d > rad) continue;
            const falloff = Math.cos((d / rad) * Math.PI * 0.5);
            const w = falloff * falloff;
            const idx = z * cols + x;
            if (p.terrainBrush === 'raise') {
              deltas[idx] += strength * w;
            } else if (p.terrainBrush === 'lower') {
              deltas[idx] -= strength * w;
            } else if (p.terrainBrush === 'flatten') {
              deltas[idx] += (targetFlat - deltas[idx]) * Math.min(1, w * 0.35);
            } else if (p.terrainBrush === 'smooth') {
              let sum = 0;
              let cnt = 0;
              for (let oz = -1; oz <= 1; oz++) {
                for (let ox = -1; ox <= 1; ox++) {
                  const nx = x + ox;
                  const nz = z + oz;
                  if (nx >= 0 && nx < cols && nz >= 0 && nz < cols) {
                    sum += deltas[nz * cols + nx];
                    cnt++;
                  }
                }
              }
              const avg = cnt > 0 ? sum / cnt : deltas[idx];
              deltas[idx] += (avg - deltas[idx]) * Math.min(1, w * 0.45);
            }
            changed = true;
          }
        }

        if (changed) {
          buildTerrainPlayCanvasMesh(device, { ...tObj.terrain, heightDeltas: deltas }, entry.mesh);
          sculptDirtyObjId = tObj.id;
          sculptWorldDirty = false;
        }
      };

      // Pointer & Touch Controller (Mouse orbit/pan/zoom + 1/2-finger touch + ray-picking)
      const activePointers = new Map<number, { x: number; y: number }>();
      let pointerDownInfo: {
        id: number;
        button: number;
        startX: number;
        startY: number;
        lastX: number;
        lastY: number;
        moved: number;
        mode: 'orbit' | 'pan' | 'none';
      } | null = null;
      let pinchLastDist = 0;
      let pinchLastMid = { x: 0, y: 0 };
      let rmbHeld = false;
      let longPressTimer: number | null = null;

      const clearLongPress = () => {
        if (longPressTimer !== null) {
          window.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };

      const openObjectContextMenu = (clientX: number, clientY: number) => {
        if (
          propsRef.current.isPlaying ||
          propsRef.current.viewMode !== 'viewport' ||
          propsRef.current.toolMode === 'terrain'
        ) {
          return;
        }
        const rect = canvas.getBoundingClientRect();
        const hit = pickPlayCanvasEntity(
          editorCam,
          clientX - rect.left,
          clientY - rect.top,
          entityMap,
          propsRef.current.sceneData.objects,
          true
        );
        if (!hit) return;
        propsRef.current.onSelectObject(hit.id);
        setContextMenu({
          x: Math.max(4, clientX - rect.left),
          y: Math.max(4, clientY - rect.top),
          objectId: hit.id,
        });
      };

      const onPointerDown = (e: PointerEvent) => {
        clearLongPress();
        if (propsRef.current.isPlaying || propsRef.current.viewMode === 'game') return;
        // Let official PlayCanvas Gizmo capture first if user clicked a gizmo arrow
        if (gizmoDragging || gizmoPointerDown) return;

        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          pinchLastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          pinchLastMid = {
            x: (pts[0].x + pts[1].x) * 0.5,
            y: (pts[0].y + pts[1].y) * 0.5,
          };
          if (pointerDownInfo) pointerDownInfo.moved = 999;
          return;
        }

        if (
          e.button === 0 &&
          propsRef.current.toolMode === 'terrain' &&
          propsRef.current.sceneData.objects.some((o) => o.active && o.terrain)
        ) {
          sculpting = true;
          applyTerrainBrushAt(e.clientX, e.clientY);
          return;
        }

        if (e.button === 2) rmbHeld = true;

        const is2D = propsRef.current.dimension === '2D';
        const isPan =
          is2D ||
          e.button === 1 ||
          e.button === 2 ||
          (e.button === 0 && e.shiftKey);

        pointerDownInfo = {
          id: e.pointerId,
          button: e.button,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          moved: 0,
          mode: isPan ? 'pan' : 'orbit',
        };

        // Long-press (hold) on a model opens the Godot-style object context menu.
        if (e.button === 0) {
          const { clientX, clientY } = e;
          longPressTimer = window.setTimeout(() => {
            longPressTimer = null;
            if (!pointerDownInfo || pointerDownInfo.moved > 6) return;
            if (propsRef.current.toolMode === 'terrain') return;
            openObjectContextMenu(clientX, clientY);
          }, 550);
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (gizmoDragging || gizmoPointerDown) {
          if (pointerDownInfo) pointerDownInfo.moved = 999;
          return;
        }

        if (sculpting) {
          applyTerrainBrushAt(e.clientX, e.clientY);
          return;
        }

        if (activePointers.has(e.pointerId)) {
          activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }

        // Two-finger pinch zoom & pan on touch devices
        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const mid = {
            x: (pts[0].x + pts[1].x) * 0.5,
            y: (pts[0].y + pts[1].y) * 0.5,
          };
          if (pinchLastDist > 0) {
            const scale = pinchLastDist / Math.max(10, dist);
            if (propsRef.current.dimension === '2D') {
              orbit.orthoHeight = Math.max(1.2, Math.min(80, orbit.orthoHeight * scale));
            } else {
              orbit.distance = Math.max(1.2, Math.min(280, orbit.distance * scale));
            }
          }
          const dx = mid.x - pinchLastMid.x;
          const dy = mid.y - pinchLastMid.y;
          const panSpeed =
            propsRef.current.dimension === '2D'
              ? (orbit.orthoHeight * 2) / Math.max(1, canvas.clientHeight)
              : orbit.distance * 0.0018;
          orbit.target.sub(editorCamEntity.right.clone().mulScalar(dx * panSpeed));
          orbit.target.add(editorCamEntity.up.clone().mulScalar(dy * panSpeed));
          pinchLastDist = dist;
          pinchLastMid = mid;
          applyOrbitCamera();
          return;
        }

        if (!pointerDownInfo || pointerDownInfo.id !== e.pointerId) return;
        const dx = e.clientX - pointerDownInfo.lastX;
        const dy = e.clientY - pointerDownInfo.lastY;
        pointerDownInfo.lastX = e.clientX;
        pointerDownInfo.lastY = e.clientY;
        pointerDownInfo.moved += Math.hypot(dx, dy);
        if (pointerDownInfo.moved > 6) clearLongPress();

        if (pointerDownInfo.moved < 3) return;

        if (pointerDownInfo.mode === 'orbit') {
          orbit.yaw -= dx * 0.34;
          orbit.pitch = Math.max(-85, Math.min(88, orbit.pitch + dy * 0.34));
          applyOrbitCamera();
        } else if (pointerDownInfo.mode === 'pan') {
          if (e.buttons === 2 && propsRef.current.dimension === '3D' && !e.shiftKey) {
            // Right-mouse drag orbits like Godot/Unreal/PlayCanvas
            orbit.yaw -= dx * 0.34;
            orbit.pitch = Math.max(-85, Math.min(88, orbit.pitch + dy * 0.34));
          } else {
            const panSpeed =
              propsRef.current.dimension === '2D'
                ? (orbit.orthoHeight * 2) / Math.max(1, canvas.clientHeight)
                : orbit.distance * 0.0018;
            orbit.target.sub(editorCamEntity.right.clone().mulScalar(dx * panSpeed));
            orbit.target.add(editorCamEntity.up.clone().mulScalar(dy * panSpeed));
          }
          applyOrbitCamera();
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        clearLongPress();
        activePointers.delete(e.pointerId);
        if (e.button === 2) rmbHeld = false;

        if (sculpting) {
          sculpting = false;
          if (sculptDirtyObjId) {
            if (sculptWorldDirty && worldChunkDraft && propsRef.current.onSculptWorldChunks) {
              const copy: Record<string, number[]> = {};
              for (const [k, arr] of Object.entries(worldChunkDraft)) copy[k] = [...arr];
              propsRef.current.onSculptWorldChunks(sculptDirtyObjId, copy);
            } else {
              const entry = terrainMeshes.get(sculptDirtyObjId);
              if (entry) {
                propsRef.current.onSculptTerrain(sculptDirtyObjId, [...entry.deltas]);
              }
            }
          }
          sculptDirtyObjId = null;
          sculptWorldDirty = false;
          return;
        }

        const wasGizmo = gizmoDragging || gizmoPointerDown;
        const info = pointerDownInfo;
        if (info && info.id === e.pointerId) {
          pointerDownInfo = null;
          const justEndedGizmo = performance.now() - gizmoLastEndTime < 140;
          if (
            info.button === 0 &&
            info.moved < 6 &&
            !wasGizmo &&
            !justEndedGizmo &&
            !propsRef.current.isPlaying &&
            propsRef.current.viewMode === 'viewport' &&
            propsRef.current.toolMode !== 'terrain'
          ) {
            const rect = canvas.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const hit = pickPlayCanvasEntity(
              editorCam,
              sx,
              sy,
              entityMap,
              propsRef.current.sceneData.objects,
              true
            );
            if (hit) {
              const hitObj = propsRef.current.sceneData.objects.find((o) => o.id === hit.id);
              const isHugeBackgroundFloor =
                hitObj &&
                hitObj.tag === 'Ground' &&
                Math.abs(hitObj.transform.scale.x) >= 18 &&
                Math.abs(hitObj.transform.scale.z) >= 18;
              // Clicking huge background ground floor deselects current object so gizmo arrows disappear cleanly
              if (isHugeBackgroundFloor) {
                propsRef.current.onSelectObject(null);
              } else {
                propsRef.current.onSelectObject(hit.id);
              }
            } else {
              // Clicked empty sky / infinite floor -> deselect & hide gizmo arrows
              propsRef.current.onSelectObject(null);
            }
          } else if (
            info.button === 2 &&
            info.moved < 6 &&
            !wasGizmo &&
            !propsRef.current.isPlaying &&
            propsRef.current.viewMode === 'viewport' &&
            propsRef.current.toolMode !== 'terrain'
          ) {
            openObjectContextMenu(e.clientX, e.clientY);
          }
        }

        // Safety reset in case pointer was released outside canvas or canceled mid-gizmo interaction
        if (activePointers.size === 0) {
          const noButtonsHeld = e.buttons === 0;
          queueMicrotask(() => {
            if (activePointers.size === 0 && noButtonsHeld) {
              gizmoPointerDown = false;
              gizmoDragging = false;
            }
          });
        }
      };

      const onWindowBlur = () => {
        clearLongPress();
        activePointers.clear();
        pointerDownInfo = null;
        rmbHeld = false;
        sculpting = false;
        gizmoPointerDown = false;
        gizmoDragging = false;
      };

      const onWheel = (e: WheelEvent) => {
        if (propsRef.current.isPlaying || propsRef.current.viewMode === 'game') return;
        e.preventDefault();
        const factor = Math.exp(e.deltaY * 0.0012);
        if (propsRef.current.dimension === '2D') {
          orbit.orthoHeight = Math.max(1.2, Math.min(80, orbit.orthoHeight * factor));
        } else {
          orbit.distance = Math.max(1.1, Math.min(280, orbit.distance * factor));
        }
        applyOrbitCamera();
      };

      const onContextMenu = (e: MouseEvent) => e.preventDefault();

      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const isTyping =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          (e.target as HTMLElement | null)?.isContentEditable;
        if (isTyping) return;

        const code = normalizeKey(e.code || e.key);
        if (!keysDown.has(code)) {
          keysPressedThisFrame.add(code);
        }
        keysDown.add(code);
        keysDown.add(normalizeKey(e.key));

        if (!propsRef.current.isPlaying && !rmbHeld) {
          if (e.key === 'Escape') {
            propsRef.current.onSelectObject(null);
          } else if (e.code === 'KeyW' && !e.ctrlKey && !e.metaKey) {
            propsRef.current.onChangeToolMode('translate');
          } else if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey) {
            propsRef.current.onChangeToolMode('rotate');
          } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
            propsRef.current.onChangeToolMode('scale');
          } else if (e.code === 'KeyF' && propsRef.current.selectedId) {
            focusObject(propsRef.current.selectedId);
          }
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        keysDown.delete(normalizeKey(e.code || e.key));
        keysDown.delete(normalizeKey(e.key));
      };

      canvas.addEventListener('pointerdown', onPointerDown);
      // Capture phase ensures orbiting across a gizmo arrow never drops pointermove/pointerup due to Gizmo.stopPropagation()
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerUp, true);
      window.addEventListener('blur', onWindowBlur);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('contextmenu', onContextMenu);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);

      const resizeObserver = new ResizeObserver(resizeToContainer);
      if (container) resizeObserver.observe(container);

      // Metrics & sky drift loop inside PlayCanvas's official app.on('update', dt)
      let elapsed = 0;
      let lastFrameDt = 0.016;
      let frameCount = 0;
      let metricAccum = 0;
      let axisAccum = 0;
      let lastChunkStats = { activeChunks: 0, lod0: 0, lod1: 0, lod2: 0 };
      const skyRotQuat = new pc.Quat();
      const invCamRot = new pc.Quat();
      const vx = new pc.Vec3();
      const vy = new pc.Vec3();
      const vz = new pc.Vec3();

      app.on('update', (rawDt: number) => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.0001, rawDt));
        lastFrameDt = dt;
        const p = propsRef.current;
        elapsed += dt;

        // Subtle live cloud drift on the skybox cubemap
        skyRotQuat.setFromEulerAngles(0, elapsed * 0.28, 0);
        app.scene.skyboxRotation = skyRotQuat;

        // Right-mouse WASD/QE free-fly camera in edit mode
        if (!p.isPlaying && rmbHeld && p.dimension === '3D') {
          const flySpeed = (keysDown.has('shiftleft') ? 22 : 9) * dt;
          if (keysDown.has('keyw')) orbit.target.add(editorCamEntity.forward.clone().mulScalar(flySpeed));
          if (keysDown.has('keys')) orbit.target.sub(editorCamEntity.forward.clone().mulScalar(flySpeed));
          if (keysDown.has('keyd')) orbit.target.add(editorCamEntity.right.clone().mulScalar(flySpeed));
          if (keysDown.has('keya')) orbit.target.sub(editorCamEntity.right.clone().mulScalar(flySpeed));
          if (keysDown.has('keye')) orbit.target.y += flySpeed;
          if (keysDown.has('keyq')) orbit.target.y -= flySpeed;
          applyOrbitCamera();
        }

        // Keep infinite floor centered under active camera
        const camPos = editorCamEntity.getPosition();
        if (floorEntity.enabled) {
          floorEntity.setPosition(
            Math.round(camPos.x / 20) * 20,
            -0.004,
            Math.round(camPos.z / 20) * 20
          );
        }

        // Update animated PBR shader presets, water waves & vegetation sway
        for (const h of animatedMats) h.update(elapsed);
        for (const w of animatedWaters) w.update(elapsed);
        for (const v of animatedVegs) v.update(elapsed);

        // Stream WorldPartition terrain chunks around active camera
        if (worldStreamer) {
          lastChunkStats = worldStreamer.update(camPos.x, camPos.z);
        } else {
          lastChunkStats = { activeChunks: 0, lod0: 0, lod1: 0, lod2: 0 };
        }

        // Execute REAL Play mode (scripts, blueprints, rigidbody physics, procedural & skeletal animations)
        if (p.isPlaying && !p.isPaused) {
          const scaledDt = dt * Math.max(0.05, Math.min(4, p.projectSettings.timeScale || 1));
          runtimeElapsed += scaledDt;

          // 1. Run Scripts & Visual Blueprints onUpdate
          for (const obj of runtimeObjects) {
            if (!obj.active) continue;
            const insts = runtimeScripts.get(obj.id);
            if (!insts?.length) continue;
            const proxy = makeProxy(obj);
            for (const inst of insts) {
              try {
                inst.onUpdate?.(proxy, scaledDt);
              } catch (err) {
                p.onLog({
                  level: 'error',
                  message: `Update() em ${obj.name}: ${err instanceof Error ? err.message : String(err)}`,
                  source: 'Runtime',
                });
              }
            }
          }

          // 2. Step fixed/substep rigidbody physics & terrain/collider resolution
          const collisions = stepPhysicsWorld(
            runtimeObjects,
            runtimeVelocities,
            scaledDt,
            p.dimension,
            p.projectSettings.gravity || { x: 0, y: -19.6, z: 0 },
            p.projectSettings.physicsSubsteps || 2
          );

          // 3. Fire collision & trigger enter callbacks
          const currCollisionKeys = new Set<string>();
          for (const pair of collisions) {
            const key = pair.aId < pair.bId ? `${pair.aId}|${pair.bId}` : `${pair.bId}|${pair.aId}`;
            currCollisionKeys.add(key);
            if (!prevCollisionKeys.has(key)) {
              const objA = runtimeObjects.find((o) => o.id === pair.aId);
              const objB = runtimeObjects.find((o) => o.id === pair.bId);
              if (objA && objB) {
                const pA = makeProxy(objA);
                const pB = makeProxy(objB);
                for (const inst of runtimeScripts.get(objA.id) || []) {
                  try {
                    if (pair.isTrigger) inst.onTriggerEnter?.(pA, pB);
                    else inst.onCollision?.(pA, pB);
                  } catch {
                    // Logged inside runtime error guard
                  }
                }
                for (const inst of runtimeScripts.get(objB.id) || []) {
                  try {
                    if (pair.isTrigger) inst.onTriggerEnter?.(pB, pA);
                    else inst.onCollision?.(pB, pA);
                  } catch {
                    // Logged inside runtime error guard
                  }
                }
              }
            }
          }
          prevCollisionKeys.clear();
          for (const k of currCollisionKeys) prevCollisionKeys.add(k);

          // 4. Procedural animators & skeletal AnimationPlayer / AnimationTree
          for (const obj of runtimeObjects) {
            if (!obj.active) continue;
            const ent = entityMap.get(obj.id);
            if (!ent) continue;

            if (obj.animator?.playing && obj.animator.clip !== 'none') {
              const base = runtimeBaseTransforms.get(obj.id);
              const sp = obj.animator.speed || 1;
              const amp = obj.animator.amplitude || 1;
              const t = runtimeElapsed * sp;
              if (obj.animator.clip === 'spin') {
                obj.transform.rotation.y += 90 * sp * scaledDt;
              } else if (obj.animator.clip === 'bob' && base) {
                obj.transform.position.y = base.position.y + Math.sin(t * 2.5) * 0.45 * amp;
              } else if (obj.animator.clip === 'patrol_x' && base) {
                obj.transform.position.x = base.position.x + Math.sin(t) * 2.5 * amp;
              } else if (obj.animator.clip === 'patrol_z' && base) {
                obj.transform.position.z = base.position.z + Math.sin(t) * 2.5 * amp;
              } else if (obj.animator.clip === 'pulse' && base) {
                const s = 1 + Math.sin(t * 3.5) * 0.16 * amp;
                obj.transform.scale.x = base.scale.x * s;
                obj.transform.scale.y = base.scale.y * s;
                obj.transform.scale.z = base.scale.z * s;
              }
            }

            // Write updated transform straight onto real PlayCanvas Entity
            ent.enabled = obj.active;
            ent.setLocalPosition(
              obj.transform.position.x,
              obj.transform.position.y,
              obj.transform.position.z
            );
            ent.setLocalEulerAngles(
              obj.transform.rotation.x,
              obj.transform.rotation.y,
              obj.transform.rotation.z
            );
            ent.setLocalScale(
              obj.transform.scale.x,
              obj.transform.scale.y,
              obj.transform.scale.z
            );

            // Skeletal keyframe playback / AnimationTree blending
            const bMap = boneMaps.get(obj.id);
            const tAnim = (runtimeAnimTimes.get(obj.id) ?? 0) + scaledDt * (obj.animationPlayer?.speedScale ?? obj.skeletonRig?.speed ?? 1);
            runtimeAnimTimes.set(obj.id, tAnim);

            if (obj.animationTree?.enabled && obj.animationTree.active && p.animations.length > 0) {
              const weights = evaluateAnimationTreeWeights(obj.animationTree, p.animations);
              const samples: Array<{ snapshot: ClipSampleSnapshot; weight: number }> = [];
              for (const w of weights) {
                const clip = p.animations.find((c) => c.id === w.clipId);
                if (clip && w.weight > 0.001) {
                  samples.push({
                    snapshot: sampleClipSnapshotAtTime(clip, tAnim * (w.speed ?? 1)),
                    weight: w.weight,
                  });
                }
              }
              if (samples.length > 0) {
                applySnapshotToPlayCanvasEntity(obj, ent, bMap, blendClipSnapshots(samples));
              }
            } else {
              const overrideId = runtimeActiveClipOverride.get(obj.id);
              const clipId =
                overrideId !== undefined
                  ? overrideId
                  : obj.animationPlayer?.enabled && obj.animationPlayer.playing
                    ? obj.animationPlayer.currentClipId || obj.animationPlayer.autoplayClipId
                    : obj.skeletonRig?.enabled && obj.skeletonRig.playing
                      ? obj.skeletonRig.activeClipId
                      : null;
              if (clipId) {
                const clip = p.animations.find((c) => c.id === clipId);
                if (clip) {
                  applySnapshotToPlayCanvasEntity(
                    obj,
                    ent,
                    bMap,
                    sampleClipSnapshotAtTime(clip, tAnim)
                  );
                }
              }
            }
          }
        }

        // Clear single-frame key presses after simulation tick
        keysPressedThisFrame.clear();

        // Editor-only infinite grid, XYZ floor axis lines, camera/light helpers & selection wireframe
        if (p.viewMode === 'viewport' && !p.isPlaying) {
          drawPlayCanvasInfiniteGrid(app, camPos, p.dimension, p.sceneData.environment);

          for (const obj of p.sceneData.objects) {
            if (!obj.active) continue;
            const ent = entityMap.get(obj.id);
            if (!ent) continue;
            const isSel = obj.id === p.selectedId;
            if (obj.camera) {
              drawCameraFrustumHelper(app, ent, isSel);
            }
            if (obj.light) {
              drawLightHelper(app, ent, obj.light.kind, obj.light.color, isSel);
            }
            if (p.showColliders && obj.collider) {
              drawColliderWireframe(app, obj, obj.collider, ent);
            }
          }

          if (p.selectedId && entityMap.has(p.selectedId)) {
            drawSelectionBounds(app, entityMap.get(p.selectedId)!);
          }
        } else if (p.showColliders) {
          const list = p.isPlaying ? runtimeObjects : p.sceneData.objects;
          for (const obj of list) {
            if (obj.active && obj.collider) {
              drawColliderWireframe(app, obj, obj.collider, entityMap.get(obj.id));
            }
          }
        }

        // Update top-right 3D axis orientation gizmo (~20Hz)
        axisAccum += dt;
        if (axisAccum >= 0.05 && p.viewMode === 'viewport') {
          axisAccum = 0;
          invCamRot.copy(editorCamEntity.getRotation()).invert();
          invCamRot.transformVector(pc.Vec3.RIGHT, vx);
          invCamRot.transformVector(pc.Vec3.UP, vy);
          invCamRot.transformVector(pc.Vec3.BACK, vz);
          const rad = 22;
          setAxisCoords({
            x: { x: vx.x * rad, y: -vx.y * rad, z: vx.z },
            y: { x: vy.x * rad, y: -vy.y * rad, z: vy.z },
            z: { x: vz.x * rad, y: -vz.y * rad, z: vz.z },
          });
        }

        // Report real PlayCanvas GPU metrics twice per second
        frameCount++;
        metricAccum += dt;
        if (metricAccum >= 0.5) {
          const fps = Math.max(1, Math.round(frameCount / metricAccum));
          const drawCalls = app.stats?.drawCalls?.total ?? 0;
          const triangles = countPlayCanvasTriangles(sceneRoot);
          const objs = p.isPlaying ? runtimeObjects : p.sceneData.objects;
          const visibleLights = objs.filter((o) => o.active && o.light).length;
          const lodSummary =
            lastChunkStats.activeChunks > 0
              ? `L0:${lastChunkStats.lod0} L1:${lastChunkStats.lod1} L2:${lastChunkStats.lod2}`
              : '';

          setHudStats({
            fps,
            drawCalls,
            backend: backendShort,
            activeChunks: lastChunkStats.activeChunks,
            lodSummary,
          });
          p.onMetrics({
            fps,
            drawCalls,
            triangles,
            objectCount: objs.length,
            visibleLights,
            culledLights: 0,
            activeChunks: lastChunkStats.activeChunks,
            loadedLodCounts: {
              lod0: lastChunkStats.lod0,
              lod1: lastChunkStats.lod1,
              lod2: lastChunkStats.lod2,
            },
            gpuBackend: `${backendShort} · ${gpuRendererName}`,
          });

          frameCount = 0;
          metricAccum = 0;
        }
      });

      const handle: PlayCanvasEngineHandle = {
        app,
        editorCamEntity,
        sceneRoot,
        entityMap,
        syncScene,
        syncGizmo,
        syncCameraMode,
        syncActiveCamera,
        focusObject,
        frameSceneBounds,
        snapAxis,
        startPlay,
        stopPlay,
      };
      engineRef.current = handle;

      // Build initial scene and start the real PlayCanvas engine loop
      syncScene();
      frameSceneBounds();
      let mountReframeTimer: number | null = null;
      if (propsRef.current.sceneData.objects.some((o) => o.active && o.mesh?.geometry === 'imported_model')) {
        mountReframeTimer = window.setTimeout(() => {
          if (!disposed) frameSceneBounds();
        }, 450);
      }
      if (propsRef.current.isPlaying) {
        wasPlayingRef.current = true;
        startPlay();
      }
      app.start();

      cleanupFn = () => {
        clearLongPress();
        if (mountReframeTimer !== null) {
          window.clearTimeout(mountReframeTimer);
          mountReframeTimer = null;
        }
        resizeObserver.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        window.removeEventListener('pointercancel', onPointerUp, true);
        window.removeEventListener('blur', onWindowBlur);
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('contextmenu', onContextMenu);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);

        for (const g of allGizmos) {
          try {
            g.detach();
            g.destroy();
          } catch {
            // Safe teardown
          }
        }
        worldStreamer?.dispose();
        disposePlayCanvasSkyState(skyState);
        for (const tex of texCache.values()) {
          try {
            tex.destroy();
          } catch {
            // Safe teardown
          }
        }
        texCache.clear();
        containerCache.clear();
        try {
          app.destroy();
        } catch {
          // Safe teardown
        }
        engineRef.current = null;
      };
    }

    void bootPlayCanvas();

    return () => {
      disposed = true;
      cleanupFn?.();
      cleanupFn = null;
    };
  }, []);

  // Enter / exit Play mode
  useEffect(() => {
    const h = engineRef.current;
    if (!h) return;
    if (isPlaying && !wasPlayingRef.current) {
      wasPlayingRef.current = true;
      h.startPlay();
    } else if (!isPlaying && wasPlayingRef.current) {
      wasPlayingRef.current = false;
      h.stopPlay();
    }
  }, [isPlaying]);

  // Synchronize scene hierarchy, materials, models, textures & settings in edit mode
  useEffect(() => {
    if (!isPlaying) {
      engineRef.current?.syncScene();
    }
  }, [
    sceneData,
    materials,
    animations,
    models,
    textures,
    projectSettings,
    showColliders,
    isPlaying,
  ]);

  // Auto-frame editor camera when switching to or importing a new scene
  useEffect(() => {
    const h = engineRef.current;
    if (!h || isPlaying) return;
    h.frameSceneBounds();
    const hasAsyncModels = sceneData.objects.some(
      (o) => o.active && o.mesh?.geometry === 'imported_model',
    );
    if (!hasAsyncModels) return;
    const timer = window.setTimeout(() => {
      engineRef.current?.frameSceneBounds();
    }, 450);
    return () => window.clearTimeout(timer);
    // Intentionally re-run only when active scene id changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneData.id]);

  // Synchronize 2D / 3D editor camera projection
  useEffect(() => {
    engineRef.current?.syncCameraMode(dimension);
  }, [dimension]);

  // Synchronize active camera between Editor viewport and Game main camera
  useEffect(() => {
    engineRef.current?.syncActiveCamera();
    engineRef.current?.syncGizmo();
  }, [viewMode]);

  // Strictly attach / detach PlayCanvas transform gizmo ONLY when an object is selected
  useEffect(() => {
    engineRef.current?.syncGizmo();
  }, [selectedId, toolMode, isPlaying, viewMode]);

  // Focus selected object on F or toolbar focus trigger
  useEffect(() => {
    if (focusTrigger > 0 && selectedId) {
      engineRef.current?.focusObject(selectedId);
    }
  }, [focusTrigger, selectedId]);

  const hasTerrain = sceneData.objects.some((o) => o.active && o.terrain);

  const axisItems = [
    { id: 'x' as const, label: 'X', color: '#ef4444', pt: axisCoords.x },
    { id: 'y' as const, label: 'Y', color: '#22c55e', pt: axisCoords.y },
    { id: 'z' as const, label: 'Z', color: '#3b82f6', pt: axisCoords.z },
  ].sort((a, b) => a.pt.z - b.pt.z);

  const contextObject = contextMenu
    ? sceneData.objects.find((o) => o.id === contextMenu.objectId) ?? null
    : null;
  const canMakeLocal = Boolean(
    contextObject?.mesh?.geometry === 'imported_model' &&
      contextObject.mesh.modelId &&
      onMakeLocalObject
  );

  return (
    <div className="relative w-full h-full bg-[#7fb9ec] overflow-hidden select-none">
      {/* Real PlayCanvas Engine WebGPU / WebGL 2 Mount */}
      <div ref={mountRef} className="w-full h-full" />

      {gpuError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#070709] text-zinc-300 text-sm px-6 text-center">
          {gpuError}
        </div>
      )}

      {/* Top-Left Real-Time FPS, Draw Calls & GPU Backend Overlay */}
      <div className="absolute top-2.5 left-2.5 z-10 flex flex-col gap-1 pointer-events-none">
        <div className="px-2 py-0.5 rounded bg-black/75 border border-white/10 text-[11px] font-mono-tabular text-zinc-200 w-fit">
          FPS: {hudStats.fps}
        </div>
        <div className="px-2 py-0.5 rounded bg-black/75 border border-white/10 text-[11px] font-mono-tabular text-zinc-200 w-fit">
          Draw Calls: {hudStats.drawCalls}
        </div>
        <div className="px-2 py-0.5 rounded bg-black/75 border border-white/10 text-[10px] font-mono-tabular text-zinc-300 w-fit">
          {hudStats.backend}
        </div>
        {hudStats.activeChunks > 0 && (
          <div className="px-2 py-0.5 rounded bg-black/75 border border-white/10 text-[10px] font-mono-tabular text-zinc-200 w-fit">
            Chunks: {hudStats.activeChunks} ({hudStats.lodSummary})
          </div>
        )}
      </div>

      {/* Terrain Brush Bar (only visible when sculpting terrain) */}
      {!isPlaying && toolMode === 'terrain' && hasTerrain && (
        <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 p-1 rounded-md bg-[#0D0D10]/95 border border-white/15 pointer-events-auto">
          {(
            [
              { id: 'raise', label: 'Elevar' },
              { id: 'lower', label: 'Rebaixar' },
              { id: 'smooth', label: 'Suavizar' },
              { id: 'flatten', label: 'Nivelar' },
            ] as const
          ).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onChangeTerrainBrush(b.id)}
              className={`px-2.5 py-1 rounded text-xs transition-colors cursor-pointer ${
                terrainBrush === b.id
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}

      {/* Top-Right Interactive 3D Axis Orientation Gizmo */}
      {viewMode === 'viewport' && (
        <div
          className="absolute top-2.5 right-2.5 z-10 w-16 h-16 pointer-events-auto rounded-full bg-slate-900/35 backdrop-blur-[2px] border border-white/25"
          title="Clique em X, Y ou Z para alinhar a câmera"
        >
          <svg viewBox="-34 -34 68 68" className="w-full h-full overflow-visible">
            <circle cx="0" cy="0" r="2.8" fill="#ffffff" />
            {axisItems.map((ax) => (
              <g
                key={ax.id}
                onClick={() => engineRef.current?.snapAxis(ax.id)}
                className="cursor-pointer"
              >
                <line
                  x1="0"
                  y1="0"
                  x2={ax.pt.x}
                  y2={ax.pt.y}
                  stroke={ax.color}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx={ax.pt.x} cy={ax.pt.y} r="6.5" fill={ax.color} />
                <text
                  x={ax.pt.x}
                  y={ax.pt.y + 3}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  {ax.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}

      {/* Play Mode Controls Banner */}
      {isPlaying && !hidePlayControlsBanner && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-md bg-black/85 border border-white/15 text-xs text-zinc-200 whitespace-nowrap">
          {isPaused
            ? 'Simulação Pausada'
            : 'Simulando · WASD / Setas para mover · Espaço para pular'}
        </div>
      )}

      {/* Godot-style object context menu (opened by holding the pointer on an object) */}
      {contextMenu && !isPlaying && viewMode === 'viewport' && (
        <>
          <div
            className="absolute inset-0 z-30"
            onPointerDown={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            className="absolute z-40 min-w-[200px] max-w-[260px] rounded-md border border-white/15 bg-[#0E0E13]/[0.98] backdrop-blur-md shadow-2xl py-1 text-[12px] text-zinc-200"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-zinc-500 border-b border-white/10 truncate">
              {contextObject?.name || 'Objeto'}
            </div>
            {canMakeLocal && (
              <button
                type="button"
                onClick={() => {
                  onMakeLocalObject?.(contextMenu.objectId);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                <span className="flex-1">Tornar Local (Make Local)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                engineRef.current?.focusObject(contextMenu.objectId);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              <span className="flex-1">Focar na Câmera</span>
            </button>
            {onDuplicateObject && (
              <button
                type="button"
                onClick={() => {
                  onDuplicateObject(contextMenu.objectId);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                <span className="flex-1">Duplicar</span>
              </button>
            )}
            {onDeleteObject && (
              <button
                type="button"
                onClick={() => {
                  onDeleteObject(contextMenu.objectId);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-red-500/15 text-red-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="flex-1">Excluir</span>
              </button>
            )}
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              onClick={() => setContextMenu(null)}
              className="w-full px-3 py-1.5 text-left text-zinc-400 hover:bg-white/10 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  AnimationClipAsset,
  BlueprintAsset,
  ConsoleLogEntry,
  DimensionMode,
  EngineViewportMetrics,
  GameObject,
  ModelAsset,
  ProjectSettings,
  SceneData,
  TerrainBrushMode,
  TextureAsset,
  TransformToolMode,
  MaterialAsset,
  ScriptAsset,
} from '../types/engine';
import {
  AnimatedShaderHandle,
  buildCompositeGeometryNode,
  buildTerrainMesh,
  buildThreeMaterial,
  buildVegetationGroup,
  buildWaterMesh,
} from '../engine/threeBuilders';
import {
  buildImportedModelNode,
  getOrLoadTextureAsset,
  getOrParseModelAsset,
} from '../engine/modelLoader';
import {
  applyBonePosesToNode,
  blendClipSnapshots,
  buildRiggedHumanoidNode,
  buildThreeAnimationClip,
  ClipSampleSnapshot,
  evaluateAnimationTreeWeights,
  sampleClipSnapshotAtTime,
} from '../engine/skeletalAnimation';
import {
  applyBrushToWorldChunks,
  WorldTerrainStreamer,
} from '../engine/worldStreaming';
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
import {
  bakeStudioEnvironmentProbe,
  buildEditorSkyDome,
  detectWebGL2Hardware,
  ForwardPlusClusterEngine,
  getRenderMethodLabel,
  probeWebGpuAdapter,
  resolveToneMapping,
} from '../engine/renderServer';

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
}

interface AxisScreenCoords {
  x: { x: number; y: number; z: number };
  y: { x: number; y: number; z: number };
  z: { x: number; y: number; z: number };
}

interface ActiveMixerEntry {
  entityId: string;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentAction: THREE.AnimationAction | null;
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
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hudStats, setHudStats] = useState({
    fps: 60,
    drawCalls: 0,
    clusters: 0,
    backend: 'Forward+ HDR',
    activeChunks: 0,
    lodSummary: '',
  });
  const [axisCoords, setAxisCoords] = useState<AxisScreenCoords>({
    x: { x: 24, y: 0, z: 0 },
    y: { x: 0, y: -24, z: 0 },
    z: { x: -12, y: 12, z: 1 },
  });

  // Refs for latest React props inside stable WebGL loop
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

  // Three.js persistent refs
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    gameCam: THREE.PerspectiveCamera;
    activeCam: THREE.Camera;
    orbit: OrbitControls;
    transformCtrl: TransformControls;
    rootGroup: THREE.Group;
    envGroup: THREE.Group;
    gridHelper: THREE.GridHelper;
    objectMap: Map<string, THREE.Object3D>;
    animatedHandles: AnimatedShaderHandle[];
    mixers: Map<string, ActiveMixerEntry>;
    worldStreamer: WorldTerrainStreamer | null;
    worldStreamerTerrainId: string | null;
    isSoftwareGl: boolean;
    terrainMesh: THREE.Mesh | null;
    terrainObjId: string | null;
    focusObject: (id: string) => void;
    snapAxis: (axis: 'x' | 'y' | 'z') => void;
  } | null>(null);

  // Sync scene graph whenever editor data changes (when NOT playing)
  const syncSceneRef = useRef<() => void>(() => {});

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL cleanly
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && propsRef.current.projectSettings.antialias,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL indisponível neste navegador.');
      return;
    }

    let disposed = false;
    const gpuInitial = detectWebGL2Hardware(renderer);
    let gpuInfo = gpuInitial;
    void probeWebGpuAdapter(gpuInitial).then((resolved) => {
      if (!disposed) {
        gpuInfo = resolved;
      }
    });

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = resolveToneMapping(
      propsRef.current.projectSettings.toneMapping
    );
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(
            window.devicePixelRatio,
            propsRef.current.projectSettings.pixelRatio
          )
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const initWidth = Math.max(1, container.clientWidth);
    const initHeight = Math.max(1, container.clientHeight);
    renderer.setSize(initWidth, initHeight, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL perdido. Restaurando...');
    };
    const handleContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored
    );

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#191f2a');
    let currentEnvTexture: THREE.Texture | null = null;
    let lastSkyProbeKey = '';

    const aspect = initWidth / initHeight;

    const perspCam = new THREE.PerspectiveCamera(52, aspect, 0.1, 14000);
    perspCam.position.set(10, 7, 13);

    const gameCam = new THREE.PerspectiveCamera(55, aspect, 0.1, 14000);
    gameCam.position.set(0, 6, 14);

    const orthoSize = 9;
    const orthoCam = new THREE.OrthographicCamera(
      -orthoSize * aspect,
      orthoSize * aspect,
      orthoSize,
      -orthoSize,
      0.1,
      400
    );
    orthoCam.position.set(0, 1.5, 22);

    const activeCam: THREE.Camera =
      propsRef.current.dimension === '2D' ? orthoCam : perspCam;

    const orbit = new OrbitControls(activeCam, renderer.domElement);
    orbit.enableDamping = !isSoftwareGl;
    orbit.dampingFactor = 0.08;
    orbit.enablePan = true;
    orbit.enableZoom = true;
    orbit.enableRotate = propsRef.current.dimension === '3D';
    orbit.touches = {
      ONE: propsRef.current.dimension === '3D' ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    orbit.minDistance = 1.2;
    orbit.maxDistance = 5000;
    orbit.target.set(0, 0.8, 0);
    orbit.update();

    const transformCtrl = new TransformControls(activeCam, renderer.domElement);
    transformCtrl.setSize(0.9);
    const gizmoHelper = transformCtrl.getHelper();
    scene.add(gizmoHelper);

    const envGroup = new THREE.Group();
    const rootGroup = new THREE.Group();
    scene.add(envGroup);
    scene.add(rootGroup);

    // Procedural visible studio horizon sky dome
    const skyDome = buildEditorSkyDome(5500);
    scene.add(skyDome);

    // Two-tier crisp reference grid + world origin axis helper
    const gridHelper = new THREE.GridHelper(120, 120, '#64748b', '#2b3242');
    gridHelper.position.y = 0.005;
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.55;
      });
    } else {
      gridHelper.material.transparent = true;
      gridHelper.material.opacity = 0.55;
    }

    const majorGrid = new THREE.GridHelper(120, 24, '#94a3b8', '#475569');
    majorGrid.position.y = 0.01;
    if (Array.isArray(majorGrid.material)) {
      majorGrid.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.65;
      });
    } else {
      majorGrid.material.transparent = true;
      majorGrid.material.opacity = 0.65;
    }
    gridHelper.add(majorGrid);

    const worldAxes = new THREE.AxesHelper(3.0);
    worldAxes.position.y = 0.02;
    gridHelper.add(worldAxes);
    scene.add(gridHelper);

    const objectMap = new Map<string, THREE.Object3D>();
    const animatedHandles: AnimatedShaderHandle[] = [];
    const mixers = new Map<string, ActiveMixerEntry>();
    const clusterEngine = new ForwardPlusClusterEngine();

    // Optional Bloom HDR Post-Processing (samples: 0 to prevent WebGL2 MSAA+HalfFloat black-FBO errors)
    let hdrPipelineValid = gpuInitial.hdrFloatSupport && !isSoftwareGl;
    const hdrTarget = new THREE.WebGLRenderTarget(initWidth, initHeight, {
      type: hdrPipelineValid ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: 0,
    });
    const composer = new EffectComposer(renderer, hdrTarget);
    composer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio, propsRef.current.projectSettings.pixelRatio)
    );
    composer.setSize(initWidth, initHeight);

    const renderPass = new RenderPass(scene, activeCam);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initWidth, initHeight),
      propsRef.current.projectSettings.bloomIntensity,
      0.45,
      propsRef.current.projectSettings.bloomThreshold
    );
    const outputPass = new OutputPass();

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    if (hdrPipelineValid) {
      try {
        renderer.setRenderTarget(hdrTarget);
        const gl = renderer.getContext();
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          hdrPipelineValid = false;
        }
        renderer.setRenderTarget(null);
      } catch {
        hdrPipelineValid = false;
        renderer.setRenderTarget(null);
      }
    }

    transformCtrl.addEventListener('dragging-changed', (ev) => {
      orbit.enabled = !ev.value;
      if (!ev.value) {
        const obj3d = transformCtrl.object;
        const id = obj3d?.userData?.entityId as string | undefined;
        if (obj3d && id) {
          propsRef.current.onUpdateTransform(id, {
            position: {
              x: Number(obj3d.position.x.toFixed(3)),
              y: Number(obj3d.position.y.toFixed(3)),
              z: Number(obj3d.position.z.toFixed(3)),
            },
            rotation: {
              x: Number(THREE.MathUtils.radToDeg(obj3d.rotation.x).toFixed(2)),
              y: Number(THREE.MathUtils.radToDeg(obj3d.rotation.y).toFixed(2)),
              z: Number(THREE.MathUtils.radToDeg(obj3d.rotation.z).toFixed(2)),
            },
            scale: {
              x: Number(obj3d.scale.x.toFixed(3)),
              y: Number(obj3d.scale.y.toFixed(3)),
              z: Number(obj3d.scale.z.toFixed(3)),
            },
          });
        }
      }
    });

    const registerEntityMixer = (
      obj: GameObject,
      targetRoot: THREE.Object3D,
      embeddedClips: THREE.AnimationClip[] = []
    ) => {
      const mixer = new THREE.AnimationMixer(targetRoot);
      const actions = new Map<string, THREE.AnimationAction>();

      for (const ec of embeddedClips) {
        const act = mixer.clipAction(ec);
        actions.set(ec.name, act);
      }

      for (const clipAsset of propsRef.current.animations || []) {
        const threeClip = buildThreeAnimationClip(clipAsset);
        const act = mixer.clipAction(threeClip);
        act.setLoop(
          clipAsset.loop ? THREE.LoopRepeat : THREE.LoopOnce,
          clipAsset.loop ? Infinity : 1
        );
        act.clampWhenFinished = !clipAsset.loop;
        actions.set(clipAsset.id, act);
        actions.set(clipAsset.name, act);
      }

      let currentAction: THREE.AnimationAction | null = null;
      const allAnims = propsRef.current.animations || [];

      if (obj.animationTree?.enabled && obj.animationTree.active) {
        const weights = evaluateAnimationTreeWeights(obj.animationTree, allAnims);
        weights.forEach((w, idx) => {
          const act = actions.get(w.clipId);
          if (act) {
            act.enabled = true;
            act.setEffectiveWeight(w.weight);
            act.setEffectiveTimeScale(w.speed || 1);
            act.play();
            if (idx === 0) currentAction = act;
          }
        });
      } else {
        const desiredKey =
          obj.animationPlayer?.currentClipId ||
          obj.animationPlayer?.autoplayClipId ||
          obj.skeletonRig?.activeClipId;
        if (desiredKey && actions.has(desiredKey)) {
          currentAction = actions.get(desiredKey)!;
          currentAction.setEffectiveWeight(1);
          currentAction.setEffectiveTimeScale(
            obj.animationPlayer?.speedScale ?? obj.skeletonRig?.speed ?? 1
          );
          currentAction.play();
        } else if (
          obj.skeletonRig?.enabled &&
          embeddedClips.length > 0 &&
          actions.has(embeddedClips[0].name)
        ) {
          currentAction = actions.get(embeddedClips[0].name)!;
          currentAction.setEffectiveWeight(1);
          currentAction.play();
        }
      }

      mixers.set(obj.id, {
        entityId: obj.id,
        mixer,
        actions,
        currentAction,
      });
    };

    const rebuildSceneGraph = (sourceScene: SceneData) => {
      // Clear previous groups & mixers
      while (envGroup.children.length) envGroup.remove(envGroup.children[0]);
      while (rootGroup.children.length) rootGroup.remove(rootGroup.children[0]);
      objectMap.clear();
      animatedHandles.length = 0;
      mixers.forEach((m) => m.mixer.stopAllAction());
      mixers.clear();

      const env = sourceScene.environment;
      const cfg = propsRef.current.projectSettings;
      renderer.toneMapping = resolveToneMapping(cfg.toneMapping);
      renderer.toneMappingExposure = Math.min(0.96, env.exposure);
      const effectiveDpr = isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio, cfg.pixelRatio);
      renderer.setPixelRatio(effectiveDpr);
      composer.setPixelRatio(effectiveDpr);
      renderer.shadowMap.enabled = !isSoftwareGl && env.shadowsEnabled;

      // Find terrain & water references for vegetation grounding & streaming
      const terrainEntity = sourceScene.objects.find(
        (o) => o.active && o.terrain
      );
      const waterEntity = sourceScene.objects.find((o) => o.active && o.water);
      const hasWorldPartition = Boolean(terrainEntity?.terrain?.worldPartition?.enabled);

      if (hasWorldPartition) {
        gridHelper.scale.setScalar(10);
      } else {
        gridHelper.scale.setScalar(1);
        if (threeRef.current?.worldStreamer) {
          threeRef.current.worldStreamer.dispose();
          threeRef.current.worldStreamer = null;
          threeRef.current.worldStreamerTerrainId = null;
        }
      }
      gridHelper.visible = env.gridVisible && !propsRef.current.isPlaying;

      // Sync Bloom HDR Post-Processing (safe threshold >= 1.35 so standard PBR cubes never glow neon)
      bloomPass.enabled =
        hdrPipelineValid &&
        cfg.renderMethod !== 'compatibility' &&
        cfg.bloomEnabled;
      bloomPass.strength = Math.min(0.45, cfg.bloomIntensity);
      bloomPass.threshold = Math.max(1.35, cfg.bloomThreshold);

      // Bake RoomEnvironment HDR IBL probe so PBR metals and glass have crisp reflections
      const studioProbeKey = `${env.ambientIntensity.toFixed(2)}`;
      if (studioProbeKey !== lastSkyProbeKey) {
        lastSkyProbeKey = studioProbeKey;
        const nextEnv = bakeStudioEnvironmentProbe(renderer, env.ambientIntensity);
        if (currentEnvTexture) currentEnvTexture.dispose();
        currentEnvTexture = nextEnv;
        scene.environment = nextEnv;
      }

      scene.background = new THREE.Color('#191f2a');
      scene.fog = hasWorldPartition
        ? new THREE.FogExp2('#1f2633', 0.00055)
        : new THREE.FogExp2('#202836', 0.0022);

      // Balanced studio hemisphere + rim fill so objects and shadows read clearly without blown-out neon highlights
      const hemi = new THREE.HemisphereLight(
        '#dce4f0',
        '#252a36',
        Math.min(0.75, Math.max(0.5, env.ambientIntensity))
      );
      envGroup.add(hemi);

      const rimFill = new THREE.DirectionalLight('#93c5fd', 0.35);
      rimFill.position.set(-16, 14, -18);
      envGroup.add(rimFill);

      // Guarantee a shadow-casting directional key light if the scene has none active
      const hasSceneDirLight = sourceScene.objects.some(
        (o) => o.active && o.light?.kind === 'directional'
      );
      if (!hasSceneDirLight) {
        const fallbackSun = new THREE.DirectionalLight('#fff7eb', 1.65);
        fallbackSun.position.set(16, 26, 14);
        fallbackSun.castShadow = !isSoftwareGl && env.shadowsEnabled;
        fallbackSun.shadow.mapSize.set(cfg.shadowMapSize || 1024, cfg.shadowMapSize || 1024);
        fallbackSun.shadow.camera.near = 0.5;
        fallbackSun.shadow.camera.far = 140;
        fallbackSun.shadow.camera.left = -35;
        fallbackSun.shadow.camera.right = 35;
        fallbackSun.shadow.camera.top = 35;
        fallbackSun.shadow.camera.bottom = -35;
        fallbackSun.shadow.bias = -0.0005;
        fallbackSun.shadow.normalBias = 0.02;
        envGroup.add(fallbackSun);
      }

      let builtTerrainMesh: THREE.Mesh | null = null;
      let builtTerrainId: string | null = null;

      // First pass: create Object3D for every entity
      for (const obj of sourceScene.objects) {
        const node = new THREE.Group();
        node.name = obj.name;
        node.visible = obj.active;
        node.userData.entityId = obj.id;
        node.position.set(
          obj.transform.position.x,
          obj.transform.position.y,
          obj.transform.position.z
        );
        node.rotation.set(
          THREE.MathUtils.degToRad(obj.transform.rotation.x),
          THREE.MathUtils.degToRad(obj.transform.rotation.y),
          THREE.MathUtils.degToRad(obj.transform.rotation.z)
        );
        node.scale.set(
          obj.transform.scale.x,
          obj.transform.scale.y,
          obj.transform.scale.z
        );

        if (obj.mesh) {
          if (obj.mesh.geometry === 'imported_model' && obj.mesh.modelId) {
            const modelAsset = propsRef.current.models.find(
              (m) => m.id === obj.mesh!.modelId
            );
            if (modelAsset) {
              const parsed = getOrParseModelAsset(modelAsset, () => {
                if (!disposed) syncSceneRef.current();
              });
              if (parsed) {
                const importedNode = buildImportedModelNode(
                  parsed,
                  obj.mesh,
                  propsRef.current.materials,
                  propsRef.current.textures,
                  animatedHandles,
                  () => {
                    if (!disposed) syncSceneRef.current();
                  }
                );
                if (obj.skeletonRig?.bonePoses) {
                  applyBonePosesToNode(importedNode, obj.skeletonRig.bonePoses);
                }
                if (obj.skeletonRig?.showSkeleton && !propsRef.current.isPlaying) {
                  const skelHelper = new THREE.SkeletonHelper(importedNode);
                  importedNode.add(skelHelper);
                }
                importedNode.traverse((child) => {
                  child.userData.entityId = obj.id;
                });
                node.add(importedNode);
                if (obj.skeletonRig?.enabled || parsed.animations.length > 0) {
                  registerEntityMixer(obj, importedNode, parsed.animations);
                }
              }
            }
          } else {
            const matAsset = propsRef.current.materials.find(
              (m) => m.id === obj.mesh!.materialId
            );
            const texAsset = obj.mesh.textureId
              ? propsRef.current.textures.find(
                  (t) => t.id === obj.mesh!.textureId
                )
              : undefined;
            const threeTex = texAsset
              ? getOrLoadTextureAsset(texAsset, obj.mesh.uvScale ?? 1, () => {
                  if (!disposed) syncSceneRef.current();
                })
              : null;
            const resolveMatTexture = (texId?: string) => {
              if (!texId) return null;
              const found = propsRef.current.textures.find((t) => t.id === texId);
              return found
                ? getOrLoadTextureAsset(found, obj.mesh?.uvScale ?? 1, () => {
                    if (!disposed) syncSceneRef.current();
                  })
                : null;
            };
            const threeMat = buildThreeMaterial(matAsset, animatedHandles, {
              texture: threeTex,
              resolveTexture: resolveMatTexture,
              doubleSided: obj.mesh.doubleSided,
              wireframe: obj.mesh.wireframe,
            });

            if (obj.skeletonRig?.enabled) {
              const rigged = buildRiggedHumanoidNode(
                threeMat,
                Boolean(obj.skeletonRig.showSkeleton && !propsRef.current.isPlaying)
              );
              rigged.skinnedMesh.castShadow = obj.mesh.castShadow;
              rigged.skinnedMesh.receiveShadow = obj.mesh.receiveShadow;
              if (obj.skeletonRig.bonePoses) {
                applyBonePosesToNode(rigged.rootGroup, obj.skeletonRig.bonePoses);
              }
              rigged.rootGroup.traverse((child) => {
                child.userData.entityId = obj.id;
              });
              node.add(rigged.rootGroup);
              registerEntityMixer(obj, rigged.rootGroup);
            } else {
              const meshNode = buildCompositeGeometryNode(
                obj.mesh.geometry,
                threeMat,
                obj.mesh.castShadow,
                obj.mesh.receiveShadow
              );
              meshNode.traverse((child) => {
                child.userData.entityId = obj.id;
              });
              node.add(meshNode);
            }
          }
        } else if (obj.skeletonRig?.enabled) {
          const defaultMat = buildThreeMaterial(
            propsRef.current.materials[0],
            animatedHandles
          );
          const rigged = buildRiggedHumanoidNode(
            defaultMat,
            Boolean(obj.skeletonRig.showSkeleton && !propsRef.current.isPlaying)
          );
          if (obj.skeletonRig.bonePoses) {
            applyBonePosesToNode(rigged.rootGroup, obj.skeletonRig.bonePoses);
          }
          rigged.rootGroup.traverse((child) => {
            child.userData.entityId = obj.id;
          });
          node.add(rigged.rootGroup);
          registerEntityMixer(obj, rigged.rootGroup);
        }

        if (obj.light) {
          let light: THREE.Light;
          if (obj.light.kind === 'point') {
            light = new THREE.PointLight(
              obj.light.color,
              obj.light.intensity,
              obj.light.distance || 20
            );
          } else if (obj.light.kind === 'spot') {
            light = new THREE.SpotLight(
              obj.light.color,
              obj.light.intensity,
              obj.light.distance || 30,
              THREE.MathUtils.degToRad(obj.light.angle || 45),
              0.35
            );
          } else if (obj.light.kind === 'hemisphere') {
            light = new THREE.HemisphereLight(
              obj.light.color,
              obj.light.groundColor || '#27272a',
              obj.light.intensity
            );
          } else {
            const dir = new THREE.DirectionalLight(
              obj.light.color,
              obj.light.intensity
            );
            const smSize = propsRef.current.projectSettings.shadowMapSize || 1024;
            dir.shadow.mapSize.set(smSize, smSize);
            dir.shadow.camera.near = 0.5;
            dir.shadow.camera.far = hasWorldPartition ? 420 : 140;
            const range = hasWorldPartition ? 110 : 35;
            dir.shadow.camera.left = -range;
            dir.shadow.camera.right = range;
            dir.shadow.camera.top = range;
            dir.shadow.camera.bottom = -range;
            dir.shadow.bias = -0.0005;
            dir.shadow.normalBias = 0.02;
            light = dir;
          }
          if ('castShadow' in light) {
            light.castShadow = obj.light.castShadow && !isSoftwareGl;
          }
          node.add(light);
          if ('target' in light && light instanceof THREE.DirectionalLight) {
            light.target.position.set(0, -1, -0.35);
            node.add(light.target);
          }

          if (!propsRef.current.isPlaying) {
            const indicator = new THREE.Mesh(
              new THREE.OctahedronGeometry(0.32, 0),
              new THREE.MeshBasicMaterial({
                color: obj.light.color,
                wireframe: true,
              })
            );
            indicator.userData.entityId = obj.id;
            node.add(indicator);
          }
        }

        if (obj.camera && !propsRef.current.isPlaying) {
          const camIcon = new THREE.Mesh(
            new THREE.BoxGeometry(0.65, 0.45, 0.8),
            new THREE.MeshBasicMaterial({
              color: '#e4e4e7',
              wireframe: true,
            })
          );
          camIcon.userData.entityId = obj.id;
          node.add(camIcon);
        }

        if (obj.terrain) {
          if (obj.terrain.worldPartition?.enabled) {
            let streamer = threeRef.current?.worldStreamer;
            if (!streamer || threeRef.current?.worldStreamerTerrainId !== obj.id) {
              streamer?.dispose();
              streamer = new WorldTerrainStreamer(obj.id);
              if (threeRef.current) {
                threeRef.current.worldStreamer = streamer;
                threeRef.current.worldStreamerTerrainId = obj.id;
              }
            }
            const sGroup = streamer.getGroup();
            rootGroup.add(sGroup);
            streamer.update(perspCam.position, obj.terrain, obj.transform.position.y);
            builtTerrainId = obj.id;
          } else {
            const tMesh = buildTerrainMesh(obj.terrain);
            tMesh.userData.entityId = obj.id;
            tMesh.userData.isTerrain = true;
            node.add(tMesh);
            builtTerrainMesh = tMesh;
            builtTerrainId = obj.id;
          }
        }

        if (obj.water) {
          const wMesh = buildWaterMesh(obj.water, animatedHandles);
          wMesh.userData.entityId = obj.id;
          node.add(wMesh);
        }

        if (obj.vegetation) {
          const vGroup = buildVegetationGroup(
            obj.vegetation,
            terrainEntity?.terrain,
            terrainEntity?.transform.position.y ?? 0,
            waterEntity ? waterEntity.transform.position.y : null,
            animatedHandles
          );
          vGroup.traverse((c) => {
            c.userData.entityId = obj.id;
          });
          node.add(vGroup);
        }

        if (obj.collider && !propsRef.current.isPlaying && propsRef.current.showColliders) {
          const c = obj.collider;
          let colGeo: THREE.BufferGeometry;
          if (c.shape === 'sphere') {
            colGeo = new THREE.SphereGeometry(Math.max(0.1, c.radius), 14, 10);
          } else if (c.shape === 'capsule') {
            const r = Math.max(0.1, c.radius);
            const cylH = Math.max(0.1, (c.height ?? 1.8) - r * 2);
            colGeo = new THREE.CapsuleGeometry(r, cylH, 6, 12);
          } else {
            colGeo = new THREE.BoxGeometry(
              Math.max(0.1, c.size.x),
              Math.max(0.1, c.size.y),
              Math.max(0.1, c.size.z)
            );
          }
          const colGizmo = new THREE.Mesh(
            colGeo,
            new THREE.MeshBasicMaterial({
              color: c.isTrigger ? '#f59e0b' : '#22c55e',
              wireframe: true,
              transparent: true,
              opacity: 0.75,
            })
          );
          if (c.offset) {
            colGizmo.position.set(c.offset.x, c.offset.y, c.offset.z);
          }
          node.add(colGizmo);
        }

        objectMap.set(obj.id, node);
      }

      // Second pass: parent-child hierarchy
      for (const obj of sourceScene.objects) {
        const node = objectMap.get(obj.id);
        if (!node) continue;
        if (obj.parentId && objectMap.has(obj.parentId)) {
          objectMap.get(obj.parentId)!.add(node);
        } else {
          rootGroup.add(node);
        }
      }

      if (threeRef.current) {
        threeRef.current.terrainMesh = builtTerrainMesh;
        threeRef.current.terrainObjId = builtTerrainId;
      }

      // Re-attach transform gizmo if selected
      const selId = propsRef.current.selectedId;
      if (
        selId &&
        !propsRef.current.isPlaying &&
        propsRef.current.toolMode !== 'terrain' &&
        objectMap.has(selId)
      ) {
        transformCtrl.attach(objectMap.get(selId)!);
      } else {
        transformCtrl.detach();
      }
    };

    syncSceneRef.current = () => {
      rebuildSceneGraph(propsRef.current.sceneData);
    };

    threeRef.current = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      gameCam,
      activeCam,
      orbit,
      transformCtrl,
      rootGroup,
      envGroup,
      gridHelper,
      objectMap,
      animatedHandles,
      mixers,
      worldStreamer: null,
      worldStreamerTerrainId: null,
      isSoftwareGl,
      terrainMesh: null,
      terrainObjId: null,
      focusObject: (id: string) => {
        const node = objectMap.get(id);
        if (!node) return;
        const target = new THREE.Vector3();
        node.getWorldPosition(target);
        orbit.target.copy(target);
        if (threeRef.current?.activeCam === perspCam) {
          perspCam.position.set(target.x + 7, target.y + 5, target.z + 9);
        }
        orbit.update();
      },
      snapAxis: (axis: 'x' | 'y' | 'z') => {
        if (propsRef.current.dimension === '2D') return;
        const dist = perspCam.position.distanceTo(orbit.target) || 18;
        if (axis === 'x') {
          perspCam.position.set(orbit.target.x + dist, orbit.target.y, orbit.target.z);
        } else if (axis === 'y') {
          perspCam.position.set(orbit.target.x, orbit.target.y + dist, orbit.target.z + 0.01);
        } else {
          perspCam.position.set(orbit.target.x, orbit.target.y, orbit.target.z + dist);
        }
        orbit.update();
      },
    };

    rebuildSceneGraph(propsRef.current.sceneData);

    // Raycasting & Terrain Brush interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let isSculpting = false;

    const applyBrushAtEvent = (e: PointerEvent) => {
      const tMesh = threeRef.current?.terrainMesh;
      const tObjId = threeRef.current?.terrainObjId;
      const streamer = threeRef.current?.worldStreamer;
      if (!tObjId) return;
      const tEntity = propsRef.current.sceneData.objects.find(
        (o) => o.id === tObjId
      );
      if (!tEntity?.terrain) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, threeRef.current!.activeCam);

      const radius = propsRef.current.brushRadius;
      const strength = propsRef.current.brushStrength;
      const mode = propsRef.current.terrainBrush;

      if (tEntity.terrain.worldPartition?.enabled && streamer) {
        const chunkMeshes = streamer.getChunkMeshes();
        const hits = raycaster.intersectObjects(chunkMeshes, false);
        if (hits.length === 0) return;
        const hitPoint = hits[0].point;
        const nextChunks = applyBrushToWorldChunks(
          hitPoint.x,
          hitPoint.z,
          tEntity.terrain.worldPartition,
          radius,
          strength,
          mode
        );
        propsRef.current.onSculptWorldChunks?.(tObjId, nextChunks);
        return;
      }

      if (!tMesh) return;
      const hits = raycaster.intersectObject(tMesh, false);
      if (hits.length === 0) return;

      const hitPoint = hits[0].point;
      const t = tEntity.terrain;
      const deltas = [...t.heightDeltas];
      const stride = t.segments + 1;
      const half = t.size / 2;

      for (let gz = 0; gz <= t.segments; gz++) {
        for (let gx = 0; gx <= t.segments; gx++) {
          const wx = (gx / t.segments) * t.size - half;
          const wz = (gz / t.segments) * t.size - half;
          const dist = Math.hypot(wx - hitPoint.x, wz - hitPoint.z);
          if (dist <= radius) {
            const falloff = Math.cos((dist / radius) * (Math.PI / 2));
            const idx = gz * stride + gx;
            if (mode === 'raise') {
              deltas[idx] = (deltas[idx] ?? 0) + strength * falloff * 0.25;
            } else if (mode === 'lower') {
              deltas[idx] = (deltas[idx] ?? 0) - strength * falloff * 0.25;
            } else if (mode === 'flatten') {
              deltas[idx] = (deltas[idx] ?? 0) * (1 - 0.3 * falloff);
            } else if (mode === 'smooth') {
              const left = deltas[gz * stride + Math.max(0, gx - 1)] ?? 0;
              const right =
                deltas[gz * stride + Math.min(t.segments, gx + 1)] ?? 0;
              const up = deltas[Math.max(0, gz - 1) * stride + gx] ?? 0;
              const down =
                deltas[Math.min(t.segments, gz + 1) * stride + gx] ?? 0;
              const avg = (left + right + up + down) * 0.25;
              deltas[idx] = (deltas[idx] ?? 0) + (avg - (deltas[idx] ?? 0)) * 0.45 * falloff;
            }
          }
        }
      }

      propsRef.current.onSculptTerrain(tObjId, deltas);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (
        !propsRef.current.isPlaying &&
        propsRef.current.toolMode === 'terrain' &&
        e.button === 0
      ) {
        isSculpting = true;
        orbit.enabled = false;
        applyBrushAtEvent(e);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isSculpting) {
        applyBrushAtEvent(e);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isSculpting) {
        isSculpting = false;
        orbit.enabled = true;
        return;
      }
      if (propsRef.current.isPlaying) return;
      if (transformCtrl.dragging) return;

      const moved = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y
      );
      if (moved > 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, threeRef.current!.activeCam);

      const hits = raycaster.intersectObjects(rootGroup.children, true);
      if (hits.length > 0) {
        const hitEntity = hits.find((h) => h.object.userData?.entityId);
        if (hitEntity) {
          propsRef.current.onSelectObject(
            hitEntity.object.userData.entityId as string
          );
          return;
        }
      }
      propsRef.current.onSelectObject(null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const asp = w / h;
      perspCam.aspect = asp;
      perspCam.updateProjectionMatrix();
      gameCam.aspect = asp;
      gameCam.updateProjectionMatrix();
      orthoCam.left = -orthoSize * asp;
      orthoCam.right = orthoSize * asp;
      orthoCam.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    });
    resizeObserver.observe(container);

    // Play Mode runtime state
    let wasPlaying = false;
    let playObjects: GameObject[] = [];
    let initialPositions = new Map<string, { x: number; y: number; z: number }>();
    let velocities = new Map<string, PhysicsBodyState>();
    let scriptInstances = new Map<string, ScriptRuntimeInstance>();
    let blueprintInstances = new Map<string, ScriptRuntimeInstance>();
    let proxies = new Map<string, ScriptGameObjectProxy>();
    const keysDown: Record<string, boolean> = {};
    const keysJustPressed = new Set<string>();
    const playTime = { deltaTime: 0, elapsed: 0 };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (!keysDown[e.code]) {
        keysJustPressed.add(e.code);
      }
      keysDown[e.code] = true;

      if (!propsRef.current.isPlaying) {
        if (e.key === 'w' || e.key === 'W') propsRef.current.onChangeToolMode('translate');
        if (e.key === 'e' || e.key === 'E') propsRef.current.onChangeToolMode('rotate');
        if (e.key === 'r' || e.key === 'R') propsRef.current.onChangeToolMode('scale');
        if ((e.key === 'f' || e.key === 'F') && propsRef.current.selectedId) {
          threeRef.current?.focusObject(propsRef.current.selectedId);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysDown[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const startPlaySession = () => {
      transformCtrl.detach();
      gridHelper.visible = false;
      playObjects = JSON.parse(JSON.stringify(propsRef.current.sceneData.objects));
      initialPositions = new Map();
      velocities = new Map();
      scriptInstances = new Map();
      blueprintInstances = new Map();
      proxies = new Map();
      playTime.elapsed = 0;

      for (const obj of playObjects) {
        initialPositions.set(obj.id, { ...obj.transform.position });
        velocities.set(obj.id, {
          vx: 0,
          vy: 0,
          vz: 0,
          avx: 0,
          avy: 0,
          avz: 0,
          grounded: false,
        });

        const proxy: ScriptGameObjectProxy = {
          id: obj.id,
          name: obj.name,
          tag: obj.tag,
          get active() {
            return obj.active;
          },
          set active(v: boolean) {
            obj.active = v;
            const node = objectMap.get(obj.id);
            if (node) node.visible = v;
          },
          transform: {
            position: obj.transform.position,
            rotation: obj.transform.rotation,
            scale: obj.transform.scale,
            Translate(dx: number, dy: number, dz: number) {
              const radY = THREE.MathUtils.degToRad(obj.transform.rotation.y);
              obj.transform.position.x +=
                dx * Math.cos(radY) + dz * Math.sin(radY);
              obj.transform.position.y += dy;
              obj.transform.position.z +=
                -dx * Math.sin(radY) + dz * Math.cos(radY);
            },
            Rotate(dx: number, dy: number, dz: number) {
              obj.transform.rotation.x += dx;
              obj.transform.rotation.y += dy;
              obj.transform.rotation.z += dz;
            },
          },
          rigidbody: {
            get velocity() {
              const st = velocities.get(obj.id);
              return st ? { x: st.vx, y: st.vy, z: st.vz } : { x: 0, y: 0, z: 0 };
            },
            AddForce(fx: number, fy: number, fz: number) {
              const st = velocities.get(obj.id);
              if (st) {
                st.vx += fx;
                st.vy += fy;
                st.vz += fz;
              }
            },
          },
          skeleton: {
            Play(clipName: string) {
              const entry = mixers.get(obj.id);
              if (!entry) return;
              const target = entry.actions.get(clipName);
              if (!target || target === entry.currentAction) return;
              if (entry.currentAction) {
                entry.currentAction.fadeOut(0.18);
              }
              target.reset().fadeIn(0.18).play();
              entry.currentAction = target;
            },
            Stop() {
              const entry = mixers.get(obj.id);
              if (!entry) return;
              entry.mixer.stopAllAction();
              entry.currentAction = null;
            },
          },
        };
        proxies.set(obj.id, proxy);
      }

      let prevVirtualJump = false;
      const api = {
        input: {
          GetKey: (code: string) => {
            const inp = propsRef.current.projectSettings.input;
            const v = propsRef.current.virtualInputRef?.current;
            if (code === 'Jump' || code === 'Space') {
              return Boolean(keysDown[inp.jump] || keysDown['Space'] || v?.jump);
            }
            if (code === 'Sprint') return Boolean(keysDown[inp.sprint] || v?.sprint);
            if (code === 'Interact') return Boolean(keysDown[inp.interact]);
            return Boolean(keysDown[code]);
          },
          GetKeyDown: (code: string) => {
            const inp = propsRef.current.projectSettings.input;
            const v = propsRef.current.virtualInputRef?.current;
            const virtualJumpEdge = Boolean(v?.jump && !prevVirtualJump);
            if (code === 'Jump') {
              const pressed = keysJustPressed.has(inp.jump) || virtualJumpEdge;
              if (v) prevVirtualJump = Boolean(v.jump);
              return pressed;
            }
            if (code === 'Sprint') return keysJustPressed.has(inp.sprint);
            if (code === 'Interact') return keysJustPressed.has(inp.interact);
            if (code === 'Space') {
              const pressed =
                keysJustPressed.has('Space') ||
                (inp.jump !== 'Space' && keysJustPressed.has(inp.jump)) ||
                virtualJumpEdge;
              if (v) prevVirtualJump = Boolean(v.jump);
              return pressed;
            }
            return keysJustPressed.has(code);
          },
          GetAxis: (axis: string) => {
            const inp = propsRef.current.projectSettings.input;
            const v = propsRef.current.virtualInputRef?.current;
            if (axis === 'Horizontal') {
              const kb =
                (keysDown[inp.moveRight] || keysDown['ArrowRight'] ? 1 : 0) -
                (keysDown[inp.moveLeft] || keysDown['ArrowLeft'] ? 1 : 0);
              return Math.max(-1, Math.min(1, kb + (v?.moveX ?? 0)));
            }
            if (axis === 'Vertical') {
              const kb =
                (keysDown[inp.moveForward] || keysDown['ArrowUp'] ? 1 : 0) -
                (keysDown[inp.moveBackward] || keysDown['ArrowDown'] ? 1 : 0);
              return Math.max(-1, Math.min(1, kb + (v?.moveY ?? 0)));
            }
            return 0;
          },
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
              playObjects,
              { x: ox, y: oy, z: oz },
              { x: dx, y: dy, z: dz },
              maxDist
            ),
        },
        debug: {
          log: (m: unknown) =>
            propsRef.current.onLog({
              level: 'info',
              message: String(m),
              source: 'Runtime',
            }),
          warn: (m: unknown) =>
            propsRef.current.onLog({
              level: 'warn',
              message: String(m),
              source: 'Runtime',
            }),
          error: (m: unknown) =>
            propsRef.current.onLog({
              level: 'error',
              message: String(m),
              source: 'Runtime',
            }),
        },
        time: playTime,
        findByName: (name: string) => {
          const found = playObjects.find((o) => o.name === name);
          return found ? proxies.get(found.id) ?? null : null;
        },
      };

      for (const obj of playObjects) {
        if (obj.script && obj.script.enabled) {
          const asset = propsRef.current.scripts.find(
            (s) => s.id === obj.script!.scriptId
          );
          if (asset) {
            const { instance, error } = compileScriptAsset(asset, api);
            if (error) {
              propsRef.current.onLog({
                level: 'error',
                message: `Erro em ${asset.name}: ${error}`,
                source: asset.name,
              });
            } else if (instance) {
              scriptInstances.set(obj.id, instance);
              try {
                instance.onStart?.(proxies.get(obj.id)!);
              } catch (err) {
                propsRef.current.onLog({
                  level: 'error',
                  message: `Start() em ${asset.name}: ${
                    err instanceof Error ? err.message : String(err)
                  }`,
                  source: asset.name,
                });
              }
            }
          }
        }

        if (obj.blueprint && obj.blueprint.enabled) {
          const bpAsset = (propsRef.current.blueprints || []).find(
            (b) => b.id === obj.blueprint!.blueprintId
          );
          if (bpAsset) {
            const { instance, error } = compileBlueprintAsset(bpAsset, api);
            if (error) {
              propsRef.current.onLog({
                level: 'warn',
                message: `Blueprint "${bpAsset.name}": ${error}`,
                source: bpAsset.name,
              });
            } else if (instance) {
              blueprintInstances.set(obj.id, instance);
              try {
                instance.onStart?.(proxies.get(obj.id)!);
              } catch (err) {
                propsRef.current.onLog({
                  level: 'error',
                  message: `BeginPlay em ${bpAsset.name}: ${
                    err instanceof Error ? err.message : String(err)
                  }`,
                  source: bpAsset.name,
                });
              }
            }
          }
        }
      }
    };

    const stopPlaySession = () => {
      rebuildSceneGraph(propsRef.current.sceneData);
      keysJustPressed.clear();
    };

    // Main loop
    const clock = new THREE.Clock();
    let frameId = 0;
    let metricTimer = 0;
    let frameCounter = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const playingNow = propsRef.current.isPlaying;

      if (playingNow && !wasPlaying) {
        startPlaySession();
        wasPlaying = true;
      } else if (!playingNow && wasPlaying) {
        stopPlaySession();
        wasPlaying = false;
      }

      // Update shaders (water, custom GLSL, vegetation wind)
      for (const h of animatedHandles) {
        h.update(elapsed);
      }

      if (playingNow && !propsRef.current.isPaused) {
        const cfg = propsRef.current.projectSettings;
        const scaledDt = dt * Math.max(0.05, cfg.timeScale || 1);
        playTime.deltaTime = scaledDt;
        playTime.elapsed += scaledDt;

        // 1. Scripts Update
        for (const obj of playObjects) {
          if (!obj.active) continue;
          const inst = scriptInstances.get(obj.id);
          if (inst?.onUpdate) {
            try {
              inst.onUpdate(proxies.get(obj.id)!, scaledDt);
            } catch (err) {
              propsRef.current.onLog({
                level: 'error',
                message: `Update() em ${obj.name}: ${
                  err instanceof Error ? err.message : String(err)
                }`,
                source: obj.name,
              });
              scriptInstances.delete(obj.id);
            }
          }

          const bpInst = blueprintInstances.get(obj.id);
          if (bpInst?.onUpdate) {
            try {
              bpInst.onUpdate(proxies.get(obj.id)!, scaledDt);
            } catch (err) {
              propsRef.current.onLog({
                level: 'error',
                message: `Tick Blueprint em ${obj.name}: ${
                  err instanceof Error ? err.message : String(err)
                }`,
                source: obj.name,
              });
              blueprintInstances.delete(obj.id);
            }
          }

          // 2. Built-in Animator clips
          if (obj.animator?.playing) {
            const t = playTime.elapsed * obj.animator.speed;
            const amp = obj.animator.amplitude;
            const base = initialPositions.get(obj.id);
            if (obj.animator.clip === 'spin') {
              obj.transform.rotation.y += 90 * obj.animator.speed * scaledDt;
            } else if (obj.animator.clip === 'bob' && base) {
              obj.transform.position.y = base.y + Math.sin(t * 2) * amp;
            } else if (obj.animator.clip === 'patrol_x' && base) {
              obj.transform.position.x = base.x + Math.sin(t) * amp;
            } else if (obj.animator.clip === 'patrol_z' && base) {
              obj.transform.position.z = base.z + Math.sin(t) * amp;
            } else if (obj.animator.clip === 'pulse') {
              const sc = 1 + Math.sin(t * 3) * amp * 0.25;
              obj.transform.scale.x = sc;
              obj.transform.scale.y = sc;
              obj.transform.scale.z = sc;
            }
          }
          // 2b. Godot-4 AnimationPlayer & AnimationTree multi-track evaluation (position/rotation/scale/property)
          const allAnims = propsRef.current.animations || [];
          let sampledSnapshot: ClipSampleSnapshot | null = null;
          if (obj.animationTree?.enabled && obj.animationTree.active) {
            const weights = evaluateAnimationTreeWeights(obj.animationTree, allAnims);
            const parts = weights
              .map((w) => {
                const clip = allAnims.find((a) => a.id === w.clipId);
                if (!clip) return null;
                return {
                  snapshot: sampleClipSnapshotAtTime(
                    clip,
                    playTime.elapsed * (w.speed || 1)
                  ),
                  weight: w.weight,
                };
              })
              .filter(
                (x): x is { snapshot: ClipSampleSnapshot; weight: number } =>
                  Boolean(x)
              );
            if (parts.length > 0) sampledSnapshot = blendClipSnapshots(parts);
          } else if (obj.animationPlayer?.enabled && obj.animationPlayer.playing) {
            const clipId =
              obj.animationPlayer.currentClipId || obj.animationPlayer.autoplayClipId;
            const clip = allAnims.find((a) => a.id === clipId);
            if (clip) {
              sampledSnapshot = sampleClipSnapshotAtTime(
                clip,
                playTime.elapsed * (obj.animationPlayer.speedScale || 1)
              );
            }
          }

          if (sampledSnapshot) {
            if (sampledSnapshot.position) {
              obj.transform.position = { ...sampledSnapshot.position };
            }
            if (sampledSnapshot.rotation) {
              obj.transform.rotation = { ...sampledSnapshot.rotation };
            }
            if (sampledSnapshot.scale) {
              obj.transform.scale = { ...sampledSnapshot.scale };
            }
            if (typeof sampledSnapshot.properties['active'] === 'boolean') {
              obj.active = sampledSnapshot.properties['active'];
            }
          }
        }

        // 3. Physics, Triggers & Skeletal Animation
        const hits = stepPhysicsWorld(
          playObjects,
          velocities,
          scaledDt,
          propsRef.current.dimension,
          cfg.gravity,
          cfg.physicsSubsteps
        );
        for (const pair of hits) {
          const instA = scriptInstances.get(pair.aId);
          const instB = scriptInstances.get(pair.bId);
          const bpA = blueprintInstances.get(pair.aId);
          const bpB = blueprintInstances.get(pair.bId);
          const pA = proxies.get(pair.aId);
          const pB = proxies.get(pair.bId);
          if (pair.isTrigger) {
            if (instA?.onTriggerEnter && pA && pB) instA.onTriggerEnter(pA, pB);
            if (instB?.onTriggerEnter && pA && pB) instB.onTriggerEnter(pB, pA);
            if (bpA?.onTriggerEnter && pA && pB) bpA.onTriggerEnter(pA, pB);
            if (bpB?.onTriggerEnter && pA && pB) bpB.onTriggerEnter(pB, pA);
          } else {
            if (instA?.onCollision && pA && pB) instA.onCollision(pA, pB);
            if (instB?.onCollision && pA && pB) instB.onCollision(pB, pA);
            if (bpA?.onCollision && pA && pB) bpA.onCollision(pA, pB);
            if (bpB?.onCollision && pA && pB) bpB.onCollision(pB, pA);
          }
        }

        mixers.forEach((entry) => {
          const playObj = playObjects.find((o) => o.id === entry.entityId);
          if (playObj?.animationTree?.enabled && playObj.animationTree.active) {
            const weights = evaluateAnimationTreeWeights(
              playObj.animationTree,
              propsRef.current.animations || []
            );
            const activeMap = new Map(weights.map((w) => [w.clipId, w]));
            entry.actions.forEach((act, key) => {
              const matched = activeMap.get(key);
              if (matched) {
                act.enabled = true;
                act.setEffectiveWeight(matched.weight);
                act.setEffectiveTimeScale(matched.speed || 1);
                if (!act.isRunning()) act.play();
              } else {
                act.setEffectiveWeight(0);
              }
            });
          }
          entry.mixer.update(scaledDt);
        });

        // 4. Sync Three.js nodes
        for (const obj of playObjects) {
          const node = objectMap.get(obj.id);
          if (!node) continue;
          node.visible = obj.active;
          node.position.set(
            obj.transform.position.x,
            obj.transform.position.y,
            obj.transform.position.z
          );
          node.rotation.set(
            THREE.MathUtils.degToRad(obj.transform.rotation.x),
            THREE.MathUtils.degToRad(obj.transform.rotation.y),
            THREE.MathUtils.degToRad(obj.transform.rotation.z)
          );
          node.scale.set(
            obj.transform.scale.x,
            obj.transform.scale.y,
            obj.transform.scale.z
          );
        }

        keysJustPressed.clear();
      } else if (!playingNow) {
        orbit.update();
      }

      // Select active camera (Game view uses scene's MainCamera if available)
      let renderCam: THREE.Camera = threeRef.current?.activeCam || perspCam;
      if (propsRef.current.viewMode === 'game') {
        const sourceList = playingNow ? playObjects : propsRef.current.sceneData.objects;
        const mainCamObj =
          sourceList.find((o) => o.active && o.camera?.isMain) ||
          sourceList.find((o) => o.active && o.camera);
        if (mainCamObj?.camera) {
          if (propsRef.current.dimension === '2D' || mainCamObj.camera.projection === 'orthographic') {
            orthoCam.position.set(
              mainCamObj.transform.position.x,
              mainCamObj.transform.position.y,
              mainCamObj.transform.position.z
            );
            renderCam = orthoCam;
          } else {
            gameCam.fov = mainCamObj.camera.fov || 55;
            gameCam.updateProjectionMatrix();
            gameCam.position.set(
              mainCamObj.transform.position.x,
              mainCamObj.transform.position.y,
              mainCamObj.transform.position.z
            );
            gameCam.rotation.set(
              THREE.MathUtils.degToRad(mainCamObj.transform.rotation.x),
              THREE.MathUtils.degToRad(mainCamObj.transform.rotation.y),
              THREE.MathUtils.degToRad(mainCamObj.transform.rotation.z)
            );
            renderCam = gameCam;
          }
        }
        gridHelper.visible = false;
        gizmoHelper.visible = false;
      } else {
        gridHelper.visible = propsRef.current.sceneData.environment.gridVisible && !playingNow;
        gizmoHelper.visible = !playingNow && propsRef.current.toolMode !== 'terrain';
      }

      // Dynamic chunk streaming LOD update for WorldPartition terrains
      let chunkStats = {
        activeChunks: 0,
        lod0: 0,
        lod1: 0,
        lod2: 0,
      };
      const sourceListForTerrain = playingNow ? playObjects : propsRef.current.sceneData.objects;
      const wpTerrain = sourceListForTerrain.find(
        (o) => o.active && o.terrain?.worldPartition?.enabled
      );
      if (wpTerrain?.terrain && threeRef.current?.worldStreamer) {
        chunkStats = threeRef.current.worldStreamer.update(
          renderCam.position,
          wpTerrain.terrain,
          wpTerrain.transform.position.y
        );
      }

      // Keep sky dome centered on camera so horizon never clips
      skyDome.position.copy(renderCam.position);

      const cfg = propsRef.current.projectSettings;
      const clusterStats = clusterEngine.evaluateLights(
        rootGroup,
        renderCam,
        cfg.renderMethod
      );

      const useComposer =
        hdrPipelineValid &&
        cfg.renderMethod !== 'compatibility' &&
        cfg.bloomEnabled &&
        renderer.domElement.width > 0 &&
        renderer.domElement.height > 0;

      if (useComposer) {
        renderPass.camera = renderCam;
        bloomPass.enabled = true;
        bloomPass.strength = Math.min(0.45, cfg.bloomIntensity);
        bloomPass.threshold = Math.max(1.35, cfg.bloomThreshold);
        composer.render(dt);
      } else {
        renderer.render(scene, renderCam);
      }

      // Smoothly update top-right 3D Axis Orientation Gizmo in real time
      const invQ = renderCam.quaternion.clone().invert();
      const vx = new THREE.Vector3(1, 0, 0).applyQuaternion(invQ);
      const vy = new THREE.Vector3(0, 1, 0).applyQuaternion(invQ);
      const vz = new THREE.Vector3(0, 0, 1).applyQuaternion(invQ);

      frameCounter++;
      metricTimer += dt;
      if (metricTimer >= 0.08) {
        setAxisCoords({
          x: { x: vx.x * 24, y: -vx.y * 24, z: vx.z },
          y: { x: vy.x * 24, y: -vy.y * 24, z: vy.z },
          z: { x: vz.x * 24, y: -vz.y * 24, z: vz.z },
        });
      }

      if (metricTimer >= 0.5) {
        const nextFps = Math.round(frameCounter / metricTimer);
        const calls = renderer.info.render.calls;
        const backendLabel = `${getRenderMethodLabel(cfg.renderMethod)}`;
        const lodSummary =
          chunkStats.activeChunks > 0
            ? `L0:${chunkStats.lod0} L1:${chunkStats.lod1} L2:${chunkStats.lod2}`
            : '';
        setHudStats({
          fps: nextFps,
          drawCalls: calls,
          clusters: clusterStats.activeClusters,
          backend: backendLabel,
          activeChunks: chunkStats.activeChunks,
          lodSummary,
        });
        propsRef.current.onMetrics({
          fps: nextFps,
          drawCalls: calls,
          triangles: renderer.info.render.triangles,
          objectCount: propsRef.current.sceneData.objects.length,
          activeClusters: clusterStats.activeClusters,
          visibleLights: clusterStats.visibleLights,
          culledLights: clusterStats.culledLights,
          activeChunks: chunkStats.activeChunks,
          loadedLodCounts: {
            lod0: chunkStats.lod0,
            lod1: chunkStats.lod1,
            lod2: chunkStats.lod2,
          },
          gpuBackend: `${backendLabel} · ${gpuInfo.webgpuSupported ? gpuInfo.webgpuBackendLabel : gpuInfo.rendererName}`,
        });

        frameCounter = 0;
        metricTimer = 0;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored
      );
      mixers.forEach((m) => m.mixer.stopAllAction());
      mixers.clear();
      threeRef.current?.worldStreamer?.dispose();
      if (currentEnvTexture) currentEnvTexture.dispose();
      skyDome.geometry.dispose();
      if (skyDome.material instanceof THREE.Material) skyDome.material.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      hdrTarget.dispose();
      composer.dispose();
      transformCtrl.dispose();
      orbit.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  // Rebuild scene when sceneData, materials, models, textures, animations, colliders or graphics settings change (when not playing)
  useEffect(() => {
    if (!isPlaying) {
      syncSceneRef.current();
    }
  }, [sceneData, materials, animations, models, textures, projectSettings, showColliders, isPlaying]);

  // Sync camera mode when dimension toggles
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    const nextCam = dimension === '2D' ? ctx.orthoCam : ctx.perspCam;
    ctx.activeCam = nextCam;
    ctx.orbit.object = nextCam;
    ctx.orbit.enableRotate = dimension === '3D';
    ctx.orbit.touches = {
      ONE: dimension === '3D' ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    if (dimension === '2D') {
      ctx.orthoCam.position.set(0, 1.5, 22);
      ctx.orbit.target.set(0, 1.5, 0);
    }
    ctx.orbit.update();
    ctx.transformCtrl.camera = nextCam;
  }, [dimension]);

  // Sync transform gizmo mode & selection
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    if (toolMode !== 'terrain') {
      ctx.transformCtrl.setMode(toolMode);
    }
    if (
      selectedId &&
      !isPlaying &&
      toolMode !== 'terrain' &&
      ctx.objectMap.has(selectedId)
    ) {
      ctx.transformCtrl.attach(ctx.objectMap.get(selectedId)!);
    } else {
      ctx.transformCtrl.detach();
    }
  }, [selectedId, toolMode, isPlaying]);

  useEffect(() => {
    if (focusTrigger > 0 && selectedId) {
      threeRef.current?.focusObject(selectedId);
    }
  }, [focusTrigger, selectedId]);

  const hasTerrain = sceneData.objects.some((o) => o.active && o.terrain);

  const axisItems = [
    { id: 'x' as const, label: 'X', color: '#ef4444', pt: axisCoords.x },
    { id: 'y' as const, label: 'Y', color: '#22c55e', pt: axisCoords.y },
    { id: 'z' as const, label: 'Z', color: '#3b82f6', pt: axisCoords.z },
  ].sort((a, b) => a.pt.z - b.pt.z);

  return (
    <div className="relative w-full h-full bg-[#070709] overflow-hidden select-none">
      {/* Isolated WebGL Mount */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#070709] text-zinc-300 text-sm">
          {webglError}
        </div>
      )}

      {/* Top-Left FPS, Draw Calls & GPU Pipeline Overlay */}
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
          className="absolute top-2.5 right-2.5 z-10 w-16 h-16 pointer-events-auto"
          title="Clique em X, Y ou Z para alinhar a câmera"
        >
          <svg viewBox="-34 -34 68 68" className="w-full h-full overflow-visible">
            <circle cx="0" cy="0" r="2.8" fill="#e4e4e7" />
            {axisItems.map((ax) => (
              <g
                key={ax.id}
                onClick={() => threeRef.current?.snapAxis(ax.id)}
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
    </div>
  );
};

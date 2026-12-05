export type DimensionMode = '3D' | '2D';

export type GeometryKind =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'capsule'
  | 'torus'
  | 'plane'
  | 'composite_character'
  | 'composite_crate'
  | 'composite_crystal'
  | 'composite_tree'
  | 'composite_car'
  | 'composite_door'
  | 'composite_stairs'
  | 'sprite2d'
  | 'imported_model';

export type ModelFormat = 'fbx' | 'obj' | 'gltf' | 'glb';

export type MetricScaleCategory =
  | 'auto'
  | 'humanoid'
  | 'car'
  | 'door'
  | 'stairs'
  | 'generic';

export interface ModelAsset {
  id: string;
  name: string;
  format: ModelFormat;
  dataUrl: string;
  fileSize: number;
  subMeshNames: string[];
  vertexCount: number;
  triangleCount: number;
  boneNames?: string[];
  animationClipNames?: string[];
  resourcePath?: string; // e.g. res://models/character.glb
  /** Raw unscaled bounding box size in original model file units */
  rawBoundsSize?: Vec3Tuple;
  /** Final real-world dimensions in meters after metricScaleFactor */
  metricBoundsSize?: Vec3Tuple;
  /** Detected real-world metric scale category */
  metricCategory?: MetricScaleCategory;
  /** Multiplier converting source file units into real-world meters */
  metricScaleFactor?: number;
  /** Detected riser/step count for stairs models (each step = 0.18m) */
  detectedStepCount?: number;
  /** Serialized companion .mtl file content for OBJ models */
  companionMtlText?: string;
  /** Normalized texture path / basename -> TextureAsset.id for external dependencies */
  textureMapIds?: Record<string, string>;
  /** Automatically extracted/paired MaterialAsset.id per sub-mesh name */
  defaultSubMeshMaterialIds?: Record<string, string>;
  /** Primary MaterialAsset.id auto-created from model materials/textures */
  primaryMaterialId?: string;
}

export interface TextureAsset {
  id: string;
  name: string;
  dataUrl: string;
  width?: number;
  height?: number;
  filter?: 'linear' | 'nearest';
  resourcePath?: string; // e.g. res://textures/albedo.png
}

export type LightKind = 'directional' | 'point' | 'spot' | 'hemisphere';

export type ShaderPreset =
  | 'standard'
  | 'fresnel'
  | 'hologram'
  | 'lava'
  | 'dissolve'
  | 'toon'
  | 'custom';

export type AnimationClipType =
  | 'none'
  | 'spin'
  | 'bob'
  | 'patrol_x'
  | 'patrol_z'
  | 'pulse';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface TransformComponent {
  position: Vec3Tuple;
  rotation: Vec3Tuple; // degrees
  scale: Vec3Tuple;
}

export interface MeshRendererComponent {
  geometry: GeometryKind;
  materialId: string;
  castShadow: boolean;
  receiveShadow: boolean;
  modelId?: string;
  textureId?: string;
  uvScale?: number;
  useModelMaterials?: boolean;
  normalizeScale?: boolean;
  importScale?: number;
  metricPreset?: MetricScaleCategory;
  doubleSided?: boolean;
  wireframe?: boolean;
  subMeshMaterials?: Record<string, string>;
  hiddenSubMeshes?: string[];
}

export interface LightComponent {
  kind: LightKind;
  color: string;
  groundColor?: string;
  intensity: number;
  distance: number;
  angle: number; // degrees for spotlight
  castShadow: boolean;
}

export interface CameraComponent {
  projection: 'perspective' | 'orthographic';
  fov: number;
  orthoSize: number;
  near: number;
  far: number;
  isMain: boolean;
}

export interface AxisFreezeFlags {
  x: boolean;
  y: boolean;
  z: boolean;
}

export interface RigidBodyComponent {
  enabled?: boolean;
  bodyType: 'dynamic' | 'static' | 'kinematic';
  mass: number;
  useGravity: boolean;
  drag: number;
  angularDrag?: number;
  bounciness: number;
  freezePosition?: AxisFreezeFlags;
  freezeRotation?: AxisFreezeFlags;
}

export type ColliderShape = 'box' | 'sphere' | 'capsule' | 'mesh_bounds';

export interface ColliderComponent {
  shape: ColliderShape;
  size: Vec3Tuple;
  radius: number;
  height?: number;
  offset?: Vec3Tuple;
  isTrigger: boolean;
  layer?: number; // 0..7
  collisionMask?: number; // bitmask default 255
  friction?: number; // 0..1
  bounciness?: number; // 0..1
}

export interface WorldPartitionConfig {
  enabled: boolean;
  totalSize: number; // e.g., 1024, 2048, 4096, 8192 meters
  chunkSize: number; // e.g., 64 or 128 meters
  segmentsPerChunk: number; // LOD0 segments per chunk side (e.g., 32 or 48)
  viewDistance: number; // max streaming radius in meters
  lodDistances: [number, number, number]; // [LOD0->LOD1, LOD1->LOD2, unload]
  chunks: Record<string, number[]>; // "cx_cz" -> heightDeltas array
}

export interface TerrainComponent {
  size: number;
  segments: number;
  heightScale: number;
  frequency: number;
  seed: number;
  heightDeltas: number[]; // length = (segments + 1)^2 (used when worldPartition is off)
  worldPartition?: WorldPartitionConfig;
}

export interface WaterComponent {
  size: number;
  waveSpeed: number;
  waveHeight: number;
  deepColor: string;
  shallowColor: string;
  opacity: number;
}

export interface VegetationComponent {
  count: number;
  spread: number;
  minScale: number;
  maxScale: number;
  windStrength: number;
  seed: number;
}

export interface AnimatorComponent {
  clip: AnimationClipType;
  speed: number;
  amplitude: number;
  playing: boolean;
  loop: boolean;
}

export type KeyframeInterpolation = 'nearest' | 'linear' | 'cubic' | 'smooth' | 'step';
export type AnimationLoopMode = 'none' | 'linear' | 'pingpong';
export type AnimationUpdateMode = 'continuous' | 'discrete' | 'capture';
export type AnimationTrackType =
  | 'position_3d'
  | 'rotation_3d'
  | 'scale_3d'
  | 'bone_pose'
  | 'property';

export interface BoneKeyframe {
  id?: string;
  time: number; // seconds
  rotation: Vec3Tuple; // local euler degrees (also stores valueVec3 for 3D transforms)
  position?: Vec3Tuple; // optional local offset / position_3d
  scale?: Vec3Tuple; // optional scale_3d
  valueNumber?: number; // numeric property value (e.g. light.intensity)
  valueBool?: boolean; // boolean property value (e.g. active)
  ease?: number; // Godot transition curve exponent (default 1.0)
}

export interface BoneAnimationTrack {
  id?: string;
  boneName: string; // bone name for 'bone_pose' OR node/property key for transform/property tracks
  trackType?: AnimationTrackType; // defaults to 'bone_pose' for legacy compatibility
  propertyPath?: string; // e.g. '.:position', '.:rotation', '.:scale', 'Skeleton3D:LeftUpperArm', '.:light.intensity'
  updateMode?: AnimationUpdateMode;
  interpolation?: KeyframeInterpolation;
  loopWrap?: boolean;
  muted?: boolean;
  keyframes: BoneKeyframe[];
}

export interface AnimationClipAsset {
  id: string;
  name: string;
  duration: number; // seconds
  fps: number;
  loop: boolean;
  loopMode?: AnimationLoopMode;
  interpolation: KeyframeInterpolation;
  source: 'keyframe' | 'model' | 'imported';
  tracks: BoneAnimationTrack[];
  resourcePath?: string; // e.g. res://animations/walk.anim.json
}

export interface SkeletonBonePose {
  rotation: Vec3Tuple; // degrees
  position?: Vec3Tuple;
}

export interface SkeletonRigComponent {
  enabled: boolean;
  rigType: 'biped' | 'imported';
  showSkeleton: boolean;
  activeClipId?: string;
  playing: boolean;
  loop: boolean;
  speed: number;
  bonePoses?: Record<string, SkeletonBonePose>;
}

export interface AnimationPlayerComponent {
  enabled: boolean;
  assignedClipIds: string[];
  currentClipId?: string;
  autoplayClipId?: string;
  speedScale: number;
  playing: boolean;
}

export type AnimationTreeRootType =
  | 'StateMachine'
  | 'BlendSpace1D'
  | 'BlendSpace2D'
  | 'BlendTree';

export interface AnimationStateNode {
  id: string;
  name: string;
  clipId: string;
  position: { x: number; y: number };
  speed: number;
}

export interface AnimationStateTransition {
  id: string;
  fromStateId: string;
  toStateId: string;
  switchMode: 'immediate' | 'sync' | 'at_end';
  xfadeTime: number; // seconds
  advanceCondition?: string;
}

export interface BlendPoint1D {
  id: string;
  clipId: string;
  value: number;
}

export interface BlendPoint2D {
  id: string;
  clipId: string;
  x: number;
  y: number;
}

export interface AnimationTreeComponent {
  enabled: boolean;
  active: boolean;
  rootType: AnimationTreeRootType;
  states: AnimationStateNode[];
  transitions: AnimationStateTransition[];
  entryStateId?: string;
  currentStateId?: string;
  blendSpace1D: {
    parameterName: string;
    minValue: number;
    maxValue: number;
    snap: number;
    points: BlendPoint1D[];
  };
  blendSpace2D: {
    parameterX: string;
    parameterY: string;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    points: BlendPoint2D[];
  };
  blendTree: {
    clipAId: string;
    clipBId: string;
    blendAmount: number; // 0..1
    timeScale: number;
  };
  parameters: Record<string, number | boolean>;
}

export interface ScriptComponent {
  scriptId: string;
  enabled: boolean;
}

export interface BlueprintComponent {
  blueprintId: string;
  enabled: boolean;
}

export interface GameObject {
  id: string;
  name: string;
  parentId: string | null;
  active: boolean;
  tag: string;
  transform: TransformComponent;
  mesh?: MeshRendererComponent;
  light?: LightComponent;
  camera?: CameraComponent;
  rigidbody?: RigidBodyComponent;
  collider?: ColliderComponent;
  terrain?: TerrainComponent;
  water?: WaterComponent;
  vegetation?: VegetationComponent;
  animator?: AnimatorComponent;
  skeletonRig?: SkeletonRigComponent;
  animationPlayer?: AnimationPlayerComponent;
  animationTree?: AnimationTreeComponent;
  script?: ScriptComponent;
  blueprint?: BlueprintComponent;
}

export interface MaterialShaderParams {
  speed?: number;
  scale?: number;
  rimPower?: number;
  cutoff?: number;
  secondaryColor?: string;
}

export interface MaterialAsset {
  id: string;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  emissive: string;
  emissiveIntensity: number;
  opacity: number;
  clearcoat: number;
  ior?: number;
  transmission?: number;
  sheen?: number;
  iridescence?: number;
  wireframe: boolean;
  doubleSided?: boolean;
  envMapIntensity?: number;
  mapTextureId?: string;
  normalMapTextureId?: string;
  normalScale?: number;
  roughnessMapTextureId?: string;
  metalnessMapTextureId?: string;
  aoMapTextureId?: string;
  emissiveMapTextureId?: string;
  uvRepeat?: { x: number; y: number };
  shaderPreset: ShaderPreset;
  shaderParams?: MaterialShaderParams;
  vertexShader: string;
  fragmentShader: string;
  resourcePath?: string;
}

export type ScriptLanguage = 'gdscript' | 'csharp' | 'javascript';

export interface ScriptAsset {
  id: string;
  name: string;
  language: ScriptLanguage;
  code: string;
  resourcePath?: string;
}

export type SkyPreset = 'day' | 'sunset' | 'night' | 'studio';

export interface EnvironmentSettings {
  skyPreset: SkyPreset;
  sunElevation: number; // degrees -10 to 90
  sunAzimuth: number; // degrees 0 to 360
  fogEnabled: boolean;
  fogDensity: number;
  fogColor: string;
  ambientIntensity: number;
  exposure: number;
  shadowsEnabled: boolean;
  gridVisible: boolean;
}

export interface SceneData {
  id: string;
  name: string;
  objects: GameObject[];
  environment: EnvironmentSettings;
  resourcePath?: string; // e.g. res://scenes/MainScene.tscn.json
}

export type ProjectTemplateId =
  | 'terrain_sandbox'
  | 'physics_platformer'
  | 'game_2d'
  | 'empty';

export interface ProjectInputBindings {
  moveLeft: string;
  moveRight: string;
  moveForward: string;
  moveBackward: string;
  jump: string;
  sprint: string;
  interact: string;
}

export type RenderMethod = 'forward_plus' | 'mobile' | 'compatibility';

// Native export targets ONLY (Android, iOS, Windows, Linux, macOS — NO Web)
export type NativePlatformId = 'android' | 'ios' | 'windows' | 'linux' | 'macos';

export interface NativeExportPreset {
  platform: NativePlatformId;
  enabled: boolean;
  appName: string;
  packageIdentifier: string; // e.g. com.estudiopixel.meujogo
  versionName: string;
  versionCode: number;
  architecture: 'arm64' | 'x86_64' | 'universal';
  graphicsApi: 'vulkan' | 'metal' | 'direct3d12' | 'opengl_es3';
  minOsVersion: string; // e.g. Android API 24, iOS 15.0, Windows 10, macOS 12.0, Ubuntu 22.04
  fullscreen: boolean;
  orientation: 'landscape' | 'portrait' | 'sensor';
  compressAssets: boolean;
  stripDebugSymbols: boolean;
  customArgs?: string;
}

export interface ProjectSettings {
  companyName: string;
  version: string;
  gameIcon?: string; // data URL used as the icon/logo of exported games
  localPath: string;
  autoSave: boolean;
  defaultScriptLanguage: ScriptLanguage;
  renderMethod: RenderMethod;
  targetResolution: 'Free' | '1080p' | '720p' | '1440p';
  targetFps: 30 | 60 | 120;
  antialias: boolean;
  pixelRatio: 1 | 1.5 | 2;
  shadowMapSize: 512 | 1024 | 2048;
  toneMapping: 'agx' | 'aces' | 'neutral' | 'linear';
  ssaoEnabled: boolean;
  ssaoIntensity: number;
  bloomEnabled: boolean;
  bloomIntensity: number;
  bloomThreshold: number;
  gravity: Vec3Tuple;
  fixedTimeStep: number;
  timeScale: number;
  physicsSubsteps: number;
  input: ProjectInputBindings;
  showHudInBuild: boolean;
  fullscreenOnStart: boolean;
  exportPresets?: Record<NativePlatformId, NativeExportPreset>;
}

export type EnginePluginLanguage = 'gdscript' | 'javascript';

export interface EnginePluginFile {
  path: string;
  content: string;
}

export interface EnginePluginAsset {
  id: string;
  slug: string; // res://addons/<slug>/plugin.cfg
  name: string;
  description: string;
  author: string;
  version: string;
  scriptPath: string; // e.g. plugin.gd or plugin.js
  language: EnginePluginLanguage;
  enabled: boolean;
  cfgSource: string;
  scriptCode: string;
  extraFiles?: EnginePluginFile[];
  installedAt: string;
}

export type BlueprintPinKind =
  | 'exec'
  | 'float'
  | 'bool'
  | 'string'
  | 'vec3';

export type BlueprintNodeType =
  | 'EventBeginPlay'
  | 'EventTick'
  | 'EventOnKey'
  | 'EventOnCollision'
  | 'Branch'
  | 'AddActorLocalOffset'
  | 'AddActorWorldRotation'
  | 'SetActorScale3D'
  | 'AddImpulse'
  | 'SetActorActive'
  | 'PrintString'
  | 'GetActorLocation'
  | 'GetInputAxis'
  | 'IsKeyDown'
  | 'MultiplyFloat'
  | 'AddFloat'
  | 'CompareFloat'
  | 'SineTime'
  | 'MakeVector3';

export interface BlueprintNode {
  id: string;
  type: BlueprintNodeType;
  x: number;
  y: number;
  inputs: Record<string, string | number | boolean>;
}

export interface BlueprintConnection {
  id: string;
  fromNodeId: string;
  fromPin: string;
  toNodeId: string;
  toPin: string;
  kind: BlueprintPinKind;
}

export interface BlueprintAsset {
  id: string;
  name: string;
  nodes: BlueprintNode[];
  connections: BlueprintConnection[];
  resourcePath?: string;
}

export interface ProjectFileEntry {
  /** Normalized virtual resource path, e.g. res://scenes/main.tscn or res://project.godot */
  path: string;
  mimeType: string;
  encoding: 'utf8' | 'base64';
  content: string;
  size: number;
  updatedAt: string;
}

export interface ProjectData {
  id: string;
  name: string;
  description: string;
  dimension: DimensionMode;
  template: ProjectTemplateId;
  createdAt: string;
  updatedAt: string;
  scenes: SceneData[];
  activeSceneId: string;
  materials: MaterialAsset[];
  scripts: ScriptAsset[];
  blueprints?: BlueprintAsset[];
  animations?: AnimationClipAsset[];
  models?: ModelAsset[];
  textures?: TextureAsset[];
  plugins?: EnginePluginAsset[];
  /** Lossless virtual filesystem preserving every raw file from Godot 4 / .bm imports */
  projectFiles?: ProjectFileEntry[];
  settings?: ProjectSettings;
}

export interface ConsoleLogEntry {
  id: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  timestamp: string;
  source?: string;
}

export type TransformToolMode = 'translate' | 'rotate' | 'scale' | 'terrain';
export type TerrainBrushMode = 'raise' | 'lower' | 'smooth' | 'flatten';

export interface EngineViewportMetrics {
  fps: number;
  drawCalls: number;
  triangles: number;
  objectCount: number;
  activeClusters?: number;
  visibleLights?: number;
  culledLights?: number;
  gpuBackend?: string;
  activeChunks?: number;
  loadedLodCounts?: { lod0: number; lod1: number; lod2: number };
}

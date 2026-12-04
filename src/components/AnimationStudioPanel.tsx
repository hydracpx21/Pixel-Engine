import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Box,
  Copy,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  Key,
  Layers,
  Magnet,
  Maximize2,
  Move,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Sliders,
  Spline,
  Square,
  Trash2,
  Upload,
  UserPlus,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PixelTabBar } from './PixelTabBar';
import { PixelSelect } from './PixelSelect';
import {
  AnimationClipAsset,
  AnimationLoopMode,
  AnimationStateNode,
  AnimationTrackType,
  AnimationTreeRootType,
  BoneAnimationTrack,
  BoneKeyframe,
  GameObject,
  KeyframeInterpolation,
  MaterialAsset,
  ModelAsset,
  TextureAsset,
  Vec3Tuple,
} from '../types/engine';
import {
  applyBonePosesToNode,
  blendClipSnapshots,
  buildRiggedHumanoidNode,
  ClipSampleSnapshot,
  createDefaultAnimationPlayer,
  createDefaultAnimationTree,
  evaluateAnimationTreeWeights,
  HUMANOID_BONE_SPECS,
  importAnimationJsonFile,
  resolveEffectiveInterpolation,
  resolveEffectiveLoopMode,
  sampleClipSnapshotAtTime,
  wrapAnimationTime,
} from '../engine/skeletalAnimation';
import { buildImportedModelNode, getOrLoadTextureAsset, getOrParseModelAsset } from '../engine/modelLoader';
import { buildCompositeGeometryNode, buildThreeMaterial } from '../engine/threeBuilders';

interface AnimationStudioPanelProps {
  selectedObject: GameObject | null;
  allObjects: GameObject[];
  animations: AnimationClipAsset[];
  materials: MaterialAsset[];
  models: ModelAsset[];
  textures: TextureAsset[];
  onSelectObject: (id: string) => void;
  onUpdateObject: (updated: GameObject) => void;
  onCreateRiggedCharacter: () => void;
  onUpsertClip: (clip: AnimationClipAsset) => void;
  onDeleteClip: (clipId: string) => void;
  onBackToViewport?: () => void;
  onLog: (level: 'info' | 'warn' | 'error', message: string) => void;
}

type StudioSubMode = 'player' | 'tree';
type TimelineSubView = 'dopesheet' | 'curves';

function trackIdOf(track: BoneAnimationTrack, index: number): string {
  return track.id || `${track.trackType || 'bone_pose'}:${track.boneName}:${index}`;
}

function getTrackLabel(track: BoneAnimationTrack): string {
  if (track.propertyPath) return track.propertyPath;
  const t = track.trackType || 'bone_pose';
  if (t === 'position_3d') return '.:position';
  if (t === 'rotation_3d') return '.:rotation';
  if (t === 'scale_3d') return '.:scale';
  if (t === 'property') return `.:${track.boneName}`;
  return `Skeleton3D:${track.boneName}`;
}

function getKeyframeVec3(kf: BoneKeyframe, type: AnimationTrackType): Vec3Tuple {
  if (type === 'position_3d') return kf.position || kf.rotation || { x: 0, y: 0, z: 0 };
  if (type === 'scale_3d') return kf.scale || kf.rotation || { x: 1, y: 1, z: 1 };
  return kf.rotation || { x: 0, y: 0, z: 0 };
}

export const AnimationStudioPanel: React.FC<AnimationStudioPanelProps> = ({
  selectedObject,
  allObjects,
  animations,
  materials,
  models,
  textures,
  onSelectObject,
  onUpdateObject,
  onCreateRiggedCharacter,
  onUpsertClip,
  onDeleteClip,
  onBackToViewport,
  onLog,
}) => {
  const riggedObjects = useMemo(
    () => allObjects.filter((o) => o.skeletonRig || o.animationPlayer || o.animationTree),
    [allObjects]
  );

  const activeObj = useMemo(() => {
    if (selectedObject) return selectedObject;
    return riggedObjects[0] || allObjects[0] || null;
  }, [selectedObject, riggedObjects, allObjects]);

  const [subMode, setSubMode] = useState<StudioSubMode>('player');
  const [timelineView, setTimelineView] = useState<TimelineSubView>('dopesheet');
  const [activeClipId, setActiveClipId] = useState<string>(
    activeObj?.animationPlayer?.currentClipId ||
      activeObj?.skeletonRig?.activeClipId ||
      animations[0]?.id ||
      ''
  );
  const [selectedBone, setSelectedBone] = useState<string>('Hips');
  const [selectedTrackKey, setSelectedTrackKey] = useState<string>('');
  const [selectedKfIndex, setSelectedKfIndex] = useState<number | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [playDirection, setPlayDirection] = useState<1 | -1>(1);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [autoKey, setAutoKey] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [showSkeletonOverlay, setShowSkeletonOverlay] = useState(true);
  const [addTrackOpen, setAddTrackOpen] = useState(false);

  // StateMachine graph interaction state
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [connectingFromStateId, setConnectingFromStateId] = useState<string | null>(null);
  const [draggingStateId, setDraggingStateId] = useState<string | null>(null);
  const [xfadeProgress, setXfadeProgress] = useState<{
    fromClipId: string;
    toClipId: string;
    elapsed: number;
    duration: number;
  } | null>(null);

  // Timeline keyframe drag state
  const [draggingKeyframe, setDraggingKeyframe] = useState<{
    trackIdx: number;
    kfIdx: number;
  } | null>(null);

  const mountRef = useRef<HTMLDivElement>(null);
  const animImportRef = useRef<HTMLInputElement>(null);
  const timelineLaneRef = useRef<HTMLDivElement>(null);
  const smCanvasRef = useRef<HTMLDivElement>(null);
  const bs2dCanvasRef = useRef<HTMLDivElement>(null);
  const [draggingBs2d, setDraggingBs2d] = useState(false);

  const activeClip = useMemo(
    () => animations.find((a) => a.id === activeClipId) || animations[0] || null,
    [animations, activeClipId]
  );

  useEffect(() => {
    const pref =
      activeObj?.animationPlayer?.currentClipId || activeObj?.skeletonRig?.activeClipId;
    if (pref && animations.some((a) => a.id === pref)) {
      setActiveClipId(pref);
    }
  }, [activeObj?.id, activeObj?.animationPlayer?.currentClipId, activeObj?.skeletonRig?.activeClipId, animations]);

  // Ensure selectedTrackKey points to a valid track in activeClip
  useEffect(() => {
    if (!activeClip || activeClip.tracks.length === 0) {
      setSelectedTrackKey('');
      setSelectedKfIndex(null);
      return;
    }
    const found = activeClip.tracks.some(
      (t, i) => trackIdOf(t, i) === selectedTrackKey
    );
    if (!found) {
      setSelectedTrackKey(trackIdOf(activeClip.tracks[0], 0));
      setSelectedKfIndex(null);
    }
  }, [activeClip, selectedTrackKey]);

  const selectedTrackIndex = useMemo(() => {
    if (!activeClip) return -1;
    return activeClip.tracks.findIndex(
      (t, i) => trackIdOf(t, i) === selectedTrackKey
    );
  }, [activeClip, selectedTrackKey]);

  const selectedTrack =
    selectedTrackIndex >= 0 && activeClip
      ? activeClip.tracks[selectedTrackIndex]
      : null;

  // Imported model bones if active object uses an imported rigged model
  const activeImportedModel = useMemo(() => {
    if (activeObj?.mesh?.geometry === 'imported_model' && activeObj.mesh.modelId) {
      return models.find((m) => m.id === activeObj.mesh!.modelId) || null;
    }
    return null;
  }, [activeObj, models]);

  const availableBones = useMemo(() => {
    if (activeImportedModel?.boneNames && activeImportedModel.boneNames.length > 0) {
      return activeImportedModel.boneNames.map((name) => ({ name, label: name }));
    }
    return HUMANOID_BONE_SPECS.map((b) => ({ name: b.name, label: b.label }));
  }, [activeImportedModel]);

  // Evaluate AnimationTree active weights
  const treeEvaluatedWeights = useMemo(() => {
    if (!activeObj?.animationTree?.enabled || !activeObj.animationTree.active) return [];
    return evaluateAnimationTreeWeights(activeObj.animationTree, animations);
  }, [activeObj?.animationTree, animations]);

  // Compute live preview snapshot (AnimationPlayer clip or AnimationTree blended)
  const activeSnapshot: ClipSampleSnapshot = useMemo(() => {
    if (subMode === 'tree' && activeObj?.animationTree?.enabled && activeObj.animationTree.active) {
      if (xfadeProgress && xfadeProgress.duration > 0) {
        const cFrom = animations.find((a) => a.id === xfadeProgress.fromClipId);
        const cTo = animations.find((a) => a.id === xfadeProgress.toClipId);
        const alpha = Math.max(0, Math.min(1, xfadeProgress.elapsed / xfadeProgress.duration));
        const items: Array<{ snapshot: ClipSampleSnapshot; weight: number }> = [];
        if (cFrom) items.push({ snapshot: sampleClipSnapshotAtTime(cFrom, currentTime), weight: 1 - alpha });
        if (cTo) items.push({ snapshot: sampleClipSnapshotAtTime(cTo, currentTime), weight: alpha });
        if (items.length > 0) return blendClipSnapshots(items);
      }

      const items = treeEvaluatedWeights
        .map((w) => {
          const clip = animations.find((a) => a.id === w.clipId);
          if (!clip) return null;
          return {
            snapshot: sampleClipSnapshotAtTime(clip, currentTime * (w.speed || 1)),
            weight: w.weight,
          };
        })
        .filter((x): x is { snapshot: ClipSampleSnapshot; weight: number } => Boolean(x));
      if (items.length > 0) return blendClipSnapshots(items);
    }

    if (activeClip) {
      const sampled = sampleClipSnapshotAtTime(activeClip, currentTime);
      return {
        ...sampled,
        bonePoses: {
          ...sampled.bonePoses,
          ...(isPlayingPreview ? {} : activeObj?.skeletonRig?.bonePoses || {}),
        },
      };
    }

    return {
      bonePoses: activeObj?.skeletonRig?.bonePoses || {},
      properties: {},
    };
  }, [
    subMode,
    activeObj?.animationTree,
    activeObj?.skeletonRig?.bonePoses,
    xfadeProgress,
    treeEvaluatedWeights,
    animations,
    activeClip,
    currentTime,
    isPlayingPreview,
  ]);

  // Playback loop (supports forward/reverse + loopMode none/linear/pingpong + xfade)
  useEffect(() => {
    if (!isPlayingPreview) return;
    let last = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (xfadeProgress) {
        setXfadeProgress((prev) => {
          if (!prev) return null;
          const nextElapsed = prev.elapsed + dt;
          if (nextElapsed >= prev.duration) return null;
          return { ...prev, elapsed: nextElapsed };
        });
      }

      const speedScale = activeObj?.animationPlayer?.speedScale ?? activeObj?.skeletonRig?.speed ?? 1;
      const dur = activeClip?.duration || 2.0;
      const loopMode = activeClip ? resolveEffectiveLoopMode(activeClip) : 'linear';

      setCurrentTime((prev) => {
        const next = prev + dt * speedScale * playDirection;
        if (loopMode === 'none') {
          if (playDirection > 0 && next >= dur) {
            setIsPlayingPreview(false);
            return dur;
          }
          if (playDirection < 0 && next <= 0) {
            setIsPlayingPreview(false);
            return 0;
          }
          return Math.max(0, Math.min(dur, next));
        }
        return ((next % dur) + dur) % dur;
      });

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [
    isPlayingPreview,
    playDirection,
    activeClip,
    activeObj?.animationPlayer?.speedScale,
    activeObj?.skeletonRig?.speed,
    xfadeProgress !== null,
  ]);

  // Dedicated Three.js WebGL2 Live Preview Canvas rendering the REAL active object
  const previewRef = useRef<{
    scene: THREE.Scene;
    targetRoot: THREE.Object3D;
    helper: THREE.SkeletonHelper | null;
    orbit: OrbitControls;
    camera: THREE.PerspectiveCamera;
  } | null>(null);

  const [modelParseTick, setModelParseTick] = useState(0);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#141821');

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.05, 150);
    camera.position.set(2.4, 1.8, 3.4);

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.target.set(0, 0.9, 0);
    orbit.update();

    const grid = new THREE.GridHelper(10, 20, '#64748b', '#272f3f');
    scene.add(grid);

    const axes = new THREE.AxesHelper(0.75);
    axes.position.set(0, 0.01, 0);
    scene.add(axes);

    const hemi = new THREE.HemisphereLight('#e2e8f0', '#272a36', 1.3);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#fff7eb', 2.0);
    keyLight.position.set(4, 7, 5);
    keyLight.castShadow = true;
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#93c5fd', 0.8);
    rimLight.position.set(-4, 3, -4);
    scene.add(rimLight);

    const targetRoot = new THREE.Group();
    scene.add(targetRoot);

    let helper: THREE.SkeletonHelper | null = null;
    const matAsset = activeObj?.mesh
      ? materials.find((m) => m.id === activeObj.mesh!.materialId)
      : materials[0];
    const texAsset = activeObj?.mesh?.textureId
      ? textures.find((t) => t.id === activeObj.mesh!.textureId)
      : undefined;
    const threeTex = texAsset
      ? getOrLoadTextureAsset(texAsset, activeObj?.mesh?.uvScale ?? 1, () =>
          setModelParseTick((c) => c + 1)
        )
      : null;
    const threeMat = buildThreeMaterial(matAsset, [], {
      texture: threeTex,
      doubleSided: activeObj?.mesh?.doubleSided,
      wireframe: activeObj?.mesh?.wireframe,
    });

    if (activeObj?.mesh?.geometry === 'imported_model' && activeObj.mesh.modelId) {
      const mAsset = models.find((m) => m.id === activeObj.mesh!.modelId);
      if (mAsset) {
        const parsed = getOrParseModelAsset(mAsset, () =>
          setModelParseTick((c) => c + 1)
        );
        if (parsed) {
          const importedNode = buildImportedModelNode(
            parsed,
            activeObj.mesh,
            materials,
            textures,
            [],
            () => setModelParseTick((c) => c + 1)
          );
          targetRoot.add(importedNode);
          if (parsed.boneNames.length > 0 || activeObj.skeletonRig) {
            helper = new THREE.SkeletonHelper(importedNode);
            helper.visible = showSkeletonOverlay;
            targetRoot.add(helper);
          }
          orbit.target.set(0, 0.8, 0);
        }
      }
    } else if (activeObj?.skeletonRig || !activeObj?.mesh) {
      const built = buildRiggedHumanoidNode(threeMat, showSkeletonOverlay);
      targetRoot.add(built.rootGroup);
      helper = built.helper;
      orbit.target.set(0, 0.95, 0);
    } else {
      const geomNode = buildCompositeGeometryNode(
        activeObj.mesh.geometry,
        threeMat,
        true,
        true
      );
      targetRoot.add(geomNode);
      orbit.target.set(0, 0.5, 0);
    }

    previewRef.current = { scene, targetRoot, helper, orbit, camera };

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const cw = Math.max(1, container.clientWidth);
      const ch = Math.max(1, container.clientHeight);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch, false);
    });
    resizeObs.observe(container);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      orbit.update();
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      resizeObs.disconnect();
      orbit.dispose();
      renderer.dispose();
      previewRef.current = null;
    };
  }, [
    activeObj?.id,
    activeObj?.mesh?.geometry,
    activeObj?.mesh?.modelId,
    activeObj?.mesh?.materialId,
    activeObj?.mesh?.textureId,
    Boolean(activeObj?.skeletonRig),
    materials,
    models,
    textures,
    modelParseTick,
  ]);

  // Apply live animation snapshot (bones + position/rotation/scale + skeleton visibility)
  useEffect(() => {
    const refs = previewRef.current;
    if (!refs) return;
    if (refs.helper) {
      refs.helper.visible = showSkeletonOverlay;
    }

    refs.targetRoot.traverse((obj) => {
      if (obj instanceof THREE.Bone) {
        obj.rotation.set(0, 0, 0);
        const spec = HUMANOID_BONE_SPECS.find((s) => s.name === obj.name);
        if (spec) obj.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
      }
    });
    applyBonePosesToNode(refs.targetRoot, activeSnapshot.bonePoses);

    const baseRot = activeObj?.transform.rotation || { x: 0, y: 0, z: 0 };
    const baseScl = activeObj?.transform.scale || { x: 1, y: 1, z: 1 };
    const pos = activeSnapshot.position || { x: 0, y: 0, z: 0 };
    const rot = activeSnapshot.rotation || baseRot;
    const scl = activeSnapshot.scale || baseScl;

    // Preview relative delta for position so object stays framed near origin if base position is far
    const basePos = activeObj?.transform.position || { x: 0, y: 0, z: 0 };
    const relPos = activeSnapshot.position
      ? {
          x: pos.x - basePos.x,
          y: pos.y - basePos.y,
          z: pos.z - basePos.z,
        }
      : { x: 0, y: 0, z: 0 };

    refs.targetRoot.position.set(relPos.x, relPos.y, relPos.z);
    refs.targetRoot.rotation.set(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z)
    );
    refs.targetRoot.scale.set(scl.x, scl.y, scl.z);

    if (typeof activeSnapshot.properties['active'] === 'boolean') {
      refs.targetRoot.visible = activeSnapshot.properties['active'];
    } else {
      refs.targetRoot.visible = true;
    }
  }, [activeSnapshot, showSkeletonOverlay, activeObj?.transform]);

  // Snap helper
  const snapTime = (raw: number): number => {
    const dur = activeClip?.duration || 2.0;
    const clamped = Math.max(0, Math.min(dur, raw));
    if (!snapEnabled || !activeClip) return Number(clamped.toFixed(3));
    const step = 1 / Math.max(1, activeClip.fps || 30);
    return Number((Math.round(clamped / step) * step).toFixed(3));
  };

  // Ensure AnimationPlayer component exists when interacting
  const ensureAnimationPlayer = (obj: GameObject): GameObject => {
    if (obj.animationPlayer) return obj;
    return {
      ...obj,
      animationPlayer: createDefaultAnimationPlayer(animations),
    };
  };

  // Insert/Update a keyframe on any Godot track type
  const upsertTrackKeyframe = (
    trackType: AnimationTrackType,
    boneOrProp: string,
    propertyPath: string,
    payload: Partial<BoneKeyframe>,
    timeOverride?: number
  ) => {
    if (!activeClip) return;
    const t = snapTime(timeOverride ?? currentTime);
    const nextTracks = [...activeClip.tracks];
    let idx = nextTracks.findIndex(
      (tr) =>
        (tr.trackType || 'bone_pose') === trackType &&
        (tr.propertyPath === propertyPath || tr.boneName === boneOrProp)
    );

    const newKf: BoneKeyframe = {
      id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      time: t,
      rotation: payload.rotation || { x: 0, y: 0, z: 0 },
      ...(payload.position ? { position: payload.position } : {}),
      ...(payload.scale ? { scale: payload.scale } : {}),
      ...(typeof payload.valueNumber === 'number'
        ? { valueNumber: payload.valueNumber }
        : {}),
      ...(typeof payload.valueBool === 'boolean'
        ? { valueBool: payload.valueBool }
        : {}),
      ease: payload.ease ?? 1.0,
    };

    if (idx >= 0) {
      const kfs = nextTracks[idx].keyframes.filter((k) => Math.abs(k.time - t) > 0.015);
      kfs.push(newKf);
      kfs.sort((a, b) => a.time - b.time);
      nextTracks[idx] = { ...nextTracks[idx], keyframes: kfs };
    } else {
      const newTrack: BoneAnimationTrack = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        boneName: boneOrProp,
        trackType,
        propertyPath,
        updateMode: trackType === 'property' ? 'discrete' : 'continuous',
        keyframes: [newKf],
      };
      nextTracks.push(newTrack);
      idx = nextTracks.length - 1;
      setSelectedTrackKey(trackIdOf(newTrack, idx));
    }

    onUpsertClip({ ...activeClip, tracks: nextTracks });
    onLog('info', `Keyframe gravado em "${propertyPath}" @ ${t.toFixed(2)}s.`);
  };

  // Quick add track without keyframes yet
  const handleAddEmptyTrack = (
    trackType: AnimationTrackType,
    boneOrProp: string,
    propertyPath: string
  ) => {
    setAddTrackOpen(false);
    if (!activeClip) return;
    const exists = activeClip.tracks.findIndex(
      (tr) =>
        (tr.trackType || 'bone_pose') === trackType &&
        (tr.propertyPath === propertyPath || tr.boneName === boneOrProp)
    );
    if (exists >= 0) {
      setSelectedTrackKey(trackIdOf(activeClip.tracks[exists], exists));
      return;
    }

    const baseVec =
      trackType === 'position_3d'
        ? activeObj?.transform.position || { x: 0, y: 0, z: 0 }
        : trackType === 'rotation_3d'
        ? activeObj?.transform.rotation || { x: 0, y: 0, z: 0 }
        : trackType === 'scale_3d'
        ? activeObj?.transform.scale || { x: 1, y: 1, z: 1 }
        : { x: 0, y: 0, z: 0 };

    const initialKf: BoneKeyframe = {
      id: `kf_${Date.now()}`,
      time: 0,
      rotation: trackType === 'rotation_3d' || trackType === 'bone_pose' ? { ...baseVec } : { x: 0, y: 0, z: 0 },
      ...(trackType === 'position_3d' ? { position: { ...baseVec } } : {}),
      ...(trackType === 'scale_3d' ? { scale: { ...baseVec } } : {}),
      ...(trackType === 'property' && boneOrProp === 'active'
        ? { valueBool: activeObj?.active ?? true }
        : {}),
      ...(trackType === 'property' && boneOrProp === 'light.intensity'
        ? { valueNumber: activeObj?.light?.intensity ?? 2.0 }
        : {}),
      ease: 1.0,
    };

    const newTrack: BoneAnimationTrack = {
      id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      boneName: boneOrProp,
      trackType,
      propertyPath,
      updateMode: trackType === 'property' ? 'discrete' : 'continuous',
      keyframes: [initialKf],
    };

    const nextTracks = [...activeClip.tracks, newTrack];
    onUpsertClip({ ...activeClip, tracks: nextTracks });
    setSelectedTrackKey(trackIdOf(newTrack, nextTracks.length - 1));
    setSelectedKfIndex(0);
  };

  // Dragging keyframe horizontally along track timeline
  useEffect(() => {
    if (!draggingKeyframe || !activeClip) return;
    const onMove = (e: PointerEvent) => {
      const lane = timelineLaneRef.current;
      if (!lane) return;
      const rect = lane.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const newTime = snapTime(frac * activeClip.duration);

      const nextTracks = activeClip.tracks.map((tr, ti) => {
        if (ti !== draggingKeyframe.trackIdx) return tr;
        const nextKfs = tr.keyframes.map((kf, ki) =>
          ki === draggingKeyframe.kfIdx ? { ...kf, time: newTime } : kf
        );
        return { ...tr, keyframes: nextKfs };
      });
      onUpsertClip({ ...activeClip, tracks: nextTracks });
      setCurrentTime(newTime);
    };
    const onUp = () => {
      if (activeClip) {
        const nextTracks = activeClip.tracks.map((tr, ti) =>
          ti === draggingKeyframe.trackIdx
            ? { ...tr, keyframes: [...tr.keyframes].sort((a, b) => a.time - b.time) }
            : tr
        );
        onUpsertClip({ ...activeClip, tracks: nextTracks });
      }
      setDraggingKeyframe(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingKeyframe, activeClip, snapEnabled]);

  // StateMachine node drag
  useEffect(() => {
    if (!draggingStateId || !activeObj?.animationTree) return;
    const tree = activeObj.animationTree;
    const onMove = (e: PointerEvent) => {
      const box = smCanvasRef.current?.getBoundingClientRect();
      if (!box) return;
      const nx = Math.max(20, Math.min(box.width - 140, e.clientX - box.left - 60));
      const ny = Math.max(16, Math.min(box.height - 64, e.clientY - box.top - 24));
      onUpdateObject({
        ...activeObj,
        animationTree: {
          ...tree,
          states: tree.states.map((s) =>
            s.id === draggingStateId ? { ...s, position: { x: Math.round(nx), y: Math.round(ny) } } : s
          ),
        },
      });
    };
    const onUp = () => setDraggingStateId(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingStateId, activeObj]);

  // BlendSpace2D drag
  useEffect(() => {
    if (!draggingBs2d || !activeObj?.animationTree) return;
    const tree = activeObj.animationTree;
    const updatePos = (clientX: number, clientY: number) => {
      const box = bs2dCanvasRef.current?.getBoundingClientRect();
      if (!box) return;
      const fx = Math.max(0, Math.min(1, (clientX - box.left) / Math.max(1, box.width)));
      const fy = Math.max(0, Math.min(1, 1 - (clientY - box.top) / Math.max(1, box.height)));
      const vx =
        tree.blendSpace2D.minX +
        fx * (tree.blendSpace2D.maxX - tree.blendSpace2D.minX);
      const vy =
        tree.blendSpace2D.minY +
        fy * (tree.blendSpace2D.maxY - tree.blendSpace2D.minY);
      onUpdateObject({
        ...activeObj,
        animationTree: {
          ...tree,
          parameters: {
            ...tree.parameters,
            [tree.blendSpace2D.parameterX]: Number(vx.toFixed(2)),
            [tree.blendSpace2D.parameterY]: Number(vy.toFixed(2)),
          },
        },
      });
    };
    const onMove = (e: PointerEvent) => updatePos(e.clientX, e.clientY);
    const onUp = () => setDraggingBs2d(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingBs2d, activeObj]);

  // Scrubbing ruler helper
  const scrubTimelineAtPointer = (clientX: number) => {
    if (!activeClip || !timelineLaneRef.current) return;
    const rect = timelineLaneRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    setIsPlayingPreview(false);
    setCurrentTime(snapTime(frac * activeClip.duration));
  };

  // Active Track / Bone current values for Inspector
  const activeBoneRot: Vec3Tuple = activeSnapshot.bonePoses[selectedBone]?.rotation || {
    x: 0,
    y: 0,
    z: 0,
  };

  const selectedTrackType: AnimationTrackType = selectedTrack?.trackType || 'bone_pose';
  const activeTrackValueVec3: Vec3Tuple = useMemo(() => {
    if (!selectedTrack) return activeBoneRot;
    if (selectedTrackType === 'bone_pose') {
      return activeSnapshot.bonePoses[selectedTrack.boneName]?.rotation || { x: 0, y: 0, z: 0 };
    }
    if (selectedTrackType === 'position_3d') {
      return activeSnapshot.position || activeObj?.transform.position || { x: 0, y: 0, z: 0 };
    }
    if (selectedTrackType === 'rotation_3d') {
      return activeSnapshot.rotation || activeObj?.transform.rotation || { x: 0, y: 0, z: 0 };
    }
    if (selectedTrackType === 'scale_3d') {
      return activeSnapshot.scale || activeObj?.transform.scale || { x: 1, y: 1, z: 1 };
    }
    return { x: 0, y: 0, z: 0 };
  }, [selectedTrack, selectedTrackType, activeSnapshot, activeObj, activeBoneRot]);

  const handleEditTrackVectorAxis = (axis: 'x' | 'y' | 'z', val: number) => {
    if (!activeObj) return;
    const nextVec = { ...activeTrackValueVec3, [axis]: val };

    if (!selectedTrack || selectedTrackType === 'bone_pose') {
      const targetBone = selectedTrack?.boneName || selectedBone;
      const prevRig = activeObj.skeletonRig || {
        enabled: true,
        rigType: 'biped' as const,
        showSkeleton: true,
        playing: true,
        loop: true,
        speed: 1,
      };
      onUpdateObject({
        ...activeObj,
        skeletonRig: {
          ...prevRig,
          bonePoses: {
            ...(prevRig.bonePoses || {}),
            [targetBone]: { rotation: nextVec },
          },
        },
      });
      if (autoKey && activeClip) {
        upsertTrackKeyframe('bone_pose', targetBone, `Skeleton3D:${targetBone}`, {
          rotation: nextVec,
        });
      }
    } else if (selectedTrackType === 'position_3d') {
      if (autoKey && activeClip) {
        upsertTrackKeyframe('position_3d', 'position', '.:position', {
          position: nextVec,
          rotation: nextVec,
        });
      } else {
        onUpdateObject({
          ...activeObj,
          transform: { ...activeObj.transform, position: nextVec },
        });
      }
    } else if (selectedTrackType === 'rotation_3d') {
      if (autoKey && activeClip) {
        upsertTrackKeyframe('rotation_3d', 'rotation', '.:rotation', {
          rotation: nextVec,
        });
      } else {
        onUpdateObject({
          ...activeObj,
          transform: { ...activeObj.transform, rotation: nextVec },
        });
      }
    } else if (selectedTrackType === 'scale_3d') {
      if (autoKey && activeClip) {
        upsertTrackKeyframe('scale_3d', 'scale', '.:scale', {
          scale: nextVec,
          rotation: nextVec,
        });
      } else {
        onUpdateObject({
          ...activeObj,
          transform: { ...activeObj.transform, scale: nextVec },
        });
      }
    }
  };

  const handleCreateClip = () => {
    const idx = animations.length + 1;
    const clip: AnimationClipAsset = {
      id: `anim_${Date.now()}`,
      name: `Animacao_${idx}`,
      duration: 2.0,
      fps: 30,
      loop: true,
      loopMode: 'linear',
      interpolation: 'cubic',
      source: 'keyframe',
      resourcePath: `res://animations/animacao_${idx}.anim.json`,
      tracks: [
        {
          id: `tr_${Date.now()}`,
          boneName: activeObj?.skeletonRig ? selectedBone : 'rotation',
          trackType: activeObj?.skeletonRig ? 'bone_pose' : 'rotation_3d',
          propertyPath: activeObj?.skeletonRig
            ? `Skeleton3D:${selectedBone}`
            : '.:rotation',
          updateMode: 'continuous',
          keyframes: [
            { id: 'kf_0', time: 0, rotation: { x: 0, y: 0, z: 0 }, ease: 1 },
            {
              id: 'kf_1',
              time: 2.0,
              rotation: activeObj?.skeletonRig ? { x: 0, y: 0, z: 0 } : { x: 0, y: 360, z: 0 },
              ease: 1,
            },
          ],
        },
      ],
    };
    onUpsertClip(clip);
    setActiveClipId(clip.id);
    setCurrentTime(0);
    if (activeObj) {
      const withPlayer = ensureAnimationPlayer(activeObj);
      onUpdateObject({
        ...withPlayer,
        animationPlayer: {
          ...withPlayer.animationPlayer!,
          currentClipId: clip.id,
        },
      });
    }
  };

  const handleDuplicateClip = () => {
    if (!activeClip) return;
    const copy: AnimationClipAsset = {
      ...JSON.parse(JSON.stringify(activeClip)),
      id: `anim_${Date.now()}`,
      name: `${activeClip.name}_Copia`,
      source: 'keyframe',
    };
    onUpsertClip(copy);
    setActiveClipId(copy.id);
  };

  const handleImportAnimJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const clip = await importAnimationJsonFile(file);
      onUpsertClip(clip);
      setActiveClipId(clip.id);
      onLog('info', `Recurso "${clip.name}" (.anim.json) importado para AnimationPlayer.`);
    } catch (err) {
      onLog('error', err instanceof Error ? err.message : 'Falha ao importar .anim.json.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportClipJson = () => {
    if (!activeClip) return;
    const blob = new Blob([JSON.stringify(activeClip, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeClip.name.toLowerCase().replace(/[^a-z0-9_]+/g, '_')}.anim.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTravelToState = (state: AnimationStateNode) => {
    if (!activeObj?.animationTree) return;
    const tree = activeObj.animationTree;
    const prevState = tree.states.find((s) => s.id === tree.currentStateId);
    const trans = tree.transitions.find(
      (t) => t.fromStateId === prevState?.id && t.toStateId === state.id
    );
    if (prevState && prevState.id !== state.id) {
      setXfadeProgress({
        fromClipId: prevState.clipId,
        toClipId: state.clipId,
        elapsed: 0,
        duration: Math.max(0.08, trans?.xfadeTime ?? 0.25),
      });
    }
    onUpdateObject({
      ...activeObj,
      animationTree: { ...tree, currentStateId: state.id },
    });
    setIsPlayingPreview(true);
    setSelectedStateId(state.id);
  };

  const effectiveLoopMode = activeClip ? resolveEffectiveLoopMode(activeClip) : 'linear';
  const selectedKeyframe =
    selectedTrack && selectedKfIndex !== null
      ? selectedTrack.keyframes[selectedKfIndex] || null
      : null;

  return (
    <div className="w-full h-full flex flex-col bg-[#060608] text-zinc-100 overflow-hidden select-none">
      <input
        ref={animImportRef}
        type="file"
        accept=".anim.json,.json"
        className="hidden"
        onChange={handleImportAnimJson}
      />

      {/* TOP BAR: Pixel Engine AnimationPlayer / AnimationTree Switcher + Clip Library */}
      <div className="h-10 px-3 border-b border-white/10 bg-[#08080B] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBackToViewport && (
            <button
              type="button"
              onClick={onBackToViewport}
              title="Voltar para a Viewport 3D"
              className="h-7 px-2.5 bg-[#121218] border border-white/15 hover:border-white/40 text-xs text-zinc-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Viewport</span>
            </button>
          )}

          {/* Godot 4 Sub-mode Switcher */}
          <PixelTabBar
            variant="compact"
            items={[
              { id: 'player', label: 'AnimationPlayer', icon: Activity },
              { id: 'tree', label: 'AnimationTree', icon: GitBranch },
            ]}
            activeId={subMode}
            onSelect={(mode) => {
              if (mode === 'tree' && activeObj && !activeObj.animationTree) {
                onUpdateObject({
                  ...ensureAnimationPlayer(activeObj),
                  animationTree: createDefaultAnimationTree(animations),
                });
              }
              setSubMode(mode);
            }}
          />

          <div className="w-px h-4 bg-white/10" />

          {/* Target Scene Node Selector */}
          <PixelSelect
            value={activeObj?.id || ''}
            onChange={(val) => onSelectObject(val)}
            options={allObjects.map((o) => ({
              value: o.id,
              label: `${o.name}${
                o.animationTree
                  ? ' [Tree]'
                  : o.skeletonRig
                  ? ' [Rig]'
                  : o.animationPlayer
                  ? ' [Anim]'
                  : ''
              }`,
            }))}
            menuMinWidth={180}
            className="h-7 px-2 rounded max-w-[170px]"
          />

          {activeObj && !activeObj.animationPlayer && (
            <button
              type="button"
              onClick={() => onUpdateObject(ensureAnimationPlayer(activeObj))}
              className="h-7 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
            >
              + Ativar AnimationPlayer
            </button>
          )}

          <button
            type="button"
            onClick={onCreateRiggedCharacter}
            className="h-7 px-2.5 rounded bg-[#14141A] border border-white/12 text-[11px] text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Personagem Rigged
          </button>
        </div>

        {/* Clip Library Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <PixelSelect
            value={activeClip?.id || ''}
            onChange={(cid) => {
              setActiveClipId(cid);
              setCurrentTime(0);
              if (activeObj) {
                onUpdateObject({
                  ...activeObj,
                  ...(activeObj.skeletonRig
                    ? { skeletonRig: { ...activeObj.skeletonRig, activeClipId: cid } }
                    : {}),
                  ...(activeObj.animationPlayer
                    ? { animationPlayer: { ...activeObj.animationPlayer, currentClipId: cid } }
                    : {}),
                });
              }
            }}
            options={animations.map((c) => ({
              value: c.id,
              label: `${c.name} (${c.duration.toFixed(1)}s)`,
            }))}
            menuMinWidth={190}
            className="h-7 px-2 rounded max-w-[180px]"
          />

          <button
            type="button"
            onClick={handleCreateClip}
            title="Nova Animação"
            className="h-7 px-2 rounded bg-[#14141A] border border-white/12 text-[11px] text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova
          </button>
          <button
            type="button"
            onClick={handleDuplicateClip}
            disabled={!activeClip}
            title="Duplicar Animação"
            className="h-7 px-2 rounded bg-[#14141A] border border-white/12 text-[11px] text-zinc-200 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => animImportRef.current?.click()}
            title="Importar .anim.json"
            className="h-7 px-2 rounded bg-[#14141A] border border-white/12 text-[11px] text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            .anim.json
          </button>
          <button
            type="button"
            onClick={handleExportClipJson}
            disabled={!activeClip}
            title="Exportar .anim.json"
            className="h-7 px-2 rounded bg-[#14141A] border border-white/12 text-[11px] text-zinc-200 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          {activeClip && animations.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteClip(activeClip.id)}
              title="Excluir Animação"
              className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* UPPER 3-COLUMN AREA: Properties/Bones + Live 3D Preview + Inspector/Parameters */}
      <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
        {/* LEFT: Node Properties & Skeleton3D Tree (Godot Inspector Keying) */}
        <div className="w-60 border-r border-white/10 bg-[#09090D] flex flex-col shrink-0">
          <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between text-[11px] font-semibold text-zinc-300">
            <span>Propriedades & Esqueleto</span>
            <label className="flex items-center gap-1 text-[10px] font-normal text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showSkeletonOverlay}
                onChange={(e) => setShowSkeletonOverlay(e.target.checked)}
                className="accent-white"
              />
              Ossos
            </label>
          </div>

          <div className="flex-1 overflow-y-auto py-1 text-xs">
            {/* Object Transform Keying Rows (Godot 4 Inspector Key Icons) */}
            {activeObj && (
              <div className="px-2 pb-2 mb-1 border-b border-white/8 flex flex-col gap-1">
                <div className="px-1 py-1 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Nó ({activeObj.name})
                </div>

                {[
                  {
                    type: 'position_3d' as const,
                    prop: 'position',
                    path: '.:position',
                    label: 'Transform: Position',
                    icon: Move,
                    val: { position: activeObj.transform.position, rotation: activeObj.transform.position },
                  },
                  {
                    type: 'rotation_3d' as const,
                    prop: 'rotation',
                    path: '.:rotation',
                    label: 'Transform: Rotation',
                    icon: RotateCw,
                    val: { rotation: activeObj.transform.rotation },
                  },
                  {
                    type: 'scale_3d' as const,
                    prop: 'scale',
                    path: '.:scale',
                    label: 'Transform: Scale',
                    icon: Maximize2,
                    val: { scale: activeObj.transform.scale, rotation: activeObj.transform.scale },
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  const trackIdx = activeClip?.tracks.findIndex(
                    (t) =>
                      (t.trackType || 'bone_pose') === row.type &&
                      (t.propertyPath === row.path || t.boneName === row.prop)
                  ) ?? -1;
                  const isSel =
                    trackIdx >= 0 &&
                    activeClip &&
                    trackIdOf(activeClip.tracks[trackIdx], trackIdx) === selectedTrackKey;
                  return (
                    <div
                      key={row.prop}
                      className={`flex items-center justify-between px-2 py-1 rounded ${
                        isSel ? 'bg-white/12 text-white' : 'text-zinc-300 hover:bg-white/6'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (trackIdx >= 0 && activeClip) {
                            setSelectedTrackKey(trackIdOf(activeClip.tracks[trackIdx], trackIdx));
                          } else {
                            handleAddEmptyTrack(row.type, row.prop, row.path);
                          }
                        }}
                        className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer"
                      >
                        <Icon className="w-3 h-3 text-zinc-400 shrink-0" />
                        <span className="truncate text-[11px]">{row.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          upsertTrackKeyframe(row.type, row.prop, row.path, row.val)
                        }
                        title={`Inserir keyframe de ${row.prop} no tempo atual`}
                        className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <Key className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Skeleton3D Bone Tree */}
            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              Skeleton3D ({availableBones.length} ossos)
            </div>
            {availableBones.map((b) => {
              const trIdx = activeClip?.tracks.findIndex(
                (t) => (t.trackType || 'bone_pose') === 'bone_pose' && t.boneName === b.name
              ) ?? -1;
              const hasTrack = trIdx >= 0 && (activeClip?.tracks[trIdx]?.keyframes.length || 0) > 0;
              const isSel = selectedBone === b.name && selectedTrackType === 'bone_pose';
              return (
                <div
                  key={b.name}
                  className={`flex items-center justify-between px-3 py-1 ${
                    isSel
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-zinc-300 hover:bg-white/6'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBone(b.name);
                      if (trIdx >= 0 && activeClip) {
                        setSelectedTrackKey(trackIdOf(activeClip.tracks[trIdx], trIdx));
                      }
                    }}
                    className="flex-1 text-left truncate text-[11px] cursor-pointer"
                  >
                    {b.label}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {hasTrack && (
                      <span
                        className={`text-[10px] font-mono-tabular ${
                          isSel ? 'text-[#070709]' : 'text-zinc-400'
                        }`}
                      >
                        ◆
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        upsertTrackKeyframe('bone_pose', b.name, `Skeleton3D:${b.name}`, {
                          rotation: activeSnapshot.bonePoses[b.name]?.rotation || {
                            x: 0,
                            y: 0,
                            z: 0,
                          },
                        })
                      }
                      title={`Gravar keyframe de ${b.name}`}
                      className={`p-0.5 rounded cursor-pointer ${
                        isSel ? 'hover:bg-black/15' : 'text-zinc-500 hover:text-white'
                      }`}
                    >
                      <Key className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* CENTER: Real Three.js 3D Preview Viewport */}
        <div className="flex-1 relative min-w-0 min-h-0 bg-[#0d1016]">
          <div ref={mountRef} className="w-full h-full" />
          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded bg-black/75 border border-white/10 text-[11px] font-mono-tabular text-zinc-200 pointer-events-none flex items-center gap-2">
            <span>{subMode === 'player' ? 'AnimationPlayer' : `AnimationTree (${activeObj?.animationTree?.rootType || 'StateMachine'})`}</span>
            <span className="text-zinc-500">·</span>
            <span>{currentTime.toFixed(2)}s / {(activeClip?.duration || 2).toFixed(2)}s</span>
            {subMode === 'tree' && treeEvaluatedWeights.length > 0 && (
              <>
                <span className="text-zinc-500">·</span>
                <span className="text-white">
                  {treeEvaluatedWeights
                    .map((w) => {
                      const c = animations.find((a) => a.id === w.clipId);
                      return `${c?.name || w.clipId}: ${Math.round(w.weight * 100)}%`;
                    })
                    .join(' | ')}
                </span>
              </>
            )}
          </div>
        </div>

        {/* RIGHT: Track/Keyframe Inspector (Player) OR Tree Parameters (Tree) */}
        <div className="w-72 border-l border-white/10 bg-[#09090D] p-3 flex flex-col gap-3 overflow-y-auto shrink-0 text-xs">
          {subMode === 'player' ? (
            <>
              {/* Clip Settings */}
              {activeClip && (
                <div className="pb-3 border-b border-white/10 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold text-white">
                      Recurso de Animação
                    </span>
                    <span className="text-[10px] font-mono-tabular text-zinc-500">
                      {activeClip.tracks.length} trilhas
                    </span>
                  </div>

                  <input
                    type="text"
                    value={activeClip.name}
                    onChange={(e) =>
                      onUpsertClip({ ...activeClip, name: e.target.value })
                    }
                    className="h-7 px-2 rounded bg-[#060608] border border-white/12 text-xs text-white"
                  />

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <span className="text-[10px] text-zinc-400 block mb-0.5">
                        Duração (s)
                      </span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.1}
                        value={activeClip.duration}
                        onChange={(e) =>
                          onUpsertClip({
                            ...activeClip,
                            duration: Math.max(0.1, Number(e.target.value) || 0.5),
                          })
                        }
                        className="w-full h-7 px-2 rounded bg-[#060608] border border-white/12 font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block mb-0.5">
                        Loop Mode
                      </span>
                      <PixelSelect
                        value={effectiveLoopMode}
                        onChange={(val) => {
                          const lm = val as AnimationLoopMode;
                          onUpsertClip({
                            ...activeClip,
                            loopMode: lm,
                            loop: lm !== 'none',
                          });
                        }}
                        options={[
                          { value: 'none', label: 'Sem Loop (None)' },
                          { value: 'linear', label: 'Loop Linear' },
                          { value: 'pingpong', label: 'Ping-Pong' },
                        ]}
                        className="w-full h-7 px-2 rounded"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Active Track / Bone Live Editor */}
              <div className="pb-3 border-b border-white/10 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold text-white truncate">
                    {selectedTrack ? getTrackLabel(selectedTrack) : `Osso: ${selectedBone}`}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoKey}
                        onChange={(e) => setAutoKey(e.target.checked)}
                        className="accent-white"
                      />
                      Auto-Key
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeObj?.skeletonRig) return;
                        const nextPoses = { ...(activeObj.skeletonRig.bonePoses || {}) };
                        delete nextPoses[selectedBone];
                        onUpdateObject({
                          ...activeObj,
                          skeletonRig: { ...activeObj.skeletonRig, bonePoses: nextPoses },
                        });
                      }}
                      title="Resetar Pose"
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {selectedTrackType !== 'property' &&
                  (['x', 'y', 'z'] as const).map((axis) => {
                    const min =
                      selectedTrackType === 'position_3d'
                        ? -20
                        : selectedTrackType === 'scale_3d'
                        ? 0.05
                        : -180;
                    const max =
                      selectedTrackType === 'position_3d'
                        ? 20
                        : selectedTrackType === 'scale_3d'
                        ? 5
                        : 180;
                    const step =
                      selectedTrackType === 'position_3d' || selectedTrackType === 'scale_3d'
                        ? 0.05
                        : 1;
                    return (
                      <div key={axis} className="flex items-center gap-2">
                        <span className="w-6 font-mono-tabular uppercase text-zinc-400">
                          {axis.toUpperCase()}
                        </span>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={activeTrackValueVec3[axis]}
                          onChange={(e) =>
                            handleEditTrackVectorAxis(axis, Number(e.target.value))
                          }
                          className="flex-1 accent-white"
                        />
                        <input
                          type="number"
                          step={step}
                          value={Number(activeTrackValueVec3[axis].toFixed(2))}
                          onChange={(e) =>
                            handleEditTrackVectorAxis(axis, Number(e.target.value) || 0)
                          }
                          className="w-14 h-6 px-1.5 rounded bg-[#060608] border border-white/12 text-right font-mono-tabular text-zinc-100"
                        />
                      </div>
                    );
                  })}

                <button
                  type="button"
                  disabled={!activeClip}
                  onClick={() => {
                    if (selectedTrackType === 'position_3d') {
                      upsertTrackKeyframe('position_3d', 'position', '.:position', {
                        position: activeTrackValueVec3,
                        rotation: activeTrackValueVec3,
                      });
                    } else if (selectedTrackType === 'rotation_3d') {
                      upsertTrackKeyframe('rotation_3d', 'rotation', '.:rotation', {
                        rotation: activeTrackValueVec3,
                      });
                    } else if (selectedTrackType === 'scale_3d') {
                      upsertTrackKeyframe('scale_3d', 'scale', '.:scale', {
                        scale: activeTrackValueVec3,
                        rotation: activeTrackValueVec3,
                      });
                    } else {
                      const bone = selectedTrack?.boneName || selectedBone;
                      upsertTrackKeyframe('bone_pose', bone, `Skeleton3D:${bone}`, {
                        rotation: activeTrackValueVec3,
                      });
                    }
                  }}
                  className="h-7 px-3 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 disabled:opacity-40 cursor-pointer"
                >
                  + Inserir Keyframe @ {currentTime.toFixed(2)}s
                </button>
              </div>

              {/* Selected Keyframe Inspector (Godot Keyframe Properties) */}
              {selectedKeyframe && selectedTrack && activeClip && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold text-white">
                      Keyframe #{(selectedKfIndex ?? 0) + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextTracks = activeClip.tracks.map((tr, ti) =>
                          ti === selectedTrackIndex
                            ? {
                                ...tr,
                                keyframes: tr.keyframes.filter(
                                  (_, ki) => ki !== selectedKfIndex
                                ),
                              }
                            : tr
                        );
                        onUpsertClip({ ...activeClip, tracks: nextTracks });
                        setSelectedKfIndex(null);
                      }}
                      className="text-zinc-500 hover:text-red-400 cursor-pointer"
                      title="Excluir Keyframe"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <span className="text-[10px] text-zinc-400 block mb-0.5">
                        Tempo (s)
                      </span>
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        max={activeClip.duration}
                        value={selectedKeyframe.time}
                        onChange={(e) => {
                          const nt = snapTime(Number(e.target.value) || 0);
                          const nextTracks = activeClip.tracks.map((tr, ti) =>
                            ti === selectedTrackIndex
                              ? {
                                  ...tr,
                                  keyframes: tr.keyframes
                                    .map((k, ki) =>
                                      ki === selectedKfIndex ? { ...k, time: nt } : k
                                    )
                                    .sort((a, b) => a.time - b.time),
                                }
                              : tr
                          );
                          onUpsertClip({ ...activeClip, tracks: nextTracks });
                          setCurrentTime(nt);
                        }}
                        className="w-full h-7 px-2 rounded bg-[#060608] border border-white/12 font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block mb-0.5">
                        Easing (Curva)
                      </span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.1}
                        max={5}
                        value={selectedKeyframe.ease ?? 1}
                        onChange={(e) => {
                          const ease = Math.max(0.1, Number(e.target.value) || 1);
                          const nextTracks = activeClip.tracks.map((tr, ti) =>
                            ti === selectedTrackIndex
                              ? {
                                  ...tr,
                                  keyframes: tr.keyframes.map((k, ki) =>
                                    ki === selectedKfIndex ? { ...k, ease } : k
                                  ),
                                }
                              : tr
                          );
                          onUpsertClip({ ...activeClip, tracks: nextTracks });
                        }}
                        className="w-full h-7 px-2 rounded bg-[#060608] border border-white/12 font-mono-tabular text-white"
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* RIGHT PANEL IN ANIMATIONTREE MODE: Godot Tree Config + Live Parameters */
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="font-display font-semibold text-white">
                  AnimationTree Inspector
                </span>
                {activeObj?.animationTree && (
                  <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-zinc-200">
                    <input
                      type="checkbox"
                      checked={activeObj.animationTree.active}
                      onChange={(e) =>
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...activeObj.animationTree!,
                            active: e.target.checked,
                          },
                        })
                      }
                      className="accent-white"
                    />
                    Ativo
                  </label>
                )}
              </div>

              {activeObj?.animationTree && (
                <>
                  <div>
                    <span className="text-[10px] text-zinc-400 block mb-1">
                      Tree Root Node (Godot 4)
                    </span>
                    <PixelSelect
                      value={activeObj.animationTree.rootType}
                      onChange={(val) =>
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...activeObj.animationTree!,
                            rootType: val as AnimationTreeRootType,
                          },
                        })
                      }
                      options={[
                        { value: 'StateMachine', label: 'AnimationNodeStateMachine' },
                        { value: 'BlendSpace1D', label: 'AnimationNodeBlendSpace1D' },
                        { value: 'BlendSpace2D', label: 'AnimationNodeBlendSpace2D' },
                        { value: 'BlendTree', label: 'AnimationNodeBlendTree' },
                      ]}
                      className="w-full h-8 px-2 rounded"
                    />
                  </div>

                  {/* Live Tree Parameters */}
                  <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
                    <span className="font-display font-semibold text-white">
                      Parâmetros (Runtime)
                    </span>

                    {activeObj.animationTree.rootType === 'BlendSpace1D' && (
                      <div>
                        <div className="flex justify-between text-zinc-300 mb-1">
                          <span>{activeObj.animationTree.blendSpace1D.parameterName}</span>
                          <span className="font-mono-tabular">
                            {Number(
                              activeObj.animationTree.parameters[
                                activeObj.animationTree.blendSpace1D.parameterName
                              ] ?? 0
                            ).toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={activeObj.animationTree.blendSpace1D.minValue}
                          max={activeObj.animationTree.blendSpace1D.maxValue}
                          step={activeObj.animationTree.blendSpace1D.snap || 0.02}
                          value={Number(
                            activeObj.animationTree.parameters[
                              activeObj.animationTree.blendSpace1D.parameterName
                            ] ?? 0
                          )}
                          onChange={(e) =>
                            onUpdateObject({
                              ...activeObj,
                              animationTree: {
                                ...activeObj.animationTree!,
                                parameters: {
                                  ...activeObj.animationTree!.parameters,
                                  [activeObj.animationTree!.blendSpace1D.parameterName]:
                                    Number(e.target.value),
                                },
                              },
                            })
                          }
                          className="w-full accent-white"
                        />
                      </div>
                    )}

                    {activeObj.animationTree.rootType === 'BlendSpace2D' && (
                      <>
                        <div>
                          <div className="flex justify-between text-zinc-300 mb-1">
                            <span>{activeObj.animationTree.blendSpace2D.parameterX}</span>
                            <span className="font-mono-tabular">
                              {Number(
                                activeObj.animationTree.parameters[
                                  activeObj.animationTree.blendSpace2D.parameterX
                                ] ?? 0
                              ).toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={activeObj.animationTree.blendSpace2D.minX}
                            max={activeObj.animationTree.blendSpace2D.maxX}
                            step={0.05}
                            value={Number(
                              activeObj.animationTree.parameters[
                                activeObj.animationTree.blendSpace2D.parameterX
                              ] ?? 0
                            )}
                            onChange={(e) =>
                              onUpdateObject({
                                ...activeObj,
                                animationTree: {
                                  ...activeObj.animationTree!,
                                  parameters: {
                                    ...activeObj.animationTree!.parameters,
                                    [activeObj.animationTree!.blendSpace2D.parameterX]:
                                      Number(e.target.value),
                                  },
                                },
                              })
                            }
                            className="w-full accent-white"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-zinc-300 mb-1">
                            <span>{activeObj.animationTree.blendSpace2D.parameterY}</span>
                            <span className="font-mono-tabular">
                              {Number(
                                activeObj.animationTree.parameters[
                                  activeObj.animationTree.blendSpace2D.parameterY
                                ] ?? 0
                              ).toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={activeObj.animationTree.blendSpace2D.minY}
                            max={activeObj.animationTree.blendSpace2D.maxY}
                            step={0.05}
                            value={Number(
                              activeObj.animationTree.parameters[
                                activeObj.animationTree.blendSpace2D.parameterY
                              ] ?? 0
                            )}
                            onChange={(e) =>
                              onUpdateObject({
                                ...activeObj,
                                animationTree: {
                                  ...activeObj.animationTree!,
                                  parameters: {
                                    ...activeObj.animationTree!.parameters,
                                    [activeObj.animationTree!.blendSpace2D.parameterY]:
                                      Number(e.target.value),
                                  },
                                },
                              })
                            }
                            className="w-full accent-white"
                          />
                        </div>
                      </>
                    )}

                    {activeObj.animationTree.rootType === 'BlendTree' && (
                      <>
                        <div>
                          <div className="flex justify-between text-zinc-300 mb-1">
                            <span>Blend Amount (A ↔ B)</span>
                            <span className="font-mono-tabular">
                              {Number(
                                activeObj.animationTree.parameters['blend_amount'] ??
                                  activeObj.animationTree.blendTree.blendAmount
                              ).toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={Number(
                              activeObj.animationTree.parameters['blend_amount'] ??
                                activeObj.animationTree.blendTree.blendAmount
                            )}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              onUpdateObject({
                                ...activeObj,
                                animationTree: {
                                  ...activeObj.animationTree!,
                                  blendTree: {
                                    ...activeObj.animationTree!.blendTree,
                                    blendAmount: v,
                                  },
                                  parameters: {
                                    ...activeObj.animationTree!.parameters,
                                    blend_amount: v,
                                  },
                                },
                              });
                            }}
                            className="w-full accent-white"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-zinc-300 mb-1">
                            <span>TimeScale</span>
                            <span className="font-mono-tabular">
                              {Number(
                                activeObj.animationTree.parameters['time_scale'] ??
                                  activeObj.animationTree.blendTree.timeScale
                              ).toFixed(2)}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={3}
                            step={0.05}
                            value={Number(
                              activeObj.animationTree.parameters['time_scale'] ??
                                activeObj.animationTree.blendTree.timeScale
                            )}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              onUpdateObject({
                                ...activeObj,
                                animationTree: {
                                  ...activeObj.animationTree!,
                                  blendTree: {
                                    ...activeObj.animationTree!.blendTree,
                                    timeScale: v,
                                  },
                                  parameters: {
                                    ...activeObj.animationTree!.parameters,
                                    time_scale: v,
                                  },
                                },
                              });
                            }}
                            className="w-full accent-white"
                          />
                        </div>
                      </>
                    )}

                    {/* StateMachine State Inspector */}
                    {activeObj.animationTree.rootType === 'StateMachine' && selectedStateId && (
                      <div className="p-2.5 rounded bg-[#060608] border border-white/10 flex flex-col gap-2">
                        {(() => {
                          const st = activeObj.animationTree!.states.find(
                            (s) => s.id === selectedStateId
                          );
                          if (!st) return null;
                          return (
                            <>
                              <span className="text-[11px] font-semibold text-white">
                                Estado: {st.name}
                              </span>
                              <input
                                type="text"
                                value={st.name}
                                onChange={(e) =>
                                  onUpdateObject({
                                    ...activeObj,
                                    animationTree: {
                                      ...activeObj.animationTree!,
                                      states: activeObj.animationTree!.states.map((x) =>
                                        x.id === st.id ? { ...x, name: e.target.value } : x
                                      ),
                                    },
                                  })
                                }
                                className="h-7 px-2 rounded bg-[#0C0C10] border border-white/12 text-white"
                              />
                              <PixelSelect
                                value={st.clipId}
                                onChange={(val) =>
                                  onUpdateObject({
                                    ...activeObj,
                                    animationTree: {
                                      ...activeObj.animationTree!,
                                      states: activeObj.animationTree!.states.map((x) =>
                                        x.id === st.id ? { ...x, clipId: val } : x
                                      ),
                                    },
                                  })
                                }
                                options={animations.map((c) => ({
                                  value: c.id,
                                  label: c.name,
                                }))}
                                className="w-full h-7 px-2 rounded bg-[#0C0C10]"
                              />
                            </>
                          );
                        })()}
                      </div>
                    )}

                    {/* StateMachine Transition Inspector */}
                    {activeObj.animationTree.rootType === 'StateMachine' &&
                      selectedTransitionId && (
                        <div className="p-2.5 rounded bg-[#060608] border border-white/10 flex flex-col gap-2">
                          {(() => {
                            const tr = activeObj.animationTree!.transitions.find(
                              (x) => x.id === selectedTransitionId
                            );
                            if (!tr) return null;
                            return (
                              <>
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-white">
                                    Transição (Xfade)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateObject({
                                        ...activeObj,
                                        animationTree: {
                                          ...activeObj.animationTree!,
                                          transitions:
                                            activeObj.animationTree!.transitions.filter(
                                              (x) => x.id !== tr.id
                                            ),
                                        },
                                      });
                                      setSelectedTransitionId(null);
                                    }}
                                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                                <div>
                                  <span className="text-[10px] text-zinc-400 block mb-0.5">
                                    Xfade Time (s)
                                  </span>
                                  <input
                                    type="number"
                                    step={0.05}
                                    min={0}
                                    max={2}
                                    value={tr.xfadeTime}
                                    onChange={(e) =>
                                      onUpdateObject({
                                        ...activeObj,
                                        animationTree: {
                                          ...activeObj.animationTree!,
                                          transitions: activeObj.animationTree!.transitions.map(
                                            (x) =>
                                              x.id === tr.id
                                                ? {
                                                    ...x,
                                                    xfadeTime: Math.max(
                                                      0,
                                                      Number(e.target.value) || 0
                                                    ),
                                                  }
                                                : x
                                          ),
                                        },
                                      })
                                    }
                                    className="w-full h-7 px-2 rounded bg-[#0C0C10] border border-white/12 font-mono-tabular text-white"
                                  />
                                </div>
                                <PixelSelect
                                  value={tr.switchMode}
                                  onChange={(val) =>
                                    onUpdateObject({
                                      ...activeObj,
                                      animationTree: {
                                        ...activeObj.animationTree!,
                                        transitions: activeObj.animationTree!.transitions.map((x) =>
                                          x.id === tr.id
                                            ? {
                                                ...x,
                                                switchMode: val as
                                                  | 'immediate'
                                                  | 'sync'
                                                  | 'at_end',
                                              }
                                            : x
                                        ),
                                      },
                                    })
                                  }
                                  options={[
                                    { value: 'immediate', label: 'Immediate' },
                                    { value: 'sync', label: 'Sync' },
                                    { value: 'at_end', label: 'AtEnd' },
                                  ]}
                                  className="w-full h-7 px-2 rounded bg-[#0C0C10]"
                                />
                              </>
                            );
                          })()}
                        </div>
                      )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM DOCK: Godot 4 AnimationPlayer Timeline & Tracks OR AnimationTree Graph */}
      <div className="h-64 border-t border-white/10 bg-[#0A0A0E] flex flex-col shrink-0">
        {subMode === 'player' ? (
          <>
            {/* Transport, FPS/Snap, + Adicionar Trilha, Dope Sheet / Curves toggle */}
            <div className="h-9 px-3 border-b border-white/10 bg-[#0D0D12] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlayDirection(-1);
                    setIsPlayingPreview((p) => (playDirection === -1 ? !p : true));
                  }}
                  title="Reproduzir Reverso"
                  className={`h-6 px-2 rounded border text-xs cursor-pointer ${
                    isPlayingPreview && playDirection === -1
                      ? 'bg-white text-[#070709] border-white'
                      : 'bg-[#14141A] border-white/12 text-zinc-300 hover:text-white'
                  }`}
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlayDirection(1);
                    setIsPlayingPreview((p) => (playDirection === 1 ? !p : true));
                  }}
                  title={isPlayingPreview ? 'Pausar' : 'Reproduzir'}
                  className={`h-6 px-2.5 rounded text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    isPlayingPreview && playDirection === 1
                      ? 'bg-white text-[#070709]'
                      : 'bg-white text-[#070709] hover:bg-zinc-200'
                  }`}
                >
                  {isPlayingPreview ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                  <span>{isPlayingPreview ? 'Pausar' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlayingPreview(false);
                    setCurrentTime(0);
                  }}
                  title="Parar e Voltar ao Início"
                  className="h-6 px-2 rounded bg-[#14141A] border border-white/12 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>

                <div className="w-px h-4 bg-white/10 mx-1" />

                {/* + Adicionar Trilha (Godot 4 style) */}
                <div className="relative">
                  <button
                    type="button"
                    disabled={!activeClip}
                    onClick={() => setAddTrackOpen((v) => !v)}
                    className="h-6 px-2.5 rounded bg-[#14141A] border border-white/15 hover:border-white/35 text-[11px] text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Adicionar Trilha
                  </button>
                  {addTrackOpen && (
                    <div className="absolute left-0 bottom-7 w-60 rounded-lg bg-[#121216] border border-white/15 py-1 shadow-2xl z-50 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          handleAddEmptyTrack('position_3d', 'position', '.:position')
                        }
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Trilha de Posição 3D (.:position)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddEmptyTrack('rotation_3d', 'rotation', '.:rotation')
                        }
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Trilha de Rotação 3D (.:rotation)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddEmptyTrack('scale_3d', 'scale', '.:scale')
                        }
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Trilha de Escala 3D (.:scale)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddEmptyTrack(
                            'bone_pose',
                            selectedBone,
                            `Skeleton3D:${selectedBone}`
                          )
                        }
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Trilha de Osso ({selectedBone})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddEmptyTrack('property', 'active', '.:active')
                        }
                        className="w-full px-3 py-1.5 text-left hover:bg-white hover:text-[#070709] cursor-pointer"
                      >
                        Trilha de Propriedade (.:active)
                      </button>
                    </div>
                  )}
                </div>

                {activeClip && (
                  <PixelSelect
                    value={activeClip.interpolation}
                    onChange={(val) =>
                      onUpsertClip({
                        ...activeClip,
                        interpolation: val as KeyframeInterpolation,
                      })
                    }
                    options={[
                      { value: 'linear', label: 'Linear' },
                      { value: 'cubic', label: 'Cubic (Suave)' },
                      { value: 'nearest', label: 'Nearest (Discreto)' },
                    ]}
                    menuMinWidth={150}
                    className="h-6 px-2 rounded text-[11px]"
                    ariaLabel="Interpolação padrão do clipe"
                  />
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSnapEnabled((s) => !s)}
                  title="Snap para Grade FPS"
                  className={`h-6 px-2 rounded border inline-flex items-center gap-1 cursor-pointer ${
                    snapEnabled
                      ? 'bg-white text-[#070709] border-white font-semibold'
                      : 'bg-[#14141A] border-white/12 text-zinc-400'
                  }`}
                >
                  <Magnet className="w-3 h-3" />
                  Snap
                </button>

                {activeClip && (
                  <PixelSelect
                    value={String(activeClip.fps || 30)}
                    onChange={(val) =>
                      onUpsertClip({
                        ...activeClip,
                        fps: Number(val) || 30,
                      })
                    }
                    options={[
                      { value: '15', label: '15 FPS' },
                      { value: '24', label: '24 FPS' },
                      { value: '30', label: '30 FPS' },
                      { value: '60', label: '60 FPS' },
                    ]}
                    menuMinWidth={100}
                    className="h-6 px-1.5 rounded font-mono-tabular text-[11px]"
                  />
                )}

                <div className="flex items-center p-0.5 rounded bg-[#060608] border border-white/12">
                  <button
                    type="button"
                    onClick={() => setTimelineView('dopesheet')}
                    className={`h-5 px-2 rounded text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      timelineView === 'dopesheet'
                        ? 'bg-white text-[#070709] font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    Trilhas
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimelineView('curves')}
                    className={`h-5 px-2 rounded text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      timelineView === 'curves'
                        ? 'bg-white text-[#070709] font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Spline className="w-3 h-3" />
                    Curvas
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setTimelineZoom((z) => Math.max(1, z - 0.5))}
                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  title="Reduzir Zoom"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineZoom((z) => Math.min(4, z + 0.5))}
                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  title="Ampliar Zoom"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* DOPE SHEET OR CURVE EDITOR */}
            {activeClip && timelineView === 'dopesheet' && (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                {/* Ruler Header */}
                <div className="h-6 border-b border-white/10 bg-[#08080C] flex shrink-0">
                  <div className="w-60 px-3 border-r border-white/10 flex items-center justify-between text-[10px] font-mono-tabular text-zinc-400 shrink-0">
                    <span>Trilha / Nó</span>
                    <span>{currentTime.toFixed(2)}s</span>
                  </div>
                  <div
                    ref={timelineLaneRef}
                    onPointerDown={(e) => scrubTimelineAtPointer(e.clientX)}
                    onPointerMove={(e) => {
                      if (e.buttons === 1 && !draggingKeyframe) {
                        scrubTimelineAtPointer(e.clientX);
                      }
                    }}
                    className="flex-1 relative overflow-hidden cursor-ew-resize"
                  >
                    {/* Dynamic time ticks */}
                    {Array.from({ length: 11 }).map((_, idx) => {
                      const pct = idx * 10;
                      const sec = ((activeClip.duration / timelineZoom) * idx) / 10;
                      return (
                        <div
                          key={idx}
                          style={{ left: `${pct}%` }}
                          className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[9px] font-mono-tabular text-zinc-500 pointer-events-none flex items-center"
                        >
                          {sec.toFixed(1)}s
                        </div>
                      );
                    })}
                    {/* Scrubber Playhead Handle */}
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none"
                      style={{
                        left: `${Math.min(
                          100,
                          Math.max(
                            0,
                            (currentTime /
                              Math.max(0.01, activeClip.duration / timelineZoom)) *
                              100
                          )
                        )}%`,
                      }}
                    >
                      <div className="w-2.5 h-2.5 -ml-[4px] bg-white rotate-45 -mt-0.5" />
                    </div>
                  </div>
                </div>

                {/* Track Rows */}
                <div className="flex-1 overflow-y-auto">
                  {activeClip.tracks.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-zinc-500">
                      Nenhuma trilha neste clipe. Clique em "+ Adicionar Trilha" ou nos ícones de chave (🔑).
                    </div>
                  ) : (
                    activeClip.tracks.map((tr, trIdx) => {
                      const tKey = trackIdOf(tr, trIdx);
                      const isSel = tKey === selectedTrackKey;
                      const durWindow = Math.max(0.01, activeClip.duration / timelineZoom);

                      return (
                        <div
                          key={tKey}
                          onClick={() => {
                            setSelectedTrackKey(tKey);
                            if ((tr.trackType || 'bone_pose') === 'bone_pose') {
                              setSelectedBone(tr.boneName);
                            }
                          }}
                          className={`h-7 border-b border-white/6 flex items-center ${
                            isSel ? 'bg-white/6' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          {/* Left Track Meta */}
                          <div className="w-60 px-2 border-r border-white/10 h-full flex items-center justify-between gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextTracks = activeClip.tracks.map((x, xi) =>
                                  xi === trIdx ? { ...x, muted: !x.muted } : x
                                );
                                onUpsertClip({ ...activeClip, tracks: nextTracks });
                              }}
                              title={tr.muted ? 'Ativar trilha' : 'Silenciar trilha'}
                              className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
                            >
                              {tr.muted ? (
                                <EyeOff className="w-3 h-3 text-zinc-600" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                            </button>

                            <span
                              className={`text-[11px] truncate flex-1 font-mono-tabular ${
                                tr.muted ? 'text-zinc-600 line-through' : 'text-zinc-200'
                              }`}
                              title={getTrackLabel(tr)}
                            >
                              {getTrackLabel(tr)}
                            </span>

                            <PixelSelect
                              value={resolveEffectiveInterpolation(
                                tr.interpolation,
                                activeClip.interpolation
                              )}
                              onChange={(val) => {
                                const nextTracks = activeClip.tracks.map((x, xi) =>
                                  xi === trIdx
                                    ? {
                                        ...x,
                                        interpolation: val as KeyframeInterpolation,
                                      }
                                    : x
                                );
                                onUpsertClip({ ...activeClip, tracks: nextTracks });
                              }}
                              options={[
                                { value: 'linear', label: 'Lin' },
                                { value: 'cubic', label: 'Cub' },
                                { value: 'nearest', label: 'Step' },
                              ]}
                              menuMinWidth={95}
                              className="h-5 px-1.5 rounded text-[9px]"
                            />

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextTracks = activeClip.tracks.filter(
                                  (_, xi) => xi !== trIdx
                                );
                                onUpsertClip({ ...activeClip, tracks: nextTracks });
                              }}
                              title="Remover Trilha"
                              className="text-zinc-500 hover:text-red-400 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>

                          {/* Right Keyframe Strip */}
                          <div className="flex-1 h-full relative overflow-hidden">
                            {/* Playhead Vertical Hairline */}
                            <div
                              className="absolute top-0 bottom-0 w-px bg-white/30 pointer-events-none"
                              style={{
                                left: `${Math.min(
                                  100,
                                  Math.max(0, (currentTime / durWindow) * 100)
                                )}%`,
                              }}
                            />

                            {tr.keyframes.map((kf, kfIdx) => {
                              const pct = (kf.time / durWindow) * 100;
                              if (pct < 0 || pct > 100) return null;
                              const isKfSel = isSel && selectedKfIndex === kfIdx;
                              return (
                                <button
                                  key={`${kf.time}_${kfIdx}`}
                                  type="button"
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    setSelectedTrackKey(tKey);
                                    setSelectedKfIndex(kfIdx);
                                    setCurrentTime(kf.time);
                                    setIsPlayingPreview(false);
                                    setDraggingKeyframe({ trackIdx: trIdx, kfIdx });
                                  }}
                                  style={{ left: `${pct}%` }}
                                  title={`${getTrackLabel(tr)} @ ${kf.time.toFixed(2)}s`}
                                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 cursor-ew-resize transition-transform ${
                                    isKfSel
                                      ? 'bg-white ring-2 ring-white/50 scale-125'
                                      : 'bg-zinc-300 hover:bg-white hover:scale-125'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* CURVE EDITOR VIEW (Godot Bezier/Curve Plotter) */}
            {activeClip && timelineView === 'curves' && (
              <div className="flex-1 flex flex-col min-h-0 p-2 bg-[#060608]">
                {selectedTrack ? (
                  <div className="flex-1 relative rounded border border-white/10 bg-[#08080C] overflow-hidden">
                    <div className="absolute top-2 left-3 text-[10px] font-mono-tabular text-zinc-400 pointer-events-none flex items-center gap-3">
                      <span>Curvas: {getTrackLabel(selectedTrack)}</span>
                      <span className="text-zinc-200">─ X</span>
                      <span className="text-zinc-400">─ Y</span>
                      <span className="text-zinc-500">─ Z</span>
                    </div>
                    <svg viewBox="0 0 1000 180" preserveAspectRatio="none" className="w-full h-full">
                      <line x1="0" y1="90" x2="1000" y2="90" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                      {(['x', 'y', 'z'] as const).map((ax, axIdx) => {
                        const sorted = [...selectedTrack.keyframes].sort((a, b) => a.time - b.time);
                        if (sorted.length === 0) return null;
                        const tType = selectedTrack.trackType || 'bone_pose';
                        const vals = sorted.map((k) => getKeyframeVec3(k, tType)[ax]);
                        const maxAbs = Math.max(10, ...vals.map((v) => Math.abs(v)));
                        const pts = sorted
                          .map((k, i) => {
                            const x = (k.time / Math.max(0.01, activeClip.duration)) * 1000;
                            const y = 90 - (vals[i] / maxAbs) * 70;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ');
                        const stroke =
                          axIdx === 0 ? '#ffffff' : axIdx === 1 ? '#a1a1aa' : '#52525b';
                        return (
                          <g key={ax}>
                            <polyline
                              fill="none"
                              stroke={stroke}
                              strokeWidth="2"
                              points={pts}
                            />
                            {sorted.map((k, i) => {
                              const x = (k.time / Math.max(0.01, activeClip.duration)) * 1000;
                              const y = 90 - (vals[i] / maxAbs) * 70;
                              return (
                                <circle
                                  key={i}
                                  cx={x}
                                  cy={y}
                                  r="4"
                                  fill={stroke}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setIsPlayingPreview(false);
                                    setCurrentTime(k.time);
                                  }}
                                />
                              );
                            })}
                          </g>
                        );
                      })}
                      <line
                        x1={(currentTime / Math.max(0.01, activeClip.duration)) * 1000}
                        y1="0"
                        x2={(currentTime / Math.max(0.01, activeClip.duration)) * 1000}
                        y2="180"
                        stroke="rgba(255,255,255,0.45)"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
                    Selecione uma trilha na aba "Trilhas" para editar suas curvas.
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          /* ANIMATIONTREE BOTTOM DOCK: StateMachine / BlendSpace1D / BlendSpace2D / BlendTree */
          activeObj?.animationTree && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* AnimationTree Sub-Toolbar */}
              <div className="h-9 px-3 border-b border-white/10 bg-[#0D0D12] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-display font-semibold text-white">
                    {activeObj.animationTree.rootType}
                  </span>

                  {activeObj.animationTree.rootType === 'StateMachine' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const tree = activeObj.animationTree!;
                          const id = `state_${Date.now()}`;
                          const newState: AnimationStateNode = {
                            id,
                            name: `Estado_${tree.states.length + 1}`,
                            clipId: activeClip?.id || animations[0]?.id || '',
                            position: {
                              x: 120 + (tree.states.length % 4) * 140,
                              y: 40 + Math.floor(tree.states.length / 4) * 75,
                            },
                            speed: 1,
                          };
                          onUpdateObject({
                            ...activeObj,
                            animationTree: {
                              ...tree,
                              states: [...tree.states, newState],
                            },
                          });
                          setSelectedStateId(id);
                        }}
                        className="h-6 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Novo Estado
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setConnectingFromStateId((cur) =>
                            cur ? null : selectedStateId || activeObj.animationTree!.states[0]?.id || null
                          )
                        }
                        className={`h-6 px-2.5 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                          connectingFromStateId
                            ? 'bg-white text-[#070709] border-white font-semibold'
                            : 'bg-[#14141A] border-white/15 text-zinc-200 hover:text-white'
                        }`}
                      >
                        <ArrowRight className="w-3 h-3" />
                        {connectingFromStateId
                          ? 'Clique no Estado Destino...'
                          : 'Conectar Transição'}
                      </button>
                    </>
                  )}

                  {activeObj.animationTree.rootType === 'BlendSpace1D' && (
                    <button
                      type="button"
                      onClick={() => {
                        const tree = activeObj.animationTree!;
                        const val = Number(
                          tree.parameters[tree.blendSpace1D.parameterName] ?? 0.5
                        );
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...tree,
                            blendSpace1D: {
                              ...tree.blendSpace1D,
                              points: [
                                ...tree.blendSpace1D.points,
                                {
                                  id: `bs1_${Date.now()}`,
                                  clipId: activeClip?.id || animations[0]?.id || '',
                                  value: Number(val.toFixed(2)),
                                },
                              ],
                            },
                          },
                        });
                      }}
                      className="h-6 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Adicionar Ponto 1D
                    </button>
                  )}

                  {activeObj.animationTree.rootType === 'BlendSpace2D' && (
                    <button
                      type="button"
                      onClick={() => {
                        const tree = activeObj.animationTree!;
                        const px = Number(tree.parameters[tree.blendSpace2D.parameterX] ?? 0);
                        const py = Number(tree.parameters[tree.blendSpace2D.parameterY] ?? 0);
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...tree,
                            blendSpace2D: {
                              ...tree.blendSpace2D,
                              points: [
                                ...tree.blendSpace2D.points,
                                {
                                  id: `bs2_${Date.now()}`,
                                  clipId: activeClip?.id || animations[0]?.id || '',
                                  x: Number(px.toFixed(2)),
                                  y: Number(py.toFixed(2)),
                                },
                              ],
                            },
                          },
                        });
                      }}
                      className="h-6 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Adicionar Ponto 2D
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setIsPlayingPreview((p) => !p)}
                  className="h-6 px-2.5 rounded bg-[#14141A] border border-white/15 text-[11px] text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {isPlayingPreview ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                  {isPlayingPreview ? 'Pausar Tree' : 'Simular Tree'}
                </button>
              </div>

              {/* Tree Editor Canvas */}
              {activeObj.animationTree.rootType === 'StateMachine' && (
                <div
                  ref={smCanvasRef}
                  className="flex-1 relative overflow-hidden bg-[#060608]"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)',
                    backgroundSize: '20px 20px',
                  }}
                >
                  {/* Transition SVG Arrows */}
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    <defs>
                      <marker
                        id="sm-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,0 L8,4 L0,8 Z" fill="#a1a1aa" />
                      </marker>
                    </defs>
                    {activeObj.animationTree.transitions.map((tr) => {
                      const fromSt = activeObj.animationTree!.states.find(
                        (s) => s.id === tr.fromStateId
                      );
                      const toSt = activeObj.animationTree!.states.find(
                        (s) => s.id === tr.toStateId
                      );
                      if (!fromSt || !toSt) return null;
                      const x1 = fromSt.position.x + 68;
                      const y1 = fromSt.position.y + 22;
                      const x2 = toSt.position.x + 68;
                      const y2 = toSt.position.y + 22;
                      const isSel = selectedTransitionId === tr.id;
                      return (
                        <g
                          key={tr.id}
                          className="pointer-events-auto cursor-pointer"
                          onClick={() => {
                            setSelectedTransitionId(tr.id);
                            setSelectedStateId(null);
                          }}
                        >
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={isSel ? '#ffffff' : '#71717a'}
                            strokeWidth={isSel ? 2.5 : 1.75}
                            markerEnd="url(#sm-arrow)"
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* State Nodes */}
                  {activeObj.animationTree.states.map((st) => {
                    const isCurrent = activeObj.animationTree!.currentStateId === st.id;
                    const isSel = selectedStateId === st.id;
                    const clipName =
                      animations.find((a) => a.id === st.clipId)?.name || 'Sem Clipe';
                    return (
                      <div
                        key={st.id}
                        style={{ left: st.position.x, top: st.position.y }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (connectingFromStateId && connectingFromStateId !== st.id) {
                            const tree = activeObj.animationTree!;
                            const trId = `tr_${Date.now()}`;
                            onUpdateObject({
                              ...activeObj,
                              animationTree: {
                                ...tree,
                                transitions: [
                                  ...tree.transitions,
                                  {
                                    id: trId,
                                    fromStateId: connectingFromStateId,
                                    toStateId: st.id,
                                    switchMode: 'immediate',
                                    xfadeTime: 0.25,
                                  },
                                ],
                              },
                            });
                            setConnectingFromStateId(null);
                            setSelectedTransitionId(trId);
                            return;
                          }
                          setSelectedStateId(st.id);
                          setSelectedTransitionId(null);
                          setDraggingStateId(st.id);
                        }}
                        className={`absolute w-36 rounded-md border px-2.5 py-1.5 cursor-grab active:cursor-grabbing ${
                          isCurrent
                            ? 'bg-white text-[#070709] border-white shadow-lg'
                            : isSel
                            ? 'bg-[#17171f] text-white border-white/60'
                            : 'bg-[#101016] text-zinc-200 border-white/15 hover:border-white/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold truncate">
                            {st.name}
                          </span>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => handleTravelToState(st)}
                            title="Travel (Transicionar para este estado)"
                            className={`p-0.5 rounded cursor-pointer ${
                              isCurrent
                                ? 'bg-[#070709] text-white'
                                : 'bg-white/10 hover:bg-white hover:text-[#070709]'
                            }`}
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                          </button>
                        </div>
                        <div
                          className={`text-[10px] font-mono-tabular truncate ${
                            isCurrent ? 'text-zinc-700' : 'text-zinc-400'
                          }`}
                        >
                          {clipName}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeObj.animationTree.rootType === 'BlendSpace1D' && (
                <div className="flex-1 p-5 flex flex-col justify-center gap-3 bg-[#060608]">
                  <div className="relative h-12 rounded-lg bg-[#0D0D12] border border-white/12 px-4 flex items-center">
                    <div className="relative w-full h-1 bg-white/15 rounded">
                      {activeObj.animationTree.blendSpace1D.points.map((pt) => {
                        const span = Math.max(
                          0.01,
                          activeObj.animationTree!.blendSpace1D.maxValue -
                            activeObj.animationTree!.blendSpace1D.minValue
                        );
                        const pct =
                          ((pt.value - activeObj.animationTree!.blendSpace1D.minValue) /
                            span) *
                          100;
                        const cName =
                          animations.find((a) => a.id === pt.clipId)?.name || 'Clip';
                        return (
                          <div
                            key={pt.id}
                            style={{ left: `${Math.min(98, Math.max(2, pct))}%` }}
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center"
                          >
                            <div className="w-3 h-3 rotate-45 bg-white border border-black" />
                            <span className="mt-1 text-[10px] font-mono-tabular text-zinc-300 whitespace-nowrap">
                              {cName} ({pt.value})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={activeObj.animationTree.blendSpace1D.minValue}
                    max={activeObj.animationTree.blendSpace1D.maxValue}
                    step={activeObj.animationTree.blendSpace1D.snap || 0.02}
                    value={Number(
                      activeObj.animationTree.parameters[
                        activeObj.animationTree.blendSpace1D.parameterName
                      ] ?? 0
                    )}
                    onChange={(e) =>
                      onUpdateObject({
                        ...activeObj,
                        animationTree: {
                          ...activeObj.animationTree!,
                          parameters: {
                            ...activeObj.animationTree!.parameters,
                            [activeObj.animationTree!.blendSpace1D.parameterName]:
                              Number(e.target.value),
                          },
                        },
                      })
                    }
                    className="w-full accent-white cursor-pointer"
                  />
                </div>
              )}

              {activeObj.animationTree.rootType === 'BlendSpace2D' && (
                <div className="flex-1 p-3 flex items-center justify-center bg-[#060608]">
                  <div
                    ref={bs2dCanvasRef}
                    onPointerDown={(e) => {
                      setDraggingBs2d(true);
                      const box = bs2dCanvasRef.current?.getBoundingClientRect();
                      if (!box) return;
                      const fx = Math.max(0, Math.min(1, (e.clientX - box.left) / Math.max(1, box.width)));
                      const fy = Math.max(0, Math.min(1, 1 - (e.clientY - box.top) / Math.max(1, box.height)));
                      const tree = activeObj.animationTree!;
                      onUpdateObject({
                        ...activeObj,
                        animationTree: {
                          ...tree,
                          parameters: {
                            ...tree.parameters,
                            [tree.blendSpace2D.parameterX]: Number(
                              (tree.blendSpace2D.minX + fx * (tree.blendSpace2D.maxX - tree.blendSpace2D.minX)).toFixed(2)
                            ),
                            [tree.blendSpace2D.parameterY]: Number(
                              (tree.blendSpace2D.minY + fy * (tree.blendSpace2D.maxY - tree.blendSpace2D.minY)).toFixed(2)
                            ),
                          },
                        },
                      });
                    }}
                    className="w-full max-w-md h-44 rounded-lg bg-[#0D0D12] border border-white/15 relative cursor-crosshair overflow-hidden"
                  >
                    <div className="absolute inset-x-0 top-1/2 h-px bg-white/10" />
                    <div className="absolute inset-y-0 left-1/2 w-px bg-white/10" />
                    {activeObj.animationTree.blendSpace2D.points.map((pt) => {
                      const sx =
                        ((pt.x - activeObj.animationTree!.blendSpace2D.minX) /
                          Math.max(
                            0.01,
                            activeObj.animationTree!.blendSpace2D.maxX -
                              activeObj.animationTree!.blendSpace2D.minX
                          )) *
                        100;
                      const sy =
                        100 -
                        ((pt.y - activeObj.animationTree!.blendSpace2D.minY) /
                          Math.max(
                            0.01,
                            activeObj.animationTree!.blendSpace2D.maxY -
                              activeObj.animationTree!.blendSpace2D.minY
                          )) *
                          100;
                      const cName =
                        animations.find((a) => a.id === pt.clipId)?.name || 'Clip';
                      return (
                        <div
                          key={pt.id}
                          style={{ left: `${sx}%`, top: `${sy}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
                        >
                          <div className="w-2.5 h-2.5 rotate-45 bg-zinc-400" />
                          <span className="text-[9px] font-mono-tabular text-zinc-400">
                            {cName}
                          </span>
                        </div>
                      );
                    })}
                    {/* Current 2D Blend Cursor */}
                    {(() => {
                      const tree = activeObj.animationTree!;
                      const px = Number(tree.parameters[tree.blendSpace2D.parameterX] ?? 0);
                      const py = Number(tree.parameters[tree.blendSpace2D.parameterY] ?? 0);
                      const cx =
                        ((px - tree.blendSpace2D.minX) /
                          Math.max(0.01, tree.blendSpace2D.maxX - tree.blendSpace2D.minX)) *
                        100;
                      const cy =
                        100 -
                        ((py - tree.blendSpace2D.minY) /
                          Math.max(0.01, tree.blendSpace2D.maxY - tree.blendSpace2D.minY)) *
                          100;
                      return (
                        <div
                          style={{ left: `${cx}%`, top: `${cy}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white bg-white/30 pointer-events-none"
                        />
                      );
                    })()}
                  </div>
                </div>
              )}

              {activeObj.animationTree.rootType === 'BlendTree' && (
                <div className="flex-1 p-4 flex items-center justify-center gap-4 bg-[#060608] text-xs">
                  <div className="p-3 rounded-lg bg-[#0E0E14] border border-white/15 w-48 flex flex-col gap-1.5">
                    <span className="text-[10px] text-zinc-400">Animation A</span>
                    <PixelSelect
                      value={activeObj.animationTree.blendTree.clipAId}
                      onChange={(val) =>
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...activeObj.animationTree!,
                            blendTree: {
                              ...activeObj.animationTree!.blendTree,
                              clipAId: val,
                            },
                          },
                        })
                      }
                      options={animations.map((c) => ({
                        value: c.id,
                        label: c.name,
                      }))}
                      className="w-full h-7 px-2 rounded"
                    />
                  </div>

                  <ArrowRight className="w-4 h-4 text-zinc-500" />

                  <div className="p-3 rounded-lg bg-[#14141C] border border-white/30 w-52 flex flex-col gap-1.5 text-center">
                    <div className="flex items-center justify-center gap-1.5 font-semibold text-white">
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Blend2</span>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-zinc-300">
                      Peso B: {(activeObj.animationTree.blendTree.blendAmount * 100).toFixed(0)}%
                    </span>
                  </div>

                  <ArrowRight className="w-4 h-4 text-zinc-500" />

                  <div className="p-3 rounded-lg bg-[#0E0E14] border border-white/15 w-48 flex flex-col gap-1.5">
                    <span className="text-[10px] text-zinc-400">Animation B</span>
                    <PixelSelect
                      value={activeObj.animationTree.blendTree.clipBId}
                      onChange={(val) =>
                        onUpdateObject({
                          ...activeObj,
                          animationTree: {
                            ...activeObj.animationTree!,
                            blendTree: {
                              ...activeObj.animationTree!.blendTree,
                              clipBId: val,
                            },
                          },
                        })
                      }
                      options={animations.map((c) => ({
                        value: c.id,
                        label: c.name,
                      }))}
                      className="w-full h-7 px-2 rounded"
                    />
                  </div>
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
};

import * as THREE from 'three';
import {
  AnimationClipAsset,
  AnimationLoopMode,
  AnimationPlayerComponent,
  AnimationTreeComponent,
  BoneAnimationTrack,
  BoneKeyframe,
  KeyframeInterpolation,
  SkeletonBonePose,
  Vec3Tuple,
} from '../types/engine';

export interface HumanoidBoneSpec {
  name: string;
  label: string;
  parent: string | null;
  offset: [number, number, number];
}

export const HUMANOID_BONE_SPECS: HumanoidBoneSpec[] = [
  { name: 'Hips', label: 'Quadril (Hips)', parent: null, offset: [0, 0.96, 0] },
  { name: 'Spine', label: 'Coluna (Spine)', parent: 'Hips', offset: [0, 0.22, 0] },
  { name: 'Chest', label: 'Tórax (Chest)', parent: 'Spine', offset: [0, 0.24, 0] },
  { name: 'Neck', label: 'Pescoço (Neck)', parent: 'Chest', offset: [0, 0.19, 0] },
  { name: 'Head', label: 'Cabeça (Head)', parent: 'Neck', offset: [0, 0.14, 0] },

  { name: 'LeftShoulder', label: 'Ombro Esq.', parent: 'Chest', offset: [-0.14, 0.14, 0] },
  { name: 'LeftUpperArm', label: 'Braço Esq.', parent: 'LeftShoulder', offset: [-0.1, 0, 0] },
  { name: 'LeftLowerArm', label: 'Antebraço Esq.', parent: 'LeftUpperArm', offset: [-0.27, 0, 0] },
  { name: 'LeftHand', label: 'Mão Esq.', parent: 'LeftLowerArm', offset: [-0.24, 0, 0] },

  { name: 'RightShoulder', label: 'Ombro Dir.', parent: 'Chest', offset: [0.14, 0.14, 0] },
  { name: 'RightUpperArm', label: 'Braço Dir.', parent: 'RightShoulder', offset: [0.1, 0, 0] },
  { name: 'RightLowerArm', label: 'Antebraço Dir.', parent: 'RightUpperArm', offset: [0.27, 0, 0] },
  { name: 'RightHand', label: 'Mão Dir.', parent: 'RightLowerArm', offset: [0.24, 0, 0] },

  { name: 'LeftUpperLeg', label: 'Coxa Esq.', parent: 'Hips', offset: [-0.11, -0.04, 0] },
  { name: 'LeftLowerLeg', label: 'Canela Esq.', parent: 'LeftUpperLeg', offset: [0, -0.43, 0] },
  { name: 'LeftFoot', label: 'Pé Esq.', parent: 'LeftLowerLeg', offset: [0, -0.43, 0] },

  { name: 'RightUpperLeg', label: 'Coxa Dir.', parent: 'Hips', offset: [0.11, -0.04, 0] },
  { name: 'RightLowerLeg', label: 'Canela Dir.', parent: 'RightUpperLeg', offset: [0, -0.43, 0] },
  { name: 'RightFoot', label: 'Pé Dir.', parent: 'RightLowerLeg', offset: [0, -0.43, 0] },
];

export interface BuiltRiggedNode {
  rootGroup: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bonesByName: Map<string, THREE.Bone>;
  helper: THREE.SkeletonHelper;
}

interface LimbSegmentDef {
  boneIndex: number;
  secondaryBoneIndex?: number;
  secondaryWeight?: number;
  geometry: THREE.BufferGeometry;
  worldCenter: [number, number, number];
}

function mergeSkinnedSegments(segments: LimbSegmentDef[]): THREE.BufferGeometry {
  let totalVertices = 0;
  let totalIndices = 0;

  const prepared = segments.map((seg) => {
    const g = seg.geometry.index ? seg.geometry.toNonIndexed() : seg.geometry.clone();
    g.translate(seg.worldCenter[0], seg.worldCenter[1], seg.worldCenter[2]);
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    totalVertices += count;
    totalIndices += count;
    return { g, count, seg };
  });

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const skinIndices = new Uint16Array(totalVertices * 4);
  const skinWeights = new Float32Array(totalVertices * 4);

  let offset = 0;
  for (const item of prepared) {
    const posAttr = item.g.attributes.position;
    const normAttr = item.g.attributes.normal;
    const uvAttr = item.g.attributes.uv;
    const w2 = item.seg.secondaryBoneIndex !== undefined ? item.seg.secondaryWeight ?? 0.2 : 0;
    const w1 = 1 - w2;

    for (let i = 0; i < item.count; i++) {
      const vi = offset + i;
      positions[vi * 3] = posAttr.getX(i);
      positions[vi * 3 + 1] = posAttr.getY(i);
      positions[vi * 3 + 2] = posAttr.getZ(i);

      normals[vi * 3] = normAttr.getX(i);
      normals[vi * 3 + 1] = normAttr.getY(i);
      normals[vi * 3 + 2] = normAttr.getZ(i);

      if (uvAttr) {
        uvs[vi * 2] = uvAttr.getX(i);
        uvs[vi * 2 + 1] = uvAttr.getY(i);
      }

      skinIndices[vi * 4] = item.seg.boneIndex;
      skinIndices[vi * 4 + 1] = item.seg.secondaryBoneIndex ?? item.seg.boneIndex;
      skinIndices[vi * 4 + 2] = 0;
      skinIndices[vi * 4 + 3] = 0;

      skinWeights[vi * 4] = w1;
      skinWeights[vi * 4 + 1] = w2;
      skinWeights[vi * 4 + 2] = 0;
      skinWeights[vi * 4 + 3] = 0;
    }

    offset += item.count;
    item.g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const idx = new Uint32Array(totalIndices);
  for (let i = 0; i < totalIndices; i++) idx[i] = i;
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds a real GPU-skinned humanoid rig with 19 articulated THREE.Bones,
 * a real THREE.SkinnedMesh with skinIndex/skinWeight attributes, and a SkeletonHelper.
 */
export function buildRiggedHumanoidNode(
  material?: THREE.Material,
  showSkeleton = true
): BuiltRiggedNode {
  const rootGroup = new THREE.Group();
  const bones: THREE.Bone[] = [];
  const bonesByName = new Map<string, THREE.Bone>();
  const boneIndexMap = new Map<string, number>();

  for (let i = 0; i < HUMANOID_BONE_SPECS.length; i++) {
    const spec = HUMANOID_BONE_SPECS[i];
    const bone = new THREE.Bone();
    bone.name = spec.name;
    bone.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
    bones.push(bone);
    bonesByName.set(spec.name, bone);
    boneIndexMap.set(spec.name, i);

    if (spec.parent && bonesByName.has(spec.parent)) {
      bonesByName.get(spec.parent)!.add(bone);
    } else {
      rootGroup.add(bone);
    }
  }

  rootGroup.updateMatrixWorld(true);
  const bIdx = (name: string) => boneIndexMap.get(name) ?? 0;

  const segments: LimbSegmentDef[] = [
    {
      boneIndex: bIdx('Hips'),
      geometry: new THREE.BoxGeometry(0.32, 0.16, 0.2),
      worldCenter: [0, 0.96, 0],
    },
    {
      boneIndex: bIdx('Spine'),
      secondaryBoneIndex: bIdx('Hips'),
      secondaryWeight: 0.25,
      geometry: new THREE.BoxGeometry(0.3, 0.22, 0.19),
      worldCenter: [0, 1.15, 0],
    },
    {
      boneIndex: bIdx('Chest'),
      secondaryBoneIndex: bIdx('Spine'),
      secondaryWeight: 0.15,
      geometry: new THREE.BoxGeometry(0.4, 0.26, 0.22),
      worldCenter: [0, 1.39, 0],
    },
    {
      boneIndex: bIdx('Neck'),
      geometry: new THREE.CylinderGeometry(0.065, 0.075, 0.12, 12),
      worldCenter: [0, 1.59, 0],
    },
    {
      boneIndex: bIdx('Head'),
      geometry: new THREE.BoxGeometry(0.22, 0.24, 0.22),
      worldCenter: [0, 1.77, 0],
    },
    {
      boneIndex: bIdx('LeftUpperArm'),
      geometry: (() => {
        const g = new THREE.CapsuleGeometry(0.055, 0.17, 6, 10);
        g.rotateZ(Math.PI / 2);
        return g;
      })(),
      worldCenter: [-0.37, 1.56, 0],
    },
    {
      boneIndex: bIdx('LeftLowerArm'),
      secondaryBoneIndex: bIdx('LeftUpperArm'),
      secondaryWeight: 0.12,
      geometry: (() => {
        const g = new THREE.CapsuleGeometry(0.045, 0.16, 6, 10);
        g.rotateZ(Math.PI / 2);
        return g;
      })(),
      worldCenter: [-0.63, 1.56, 0],
    },
    {
      boneIndex: bIdx('LeftHand'),
      geometry: new THREE.BoxGeometry(0.11, 0.06, 0.08),
      worldCenter: [-0.81, 1.56, 0],
    },
    {
      boneIndex: bIdx('RightUpperArm'),
      geometry: (() => {
        const g = new THREE.CapsuleGeometry(0.055, 0.17, 6, 10);
        g.rotateZ(Math.PI / 2);
        return g;
      })(),
      worldCenter: [0.37, 1.56, 0],
    },
    {
      boneIndex: bIdx('RightLowerArm'),
      secondaryBoneIndex: bIdx('RightUpperArm'),
      secondaryWeight: 0.12,
      geometry: (() => {
        const g = new THREE.CapsuleGeometry(0.045, 0.16, 6, 10);
        g.rotateZ(Math.PI / 2);
        return g;
      })(),
      worldCenter: [0.63, 1.56, 0],
    },
    {
      boneIndex: bIdx('RightHand'),
      geometry: new THREE.BoxGeometry(0.11, 0.06, 0.08),
      worldCenter: [0.81, 1.56, 0],
    },
    {
      boneIndex: bIdx('LeftUpperLeg'),
      geometry: new THREE.CapsuleGeometry(0.075, 0.3, 6, 12),
      worldCenter: [-0.11, 0.7, 0],
    },
    {
      boneIndex: bIdx('LeftLowerLeg'),
      secondaryBoneIndex: bIdx('LeftUpperLeg'),
      secondaryWeight: 0.12,
      geometry: new THREE.CapsuleGeometry(0.06, 0.3, 6, 12),
      worldCenter: [-0.11, 0.28, 0],
    },
    {
      boneIndex: bIdx('LeftFoot'),
      geometry: new THREE.BoxGeometry(0.1, 0.07, 0.2),
      worldCenter: [-0.11, 0.045, 0.04],
    },
    {
      boneIndex: bIdx('RightUpperLeg'),
      geometry: new THREE.CapsuleGeometry(0.075, 0.3, 6, 12),
      worldCenter: [0.11, 0.7, 0],
    },
    {
      boneIndex: bIdx('RightLowerLeg'),
      secondaryBoneIndex: bIdx('RightUpperLeg'),
      secondaryWeight: 0.12,
      geometry: new THREE.CapsuleGeometry(0.06, 0.3, 6, 12),
      worldCenter: [0.11, 0.28, 0],
    },
    {
      boneIndex: bIdx('RightFoot'),
      geometry: new THREE.BoxGeometry(0.1, 0.07, 0.2),
      worldCenter: [0.11, 0.045, 0.04],
    },
  ];

  const mergedGeom = mergeSkinnedSegments(segments);
  const skinMat =
    material ||
    new THREE.MeshStandardMaterial({
      color: '#e4e4e7',
      roughness: 0.4,
      metalness: 0.25,
    });

  const skinnedMesh = new THREE.SkinnedMesh(mergedGeom, skinMat);
  skinnedMesh.name = 'RiggedHumanoidMesh';
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.frustumCulled = false;

  const skeleton = new THREE.Skeleton(bones);
  rootGroup.add(skinnedMesh);
  skinnedMesh.bind(skeleton);

  const helper = new THREE.SkeletonHelper(rootGroup);
  helper.visible = showSkeleton;
  const helperMat = helper.material as THREE.LineBasicMaterial;
  if (helperMat) {
    helperMat.depthTest = false;
    helperMat.transparent = true;
    helperMat.opacity = 0.85;
  }
  rootGroup.add(helper);

  return {
    rootGroup,
    skinnedMesh,
    skeleton,
    bonesByName,
    helper,
  };
}

/**
 * Applies static manual bone pose overrides onto a Three.js bone hierarchy.
 */
export function applyBonePosesToNode(
  root: THREE.Object3D,
  bonePoses?: Record<string, SkeletonBonePose>
): void {
  if (!bonePoses) return;
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone && bonePoses[obj.name]) {
      const pose = bonePoses[obj.name];
      obj.rotation.set(
        THREE.MathUtils.degToRad(pose.rotation.x),
        THREE.MathUtils.degToRad(pose.rotation.y),
        THREE.MathUtils.degToRad(pose.rotation.z)
      );
      if (pose.position) {
        const base = HUMANOID_BONE_SPECS.find((s) => s.name === obj.name)?.offset;
        if (base) {
          obj.position.set(
            base[0] + pose.position.x,
            base[1] + pose.position.y,
            base[2] + pose.position.z
          );
        }
      }
    }
  });
}

export function resolveEffectiveLoopMode(clip: AnimationClipAsset): AnimationLoopMode {
  if (clip.loopMode) return clip.loopMode;
  return clip.loop ? 'linear' : 'none';
}

export function wrapAnimationTime(
  t: number,
  duration: number,
  loop: boolean,
  loopMode?: AnimationLoopMode
): number {
  const safeDur = Math.max(0.01, duration);
  const mode = loopMode || (loop ? 'linear' : 'none');
  if (mode === 'none') {
    return Math.max(0, Math.min(safeDur, t));
  }
  if (mode === 'pingpong') {
    const cycle = safeDur * 2;
    const mod = ((t % cycle) + cycle) % cycle;
    return mod <= safeDur ? mod : cycle - mod;
  }
  return ((t % safeDur) + safeDur) % safeDur;
}

export function resolveEffectiveInterpolation(
  trackInterp: KeyframeInterpolation | undefined,
  clipInterp: KeyframeInterpolation
): 'nearest' | 'linear' | 'cubic' {
  const raw = trackInterp || clipInterp;
  if (raw === 'step' || raw === 'nearest') return 'nearest';
  if (raw === 'cubic' || raw === 'smooth') return 'cubic';
  return 'linear';
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function applyGodotEase(alpha: number, ease = 1.0): number {
  const a = Math.max(0, Math.min(1, alpha));
  if (Math.abs(ease - 1.0) < 0.001) return a;
  if (ease > 0) return Math.pow(a, ease);
  return 1 - Math.pow(1 - a, -ease);
}

function interpolateVec3(
  v0: Vec3Tuple,
  v1: Vec3Tuple,
  vPrev: Vec3Tuple,
  vNext: Vec3Tuple,
  alpha: number,
  mode: 'nearest' | 'linear' | 'cubic',
  ease = 1.0
): Vec3Tuple {
  if (mode === 'nearest') return { ...v0 };
  const eased = applyGodotEase(alpha, ease);
  if (mode === 'cubic') {
    return {
      x: catmullRom(vPrev.x, v0.x, v1.x, vNext.x, eased),
      y: catmullRom(vPrev.y, v0.y, v1.y, vNext.y, eased),
      z: catmullRom(vPrev.z, v0.z, v1.z, vNext.z, eased),
    };
  }
  return {
    x: v0.x + (v1.x - v0.x) * eased,
    y: v0.y + (v1.y - v0.y) * eased,
    z: v0.z + (v1.z - v0.z) * eased,
  };
}

/**
 * Converts a Pixel Engine AnimationClipAsset into a real THREE.AnimationClip
 * with QuaternionKeyframeTracks suitable for THREE.AnimationMixer.
 */
export function buildThreeAnimationClip(clipAsset: AnimationClipAsset): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];

  for (const track of clipAsset.tracks) {
    if (track.muted || !track.keyframes || track.keyframes.length === 0) continue;
    const tType = track.trackType || 'bone_pose';
    if (tType !== 'bone_pose') continue;

    const interp = resolveEffectiveInterpolation(track.interpolation, clipAsset.interpolation);
    const threeInterp =
      interp === 'nearest' ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;

    const sorted = [...track.keyframes].sort((a, b) => a.time - b.time);
    const times: number[] = [];
    const quatValues: number[] = [];
    const posValues: number[] = [];
    let hasPos = false;

    const euler = new THREE.Euler();
    const quat = new THREE.Quaternion();

    for (const kf of sorted) {
      times.push(kf.time);
      euler.set(
        THREE.MathUtils.degToRad(kf.rotation.x),
        THREE.MathUtils.degToRad(kf.rotation.y),
        THREE.MathUtils.degToRad(kf.rotation.z),
        'XYZ'
      );
      quat.setFromEuler(euler);
      quatValues.push(quat.x, quat.y, quat.z, quat.w);
      if (kf.position) {
        hasPos = true;
        posValues.push(kf.position.x, kf.position.y, kf.position.z);
      }
    }

    const qTrack = new THREE.QuaternionKeyframeTrack(
      `${track.boneName}.quaternion`,
      times,
      quatValues
    );
    qTrack.setInterpolation(threeInterp);
    tracks.push(qTrack);

    if (hasPos && posValues.length === times.length * 3) {
      const base = HUMANOID_BONE_SPECS.find((b) => b.name === track.boneName)?.offset || [0, 0, 0];
      const offsetPosValues: number[] = [];
      for (let i = 0; i < times.length; i++) {
        offsetPosValues.push(
          base[0] + posValues[i * 3],
          base[1] + posValues[i * 3 + 1],
          base[2] + posValues[i * 3 + 2]
        );
      }
      const pTrack = new THREE.VectorKeyframeTrack(
        `${track.boneName}.position`,
        times,
        offsetPosValues
      );
      pTrack.setInterpolation(threeInterp);
      tracks.push(pTrack);
    }
  }

  return new THREE.AnimationClip(
    clipAsset.name,
    Math.max(0.1, clipAsset.duration),
    tracks
  );
}

export interface ClipSampleSnapshot {
  bonePoses: Record<string, SkeletonBonePose>;
  position?: Vec3Tuple;
  rotation?: Vec3Tuple;
  scale?: Vec3Tuple;
  properties: Record<string, number | boolean>;
}

/**
 * Samples ALL tracks (bone_pose, position_3d, rotation_3d, scale_3d, property)
 * in a Godot-4 compatible AnimationClipAsset at time `t`.
 */
export function sampleClipSnapshotAtTime(
  clipAsset: AnimationClipAsset,
  t: number
): ClipSampleSnapshot {
  const bonePoses: Record<string, SkeletonBonePose> = {};
  const properties: Record<string, number | boolean> = {};
  let position: Vec3Tuple | undefined;
  let rotation: Vec3Tuple | undefined;
  let scale: Vec3Tuple | undefined;

  const time = wrapAnimationTime(t, clipAsset.duration, clipAsset.loop, clipAsset.loopMode);
  const qA = new THREE.Quaternion();
  const qB = new THREE.Quaternion();
  const e = new THREE.Euler();

  for (const track of clipAsset.tracks) {
    if (track.muted || !track.keyframes.length) continue;
    const tType = track.trackType || 'bone_pose';
    const mode = resolveEffectiveInterpolation(track.interpolation, clipAsset.interpolation);
    const sorted = [...track.keyframes].sort((a, b) => a.time - b.time);

    let idx0 = 0;
    let idx1 = sorted.length - 1;
    let alpha = 0;

    if (time <= sorted[0].time) {
      idx0 = 0;
      idx1 = 0;
      alpha = 0;
    } else if (time >= sorted[sorted.length - 1].time) {
      idx0 = sorted.length - 1;
      idx1 = sorted.length - 1;
      alpha = 0;
    } else {
      for (let i = 0; i < sorted.length - 1; i++) {
        if (time >= sorted[i].time && time <= sorted[i + 1].time) {
          idx0 = i;
          idx1 = i + 1;
          const span = Math.max(0.0001, sorted[i + 1].time - sorted[i].time);
          alpha = (time - sorted[i].time) / span;
          break;
        }
      }
    }

    const k0 = sorted[idx0];
    const k1 = sorted[idx1];
    const kPrev = sorted[Math.max(0, idx0 - 1)];
    const kNext = sorted[Math.min(sorted.length - 1, idx1 + 1)];
    const ease = k0.ease ?? 1.0;

    if (tType === 'bone_pose') {
      if (idx0 === idx1 || mode === 'nearest') {
        bonePoses[track.boneName] = {
          rotation: { ...k0.rotation },
          ...(k0.position ? { position: { ...k0.position } } : {}),
        };
      } else {
        let slerpAlpha = applyGodotEase(alpha, ease);
        if (mode === 'cubic') {
          slerpAlpha = slerpAlpha * slerpAlpha * (3 - 2 * slerpAlpha);
        }
        e.set(
          THREE.MathUtils.degToRad(k0.rotation.x),
          THREE.MathUtils.degToRad(k0.rotation.y),
          THREE.MathUtils.degToRad(k0.rotation.z),
          'XYZ'
        );
        qA.setFromEuler(e);

        e.set(
          THREE.MathUtils.degToRad(k1.rotation.x),
          THREE.MathUtils.degToRad(k1.rotation.y),
          THREE.MathUtils.degToRad(k1.rotation.z),
          'XYZ'
        );
        qB.setFromEuler(e);
        qA.slerp(qB, slerpAlpha);
        e.setFromQuaternion(qA, 'XYZ');

        bonePoses[track.boneName] = {
          rotation: {
            x: Number(THREE.MathUtils.radToDeg(e.x).toFixed(2)),
            y: Number(THREE.MathUtils.radToDeg(e.y).toFixed(2)),
            z: Number(THREE.MathUtils.radToDeg(e.z).toFixed(2)),
          },
          ...(k0.position && k1.position
            ? {
                position: interpolateVec3(
                  k0.position,
                  k1.position,
                  kPrev.position || k0.position,
                  kNext.position || k1.position,
                  alpha,
                  mode,
                  ease
                ),
              }
            : {}),
        };
      }
    } else if (tType === 'position_3d') {
      const p0 = k0.position || k0.rotation;
      const p1 = k1.position || k1.rotation;
      position = interpolateVec3(
        p0,
        p1,
        kPrev.position || kPrev.rotation || p0,
        kNext.position || kNext.rotation || p1,
        alpha,
        mode,
        ease
      );
    } else if (tType === 'rotation_3d') {
      rotation = interpolateVec3(
        k0.rotation,
        k1.rotation,
        kPrev.rotation,
        kNext.rotation,
        alpha,
        mode,
        ease
      );
    } else if (tType === 'scale_3d') {
      const s0 = k0.scale || k0.rotation;
      const s1 = k1.scale || k1.rotation;
      scale = interpolateVec3(
        s0,
        s1,
        kPrev.scale || kPrev.rotation || s0,
        kNext.scale || kNext.rotation || s1,
        alpha,
        mode,
        ease
      );
    } else if (tType === 'property') {
      const key = track.propertyPath || track.boneName;
      if (typeof k0.valueBool === 'boolean') {
        properties[key] = k0.valueBool;
      } else {
        const v0 = k0.valueNumber ?? 0;
        const v1 = k1.valueNumber ?? v0;
        if (mode === 'nearest' || idx0 === idx1) {
          properties[key] = v0;
        } else {
          const eased = applyGodotEase(alpha, ease);
          properties[key] =
            mode === 'cubic'
              ? catmullRom(
                  kPrev.valueNumber ?? v0,
                  v0,
                  v1,
                  kNext.valueNumber ?? v1,
                  eased
                )
              : v0 + (v1 - v0) * eased;
        }
      }
    }
  }

  return { bonePoses, position, rotation, scale, properties };
}

/**
 * Samples bone poses only (backward-compatible helper).
 */
export function sampleAnimationClipPoseAtTime(
  clipAsset: AnimationClipAsset,
  t: number
): Record<string, SkeletonBonePose> {
  return sampleClipSnapshotAtTime(clipAsset, t).bonePoses;
}

export interface EvaluatedTreeBlend {
  clipId: string;
  weight: number;
  speed: number;
}

/**
 * Evaluates a Godot 4 AnimationTree (StateMachine, BlendSpace1D, BlendSpace2D, BlendTree)
 * into normalized active clip weights & time scales for real-time Three.js execution.
 */
export function evaluateAnimationTreeWeights(
  tree: AnimationTreeComponent,
  animations: AnimationClipAsset[]
): EvaluatedTreeBlend[] {
  if (!tree.enabled || !tree.active || animations.length === 0) return [];

  if (tree.rootType === 'StateMachine') {
    const activeState =
      tree.states.find((s) => s.id === tree.currentStateId) ||
      tree.states.find((s) => s.id === tree.entryStateId) ||
      tree.states[0];
    if (!activeState || !activeState.clipId) return [];
    return [{ clipId: activeState.clipId, weight: 1, speed: activeState.speed || 1 }];
  }

  if (tree.rootType === 'BlendSpace1D') {
    const pts = [...tree.blendSpace1D.points]
      .filter((p) => p.clipId)
      .sort((a, b) => a.value - b.value);
    if (pts.length === 0) return [];
    const paramRaw = tree.parameters[tree.blendSpace1D.parameterName];
    const x = typeof paramRaw === 'number' ? paramRaw : tree.blendSpace1D.minValue;

    if (pts.length === 1 || x <= pts[0].value) {
      return [{ clipId: pts[0].clipId, weight: 1, speed: 1 }];
    }
    const last = pts[pts.length - 1];
    if (x >= last.value) {
      return [{ clipId: last.clipId, weight: 1, speed: 1 }];
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (x >= a.value && x <= b.value) {
        const span = Math.max(0.0001, b.value - a.value);
        const wB = (x - a.value) / span;
        const wA = 1 - wB;
        if (a.clipId === b.clipId) {
          return [{ clipId: a.clipId, weight: 1, speed: 1 }];
        }
        return [
          { clipId: a.clipId, weight: wA, speed: 1 },
          { clipId: b.clipId, weight: wB, speed: 1 },
        ];
      }
    }
    return [{ clipId: pts[0].clipId, weight: 1, speed: 1 }];
  }

  if (tree.rootType === 'BlendSpace2D') {
    const pts = tree.blendSpace2D.points.filter((p) => p.clipId);
    if (pts.length === 0) return [];
    const px =
      typeof tree.parameters[tree.blendSpace2D.parameterX] === 'number'
        ? (tree.parameters[tree.blendSpace2D.parameterX] as number)
        : 0;
    const py =
      typeof tree.parameters[tree.blendSpace2D.parameterY] === 'number'
        ? (tree.parameters[tree.blendSpace2D.parameterY] as number)
        : 0;

    // Inverse-distance weighting across 2D blend space points
    const rawWeights: Array<{ clipId: string; w: number }> = [];
    let totalW = 0;
    for (const p of pts) {
      const dist = Math.hypot(px - p.x, py - p.y);
      if (dist < 0.005) {
        return [{ clipId: p.clipId, weight: 1, speed: 1 }];
      }
      const w = 1 / (dist * dist + 0.0001);
      rawWeights.push({ clipId: p.clipId, w });
      totalW += w;
    }

    const merged = new Map<string, number>();
    for (const rw of rawWeights) {
      const norm = rw.w / Math.max(0.0001, totalW);
      merged.set(rw.clipId, (merged.get(rw.clipId) || 0) + norm);
    }
    return Array.from(merged.entries()).map(([clipId, weight]) => ({
      clipId,
      weight,
      speed: 1,
    }));
  }

  // BlendTree (Blend2 + TimeScale)
  const { clipAId, clipBId, blendAmount, timeScale } = tree.blendTree;
  const paramBlend = tree.parameters['blend_amount'];
  const paramScale = tree.parameters['time_scale'];
  const amt = Math.max(
    0,
    Math.min(1, typeof paramBlend === 'number' ? paramBlend : blendAmount)
  );
  const spd = typeof paramScale === 'number' ? paramScale : timeScale || 1;
  if (!clipAId && !clipBId) return [];
  if (!clipBId || clipAId === clipBId) {
    return [{ clipId: clipAId || clipBId, weight: 1, speed: spd }];
  }
  if (!clipAId) {
    return [{ clipId: clipBId, weight: 1, speed: spd }];
  }
  return [
    { clipId: clipAId, weight: 1 - amt, speed: spd },
    { clipId: clipBId, weight: amt, speed: spd },
  ];
}

/**
 * Blends multiple sampled snapshots according to normalized AnimationTree weights.
 */
export function blendClipSnapshots(
  samples: Array<{ snapshot: ClipSampleSnapshot; weight: number }>
): ClipSampleSnapshot {
  const valid = samples.filter((s) => s.weight > 0.0001);
  if (valid.length === 0) {
    return { bonePoses: {}, properties: {} };
  }
  if (valid.length === 1) {
    return valid[0].snapshot;
  }

  const totalW = valid.reduce((acc, s) => acc + s.weight, 0) || 1;
  const boneNames = new Set<string>();
  valid.forEach((s) => {
    Object.keys(s.snapshot.bonePoses).forEach((b) => boneNames.add(b));
  });

  const bonePoses: Record<string, SkeletonBonePose> = {};
  const qAcc = new THREE.Quaternion();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();

  boneNames.forEach((bName) => {
    let wSum = 0;
    let first = true;
    const posAcc = { x: 0, y: 0, z: 0 };
    let hasPos = false;

    for (const item of valid) {
      const pose = item.snapshot.bonePoses[bName];
      if (!pose) continue;
      const w = item.weight / totalW;
      eTmp.set(
        THREE.MathUtils.degToRad(pose.rotation.x),
        THREE.MathUtils.degToRad(pose.rotation.y),
        THREE.MathUtils.degToRad(pose.rotation.z),
        'XYZ'
      );
      qTmp.setFromEuler(eTmp);
      if (first) {
        qAcc.copy(qTmp);
        wSum = w;
        first = false;
      } else {
        const t = w / Math.max(0.0001, wSum + w);
        qAcc.slerp(qTmp, t);
        wSum += w;
      }
      if (pose.position) {
        hasPos = true;
        posAcc.x += pose.position.x * w;
        posAcc.y += pose.position.y * w;
        posAcc.z += pose.position.z * w;
      }
    }

    if (!first) {
      eTmp.setFromQuaternion(qAcc, 'XYZ');
      bonePoses[bName] = {
        rotation: {
          x: Number(THREE.MathUtils.radToDeg(eTmp.x).toFixed(2)),
          y: Number(THREE.MathUtils.radToDeg(eTmp.y).toFixed(2)),
          z: Number(THREE.MathUtils.radToDeg(eTmp.z).toFixed(2)),
        },
        ...(hasPos ? { position: posAcc } : {}),
      };
    }
  });

  const blendVec3 = (getter: (s: ClipSampleSnapshot) => Vec3Tuple | undefined): Vec3Tuple | undefined => {
    let used = 0;
    const out = { x: 0, y: 0, z: 0 };
    for (const item of valid) {
      const v = getter(item.snapshot);
      if (!v) continue;
      const w = item.weight;
      out.x += v.x * w;
      out.y += v.y * w;
      out.z += v.z * w;
      used += w;
    }
    if (used <= 0.0001) return undefined;
    return { x: out.x / used, y: out.y / used, z: out.z / used };
  };

  const properties: Record<string, number | boolean> = {};
  const dominant = [...valid].sort((a, b) => b.weight - a.weight)[0];
  Object.assign(properties, dominant.snapshot.properties);

  return {
    bonePoses,
    position: blendVec3((s) => s.position),
    rotation: blendVec3((s) => s.rotation),
    scale: blendVec3((s) => s.scale),
    properties,
  };
}

export function createDefaultAnimationPlayer(
  animations: AnimationClipAsset[]
): AnimationPlayerComponent {
  const firstId = animations[0]?.id;
  return {
    enabled: true,
    assignedClipIds: animations.map((a) => a.id),
    currentClipId: firstId,
    autoplayClipId: firstId,
    speedScale: 1.0,
    playing: true,
  };
}

export function createDefaultAnimationTree(
  animations: AnimationClipAsset[]
): AnimationTreeComponent {
  const idleId = animations[0]?.id || '';
  const runId = animations[1]?.id || idleId;

  return {
    enabled: true,
    active: true,
    rootType: 'StateMachine',
    states: [
      {
        id: 'state_idle',
        name: 'Idle',
        clipId: idleId,
        position: { x: 160, y: 110 },
        speed: 1,
      },
      {
        id: 'state_run',
        name: 'Run',
        clipId: runId,
        position: { x: 400, y: 110 },
        speed: 1,
      },
    ],
    transitions: [
      {
        id: 'tr_idle_run',
        fromStateId: 'state_idle',
        toStateId: 'state_run',
        switchMode: 'immediate',
        xfadeTime: 0.25,
        advanceCondition: 'is_moving',
      },
      {
        id: 'tr_run_idle',
        fromStateId: 'state_run',
        toStateId: 'state_idle',
        switchMode: 'immediate',
        xfadeTime: 0.25,
        advanceCondition: 'is_idle',
      },
    ],
    entryStateId: 'state_idle',
    currentStateId: 'state_idle',
    blendSpace1D: {
      parameterName: 'blend_position',
      minValue: 0,
      maxValue: 1,
      snap: 0.05,
      points: [
        { id: 'bs1_0', clipId: idleId, value: 0 },
        { id: 'bs1_1', clipId: runId, value: 1 },
      ],
    },
    blendSpace2D: {
      parameterX: 'blend_x',
      parameterY: 'blend_y',
      minX: -1,
      maxX: 1,
      minY: -1,
      maxY: 1,
      points: [
        { id: 'bs2_0', clipId: idleId, x: 0, y: 0 },
        { id: 'bs2_1', clipId: runId, x: 0, y: 1 },
      ],
    },
    blendTree: {
      clipAId: idleId,
      clipBId: runId,
      blendAmount: 0.0,
      timeScale: 1.0,
    },
    parameters: {
      blend_position: 0.0,
      blend_x: 0.0,
      blend_y: 0.0,
      blend_amount: 0.0,
      time_scale: 1.0,
      is_moving: false,
      is_idle: true,
    },
  };
}

/**
 * Default procedural humanoid skeletal clips (Idle + Corrida) using real bone keyframes.
 */
export function createDefaultHumanoidClips(): AnimationClipAsset[] {
  return [
    {
      id: 'anim_humanoid_idle',
      name: 'Humanoid_Idle',
      duration: 2.0,
      fps: 30,
      loop: true,
      loopMode: 'linear',
      interpolation: 'cubic',
      source: 'keyframe',
      resourcePath: 'res://animations/humanoid_idle.anim.json',
      tracks: [
        {
          id: 'tr_idle_chest',
          boneName: 'Chest',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:Chest',
          updateMode: 'continuous',
          keyframes: [
            { id: 'kf1', time: 0, rotation: { x: 2, y: 0, z: 0 } },
            { id: 'kf2', time: 1.0, rotation: { x: -2.5, y: 0, z: 0 } },
            { id: 'kf3', time: 2.0, rotation: { x: 2, y: 0, z: 0 } },
          ],
        },
        {
          id: 'tr_idle_larm',
          boneName: 'LeftUpperArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:LeftUpperArm',
          updateMode: 'continuous',
          keyframes: [
            { id: 'kf4', time: 0, rotation: { x: 4, y: 0, z: 68 } },
            { id: 'kf5', time: 1.0, rotation: { x: 0, y: 0, z: 64 } },
            { id: 'kf6', time: 2.0, rotation: { x: 4, y: 0, z: 68 } },
          ],
        },
        {
          id: 'tr_idle_rarm',
          boneName: 'RightUpperArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:RightUpperArm',
          updateMode: 'continuous',
          keyframes: [
            { id: 'kf7', time: 0, rotation: { x: 4, y: 0, z: -68 } },
            { id: 'kf8', time: 1.0, rotation: { x: 0, y: 0, z: -64 } },
            { id: 'kf9', time: 2.0, rotation: { x: 4, y: 0, z: -68 } },
          ],
        },
      ],
    },
    {
      id: 'anim_humanoid_run',
      name: 'Humanoid_RunCycle',
      duration: 0.8,
      fps: 30,
      loop: true,
      loopMode: 'linear',
      interpolation: 'cubic',
      source: 'keyframe',
      resourcePath: 'res://animations/humanoid_run.anim.json',
      tracks: [
        {
          id: 'tr_run_spine',
          boneName: 'Spine',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:Spine',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 10, y: -6, z: 0 } },
            { time: 0.4, rotation: { x: 10, y: 6, z: 0 } },
            { time: 0.8, rotation: { x: 10, y: -6, z: 0 } },
          ],
        },
        {
          id: 'tr_run_luleg',
          boneName: 'LeftUpperLeg',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:LeftUpperLeg',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: -42, y: 0, z: 0 } },
            { time: 0.4, rotation: { x: 38, y: 0, z: 0 } },
            { time: 0.8, rotation: { x: -42, y: 0, z: 0 } },
          ],
        },
        {
          id: 'tr_run_llleg',
          boneName: 'LeftLowerLeg',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:LeftLowerLeg',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 25, y: 0, z: 0 } },
            { time: 0.4, rotation: { x: 65, y: 0, z: 0 } },
            { time: 0.8, rotation: { x: 25, y: 0, z: 0 } },
          ],
        },
        {
          id: 'tr_run_ruleg',
          boneName: 'RightUpperLeg',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:RightUpperLeg',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 38, y: 0, z: 0 } },
            { time: 0.4, rotation: { x: -42, y: 0, z: 0 } },
            { time: 0.8, rotation: { x: 38, y: 0, z: 0 } },
          ],
        },
        {
          id: 'tr_run_rlleg',
          boneName: 'RightLowerLeg',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:RightLowerLeg',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 65, y: 0, z: 0 } },
            { time: 0.4, rotation: { x: 25, y: 0, z: 0 } },
            { time: 0.8, rotation: { x: 65, y: 0, z: 0 } },
          ],
        },
        {
          id: 'tr_run_luarm',
          boneName: 'LeftUpperArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:LeftUpperArm',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 35, y: 0, z: 58 } },
            { time: 0.4, rotation: { x: -35, y: 0, z: 58 } },
            { time: 0.8, rotation: { x: 35, y: 0, z: 58 } },
          ],
        },
        {
          id: 'tr_run_llarm',
          boneName: 'LeftLowerArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:LeftLowerArm',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 0, y: -55, z: 0 } },
            { time: 0.4, rotation: { x: 0, y: -40, z: 0 } },
            { time: 0.8, rotation: { x: 0, y: -55, z: 0 } },
          ],
        },
        {
          id: 'tr_run_ruarm',
          boneName: 'RightUpperArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:RightUpperArm',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: -35, y: 0, z: -58 } },
            { time: 0.4, rotation: { x: 35, y: 0, z: -58 } },
            { time: 0.8, rotation: { x: -35, y: 0, z: -58 } },
          ],
        },
        {
          id: 'tr_run_rlarm',
          boneName: 'RightLowerArm',
          trackType: 'bone_pose',
          propertyPath: 'Skeleton3D:RightLowerArm',
          updateMode: 'continuous',
          keyframes: [
            { time: 0, rotation: { x: 0, y: 40, z: 0 } },
            { time: 0.4, rotation: { x: 0, y: 55, z: 0 } },
            { time: 0.8, rotation: { x: 0, y: 40, z: 0 } },
          ],
        },
      ],
    },
  ];
}

function normalizeBoneName(rawName: string): string {
  const clean = rawName.replace(/^mixamorig:?/i, '').trim();
  const map: Record<string, string> = {
    hips: 'Hips',
    pelvis: 'Hips',
    root: 'Hips',
    spine: 'Spine',
    spine1: 'Chest',
    spine2: 'Chest',
    chest: 'Chest',
    neck: 'Neck',
    head: 'Head',
    leftshoulder: 'LeftShoulder',
    leftarm: 'LeftUpperArm',
    leftupperarm: 'LeftUpperArm',
    leftforearm: 'LeftLowerArm',
    leftlowerarm: 'LeftLowerArm',
    lefthand: 'LeftHand',
    rightshoulder: 'RightShoulder',
    rightarm: 'RightUpperArm',
    rightupperarm: 'RightUpperArm',
    rightforearm: 'RightLowerArm',
    rightlowerarm: 'RightLowerArm',
    righthand: 'RightHand',
    leftupleg: 'LeftUpperLeg',
    leftthigh: 'LeftUpperLeg',
    leftleg: 'LeftLowerLeg',
    leftshin: 'LeftLowerLeg',
    leftfoot: 'LeftFoot',
    rightupleg: 'RightUpperLeg',
    rightthigh: 'RightUpperLeg',
    rightleg: 'RightLowerLeg',
    rightshin: 'RightLowerLeg',
    rightfoot: 'RightFoot',
  };
  return map[clean.toLowerCase()] || clean;
}

/**
 * Converts a Three.js AnimationClip (from GLTFLoader or FBXLoader)
 * into an editable Pixel Engine AnimationClipAsset.
 */
export function convertThreeClipToAsset(
  threeClip: THREE.AnimationClip,
  source: 'model' | 'imported',
  customName?: string
): AnimationClipAsset {
  const tracksByBone = new Map<string, BoneKeyframe[]>();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();

  for (const track of threeClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    const rawBone = dotIdx >= 0 ? track.name.slice(0, dotIdx) : track.name;
    const prop = dotIdx >= 0 ? track.name.slice(dotIdx + 1) : '';
    const boneName = normalizeBoneName(rawBone);

    if (prop === 'quaternion' && track.values.length >= 4) {
      const kfs: BoneKeyframe[] = [];
      const step = track.times.length > 180 ? Math.ceil(track.times.length / 180) : 1;
      for (let i = 0; i < track.times.length; i += step) {
        quat.set(
          track.values[i * 4],
          track.values[i * 4 + 1],
          track.values[i * 4 + 2],
          track.values[i * 4 + 3]
        );
        euler.setFromQuaternion(quat, 'XYZ');
        kfs.push({
          time: Number(track.times[i].toFixed(3)),
          rotation: {
            x: Number(THREE.MathUtils.radToDeg(euler.x).toFixed(2)),
            y: Number(THREE.MathUtils.radToDeg(euler.y).toFixed(2)),
            z: Number(THREE.MathUtils.radToDeg(euler.z).toFixed(2)),
          },
        });
      }
      tracksByBone.set(boneName, kfs);
    }
  }

  const tracks: BoneAnimationTrack[] = [];
  tracksByBone.forEach((keyframes, boneName) => {
    if (keyframes.length > 0) {
      tracks.push({
        id: `tr_${boneName}_${Math.random().toString(36).slice(2, 5)}`,
        boneName,
        trackType: 'bone_pose',
        propertyPath: `Skeleton3D:${boneName}`,
        updateMode: 'continuous',
        keyframes,
      });
    }
  });

  const clipName = customName || threeClip.name || 'Imported_Clip';
  return {
    id: `anim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: clipName,
    duration: Number(Math.max(0.25, threeClip.duration).toFixed(3)),
    fps: 30,
    loop: true,
    loopMode: 'linear',
    interpolation: 'linear',
    source,
    resourcePath: `res://animations/${clipName
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')}.anim.json`,
    tracks,
  };
}

export async function importAnimationJsonFile(file: File): Promise<AnimationClipAsset> {
  const txt = await file.text();
  const parsed = JSON.parse(txt) as AnimationClipAsset;
  if (!parsed || !Array.isArray(parsed.tracks)) {
    throw new Error(`Arquivo "${file.name}" não é um recurso .anim.json válido.`);
  }
  return {
    ...parsed,
    id: `anim_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    name: parsed.name || file.name.replace(/\.anim\.json$/i, ''),
    source: 'imported',
    resourcePath: parsed.resourcePath || `res://animations/${file.name}`,
  };
}

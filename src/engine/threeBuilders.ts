import * as THREE from 'three';
import {
  GeometryKind,
  MaterialAsset,
  TerrainComponent,
  VegetationComponent,
  WaterComponent,
} from '../types/engine';
import { sampleTerrainHeight } from './terrainMath';

export interface AnimatedShaderHandle {
  update: (elapsed: number) => void;
}

export function buildThreeMaterial(
  matAsset: MaterialAsset | undefined,
  animatedHandles: AnimatedShaderHandle[],
  options?: {
    texture?: THREE.Texture | null;
    resolveTexture?: (textureId?: string) => THREE.Texture | null;
    doubleSided?: boolean;
    wireframe?: boolean;
  }
): THREE.Material {
  if (!matAsset) {
    return new THREE.MeshStandardMaterial({
      color: '#e4e4e7',
      roughness: 0.45,
      metalness: 0.15,
      map: options?.texture || null,
      wireframe: Boolean(options?.wireframe),
      side: options?.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
  }

  const baseColor = new THREE.Color(matAsset.color);
  const resolveTex = (id?: string) =>
    id && options?.resolveTexture ? options.resolveTexture(id) : null;

  const albedoMap = options?.texture || resolveTex(matAsset.mapTextureId) || null;
  const normalMap = resolveTex(matAsset.normalMapTextureId);
  const roughnessMap = resolveTex(matAsset.roughnessMapTextureId);
  const metalnessMap = resolveTex(matAsset.metalnessMapTextureId);
  const aoMap = resolveTex(matAsset.aoMapTextureId);
  const emissiveMap = resolveTex(matAsset.emissiveMapTextureId);

  const isDouble = Boolean(options?.doubleSided || matAsset.doubleSided);
  const isWire = Boolean(options?.wireframe || matAsset.wireframe);
  const sp = matAsset.shaderParams || {};
  const uSpeed = sp.speed ?? 1.2;
  const uScale = sp.scale ?? 1.0;
  const uRimPower = sp.rimPower ?? 2.2;
  const uCutoff = sp.cutoff ?? 0.35;
  const secondaryColor = new THREE.Color(
    sp.secondaryColor || matAsset.emissive || '#ffffff'
  );

  if (matAsset.shaderPreset === 'custom') {
    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: baseColor },
        uSecondaryColor: { value: secondaryColor },
        uSpeed: { value: uSpeed },
        uScale: { value: uScale },
        uRimPower: { value: uRimPower },
        uCutoff: { value: uCutoff },
        uHasMap: { value: albedoMap ? 1.0 : 0.0 },
        uMap: { value: albedoMap },
      },
      vertexShader: matAsset.vertexShader,
      fragmentShader: matAsset.fragmentShader,
      transparent: matAsset.opacity < 1,
      wireframe: isWire,
      side: THREE.DoubleSide,
    });
    animatedHandles.push({
      update: (t) => {
        shaderMat.uniforms.uTime.value = t;
      },
    });
    return shaderMat;
  }

  if (matAsset.shaderPreset === 'fresnel') {
    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: baseColor },
        uEmissive: { value: new THREE.Color(matAsset.emissive || '#ffffff') },
        uSecondaryColor: { value: secondaryColor },
        uSpeed: { value: uSpeed },
        uRimPower: { value: uRimPower },
        uOpacity: { value: matAsset.opacity },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uEmissive;
        uniform vec3 uSecondaryColor;
        uniform float uSpeed;
        uniform float uRimPower;
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(viewDir, normalize(vNormal)), 0.0), max(0.3, uRimPower));
          float pulse = 0.85 + 0.15 * sin(uTime * max(0.1, uSpeed) * 1.4);
          vec3 glow = mix(uEmissive, uSecondaryColor, 0.45) * 0.95;
          vec3 col = mix(uColor * 0.55, glow, fresnel * pulse);
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
      transparent: matAsset.opacity < 1,
      wireframe: isWire,
      side: isDouble ? THREE.DoubleSide : THREE.FrontSide,
    });
    animatedHandles.push({
      update: (t) => {
        shaderMat.uniforms.uTime.value = t;
      },
    });
    return shaderMat;
  }

  if (matAsset.shaderPreset === 'hologram') {
    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: baseColor },
        uSpeed: { value: uSpeed },
        uScale: { value: uScale },
        uRimPower: { value: uRimPower },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uSpeed;
        uniform float uScale;
        uniform float uRimPower;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          float stripes = sin((vWorldPos.y * 16.0 * max(0.2, uScale)) - uTime * 4.2 * max(0.1, uSpeed)) * 0.5 + 0.5;
          stripes = pow(stripes, 2.4);
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float rim = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), max(0.3, uRimPower));
          float alpha = clamp(stripes * 0.55 + rim * 0.75, 0.15, 0.92);
          gl_FragColor = vec4(uColor * (0.85 + rim), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      wireframe: isWire,
      side: THREE.DoubleSide,
    });
    animatedHandles.push({
      update: (t) => {
        shaderMat.uniforms.uTime.value = t;
      },
    });
    return shaderMat;
  }

  if (matAsset.shaderPreset === 'lava') {
    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: baseColor },
        uSecondaryColor: { value: secondaryColor },
        uSpeed: { value: uSpeed },
        uScale: { value: uScale },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uSecondaryColor;
        uniform float uSpeed;
        uniform float uScale;
        varying vec2 vUv;
        void main() {
          float sc = 15.0 * max(0.2, uScale);
          float spd = max(0.1, uSpeed);
          float wave = sin(vUv.x * sc + uTime * 1.5 * spd) * cos(vUv.y * sc - uTime * 1.2 * spd);
          float heat = smoothstep(-0.3, 0.8, wave);
          vec3 crust = uColor * 0.22;
          vec3 magma = mix(uSecondaryColor * 0.9, vec3(1.0, 0.72, 0.18), heat);
          gl_FragColor = vec4(mix(crust, magma, heat), 1.0);
        }
      `,
      wireframe: isWire,
      side: isDouble ? THREE.DoubleSide : THREE.FrontSide,
    });
    animatedHandles.push({
      update: (t) => {
        shaderMat.uniforms.uTime.value = t;
      },
    });
    return shaderMat;
  }

  if (matAsset.shaderPreset === 'dissolve') {
    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: baseColor },
        uSecondaryColor: { value: secondaryColor },
        uSpeed: { value: uSpeed },
        uScale: { value: uScale },
        uCutoff: { value: uCutoff },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uSecondaryColor;
        uniform float uSpeed;
        uniform float uScale;
        uniform float uCutoff;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          float n = hash(floor(vUv * 18.0 * max(0.2, uScale)));
          float threshold = clamp(uCutoff + sin(uTime * 1.2 * max(0.1, uSpeed)) * 0.25, 0.02, 0.96);
          if (n < threshold) discard;
          float edge = smoothstep(threshold, threshold + 0.08, n);
          vec3 col = mix(uSecondaryColor * 1.3, uColor, edge);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      wireframe: isWire,
      side: THREE.DoubleSide,
    });
    animatedHandles.push({
      update: (t) => {
        shaderMat.uniforms.uTime.value = t;
      },
    });
    return shaderMat;
  }

  if (matAsset.shaderPreset === 'toon') {
    return new THREE.MeshToonMaterial({
      color: baseColor,
      map: albedoMap,
      normalMap,
      emissive: new THREE.Color(matAsset.emissive || '#000000'),
      emissiveIntensity: matAsset.emissiveIntensity,
      emissiveMap,
      wireframe: isWire,
      transparent: matAsset.opacity < 1,
      opacity: matAsset.opacity,
      side: isDouble ? THREE.DoubleSide : THREE.FrontSide,
    });
  }

  const transmission = matAsset.transmission ?? 0;
  const normalScaleVal = matAsset.normalScale ?? 1.0;
  return new THREE.MeshPhysicalMaterial({
    color: baseColor,
    map: albedoMap,
    normalMap,
    normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
    roughnessMap,
    metalnessMap,
    aoMap,
    emissiveMap,
    roughness: matAsset.roughness,
    metalness: matAsset.metalness,
    emissive: new THREE.Color(matAsset.emissive || '#000000'),
    emissiveIntensity: matAsset.emissiveIntensity,
    clearcoat: matAsset.clearcoat,
    clearcoatRoughness: 0.15,
    ior: matAsset.ior ?? 1.5,
    transmission,
    thickness: transmission > 0 ? 1.1 : 0,
    sheen: matAsset.sheen ?? 0,
    sheenRoughness: 0.5,
    iridescence: matAsset.iridescence ?? 0,
    envMapIntensity: matAsset.envMapIntensity ?? 0.85,
    wireframe: isWire,
    transparent: matAsset.opacity < 1 || transmission > 0,
    opacity: matAsset.opacity,
    side: isDouble ? THREE.DoubleSide : THREE.FrontSide,
  });
}

export function buildCompositeGeometryNode(
  kind: GeometryKind,
  primaryMaterial: THREE.Material,
  castShadow: boolean,
  receiveShadow: boolean
): THREE.Object3D {
  const group = new THREE.Group();

  const applyShadow = (mesh: THREE.Mesh) => {
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  };

  if (kind === 'composite_character') {
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: '#18181b',
      roughness: 0.65,
      metalness: 0.25,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: '#111115',
      roughness: 0.18,
      metalness: 0.85,
      emissive: '#d97706',
      emissiveIntensity: 0.18,
    });

    // Legs (grounded around -0.9 to +0.9 local center for collider height 1.8)
    const legGeo = new THREE.BoxGeometry(0.24, 0.56, 0.26);
    const legL = applyShadow(new THREE.Mesh(legGeo, darkTrimMat));
    legL.position.set(-0.18, -0.62, 0);
    const legR = applyShadow(new THREE.Mesh(legGeo, darkTrimMat));
    legR.position.set(0.18, -0.62, 0);

    // Torso
    const torso = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.72, 0.42), primaryMaterial)
    );
    torso.position.set(0, 0.02, 0);

    // Chest plate accent
    const chest = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.46), darkTrimMat)
    );
    chest.position.set(0, 0.08, 0.02);

    // Backpack power core
    const pack = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.46, 0.2), darkTrimMat)
    );
    pack.position.set(0, 0.05, -0.28);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.18, 0.54, 0.2);
    const armL = applyShadow(new THREE.Mesh(armGeo, primaryMaterial));
    armL.position.set(-0.46, 0.02, 0);
    const armR = applyShadow(new THREE.Mesh(armGeo, primaryMaterial));
    armR.position.set(0.46, 0.02, 0);

    // Helmet & Visor
    const head = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.44), primaryMaterial)
    );
    head.position.set(0, 0.62, 0);

    const visor = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.1), visorMat)
    );
    visor.position.set(0, 0.64, 0.2);

    group.add(legL, legR, torso, chest, pack, armL, armR, head, visor);
    return group;
  }

  if (kind === 'composite_crate') {
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#27272a',
      roughness: 0.35,
      metalness: 0.75,
    });
    const core = applyShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.92), primaryMaterial)
    );
    group.add(core);

    // Frame struts along edges
    const barGeoX = new THREE.BoxGeometry(1.0, 0.1, 0.1);
    const barGeoY = new THREE.BoxGeometry(0.1, 1.0, 0.1);
    const barGeoZ = new THREE.BoxGeometry(0.1, 0.1, 1.0);

    for (const s1 of [-0.46, 0.46]) {
      for (const s2 of [-0.46, 0.46]) {
        const bx = applyShadow(new THREE.Mesh(barGeoX, trimMat));
        bx.position.set(0, s1, s2);
        const by = applyShadow(new THREE.Mesh(barGeoY, trimMat));
        by.position.set(s1, 0, s2);
        const bz = applyShadow(new THREE.Mesh(barGeoZ, trimMat));
        bz.position.set(s1, s2, 0);
        group.add(bx, by, bz);
      }
    }
    return group;
  }

  if (kind === 'composite_crystal') {
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#e4e4e7',
      roughness: 0.2,
      metalness: 0.9,
    });
    const shard = applyShadow(
      new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), primaryMaterial)
    );
    shard.scale.set(0.85, 1.35, 0.85);

    const ring = applyShadow(
      new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.04, 10, 32), ringMat)
    );
    ring.rotation.x = Math.PI / 2.6;

    const ring2 = applyShadow(
      new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.03, 10, 28), ringMat)
    );
    ring2.rotation.y = Math.PI / 3;

    group.add(shard, ring, ring2);
    return group;
  }

  if (kind === 'composite_tree') {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5c4033',
      roughness: 0.92,
      metalness: 0.0,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#2e5c36',
      roughness: 0.82,
      metalness: 0.0,
    });
    const trunk = applyShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.2, 8), trunkMat)
    );
    trunk.position.y = 0.6;
    const c1 = applyShadow(
      new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.3, 8), leafMat)
    );
    c1.position.y = 1.45;
    const c2 = applyShadow(
      new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.1, 8), leafMat)
    );
    c2.position.y = 2.15;
    const c3 = applyShadow(
      new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 8), leafMat)
    );
    c3.position.y = 2.75;
    group.add(trunk, c1, c2, c3);
    return group;
  }

  if (kind === 'composite_car') {
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1f232a', roughness: 0.78, metalness: 0.1 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#1c2a3a', roughness: 0.1, metalness: 0.25, transparent: true, opacity: 0.82 });
    const chassis = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.56, 4.5), primaryMaterial));
    chassis.position.set(0, 0.62, 0);
    const cabin = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.56, 2.24), primaryMaterial));
    cabin.position.set(0, 1.18, 0.14);
    const windows = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.4, 1.92), glassMat);
    windows.position.set(0, 1.16, 0.14);
    group.add(chassis, cabin, windows);
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.84, -1.36], [0.84, -1.36], [-0.84, 1.36], [0.84, 1.36]]) {
      const w = applyShadow(new THREE.Mesh(wheelGeo, darkMat));
      w.position.set(wx, 0.34, wz);
      group.add(w);
    }
    return group;
  }

  if (kind === 'composite_door') {
    const frameMat = new THREE.MeshStandardMaterial({ color: '#4a3728', roughness: 0.72, metalness: 0.08 });
    const handleMat = new THREE.MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.2, metalness: 0.88 });
    const leaf = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.14, 0.05), primaryMaterial));
    leaf.position.set(0, 1.07, 0);
    const fl = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.14), frameMat));
    fl.position.set(-0.48, 1.1, 0);
    const fr = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.14), frameMat));
    fr.position.set(0.48, 1.1, 0);
    const ft = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.06, 0.14), frameMat));
    ft.position.set(0, 2.17, 0);
    const handle = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.03, 0.14), handleMat));
    handle.position.set(0.33, 1.02, 0);
    group.add(leaf, fl, fr, ft, handle);
    return group;
  }

  if (kind === 'composite_stairs') {
    const stepCount = 10;
    const stepH = 0.18;
    const stepD = 0.28;
    const totalD = stepCount * stepD;
    for (let i = 0; i < stepCount; i++) {
      const h = (i + 1) * stepH;
      const step = applyShadow(new THREE.Mesh(new THREE.BoxGeometry(1.2, h, stepD), primaryMaterial));
      step.position.set(0, h * 0.5, -totalD * 0.5 + (i + 0.5) * stepD);
      group.add(step);
    }
    return group;
  }

  if (kind === 'sprite2d') {
    const plane = applyShadow(
      new THREE.Mesh(new THREE.PlaneGeometry(1, 1), primaryMaterial)
    );
    group.add(plane);
    return group;
  }

  let geo: THREE.BufferGeometry;
  switch (kind) {
    case 'sphere':
      geo = new THREE.SphereGeometry(0.5, 28, 20);
      break;
    case 'cylinder':
      geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
      break;
    case 'cone':
      geo = new THREE.ConeGeometry(0.5, 1, 24);
      break;
    case 'capsule':
      geo = new THREE.CapsuleGeometry(0.35, 0.6, 8, 16);
      break;
    case 'torus':
      geo = new THREE.TorusGeometry(0.42, 0.16, 16, 32);
      break;
    case 'plane':
      geo = new THREE.PlaneGeometry(1, 1);
      geo.rotateX(-Math.PI / 2);
      break;
    case 'box':
    default:
      geo = new THREE.BoxGeometry(1, 1, 1);
      break;
  }
  const mesh = applyShadow(new THREE.Mesh(geo, primaryMaterial));
  group.add(mesh);
  return group;
}

export function buildTerrainMesh(terrain: TerrainComponent): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(
    terrain.size,
    terrain.size,
    terrain.segments,
    terrain.segments
  );
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cDeepSand = new THREE.Color('#8a7859');
  const cGrass = new THREE.Color('#355e34');
  const cHighland = new THREE.Color('#4d5e43');
  const cRock = new THREE.Color('#57534e');
  const cSnow = new THREE.Color('#d4d4d8');
  const temp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = sampleTerrainHeight(terrain, x, z, 0);
    posAttr.setY(i, y);

    if (y < 0.25) {
      temp.copy(cDeepSand);
    } else if (y < 2.2) {
      temp.copy(cDeepSand).lerp(cGrass, (y - 0.25) / 1.95);
    } else if (y < 4.4) {
      temp.copy(cGrass).lerp(cHighland, (y - 2.2) / 2.2);
    } else if (y < 6.4) {
      temp.copy(cHighland).lerp(cRock, (y - 4.4) / 2.0);
    } else {
      temp.copy(cRock).lerp(cSnow, Math.min(1, (y - 6.4) / 2.2));
    }

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

export function buildWaterMesh(
  water: WaterComponent,
  animatedHandles: AnimatedShaderHandle[]
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(water.size, water.size, 64, 64);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWaveSpeed: { value: water.waveSpeed },
      uWaveHeight: { value: water.waveHeight },
      uDeepColor: { value: new THREE.Color(water.deepColor) },
      uShallowColor: { value: new THREE.Color(water.shallowColor) },
      uOpacity: { value: water.opacity },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWaveSpeed;
      uniform float uWaveHeight;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec3 pos = position;
        float t = uTime * uWaveSpeed;
        float w = sin(pos.x * 0.45 + t) * cos(pos.z * 0.42 + t * 0.85) * uWaveHeight;
        w += sin(pos.x * 0.9 - t * 1.2) * (uWaveHeight * 0.35);
        pos.y += w;
        vWave = w;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(viewDir.y, 0.0), 3.0);
        float crest = smoothstep(-0.15, 0.2, vWave);
        vec3 base = mix(uDeepColor, uShallowColor, crest);
        vec3 skySpec = vec3(0.82, 0.9, 1.0);
        vec3 col = mix(base, skySpec, fresnel * 0.55);
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  animatedHandles.push({
    update: (t) => {
      mat.uniforms.uTime.value = t;
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
}

export function buildVegetationGroup(
  veg: VegetationComponent,
  terrain: TerrainComponent | undefined,
  terrainOffsetY: number,
  waterY: number | null,
  animatedHandles: AnimatedShaderHandle[]
): THREE.Group {
  const group = new THREE.Group();
  const count = Math.max(1, Math.min(350, veg.count));

  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1.35, 7);
  trunkGeo.translate(0, 0.675, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#523828',
    roughness: 0.92,
    metalness: 0.0,
  });

  const crownGeo = new THREE.ConeGeometry(0.95, 2.5, 8);
  crownGeo.translate(0, 2.2, 0);
  const crownMat = new THREE.MeshStandardMaterial({
    color: '#2c5934',
    roughness: 0.85,
    metalness: 0.0,
  });

  if (veg.windStrength > 0) {
    crownMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uWind = { value: veg.windStrength };
      animatedHandles.push({
        update: (t) => {
          shader.uniforms.uTime.value = t;
        },
      });
      shader.vertexShader =
        'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayWeight = max(0.0, (position.y - 1.0) * 0.45);
        transformed.x += sin(uTime * 1.9 + position.y * 1.4) * uWind * swayWeight * 0.35;
        `
      );
    };
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
  trunks.castShadow = true;
  crowns.castShadow = true;
  crowns.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const colorVar = new THREE.Color();
  const half = veg.spread / 2;

  const rand = (idx: number, salt: number) => {
    const n = Math.sin(idx * 91.7 + veg.seed * 17.3 + salt * 43.1) * 43758.5453;
    return n - Math.floor(n);
  };

  let placed = 0;
  for (let i = 0; i < count * 2 && placed < count; i++) {
    const x = (rand(i, 1) * 2 - 1) * half;
    const z = (rand(i, 2) * 2 - 1) * half;

    // Keep immediate spawn origin clear
    if (Math.hypot(x, z) < 5.5) continue;

    const y = terrain ? sampleTerrainHeight(terrain, x, z, terrainOffsetY) : 0;
    if (waterY !== null && y < waterY + 0.35) continue;

    const s =
      veg.minScale + rand(i, 3) * Math.max(0.1, veg.maxScale - veg.minScale);

    dummy.position.set(x, y - 0.08, z);
    dummy.rotation.set(0, rand(i, 4) * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.9 + rand(i, 5) * 0.25), s);
    dummy.updateMatrix();

    trunks.setMatrixAt(placed, dummy.matrix);
    crowns.setMatrixAt(placed, dummy.matrix);

    const shade = 0.78 + rand(i, 6) * 0.36;
    colorVar.setRGB(0.17 * shade, 0.36 * shade, 0.2 * shade);
    crowns.setColorAt(placed, colorVar);

    placed++;
  }

  trunks.count = placed;
  crowns.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();

  group.add(trunks, crowns);
  return group;
}

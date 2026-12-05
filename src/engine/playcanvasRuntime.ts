import * as pc from 'playcanvas';
import * as THREE from 'three';
import {
  ColliderComponent,
  DimensionMode,
  EnvironmentSettings,
  GameObject,
  MaterialAsset,
  MeshRendererComponent,
  ModelAsset,
  ProjectSettings,
  TerrainComponent,
  TextureAsset,
  Vec3Tuple,
  VegetationComponent,
  WaterComponent,
} from '../types/engine';
import { fbm2D, sampleTerrainHeight } from './terrainMath';
import { sampleChunkedTerrainHeight } from './worldStreaming';
import {
  awaitModelParsed,
  dataUrlToArrayBuffer,
  threeTextureToDataUrl,
} from './modelLoader';
import { computeRealWorldMetricScale } from './metricScale';

export interface AnimatedPcMaterialHandle {
  material: pc.StandardMaterial;
  preset: MaterialAsset['shaderPreset'];
  baseColor: pc.Color;
  secondaryColor: pc.Color;
  baseEmissive: pc.Color;
  baseEmissiveIntensity: number;
  baseOpacity: number;
  speed: number;
  scale: number;
  rimPower: number;
  cutoff: number;
  update: (elapsed: number) => void;
}

export interface AnimatedWaterHandle {
  entity: pc.Entity;
  mesh: pc.Mesh;
  basePositions: Float32Array;
  positions: Float32Array;
  indices: number[] | Uint32Array;
  waveSpeed: number;
  waveHeight: number;
  update: (elapsed: number) => void;
}

export interface AnimatedVegetationHandle {
  swayNodes: Array<{
    entity: pc.Entity;
    phase: number;
    baseYaw: number;
    strength: number;
  }>;
  update: (elapsed: number) => void;
}

export interface PlayCanvasSkyState {
  key: string;
  equirectTex: pc.Texture | null;
  skyboxCubemap: pc.Texture | null;
  lightingSource: pc.Texture | null;
  envAtlas: pc.Texture | null;
}

export interface PlayCanvasEnvPalette {
  zenith: string;
  midSky: string;
  horizon: string;
  ground: string;
  floorColor: string;
  fogColor: string;
  ambientColor: string;
  ambientIntensity: number;
  sunColor: string;
  sunIntensity: number;
  fillColor: string;
  fillIntensity: number;
  cloudLight: string;
  cloudShadow: string;
  cloudOpacity: number;
  starsOpacity: number;
  gridMinor: [number, number, number];
  gridMajor: [number, number, number];
  skyboxIntensity: number;
}

export function hexToPcColor(hex: string, fallback = '#d8dce3'): pc.Color {
  const c = new pc.Color();
  try {
    c.fromString(hex && hex.startsWith('#') ? hex : fallback);
  } catch {
    c.fromString(fallback);
  }
  return c;
}

export function sunDirectionFromAngles(
  elevationDeg: number,
  azimuthDeg: number
): pc.Vec3 {
  const elev = (Math.max(-10, Math.min(89, elevationDeg)) * Math.PI) / 180;
  const azim = (azimuthDeg * Math.PI) / 180;
  const cosE = Math.cos(elev);
  return new pc.Vec3(
    cosE * Math.sin(azim),
    Math.sin(elev),
    cosE * Math.cos(azim)
  ).normalize();
}

export function resolvePlayCanvasToneMapping(
  tm: ProjectSettings['toneMapping']
): number {
  switch (tm) {
    case 'agx':
      return pc.TONEMAP_AGX;
    case 'aces':
      return pc.TONEMAP_ACES2;
    case 'neutral':
      return pc.TONEMAP_NEUTRAL;
    case 'linear':
      return pc.TONEMAP_LINEAR;
    default:
      return pc.TONEMAP_AGX;
  }
}

export function getPlayCanvasEnvironmentPalette(
  env: EnvironmentSettings
): PlayCanvasEnvPalette {
  if (env.skyPreset === 'sunset') {
    return {
      zenith: '#2c4c7c',
      midSky: '#7d6e96',
      horizon: '#f4a97a',
      ground: '#7f7880',
      floorColor: '#b9b4b8',
      fogColor: '#e4b292',
      ambientColor: '#9c8ea0',
      ambientIntensity: Math.max(0.55, env.ambientIntensity * 0.72),
      sunColor: '#ffbe86',
      sunIntensity: 1.55,
      fillColor: '#7ea1d4',
      fillIntensity: 0.45,
      cloudLight: '#ffe1be',
      cloudShadow: '#8d738d',
      cloudOpacity: 0.75,
      starsOpacity: 0.08,
      gridMinor: [0.56, 0.54, 0.57],
      gridMajor: [0.38, 0.36, 0.40],
      skyboxIntensity: 1.0,
    };
  }
  if (env.skyPreset === 'night') {
    return {
      zenith: '#0a1428',
      midSky: '#152544',
      horizon: '#243a60',
      ground: '#1d2432',
      floorColor: '#363f4e',
      fogColor: '#223452',
      ambientColor: '#526c96',
      ambientIntensity: Math.max(0.42, env.ambientIntensity * 0.58),
      sunColor: '#a8c8ff',
      sunIntensity: 0.85,
      fillColor: '#3c5580',
      fillIntensity: 0.35,
      cloudLight: '#4c6790',
      cloudShadow: '#16233a',
      cloudOpacity: 0.42,
      starsOpacity: 0.9,
      gridMinor: [0.30, 0.36, 0.45],
      gridMajor: [0.46, 0.53, 0.64],
      skyboxIntensity: 0.58,
    };
  }
  if (env.skyPreset === 'studio') {
    return {
      zenith: '#8aa7c9',
      midSky: '#b7cce3',
      horizon: '#e2ebf4',
      ground: '#c1c8d1',
      floorColor: '#cfd5de',
      fogColor: '#dbe4ee',
      ambientColor: '#b7c4d4',
      ambientIntensity: Math.max(0.7, env.ambientIntensity * 0.76),
      sunColor: '#ffffff',
      sunIntensity: 1.45,
      fillColor: '#c8daf0',
      fillIntensity: 0.55,
      cloudLight: '#ffffff',
      cloudShadow: '#c9d7e6',
      cloudOpacity: 0.32,
      starsOpacity: 0,
      gridMinor: [0.64, 0.67, 0.72],
      gridMajor: [0.46, 0.50, 0.56],
      skyboxIntensity: 1.05,
    };
  }
  // Default bright Godot 4-style daylight skybox with drifting sunlit clouds & light gray floor
  return {
    zenith: '#3e86d8',
    midSky: '#7ab6ec',
    horizon: '#d8e9f8',
    ground: '#b9c2cd',
    floorColor: '#c7cfd9',
    fogColor: '#d4e4f3',
    ambientColor: '#a9c1dc',
    ambientIntensity: Math.max(0.68, env.ambientIntensity * 0.74),
    sunColor: '#fff8ec',
    sunIntensity: 1.65,
    fillColor: '#a8c9f0',
    fillIntensity: 0.52,
    cloudLight: '#ffffff',
    cloudShadow: '#b7cde3',
    cloudOpacity: 0.84,
    starsOpacity: 0,
    gridMinor: [0.62, 0.66, 0.71],
    gridMajor: [0.44, 0.48, 0.55],
    skyboxIntensity: 1.12,
  };
}

function parseRgbHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates an equirectangular Canvas2D skybox with realistic atmospheric gradient,
 * volumetric-look sunlit cumulus clouds, solar disc + Mie scattering halo, and ground bounce.
 * Converted to PlayCanvas cubemap + EnvLighting atlas so it runs identically on WebGPU & WebGL 2.
 */
function generateProceduralSkyCanvas(
  env: EnvironmentSettings,
  width = 768,
  height = 384
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const pal = getPlayCanvasEnvironmentPalette(env);
  const zenith = parseRgbHex(pal.zenith);
  const midSky = parseRgbHex(pal.midSky);
  const horizon = parseRgbHex(pal.horizon);
  const ground = parseRgbHex(pal.ground);
  const cLight = parseRgbHex(pal.cloudLight);
  const cShadow = parseRgbHex(pal.cloudShadow);
  const sunCol = parseRgbHex(pal.sunColor);

  const sunDir = sunDirectionFromAngles(env.sunElevation, env.sunAzimuth);
  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height; // 0 = zenith (+Y), 0.5 = horizon (0), 1 = nadir (-Y)
    const theta = v * Math.PI;
    const sinTheta = Math.sin(theta);
    const dy = Math.cos(theta); // +1 top, -1 bottom

    // Base vertical sky/ground gradient
    let baseR: number;
    let baseG: number;
    let baseB: number;

    if (dy >= 0) {
      const hBlend = Math.pow(Math.max(0, dy), 0.48);
      const zBlend = smoothstep(0.22, 0.92, dy);
      baseR = lerp(lerp(horizon[0], midSky[0], hBlend), zenith[0], zBlend);
      baseG = lerp(lerp(horizon[1], midSky[1], hBlend), zenith[1], zBlend);
      baseB = lerp(lerp(horizon[2], midSky[2], hBlend), zenith[2], zBlend);
    } else {
      const gBlend = smoothstep(0.0, 0.28, -dy);
      baseR = lerp(horizon[0], ground[0], gBlend);
      baseG = lerp(horizon[1], ground[1], gBlend);
      baseB = lerp(horizon[2], ground[2], gBlend);
    }

    // Cloud plane projection mask (only above horizon)
    const cloudFade = dy > 0.02 ? smoothstep(0.02, 0.18, dy) * (1 - smoothstep(0.86, 0.99, dy)) : 0;
    const projDist = dy > 0.03 ? 1.0 / (dy + 0.14) : 0;

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const phi = (u - 0.5) * Math.PI * 2;
      const dx = sinTheta * Math.sin(phi);
      const dz = sinTheta * Math.cos(phi);

      let r = baseR;
      let g = baseG;
      let b = baseB;

      // Solar disc & Mie scattering glow
      const sunDot = Math.max(0, dx * sunDir.x + dy * sunDir.y + dz * sunDir.z);
      if (dy > -0.08) {
        const horizonMask = smoothstep(-0.08, 0.04, dy);
        const halo = Math.pow(sunDot, 10) * 0.24 * horizonMask;
        const innerHalo = Math.pow(sunDot, 96) * 0.55 * horizonMask;
        const disc = smoothstep(0.9986, 0.9996, sunDot) * 1.15 * horizonMask;
        const glow = halo + innerHalo + disc;
        r = Math.min(255, r + sunCol[0] * glow);
        g = Math.min(255, g + sunCol[1] * glow);
        b = Math.min(255, b + sunCol[2] * glow);
      }

      // Subtle starfield for night preset
      if (pal.starsOpacity > 0 && dy > 0.06) {
        const sx = Math.floor(u * 420);
        const sy = Math.floor(v * 210);
        const h = Math.sin(sx * 127.1 + sy * 311.7) * 43758.5453;
        const frac = h - Math.floor(h);
        if (frac > 0.9962) {
          const twinkle = (frac - 0.9962) / 0.0038;
          const intensity = twinkle * pal.starsOpacity * smoothstep(0.06, 0.32, dy) * 210;
          r = Math.min(255, r + intensity * 0.9);
          g = Math.min(255, g + intensity * 0.95);
          b = Math.min(255, b + intensity);
        }
      }

      // Layered cumulus clouds projected on dome
      if (cloudFade > 0.004 && pal.cloudOpacity > 0) {
        const cx = dx * projDist * 1.18 + 3.4;
        const cz = dz * projDist * 1.18 - 1.7;
        const n1 = fbm2D(cx * 0.55, cz * 0.55, 17);
        const n2 = fbm2D(cx * 1.35 + 4.1, cz * 1.35 - 2.6, 53);
        const density = n1 * 0.72 + n2 * 0.38;
        const alpha = smoothstep(0.08, 0.56, density) * cloudFade * pal.cloudOpacity;
        if (alpha > 0.002) {
          // Sample slightly toward sun for warm lit tops / soft shaded bottoms
          const sunSample = fbm2D(
            (cx + sunDir.x * 0.28) * 0.55,
            (cz + sunDir.z * 0.28) * 0.55,
            17
          );
          const lit = smoothstep(-0.22, 0.28, density - sunSample + 0.18 + sunDot * 0.2);
          const cr = lerp(cShadow[0], cLight[0], lit);
          const cg = lerp(cShadow[1], cLight[1], lit);
          const cb = lerp(cShadow[2], cLight[2], lit);
          r = lerp(r, cr, alpha);
          g = lerp(g, cg, alpha);
          b = lerp(b, cb, alpha);
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.max(0, Math.min(255, r | 0));
      data[idx + 1] = Math.max(0, Math.min(255, g | 0));
      data[idx + 2] = Math.max(0, Math.min(255, b | 0));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function disposePlayCanvasSkyState(state: PlayCanvasSkyState): void {
  state.envAtlas?.destroy();
  state.lightingSource?.destroy();
  state.skyboxCubemap?.destroy();
  state.equirectTex?.destroy();
  state.envAtlas = null;
  state.lightingSource = null;
  state.skyboxCubemap = null;
  state.equirectTex = null;
  state.key = '';
}

export function applyPlayCanvasEnvironment(
  app: pc.Application,
  env: EnvironmentSettings,
  skyState: PlayCanvasSkyState,
  defaultSunEntity: pc.Entity,
  fillLightEntity: pc.Entity,
  hasUserDirectionalLight: boolean,
  floorMat: pc.StandardMaterial
): void {
  const pal = getPlayCanvasEnvironmentPalette(env);
  const key = `${env.skyPreset}_${Math.round(env.sunElevation)}_${Math.round(env.sunAzimuth)}`;

  if (skyState.key !== key) {
    disposePlayCanvasSkyState(skyState);
    const canvas = generateProceduralSkyCanvas(env);
    const equirectTex = new pc.Texture(app.graphicsDevice, {
      name: 'PixelEngineSkyEquirect',
      width: canvas.width,
      height: canvas.height,
      format: pc.PIXELFORMAT_SRGBA8,
      projection: pc.TEXTUREPROJECTION_EQUIRECT,
      addressU: pc.ADDRESS_REPEAT,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      minFilter: pc.FILTER_LINEAR,
      magFilter: pc.FILTER_LINEAR,
      mipmaps: false,
    });
    equirectTex.setSource(canvas);

    const skyboxCubemap = new pc.Texture(app.graphicsDevice, {
      name: 'PixelEngineSkyboxCube',
      width: 512,
      height: 512,
      format: pc.PIXELFORMAT_RGBA8,
      cubemap: true,
      mipmaps: false,
      minFilter: pc.FILTER_LINEAR,
      magFilter: pc.FILTER_LINEAR,
      addressU: pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    });
    pc.reprojectTexture(equirectTex, skyboxCubemap, { numSamples: 1 });

    let lightingSource: pc.Texture | null = null;
    let envAtlas: pc.Texture | null = null;
    try {
      lightingSource = pc.EnvLighting.generateLightingSource(equirectTex, {
        size: 64,
      });
      envAtlas = pc.EnvLighting.generateAtlas(lightingSource, {
        size: 128,
        numReflectionSamples: 64,
        numAmbientSamples: 64,
      });
    } catch {
      lightingSource = null;
      envAtlas = null;
    }

    skyState.key = key;
    skyState.equirectTex = equirectTex;
    skyState.skyboxCubemap = skyboxCubemap;
    skyState.lightingSource = lightingSource;
    skyState.envAtlas = envAtlas;

    app.scene.skybox = skyboxCubemap;
    if (envAtlas) app.scene.envAtlas = envAtlas;
  }

  app.scene.skyboxIntensity = pal.skyboxIntensity;
  app.scene.skyboxMip = 0;

  const amb = hexToPcColor(pal.ambientColor);
  app.scene.ambientLight.set(
    amb.r * pal.ambientIntensity,
    amb.g * pal.ambientIntensity,
    amb.b * pal.ambientIntensity
  );

  app.scene.exposure = Math.max(0.45, Math.min(2.2, env.exposure || 1.05));

  // Seamless atmospheric horizon fog blending infinite light-gray floor into blue sky
  const sceneFog = app.scene.fog;
  if (env.fogEnabled) {
    sceneFog.type = pc.FOG_EXP2;
    sceneFog.color.copy(hexToPcColor(env.fogColor || pal.fogColor));
    sceneFog.density = Math.max(0.002, Math.min(0.08, env.fogDensity || 0.006));
  } else {
    sceneFog.type = pc.FOG_EXP2;
    sceneFog.color.copy(hexToPcColor(pal.fogColor));
    sceneFog.density = 0.0038;
  }

  // Update built-in editor daylight sun & sky bounce fill light
  const sunDir = sunDirectionFromAngles(env.sunElevation, env.sunAzimuth);
  defaultSunEntity.setPosition(sunDir.x * 30, sunDir.y * 30, sunDir.z * 30);
  defaultSunEntity.lookAt(0, 0, 0);
  if (defaultSunEntity.light) {
    defaultSunEntity.enabled = !hasUserDirectionalLight;
    defaultSunEntity.light.color = hexToPcColor(pal.sunColor);
    defaultSunEntity.light.intensity = pal.sunIntensity;
    defaultSunEntity.light.castShadows = env.shadowsEnabled;
  }

  fillLightEntity.setPosition(-sunDir.x * 20, 14, -sunDir.z * 20);
  fillLightEntity.lookAt(0, 0, 0);
  if (fillLightEntity.light) {
    fillLightEntity.light.color = hexToPcColor(pal.fillColor);
    fillLightEntity.light.intensity = hasUserDirectionalLight
      ? pal.fillIntensity * 0.72
      : pal.fillIntensity;
  }

  // Update infinite light gray editor floor material
  floorMat.diffuse.copy(hexToPcColor(pal.floorColor));
  floorMat.update();
}

export function createInfiniteFloorEntity(app: pc.Application): {
  entity: pc.Entity;
  material: pc.StandardMaterial;
} {
  const mat = new pc.StandardMaterial();
  mat.name = 'PixelInfiniteEditorFloor';
  mat.diffuse.copy(hexToPcColor('#c7cfd9'));
  mat.useMetalness = true;
  mat.metalness = 0.0;
  mat.gloss = 0.06;
  mat.ambient.set(0.95, 0.95, 0.97);
  mat.cull = pc.CULLFACE_NONE;
  mat.update();

  const mesh = pc.Mesh.fromGeometry(
    app.graphicsDevice,
    new pc.PlaneGeometry({ halfExtents: new pc.Vec2(450, 450), widthSegments: 1, lengthSegments: 1 })
  );
  const entity = new pc.Entity('__PixelInfiniteFloor__');
  entity.addComponent('render', {
    meshInstances: [new pc.MeshInstance(mesh, mat)],
    castShadows: false,
    receiveShadows: true,
  });
  entity.setPosition(0, -0.004, 0);
  app.root.addChild(entity);
  return { entity, material: mat };
}

// Reusable scratch buffers for zero-GC infinite grid drawing every frame
const gridPositions: pc.Vec3[] = [];
const gridColors: pc.Color[] = [];

function pushSeg(
  count: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  r: number,
  g: number,
  b: number,
  a = 1
): number {
  let p1 = gridPositions[count];
  if (!p1) {
    p1 = new pc.Vec3();
    gridPositions[count] = p1;
  }
  p1.set(x1, y1, z1);

  let p2 = gridPositions[count + 1];
  if (!p2) {
    p2 = new pc.Vec3();
    gridPositions[count + 1] = p2;
  }
  p2.set(x2, y2, z2);

  let c1 = gridColors[count];
  if (!c1) {
    c1 = new pc.Color();
    gridColors[count] = c1;
  }
  c1.set(r, g, b, a);

  let c2 = gridColors[count + 1];
  if (!c2) {
    c2 = new pc.Color();
    gridColors[count + 1] = c2;
  }
  c2.set(r, g, b, a);

  return count + 2;
}

/**
 * Draws a crisp Godot 4-style infinite adaptive multi-LOD perspective grid
 * plus flat red X / blue Z axis lines and subtle vertical green Y line.
 * Intentionally draws NO 3D arrow cones at the origin so unselected objects stay clean.
 */
export function drawPlayCanvasInfiniteGrid(
  app: pc.Application,
  camPos: pc.Vec3,
  dimension: DimensionMode,
  env: EnvironmentSettings
): void {
  if (!env.gridVisible) return;

  const pal = getPlayCanvasEnvironmentPalette(env);
  const [mr, mg, mb] = pal.gridMinor;
  const [jr, jg, jb] = pal.gridMajor;
  const floorCol = hexToPcColor(pal.floorColor);

  let count = 0;

  if (dimension === '2D') {
    const step = 1;
    const majorEvery = 5;
    const half = 45;
    const cx = Math.round(camPos.x / majorEvery) * majorEvery;
    const cy = Math.round(camPos.y / majorEvery) * majorEvery;

    for (let i = -half; i <= half; i++) {
      const wx = cx + i * step;
      if (wx === 0) continue;
      const isMajor = wx % majorEvery === 0;
      const fade = Math.max(0.08, 1 - Math.abs(i) / half);
      const r = lerp(floorCol.r, isMajor ? jr : mr, fade * (isMajor ? 0.85 : 0.45));
      const g = lerp(floorCol.g, isMajor ? jg : mg, fade * (isMajor ? 0.85 : 0.45));
      const b = lerp(floorCol.b, isMajor ? jb : mb, fade * (isMajor ? 0.85 : 0.45));
      count = pushSeg(count, wx, cy - half, -0.02, wx, cy + half, -0.02, r, g, b, 1);
    }
    for (let j = -half; j <= half; j++) {
      const wy = cy + j * step;
      if (wy === 0) continue;
      const isMajor = wy % majorEvery === 0;
      const fade = Math.max(0.08, 1 - Math.abs(j) / half);
      const r = lerp(floorCol.r, isMajor ? jr : mr, fade * (isMajor ? 0.85 : 0.45));
      const g = lerp(floorCol.g, isMajor ? jg : mg, fade * (isMajor ? 0.85 : 0.45));
      const b = lerp(floorCol.b, isMajor ? jb : mb, fade * (isMajor ? 0.85 : 0.45));
      count = pushSeg(count, cx - half, wy, -0.02, cx + half, wy, -0.02, r, g, b, 1);
    }
    // Red X & Green Y axes
    count = pushSeg(count, cx - 120, 0, -0.01, cx + 120, 0, -0.01, 0.88, 0.28, 0.28, 1);
    count = pushSeg(count, 0, cy - 120, -0.01, 0, cy + 120, -0.01, 0.18, 0.76, 0.36, 1);
  } else {
    const camH = Math.max(2, Math.abs(camPos.y));
    const fineStep = camH > 55 ? 10 : 1;
    const majorStep = fineStep * 10;
    const halfFine = fineStep === 1 ? 42 : 24;
    const spanFine = halfFine * fineStep;
    const yFine = 0.002;
    const yMajor = 0.004;
    const yAxis = 0.007;

    const snapX = Math.round(camPos.x / majorStep) * majorStep;
    const snapZ = Math.round(camPos.z / majorStep) * majorStep;

    // Fine 1m (or 10m when high up) grid lines
    const fineWeight = fineStep === 1 ? Math.max(0, 1 - smoothstep(26, 56, camH)) : 0.55;
    if (fineWeight > 0.02) {
      for (let i = -halfFine; i <= halfFine; i++) {
        const wx = snapX + i * fineStep;
        const wz = snapZ + i * fineStep;
        const distNorm = Math.abs(i) / halfFine;
        const fade = (1 - distNorm * distNorm) * fineWeight * 0.55;
        const r = lerp(floorCol.r, mr, fade);
        const g = lerp(floorCol.g, mg, fade);
        const b = lerp(floorCol.b, mb, fade);

        if (wx !== 0 && wx % majorStep !== 0) {
          count = pushSeg(count, wx, yFine, snapZ - spanFine, wx, yFine, snapZ + spanFine, r, g, b, 1);
        }
        if (wz !== 0 && wz % majorStep !== 0) {
          count = pushSeg(count, snapX - spanFine, yFine, wz, snapX + spanFine, yFine, wz, r, g, b, 1);
        }
      }
    }

    // Major 10m (or 100m) grid lines extending far toward the horizon
    const halfMajor = 18;
    const spanMajor = halfMajor * majorStep;
    for (let i = -halfMajor; i <= halfMajor; i++) {
      const wx = snapX + i * majorStep;
      const wz = snapZ + i * majorStep;
      const distNorm = Math.abs(i) / halfMajor;
      const fade = (1 - distNorm * distNorm) * 0.85;
      const r = lerp(floorCol.r, jr, fade);
      const g = lerp(floorCol.g, jg, fade);
      const b = lerp(floorCol.b, jb, fade);

      if (wx !== 0) {
        count = pushSeg(count, wx, yMajor, snapZ - spanMajor, wx, yMajor, snapZ + spanMajor, r, g, b, 1);
      }
      if (wz !== 0) {
        count = pushSeg(count, snapX - spanMajor, yMajor, wz, snapX + spanMajor, yMajor, wz, r, g, b, 1);
      }
    }

    // Clean infinite flat XYZ world axes (Red X, Blue Z, subtle Green Y vertical line — NO 3D arrow cones!)
    const axisSpan = Math.max(260, spanMajor);
    count = pushSeg(count, snapX - axisSpan, yAxis, 0, snapX + axisSpan, yAxis, 0, 0.86, 0.27, 0.27, 1);
    count = pushSeg(count, 0, yAxis, snapZ - axisSpan, 0, yAxis, snapZ + axisSpan, 0.24, 0.50, 0.92, 1);
    count = pushSeg(count, 0, 0, 0, 0, 40, 0, 0.26, 0.72, 0.36, 0.65);
  }

  if (count > 0) {
    app.drawLines(
      gridPositions.slice(0, count),
      gridColors.slice(0, count),
      true
    );
  }
}

export function drawSelectionBounds(app: pc.Application, entity: pc.Entity): void {
  const renders = entity.findComponents('render') as pc.RenderComponent[];
  const box = new pc.BoundingBox();
  let initialized = false;

  for (const rc of renders) {
    if (!rc.enabled) continue;
    for (const mi of rc.meshInstances) {
      if (!initialized) {
        box.copy(mi.aabb);
        initialized = true;
      } else {
        box.add(mi.aabb);
      }
    }
  }

  if (!initialized) {
    box.center.copy(entity.getPosition());
    box.halfExtents.set(0.45, 0.45, 0.45);
  } else {
    box.halfExtents.x = Math.max(0.08, box.halfExtents.x + 0.025);
    box.halfExtents.y = Math.max(0.08, box.halfExtents.y + 0.025);
    box.halfExtents.z = Math.max(0.08, box.halfExtents.z + 0.025);
  }

  const c = box.center;
  const h = box.halfExtents;
  const corners = [
    new pc.Vec3(c.x - h.x, c.y - h.y, c.z - h.z),
    new pc.Vec3(c.x + h.x, c.y - h.y, c.z - h.z),
    new pc.Vec3(c.x + h.x, c.y + h.y, c.z - h.z),
    new pc.Vec3(c.x - h.x, c.y + h.y, c.z - h.z),
    new pc.Vec3(c.x - h.x, c.y - h.y, c.z + h.z),
    new pc.Vec3(c.x + h.x, c.y - h.y, c.z + h.z),
    new pc.Vec3(c.x + h.x, c.y + h.y, c.z + h.z),
    new pc.Vec3(c.x - h.x, c.y + h.y, c.z + h.z),
  ];
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const col = new pc.Color(1, 0.62, 0.18, 1);
  const pts: pc.Vec3[] = [];
  const cols: pc.Color[] = [];
  for (const [a, b] of edges) {
    pts.push(corners[a], corners[b]);
    cols.push(col, col);
  }
  app.drawLines(pts, cols, true);
}

export function drawColliderWireframe(
  app: pc.Application,
  obj: GameObject,
  col: ColliderComponent,
  entity?: pc.Entity
): void {
  const pos = entity ? entity.getPosition() : new pc.Vec3(obj.transform.position.x, obj.transform.position.y, obj.transform.position.z);
  const scale = entity ? entity.getLocalScale() : new pc.Vec3(obj.transform.scale.x, obj.transform.scale.y, obj.transform.scale.z);
  const off = col.offset || { x: 0, y: 0, z: 0 };
  const cx = pos.x + off.x;
  const cy = pos.y + off.y;
  const cz = pos.z + off.z;
  const sx = Math.abs(scale.x);
  const sy = Math.abs(scale.y);
  const sz = Math.abs(scale.z);
  const lineCol = col.isTrigger
    ? new pc.Color(0.95, 0.75, 0.18, 1)
    : new pc.Color(0.2, 0.9, 0.55, 1);
  const pts: pc.Vec3[] = [];
  const cols: pc.Color[] = [];

  if (col.shape === 'sphere') {
    const r = Math.max(col.radius * sx, col.radius * sy, col.radius * sz);
    const segs = 24;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      pts.push(
        new pc.Vec3(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cz),
        new pc.Vec3(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz),
        new pc.Vec3(cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r),
        new pc.Vec3(cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r),
        new pc.Vec3(cx, cy + Math.cos(a0) * r, cz + Math.sin(a0) * r),
        new pc.Vec3(cx, cy + Math.cos(a1) * r, cz + Math.sin(a1) * r)
      );
      for (let k = 0; k < 6; k++) cols.push(lineCol);
    }
  } else {
    const hx = col.shape === 'capsule' ? Math.max(0.1, col.radius) * sx : col.size.x * 0.5 * sx;
    const hy =
      col.shape === 'capsule'
        ? Math.max(col.radius * 2, col.height ?? Math.max(col.size.y, 1.8)) * 0.5 * sy
        : col.size.y * 0.5 * sy;
    const hz = col.shape === 'capsule' ? Math.max(0.1, col.radius) * sz : col.size.z * 0.5 * sz;
    const corners = [
      new pc.Vec3(cx - hx, cy - hy, cz - hz),
      new pc.Vec3(cx + hx, cy - hy, cz - hz),
      new pc.Vec3(cx + hx, cy + hy, cz - hz),
      new pc.Vec3(cx - hx, cy + hy, cz - hz),
      new pc.Vec3(cx - hx, cy - hy, cz + hz),
      new pc.Vec3(cx + hx, cy - hy, cz + hz),
      new pc.Vec3(cx + hx, cy + hy, cz + hz),
      new pc.Vec3(cx - hx, cy + hy, cz + hz),
    ];
    const edges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [a, b] of edges) {
      pts.push(corners[a], corners[b]);
      cols.push(lineCol, lineCol);
    }
  }
  app.drawLines(pts, cols, true);
}

export function drawCameraFrustumHelper(app: pc.Application, entity: pc.Entity, isSelected: boolean): void {
  const pos = entity.getPosition();
  const fwd = entity.forward.clone();
  const right = entity.right.clone();
  const up = entity.up.clone();
  const dist = 1.4;
  const hw = 0.72;
  const hh = 0.42;

  const fc = pos.clone().add(fwd.clone().mulScalar(dist));
  const tl = fc.clone().add(up.clone().mulScalar(hh)).sub(right.clone().mulScalar(hw));
  const tr = fc.clone().add(up.clone().mulScalar(hh)).add(right.clone().mulScalar(hw));
  const br = fc.clone().sub(up.clone().mulScalar(hh)).add(right.clone().mulScalar(hw));
  const bl = fc.clone().sub(up.clone().mulScalar(hh)).sub(right.clone().mulScalar(hw));

  const col = isSelected ? new pc.Color(1, 0.7, 0.2, 1) : new pc.Color(0.55, 0.35, 0.85, 0.9);
  const pts = [
    pos, tl, pos, tr, pos, br, pos, bl,
    tl, tr, tr, br, br, bl, bl, tl,
  ];
  app.drawLines(pts, pts.map(() => col), true);
}

export function drawLightHelper(
  app: pc.Application,
  entity: pc.Entity,
  kind: 'directional' | 'point' | 'spot' | 'hemisphere',
  colorHex: string,
  isSelected: boolean
): void {
  const pos = entity.getPosition();
  const col = isSelected ? new pc.Color(1, 0.78, 0.25, 1) : hexToPcColor(colorHex, '#ffe9a8');
  const r = 0.28;
  const pts: pc.Vec3[] = [];
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pts.push(
      new pc.Vec3(pos.x + Math.cos(a0) * r, pos.y, pos.z + Math.sin(a0) * r),
      new pc.Vec3(pos.x + Math.cos(a1) * r, pos.y, pos.z + Math.sin(a1) * r)
    );
  }
  if (kind === 'directional' || kind === 'spot') {
    const fwd = entity.forward.clone().mulScalar(1.3);
    pts.push(pos, pos.clone().add(fwd));
  }
  app.drawLines(pts, pts.map(() => col), true);
}

export function loadPlayCanvasTexture(
  device: pc.GraphicsDevice,
  texAsset: TextureAsset,
  cache: Map<string, pc.Texture>,
  srgb: boolean,
  onReady?: () => void
): pc.Texture {
  const key = `${texAsset.id}_${texAsset.filter || 'linear'}_${srgb ? 'srgb' : 'lin'}_${texAsset.dataUrl.length}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const filter = texAsset.filter === 'nearest' ? pc.FILTER_NEAREST : pc.FILTER_LINEAR_MIPMAP_LINEAR;
  const magFilter = texAsset.filter === 'nearest' ? pc.FILTER_NEAREST : pc.FILTER_LINEAR;

  const tex = new pc.Texture(device, {
    name: texAsset.name,
    width: 2,
    height: 2,
    format: srgb ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_REPEAT,
    minFilter: filter,
    magFilter,
    anisotropy: Math.min(8, device.maxAnisotropy || 1),
    mipmaps: texAsset.filter !== 'nearest',
  });
  cache.set(key, tex);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      tex.setSource(img);
      onReady?.();
    } catch {
      // Ignore if device was destroyed while loading
    }
  };
  img.src = texAsset.dataUrl;
  return tex;
}

export function buildPlayCanvasMaterial(
  device: pc.GraphicsDevice,
  matAsset: MaterialAsset | undefined,
  textures: TextureAsset[],
  texCache: Map<string, pc.Texture>,
  animatedOut: AnimatedPcMaterialHandle[],
  meshOverride?: {
    textureId?: string;
    uvScale?: number;
    doubleSided?: boolean;
  }
): pc.StandardMaterial {
  const mat = new pc.StandardMaterial();
  const baseColor = hexToPcColor(matAsset?.color ?? '#d8dce3');
  const roughness = Math.max(0.02, Math.min(1, matAsset?.roughness ?? 0.45));
  const metalness = Math.max(0, Math.min(1, matAsset?.metalness ?? 0.08));
  const emissive = hexToPcColor(matAsset?.emissive ?? '#000000', '#000000');
  const emissiveIntensity = matAsset?.emissiveIntensity ?? 0;
  const opacity = Math.max(0.02, Math.min(1, matAsset?.opacity ?? 1));
  const doubleSided = Boolean(meshOverride?.doubleSided || matAsset?.doubleSided);

  mat.name = matAsset?.name || 'Default PBR';
  mat.diffuse.copy(baseColor);
  mat.useMetalness = true;
  mat.metalness = metalness;
  mat.gloss = 1 - roughness;
  mat.emissive.copy(emissive);
  mat.emissiveIntensity = emissiveIntensity;
  mat.opacity = opacity;

  if (opacity < 0.99 || matAsset?.shaderPreset === 'hologram') {
    mat.blendType = pc.BLEND_NORMAL;
    mat.depthWrite = opacity > 0.7;
  }

  if ((matAsset?.clearcoat ?? 0) > 0.01) {
    mat.clearCoat = Math.min(1, matAsset!.clearcoat);
    mat.clearCoatGloss = 0.88;
  }
  if ((matAsset?.transmission ?? 0) > 0.01) {
    mat.refraction = Math.min(1, matAsset!.transmission!);
    mat.refractionIndex = 1 / Math.max(1.01, matAsset?.ior ?? 1.45);
    mat.blendType = pc.BLEND_NORMAL;
  }
  if ((matAsset?.sheen ?? 0) > 0.01) {
    mat.useSheen = true;
    mat.sheen.copy(baseColor);
    mat.sheenGloss = 0.45;
  }
  if ((matAsset?.iridescence ?? 0) > 0.01) {
    mat.useIridescence = true;
    mat.iridescence = Math.min(1, matAsset!.iridescence!);
  }

  mat.cull = doubleSided ? pc.CULLFACE_NONE : pc.CULLFACE_BACK;
  mat.twoSidedLighting = doubleSided;

  const repX = (matAsset?.uvRepeat?.x ?? 1) * (meshOverride?.uvScale ?? 1);
  const repY = (matAsset?.uvRepeat?.y ?? 1) * (meshOverride?.uvScale ?? 1);

  const findTex = (id?: string) => (id ? textures.find((t) => t.id === id) : undefined);
  const albedoAsset = findTex(meshOverride?.textureId || matAsset?.mapTextureId);
  const normalAsset = findTex(matAsset?.normalMapTextureId);
  const roughAsset = findTex(matAsset?.roughnessMapTextureId);
  const metalAsset = findTex(matAsset?.metalnessMapTextureId);
  const aoAsset = findTex(matAsset?.aoMapTextureId);
  const emissiveAsset = findTex(matAsset?.emissiveMapTextureId);

  const refresh = () => {
    try {
      mat.update();
    } catch {
      // Safe if material was destroyed
    }
  };

  if (albedoAsset) {
    mat.diffuseMap = loadPlayCanvasTexture(device, albedoAsset, texCache, true, refresh);
    mat.diffuseMapTiling.set(repX, repY);
  }
  if (normalAsset) {
    mat.normalMap = loadPlayCanvasTexture(device, normalAsset, texCache, false, refresh);
    mat.normalMapTiling.set(repX, repY);
    mat.bumpiness = matAsset?.normalScale ?? 1;
  }
  if (roughAsset) {
    mat.glossMap = loadPlayCanvasTexture(device, roughAsset, texCache, false, refresh);
    mat.glossInvert = true;
    mat.glossMapTiling.set(repX, repY);
  }
  if (metalAsset) {
    mat.metalnessMap = loadPlayCanvasTexture(device, metalAsset, texCache, false, refresh);
    mat.metalnessMapTiling.set(repX, repY);
  }
  if (aoAsset) {
    mat.aoMap = loadPlayCanvasTexture(device, aoAsset, texCache, false, refresh);
    mat.aoMapTiling.set(repX, repY);
  }
  if (emissiveAsset) {
    mat.emissiveMap = loadPlayCanvasTexture(device, emissiveAsset, texCache, true, refresh);
    mat.emissiveMapTiling.set(repX, repY);
  }

  const preset = matAsset?.shaderPreset ?? 'standard';
  if (preset !== 'standard') {
    const params = matAsset?.shaderParams ?? {};
    const secondary = hexToPcColor(params.secondaryColor ?? '#66c2ff');
    const speed = params.speed ?? 1.5;
    const scale = params.scale ?? 2.0;
    const rimPower = params.rimPower ?? 2.4;
    const cutoff = params.cutoff ?? 0.5;

    if (preset === 'fresnel') {
      mat.useIridescence = true;
      mat.iridescence = 0.72;
      mat.emissive.copy(secondary);
      mat.emissiveIntensity = Math.max(0.35, emissiveIntensity);
    } else if (preset === 'hologram') {
      mat.blendType = pc.BLEND_NORMAL;
      mat.depthWrite = false;
      mat.opacity = Math.min(opacity, 0.58);
      mat.emissive.copy(baseColor);
      mat.emissiveIntensity = 0.9;
      mat.cull = pc.CULLFACE_NONE;
    } else if (preset === 'lava') {
      mat.emissive.copy(secondary);
      mat.emissiveIntensity = Math.max(0.9, emissiveIntensity);
      mat.gloss = 0.25;
    } else if (preset === 'toon') {
      mat.gloss = 0.15;
      mat.metalness = 0.0;
    } else if (preset === 'dissolve') {
      mat.alphaTest = cutoff;
    }

    const handle: AnimatedPcMaterialHandle = {
      material: mat,
      preset,
      baseColor: baseColor.clone(),
      secondaryColor: secondary,
      baseEmissive: emissive.clone(),
      baseEmissiveIntensity: emissiveIntensity,
      baseOpacity: opacity,
      speed,
      scale,
      rimPower,
      cutoff,
      update: (elapsed: number) => {
        const wave = 0.5 + 0.5 * Math.sin(elapsed * speed * 2.1);
        if (preset === 'fresnel') {
          mat.emissiveIntensity = 0.25 + wave * 0.45;
          mat.update();
        } else if (preset === 'hologram') {
          mat.opacity = Math.max(0.25, Math.min(0.72, 0.42 + Math.sin(elapsed * speed * 6) * 0.12));
          mat.emissiveIntensity = 0.65 + wave * 0.45;
          mat.update();
        } else if (preset === 'lava') {
          mat.emissive.lerp(baseColor, secondary, wave);
          mat.emissiveIntensity = 0.75 + wave * 0.85;
          if (mat.diffuseMap) {
            mat.diffuseMapOffset.set(elapsed * speed * 0.05, elapsed * speed * 0.03);
          }
          mat.update();
        } else if (preset === 'dissolve') {
          mat.opacity = Math.max(0.08, 1 - cutoff * 0.65 + Math.sin(elapsed * speed) * 0.08);
          mat.update();
        } else if (preset === 'custom') {
          mat.emissiveIntensity = Math.max(emissiveIntensity, 0.15 + wave * 0.25);
          mat.update();
        }
      },
    };
    animatedOut.push(handle);
  }

  mat.update();
  return mat;
}

function addMeshPart(
  device: pc.GraphicsDevice,
  parent: pc.Entity,
  name: string,
  mesh: pc.Mesh,
  material: pc.StandardMaterial,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
  castShadow = true,
  receiveShadow = true,
  wireframe = false
): pc.Entity {
  const part = new pc.Entity(name);
  const mi = new pc.MeshInstance(mesh, material);
  if (wireframe) mi.renderStyle = pc.RENDERSTYLE_WIREFRAME;
  part.addComponent('render', {
    meshInstances: [mi],
    castShadows: castShadow,
    receiveShadows: receiveShadow,
  });
  part.setLocalPosition(pos[0], pos[1], pos[2]);
  part.setLocalEulerAngles(rot[0], rot[1], rot[2]);
  part.setLocalScale(scale[0], scale[1], scale[2]);
  parent.addChild(part);
  return part;
}

function buildRiggedHumanoidPlayCanvas(
  device: pc.GraphicsDevice,
  root: pc.Entity,
  primaryMat: pc.StandardMaterial,
  castShadow: boolean,
  receiveShadow: boolean,
  wireframe: boolean,
  boneMap: Map<string, pc.Entity>
): void {
  const darkMat = new pc.StandardMaterial();
  darkMat.diffuse.copy(hexToPcColor('#262c36'));
  darkMat.useMetalness = true;
  darkMat.metalness = 0.22;
  darkMat.gloss = 0.45;
  darkMat.update();

  const visorMat = new pc.StandardMaterial();
  visorMat.diffuse.copy(hexToPcColor('#141c24'));
  visorMat.emissive.copy(hexToPcColor('#38bdf8'));
  visorMat.emissiveIntensity = 0.6;
  visorMat.useMetalness = true;
  visorMat.metalness = 0.7;
  visorMat.gloss = 0.92;
  visorMat.update();

  const makeBone = (name: string, parent: pc.Entity, x: number, y: number, z: number) => {
    const b = new pc.Entity(name);
    b.setLocalPosition(x, y, z);
    parent.addChild(b);
    boneMap.set(name, b);
    return b;
  };

  // Calibrate total standing height (feet bottom -0.01 to head top +2.055 = 2.065) to exact 1.80m grounded at y = 0
  const metricScale = 1.8 / 2.065;
  const rigRoot = new pc.Entity('RigMetricScale');
  rigRoot.setLocalScale(metricScale, metricScale, metricScale);
  rigRoot.setLocalPosition(0, 0.01 * metricScale, 0);
  root.addChild(rigRoot);

  const hips = makeBone('Hips', rigRoot, 0, 0.95, 0);
  addMeshPart(device, hips, 'Pelvis', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.18, 0.1, 0.12) })), darkMat, [0, 0, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);

  const spine = makeBone('Spine', hips, 0, 0.12, 0);
  addMeshPart(device, spine, 'Waist', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.16, 0.12, 0.11) })), primaryMat, [0, 0.12, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);

  const chest = makeBone('Chest', spine, 0, 0.24, 0);
  addMeshPart(device, chest, 'Torso', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.21, 0.17, 0.13) })), primaryMat, [0, 0.16, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);

  const neck = makeBone('Neck', chest, 0, 0.34, 0);
  addMeshPart(device, neck, 'NeckCyl', pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.065, height: 0.1 })), darkMat, [0, 0.05, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);

  const head = makeBone('Head', neck, 0, 0.1, 0);
  addMeshPart(device, head, 'HeadMesh', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.145, 0.155, 0.145) })), primaryMat, [0, 0.15, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
  addMeshPart(device, head, 'Visor', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.12, 0.055, 0.03) })), visorMat, [0, 0.16, -0.14], [0, 0, 0], [1, 1, 1], false, false, wireframe);

  // Arms
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? -1 : 1;
    const upper = makeBone(`${side}UpperArm`, chest, sign * 0.27, 0.26, 0);
    addMeshPart(device, upper, `${side}UA`, pc.Mesh.fromGeometry(device, new pc.CapsuleGeometry({ radius: 0.06, height: 0.34 })), primaryMat, [0, -0.15, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    const lower = makeBone(`${side}LowerArm`, upper, 0, -0.3, 0);
    addMeshPart(device, lower, `${side}LA`, pc.Mesh.fromGeometry(device, new pc.CapsuleGeometry({ radius: 0.05, height: 0.3 })), darkMat, [0, -0.13, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    const hand = makeBone(`${side}Hand`, lower, 0, -0.27, 0);
    addMeshPart(device, hand, `${side}H`, pc.Mesh.fromGeometry(device, new pc.SphereGeometry({ radius: 0.055 })), primaryMat, [0, -0.04, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
  }

  // Legs
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? -1 : 1;
    const upper = makeBone(`${side}UpperLeg`, hips, sign * 0.11, -0.08, 0);
    addMeshPart(device, upper, `${side}UL`, pc.Mesh.fromGeometry(device, new pc.CapsuleGeometry({ radius: 0.075, height: 0.44 })), darkMat, [0, -0.2, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    const lower = makeBone(`${side}LowerLeg`, upper, 0, -0.41, 0);
    addMeshPart(device, lower, `${side}LL`, pc.Mesh.fromGeometry(device, new pc.CapsuleGeometry({ radius: 0.062, height: 0.42 })), primaryMat, [0, -0.19, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    const foot = makeBone(`${side}Foot`, lower, 0, -0.4, 0);
    addMeshPart(device, foot, `${side}F`, pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.065, 0.04, 0.12) })), darkMat, [0, -0.03, -0.04], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
  }
}

function buildCompositeEntity(
  device: pc.GraphicsDevice,
  root: pc.Entity,
  geometry: MeshRendererComponent['geometry'],
  mat: pc.StandardMaterial,
  castShadow: boolean,
  receiveShadow: boolean,
  wireframe: boolean
): void {
  if (geometry === 'composite_character') {
    // Exact 1.80m total standing height (-0.90 to +0.90 local center)
    const accent = new pc.StandardMaterial();
    accent.diffuse.copy(hexToPcColor('#222833'));
    accent.useMetalness = true;
    accent.metalness = 0.2;
    accent.gloss = 0.5;
    accent.update();
    addMeshPart(device, root, 'Body', pc.Mesh.fromGeometry(device, new pc.CapsuleGeometry({ radius: 0.3, height: 1.26 })), mat, [0, -0.27, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'Head', pc.Mesh.fromGeometry(device, new pc.SphereGeometry({ radius: 0.26 })), mat, [0, 0.64, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'Visor', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.17, 0.065, 0.05) })), accent, [0, 0.65, -0.21], [0, 0, 0], [1, 1, 1], false, false, wireframe);
    return;
  }
  if (geometry === 'composite_car') {
    // Exact real-world passenger car: 4.50m length (-2.25..+2.25 Z), 1.84m width, 1.46m height, wheels touching y = 0.00m
    const tireMat = new pc.StandardMaterial();
    tireMat.diffuse.copy(hexToPcColor('#1f232a'));
    tireMat.useMetalness = true;
    tireMat.metalness = 0.08;
    tireMat.gloss = 0.22;
    tireMat.update();

    const rimMat = new pc.StandardMaterial();
    rimMat.diffuse.copy(hexToPcColor('#cbd5e1'));
    rimMat.useMetalness = true;
    rimMat.metalness = 0.85;
    rimMat.gloss = 0.78;
    rimMat.update();

    const glassMat = new pc.StandardMaterial();
    glassMat.diffuse.copy(hexToPcColor('#1c2a3a'));
    glassMat.useMetalness = true;
    glassMat.metalness = 0.2;
    glassMat.gloss = 0.94;
    glassMat.opacity = 0.82;
    glassMat.blendType = pc.BLEND_NORMAL;
    glassMat.update();

    const headLightMat = new pc.StandardMaterial();
    headLightMat.diffuse.copy(hexToPcColor('#f8fafc'));
    headLightMat.emissive.copy(hexToPcColor('#fff4cc'));
    headLightMat.emissiveIntensity = 0.95;
    headLightMat.update();

    const tailLightMat = new pc.StandardMaterial();
    tailLightMat.diffuse.copy(hexToPcColor('#b91c1c'));
    tailLightMat.emissive.copy(hexToPcColor('#ef4444'));
    tailLightMat.emissiveIntensity = 0.85;
    tailLightMat.update();

    // Lower body chassis (length = 4.50m, width = 1.84m, height = 0.56m, y = 0.34..0.90)
    addMeshPart(device, root, 'CarChassis', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.92, 0.28, 2.25) })), mat, [0, 0.62, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Front & rear bumpers flush at ±2.25m
    addMeshPart(device, root, 'FrontBumper', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.9, 0.12, 0.09) })), tireMat, [0, 0.32, -2.16], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'RearBumper', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.9, 0.12, 0.09) })), tireMat, [0, 0.32, 2.16], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Upper cabin (top at y = 1.46m)
    addMeshPart(device, root, 'CarCabin', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.76, 0.28, 1.12) })), mat, [0, 1.18, 0.14], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Windows band
    addMeshPart(device, root, 'CarWindows', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.77, 0.2, 0.96) })), glassMat, [0, 1.16, 0.14], [0, 0, 0], [1, 1, 1], false, false, wireframe);
    // Headlights & taillights
    for (const sx of [-0.62, 0.62]) {
      addMeshPart(device, root, sx < 0 ? 'HeadlightL' : 'HeadlightR', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.18, 0.075, 0.025) })), headLightMat, [sx, 0.68, -2.235], [0, 0, 0], [1, 1, 1], false, false, wireframe);
      addMeshPart(device, root, sx < 0 ? 'TaillightL' : 'TaillightR', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.2, 0.07, 0.025) })), tailLightMat, [sx, 0.7, 2.235], [0, 0, 0], [1, 1, 1], false, false, wireframe);
    }
    // 4 wheels (radius 0.34m -> center y = 0.34m, grounded at y = 0.00m)
    const wheelGeo = pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.34, height: 0.24, capSegments: 20 }));
    const rimGeo = pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.2, height: 0.255, capSegments: 14 }));
    const wheelCoords: Array<[string, number, number]> = [
      ['WheelFL', -0.84, -1.36],
      ['WheelFR', 0.84, -1.36],
      ['WheelRL', -0.84, 1.36],
      ['WheelRR', 0.84, 1.36],
    ];
    for (const [wName, wx, wz] of wheelCoords) {
      addMeshPart(device, root, wName, wheelGeo, tireMat, [wx, 0.34, wz], [0, 0, 90], [1, 1, 1], castShadow, receiveShadow, wireframe);
      addMeshPart(device, root, `${wName}_Rim`, rimGeo, rimMat, [wx, 0.34, wz], [0, 0, 90], [1, 1, 1], false, false, wireframe);
    }
    return;
  }
  if (geometry === 'composite_door') {
    // Exact real-world architectural door: 2.20m height (y = 0..2.20m), 0.90m leaf / 1.02m outer frame
    const frameMat = new pc.StandardMaterial();
    frameMat.diffuse.copy(hexToPcColor('#4a3728'));
    frameMat.useMetalness = true;
    frameMat.metalness = 0.08;
    frameMat.gloss = 0.28;
    frameMat.update();

    const handleMat = new pc.StandardMaterial();
    handleMat.diffuse.copy(hexToPcColor('#d4d4d8'));
    handleMat.useMetalness = true;
    handleMat.metalness = 0.88;
    handleMat.gloss = 0.84;
    handleMat.update();

    // Door leaf (0.90m x 2.14m x 0.05m, grounded at y = 0)
    addMeshPart(device, root, 'DoorLeaf', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.45, 1.07, 0.025) })), mat, [0, 1.07, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Side jambs (0.06m wide x 2.20m high x 0.14m deep)
    addMeshPart(device, root, 'FrameLeft', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.03, 1.1, 0.07) })), frameMat, [-0.48, 1.1, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'FrameRight', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.03, 1.1, 0.07) })), frameMat, [0.48, 1.1, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Top header (top exactly at y = 2.20m)
    addMeshPart(device, root, 'FrameTop', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.51, 0.03, 0.07) })), frameMat, [0, 2.17, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    // Handles both sides at standard 1.02m height
    addMeshPart(device, root, 'HandleFront', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.065, 0.015, 0.035) })), handleMat, [0.33, 1.02, -0.055], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'HandleBack', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.065, 0.015, 0.035) })), handleMat, [0.33, 1.02, 0.055], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    return;
  }
  if (geometry === 'composite_stairs') {
    // Exact real-world architectural staircase: 10 steps, each riser = 0.18m (total height = 1.80m), tread = 0.28m (total run = 2.80m), width = 1.20m
    const stepCount = 10;
    const stepH = 0.18;
    const stepD = 0.28;
    const width = 1.2;
    const totalD = stepCount * stepD;

    const nosingMat = new pc.StandardMaterial();
    nosingMat.diffuse.copy(hexToPcColor('#525866'));
    nosingMat.useMetalness = true;
    nosingMat.metalness = 0.2;
    nosingMat.gloss = 0.35;
    nosingMat.update();

    for (let i = 0; i < stepCount; i++) {
      const h = (i + 1) * stepH;
      const zCenter = -totalD * 0.5 + (i + 0.5) * stepD;
      addMeshPart(
        device,
        root,
        `Step_${i + 1}`,
        pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(width * 0.5, h * 0.5, stepD * 0.5) })),
        mat,
        [0, h * 0.5, zCenter],
        [0, 0, 0],
        [1, 1, 1],
        castShadow,
        receiveShadow,
        wireframe
      );
      addMeshPart(
        device,
        root,
        `StepNose_${i + 1}`,
        pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(width * 0.502, 0.012, 0.025) })),
        nosingMat,
        [0, h - 0.012, zCenter - stepD * 0.5 + 0.025],
        [0, 0, 0],
        [1, 1, 1],
        false,
        receiveShadow,
        wireframe
      );
    }
    return;
  }
  if (geometry === 'composite_crate') {
    const trim = new pc.StandardMaterial();
    trim.diffuse.copy(hexToPcColor('#4b3a29'));
    trim.useMetalness = true;
    trim.metalness = 0.1;
    trim.gloss = 0.2;
    trim.update();
    addMeshPart(device, root, 'CrateCore', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.46, 0.46, 0.46) })), mat, [0, 0, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'CrateBandX', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.5, 0.08, 0.5) })), trim, [0, 0.42, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'CrateBandB', pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.5, 0.08, 0.5) })), trim, [0, -0.42, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    return;
  }
  if (geometry === 'composite_crystal') {
    addMeshPart(device, root, 'CrystalMain', pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.34, peakRadius: 0, height: 1.4, capSegments: 6 })), mat, [0, 0.25, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'CrystalSubA', pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.22, peakRadius: 0, height: 0.95, capSegments: 6 })), mat, [0.24, 0.05, 0.12], [12, 0, -24], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'CrystalSubB', pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.19, peakRadius: 0, height: 0.85, capSegments: 6 })), mat, [-0.22, 0.0, -0.1], [-14, 0, 22], [1, 1, 1], castShadow, receiveShadow, wireframe);
    return;
  }
  if (geometry === 'composite_tree') {
    const trunkMat = new pc.StandardMaterial();
    trunkMat.diffuse.copy(hexToPcColor('#5b402a'));
    trunkMat.useMetalness = true;
    trunkMat.gloss = 0.12;
    trunkMat.update();
    addMeshPart(device, root, 'Trunk', pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.22, height: 2.0, capSegments: 10 })), trunkMat, [0, 1.0, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'Crown1', pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 1.25, height: 1.9, capSegments: 10 })), mat, [0, 2.45, 0], [0, 0, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
    addMeshPart(device, root, 'Crown2', pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.92, height: 1.5, capSegments: 10 })), mat, [0, 3.35, 0], [0, 25, 0], [1, 1, 1], castShadow, receiveShadow, wireframe);
  }
}

export function buildTerrainPlayCanvasMesh(
  device: pc.GraphicsDevice,
  terrain: TerrainComponent,
  existingMesh?: pc.Mesh
): pc.Mesh {
  const { size, segments } = terrain;
  const cols = segments + 1;
  const vertCount = cols * cols;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 4);
  const indices: number[] = [];
  const half = size * 0.5;

  for (let z = 0; z < cols; z++) {
    const vz = (z / segments) * size - half;
    for (let x = 0; x < cols; x++) {
      const vx = (x / segments) * size - half;
      const vy = sampleTerrainHeight(terrain, vx, vz, 0);
      const vi = z * cols + x;
      positions[vi * 3] = vx;
      positions[vi * 3 + 1] = vy;
      positions[vi * 3 + 2] = vz;
      uvs[vi * 2] = x / segments;
      uvs[vi * 2 + 1] = z / segments;

      // Elevation-based biome vertex colors
      const hNorm = Math.max(0, Math.min(1, (vy + terrain.heightScale * 0.4) / Math.max(1, terrain.heightScale * 1.35)));
      let cr: number;
      let cg: number;
      let cb: number;
      if (hNorm < 0.22) {
        // Sand / riverbed
        cr = 0.72; cg = 0.67; cb = 0.54;
      } else if (hNorm < 0.62) {
        const t = (hNorm - 0.22) / 0.4;
        cr = lerp(0.36, 0.28, t);
        cg = lerp(0.56, 0.45, t);
        cb = lerp(0.28, 0.25, t);
      } else if (hNorm < 0.85) {
        const t = (hNorm - 0.62) / 0.23;
        cr = lerp(0.42, 0.53, t);
        cg = lerp(0.43, 0.54, t);
        cb = lerp(0.45, 0.56, t);
      } else {
        const t = (hNorm - 0.85) / 0.15;
        cr = lerp(0.68, 0.92, t);
        cg = lerp(0.71, 0.94, t);
        cb = lerp(0.75, 0.96, t);
      }
      colors[vi * 4] = cr;
      colors[vi * 4 + 1] = cg;
      colors[vi * 4 + 2] = cb;
      colors[vi * 4 + 3] = 1;
    }
  }

  for (let z = 0; z < segments; z++) {
    for (let x = 0; x < segments; x++) {
      const a = z * cols + x;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const normals = pc.calculateNormals(positions, indices);
  const mesh = existingMesh ?? new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(normals);
  mesh.setUvs(0, uvs);
  mesh.setColors(colors, 4);
  mesh.setIndices(indices);
  mesh.update(pc.PRIMITIVE_TRIANGLES, true);
  return mesh;
}

export function buildTerrainMaterial(
  baseMat?: MaterialAsset
): pc.StandardMaterial {
  const mat = new pc.StandardMaterial();
  mat.name = baseMat?.name || 'TerrainBiomePBR';
  mat.diffuse.set(1, 1, 1);
  mat.diffuseVertexColor = true;
  mat.useMetalness = true;
  mat.metalness = 0.02;
  mat.gloss = 1 - Math.max(0.65, baseMat?.roughness ?? 0.88);
  mat.update();
  return mat;
}

export class PlayCanvasWorldStreamer {
  private device: pc.GraphicsDevice;
  private root: pc.Entity;
  private terrain: TerrainComponent;
  private offsetY: number;
  private material: pc.StandardMaterial;
  private chunks = new Map<string, { entity: pc.Entity; mesh: pc.Mesh; lod: number }>();

  constructor(
    device: pc.GraphicsDevice,
    root: pc.Entity,
    terrain: TerrainComponent,
    offsetY: number,
    material: pc.StandardMaterial
  ) {
    this.device = device;
    this.root = root;
    this.terrain = terrain;
    this.offsetY = offsetY;
    this.material = material;
  }

  updateConfig(terrain: TerrainComponent, offsetY: number): void {
    this.terrain = terrain;
    this.offsetY = offsetY;
  }

  rebuildChunkKeys(keys: string[]): void {
    for (const k of keys) {
      const existing = this.chunks.get(k);
      if (existing) {
        const [cxStr, czStr] = k.split('_');
        const cx = parseInt(cxStr, 10);
        const cz = parseInt(czStr, 10);
        this.buildChunkMesh(cx, cz, existing.lod, existing.mesh);
      }
    }
  }

  private buildChunkMesh(cx: number, cz: number, lod: number, target?: pc.Mesh): pc.Mesh {
    const wp = this.terrain.worldPartition!;
    const chunkSize = wp.chunkSize;
    const baseSegs = wp.segmentsPerChunk;
    const segs = lod === 0 ? baseSegs : lod === 1 ? Math.max(8, Math.floor(baseSegs / 2)) : Math.max(4, Math.floor(baseSegs / 4));
    const cols = segs + 1;
    const vertCount = cols * cols;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const indices: number[] = [];

    const startX = cx * chunkSize;
    const startZ = cz * chunkSize;

    for (let z = 0; z < cols; z++) {
      const wz = startZ + (z / segs) * chunkSize;
      for (let x = 0; x < cols; x++) {
        const wx = startX + (x / segs) * chunkSize;
        const wy = sampleChunkedTerrainHeight(this.terrain, wx, wz, 0);
        const vi = z * cols + x;
        positions[vi * 3] = (x / segs) * chunkSize;
        positions[vi * 3 + 1] = wy;
        positions[vi * 3 + 2] = (z / segs) * chunkSize;
        uvs[vi * 2] = x / segs;
        uvs[vi * 2 + 1] = z / segs;

        const hNorm = Math.max(0, Math.min(1, (wy + this.terrain.heightScale * 0.4) / Math.max(1, this.terrain.heightScale * 1.4)));
        colors[vi * 4] = hNorm < 0.25 ? 0.68 : hNorm < 0.7 ? 0.34 : 0.78;
        colors[vi * 4 + 1] = hNorm < 0.25 ? 0.63 : hNorm < 0.7 ? 0.51 : 0.8;
        colors[vi * 4 + 2] = hNorm < 0.25 ? 0.5 : hNorm < 0.7 ? 0.28 : 0.84;
        colors[vi * 4 + 3] = 1;
      }
    }
    for (let z = 0; z < segs; z++) {
      for (let x = 0; x < segs; x++) {
        const a = z * cols + x;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const normals = pc.calculateNormals(positions, indices);
    const mesh = target ?? new pc.Mesh(this.device);
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, uvs);
    mesh.setColors(colors, 4);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES, true);
    return mesh;
  }

  update(camX: number, camZ: number): { activeChunks: number; lod0: number; lod1: number; lod2: number } {
    const wp = this.terrain.worldPartition;
    if (!wp?.enabled) return { activeChunks: 0, lod0: 0, lod1: 0, lod2: 0 };

    const cs = wp.chunkSize;
    const maxRadius = Math.min(wp.viewDistance, wp.lodDistances[2] || 420);
    const maxC = Math.ceil(maxRadius / cs);
    const centerCX = Math.floor(camX / cs);
    const centerCZ = Math.floor(camZ / cs);
    const maxWorldC = Math.max(1, Math.floor(wp.totalSize / (2 * cs)));

    const keep = new Set<string>();
    let createdThisTick = 0;
    let lod0 = 0;
    let lod1 = 0;
    let lod2 = 0;

    for (let dz = -maxC; dz <= maxC; dz++) {
      for (let dx = -maxC; dx <= maxC; dx++) {
        const cx = centerCX + dx;
        const cz = centerCZ + dz;
        if (Math.abs(cx) > maxWorldC || Math.abs(cz) > maxWorldC) continue;
        const worldMidX = (cx + 0.5) * cs;
        const worldMidZ = (cz + 0.5) * cs;
        const dist = Math.hypot(worldMidX - camX, worldMidZ - camZ);
        if (dist > maxRadius) continue;

        const targetLod = dist < wp.lodDistances[0] ? 0 : dist < wp.lodDistances[1] ? 1 : 2;
        const key = `${cx}_${cz}`;
        keep.add(key);

        const existing = this.chunks.get(key);
        if (!existing && createdThisTick < 4) {
          const mesh = this.buildChunkMesh(cx, cz, targetLod);
          const ent = new pc.Entity(`Chunk_${key}`);
          ent.setLocalPosition(cx * cs, 0, cz * cs);
          ent.addComponent('render', {
            meshInstances: [new pc.MeshInstance(mesh, this.material)],
            castShadows: false,
            receiveShadows: true,
          });
          this.root.addChild(ent);
          this.chunks.set(key, { entity: ent, mesh, lod: targetLod });
          createdThisTick++;
        } else if (existing && existing.lod !== targetLod && createdThisTick < 4) {
          this.buildChunkMesh(cx, cz, targetLod, existing.mesh);
          existing.lod = targetLod;
          createdThisTick++;
        }

        const curr = this.chunks.get(key);
        if (curr) {
          if (curr.lod === 0) lod0++;
          else if (curr.lod === 1) lod1++;
          else lod2++;
        }
      }
    }

    for (const [k, entry] of this.chunks.entries()) {
      if (!keep.has(k)) {
        entry.entity.destroy();
        this.chunks.delete(k);
      }
    }

    return { activeChunks: this.chunks.size, lod0, lod1, lod2 };
  }

  dispose(): void {
    for (const entry of this.chunks.values()) {
      entry.entity.destroy();
    }
    this.chunks.clear();
  }
}

export function buildWaterPlayCanvasEntity(
  device: pc.GraphicsDevice,
  parent: pc.Entity,
  water: WaterComponent
): AnimatedWaterHandle {
  const segs = 28;
  const cols = segs + 1;
  const count = cols * cols;
  const basePositions = new Float32Array(count * 3);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices: number[] = [];
  const half = water.size * 0.5;

  for (let z = 0; z < cols; z++) {
    for (let x = 0; x < cols; x++) {
      const i = z * cols + x;
      const px = (x / segs) * water.size - half;
      const pz = (z / segs) * water.size - half;
      basePositions[i * 3] = px;
      basePositions[i * 3 + 1] = 0;
      basePositions[i * 3 + 2] = pz;
      positions[i * 3] = px;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = pz;
      uvs[i * 2] = x / segs;
      uvs[i * 2 + 1] = z / segs;
    }
  }
  for (let z = 0; z < segs; z++) {
    for (let x = 0; x < segs; x++) {
      const a = z * cols + x;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(pc.calculateNormals(positions, indices));
  mesh.setUvs(0, uvs);
  mesh.setIndices(indices);
  mesh.update(pc.PRIMITIVE_TRIANGLES, true);

  const deep = hexToPcColor(water.deepColor || '#135589');
  const shallow = hexToPcColor(water.shallowColor || '#38bdf8');
  const mat = new pc.StandardMaterial();
  mat.name = 'WaterPBR';
  mat.diffuse.lerp(deep, shallow, 0.42);
  mat.useMetalness = true;
  mat.metalness = 0.12;
  mat.gloss = 0.94;
  mat.opacity = Math.max(0.25, Math.min(0.95, water.opacity || 0.78));
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = pc.CULLFACE_NONE;
  mat.update();

  const ent = new pc.Entity('WaterSurface');
  ent.addComponent('render', {
    meshInstances: [new pc.MeshInstance(mesh, mat)],
    castShadows: false,
    receiveShadows: true,
  });
  parent.addChild(ent);

  return {
    entity: ent,
    mesh,
    basePositions,
    positions,
    indices,
    waveSpeed: water.waveSpeed || 1.2,
    waveHeight: water.waveHeight || 0.14,
    update: (elapsed: number) => {
      const t = elapsed * (water.waveSpeed || 1.2);
      const amp = water.waveHeight || 0.14;
      for (let i = 0; i < count; i++) {
        const px = basePositions[i * 3];
        const pz = basePositions[i * 3 + 2];
        positions[i * 3 + 1] =
          Math.sin(px * 0.45 + t) * amp * 0.65 +
          Math.cos(pz * 0.38 - t * 1.15) * amp * 0.45;
      }
      mesh.setPositions(positions);
      mesh.setNormals(pc.calculateNormals(positions, indices));
      mesh.update(pc.PRIMITIVE_TRIANGLES, false);
    },
  };
}

export function buildVegetationPlayCanvasEntity(
  device: pc.GraphicsDevice,
  parent: pc.Entity,
  veg: VegetationComponent,
  terrainObj?: GameObject
): AnimatedVegetationHandle {
  const trunkMesh = pc.Mesh.fromGeometry(
    device,
    new pc.CylinderGeometry({ radius: 0.16, height: 1.6, capSegments: 7 })
  );
  const crownMesh = pc.Mesh.fromGeometry(
    device,
    new pc.ConeGeometry({ baseRadius: 0.95, height: 2.2, capSegments: 7 })
  );

  const trunkMat = new pc.StandardMaterial();
  trunkMat.diffuse.copy(hexToPcColor('#5a3e28'));
  trunkMat.useMetalness = true;
  trunkMat.gloss = 0.1;
  trunkMat.update();

  const leafMat = new pc.StandardMaterial();
  leafMat.diffuse.copy(hexToPcColor('#356d3b'));
  leafMat.useMetalness = true;
  leafMat.gloss = 0.18;
  leafMat.update();

  const swayNodes: AnimatedVegetationHandle['swayNodes'] = [];
  const count = Math.min(180, Math.max(1, veg.count || 24));
  const spread = veg.spread || 36;
  const seed = veg.seed || 42;
  const terrain = terrainObj?.terrain;
  const terrainY = terrainObj?.transform.position.y ?? 0;

  const rand = (n: number) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  for (let i = 0; i < count; i++) {
    const px = (rand(i * 3 + 1) - 0.5) * spread;
    const pz = (rand(i * 3 + 2) - 0.5) * spread;
    if (Math.hypot(px, pz) < 3.5) continue;
    const sc = lerp(veg.minScale || 0.7, veg.maxScale || 1.45, rand(i * 3 + 3));
    const py = terrain ? sampleChunkedTerrainHeight(terrain, px, pz, terrainY) : 0;
    const yaw = rand(i * 7 + 5) * 360;

    const tree = new pc.Entity(`Tree_${i}`);
    tree.setLocalPosition(px, py, pz);
    tree.setLocalEulerAngles(0, yaw, 0);
    tree.setLocalScale(sc, sc, sc);

    addMeshPart(device, tree, 'Trunk', trunkMesh, trunkMat, [0, 0.8, 0], [0, 0, 0], [1, 1, 1], true, true, false);
    addMeshPart(device, tree, 'Crown', crownMesh, leafMat, [0, 2.3, 0], [0, 0, 0], [1, 1, 1], true, true, false);
    parent.addChild(tree);

    swayNodes.push({
      entity: tree,
      phase: rand(i * 11 + 2) * Math.PI * 2,
      baseYaw: yaw,
      strength: veg.windStrength ?? 0.35,
    });
  }

  return {
    swayNodes,
    update: (elapsed: number) => {
      for (const node of swayNodes) {
        const tilt = Math.sin(elapsed * 1.4 + node.phase) * node.strength * 2.4;
        node.entity.setLocalEulerAngles(tilt, node.baseYaw, tilt * 0.65);
      }
    },
  };
}

function loadDataUrlPcTexture(
  device: pc.GraphicsDevice,
  cacheKey: string,
  name: string,
  dataUrl: string,
  cache: Map<string, pc.Texture>,
  srgb: boolean,
  flipY: boolean,
  onReady?: () => void
): pc.Texture {
  const fullKey = `raw_${cacheKey}_${srgb ? 'srgb' : 'lin'}_${flipY ? 'fy' : 'nf'}_${dataUrl.length}`;
  const existing = cache.get(fullKey);
  if (existing) return existing;

  const tex = new pc.Texture(device, {
    name,
    width: 2,
    height: 2,
    format: srgb ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_REPEAT,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: pc.FILTER_LINEAR,
    anisotropy: Math.min(8, device.maxAnisotropy || 1),
    mipmaps: true,
    flipY,
  });
  cache.set(fullKey, tex);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      tex.setSource(img);
      onReady?.();
    } catch {
      // Safe if device was destroyed during async load
    }
  };
  img.src = dataUrl;
  return tex;
}

function buildPlayCanvasMaterialFromThree(
  device: pc.GraphicsDevice,
  srcMat: THREE.Material | null | undefined,
  doubleSidedOverride: boolean,
  texCache: Map<string, pc.Texture>,
  fallbackMat: pc.StandardMaterial,
  manualTexture?: TextureAsset,
  uvScale = 1
): pc.StandardMaterial {
  if (!srcMat) return fallbackMat;

  const anyMat = srcMat as unknown as Record<string, unknown>;
  const m = new pc.StandardMaterial();
  m.name = srcMat.name || 'ImportedPBR';
  m.useMetalness = true;

  const refresh = () => {
    try {
      m.update();
    } catch {
      // Safe if destroyed
    }
  };

  const attachThreeTex = (
    threeTex: unknown,
    srgb: boolean
  ): { tex: pc.Texture; repX: number; repY: number; offX: number; offY: number } | null => {
    if (!(threeTex instanceof THREE.Texture)) return null;
    const dataUrl = threeTextureToDataUrl(threeTex);
    if (!dataUrl) return null;
    const key = threeTex.uuid || `${threeTex.name || 'tex'}_${dataUrl.slice(0, 48)}`;
    const pcTex = loadDataUrlPcTexture(
      device,
      key,
      threeTex.name || 'ImportedTex',
      dataUrl,
      texCache,
      srgb,
      threeTex.flipY !== false,
      refresh
    );
    return {
      tex: pcTex,
      repX: (threeTex.repeat?.x || 1) * uvScale,
      repY: (threeTex.repeat?.y || 1) * uvScale,
      offX: threeTex.offset?.x || 0,
      offY: threeTex.offset?.y || 0,
    };
  };

  const hasColor = anyMat.color instanceof THREE.Color;
  let r = hasColor ? (anyMat.color as THREE.Color).r : 0.85;
  let g = hasColor ? (anyMat.color as THREE.Color).g : 0.87;
  let b = hasColor ? (anyMat.color as THREE.Color).b : 0.9;

  const albedo = manualTexture
    ? {
        tex: loadPlayCanvasTexture(device, manualTexture, texCache, true, refresh),
        repX: uvScale,
        repY: uvScale,
        offX: 0,
        offY: 0,
      }
    : attachThreeTex(anyMat.map, true);

  if (albedo) {
    m.diffuseMap = albedo.tex;
    m.diffuseMapTiling.set(albedo.repX, albedo.repY);
    m.diffuseMapOffset.set(albedo.offX, albedo.offY);
    // Maya / Blender FBX & OBJ exporters frequently write Kd 0 0 0 alongside map_Kd -> lift to white so texture isn't black
    if (r < 0.04 && g < 0.04 && b < 0.04) {
      r = 1;
      g = 1;
      b = 1;
    }
  }
  m.diffuse.set(r, g, b);

  // Roughness / Phong shininess conversion
  let roughness = 0.55;
  if (typeof anyMat.roughness === 'number' && Number.isFinite(anyMat.roughness)) {
    roughness = Math.max(0.04, Math.min(1, anyMat.roughness));
  } else if (typeof anyMat.shininess === 'number' && Number.isFinite(anyMat.shininess)) {
    const sh = Math.max(0, anyMat.shininess);
    roughness = Math.max(0.08, Math.min(0.96, Math.sqrt(2 / (sh + 2))));
  }
  const metalness =
    typeof anyMat.metalness === 'number' && Number.isFinite(anyMat.metalness)
      ? Math.max(0, Math.min(1, anyMat.metalness))
      : 0.06;
  m.gloss = 1 - roughness;
  m.metalness = metalness;

  const normalHit = attachThreeTex(anyMat.normalMap, false);
  if (normalHit) {
    m.normalMap = normalHit.tex;
    m.normalMapTiling.set(normalHit.repX, normalHit.repY);
    m.normalMapOffset.set(normalHit.offX, normalHit.offY);
    const ns = anyMat.normalScale as THREE.Vector2 | undefined;
    m.bumpiness = ns && typeof ns.x === 'number' ? ns.x : 1;
  } else {
    const bumpHit = attachThreeTex(anyMat.bumpMap, false);
    if (bumpHit) {
      m.heightMap = bumpHit.tex;
      m.heightMapTiling.set(bumpHit.repX, bumpHit.repY);
      m.heightMapOffset.set(bumpHit.offX, bumpHit.offY);
      m.bumpiness = typeof anyMat.bumpScale === 'number' ? anyMat.bumpScale : 0.6;
    }
  }

  const roughHit = attachThreeTex(anyMat.roughnessMap, false);
  if (roughHit) {
    m.glossMap = roughHit.tex;
    m.glossInvert = true;
    m.glossMapTiling.set(roughHit.repX, roughHit.repY);
    m.glossMapOffset.set(roughHit.offX, roughHit.offY);
  }

  const metalHit = attachThreeTex(anyMat.metalnessMap, false);
  if (metalHit) {
    m.metalnessMap = metalHit.tex;
    m.metalnessMapTiling.set(metalHit.repX, metalHit.repY);
    m.metalnessMapOffset.set(metalHit.offX, metalHit.offY);
  }

  const aoHit = attachThreeTex(anyMat.aoMap, false);
  if (aoHit) {
    m.aoMap = aoHit.tex;
    m.aoMapTiling.set(aoHit.repX, aoHit.repY);
    m.aoMapOffset.set(aoHit.offX, aoHit.offY);
  }

  const emissiveHit = attachThreeTex(anyMat.emissiveMap, true);
  if (emissiveHit) {
    m.emissiveMap = emissiveHit.tex;
    m.emissiveMapTiling.set(emissiveHit.repX, emissiveHit.repY);
    m.emissiveMapOffset.set(emissiveHit.offX, emissiveHit.offY);
  }
  if (anyMat.emissive instanceof THREE.Color) {
    const ec = anyMat.emissive as THREE.Color;
    m.emissive.set(ec.r, ec.g, ec.b);
    m.emissiveIntensity =
      typeof anyMat.emissiveIntensity === 'number' ? anyMat.emissiveIntensity : 1;
  } else if (emissiveHit) {
    m.emissive.set(1, 1, 1);
    m.emissiveIntensity = 1;
  }

  const alphaHit = attachThreeTex(anyMat.alphaMap, false);
  const rawOpacity =
    typeof anyMat.opacity === 'number' && Number.isFinite(anyMat.opacity)
      ? anyMat.opacity
      : 1;
  // Guard Maya/FBX/OBJ inverted TransparencyFactor (opacity 0 with no alpha map makes models invisible!)
  const safeOpacity = rawOpacity <= 0.01 && !alphaHit ? 1.0 : Math.max(0.02, Math.min(1, rawOpacity));
  m.opacity = safeOpacity;

  if (alphaHit) {
    m.opacityMap = alphaHit.tex;
    m.opacityMapChannel = 'g';
    m.opacityMapTiling.set(alphaHit.repX, alphaHit.repY);
    m.opacityMapOffset.set(alphaHit.offX, alphaHit.offY);
    m.alphaTest = typeof anyMat.alphaTest === 'number' && anyMat.alphaTest > 0 ? anyMat.alphaTest : 0.25;
  }

  const wantsTransparent = Boolean(anyMat.transparent) && (safeOpacity < 0.99 || Boolean(alphaHit));
  if (wantsTransparent) {
    m.blendType = pc.BLEND_NORMAL;
    m.depthWrite = safeOpacity > 0.7;
  } else {
    m.blendType = pc.BLEND_NONE;
    m.depthWrite = true;
  }

  const isDouble = Boolean(doubleSidedOverride || srcMat.side === THREE.DoubleSide);
  m.cull = isDouble ? pc.CULLFACE_NONE : pc.CULLFACE_BACK;
  m.twoSidedLighting = isDouble;
  m.update();
  return m;
}

function computeLocalEntityBounds(rootNode: pc.Entity): {
  min: pc.Vec3;
  max: pc.Vec3;
  size: pc.Vec3;
  center: pc.Vec3;
  meshInstanceCount: number;
} {
  rootNode.syncHierarchy();
  const invRoot = rootNode.getWorldTransform().clone().invert();
  const relMat = new pc.Mat4();
  const corner = new pc.Vec3();
  const min = new pc.Vec3(Infinity, Infinity, Infinity);
  const max = new pc.Vec3(-Infinity, -Infinity, -Infinity);
  let meshInstanceCount = 0;

  const renders = rootNode.findComponents('render') as pc.RenderComponent[];
  for (const rc of renders) {
    for (const mi of rc.meshInstances) {
      if (!mi.mesh) continue;
      meshInstanceCount++;
      const mBox = mi.mesh.aabb;
      const nodeWorld = mi.node ? mi.node.getWorldTransform() : rootNode.getWorldTransform();
      relMat.mul2(invRoot, nodeWorld);
      const cx = mBox.center.x;
      const cy = mBox.center.y;
      const cz = mBox.center.z;
      const hx = mBox.halfExtents.x;
      const hy = mBox.halfExtents.y;
      const hz = mBox.halfExtents.z;

      for (let sx = -1; sx <= 1; sx += 2) {
        for (let sy = -1; sy <= 1; sy += 2) {
          for (let sz = -1; sz <= 1; sz += 2) {
            corner.set(cx + sx * hx, cy + sy * hy, cz + sz * hz);
            relMat.transformPoint(corner, corner);
            if (Number.isFinite(corner.x) && Number.isFinite(corner.y) && Number.isFinite(corner.z)) {
              if (corner.x < min.x) min.x = corner.x;
              if (corner.y < min.y) min.y = corner.y;
              if (corner.z < min.z) min.z = corner.z;
              if (corner.x > max.x) max.x = corner.x;
              if (corner.y > max.y) max.y = corner.y;
              if (corner.z > max.z) max.z = corner.z;
            }
          }
        }
      }
    }
  }

  if (meshInstanceCount === 0 || !Number.isFinite(min.x)) {
    return {
      min: new pc.Vec3(-0.5, 0, -0.5),
      max: new pc.Vec3(0.5, 1, 0.5),
      size: new pc.Vec3(1, 1, 1),
      center: new pc.Vec3(0, 0.5, 0),
      meshInstanceCount,
    };
  }

  const size = new pc.Vec3(max.x - min.x, max.y - min.y, max.z - min.z);
  const center = new pc.Vec3(
    (min.x + max.x) * 0.5,
    (min.y + max.y) * 0.5,
    (min.z + max.z) * 0.5
  );
  return { min, max, size, center, meshInstanceCount };
}

/**
 * Loads an imported 3D asset (GLB/GLTF via official PlayCanvas ContainerHandler,
 * or FBX/OBJ converted to genuine PlayCanvas pc.Mesh vertex buffers with full PBR textures,
 * multi-material groups, winding correction, and real-world metric scale) and mounts
 * it grounded at y = 0 under `targetEntity`.
 */
export async function mountImportedModelPlayCanvas(
  app: pc.Application,
  targetEntity: pc.Entity,
  model: ModelAsset,
  meshComp: MeshRendererComponent,
  fallbackMat: pc.StandardMaterial,
  materials: MaterialAsset[],
  textures: TextureAsset[],
  texCache: Map<string, pc.Texture>,
  animatedOut: AnimatedPcMaterialHandle[],
  containerCache: Map<string, Promise<pc.ContainerResource | null>>,
  isStale: () => boolean,
  onModelMounted?: () => void
): Promise<void> {
  const device = app.graphicsDevice;
  const manualTex = meshComp.textureId
    ? textures.find((t) => t.id === meshComp.textureId)
    : undefined;
  const uvScale = meshComp.uvScale ?? 1;

  const findPairedMaterial = (subName: string): MaterialAsset | undefined => {
    const mappedId = model.defaultSubMeshMaterialIds?.[subName];
    if (mappedId) {
      const m = materials.find((x) => x.id === mappedId);
      if (m) return m;
    }
    if (model.primaryMaterialId) {
      return materials.find((x) => x.id === model.primaryMaterialId);
    }
    return undefined;
  };

  const applySubMeshOverridesAndMetricScale = (rootNode: pc.Entity): number => {
    const renders = rootNode.findComponents('render') as pc.RenderComponent[];
    let idx = 0;
    for (const rc of renders) {
      rc.castShadows = meshComp.castShadow;
      rc.receiveShadows = meshComp.receiveShadow;
      for (const mi of rc.meshInstances) {
        idx++;
        const subName = mi.node?.name || `SubMesh_${idx}`;
        if (meshComp.hiddenSubMeshes?.includes(subName)) {
          mi.visible = false;
          continue;
        }
        const overrideId = meshComp.subMeshMaterials?.[subName];
        if (overrideId) {
          const overrideAsset = materials.find((m) => m.id === overrideId);
          if (overrideAsset) {
            mi.material = buildPlayCanvasMaterial(device, overrideAsset, textures, texCache, animatedOut, {
              textureId: meshComp.textureId,
              uvScale,
              doubleSided: meshComp.doubleSided,
            });
          }
        } else if (meshComp.useModelMaterials === false) {
          mi.material = fallbackMat;
        } else if (mi.material instanceof pc.StandardMaterial) {
          const sm = mi.material;
          let dirty = false;
          // Guard invisible inverted-opacity materials (opacity 0 without opacityMap)
          if (sm.opacity <= 0.005 && !sm.opacityMap) {
            sm.opacity = 1;
            sm.blendType = pc.BLEND_NONE;
            sm.depthWrite = true;
            dirty = true;
          }
          // If the GLB/GLTF material has no embedded diffuse map, apply auto-paired loose ZIP texture material if present
          if (!sm.diffuseMap) {
            const paired = findPairedMaterial(subName);
            if (paired && (paired.mapTextureId || paired.normalMapTextureId || paired.roughnessMapTextureId || paired.metalnessMapTextureId)) {
              mi.material = buildPlayCanvasMaterial(device, paired, textures, texCache, animatedOut, {
                textureId: meshComp.textureId,
                uvScale,
                doubleSided: meshComp.doubleSided || sm.cull === pc.CULLFACE_NONE,
              });
              dirty = false;
            }
          }
          if (manualTex && mi.material === sm) {
            sm.diffuseMap = loadPlayCanvasTexture(device, manualTex, texCache, true, () => {
              try { sm.update(); } catch { /* safe */ }
            });
            sm.diffuseMapTiling.set(uvScale, uvScale);
            if (sm.diffuse.r < 0.04 && sm.diffuse.g < 0.04 && sm.diffuse.b < 0.04) {
              sm.diffuse.set(1, 1, 1);
            }
            dirty = true;
          }
          if (meshComp.doubleSided && mi.material === sm) {
            sm.cull = pc.CULLFACE_NONE;
            sm.twoSidedLighting = true;
            dirty = true;
          }
          if (dirty) sm.update();
        }

        if (meshComp.wireframe) {
          mi.renderStyle = pc.RENDERSTYLE_WIREFRAME;
        }
      }
    }

    // Compute exact LOCAL AABB relative to rootNode (independent of targetEntity world position!)
    rootNode.setLocalPosition(0, 0, 0);
    rootNode.setLocalScale(1, 1, 1);
    const localBox = computeLocalEntityBounds(rootNode);
    const importScale = meshComp.importScale ?? 1;

    if (localBox.meshInstanceCount > 0 && meshComp.normalizeScale !== false) {
      const metric = computeRealWorldMetricScale(
        meshComp.metricPreset || 'auto',
        { x: localBox.size.x, y: localBox.size.y, z: localBox.size.z },
        model.format,
        {
          detectedCategory: model.metricCategory,
          stepCount: model.detectedStepCount,
        }
      );
      const finalScale = metric.scaleFactor * importScale;
      rootNode.setLocalScale(finalScale, finalScale, finalScale);
      rootNode.setLocalPosition(
        -localBox.center.x * finalScale,
        -localBox.min.y * finalScale,
        -localBox.center.z * finalScale
      );
      rootNode.syncHierarchy();
    } else if (importScale !== 1) {
      rootNode.setLocalScale(importScale, importScale, importScale);
      rootNode.syncHierarchy();
    }

    return localBox.meshInstanceCount;
  };

  // Native PlayCanvas GLB / GLTF ContainerHandler loading
  if (model.format === 'glb' || model.format === 'gltf') {
    let promise = containerCache.get(model.id);
    if (!promise) {
      promise = new Promise<pc.ContainerResource | null>((resolve) => {
        try {
          const buf = dataUrlToArrayBuffer(model.dataUrl);
          const mime = model.format === 'glb' ? 'model/gltf-binary' : 'model/gltf+json';
          const blob = new Blob([buf], { type: mime });
          const blobUrl = URL.createObjectURL(blob);
          const safeName = model.name.endsWith(`.${model.format}`)
            ? model.name
            : `${model.name}.${model.format}`;

          app.assets.loadFromUrlAndFilename(
            blobUrl,
            safeName,
            'container',
            (err, asset) => {
              URL.revokeObjectURL(blobUrl);
              if (err || !asset?.resource) {
                resolve(null);
              } else {
                resolve(asset.resource as pc.ContainerResource);
              }
            }
          );
        } catch {
          resolve(null);
        }
      });
      containerCache.set(model.id, promise);
    }

    const container = await promise;
    if (isStale() || !targetEntity.parent) return;
    if (container) {
      const instance = container.instantiateRenderEntity({
        castShadows: meshComp.castShadow,
        receiveShadows: meshComp.receiveShadow,
      });
      targetEntity.addChild(instance);
      const mountedCount = applySubMeshOverridesAndMetricScale(instance);
      if (mountedCount > 0) {
        onModelMounted?.();
        return;
      }
      // If PlayCanvas container produced 0 renderable meshes, destroy and fall through to Three.js parser
      instance.destroy();
    }
  }

  // FBX / OBJ (or GLB/GLTF fallback): truly await async parsing and construct native PlayCanvas pc.Mesh entities
  try {
    const parsed = await awaitModelParsed(model, textures);
    if (isStale() || !targetEntity.parent || !parsed) return;

    const holder = new pc.Entity(`Imported_${model.name}`);
    parsed.templateRoot.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(parsed.templateRoot.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const normMat = new THREE.Matrix3();
    const vPos = new THREE.Vector3();
    const vNorm = new THREE.Vector3();

    const resolveGroupMaterial = (
      subName: string,
      groupKey: string,
      srcMat: THREE.Material | null | undefined
    ): pc.StandardMaterial => {
      const overrideId =
        meshComp.subMeshMaterials?.[groupKey] || meshComp.subMeshMaterials?.[subName];
      if (overrideId) {
        const found = materials.find((m) => m.id === overrideId);
        if (found) {
          return buildPlayCanvasMaterial(device, found, textures, texCache, animatedOut, {
            textureId: meshComp.textureId,
            uvScale,
            doubleSided: meshComp.doubleSided,
          });
        }
      }
      if (meshComp.useModelMaterials === false) {
        return fallbackMat;
      }
      // Prefer extracted/auto-paired project MaterialAsset when present so MTL & loose ZIP PBR textures stay synced with Inspector
      const pairedId =
        model.defaultSubMeshMaterialIds?.[groupKey] ||
        model.defaultSubMeshMaterialIds?.[subName];
      if (pairedId) {
        const paired = materials.find((m) => m.id === pairedId);
        if (paired) {
          return buildPlayCanvasMaterial(device, paired, textures, texCache, animatedOut, {
            textureId: meshComp.textureId,
            uvScale,
            doubleSided: meshComp.doubleSided || srcMat?.side === THREE.DoubleSide,
          });
        }
      }
      if (srcMat) {
        const anyM = srcMat as unknown as Record<string, unknown>;
        const hasThreeMap = anyM.map instanceof THREE.Texture;
        if (!hasThreeMap && model.primaryMaterialId) {
          const prim = materials.find((m) => m.id === model.primaryMaterialId);
          if (prim && (prim.mapTextureId || prim.normalMapTextureId || prim.roughnessMapTextureId)) {
            return buildPlayCanvasMaterial(device, prim, textures, texCache, animatedOut, {
              textureId: meshComp.textureId,
              uvScale,
              doubleSided: meshComp.doubleSided || srcMat.side === THREE.DoubleSide,
            });
          }
        }
        return buildPlayCanvasMaterialFromThree(
          device,
          srcMat,
          Boolean(meshComp.doubleSided),
          texCache,
          fallbackMat,
          manualTex,
          uvScale
        );
      }
      if (model.primaryMaterialId) {
        const prim = materials.find((m) => m.id === model.primaryMaterialId);
        if (prim) {
          return buildPlayCanvasMaterial(device, prim, textures, texCache, animatedOut, {
            textureId: meshComp.textureId,
            uvScale,
            doubleSided: meshComp.doubleSided,
          });
        }
      }
      return fallbackMat;
    };

    let autoIdx = 0;
    parsed.templateRoot.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.geometry) return;
      const geom = child.geometry as THREE.BufferGeometry;
      const posAttr = geom.attributes.position;
      if (!posAttr || posAttr.count === 0) return;

      autoIdx++;
      const subName = child.userData?.subMeshName || child.name || `SubMesh_${autoIdx}`;
      if (meshComp.hiddenSubMeshes?.includes(subName)) return;

      relMat.multiplyMatrices(invRoot, child.matrixWorld);
      const isMirrored = relMat.determinant() < 0;
      normMat.getNormalMatrix(relMat);

      const positions = new Float32Array(posAttr.count * 3);
      for (let i = 0; i < posAttr.count; i++) {
        vPos.fromBufferAttribute(posAttr, i).applyMatrix4(relMat);
        positions[i * 3] = Number.isFinite(vPos.x) ? vPos.x : 0;
        positions[i * 3 + 1] = Number.isFinite(vPos.y) ? vPos.y : 0;
        positions[i * 3 + 2] = Number.isFinite(vPos.z) ? vPos.z : 0;
      }

      const normAttr = geom.attributes.normal;
      let normals: Float32Array | number[] | undefined;
      if (normAttr && normAttr.count === posAttr.count) {
        const nArr = new Float32Array(normAttr.count * 3);
        for (let i = 0; i < normAttr.count; i++) {
          vNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normMat);
          const len = vNorm.length();
          if (len > 1e-6) {
            vNorm.divideScalar(len);
          } else {
            vNorm.set(0, 1, 0);
          }
          nArr[i * 3] = vNorm.x;
          nArr[i * 3 + 1] = vNorm.y;
          nArr[i * 3 + 2] = vNorm.z;
        }
        normals = nArr;
      }

      const uvAttr = geom.attributes.uv;
      let uvs: Float32Array | undefined;
      if (uvAttr && uvAttr.count === posAttr.count) {
        uvs = new Float32Array(uvAttr.count * 2);
        for (let i = 0; i < uvAttr.count; i++) {
          uvs[i * 2] = Number.isFinite(uvAttr.getX(i)) ? uvAttr.getX(i) : 0;
          uvs[i * 2 + 1] = Number.isFinite(uvAttr.getY(i)) ? uvAttr.getY(i) : 0;
        }
      }

      const totalIdxCount = geom.index ? geom.index.count : posAttr.count;
      const fullIndices = new Uint32Array(totalIdxCount);
      if (geom.index) {
        for (let i = 0; i < totalIdxCount; i++) {
          fullIndices[i] = geom.index.getX(i);
        }
      } else {
        for (let i = 0; i < totalIdxCount; i++) {
          fullIndices[i] = i;
        }
      }

      // Flip triangle winding for negative-scale / mirrored FBX or Blender meshes so they are never inside-out
      if (isMirrored) {
        for (let i = 0; i + 2 < fullIndices.length; i += 3) {
          const tmp = fullIndices[i + 1];
          fullIndices[i + 1] = fullIndices[i + 2];
          fullIndices[i + 2] = tmp;
        }
      }

      if (!normals) {
        normals = pc.calculateNormals(positions, fullIndices);
      }

      const matArray = Array.isArray(child.material) ? child.material : [child.material];
      const hasMultiGroups = matArray.length > 1 && geom.groups && geom.groups.length > 0;
      const meshInstances: pc.MeshInstance[] = [];

      if (hasMultiGroups) {
        for (let gi = 0; gi < geom.groups.length; gi++) {
          const grp = geom.groups[gi];
          const start = Math.max(0, grp.start);
          const count = Math.min(fullIndices.length - start, grp.count);
          if (count < 3) continue;

          const slice = fullIndices.subarray(start, start + count);
          const gMesh = new pc.Mesh(device);
          gMesh.setPositions(positions);
          gMesh.setNormals(normals);
          if (uvs) gMesh.setUvs(0, uvs);
          gMesh.setIndices(slice);
          gMesh.update(pc.PRIMITIVE_TRIANGLES, true);

          const mIdx = typeof grp.materialIndex === 'number' ? grp.materialIndex : 0;
          const srcMat = matArray[mIdx] || matArray[0];
          const groupKey = `${subName}[${mIdx}]`;
          const pcMat = resolveGroupMaterial(subName, groupKey, srcMat);
          const mi = new pc.MeshInstance(gMesh, pcMat);
          if (meshComp.wireframe) mi.renderStyle = pc.RENDERSTYLE_WIREFRAME;
          meshInstances.push(mi);
        }
      } else if (fullIndices.length >= 3) {
        const pcMesh = new pc.Mesh(device);
        pcMesh.setPositions(positions);
        pcMesh.setNormals(normals);
        if (uvs) pcMesh.setUvs(0, uvs);
        pcMesh.setIndices(fullIndices);
        pcMesh.update(pc.PRIMITIVE_TRIANGLES, true);

        const pcMat = resolveGroupMaterial(subName, subName, matArray[0]);
        const mi = new pc.MeshInstance(pcMesh, pcMat);
        if (meshComp.wireframe) mi.renderStyle = pc.RENDERSTYLE_WIREFRAME;
        meshInstances.push(mi);
      }

      if (meshInstances.length > 0) {
        const subEnt = new pc.Entity(subName);
        subEnt.addComponent('render', {
          meshInstances,
          castShadows: meshComp.castShadow,
          receiveShadows: meshComp.receiveShadow,
        });
        holder.addChild(subEnt);
      }
    });

    if (holder.children.length === 0) {
      addMeshPart(
        device,
        holder,
        'ModelEmptyFallback',
        pc.Mesh.fromGeometry(device, new pc.BoxGeometry()),
        fallbackMat,
        [0, 0.5, 0],
        [0, 0, 0],
        [1, 1, 1],
        meshComp.castShadow,
        meshComp.receiveShadow,
        true
      );
      targetEntity.addChild(holder);
      onModelMounted?.();
      return;
    }

    const importScale = meshComp.importScale ?? 1;
    if (meshComp.normalizeScale !== false) {
      const metric = computeRealWorldMetricScale(
        meshComp.metricPreset || 'auto',
        {
          x: parsed.boundsSize.x,
          y: parsed.boundsSize.y,
          z: parsed.boundsSize.z,
        },
        model.format,
        {
          detectedCategory: model.metricCategory || parsed.metricCategory,
          stepCount: model.detectedStepCount ?? parsed.detectedStepCount,
        }
      );
      const s = metric.scaleFactor * importScale;
      holder.setLocalScale(s, s, s);
      holder.setLocalPosition(
        -parsed.boundsCenter.x * s,
        -parsed.boundsMin.y * s,
        -parsed.boundsCenter.z * s
      );
    } else if (importScale !== 1) {
      holder.setLocalScale(importScale, importScale, importScale);
    }

    targetEntity.addChild(holder);
    holder.syncHierarchy();
    onModelMounted?.();
  } catch {
    // Visible wireframe fallback box if model binary is corrupted
    if (!isStale() && targetEntity.parent) {
      addMeshPart(
        device,
        targetEntity,
        'ModelFallback',
        pc.Mesh.fromGeometry(device, new pc.BoxGeometry()),
        fallbackMat,
        [0, 0.5, 0],
        [0, 0, 0],
        [1, 1, 1],
        meshComp.castShadow,
        meshComp.receiveShadow,
        true
      );
      onModelMounted?.();
    }
  }
}

export function attachPlayCanvasMeshVisual(
  app: pc.Application,
  entity: pc.Entity,
  obj: GameObject,
  materials: MaterialAsset[],
  textures: TextureAsset[],
  models: ModelAsset[],
  texCache: Map<string, pc.Texture>,
  containerCache: Map<string, Promise<pc.ContainerResource | null>>,
  animatedMats: AnimatedPcMaterialHandle[],
  boneMapOut: Map<string, Map<string, pc.Entity>>,
  isStale: () => boolean,
  onModelMounted?: () => void
): void {
  const meshComp = obj.mesh;
  if (!meshComp) return;

  const device = app.graphicsDevice;
  const matAsset = materials.find((m) => m.id === meshComp.materialId) || materials[0];
  const mat = buildPlayCanvasMaterial(device, matAsset, textures, texCache, animatedMats, {
    textureId: meshComp.textureId,
    uvScale: meshComp.uvScale,
    doubleSided: meshComp.doubleSided || meshComp.geometry === 'sprite2d' || meshComp.geometry === 'plane',
  });
  const wireframe = Boolean(meshComp.wireframe || matAsset?.wireframe);

  // Rigged humanoid character skeleton (exact 1.80m standing height)
  if (obj.skeletonRig?.enabled && obj.skeletonRig.rigType === 'biped') {
    const bones = new Map<string, pc.Entity>();
    buildRiggedHumanoidPlayCanvas(
      device,
      entity,
      mat,
      meshComp.castShadow,
      meshComp.receiveShadow,
      wireframe,
      bones
    );
    boneMapOut.set(obj.id, bones);
    return;
  }

  // Imported 3D models (GLB/GLTF via PlayCanvas ContainerHandler, FBX/OBJ via pc.Mesh)
  if (meshComp.geometry === 'imported_model' && meshComp.modelId) {
    const model = models.find((m) => m.id === meshComp.modelId);
    if (model) {
      void mountImportedModelPlayCanvas(
        app,
        entity,
        model,
        meshComp,
        mat,
        materials,
        textures,
        texCache,
        animatedMats,
        containerCache,
        isStale,
        onModelMounted
      );
      return;
    }
  }

  // Composite procedural prefabs (calibrated to real-world metric dimensions)
  if (
    meshComp.geometry === 'composite_character' ||
    meshComp.geometry === 'composite_car' ||
    meshComp.geometry === 'composite_door' ||
    meshComp.geometry === 'composite_stairs' ||
    meshComp.geometry === 'composite_crate' ||
    meshComp.geometry === 'composite_crystal' ||
    meshComp.geometry === 'composite_tree'
  ) {
    buildCompositeEntity(
      device,
      entity,
      meshComp.geometry,
      mat,
      meshComp.castShadow,
      meshComp.receiveShadow,
      wireframe
    );
    return;
  }

  let pcMesh: pc.Mesh;
  let localRotX = 0;

  switch (meshComp.geometry) {
    case 'sphere':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.SphereGeometry({ radius: 0.5, latitudeBands: 24, longitudeBands: 32 })
      );
      break;
    case 'cylinder':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.CylinderGeometry({ radius: 0.5, height: 1, capSegments: 24 })
      );
      break;
    case 'cone':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.ConeGeometry({ baseRadius: 0.5, peakRadius: 0, height: 1, capSegments: 24 })
      );
      break;
    case 'capsule':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.CapsuleGeometry({ radius: 0.35, height: 1.4, sides: 24 })
      );
      break;
    case 'torus':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.TorusGeometry({ tubeRadius: 0.16, ringRadius: 0.42, segments: 24, sides: 32 })
      );
      localRotX = 90;
      break;
    case 'plane':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.PlaneGeometry({ halfExtents: new pc.Vec2(0.5, 0.5), widthSegments: 1, lengthSegments: 1 })
      );
      break;
    case 'sprite2d':
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.PlaneGeometry({ halfExtents: new pc.Vec2(0.5, 0.5), widthSegments: 1, lengthSegments: 1 })
      );
      localRotX = 90;
      mat.blendType = pc.BLEND_NORMAL;
      mat.cull = pc.CULLFACE_NONE;
      mat.update();
      break;
    case 'box':
    default:
      pcMesh = pc.Mesh.fromGeometry(
        device,
        new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.5, 0.5, 0.5) })
      );
      break;
  }

  const mi = new pc.MeshInstance(pcMesh, mat);
  if (wireframe) mi.renderStyle = pc.RENDERSTYLE_WIREFRAME;

  if (localRotX !== 0) {
    const child = new pc.Entity('MeshOrient');
    child.setLocalEulerAngles(localRotX, 0, 0);
    child.addComponent('render', {
      meshInstances: [mi],
      castShadows: meshComp.castShadow,
      receiveShadows: meshComp.receiveShadow,
    });
    entity.addChild(child);
  } else {
    entity.addComponent('render', {
      meshInstances: [mi],
      castShadows: meshComp.castShadow,
      receiveShadows: meshComp.receiveShadow,
    });
  }
}

export function attachPlayCanvasLight(
  entity: pc.Entity,
  obj: GameObject,
  env: EnvironmentSettings,
  settings: ProjectSettings
): void {
  const l = obj.light;
  if (!l || l.kind === 'hemisphere') return;

  const shadowRes = settings.shadowMapSize || 1024;
  const shadowType =
    settings.renderMethod === 'compatibility'
      ? pc.SHADOW_PCF1_32F
      : settings.shadowMapSize >= 2048
        ? pc.SHADOW_PCF5_32F
        : pc.SHADOW_PCF3_32F;

  if (l.kind === 'directional') {
    entity.addComponent('light', {
      type: 'directional',
      color: hexToPcColor(l.color),
      intensity: Math.max(0.05, l.intensity),
      castShadows: Boolean(l.castShadow && env.shadowsEnabled),
      shadowResolution: shadowRes,
      shadowDistance: 75,
      shadowBias: 0.25,
      normalOffsetBias: 0.05,
      shadowType,
      shadowUpdateMode: pc.SHADOWUPDATE_REALTIME,
    });
  } else if (l.kind === 'point') {
    entity.addComponent('light', {
      type: 'omni',
      color: hexToPcColor(l.color),
      intensity: Math.max(0.05, l.intensity),
      range: Math.max(1, l.distance || 18),
      falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED,
      castShadows: Boolean(l.castShadow && env.shadowsEnabled),
      shadowResolution: Math.min(512, shadowRes),
      shadowBias: 0.2,
      normalOffsetBias: 0.04,
      shadowType: pc.SHADOW_PCF3_32F,
    });
  } else if (l.kind === 'spot') {
    entity.addComponent('light', {
      type: 'spot',
      color: hexToPcColor(l.color),
      intensity: Math.max(0.05, l.intensity),
      range: Math.max(1, l.distance || 24),
      outerConeAngle: Math.max(5, Math.min(89, l.angle || 45)),
      innerConeAngle: Math.max(2, (l.angle || 45) * 0.72),
      falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED,
      castShadows: Boolean(l.castShadow && env.shadowsEnabled),
      shadowResolution: Math.min(1024, shadowRes),
      shadowBias: 0.2,
      normalOffsetBias: 0.04,
      shadowType,
    });
  }
}

export function attachPlayCanvasCamera(
  entity: pc.Entity,
  obj: GameObject,
  env: EnvironmentSettings,
  settings: ProjectSettings
): void {
  const c = obj.camera;
  if (!c) return;
  const pal = getPlayCanvasEnvironmentPalette(env);
  entity.addComponent('camera', {
    projection:
      c.projection === 'orthographic'
        ? pc.PROJECTION_ORTHOGRAPHIC
        : pc.PROJECTION_PERSPECTIVE,
    fov: c.fov || 60,
    orthoHeight: c.orthoSize || 8,
    nearClip: Math.max(0.05, c.near || 0.1),
    farClip: Math.max(50, c.far || 800),
    clearColor: hexToPcColor(pal.horizon),
    toneMapping: resolvePlayCanvasToneMapping(settings.toneMapping),
    enabled: false,
  });
}

/**
 * Counts real GPU triangles rendered by active MeshInstances in a scene root.
 */
export function countPlayCanvasTriangles(root: pc.Entity): number {
  const renders = root.findComponents('render') as pc.RenderComponent[];
  let tris = 0;
  for (const rc of renders) {
    if (!rc.enabled) continue;
    for (const mi of rc.meshInstances) {
      if (!mi.visible) continue;
      const prim = mi.mesh?.primitive?.[0];
      if (!prim) continue;
      if (prim.type === pc.PRIMITIVE_TRIANGLES) {
        tris += Math.floor((prim.count || 0) / 3);
      }
    }
  }
  return tris;
}

/**
 * Ray-picks the closest selectable scene entity using PlayCanvas MeshInstance AABBs
 * (and OBB/sphere refinement for lights, cameras, and rotated boxes).
 */
export function pickPlayCanvasEntity(
  camera: pc.CameraComponent,
  screenX: number,
  screenY: number,
  entityMap: Map<string, pc.Entity>,
  objects: GameObject[],
  skipGroundIfOtherHit = true
): { id: string; point: pc.Vec3 } | null {
  const nearPt = new pc.Vec3();
  const farPt = new pc.Vec3();
  camera.screenToWorld(screenX, screenY, camera.nearClip, nearPt);
  camera.screenToWorld(screenX, screenY, Math.min(camera.farClip, 500), farPt);
  const dir = farPt.sub(nearPt).normalize();
  const ray = new pc.Ray(nearPt, dir);
  const hitPt = new pc.Vec3();
  const invMat = new pc.Mat4();
  const localOrigin = new pc.Vec3();
  const localDir = new pc.Vec3();
  const localRay = new pc.Ray();
  const localHit = new pc.Vec3();

  let bestNonGround: { id: string; dist: number; point: pc.Vec3 } | null = null;
  let bestGround: { id: string; dist: number; point: pc.Vec3 } | null = null;

  for (const obj of objects) {
    if (!obj.active) continue;
    const ent = entityMap.get(obj.id);
    if (!ent || !ent.enabled) continue;

    let closestDist = Infinity;
    let closestPoint: pc.Vec3 | null = null;

    const renders = ent.findComponents('render') as pc.RenderComponent[];
    if (renders.length > 0 && !obj.terrain) {
      for (const rc of renders) {
        if (!rc.enabled) continue;
        for (const mi of rc.meshInstances) {
          if (!mi.visible) continue;
          // Transform ray into mesh node's local space for tight OBB picking
          invMat.copy(mi.node.getWorldTransform()).invert();
          invMat.transformPoint(ray.origin, localOrigin);
          invMat.transformVector(ray.direction, localDir);
          const dirLen = localDir.length();
          if (dirLen < 1e-6) continue;
          localDir.mulScalar(1 / dirLen);
          localRay.set(localOrigin, localDir);

          const meshAabb = mi.mesh?.aabb;
          if (!meshAabb) continue;
          if (meshAabb.intersectsRay(localRay, localHit)) {
            const worldHit = mi.node.getWorldTransform().transformPoint(localHit);
            const d = worldHit.distance(ray.origin);
            if (d < closestDist) {
              closestDist = d;
              closestPoint = worldHit.clone();
            }
          } else if (mi.aabb.intersectsRay(ray, hitPt)) {
            const d = hitPt.distance(ray.origin);
            if (d < closestDist) {
              closestDist = d;
              closestPoint = hitPt.clone();
            }
          }
        }
      }
    } else if (obj.light || obj.camera) {
      const sp = new pc.BoundingSphere(ent.getPosition(), 0.55);
      if (sp.intersectsRay(ray, hitPt)) {
        closestDist = hitPt.distance(ray.origin);
        closestPoint = hitPt.clone();
      }
    }

    if (closestPoint && closestDist < Infinity) {
      const isGround =
        obj.tag === 'Ground' ||
        (obj.mesh?.geometry === 'plane' &&
          obj.transform.scale.x >= 12 &&
          obj.transform.scale.z >= 12);
      if (isGround) {
        if (!bestGround || closestDist < bestGround.dist) {
          bestGround = { id: obj.id, dist: closestDist, point: closestPoint };
        }
      } else {
        if (!bestNonGround || closestDist < bestNonGround.dist) {
          bestNonGround = { id: obj.id, dist: closestDist, point: closestPoint };
        }
      }
    }
  }

  if (bestNonGround) return { id: bestNonGround.id, point: bestNonGround.point };
  if (bestGround && !skipGroundIfOtherHit) {
    return { id: bestGround.id, point: bestGround.point };
  }
  return bestGround ? { id: bestGround.id, point: bestGround.point } : null;
}

/**
 * Raymarches against terrain / chunked world heightmap for exact brush sculpting.
 */
export function raycastTerrainHeightmap(
  camera: pc.CameraComponent,
  screenX: number,
  screenY: number,
  terrainObj: GameObject
): Vec3Tuple | null {
  const terrain = terrainObj.terrain;
  if (!terrain) return null;
  const nearPt = new pc.Vec3();
  const farPt = new pc.Vec3();
  camera.screenToWorld(screenX, screenY, camera.nearClip, nearPt);
  camera.screenToWorld(screenX, screenY, Math.min(camera.farClip, 420), farPt);
  const dir = farPt.sub(nearPt).normalize();
  const offsetY = terrainObj.transform.position.y;
  const maxDist = 360;
  const step = 0.75;

  let prevT = 0;
  for (let t = step; t <= maxDist; t += step) {
    const px = nearPt.x + dir.x * t;
    const py = nearPt.y + dir.y * t;
    const pz = nearPt.z + dir.z * t;
    const gy = sampleChunkedTerrainHeight(terrain, px, pz, offsetY);
    if (py <= gy) {
      // Binary refinement for smooth precise brush contact
      let lo = prevT;
      let hi = t;
      for (let it = 0; it < 6; it++) {
        const mid = (lo + hi) * 0.5;
        const mx = nearPt.x + dir.x * mid;
        const my = nearPt.y + dir.y * mid;
        const mz = nearPt.z + dir.z * mid;
        if (my <= sampleChunkedTerrainHeight(terrain, mx, mz, offsetY)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      const rx = nearPt.x + dir.x * hi;
      const rz = nearPt.z + dir.z * hi;
      return {
        x: rx,
        y: sampleChunkedTerrainHeight(terrain, rx, rz, offsetY),
        z: rz,
      };
    }
    prevT = t;
  }
  return null;
}

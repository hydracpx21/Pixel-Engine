import * as THREE from 'three';
import { ProjectSettings, RenderMethod, SkyPreset } from '../types/engine';

export interface GpuHardwareInfo {
  apiLabel: string;
  rendererName: string;
  vendorName: string;
  webgpuSupported: boolean;
  webgpuBackendLabel: string;
  maxTextureSize: number;
  maxSamples: number;
  hdrFloatSupport: boolean;
  isSoftwareRenderer: boolean;
}

export interface ForwardPlusClusterStats {
  activeClusters: number;
  visibleLights: number;
  culledLights: number;
  maxLightBudget: number;
}

interface WebGpuAdapterLike {
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  };
}

interface WebGpuLike {
  requestAdapter?: () => Promise<WebGpuAdapterLike | null>;
}

function getNavigatorGpu(): WebGpuLike | undefined {
  return (navigator as unknown as { gpu?: WebGpuLike }).gpu;
}

export function detectWebGL2Hardware(
  renderer: THREE.WebGLRenderer
): GpuHardwareInfo {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let rendererName = 'GPU Hardware WebGL2';
  let vendorName = 'WebGL2';

  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rendererName =
        String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || rendererName;
      vendorName =
        String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || vendorName;
    }
  } catch {
    // ignore debug extension restriction
  }

  const isSoftwareRenderer =
    /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
  const hdrFloatSupport = Boolean(
    gl.getExtension('EXT_color_buffer_float') ||
      gl.getExtension('EXT_color_buffer_half_float')
  );

  return {
    apiLabel: 'WebGL 2.0 (GLES 3.0)',
    rendererName,
    vendorName,
    webgpuSupported: typeof getNavigatorGpu() !== 'undefined',
    webgpuBackendLabel: 'Verificando WebGPU...',
    maxTextureSize,
    maxSamples,
    hdrFloatSupport,
    isSoftwareRenderer,
  };
}

export async function probeWebGpuAdapter(
  baseInfo: GpuHardwareInfo
): Promise<GpuHardwareInfo> {
  const navGpu = getNavigatorGpu();
  if (!navGpu?.requestAdapter) {
    return {
      ...baseInfo,
      webgpuSupported: false,
      webgpuBackendLabel: 'WebGL2 GPU Pipeline',
    };
  }
  try {
    const adapter = await navGpu.requestAdapter();
    if (!adapter) {
      return {
        ...baseInfo,
        webgpuSupported: false,
        webgpuBackendLabel: 'WebGL2 GPU Pipeline',
      };
    }
    const info = adapter.info;
    const desc =
      info?.description ||
      [info?.vendor, info?.architecture].filter(Boolean).join(' ') ||
      'WebGPU Adapter Ativo';
    return {
      ...baseInfo,
      webgpuSupported: true,
      webgpuBackendLabel: `WebGPU Ready (${desc})`,
    };
  } catch {
    return {
      ...baseInfo,
      webgpuSupported: false,
      webgpuBackendLabel: 'WebGL2 GPU Pipeline',
    };
  }
}

export function resolveToneMapping(
  mode: ProjectSettings['toneMapping']
): THREE.ToneMapping {
  switch (mode) {
    case 'agx':
      return THREE.AgXToneMapping;
    case 'aces':
      return THREE.ACESFilmicToneMapping;
    case 'neutral':
      return THREE.NeutralToneMapping;
    case 'linear':
      return THREE.LinearToneMapping;
    default:
      return THREE.AgXToneMapping;
  }
}

export interface DaylightEnvironmentPalette {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  groundHorizon: string;
  groundBottom: string;
  cloudLit: string;
  cloudShadow: string;
  cloudDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fillColor: string;
  fillIntensity: number;
  background: string;
  fogColor: string;
  floorNear: string;
  floorFar: string;
  gridMinor: string;
  gridMajor: string;
  gridHalo: string;
  starsOpacity: number;
}

export function getDaylightEnvironmentPalette(
  preset: SkyPreset = 'day'
): DaylightEnvironmentPalette {
  if (preset === 'sunset') {
    return {
      skyTop: '#2f65a8',
      skyMid: '#7faed9',
      skyHorizon: '#f5cfa6',
      groundHorizon: '#d9c8b8',
      groundBottom: '#938c86',
      cloudLit: '#fff1de',
      cloudShadow: '#c7b8c9',
      cloudDensity: 0.56,
      sunColor: '#ffdfb8',
      sunIntensity: 2.35,
      hemiSky: '#ffe3c4',
      hemiGround: '#b9b4b0',
      hemiIntensity: 1.05,
      fillColor: '#b7d4f5',
      fillIntensity: 0.5,
      background: '#b7c9df',
      fogColor: '#ebd4bc',
      floorNear: '#bec2c9',
      floorFar: '#e6d3be',
      gridMinor: '#f5f4f2',
      gridMajor: '#ffffff',
      gridHalo: '#5e626c',
      starsOpacity: 0.0,
    };
  }
  if (preset === 'night') {
    return {
      skyTop: '#13274a',
      skyMid: '#244574',
      skyHorizon: '#4c6e98',
      groundHorizon: '#48596e',
      groundBottom: '#2d3745',
      cloudLit: '#9fb7d4',
      cloudShadow: '#465d7c',
      cloudDensity: 0.42,
      sunColor: '#d2e4ff',
      sunIntensity: 1.35,
      hemiSky: '#7ea5d6',
      hemiGround: '#596575',
      hemiIntensity: 0.78,
      fillColor: '#8eb2e0',
      fillIntensity: 0.38,
      background: '#2c4a73',
      fogColor: '#4c6e98',
      floorNear: '#6d7786',
      floorFar: '#4c6e98',
      gridMinor: '#cbd5e1',
      gridMajor: '#f1f5f9',
      gridHalo: '#1e293b',
      starsOpacity: 0.65,
    };
  }
  // Default Godot 4 bright daylight sky ('day' and 'studio')
  return {
    skyTop: '#3278cf',
    skyMid: '#6fb1eb',
    skyHorizon: '#dcecfa',
    groundHorizon: '#cedbe8',
    groundBottom: '#9faab8',
    cloudLit: '#ffffff',
    cloudShadow: '#c7dbf0',
    cloudDensity: 0.54,
    sunColor: '#fff9ed',
    sunIntensity: 2.45,
    hemiSky: '#c6e2ff',
    hemiGround: '#c4cbd4',
    hemiIntensity: 1.18,
    fillColor: '#cde4ff',
    fillIntensity: 0.55,
    background: '#7fb9ec',
    fogColor: '#d8e9f8',
    floorNear: '#b7bfc9',
    floorFar: '#d6e7f7',
    gridMinor: '#eef3f9',
    gridMajor: '#ffffff',
    gridHalo: '#606d7e',
    starsOpacity: 0.0,
  };
}

export function sunDirectionFromAngles(
  elevationDeg = 48,
  azimuthDeg = 138
): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(elevationDeg, 8, 86));
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    Math.cos(el) * Math.cos(az)
  ).normalize();
}

/**
 * Generates a bright daylight sky + studio HDR PMREM environment probe so PBR metals,
 * clearcoat, glass and matte materials reflect natural blue sky, sun sheen and soft light-gray ground bounce.
 */
export function bakeStudioEnvironmentProbe(
  renderer: THREE.WebGLRenderer,
  _ambientIntensity = 1.0,
  preset: SkyPreset = 'day'
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const palette = getDaylightEnvironmentPalette(preset);
  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(60, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(palette.skyTop) },
      uMid: { value: new THREE.Color(palette.skyMid) },
      uHorizon: { value: new THREE.Color(palette.skyHorizon) },
      uGround: { value: new THREE.Color(palette.floorNear) },
      uCloudLit: { value: new THREE.Color(palette.cloudLit) },
      uSunDir: { value: sunDirectionFromAngles(48, 138) },
      uSunCol: { value: new THREE.Color(palette.sunColor) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uCloudLit;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col;
        if (d.y >= 0.0) {
          float t1 = smoothstep(0.0, 0.34, d.y);
          float t2 = smoothstep(0.22, 0.92, d.y);
          col = mix(uHorizon, uMid, t1);
          col = mix(col, uTop, t2);
          // Broad soft cloud luminance band for crisp metallic specular reflections
          float band = smoothstep(0.08, 0.38, d.y) * (1.0 - smoothstep(0.45, 0.85, d.y));
          float puffs = 0.5 + 0.5 * sin(d.x * 5.0 + d.z * 3.5) * cos(d.z * 4.5 - d.x * 2.5);
          col = mix(col, uCloudLit, band * smoothstep(0.42, 0.88, puffs) * 0.45);
        } else {
          col = mix(uHorizon, uGround, pow(clamp(-d.y, 0.0, 1.0), 0.42));
        }
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * (pow(sunAmt, 96.0) * 3.2 + pow(sunAmt, 10.0) * 0.35);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  const rt = pmrem.fromScene(envScene, 0.03);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Godot 4-style ProceduralSky dome with clear blue gradient, luminous horizon haze,
 * warm solar disc + Mie scatter halo, and gently drifting multi-octave volumetric-look clouds.
 */
export function buildEditorSkyDome(radius = 5500): THREE.Mesh {
  const palette = getDaylightEnvironmentPalette('day');
  const geo = new THREE.SphereGeometry(radius, 48, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(palette.skyTop) },
      uMidColor: { value: new THREE.Color(palette.skyMid) },
      uHorizonColor: { value: new THREE.Color(palette.skyHorizon) },
      uGroundHorizonColor: { value: new THREE.Color(palette.groundHorizon) },
      uGroundBottomColor: { value: new THREE.Color(palette.groundBottom) },
      uCloudLitColor: { value: new THREE.Color(palette.cloudLit) },
      uCloudShadowColor: { value: new THREE.Color(palette.cloudShadow) },
      uSunColor: { value: new THREE.Color(palette.sunColor) },
      uSunDir: { value: sunDirectionFromAngles(48, 138) },
      uCloudDensity: { value: palette.cloudDensity },
      uStarsOpacity: { value: palette.starsOpacity },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundHorizonColor;
      uniform vec3 uGroundBottomColor;
      uniform vec3 uCloudLitColor;
      uniform vec3 uCloudShadowColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uCloudDensity;
      uniform float uStarsOpacity;
      uniform float uTime;
      varying vec3 vLocalDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          val += amp * valueNoise(p);
          p = rot * p * 2.04 + vec2(11.3, 7.1);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        vec3 sunDir = normalize(uSunDir);
        float h = dir.y;

        // Smooth Godot 4 ProceduralSky vertical gradient
        vec3 col;
        if (h >= 0.0) {
          float horizonBand = pow(1.0 - clamp(h, 0.0, 1.0), 4.2);
          float midMix = smoothstep(0.0, 0.34, h);
          float topMix = smoothstep(0.18, 0.90, h);
          col = mix(uHorizonColor, uMidColor, midMix);
          col = mix(col, uTopColor, topMix);
          col = mix(col, uHorizonColor, horizonBand * 0.55);
        } else {
          float gMix = pow(clamp(-h, 0.0, 1.0), 0.42);
          col = mix(uGroundHorizonColor, uGroundBottomColor, gMix);
        }

        // Subtle solar glow + crisp sun disc above horizon
        float sunCos = max(dot(dir, sunDir), 0.0);
        float horizonMask = smoothstep(-0.04, 0.08, h);
        float mieGlow = pow(sunCos, 6.0) * 0.18 + pow(sunCos, 42.0) * 0.28;
        float sunDisc = smoothstep(0.9990, 0.99965, sunCos) * 1.45;
        col += uSunColor * (mieGlow + sunDisc) * horizonMask;

        // Subtle stars only in night preset
        if (uStarsOpacity > 0.01 && h > 0.05) {
          vec2 starUv = floor(dir.xz / (h + 0.35) * 180.0);
          float s = hash21(starUv);
          float star = smoothstep(0.9965, 0.9995, s) * smoothstep(0.05, 0.35, h);
          col += vec3(0.85, 0.92, 1.0) * star * uStarsOpacity;
        }

        // Perspective-projected soft drifting daylight cumulus & cirrus clouds
        if (h > 0.008 && uCloudDensity > 0.01) {
          // Curved dome projection avoids horizon pinching and stretches naturally in 3D
          float invY = 1.0 / (h + 0.14);
          vec2 wind = vec2(uTime * 0.010, uTime * 0.0045);
          vec2 cloudUv = dir.xz * invY * 0.62 + wind;

          // Primary fluffy cumulus layer
          float warp = fbm(cloudUv * 0.75 + vec2(3.4, -1.7)) * 0.45;
          float n = fbm(cloudUv + warp);
          float threshold = mix(0.68, 0.41, clamp(uCloudDensity, 0.0, 1.0));
          float cumulus = smoothstep(threshold, threshold + 0.25, n);

          // Single directional sample toward sun for bright tops & soft cool undersides
          vec2 sunStep = sunDir.xz * 0.09;
          float nSun = fbm(cloudUv + warp + sunStep);
          float litFactor = clamp(0.62 + (n - nSun) * 2.1 + pow(sunCos, 4.0) * 0.35, 0.0, 1.0);
          vec3 cloudCol = mix(uCloudShadowColor, uCloudLitColor, litFactor);
          cloudCol += uSunColor * pow(sunCos, 10.0) * (1.0 - cumulus * 0.35) * 0.16;

          // High wispy cirrus accent layer
          vec2 cirrusUv = dir.xz * (1.0 / (h + 0.22)) * 1.15 - wind * 0.6;
          float cNoise = fbm(cirrusUv * vec2(1.4, 0.75));
          float cirrus = smoothstep(0.58, 0.84, cNoise) * 0.24;

          // Fade gracefully into horizon atmospheric haze
          float distFade = smoothstep(0.012, 0.20, h);
          float zenithCalm = 1.0 - smoothstep(0.72, 1.0, h) * 0.12;
          float alphaCumulus = cumulus * 0.86 * distFade * zenithCalm;
          float alphaCirrus = cirrus * distFade * (1.0 - alphaCumulus * 0.7);

          col = mix(col, mix(uHorizonColor, uCloudLitColor, 0.8), alphaCirrus);
          col = mix(col, cloudCol, alphaCumulus);
        }

        // Soft seamless horizon blend seam right at y=0
        float seam = exp(-abs(h) * 38.0);
        col = mix(col, uHorizonColor, seam * 0.32);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = '__EditorSkyDome';
  dome.frustumCulled = false;
  dome.renderOrder = -20;
  return dome;
}

export function updateEditorSkyDome(
  dome: THREE.Mesh,
  preset: SkyPreset,
  sunDir: THREE.Vector3,
  timeSec: number
): void {
  const mat = dome.material as THREE.ShaderMaterial;
  if (!mat?.uniforms) return;
  const p = getDaylightEnvironmentPalette(preset);
  mat.uniforms.uTopColor.value.set(p.skyTop);
  mat.uniforms.uMidColor.value.set(p.skyMid);
  mat.uniforms.uHorizonColor.value.set(p.skyHorizon);
  mat.uniforms.uGroundHorizonColor.value.set(p.groundHorizon);
  mat.uniforms.uGroundBottomColor.value.set(p.groundBottom);
  mat.uniforms.uCloudLitColor.value.set(p.cloudLit);
  mat.uniforms.uCloudShadowColor.value.set(p.cloudShadow);
  mat.uniforms.uSunColor.value.set(p.sunColor);
  mat.uniforms.uSunDir.value.copy(sunDir).normalize();
  mat.uniforms.uCloudDensity.value = p.cloudDensity;
  mat.uniforms.uStarsOpacity.value = p.starsOpacity;
  mat.uniforms.uTime.value = timeSec;
}

export interface GodotViewportGridHandle {
  group: THREE.Group;
  floorMesh: THREE.Mesh;
  shadowCatcher: THREE.Mesh;
  gridMesh: THREE.Mesh;
  yAxisLine: THREE.Line;
  originAxes: THREE.Group;
  setPalette: (preset: SkyPreset) => void;
  update: (
    camera: THREE.Camera,
    opts: {
      showGrid: boolean;
      showFloor: boolean;
      showShadows: boolean;
      is2D: boolean;
      worldScale?: number;
    }
  ) => void;
  dispose: () => void;
}

/**
 * Authentic Godot 4-style 3D viewport ground assembly:
 *  - Bright light gray infinite floor fading seamlessly into the sky horizon
 *  - Real ShadowMaterial ground shadow receiver for directional sun shadows
 *  - Anti-aliased GPU fwidth() infinite perspective grid (adaptive 1m / 10m / 100m LOD)
 *  - Bold infinite X (red) and Z (blue) world axis lines + vertical Y (green) axis line
 *  - Crisp 3D origin axis rods with arrowheads at (0, 0, 0)
 */
export function buildGodotInfiniteViewportGrid(): GodotViewportGridHandle {
  const palette = getDaylightEnvironmentPalette('day');
  const group = new THREE.Group();
  group.name = '__GodotViewportGrid';

  // 1. Light gray infinite editor floor with smooth radial horizon fade
  const floorGeo = new THREE.PlaneGeometry(4200, 4200, 1, 1);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
    uniforms: {
      uFloorNear: { value: new THREE.Color(palette.floorNear) },
      uFloorFar: { value: new THREE.Color(palette.floorFar) },
      uSunDir: { value: sunDirectionFromAngles(48, 138) },
      uSunColor: { value: new THREE.Color(palette.sunColor) },
      uFadeRadius: { value: 240.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uFloorNear;
      uniform vec3 uFloorFar;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uFadeRadius;
      varying vec3 vWorldPos;

      void main() {
        float dist = length(vWorldPos.xz - cameraPosition.xz);
        // Subtle 10m architectural tile luminance variation for effortless depth cues
        vec2 cell = floor(vWorldPos.xz * 0.1);
        float checker = mod(cell.x + cell.y, 2.0);
        float checkerFade = 1.0 - smoothstep(18.0, 110.0, dist);
        vec3 base = uFloorNear * (1.0 + (checker - 0.5) * 0.032 * checkerFade);

        // Soft warm daylight sheen on the floor plane
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(uSunDir);
        float fresnel = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 2.2);
        base += uSunColor * (0.045 * max(sunDir.y, 0.0));

        float horizonBlend = smoothstep(uFadeRadius * 0.14, uFadeRadius, dist);
        vec3 col = mix(base, uFloorFar, clamp(horizonBlend * 0.88 + fresnel * 0.42, 0.0, 1.0));
        float alpha = 1.0 - smoothstep(uFadeRadius * 0.72, uFadeRadius * 1.45, dist);
        if (alpha < 0.005) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.006;
  floorMesh.frustumCulled = false;
  floorMesh.renderOrder = -6;
  group.add(floorMesh);

  // 2. Real-time directional sun shadow catcher over the light gray floor
  const shadowGeo = new THREE.PlaneGeometry(220, 220);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.ShadowMaterial({
    color: new THREE.Color('#2d3d54'),
    opacity: 0.24,
    transparent: true,
    depthWrite: false,
  });
  const shadowCatcher = new THREE.Mesh(shadowGeo, shadowMat);
  shadowCatcher.position.y = -0.002;
  shadowCatcher.receiveShadow = true;
  shadowCatcher.renderOrder = -4;
  group.add(shadowCatcher);

  // 3. Anti-aliased infinite perspective grid + infinite X (red) and Z (blue) axes
  const gridGeo = new THREE.PlaneGeometry(4200, 4200, 1, 1);
  gridGeo.rotateX(-Math.PI / 2);
  const gridMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uMinorColor: { value: new THREE.Color(palette.gridMinor) },
      uMajorColor: { value: new THREE.Color(palette.gridMajor) },
      uHaloColor: { value: new THREE.Color(palette.gridHalo) },
      uAxisXColor: { value: new THREE.Color('#ef4444') },
      uAxisYColor: { value: new THREE.Color('#22c55e') },
      uAxisZColor: { value: new THREE.Color('#2563eb') },
      uWorldScale: { value: 1.0 },
      uIs2D: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform vec3 uHaloColor;
      uniform vec3 uAxisXColor;
      uniform vec3 uAxisYColor;
      uniform vec3 uAxisZColor;
      uniform float uWorldScale;
      uniform float uIs2D;
      varying vec3 vWorldPos;

      float computeGrid(vec2 coord, float spacing, float widthPx) {
        vec2 p = coord / spacing;
        vec2 deriv = max(fwidth(p), vec2(1e-4));
        vec2 cell = abs(fract(p - 0.5) - 0.5) / deriv;
        float line = min(cell.x, cell.y);
        return 1.0 - smoothstep(max(0.0, widthPx - 0.75), widthPx + 0.55, line);
      }

      void main() {
        bool mode2D = uIs2D > 0.5;
        vec2 wp = mode2D ? vWorldPos.xy : vWorldPos.xz;
        float camHeight = mode2D ? 8.0 : max(abs(cameraPosition.y), 2.5);
        float dist = mode2D ? length(wp - cameraPosition.xy) : length(wp - cameraPosition.xz);

        // Adaptive Godot-style zoom LOD (1m -> 10m -> 100m)
        float logH = log(max(camHeight / (6.0 * uWorldScale), 1.0)) / log(10.0);
        float lodLevel = floor(max(logH, 0.0));
        float lodFrac = fract(max(logH, 0.0));

        float baseStep = pow(10.0, lodLevel) * uWorldScale;
        float midStep = baseStep * 10.0;
        float topStep = midStep * 10.0;

        float gMinor = computeGrid(wp, baseStep, 1.0) * (1.0 - lodFrac * 0.75);
        float gMajor = computeGrid(wp, midStep, 1.45);
        float gMacro = computeGrid(wp, topStep, 1.75) * smoothstep(0.15, 0.85, lodFrac);

        // Subtle outer contrast hairline so bright white lines also read clearly over white meshes
        float hMajor = computeGrid(wp, midStep, 2.5) * (1.0 - gMajor);
        float hMinor = computeGrid(wp, baseStep, 1.9) * (1.0 - gMinor) * (1.0 - lodFrac * 0.75);

        // Smooth perspective distance & grazing-angle fade (zero moiré at horizon)
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float angleFade = mode2D ? 1.0 : smoothstep(0.012, 0.14, abs(viewDir.y));
        float maxDist = max(95.0, camHeight * 15.0) * uWorldScale;
        float minorFade = mode2D ? 0.85 : (1.0 - smoothstep(maxDist * 0.14, maxDist * 0.58, dist));
        float majorFade = mode2D ? 0.95 : (1.0 - smoothstep(maxDist * 0.28, maxDist * 1.15, dist));
        float axisFade = mode2D ? 1.0 : (1.0 - smoothstep(maxDist * 0.40, maxDist * 1.65, dist));

        float minorA = gMinor * 0.58 * minorFade * angleFade;
        float majorA = max(gMajor * 0.90, gMacro * 0.94) * majorFade * angleFade;
        float haloA = max(hMajor * 0.22 * majorFade, hMinor * 0.11 * minorFade) * angleFade;

        vec3 col = uHaloColor;
        float alpha = haloA;

        if (minorA > 0.001) {
          col = mix(col, uMinorColor, clamp(minorA / max(alpha + minorA, 1e-4), 0.0, 1.0));
          alpha = max(alpha, minorA);
        }
        if (majorA > 0.001) {
          col = mix(col, uMajorColor, clamp(majorA / max(alpha * 0.35 + majorA, 1e-4), 0.0, 1.0));
          alpha = max(alpha, majorA);
        }

        // Bold infinite X (red) and Z (blue in 3D) / Y (green in 2D) axes
        float fwSecond = max(fwidth(wp.y), 1e-4);
        float fwFirst = max(fwidth(wp.x), 1e-4);
        float xAxisMask = 1.0 - smoothstep(1.25, 2.55, abs(wp.y) / fwSecond);
        float secondAxisMask = 1.0 - smoothstep(1.25, 2.55, abs(wp.x) / fwFirst);

        float xStrength = xAxisMask * (wp.x >= 0.0 ? 0.96 : 0.68) * axisFade;
        float secondStrength = secondAxisMask * (wp.y >= 0.0 ? 0.96 : 0.68) * axisFade;

        if (xStrength > 0.001) {
          col = mix(col, uAxisXColor, xStrength);
          alpha = max(alpha, xStrength);
        }
        if (secondStrength > 0.001) {
          col = mix(col, mode2D ? uAxisYColor : uAxisZColor, secondStrength);
          alpha = max(alpha, secondStrength);
        }

        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const gridMesh = new THREE.Mesh(gridGeo, gridMat);
  gridMesh.position.y = 0.006;
  gridMesh.frustumCulled = false;
  gridMesh.renderOrder = 1;
  group.add(gridMesh);

  // 4. Vertical green Y-axis reference line fading smoothly above & below origin
  const yPts = [
    new THREE.Vector3(0, -18, 0),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 42, 0),
  ];
  const yColors = [
    new THREE.Color('#22c55e').multiplyScalar(0.35),
    new THREE.Color('#22c55e'),
    new THREE.Color('#22c55e').multiplyScalar(0.35),
  ];
  const yGeo = new THREE.BufferGeometry().setFromPoints(yPts);
  yGeo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      yColors.flatMap((c) => [c.r, c.g, c.b]),
      3
    )
  );
  const yMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const yAxisLine = new THREE.Line(yGeo, yMat);
  yAxisLine.renderOrder = 2;
  group.add(yAxisLine);

  // 5. Crisp 3D origin XYZ axis rods + arrowheads at (0, 0, 0)
  const originAxes = new THREE.Group();
  originAxes.position.y = 0.015;
  const rodLen = 2.6;
  const rodGeo = new THREE.CylinderGeometry(0.022, 0.022, rodLen, 8);
  const coneGeo = new THREE.ConeGeometry(0.068, 0.22, 10);
  const hubGeo = new THREE.SphereGeometry(0.055, 10, 8);

  const makeAxis = (color: string, axis: 'x' | 'y' | 'z') => {
    const mat = new THREE.MeshBasicMaterial({ color, fog: false });
    const g = new THREE.Group();
    const rod = new THREE.Mesh(rodGeo, mat);
    const cone = new THREE.Mesh(coneGeo, mat);
    rod.position.y = rodLen * 0.5;
    cone.position.y = rodLen + 0.1;
    g.add(rod, cone);
    if (axis === 'x') g.rotation.z = -Math.PI / 2;
    if (axis === 'z') g.rotation.x = Math.PI / 2;
    return { g, mat };
  };

  const axX = makeAxis('#ef4444', 'x');
  const axY = makeAxis('#22c55e', 'y');
  const axZ = makeAxis('#2563eb', 'z');
  const hubMat = new THREE.MeshBasicMaterial({ color: '#f8fafc', fog: false });
  const hub = new THREE.Mesh(hubGeo, hubMat);
  originAxes.add(axX.g, axY.g, axZ.g, hub);
  originAxes.renderOrder = 3;
  group.add(originAxes);

  return {
    group,
    floorMesh,
    shadowCatcher,
    gridMesh,
    yAxisLine,
    originAxes,
    setPalette(preset: SkyPreset) {
      const p = getDaylightEnvironmentPalette(preset);
      floorMat.uniforms.uFloorNear.value.set(p.floorNear);
      floorMat.uniforms.uFloorFar.value.set(p.floorFar);
      floorMat.uniforms.uSunColor.value.set(p.sunColor);
      gridMat.uniforms.uMinorColor.value.set(p.gridMinor);
      gridMat.uniforms.uMajorColor.value.set(p.gridMajor);
      gridMat.uniforms.uHaloColor.value.set(p.gridHalo);
    },
    update(camera, opts) {
      const scale = opts.worldScale ?? 1;
      const snap = 100 * scale;
      const sx = Math.round(camera.position.x / snap) * snap;
      const sz = Math.round(camera.position.z / snap) * snap;

      floorMesh.position.x = sx;
      floorMesh.position.z = sz;
      gridMesh.position.x = sx;
      gridMesh.position.z = sz;
      shadowCatcher.position.x = Math.round(camera.position.x / 20) * 20;
      shadowCatcher.position.z = Math.round(camera.position.z / 20) * 20;

      const camH = Math.max(Math.abs(camera.position.y), 4);
      floorMat.uniforms.uFadeRadius.value = Math.max(220, camH * 18) * scale;
      gridMat.uniforms.uWorldScale.value = scale;

      if (opts.is2D) {
        gridMat.uniforms.uIs2D.value = 1.0;
        floorMesh.visible = false;
        shadowCatcher.visible = false;
        gridMesh.rotation.set(Math.PI / 2, 0, 0);
        gridMesh.position.set(sx, Math.round(camera.position.y / snap) * snap, -0.2);
        gridMesh.visible = opts.showGrid;
        yAxisLine.visible = false;
        originAxes.visible = false;
      } else {
        gridMat.uniforms.uIs2D.value = 0.0;
        gridMesh.rotation.set(0, 0, 0);
        gridMesh.position.y = 0.006;
        floorMesh.visible = opts.showFloor;
        shadowCatcher.visible = opts.showFloor && opts.showShadows;
        gridMesh.visible = opts.showGrid;
        yAxisLine.visible = opts.showGrid;
        originAxes.visible = opts.showGrid;
      }
    },
    dispose() {
      floorGeo.dispose();
      floorMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      gridGeo.dispose();
      gridMat.dispose();
      yGeo.dispose();
      yMat.dispose();
      rodGeo.dispose();
      coneGeo.dispose();
      hubGeo.dispose();
      axX.mat.dispose();
      axY.mat.dispose();
      axZ.mat.dispose();
      hubMat.dispose();
    },
  };
}

/**
 * Godot 4-inspired Clustered Forward+ Light Grid (16x9x24 frustum clusters).
 * Performs real per-frame frustum-sphere intersection & distance/priority budget culling
 * on PointLight and SpotLight nodes before GPU pass submission.
 */
export class ForwardPlusClusterEngine {
  private readonly clustersX = 16;
  private readonly clustersY = 9;
  private readonly clustersZ = 24;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly worldPos = new THREE.Vector3();
  private readonly viewPos = new THREE.Vector3();
  private readonly lightSphere = new THREE.Sphere();
  private readonly clusterSet = new Set<number>();

  evaluateLights(
    root: THREE.Object3D,
    camera: THREE.Camera,
    renderMethod: RenderMethod
  ): ForwardPlusClusterStats {
    const budget =
      renderMethod === 'forward_plus'
        ? 64
        : renderMethod === 'mobile'
          ? 16
          : 8;

    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

    const candidates: {
      light: THREE.PointLight | THREE.SpotLight;
      distSq: number;
      clusterCoverage: number;
    }[] = [];

    let culledCount = 0;

    root.traverse((obj) => {
      if (
        obj instanceof THREE.PointLight ||
        obj instanceof THREE.SpotLight
      ) {
        if (!obj.parent?.visible) return;
        obj.getWorldPosition(this.worldPos);
        const range = obj.distance > 0 ? obj.distance : 32;
        this.lightSphere.set(this.worldPos, range);

        if (!this.frustum.intersectsSphere(this.lightSphere)) {
          obj.visible = false;
          culledCount++;
          return;
        }

        const distSq = camera.position.distanceToSquared(this.worldPos);
        this.viewPos.copy(this.worldPos).applyMatrix4(camera.matrixWorldInverse);
        const depthNorm = THREE.MathUtils.clamp(
          Math.abs(this.viewPos.z) / 140,
          0,
          0.999
        );
        const cz = Math.floor(depthNorm * this.clustersZ);

        // Project center to NDC to compute cluster footprint
        const ndc = this.worldPos.clone().project(camera);
        const cx = THREE.MathUtils.clamp(
          Math.floor((ndc.x * 0.5 + 0.5) * this.clustersX),
          0,
          this.clustersX - 1
        );
        const cy = THREE.MathUtils.clamp(
          Math.floor((ndc.y * 0.5 + 0.5) * this.clustersY),
          0,
          this.clustersY - 1
        );

        const clusterId =
          cz * this.clustersX * this.clustersY + cy * this.clustersX + cx;
        this.clusterSet.add(clusterId);

        candidates.push({
          light: obj,
          distSq,
          clusterCoverage: range,
        });
      }
    });

    // Sort closest / highest priority lights within the renderer's active light budget
    candidates.sort((a, b) => a.distSq - b.distSq);

    let visibleCount = 0;
    for (let i = 0; i < candidates.length; i++) {
      if (i < budget) {
        candidates[i].light.visible = true;
        visibleCount++;
      } else {
        candidates[i].light.visible = false;
        culledCount++;
      }
    }

    const activeClusters = this.clusterSet.size;
    this.clusterSet.clear();

    return {
      activeClusters,
      visibleLights: visibleCount,
      culledLights: culledCount,
      maxLightBudget: budget,
    };
  }
}

export function getRenderMethodLabel(method: RenderMethod): string {
  switch (method) {
    case 'forward_plus':
      return 'Forward+ HDR';
    case 'mobile':
      return 'Mobile PBR';
    case 'compatibility':
      return 'Compatibility GL2';
  }
}

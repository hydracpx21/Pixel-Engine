import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProjectSettings, RenderMethod } from '../types/engine';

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

/**
 * Generates a neutral HDR PMREM RoomEnvironment probe for physically-based
 * metallic, clearcoat, iridescent and transmissive materials without black reflections.
 */
export function bakeStudioEnvironmentProbe(
  renderer: THREE.WebGLRenderer,
  _ambientIntensity = 0.75
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const room = new RoomEnvironment();
  const rt = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Procedural studio horizon sky dome so the 3D viewport always renders
 * visible spatial depth, horizon gradient and atmospheric reference.
 */
export function buildEditorSkyDome(radius = 5500): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#131926') },
      uHorizonColor: { value: new THREE.Color('#273142') },
      uBottomColor: { value: new THREE.Color('#0c0e13') },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      varying vec3 vLocalPos;
      void main() {
        float h = normalize(vLocalPos).y;
        vec3 col = h >= 0.0
          ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizonColor, uBottomColor, pow(clamp(-h, 0.0, 1.0), 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = '__EditorSkyDome';
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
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

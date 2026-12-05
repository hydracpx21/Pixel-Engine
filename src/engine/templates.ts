import {
  MaterialAsset,
  ProjectData,
  ProjectSettings,
  ProjectTemplateId,
  ScriptAsset,
  DimensionMode,
  GameObject,
  EnvironmentSettings,
} from '../types/engine';
import { createDefaultHumanoidClips } from './skeletalAnimation';
import { createDefaultBlueprintAsset } from './blueprintRuntime';

export const DEFAULT_ENVIRONMENT: EnvironmentSettings = {
  skyPreset: 'day',
  sunElevation: 48,
  sunAzimuth: 138,
  fogEnabled: false,
  fogDensity: 0.001,
  fogColor: '#d8e9f8',
  ambientIntensity: 0.98,
  exposure: 1.08,
  shadowsEnabled: true,
  gridVisible: true,
};

export const DEFAULT_VERTEX_SHADER = `varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
uniform float uTime;

void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}`;

export const DEFAULT_FRAGMENT_SHADER = `varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
uniform float uTime;
uniform vec3 uColor;

void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - max(dot(viewDir, normalize(vNormal)), 0.0), 2.5);
  vec3 col = mix(uColor * 0.35, vec3(1.0), rim);
  gl_FragColor = vec4(col, 1.0);
}`;

export function getShaderPresetSources(
  preset: MaterialAsset['shaderPreset']
): { vertexShader: string; fragmentShader: string } {
  if (preset === 'fresnel') {
    return {
      vertexShader: `varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `uniform float uTime;
uniform float uSpeed;
uniform float uRimPower;
uniform vec3 uColor;
uniform vec3 uSecondaryColor;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(dot(viewDir, normalize(vNormal)), 0.0), max(0.3, uRimPower));
  float pulse = 0.8 + 0.2 * sin(uTime * max(0.1, uSpeed));
  vec3 col = mix(uColor * 0.45, uSecondaryColor * 1.45, fresnel * pulse);
  gl_FragColor = vec4(col, 1.0);
}`,
    };
  }
  if (preset === 'hologram') {
    return {
      vertexShader: `varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `uniform float uTime;
uniform float uSpeed;
uniform float uScale;
uniform float uRimPower;
uniform vec3 uColor;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  float stripes = sin((vWorldPos.y * 14.0 * max(0.2, uScale)) - uTime * 4.5 * max(0.1, uSpeed)) * 0.5 + 0.5;
  stripes = pow(stripes, 2.2);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - abs(dot(viewDir, normalize(vNormal))), max(0.3, uRimPower));
  float alpha = clamp(stripes * 0.55 + rim * 0.75, 0.18, 0.94);
  gl_FragColor = vec4(uColor * (0.9 + rim), alpha);
}`,
    };
  }
  if (preset === 'lava') {
    return {
      vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `uniform float uTime;
uniform float uSpeed;
uniform float uScale;
uniform vec3 uColor;
uniform vec3 uSecondaryColor;
varying vec2 vUv;
void main() {
  float sc = 14.0 * max(0.2, uScale);
  float spd = max(0.1, uSpeed);
  float wave = sin(vUv.x * sc + uTime * 1.6 * spd) * cos(vUv.y * sc - uTime * 1.3 * spd);
  float heat = smoothstep(-0.3, 0.8, wave);
  vec3 crust = uColor * 0.18;
  vec3 magma = mix(uSecondaryColor, vec3(1.5, 1.05, 0.25), heat);
  gl_FragColor = vec4(mix(crust, magma, heat), 1.0);
}`,
    };
  }
  if (preset === 'dissolve') {
    return {
      vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `uniform float uTime;
uniform float uSpeed;
uniform float uScale;
uniform float uCutoff;
uniform vec3 uColor;
uniform vec3 uSecondaryColor;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float n = hash(floor(vUv * 18.0 * max(0.2, uScale)));
  float threshold = clamp(uCutoff + sin(uTime * 1.1 * uSpeed) * 0.25, 0.02, 0.95);
  if (n < threshold) discard;
  float edge = smoothstep(threshold, threshold + 0.08, n);
  vec3 col = mix(uSecondaryColor * 1.4, uColor, edge);
  gl_FragColor = vec4(col, 1.0);
}`,
    };
  }
  return {
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
  };
}

export const ESSENTIAL_MATERIAL_PRESETS: Omit<MaterialAsset, 'id'>[] = [
  {
    name: 'Ouro Polido PBR',
    color: '#eab308',
    roughness: 0.16,
    metalness: 0.98,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    clearcoat: 0.2,
    envMapIntensity: 1.35,
    wireframe: false,
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/gold_pbr.mat.json',
  },
  {
    name: 'Vidro Arquitetônico',
    color: '#e0f2fe',
    roughness: 0.05,
    metalness: 0.0,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 0.85,
    clearcoat: 1.0,
    ior: 1.52,
    transmission: 0.88,
    envMapIntensity: 1.4,
    wireframe: false,
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/glass_pbr.mat.json',
  },
  {
    name: 'Borracha Fosca',
    color: '#18181b',
    roughness: 0.9,
    metalness: 0.02,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    clearcoat: 0,
    wireframe: false,
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/matte_rubber.mat.json',
  },
  {
    name: 'Tecido Veludo (Sheen)',
    color: '#991b1b',
    roughness: 0.82,
    metalness: 0.0,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    clearcoat: 0,
    sheen: 0.95,
    wireframe: false,
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/velvet_sheen.mat.json',
  },
  {
    name: 'Prisma Iridescente',
    color: '#27272a',
    roughness: 0.18,
    metalness: 0.82,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    clearcoat: 0.9,
    iridescence: 1.0,
    wireframe: false,
    shaderPreset: 'standard',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/iridescent_prism.mat.json',
  },
  {
    name: 'Cel-Shaded Toon',
    color: '#f4f4f5',
    roughness: 0.5,
    metalness: 0.0,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    clearcoat: 0,
    wireframe: false,
    shaderPreset: 'toon',
    vertexShader: DEFAULT_VERTEX_SHADER,
    fragmentShader: DEFAULT_FRAGMENT_SHADER,
    resourcePath: 'res://materials/toon_stylized.mat.json',
  },
  {
    name: 'Magma / Lava Shader',
    color: '#27130c',
    roughness: 0.65,
    metalness: 0.1,
    emissive: '#f97316',
    emissiveIntensity: 1.1,
    opacity: 1,
    clearcoat: 0,
    wireframe: false,
    shaderPreset: 'lava',
    shaderParams: {
      speed: 1.2,
      scale: 1.0,
      secondaryColor: '#f97316',
    },
    ...getShaderPresetSources('lava'),
    resourcePath: 'res://materials/lava_shader.mat.json',
  },
  {
    name: 'Dissolve FX Shader',
    color: '#e4e4e7',
    roughness: 0.4,
    metalness: 0.2,
    emissive: '#f59e0b',
    emissiveIntensity: 0.8,
    opacity: 1,
    clearcoat: 0,
    doubleSided: true,
    wireframe: false,
    shaderPreset: 'dissolve',
    shaderParams: {
      speed: 1.0,
      scale: 1.0,
      cutoff: 0.35,
      secondaryColor: '#f59e0b',
    },
    ...getShaderPresetSources('dissolve'),
    resourcePath: 'res://materials/dissolve_shader.mat.json',
  },
];

export function createDefaultMaterials(): MaterialAsset[] {
  return [
    {
      id: 'mat_arctic_white',
      name: 'Ceramic White',
      color: '#d8d8dd',
      roughness: 0.42,
      metalness: 0.08,
      emissive: '#000000',
      emissiveIntensity: 0,
      opacity: 1,
      clearcoat: 0.2,
      wireframe: false,
      shaderPreset: 'standard',
      vertexShader: DEFAULT_VERTEX_SHADER,
      fragmentShader: DEFAULT_FRAGMENT_SHADER,
      resourcePath: 'res://materials/ceramic_white.mat.json',
    },
    {
      id: 'mat_light_gray_floor',
      name: 'Light Gray Floor',
      color: '#cfd5de',
      roughness: 0.88,
      metalness: 0.03,
      emissive: '#000000',
      emissiveIntensity: 0,
      opacity: 1,
      clearcoat: 0,
      wireframe: false,
      shaderPreset: 'standard',
      vertexShader: DEFAULT_VERTEX_SHADER,
      fragmentShader: DEFAULT_FRAGMENT_SHADER,
      resourcePath: 'res://materials/light_gray_floor.mat.json',
    },
    {
      id: 'mat_obsidian_metal',
      name: 'Obsidian Alloy',
      color: '#4b5563',
      roughness: 0.48,
      metalness: 0.45,
      emissive: '#000000',
      emissiveIntensity: 0,
      opacity: 1,
      clearcoat: 0.15,
      wireframe: false,
      shaderPreset: 'standard',
      vertexShader: DEFAULT_VERTEX_SHADER,
      fragmentShader: DEFAULT_FRAGMENT_SHADER,
      resourcePath: 'res://materials/obsidian_alloy.mat.json',
    },
    {
      id: 'mat_amber_crystal',
      name: 'Amber Crystal',
      color: '#d97706',
      roughness: 0.18,
      metalness: 0.15,
      emissive: '#92400e',
      emissiveIntensity: 0.18,
      opacity: 0.92,
      clearcoat: 0.65,
      wireframe: false,
      shaderPreset: 'fresnel',
      shaderParams: {
        speed: 1.4,
        rimPower: 2.6,
        secondaryColor: '#fde68a',
      },
      ...getShaderPresetSources('fresnel'),
      resourcePath: 'res://materials/amber_energy.mat.json',
    },
    {
      id: 'mat_timber_crate',
      name: 'Industrial Timber',
      color: '#926239',
      roughness: 0.78,
      metalness: 0.05,
      emissive: '#000000',
      emissiveIntensity: 0,
      opacity: 1,
      clearcoat: 0,
      wireframe: false,
      shaderPreset: 'standard',
      vertexShader: DEFAULT_VERTEX_SHADER,
      fragmentShader: DEFAULT_FRAGMENT_SHADER,
      resourcePath: 'res://materials/industrial_timber.mat.json',
    },
    {
      id: 'mat_hologram',
      name: 'Holo Grid Shader',
      color: '#38bdf8',
      roughness: 0.2,
      metalness: 0.1,
      emissive: '#0284c7',
      emissiveIntensity: 0.8,
      opacity: 0.75,
      clearcoat: 0,
      wireframe: false,
      shaderPreset: 'hologram',
      shaderParams: {
        speed: 1.2,
        scale: 1.0,
        rimPower: 1.8,
        secondaryColor: '#e0f2fe',
      },
      ...getShaderPresetSources('hologram'),
      resourcePath: 'res://materials/holo_grid.mat.json',
    },
    {
      id: 'mat_pbr_gold',
      ...ESSENTIAL_MATERIAL_PRESETS[0],
    },
    {
      id: 'mat_pbr_glass',
      ...ESSENTIAL_MATERIAL_PRESETS[1],
    },
    {
      id: 'mat_pbr_toon',
      ...ESSENTIAL_MATERIAL_PRESETS[5],
    },
    {
      id: 'mat_shader_lava',
      ...ESSENTIAL_MATERIAL_PRESETS[6],
    },
  ];
}

export const DEFAULT_CSHARP_PLAYER_SCRIPT = `using PixelEngine;

public class PlayerController : PixelBehaviour
{
    public float moveSpeed = 7.5f;
    public float jumpForce = 7.2f;
    public float rotSpeed = 120.0f;

    void Start()
    {
        Debug.Log("PlayerController C# inicializado!");
    }

    void Update(float dt)
    {
        float h = Input.GetAxis("Horizontal");
        float v = Input.GetAxis("Vertical");

        transform.Rotate(0f, -h * rotSpeed * dt, 0f);
        transform.Translate(0f, 0f, -v * moveSpeed * dt);

        if (Input.GetKeyDown("Space"))
        {
            rigidbody.AddForce(0f, jumpForce, 0f);
        }
    }

    void OnCollisionEnter(GameObject other)
    {
        if (other.tag == "Collectible")
        {
            Debug.Log("Coletavel tocado: " + other.name);
        }
    }
}`;

export const DEFAULT_JS_ROTATOR_SCRIPT = `// Script JavaScript nativo da Pixel Engine
let elapsed = 0;

function onStart(self) {
  debug.log("Orbe inicializado: " + self.name);
}

function onUpdate(self, dt) {
  elapsed += dt;
  self.transform.rotation.y += 95 * dt;
  self.transform.position.y += Math.sin(elapsed * 2.4) * 0.45 * dt;
}

function onCollision(self, other) {
  if (other.tag === "Player") {
    debug.log("Jogador coletou " + self.name + "!");
    self.active = false;
  }
}`;

export const DEFAULT_2D_PLAYER_SCRIPT = `using PixelEngine;

public class Platformer2DController : PixelBehaviour
{
    public float speed = 6.5f;
    public float jumpPower = 8.0f;

    void Start()
    {
        Debug.Log("Modo 2D ativo! Use A/D ou Setas + Espaco.");
    }

    void Update(float dt)
    {
        float moveX = Input.GetAxis("Horizontal");
        transform.Translate(moveX * speed * dt, 0f, 0f);

        if (Input.GetKeyDown("Space") || Input.GetKeyDown("KeyW"))
        {
            rigidbody.AddForce(0f, jumpPower, 0f);
        }
    }
}`;

export function createDefaultScripts(dimension: DimensionMode): ScriptAsset[] {
  if (dimension === '2D') {
    return [
      {
        id: 'script_player_2d',
        name: 'Platformer2DController.cs',
        language: 'csharp',
        code: DEFAULT_2D_PLAYER_SCRIPT,
      },
      {
        id: 'script_orb_js',
        name: 'CollectibleSpin.js',
        language: 'javascript',
        code: DEFAULT_JS_ROTATOR_SCRIPT,
      },
    ];
  }
  return [
    {
      id: 'script_player_cs',
      name: 'PlayerController.cs',
      language: 'csharp',
      code: DEFAULT_CSHARP_PLAYER_SCRIPT,
    },
    {
      id: 'script_orb_js',
      name: 'CollectibleSpin.js',
      language: 'javascript',
      code: DEFAULT_JS_ROTATOR_SCRIPT,
    },
  ];
}

function createTerrainDeltas(segments: number): number[] {
  return new Array((segments + 1) * (segments + 1)).fill(0);
}

export function createTemplateObjects(
  template: ProjectTemplateId,
  dimension: DimensionMode
): { objects: GameObject[]; environment: EnvironmentSettings } {
  const baseEnv: EnvironmentSettings = {
    skyPreset: 'day',
    sunElevation: 48,
    sunAzimuth: 138,
    fogEnabled: false,
    fogDensity: 0.001,
    fogColor: '#d8e9f8',
    ambientIntensity: 0.98,
    exposure: 1.08,
    shadowsEnabled: true,
    gridVisible: true,
  };

  if (template === 'empty') {
    return {
      environment: baseEnv,
      objects: [
        {
          id: 'obj_main_cam',
          name: 'Main Camera',
          parentId: null,
          active: true,
          tag: 'MainCamera',
          transform: {
            position: { x: 0, y: dimension === '2D' ? 0 : 5, z: 12 },
            rotation: { x: dimension === '2D' ? 0 : -15, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          camera: {
            projection: dimension === '2D' ? 'orthographic' : 'perspective',
            fov: 55,
            orthoSize: 8,
            near: 0.1,
            far: 400,
            isMain: true,
          },
        },
        {
          id: 'obj_sun',
          name: 'Directional Sun',
          parentId: null,
          active: true,
          tag: 'Light',
          transform: {
            position: { x: 14, y: 22, z: 12 },
            rotation: { x: -45, y: 35, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          light: {
            kind: 'directional',
            color: '#fff6e5',
            intensity: 2.4,
            distance: 0,
            angle: 45,
            castShadow: true,
          },
        },
        {
          id: 'obj_floor',
          name: 'Ground Plane',
          parentId: null,
          active: true,
          tag: 'Ground',
          transform: {
            position: { x: 0, y: -0.25, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 24, y: 0.5, z: 24 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_light_gray_floor',
            castShadow: false,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'static',
            mass: 0,
            useGravity: false,
            drag: 0,
            bounciness: 0.2,
          },
          collider: {
            shape: 'box',
            size: { x: 24, y: 0.5, z: 24 },
            radius: 0.5,
            isTrigger: false,
          },
        },
        {
          id: 'obj_example_cube',
          name: 'Cubo Exemplo',
          parentId: null,
          active: true,
          tag: 'Prop',
          transform: {
            position: { x: 0, y: 0.75, z: 0 },
            rotation: { x: 0, y: 25, z: 0 },
            scale: { x: 1.5, y: 1.5, z: 1.5 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_arctic_white',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            enabled: true,
            bodyType: 'dynamic',
            mass: 1,
            useGravity: true,
            drag: 0.08,
            bounciness: 0.15,
          },
          collider: {
            shape: 'box',
            size: { x: 1.5, y: 1.5, z: 1.5 },
            radius: 0.75,
            isTrigger: false,
            friction: 0.5,
            layer: 0,
            collisionMask: 255,
          },
        },
      ],
    };
  }

  if (template === 'game_2d' || dimension === '2D') {
    return {
      environment: {
        ...baseEnv,
        skyPreset: 'studio',
        fogEnabled: false,
        gridVisible: true,
      },
      objects: [
        {
          id: 'obj_cam_2d',
          name: '2D Ortho Camera',
          parentId: null,
          active: true,
          tag: 'MainCamera',
          transform: {
            position: { x: 0, y: 1.5, z: 20 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          camera: {
            projection: 'orthographic',
            fov: 50,
            orthoSize: 8,
            near: 0.1,
            far: 200,
            isMain: true,
          },
        },
        {
          id: 'obj_sun_2d',
          name: 'Key Light',
          parentId: null,
          active: true,
          tag: 'Light',
          transform: {
            position: { x: 5, y: 12, z: 15 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          light: {
            kind: 'directional',
            color: '#ffffff',
            intensity: 2.0,
            distance: 0,
            angle: 45,
            castShadow: true,
          },
        },
        {
          id: 'obj_player_2d',
          name: 'Hero Runner 2D',
          parentId: null,
          active: true,
          tag: 'Player',
          transform: {
            position: { x: -4, y: 2.5, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          mesh: {
            geometry: 'composite_character',
            materialId: 'mat_arctic_white',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'dynamic',
            mass: 1,
            useGravity: true,
            drag: 0.15,
            bounciness: 0.1,
          },
          collider: {
            shape: 'box',
            size: { x: 0.9, y: 1.8, z: 0.9 },
            radius: 0.5,
            isTrigger: false,
          },
          script: {
            scriptId: 'script_player_2d',
            enabled: true,
          },
        },
        {
          id: 'obj_ground_2d',
          name: 'Platform Base',
          parentId: null,
          active: true,
          tag: 'Ground',
          transform: {
            position: { x: 0, y: -2, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 24, y: 1.2, z: 2 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_obsidian_metal',
            castShadow: false,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'static',
            mass: 0,
            useGravity: false,
            drag: 0,
            bounciness: 0.1,
          },
          collider: {
            shape: 'box',
            size: { x: 24, y: 1.2, z: 2 },
            radius: 0.5,
            isTrigger: false,
          },
        },
        {
          id: 'obj_step_2d',
          name: 'Floating Ledge',
          parentId: null,
          active: true,
          tag: 'Ground',
          transform: {
            position: { x: 2.5, y: 0.8, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 5.5, y: 0.6, z: 2 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_arctic_white',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'static',
            mass: 0,
            useGravity: false,
            drag: 0,
            bounciness: 0.1,
          },
          collider: {
            shape: 'box',
            size: { x: 5.5, y: 0.6, z: 2 },
            radius: 0.5,
            isTrigger: false,
          },
          animator: {
            clip: 'patrol_x',
            speed: 1.2,
            amplitude: 2.2,
            playing: true,
            loop: true,
          },
        },
        {
          id: 'obj_crystal_2d',
          name: 'Energy Gem',
          parentId: null,
          active: true,
          tag: 'Collectible',
          transform: {
            position: { x: 3.5, y: 2.6, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          mesh: {
            geometry: 'composite_crystal',
            materialId: 'mat_amber_crystal',
            castShadow: true,
            receiveShadow: false,
          },
          collider: {
            shape: 'sphere',
            size: { x: 1, y: 1, z: 1 },
            radius: 0.8,
            isTrigger: true,
          },
          script: {
            scriptId: 'script_orb_js',
            enabled: true,
          },
        },
      ],
    };
  }

  if (template === 'physics_platformer') {
    return {
      environment: baseEnv,
      objects: [
        {
          id: 'obj_cam_plat',
          name: 'Main Camera',
          parentId: null,
          active: true,
          tag: 'MainCamera',
          transform: {
            position: { x: 0, y: 7, z: 16 },
            rotation: { x: -20, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          camera: {
            projection: 'perspective',
            fov: 55,
            orthoSize: 8,
            near: 0.1,
            far: 450,
            isMain: true,
          },
        },
        {
          id: 'obj_sun_plat',
          name: 'Sunset Key Light',
          parentId: null,
          active: true,
          tag: 'Light',
          transform: {
            position: { x: 22, y: 16, z: 12 },
            rotation: { x: -30, y: 45, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          light: {
            kind: 'directional',
            color: '#ffb478',
            intensity: 2.4,
            distance: 0,
            angle: 45,
            castShadow: true,
          },
        },
        {
          id: 'obj_arena_floor',
          name: 'Arena Deck',
          parentId: null,
          active: true,
          tag: 'Ground',
          transform: {
            position: { x: 0, y: -0.5, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 28, y: 1, z: 28 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_light_gray_floor',
            castShadow: false,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'static',
            mass: 0,
            useGravity: false,
            drag: 0,
            bounciness: 0.25,
          },
          collider: {
            shape: 'box',
            size: { x: 28, y: 1, z: 28 },
            radius: 0.5,
            isTrigger: false,
          },
        },
        {
          id: 'obj_player_plat',
          name: 'Player Bot',
          parentId: null,
          active: true,
          tag: 'Player',
          transform: {
            position: { x: 0, y: 2.5, z: 5 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
          mesh: {
            geometry: 'composite_character',
            materialId: 'mat_arctic_white',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'dynamic',
            mass: 1.2,
            useGravity: true,
            drag: 0.12,
            bounciness: 0.08,
          },
          collider: {
            shape: 'box',
            size: { x: 1, y: 1.8, z: 1 },
            radius: 0.6,
            isTrigger: false,
          },
          script: {
            scriptId: 'script_player_cs',
            enabled: true,
          },
        },
        {
          id: 'obj_crate_1',
          name: 'Physics Crate A',
          parentId: null,
          active: true,
          tag: 'Prop',
          transform: {
            position: { x: -3.2, y: 4.5, z: 0 },
            rotation: { x: 0, y: 18, z: 0 },
            scale: { x: 1.4, y: 1.4, z: 1.4 },
          },
          mesh: {
            geometry: 'composite_crate',
            materialId: 'mat_timber_crate',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'dynamic',
            mass: 1.5,
            useGravity: true,
            drag: 0.05,
            bounciness: 0.35,
          },
          collider: {
            shape: 'box',
            size: { x: 1.4, y: 1.4, z: 1.4 },
            radius: 0.7,
            isTrigger: false,
          },
        },
        {
          id: 'obj_bouncy_sphere',
          name: 'Kinetic Sphere',
          parentId: null,
          active: true,
          tag: 'Prop',
          transform: {
            position: { x: 3.5, y: 6.5, z: -1 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1.2, y: 1.2, z: 1.2 },
          },
          mesh: {
            geometry: 'sphere',
            materialId: 'mat_amber_crystal',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'dynamic',
            mass: 1.0,
            useGravity: true,
            drag: 0.02,
            bounciness: 0.75,
          },
          collider: {
            shape: 'sphere',
            size: { x: 1.2, y: 1.2, z: 1.2 },
            radius: 0.6,
            isTrigger: false,
          },
        },
        {
          id: 'obj_moving_bridge',
          name: 'Kinetic Bridge',
          parentId: null,
          active: true,
          tag: 'Ground',
          transform: {
            position: { x: 0, y: 1.6, z: -5 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 5, y: 0.5, z: 3 },
          },
          mesh: {
            geometry: 'box',
            materialId: 'mat_hologram',
            castShadow: true,
            receiveShadow: true,
          },
          rigidbody: {
            bodyType: 'kinematic',
            mass: 0,
            useGravity: false,
            drag: 0,
            bounciness: 0.2,
          },
          collider: {
            shape: 'box',
            size: { x: 5, y: 0.5, z: 3 },
            radius: 1,
            isTrigger: false,
          },
          animator: {
            clip: 'patrol_x',
            speed: 1.4,
            amplitude: 4.5,
            playing: true,
            loop: true,
          },
        },
      ],
    };
  }

  // Default: terrain_sandbox (Full showcase with Terrain, Water, Vegetation, Sky, Player, Collectibles)
  const segments = 48;
  return {
    environment: baseEnv,
    objects: [
      {
        id: 'obj_main_cam',
        name: 'Main Camera',
        parentId: null,
        active: true,
        tag: 'MainCamera',
        transform: {
          position: { x: 0, y: 8.5, z: 18 },
          rotation: { x: -20, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        camera: {
          projection: 'perspective',
          fov: 55,
          orthoSize: 8,
          near: 0.1,
          far: 600,
          isMain: true,
        },
      },
      {
        id: 'obj_sun_light',
        name: 'Atmospheric Sun',
        parentId: null,
        active: true,
        tag: 'Light',
        transform: {
          position: { x: 35, y: 45, z: 25 },
          rotation: { x: -42, y: 35, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        light: {
          kind: 'directional',
          color: '#fff4dc',
          intensity: 2.3,
          distance: 0,
          angle: 45,
          castShadow: true,
        },
      },
      {
        id: 'obj_terrain_main',
        name: 'Alpine Terrain',
        parentId: null,
        active: true,
        tag: 'Terrain',
        transform: {
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        terrain: {
          size: 90,
          segments,
          heightScale: 6.5,
          frequency: 0.045,
          seed: 42,
          heightDeltas: createTerrainDeltas(segments),
        },
      },
      {
        id: 'obj_water_lake',
        name: 'Ocean Water',
        parentId: null,
        active: true,
        tag: 'Water',
        transform: {
          position: { x: 0, y: -0.45, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        water: {
          size: 110,
          waveSpeed: 1.4,
          waveHeight: 0.18,
          deepColor: '#0c2d48',
          shallowColor: '#1e6b8c',
          opacity: 0.84,
        },
      },
      {
        id: 'obj_vegetation_forest',
        name: 'Conifer Forest',
        parentId: null,
        active: true,
        tag: 'Vegetation',
        transform: {
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        vegetation: {
          count: 85,
          spread: 76,
          minScale: 0.75,
          maxScale: 1.45,
          windStrength: 0.35,
          seed: 108,
        },
      },
      {
        id: 'obj_player_hero',
        name: 'Explorer Bot',
        parentId: null,
        active: true,
        tag: 'Player',
        transform: {
          position: { x: 0, y: 5.5, z: 4 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        mesh: {
          geometry: 'composite_character',
          materialId: 'mat_arctic_white',
          castShadow: true,
          receiveShadow: true,
        },
        rigidbody: {
          bodyType: 'dynamic',
          mass: 1.0,
          useGravity: true,
          drag: 0.12,
          bounciness: 0.08,
        },
        collider: {
          shape: 'box',
          size: { x: 0.9, y: 1.8, z: 0.9 },
          radius: 0.55,
          isTrigger: false,
        },
        script: {
          scriptId: 'script_player_cs',
          enabled: true,
        },
      },
      {
        id: 'obj_crate_prop',
        name: 'Supply Crate',
        parentId: null,
        active: true,
        tag: 'Prop',
        transform: {
          position: { x: -3.5, y: 4.5, z: 1.5 },
          rotation: { x: 0, y: 24, z: 0 },
          scale: { x: 1.2, y: 1.2, z: 1.2 },
        },
        mesh: {
          geometry: 'composite_crate',
          materialId: 'mat_timber_crate',
          castShadow: true,
          receiveShadow: true,
        },
        rigidbody: {
          bodyType: 'dynamic',
          mass: 1.2,
          useGravity: true,
          drag: 0.08,
          bounciness: 0.25,
        },
        collider: {
          shape: 'box',
          size: { x: 1.2, y: 1.2, z: 1.2 },
          radius: 0.65,
          isTrigger: false,
        },
      },
      {
        id: 'obj_crystal_1',
        name: 'Beacon Crystal',
        parentId: null,
        active: true,
        tag: 'Collectible',
        transform: {
          position: { x: 4.2, y: 3.4, z: -2.5 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        mesh: {
          geometry: 'composite_crystal',
          materialId: 'mat_amber_crystal',
          castShadow: true,
          receiveShadow: false,
        },
        collider: {
          shape: 'sphere',
          size: { x: 1, y: 1, z: 1 },
          radius: 0.9,
          isTrigger: true,
        },
        animator: {
          clip: 'spin',
          speed: 1.5,
          amplitude: 0.4,
          playing: true,
          loop: true,
        },
        script: {
          scriptId: 'script_orb_js',
          enabled: true,
        },
      },
      {
        id: 'obj_point_beacon',
        name: 'Crystal Glow Light',
        parentId: 'obj_crystal_1',
        active: true,
        tag: 'Light',
        transform: {
          position: { x: 0, y: 0.6, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
        light: {
          kind: 'point',
          color: '#f59e0b',
          intensity: 3.5,
          distance: 14,
          angle: 45,
          castShadow: false,
        },
      },
    ],
  };
}

export function createDefaultProjectSettings(
  overrides?: Partial<ProjectSettings>
): ProjectSettings {
  return {
    companyName: 'Estúdio Independente',
    version: '1.0.0',
    localPath: 'PixelProjects',
    autoSave: true,
    defaultScriptLanguage: 'csharp',
    renderMethod: 'forward_plus',
    targetResolution: '1080p',
    targetFps: 60,
    antialias: true,
    pixelRatio: 1.5,
    shadowMapSize: 1024,
    toneMapping: 'agx',
    ssaoEnabled: true,
    ssaoIntensity: 0.7,
    bloomEnabled: false,
    bloomIntensity: 0.22,
    bloomThreshold: 1.35,
    gravity: { x: 0, y: -19.6, z: 0 },
    fixedTimeStep: 0.0167,
    timeScale: 1,
    physicsSubsteps: 1,
    input: {
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      moveForward: 'KeyW',
      moveBackward: 'KeyS',
      jump: 'Space',
      sprint: 'ShiftLeft',
      interact: 'KeyE',
    },
    showHudInBuild: true,
    fullscreenOnStart: false,
    ...overrides,
  };
}

export function buildNewProject(params: {
  name: string;
  description: string;
  dimension: DimensionMode;
  template: ProjectTemplateId;
  localPath?: string;
  settings?: Partial<ProjectSettings>;
}): ProjectData {
  const now = new Date().toISOString();
  const { objects, environment } = createTemplateObjects(
    params.template,
    params.dimension
  );
  const sceneId = `scene_${Math.random().toString(36).slice(2, 9)}`;
  const projName = params.name.trim() || 'Meu Jogo';
  const defaultLoc = params.localPath?.trim() || `PixelProjects/${projName.replace(/\s+/g, '_')}`;
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: projName,
    description:
      params.description.trim() ||
      (params.dimension === '3D'
        ? 'Projeto 3D criado na Pixel Engine.'
        : 'Projeto 2D criado na Pixel Engine.'),
    dimension: params.dimension,
    template: params.template,
    createdAt: now,
    updatedAt: now,
    activeSceneId: sceneId,
    scenes: [
      {
        id: sceneId,
        name: 'MainScene',
        objects,
        environment,
        resourcePath: 'res://scenes/MainScene.tscn.json',
      },
    ],
    materials: createDefaultMaterials(),
    scripts: createDefaultScripts(params.dimension),
    blueprints: [createDefaultBlueprintAsset('BP_ActorBehavior')],
    animations: createDefaultHumanoidClips(),
    models: [],
    textures: [],
    settings: createDefaultProjectSettings({
      localPath: defaultLoc,
      ...params.settings,
    }),
  };
}

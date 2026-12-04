import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Check,
  Code2,
  Copy,
  Image as ImageIcon,
  Layers,
  Palette,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { PixelTabBar } from './PixelTabBar';
import { PixelSelect } from './PixelSelect';
import {
  MaterialAsset,
  ShaderPreset,
  TextureAsset,
} from '../types/engine';
import {
  AnimatedShaderHandle,
  buildThreeMaterial,
} from '../engine/threeBuilders';
import { getOrLoadTextureAsset } from '../engine/modelLoader';
import {
  ESSENTIAL_MATERIAL_PRESETS,
  getShaderPresetSources,
} from '../engine/templates';
import {
  createEssentialTexturesPack,
  ESSENTIAL_TEXTURE_PRESETS,
  generateProceduralTextureAsset,
} from '../engine/proceduralTextures';
import { bakeStudioEnvironmentProbe } from '../engine/renderServer';

interface MaterialShaderStudioProps {
  materials: MaterialAsset[];
  textures: TextureAsset[];
  activeMaterialId: string;
  selectedObjectHasMesh: boolean;
  compact?: boolean;
  onSelectMaterial: (id: string) => void;
  onCreateMaterial: (preset?: Omit<MaterialAsset, 'id'>) => void;
  onUpdateMaterial: (updated: MaterialAsset) => void;
  onDeleteMaterial: (id: string) => void;
  onApplyMaterialToSelected: (id: string) => void;
  onAddEssentialTextures: (textures: TextureAsset[]) => void;
  onImportTextureFiles: (files: FileList) => void;
}

type StudioSection = 'pbr' | 'textures' | 'shader';
type PreviewMeshKind = 'sphere' | 'cube' | 'torus';

function validateGlslPair(
  vertexShader: string,
  fragmentShader: string
): string | null {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return null;

    const vsHeader = `precision mediump float;\nattribute vec3 position;\nattribute vec3 normal;\nattribute vec2 uv;\nuniform mat4 modelMatrix;\nuniform mat4 modelViewMatrix;\nuniform mat4 projectionMatrix;\nuniform mat4 viewMatrix;\nuniform mat3 normalMatrix;\nuniform vec3 cameraPosition;\n`;
    const fsHeader = `precision mediump float;\nuniform vec3 cameraPosition;\n`;

    const compile = (type: number, source: string, label: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      const ok = gl.getShaderParameter(sh, gl.COMPILE_STATUS);
      const log = gl.getShaderInfoLog(sh) || '';
      gl.deleteShader(sh);
      if (!ok) return `${label}: ${log.trim()}`;
      return null;
    };

    const vsErr = compile(gl.VERTEX_SHADER, vsHeader + vertexShader, 'Vertex');
    if (vsErr) return vsErr;
    const fsErr = compile(gl.FRAGMENT_SHADER, fsHeader + fragmentShader, 'Fragment');
    return fsErr;
  } catch {
    return null;
  }
}

export const MaterialShaderStudio: React.FC<MaterialShaderStudioProps> = ({
  materials,
  textures,
  activeMaterialId,
  selectedObjectHasMesh,
  compact = false,
  onSelectMaterial,
  onCreateMaterial,
  onUpdateMaterial,
  onDeleteMaterial,
  onApplyMaterialToSelected,
  onAddEssentialTextures,
  onImportTextureFiles,
}) => {
  const [section, setSection] = useState<StudioSection>('pbr');
  const [previewShape, setPreviewShape] = useState<PreviewMeshKind>('sphere');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [shaderError, setShaderError] = useState<string | null>(null);
  const [shaderOkMsg, setShaderOkMsg] = useState<string | null>(null);
  const [texVersion, setTexVersion] = useState(0);

  const previewMountRef = useRef<HTMLDivElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);

  const currentMaterial = useMemo(
    () => materials.find((m) => m.id === activeMaterialId) || materials[0] || null,
    [materials, activeMaterialId]
  );

  // Live 3D Three.js Material/Shader Preview
  useEffect(() => {
    const mount = previewMountRef.current;
    if (!mount || !currentMaterial) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      return;
    }

    const width = Math.max(1, mount.clientWidth);
    const height = Math.max(1, mount.clientHeight);
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090b10');
    const envTex = bakeStudioEnvironmentProbe(renderer, 0.9);
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.45, 3.1);
    camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.95);
    const keyLight = new THREE.DirectionalLight('#fff8eb', 2.4);
    keyLight.position.set(3, 4, 3);
    const rimLight = new THREE.DirectionalLight('#93c5fd', 0.85);
    rimLight.position.set(-3, 2, -2);
    scene.add(hemi, keyLight, rimLight);

    const animHandles: AnimatedShaderHandle[] = [];
    const resolveTex = (id?: string) => {
      if (!id) return null;
      const found = textures.find((t) => t.id === id);
      if (!found) return null;
      return getOrLoadTextureAsset(
        found,
        currentMaterial.uvRepeat?.x ?? 1,
        () => setTexVersion((v) => v + 1)
      );
    };

    const threeMat = buildThreeMaterial(currentMaterial, animHandles, {
      resolveTexture: resolveTex,
      doubleSided: currentMaterial.doubleSided,
      wireframe: currentMaterial.wireframe,
    });

    const geo =
      previewShape === 'cube'
        ? new THREE.BoxGeometry(1.35, 1.35, 1.35, 24, 24, 24)
        : previewShape === 'torus'
        ? new THREE.TorusKnotGeometry(0.62, 0.22, 110, 28)
        : new THREE.SphereGeometry(0.92, 48, 36);

    const mesh = new THREE.Mesh(geo, threeMat);
    scene.add(mesh);

    const grid = new THREE.GridHelper(6, 12, '#334155', '#1e293b');
    grid.position.y = -1.15;
    scene.add(grid);

    const resizeObserver = new ResizeObserver(() => {
      if (!mount) return;
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(mount);

    let rafId = 0;
    const start = performance.now();
    const renderLoop = () => {
      const elapsed = (performance.now() - start) / 1000;
      mesh.rotation.y = elapsed * 0.55;
      mesh.rotation.x = Math.sin(elapsed * 0.4) * 0.14;
      for (const h of animHandles) h.update(elapsed);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(renderLoop);
    };
    renderLoop();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      geo.dispose();
      threeMat.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [currentMaterial, previewShape, textures, texVersion]);

  const updateCurrent = (patch: Partial<MaterialAsset>) => {
    if (!currentMaterial) return;
    onUpdateMaterial({ ...currentMaterial, ...patch });
  };

  const updateShaderParam = (key: string, value: number | string) => {
    if (!currentMaterial) return;
    onUpdateMaterial({
      ...currentMaterial,
      shaderParams: {
        ...(currentMaterial.shaderParams || {}),
        [key]: value,
      },
    });
  };

  const handleLoadEssentialPack = () => {
    onAddEssentialTextures(createEssentialTexturesPack());
  };

  const handleValidateAndApplyGlsl = () => {
    if (!currentMaterial) return;
    const err = validateGlslPair(
      currentMaterial.vertexShader,
      currentMaterial.fragmentShader
    );
    if (err) {
      setShaderError(err);
      setShaderOkMsg(null);
    } else {
      setShaderError(null);
      setShaderOkMsg('Shader GLSL validado e compilado na GPU.');
      updateCurrent({ shaderPreset: 'custom' });
      window.setTimeout(() => setShaderOkMsg(null), 2600);
    }
  };

  const handleConvertPresetToCustomGlsl = () => {
    if (!currentMaterial) return;
    const src = getShaderPresetSources(currentMaterial.shaderPreset);
    onUpdateMaterial({
      ...currentMaterial,
      shaderPreset: 'custom',
      vertexShader: src.vertexShader,
      fragmentShader: src.fragmentShader,
    });
    setShaderError(null);
    setShaderOkMsg('Preset convertido em código GLSL editável.');
    window.setTimeout(() => setShaderOkMsg(null), 2400);
  };

  return (
    <div
      className={`w-full h-full flex ${
        compact ? 'flex-col' : 'flex-row'
      } overflow-hidden bg-[#060608] text-zinc-100 select-none`}
    >
      <input
        ref={textureInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onImportTextureFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Material List Rail (left on PC, horizontal strip on mobile) */}
      <div
        className={`${
          compact
            ? 'w-full border-b border-white/10 p-2 flex flex-col gap-2 shrink-0'
            : 'w-56 border-r border-white/10 bg-[#09090C] flex flex-col shrink-0'
        }`}
      >
        <div
          className={`${
            compact ? 'flex items-center gap-1.5 flex-wrap' : 'p-2 border-b border-white/10 flex flex-col gap-1.5'
          }`}
        >
          <button
            type="button"
            onClick={() => onCreateMaterial()}
            className="flex-1 h-8 px-2.5 rounded bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Material
          </button>
          <button
            type="button"
            onClick={() => setLibraryOpen((v) => !v)}
            className={`h-8 px-2.5 rounded border text-xs inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              libraryOpen
                ? 'bg-white/15 border-white text-white font-semibold'
                : 'bg-[#121218] border-white/15 text-zinc-200 hover:border-white/35'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Presets PBR
          </button>
        </div>

        {libraryOpen && (
          <div className="p-2 border-b border-white/10 bg-[#0D0D12] max-h-48 overflow-y-auto grid grid-cols-1 gap-1">
            {ESSENTIAL_MATERIAL_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  onCreateMaterial(preset);
                  setLibraryOpen(false);
                }}
                className="w-full px-2 py-1.5 rounded bg-[#14141B] hover:bg-white hover:text-[#070709] text-left text-[11px] flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2 truncate">
                  <span
                    className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span className="truncate font-medium">{preset.name}</span>
                </span>
                <span className="text-[9px] opacity-70 uppercase">
                  {preset.shaderPreset}
                </span>
              </button>
            ))}
          </div>
        )}

        <div
          className={
            compact
              ? 'flex items-center gap-1.5 overflow-x-auto pb-0.5'
              : 'flex-1 overflow-y-auto py-1'
          }
        >
          {materials.map((m) => {
            const active = currentMaterial?.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMaterial(m.id)}
                className={`${
                  compact
                    ? 'px-2.5 py-1.5 rounded-md border shrink-0'
                    : 'w-full px-3 py-2 text-left'
                } text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  active
                    ? 'bg-white text-[#070709] font-semibold border-white'
                    : 'text-zinc-300 hover:bg-white/6 border-white/10'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full border border-black/30 shrink-0"
                    style={{ backgroundColor: m.color }}
                  />
                  <span className="truncate">{m.name}</span>
                </span>
                {!compact && (
                  <span className="text-[9px] font-mono-tabular opacity-65 uppercase shrink-0">
                    {m.shaderPreset}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Editor Area: Live Preview + Inspector Tabs */}
      {currentMaterial ? (
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* Top Bar: Preview + Identity + Apply Button */}
          <div className="p-3 border-b border-white/10 bg-[#09090D] flex flex-wrap items-center gap-3 shrink-0">
            {/* Live Three.js WebGL Sphere/Cube/Torus Preview */}
            <div className="relative w-28 h-24 rounded-lg overflow-hidden border border-white/15 bg-[#050507] shrink-0">
              <div ref={previewMountRef} className="w-full h-full" />
              <div className="absolute bottom-1 right-1 flex items-center gap-0.5 bg-black/75 rounded p-0.5 border border-white/10">
                {(['sphere', 'cube', 'torus'] as PreviewMeshKind[]).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setPreviewShape(sh)}
                    className={`px-1 py-0.5 rounded text-[9px] cursor-pointer ${
                      previewShape === sh
                        ? 'bg-white text-[#070709] font-bold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {sh === 'sphere' ? 'Esf' : sh === 'cube' ? 'Cub' : 'Tor'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-w-[200px] flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-zinc-400 block mb-0.5">
                    Nome do Material
                  </span>
                  <input
                    type="text"
                    value={currentMaterial.name}
                    onChange={(e) => updateCurrent({ name: e.target.value })}
                    className="w-full h-8 px-2.5 rounded bg-[#050507] border border-white/15 text-xs text-white focus:outline-none focus:border-white/40"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-zinc-400 block mb-0.5">
                    Pipeline / Shader
                  </span>
                  <PixelSelect
                    value={currentMaterial.shaderPreset}
                    onChange={(val) => {
                      const nextPreset = val as ShaderPreset;
                      const src = getShaderPresetSources(nextPreset);
                      updateCurrent({
                        shaderPreset: nextPreset,
                        ...(nextPreset !== 'standard' && nextPreset !== 'toon'
                          ? {
                              vertexShader:
                                currentMaterial.shaderPreset === 'custom'
                                  ? currentMaterial.vertexShader
                                  : src.vertexShader,
                              fragmentShader:
                                currentMaterial.shaderPreset === 'custom'
                                  ? currentMaterial.fragmentShader
                                  : src.fragmentShader,
                            }
                          : {}),
                      });
                    }}
                    options={[
                      { value: 'standard', label: 'PBR Physical Standard' },
                      { value: 'toon', label: 'Cel-Shaded Toon' },
                      { value: 'fresnel', label: 'Fresnel Energy (Editável)' },
                      { value: 'hologram', label: 'Hologram Scanlines (Editável)' },
                      { value: 'lava', label: 'Magma / Lava (Editável)' },
                      { value: 'dissolve', label: 'Dissolve FX (Editável)' },
                      { value: 'custom', label: 'GLSL Custom Shader' },
                    ]}
                    className="w-full h-8 px-2 rounded"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <PixelTabBar
                  variant="compact"
                  items={[
                    { id: 'pbr', label: 'PBR', icon: Palette },
                    { id: 'textures', label: 'Mapas & Texturas', icon: ImageIcon },
                    { id: 'shader', label: 'Shader GLSL', icon: Code2 },
                  ]}
                  activeId={section}
                  onSelect={(id) => setSection(id)}
                />

                <div className="flex items-center gap-1.5">
                  {selectedObjectHasMesh && (
                    <button
                      type="button"
                      onClick={() => onApplyMaterialToSelected(currentMaterial.id)}
                      className="h-7 px-2.5 rounded bg-white text-[#070709] text-[11px] font-semibold hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Aplicar no Selecionado
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const { id: _ignored, ...rest } = currentMaterial;
                      onCreateMaterial({
                        ...rest,
                        name: `${currentMaterial.name} Cópia`,
                      });
                    }}
                    title="Duplicar material"
                    className="h-7 px-2 rounded bg-[#14141B] border border-white/15 text-zinc-200 hover:text-white cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  {materials.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteMaterial(currentMaterial.id)}
                      title="Excluir material"
                      className="h-7 px-2 rounded bg-[#14141B] border border-white/15 text-zinc-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4 text-xs">
            {section === 'pbr' && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-[#0B0B10] border border-white/10">
                  <div>
                    <span className="text-[11px] text-zinc-400 block mb-1">
                      Albedo (Cor Base)
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={currentMaterial.color}
                        onChange={(e) => updateCurrent({ color: e.target.value })}
                        className="w-9 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                      <span className="font-mono-tabular text-[11px] text-zinc-200">
                        {currentMaterial.color}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] text-zinc-400 block mb-1">
                      Emissive (Brilho)
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={currentMaterial.emissive || '#000000'}
                        onChange={(e) => updateCurrent({ emissive: e.target.value })}
                        className="w-9 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                      <span className="font-mono-tabular text-[11px] text-zinc-200">
                        {currentMaterial.emissive}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col justify-center gap-1.5">
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(currentMaterial.doubleSided)}
                        onChange={(e) =>
                          updateCurrent({ doubleSided: e.target.checked })
                        }
                        className="accent-white"
                      />
                      Dupla Face
                    </label>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={currentMaterial.wireframe}
                        onChange={(e) =>
                          updateCurrent({ wireframe: e.target.checked })
                        }
                        className="accent-white"
                      />
                      Wireframe
                    </label>
                  </div>
                </div>

                {/* Core PBR Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {(
                    [
                      {
                        label: 'Roughness (Rugosidade)',
                        key: 'roughness',
                        min: 0,
                        max: 1,
                        step: 0.02,
                        val: currentMaterial.roughness,
                      },
                      {
                        label: 'Metalness (Metalicidade)',
                        key: 'metalness',
                        min: 0,
                        max: 1,
                        step: 0.02,
                        val: currentMaterial.metalness,
                      },
                      {
                        label: 'Emissive Intensity',
                        key: 'emissiveIntensity',
                        min: 0,
                        max: 4,
                        step: 0.05,
                        val: currentMaterial.emissiveIntensity,
                      },
                      {
                        label: 'Opacidade (Alpha)',
                        key: 'opacity',
                        min: 0.05,
                        max: 1,
                        step: 0.02,
                        val: currentMaterial.opacity,
                      },
                      {
                        label: 'Clearcoat (Verniz)',
                        key: 'clearcoat',
                        min: 0,
                        max: 1,
                        step: 0.05,
                        val: currentMaterial.clearcoat,
                      },
                      {
                        label: 'Transmissão (Vidro / Água)',
                        key: 'transmission',
                        min: 0,
                        max: 1,
                        step: 0.02,
                        val: currentMaterial.transmission ?? 0,
                      },
                      {
                        label: 'Sheen (Tecido / Veludo)',
                        key: 'sheen',
                        min: 0,
                        max: 1,
                        step: 0.05,
                        val: currentMaterial.sheen ?? 0,
                      },
                      {
                        label: 'Iridescence (Prisma)',
                        key: 'iridescence',
                        min: 0,
                        max: 1,
                        step: 0.05,
                        val: currentMaterial.iridescence ?? 0,
                      },
                      {
                        label: 'IOR (Refração)',
                        key: 'ior',
                        min: 1.0,
                        max: 2.4,
                        step: 0.02,
                        val: currentMaterial.ior ?? 1.5,
                      },
                      {
                        label: 'Reflexo IBL (EnvMap)',
                        key: 'envMapIntensity',
                        min: 0,
                        max: 3,
                        step: 0.05,
                        val: currentMaterial.envMapIntensity ?? 1.15,
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="p-2.5 rounded-lg bg-[#0B0B10] border border-white/10"
                    >
                      <div className="flex justify-between text-zinc-300 mb-1.5">
                        <span>{item.label}</span>
                        <span className="font-mono-tabular text-white">
                          {item.val.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={item.step}
                        value={item.val}
                        onChange={(e) =>
                          updateCurrent({ [item.key]: Number(e.target.value) })
                        }
                        className="w-full accent-white"
                      />
                    </div>
                  ))}
                </div>
              </>
            )}

            {section === 'textures' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[#0B0B10] border border-white/10">
                  <div>
                    <div className="font-semibold text-white">
                      Texturas Essenciais & Importação
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Adicione mapas PBR (Albedo, Normal, Roughness, Metalness, AO, Emissive).
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadEssentialPack}
                      className="h-8 px-3 rounded bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Carregar Pacote Essencial (7)
                    </button>
                    <button
                      type="button"
                      onClick={() => textureInputRef.current?.click()}
                      className="h-8 px-3 rounded bg-[#15151C] border border-white/15 text-xs text-white hover:border-white/40 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Importar Imagem
                    </button>
                  </div>
                </div>

                {/* PBR Texture Channel Slots */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      { key: 'mapTextureId', label: 'Albedo / Diffuse Map' },
                      { key: 'normalMapTextureId', label: 'Normal Map (Relevo)' },
                      { key: 'roughnessMapTextureId', label: 'Roughness Map' },
                      { key: 'metalnessMapTextureId', label: 'Metalness Map' },
                      { key: 'aoMapTextureId', label: 'Ambient Occlusion (AO)' },
                      { key: 'emissiveMapTextureId', label: 'Emissive Map' },
                    ] as const
                  ).map((slot) => {
                    const currentVal = currentMaterial[slot.key] || '';
                    return (
                      <div
                        key={slot.key}
                        className="p-2.5 rounded-lg bg-[#0B0B10] border border-white/10 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-300 font-medium">
                            {slot.label}
                          </span>
                          {currentVal && (
                            <button
                              type="button"
                              onClick={() => updateCurrent({ [slot.key]: undefined })}
                              className="text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                        <PixelSelect
                          value={currentVal}
                          onChange={(val) =>
                            updateCurrent({
                              [slot.key]: val || undefined,
                            })
                          }
                          options={[
                            { value: '', label: 'Nenhum mapa' },
                            ...textures.map((t) => ({
                              value: t.id,
                              label: t.name,
                            })),
                          ]}
                          className="w-full h-8 px-2 rounded"
                        />
                      </div>
                    );
                  })}
                </div>

                {currentMaterial.normalMapTextureId && (
                  <div className="p-3 rounded-lg bg-[#0B0B10] border border-white/10">
                    <div className="flex justify-between text-zinc-300 mb-1">
                      <span>Força do Normal Map</span>
                      <span className="font-mono-tabular">
                        {(currentMaterial.normalScale ?? 1).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      value={currentMaterial.normalScale ?? 1}
                      onChange={(e) =>
                        updateCurrent({ normalScale: Number(e.target.value) })
                      }
                      className="w-full accent-white"
                    />
                  </div>
                )}

                {/* Quick Procedural Texture Palette */}
                <div>
                  <div className="text-[11px] font-semibold text-zinc-300 mb-2">
                    Gerar e Aplicar Textura Procedural no Albedo:
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ESSENTIAL_TEXTURE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          const tex = generateProceduralTextureAsset(preset, 256);
                          onAddEssentialTextures([tex]);
                          updateCurrent(
                            preset.category === 'Normal Map'
                              ? { normalMapTextureId: tex.id }
                              : { mapTextureId: tex.id }
                          );
                        }}
                        className="p-2 rounded-lg bg-[#0B0B10] border border-white/10 hover:border-white/40 text-left cursor-pointer"
                      >
                        <div className="text-[11px] font-medium text-white truncate">
                          {preset.name}
                        </div>
                        <div className="text-[10px] text-zinc-400 mt-0.5">
                          {preset.category}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === 'shader' && (
              <div className="space-y-3">
                {/* Live Editable Shader Uniform Parameters */}
                <div className="p-3 rounded-lg bg-[#0B0B10] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Uniforms do Shader ({currentMaterial.shaderPreset})
                    </span>
                    {currentMaterial.shaderPreset !== 'custom' && (
                      <button
                        type="button"
                        onClick={handleConvertPresetToCustomGlsl}
                        className="h-7 px-2.5 rounded bg-white/10 border border-white/20 text-[11px] text-white hover:bg-white hover:text-[#070709] cursor-pointer transition-colors"
                      >
                        Converter para GLSL Editável
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Velocidade (uSpeed)</span>
                        <span className="font-mono-tabular text-white">
                          {(currentMaterial.shaderParams?.speed ?? 1.2).toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={0.1}
                        value={currentMaterial.shaderParams?.speed ?? 1.2}
                        onChange={(e) =>
                          updateShaderParam('speed', Number(e.target.value))
                        }
                        className="w-full accent-white"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Escala (uScale)</span>
                        <span className="font-mono-tabular text-white">
                          {(currentMaterial.shaderParams?.scale ?? 1.0).toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={5}
                        step={0.1}
                        value={currentMaterial.shaderParams?.scale ?? 1.0}
                        onChange={(e) =>
                          updateShaderParam('scale', Number(e.target.value))
                        }
                        className="w-full accent-white"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Rim Power</span>
                        <span className="font-mono-tabular text-white">
                          {(currentMaterial.shaderParams?.rimPower ?? 2.2).toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={6}
                        step={0.1}
                        value={currentMaterial.shaderParams?.rimPower ?? 2.2}
                        onChange={(e) =>
                          updateShaderParam('rimPower', Number(e.target.value))
                        }
                        className="w-full accent-white"
                      />
                    </div>

                    <div>
                      <span className="block text-[11px] text-zinc-400 mb-1">
                        Cor Secundária
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={
                            currentMaterial.shaderParams?.secondaryColor ||
                            '#ffffff'
                          }
                          onChange={(e) =>
                            updateShaderParam('secondaryColor', e.target.value)
                          }
                          className="w-8 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                        <span className="font-mono-tabular text-[10px] text-zinc-300">
                          {currentMaterial.shaderParams?.secondaryColor ||
                            '#ffffff'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Editable Vertex & Fragment GLSL */}
                {shaderError && (
                  <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-500/40 text-[11px] font-mono-tabular text-red-200">
                    {shaderError}
                  </div>
                )}
                {shaderOkMsg && (
                  <div className="p-2.5 rounded-lg bg-white/10 border border-white/30 text-[11px] text-white">
                    {shaderOkMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-zinc-300">
                      Vertex Shader (GLSL)
                    </span>
                    <textarea
                      spellCheck={false}
                      value={currentMaterial.vertexShader}
                      onChange={(e) =>
                        updateCurrent({ vertexShader: e.target.value })
                      }
                      className="h-44 p-2.5 rounded-lg bg-[#050507] border border-white/15 font-mono-tabular text-[11px] text-zinc-100 leading-relaxed resize-y focus:outline-none focus:border-white/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-zinc-300">
                      Fragment Shader (GLSL)
                    </span>
                    <textarea
                      spellCheck={false}
                      value={currentMaterial.fragmentShader}
                      onChange={(e) =>
                        updateCurrent({ fragmentShader: e.target.value })
                      }
                      className="h-44 p-2.5 rounded-lg bg-[#050507] border border-white/15 font-mono-tabular text-[11px] text-zinc-100 leading-relaxed resize-y focus:outline-none focus:border-white/40"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    Uniforms: uTime, uColor, uSecondaryColor, uSpeed, uScale, uRimPower, uCutoff, uMap
                  </span>
                  <button
                    type="button"
                    onClick={handleValidateAndApplyGlsl}
                    className="h-8 px-4 rounded bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 cursor-pointer shrink-0"
                  >
                    Compilar & Aplicar GLSL
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
          Crie ou selecione um material para editar.
        </div>
      )}
    </div>
  );
};

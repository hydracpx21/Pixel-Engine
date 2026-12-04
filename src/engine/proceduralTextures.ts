import { TextureAsset } from '../types/engine';

export interface EssentialTexturePreset {
  id: string;
  name: string;
  category: 'Prototipagem' | 'Arquitetura' | 'Superfície' | 'Normal Map';
  generator: (ctx: CanvasRenderingContext2D, size: number) => void;
}

export const ESSENTIAL_TEXTURE_PRESETS: EssentialTexturePreset[] = [
  {
    id: 'tex_checker_uv',
    name: 'UV_Checker_Grid.png',
    category: 'Prototipagem',
    generator: (ctx, size) => {
      const cells = 8;
      const step = size / cells;
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          const even = (x + y) % 2 === 0;
          ctx.fillStyle = even ? '#d4d4d8' : '#27272a';
          ctx.fillRect(x * step, y * step, step, step);
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x * step, y * step, step, step);
        }
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
    },
  },
  {
    id: 'tex_urban_concrete',
    name: 'Concreto_PBR.png',
    category: 'Arquitetura',
    generator: (ctx, size) => {
      ctx.fillStyle = '#6b7280';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 4200; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const y = (Math.sin(i * 78.233) * 19341.231) % 1;
        const px = Math.abs(x) * size;
        const py = Math.abs(y) * size;
        const shade = i % 3 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
        ctx.fillStyle = shade;
        ctx.fillRect(px, py, (i % 4) + 1, (i % 3) + 1);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, size * 0.5);
      ctx.lineTo(size, size * 0.5);
      ctx.moveTo(size * 0.5, 0);
      ctx.lineTo(size * 0.5, size);
      ctx.stroke();
    },
  },
  {
    id: 'tex_brick_wall',
    name: 'Alvenaria_Tijolo.png',
    category: 'Arquitetura',
    generator: (ctx, size) => {
      ctx.fillStyle = '#3f3f46';
      ctx.fillRect(0, 0, size, size);
      const rows = 8;
      const cols = 4;
      const bh = size / rows;
      const bw = size / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const bx = c * bw + offset + 3;
          const by = r * bh + 3;
          const tone = 115 + ((r * 7 + c * 13) % 28);
          ctx.fillStyle = `rgb(${tone}, ${Math.round(tone * 0.48)}, ${Math.round(tone * 0.36)})`;
          ctx.fillRect(bx, by, bw - 6, bh - 6);
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(bx, by, bw - 6, 3);
        }
      }
    },
  },
  {
    id: 'tex_timber_planks',
    name: 'Madeira_Tabuas.png',
    category: 'Superfície',
    generator: (ctx, size) => {
      const planks = 4;
      const pw = size / planks;
      for (let p = 0; p < planks; p++) {
        const base = 110 + (p % 2) * 18;
        ctx.fillStyle = `rgb(${base + 22}, ${Math.round(base * 0.72)}, ${Math.round(base * 0.42)})`;
        ctx.fillRect(p * pw, 0, pw - 2, size);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect((p + 1) * pw - 2, 0, 2, size);
        for (let g = 0; g < 22; g++) {
          ctx.strokeStyle = g % 2 === 0 ? 'rgba(40,22,8,0.18)' : 'rgba(255,220,170,0.08)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const x = p * pw + (g / 22) * (pw - 4) + 2;
          ctx.moveTo(x, 0);
          ctx.bezierCurveTo(x + 4, size * 0.33, x - 4, size * 0.66, x, size);
          ctx.stroke();
        }
      }
    },
  },
  {
    id: 'tex_scifi_metal',
    name: 'Painel_Metal_SciFi.png',
    category: 'Superfície',
    generator: (ctx, size) => {
      ctx.fillStyle = '#27272a';
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = '#52525b';
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, size - 16, size - 16);
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, size - 48, size - 48);
      // Rivets
      ctx.fillStyle = '#a1a1aa';
      for (const rx of [16, size - 16]) {
        for (const ry of [16, size - 16]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Subtle diagonal warning/tech bevel
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(24, size * 0.5);
      ctx.lineTo(size - 24, size * 0.5);
      ctx.stroke();
    },
  },
  {
    id: 'tex_stylized_grass',
    name: 'Grama_Estilizada.png',
    category: 'Superfície',
    generator: (ctx, size) => {
      ctx.fillStyle = '#2f5e34';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 650; i++) {
        const px = Math.abs((Math.sin(i * 45.2) * 12345.6) % 1) * size;
        const py = Math.abs((Math.cos(i * 91.7) * 54321.1) % 1) * size;
        ctx.strokeStyle = i % 3 === 0 ? '#4d8c4a' : '#234927';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + ((i % 5) - 2), py - 9);
        ctx.stroke();
      }
    },
  },
  {
    id: 'tex_ripple_normal',
    name: 'Ondas_NormalMap.png',
    category: 'Normal Map',
    generator: (ctx, size) => {
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x / size) * Math.PI * 4;
          const v = (y / size) * Math.PI * 4;
          const dx = Math.cos(u) * Math.sin(v) * 0.5;
          const dy = Math.sin(u) * Math.cos(v) * 0.5;
          const nz = Math.sqrt(Math.max(0.01, 1 - dx * dx - dy * dy));
          const idx = (y * size + x) * 4;
          img.data[idx] = Math.round((dx * 0.5 + 0.5) * 255);
          img.data[idx + 1] = Math.round((dy * 0.5 + 0.5) * 255);
          img.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
          img.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
  },
];

export function generateProceduralTextureAsset(
  preset: EssentialTexturePreset,
  size = 256
): TextureAsset {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    preset.generator(ctx, size);
  }
  return {
    id: preset.id,
    name: preset.name,
    dataUrl: canvas.toDataURL('image/png'),
    width: size,
    height: size,
    filter: preset.id === 'tex_checker_uv' ? 'nearest' : 'linear',
    resourcePath: `res://textures/${preset.name}`,
  };
}

export function createEssentialTexturesPack(): TextureAsset[] {
  return ESSENTIAL_TEXTURE_PRESETS.map((p) => generateProceduralTextureAsset(p, 256));
}

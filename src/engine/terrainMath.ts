import { TerrainComponent } from '../types/engine';

function hash2D(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, seed: number): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < 4; i++) {
    value += amplitude * (valueNoise2D(x * frequency, z * frequency, seed + i * 19) * 2 - 1);
    frequency *= 2.02;
    amplitude *= 0.5;
  }
  return value;
}

export function sampleBaseTerrainHeight(
  terrain: TerrainComponent,
  worldX: number,
  worldZ: number
): number {
  // Keep a slightly flatter central valley near (0,0) for spawn safety
  const distFromCenter = Math.hypot(worldX, worldZ);
  const valleyMask = Math.min(1, Math.max(0.25, distFromCenter / 18));
  const n = fbm2D(worldX * terrain.frequency, worldZ * terrain.frequency, terrain.seed);
  // Add gentle rolling ridges
  const ridge = Math.abs(fbm2D(worldX * terrain.frequency * 0.5, worldZ * terrain.frequency * 0.5, terrain.seed + 71));
  return (n * 0.7 + ridge * 0.45) * terrain.heightScale * valleyMask;
}

export function sampleTerrainDelta(
  terrain: TerrainComponent,
  worldX: number,
  worldZ: number
): number {
  const { size, segments, heightDeltas } = terrain;
  if (!heightDeltas || heightDeltas.length < (segments + 1) * (segments + 1)) {
    return 0;
  }
  const half = size / 2;
  const u = ((worldX + half) / size) * segments;
  const v = ((worldZ + half) / size) * segments;

  if (u < 0 || u > segments || v < 0 || v > segments) return 0;

  const x0 = Math.floor(u);
  const z0 = Math.floor(v);
  const x1 = Math.min(segments, x0 + 1);
  const z1 = Math.min(segments, z0 + 1);
  const tx = u - x0;
  const tz = v - z0;

  const stride = segments + 1;
  const h00 = heightDeltas[z0 * stride + x0] ?? 0;
  const h10 = heightDeltas[z0 * stride + x1] ?? 0;
  const h01 = heightDeltas[z1 * stride + x0] ?? 0;
  const h11 = heightDeltas[z1 * stride + x1] ?? 0;

  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * tz;
}

export function sampleTerrainHeight(
  terrain: TerrainComponent,
  worldX: number,
  worldZ: number,
  offsetY = 0
): number {
  return (
    offsetY +
    sampleBaseTerrainHeight(terrain, worldX, worldZ) +
    sampleTerrainDelta(terrain, worldX, worldZ)
  );
}

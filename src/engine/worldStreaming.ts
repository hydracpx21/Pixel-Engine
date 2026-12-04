import * as THREE from 'three';
import { TerrainBrushMode, TerrainComponent, WorldPartitionConfig } from '../types/engine';
import { sampleBaseTerrainHeight, sampleTerrainHeight } from './terrainMath';

export interface ChunkStreamingStats {
  activeChunks: number;
  lod0: number;
  lod1: number;
  lod2: number;
  totalWorldSize: number;
  chunkSize: number;
}

interface ActiveChunkEntry {
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  deltaVersion: string;
  mesh: THREE.Mesh;
}

export function createDefaultWorldPartition(
  totalSize = 2048,
  chunkSize = 64
): WorldPartitionConfig {
  return {
    enabled: true,
    totalSize,
    chunkSize,
    segmentsPerChunk: 32,
    viewDistance: Math.min(900, Math.max(384, totalSize * 0.35)),
    lodDistances: [140, 320, 900],
    chunks: {},
  };
}

export function getChunkBoundsInfo(wp: WorldPartitionConfig) {
  const countPerSide = Math.max(1, Math.round(wp.totalSize / wp.chunkSize));
  const halfTotal = (countPerSide * wp.chunkSize) / 2;
  return { countPerSide, halfTotal };
}

export function getChunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function sampleWorldChunkDelta(
  wp: WorldPartitionConfig,
  worldX: number,
  worldZ: number
): number {
  const { countPerSide, halfTotal } = getChunkBoundsInfo(wp);
  const fx = (worldX + halfTotal) / wp.chunkSize;
  const fz = (worldZ + halfTotal) / wp.chunkSize;
  const cx = Math.floor(fx);
  const cz = Math.floor(fz);
  if (cx < 0 || cz < 0 || cx >= countPerSide || cz >= countPerSide) return 0;

  const key = getChunkKey(cx, cz);
  const deltas = wp.chunks[key];
  const segs = wp.segmentsPerChunk;
  if (!deltas || deltas.length < (segs + 1) * (segs + 1)) return 0;

  const u = (fx - cx) * segs;
  const v = (fz - cz) * segs;
  const x0 = Math.max(0, Math.min(segs, Math.floor(u)));
  const z0 = Math.max(0, Math.min(segs, Math.floor(v)));
  const x1 = Math.min(segs, x0 + 1);
  const z1 = Math.min(segs, z0 + 1);
  const tx = u - x0;
  const tz = v - z0;
  const stride = segs + 1;

  const h00 = deltas[z0 * stride + x0] ?? 0;
  const h10 = deltas[z0 * stride + x1] ?? 0;
  const h01 = deltas[z1 * stride + x0] ?? 0;
  const h11 = deltas[z1 * stride + x1] ?? 0;

  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * tz;
}

export function sampleChunkedTerrainHeight(
  terrain: TerrainComponent,
  worldX: number,
  worldZ: number,
  offsetY = 0
): number {
  if (!terrain.worldPartition?.enabled) {
    return sampleTerrainHeight(terrain, worldX, worldZ, offsetY);
  }
  return (
    offsetY +
    sampleBaseTerrainHeight(terrain, worldX, worldZ) +
    sampleWorldChunkDelta(terrain.worldPartition, worldX, worldZ)
  );
}

function buildTerrainChunkGeometry(
  terrain: TerrainComponent,
  wp: WorldPartitionConfig,
  cx: number,
  cz: number,
  segments: number
): THREE.BufferGeometry {
  const { halfTotal } = getChunkBoundsInfo(wp);
  const chunkSize = wp.chunkSize;
  const centerX = -halfTotal + (cx + 0.5) * chunkSize;
  const centerZ = -halfTotal + (cz + 0.5) * chunkSize;

  const geo = new THREE.PlaneGeometry(chunkSize, chunkSize, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cDeep = new THREE.Color('#23272e');
  const cSand = new THREE.Color('#b69f74');
  const cGrass = new THREE.Color('#3b6b3a');
  const cRock = new THREE.Color('#57534e');
  const cSnow = new THREE.Color('#e4e4e7');

  for (let i = 0; i < pos.count; i++) {
    const localX = pos.getX(i);
    const localZ = pos.getZ(i);
    const wx = centerX + localX;
    const wz = centerZ + localZ;
    const y =
      sampleBaseTerrainHeight(terrain, wx, wz) +
      sampleWorldChunkDelta(wp, wx, wz);
    pos.setY(i, y);

    let c = cGrass;
    if (y < -1.1) c = cDeep;
    else if (y < 0.25) c = cSand;
    else if (y < 3.6) c = cGrass;
    else if (y < 6.4) c = cRock;
    else c = cSnow;

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.translate(centerX, 0, centerZ);
  return geo;
}

/**
 * Manages real camera-distance chunk streaming, multi-tier LOD meshing, and GPU memory eviction
 * for huge terrains (512m up to 8192m+).
 */
export class WorldTerrainStreamer {
  private group: THREE.Group;
  private material: THREE.MeshStandardMaterial;
  private loaded = new Map<string, ActiveChunkEntry>();
  private entityId = '';
  private lastParamsHash = '';

  constructor(entityId: string) {
    this.entityId = entityId;
    this.group = new THREE.Group();
    this.group.name = `WorldPartition_${entityId}`;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: false,
    });
  }

  getGroup(): THREE.Group {
    return this.group;
  }

  getChunkMeshes(): THREE.Mesh[] {
    const list: THREE.Mesh[] = [];
    this.loaded.forEach((entry) => list.push(entry.mesh));
    return list;
  }

  update(
    cameraPos: THREE.Vector3,
    terrain: TerrainComponent,
    offsetY: number
  ): ChunkStreamingStats {
    const wp = terrain.worldPartition;
    if (!wp || !wp.enabled) {
      return {
        activeChunks: 0,
        lod0: 0,
        lod1: 0,
        lod2: 0,
        totalWorldSize: terrain.size,
        chunkSize: terrain.size,
      };
    }

    const paramsHash = `${wp.totalSize}|${wp.chunkSize}|${wp.segmentsPerChunk}|${terrain.seed}|${terrain.heightScale}|${terrain.frequency}`;
    if (paramsHash !== this.lastParamsHash) {
      this.clear();
      this.lastParamsHash = paramsHash;
    }

    this.group.position.y = offsetY;

    const { countPerSide, halfTotal } = getChunkBoundsInfo(wp);
    const maxDist = Math.max(wp.chunkSize * 2, wp.viewDistance);
    const [lod0Dist, lod1Dist] = wp.lodDistances;

    const minCx = Math.max(0, Math.floor((cameraPos.x - maxDist + halfTotal) / wp.chunkSize));
    const maxCx = Math.min(countPerSide - 1, Math.floor((cameraPos.x + maxDist + halfTotal) / wp.chunkSize));
    const minCz = Math.max(0, Math.floor((cameraPos.z - maxDist + halfTotal) / wp.chunkSize));
    const maxCz = Math.min(countPerSide - 1, Math.floor((cameraPos.z + maxDist + halfTotal) / wp.chunkSize));

    const wanted = new Set<string>();
    let lod0 = 0;
    let lod1 = 0;
    let lod2 = 0;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const centerX = -halfTotal + (cx + 0.5) * wp.chunkSize;
        const centerZ = -halfTotal + (cz + 0.5) * wp.chunkSize;
        const dist = Math.hypot(centerX - cameraPos.x, centerZ - cameraPos.z);
        if (dist > maxDist) continue;

        const lod: 0 | 1 | 2 = dist <= lod0Dist ? 0 : dist <= lod1Dist ? 1 : 2;
        if (lod === 0) lod0++;
        else if (lod === 1) lod1++;
        else lod2++;

        const key = getChunkKey(cx, cz);
        wanted.add(key);

        const chunkArr = wp.chunks[key];
        const deltaVersion = chunkArr
          ? `${chunkArr.length}:${chunkArr.reduce((acc, v, i) => acc + v * ((i % 7) + 1), 0).toFixed(2)}`
          : 'base';

        const existing = this.loaded.get(key);
        if (!existing || existing.lod !== lod || existing.deltaVersion !== deltaVersion) {
          if (existing) {
            this.group.remove(existing.mesh);
            existing.mesh.geometry.dispose();
          }

          const segs =
            lod === 0
              ? wp.segmentsPerChunk
              : lod === 1
              ? Math.max(8, Math.round(wp.segmentsPerChunk / 2))
              : Math.max(4, Math.round(wp.segmentsPerChunk / 4));

          const geo = buildTerrainChunkGeometry(terrain, wp, cx, cz, segs);
          const mesh = new THREE.Mesh(geo, this.material);
          mesh.name = `Chunk_${cx}_${cz}_LOD${lod}`;
          mesh.castShadow = lod === 0;
          mesh.receiveShadow = true;
          mesh.userData.entityId = this.entityId;
          mesh.userData.isTerrainChunk = true;
          mesh.userData.chunkKey = key;

          this.group.add(mesh);
          this.loaded.set(key, {
            key,
            cx,
            cz,
            lod,
            deltaVersion,
            mesh,
          });
        }
      }
    }

    // Evict out-of-range chunks and dispose GPU buffers
    for (const [key, entry] of this.loaded.entries()) {
      if (!wanted.has(key)) {
        this.group.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        this.loaded.delete(key);
      }
    }

    return {
      activeChunks: this.loaded.size,
      lod0,
      lod1,
      lod2,
      totalWorldSize: wp.totalSize,
      chunkSize: wp.chunkSize,
    };
  }

  clear(): void {
    this.loaded.forEach((entry) => {
      this.group.remove(entry.mesh);
      entry.mesh.geometry.dispose();
    });
    this.loaded.clear();
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}

/**
 * Sculpts terrain across multiple adjacent world chunks seamlessly, allocating only modified chunks.
 */
export function applyBrushToWorldChunks(
  hitX: number,
  hitZ: number,
  wp: WorldPartitionConfig,
  radius: number,
  strength: number,
  mode: TerrainBrushMode
): Record<string, number[]> {
  const { countPerSide, halfTotal } = getChunkBoundsInfo(wp);
  const segs = wp.segmentsPerChunk;
  const stride = segs + 1;

  const minCx = Math.max(0, Math.floor((hitX - radius + halfTotal) / wp.chunkSize));
  const maxCx = Math.min(countPerSide - 1, Math.floor((hitX + radius + halfTotal) / wp.chunkSize));
  const minCz = Math.max(0, Math.floor((hitZ - radius + halfTotal) / wp.chunkSize));
  const maxCz = Math.min(countPerSide - 1, Math.floor((hitZ + radius + halfTotal) / wp.chunkSize));

  const nextChunks = { ...wp.chunks };

  for (let cz = minCz; cz <= maxCz; cz++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const key = getChunkKey(cx, cz);
      const existing = nextChunks[key];
      const deltas = existing
        ? [...existing]
        : new Array<number>(stride * stride).fill(0);
      let modified = false;

      const chunkMinX = -halfTotal + cx * wp.chunkSize;
      const chunkMinZ = -halfTotal + cz * wp.chunkSize;

      for (let gz = 0; gz <= segs; gz++) {
        for (let gx = 0; gx <= segs; gx++) {
          const wx = chunkMinX + (gx / segs) * wp.chunkSize;
          const wz = chunkMinZ + (gz / segs) * wp.chunkSize;
          const dist = Math.hypot(wx - hitX, wz - hitZ);
          if (dist <= radius) {
            modified = true;
            const falloff = Math.cos((dist / radius) * (Math.PI / 2));
            const idx = gz * stride + gx;
            if (mode === 'raise') {
              deltas[idx] = (deltas[idx] ?? 0) + strength * falloff * 0.25;
            } else if (mode === 'lower') {
              deltas[idx] = (deltas[idx] ?? 0) - strength * falloff * 0.25;
            } else if (mode === 'flatten') {
              deltas[idx] = (deltas[idx] ?? 0) * (1 - 0.3 * falloff);
            } else if (mode === 'smooth') {
              const left = deltas[gz * stride + Math.max(0, gx - 1)] ?? 0;
              const right = deltas[gz * stride + Math.min(segs, gx + 1)] ?? 0;
              const up = deltas[Math.max(0, gz - 1) * stride + gx] ?? 0;
              const down = deltas[Math.min(segs, gz + 1) * stride + gx] ?? 0;
              const avg = (left + right + up + down) * 0.25;
              deltas[idx] = (deltas[idx] ?? 0) + (avg - (deltas[idx] ?? 0)) * 0.45 * falloff;
            }
          }
        }
      }

      if (modified) {
        nextChunks[key] = deltas;
      }
    }
  }

  return nextChunks;
}

export interface SerializedWorldChunkFile {
  resourcePath: string;
  fileName: string;
  content: string;
}

export function serializeWorldChunkFiles(
  terrain: TerrainComponent
): SerializedWorldChunkFile[] {
  const wp = terrain.worldPartition;
  if (!wp || !wp.enabled) return [];

  const files: SerializedWorldChunkFile[] = [
    {
      resourcePath: 'res://world/world_partition.json',
      fileName: 'world_partition.json',
      content: JSON.stringify(
        {
          totalSize: wp.totalSize,
          chunkSize: wp.chunkSize,
          segmentsPerChunk: wp.segmentsPerChunk,
          viewDistance: wp.viewDistance,
          lodDistances: wp.lodDistances,
          seed: terrain.seed,
          heightScale: terrain.heightScale,
          frequency: terrain.frequency,
          modifiedChunkKeys: Object.keys(wp.chunks),
        },
        null,
        2
      ),
    },
  ];

  for (const [key, heightDeltas] of Object.entries(wp.chunks)) {
    const fileName = `chunk_${key}.json`;
    files.push({
      resourcePath: `res://world/chunks/${fileName}`,
      fileName,
      content: JSON.stringify({ key, segments: wp.segmentsPerChunk, heightDeltas }),
    });
  }

  return files;
}

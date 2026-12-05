import { MetricScaleCategory, ModelFormat, Vec3Tuple } from '../types/engine';

/**
 * Canonical real-world metric dimensions (in meters; 1 engine unit = 1 meter).
 */
export const METRIC_STANDARDS = {
  /** Standing humanoid character total height (feet to top of head) */
  HUMANOID_HEIGHT: 1.8,
  /** Passenger car total length (bumper to bumper) */
  CAR_LENGTH: 4.5,
  /** Standard architectural door height (floor to top of door leaf/frame) */
  DOOR_HEIGHT: 2.2,
  /** Standard architectural stair step riser height */
  STAIR_STEP_HEIGHT: 0.18,
  /** Standard architectural stair tread depth */
  STAIR_STEP_DEPTH: 0.28,
} as const;

export const METRIC_PRESET_LABELS: Record<MetricScaleCategory, string> = {
  auto: 'Auto (Métrico Real)',
  humanoid: 'Humanoide (1.80m)',
  car: 'Carro (4.50m)',
  door: 'Porta (2.20m)',
  stairs: 'Escada (0.18m/degrau)',
  generic: 'Unidade Real (m/cm/mm)',
};

function tokenizeName(raw: string): string[] {
  const noDiacritics = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  // Split camelCase, PascalCase, digits boundary, separators, extensions
  const expanded = noDiacritics
    .replace(/\.[^/.]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .toLowerCase()
    .trim();
  return expanded ? expanded.split(/\s+/) : [];
}

const CAR_TOKENS = new Set([
  'car', 'cars', 'carro', 'carros', 'auto', 'automovel', 'vehicle', 'veiculo',
  'sedan', 'suv', 'coupe', 'hatchback', 'pickup', 'truck', 'caminhonete',
  'van', 'taxi', 'cab', 'policecar', 'sportscar', 'supercar', 'racecar',
  'hypercar', 'musclecar', 'jeep', 'buggy', 'ferrari', 'porsche', 'bmw',
  'audi', 'mercedes', 'lamborghini', 'mclaren', 'bugatti', 'mustang', 'camaro',
  'civic', 'corolla', 'supra', 'skyline', 'gtr', 'tesla', 'ford', 'toyota',
  'honda', 'nissan', 'chevrolet', 'volkswagen', 'golf', 'fusca', 'fiat',
  'dodge', 'charger', 'challenger', 'corvette', 'subaru', 'mazda', 'rally',
]);

const DOOR_TOKENS = new Set([
  'door', 'doors', 'porta', 'portas', 'doorway', 'doorframe', 'gate', 'portao',
  'doubledoor', 'slidingdoor', 'archdoor', 'frontdoor', 'woodendoor',
  'metaldoor', 'irondoor', 'scifidoor', 'blastdoor', 'hatch',
]);

const STAIR_TOKENS = new Set([
  'stair', 'stairs', 'staircase', 'stairway', 'stairwell', 'step', 'steps',
  'escada', 'escadas', 'escadaria', 'degrau', 'degraus', 'riser',
]);

const SINGLE_STEP_TOKENS = new Set([
  'step', 'degrau', 'singlestep', 'riser',
]);

const HUMANOID_TOKENS = new Set([
  'human', 'humanoid', 'humanoide', 'character', 'char', 'person', 'pessoa',
  'personagem', 'player', 'jogador', 'npc', 'hero', 'heroi', 'soldier',
  'soldado', 'warrior', 'guerreiro', 'knight', 'cavaleiro', 'zombie', 'zumbi',
  'man', 'homem', 'woman', 'mulher', 'boy', 'girl', 'male', 'female', 'guy',
  'lady', 'avatar', 'mixamo', 'biped', 'rigged', 'boneco', 'astronaut',
  'astronauta', 'robot', 'robo', 'android', 'cyborg', 'ninja', 'samurai',
  'police', 'policial', 'guard', 'guarda', 'agent', 'agente', 'citizen',
  'civilian', 'villager', 'mage', 'wizard', 'archer', 'assassin', 'pilot',
  'piloto', 'doctor', 'scientist', 'worker', 'survivor', 'enemy', 'inimigo',
  'mannequin', 'manequim', 'skeleton', 'vanguard', 'ybot', 'xbot', 'rpm',
  'readyplayerme', 'vrm',
]);

const HUMANOID_BONE_HINTS = [
  'hips', 'pelvis', 'spine', 'chest', 'head', 'neck',
  'mixamorig', 'upperarm', 'forearm', 'thigh', 'calf', 'shoulder', 'clavicle',
];

function hasAnyToken(tokens: string[], set: Set<string>): boolean {
  for (const t of tokens) {
    if (set.has(t)) return true;
  }
  return false;
}

function hasCompoundHint(joined: string, list: string[]): boolean {
  for (const h of list) {
    if (joined.includes(h)) return true;
  }
  return false;
}

/**
 * Infers the real-world object category from model name, path, bone rig, and proportions.
 */
export function detectMetricCategory(
  modelName: string,
  rawSize: Vec3Tuple,
  options?: {
    boneNames?: string[];
    hasSkinnedMesh?: boolean;
    resourcePath?: string;
    subMeshNames?: string[];
  }
): MetricScaleCategory {
  const nameTokens = tokenizeName(modelName);
  const pathTokens = options?.resourcePath
    ? tokenizeName(options.resourcePath.replace(/^res:\/\//i, ''))
    : [];
  const joinedName = nameTokens.join('');

  // Check explicit filename tokens first (highest confidence)
  if (hasAnyToken(nameTokens, CAR_TOKENS) || hasCompoundHint(joinedName, ['sportscar', 'racecar', 'policecar', 'pickup'])) {
    return 'car';
  }
  if (hasAnyToken(nameTokens, DOOR_TOKENS) || hasCompoundHint(joinedName, ['doorway', 'doorframe', 'doubledoor'])) {
    return 'door';
  }
  if (hasAnyToken(nameTokens, STAIR_TOKENS) || hasCompoundHint(joinedName, ['staircase', 'stairway', 'escadaria'])) {
    return 'stairs';
  }
  if (hasAnyToken(nameTokens, HUMANOID_TOKENS)) {
    return 'humanoid';
  }

  // Check humanoid skeletal bones (Mixamo / ReadyPlayerMe / Blender Rigify / UE Mannequin / Godot Skeleton3D)
  const bones = options?.boneNames || [];
  if (bones.length >= 4) {
    const lowerBones = bones.map((b) => b.toLowerCase());
    let hits = 0;
    for (const hint of HUMANOID_BONE_HINTS) {
      if (lowerBones.some((b) => b.includes(hint))) hits++;
    }
    if (hits >= 2) {
      return 'humanoid';
    }
  }

  // Check folder path tokens as secondary hint (avoid matching generic "models" folder)
  if (hasAnyToken(pathTokens, CAR_TOKENS)) return 'car';
  if (hasAnyToken(pathTokens, DOOR_TOKENS)) return 'door';
  if (hasAnyToken(pathTokens, STAIR_TOKENS)) return 'stairs';
  if (hasAnyToken(pathTokens, HUMANOID_TOKENS)) return 'humanoid';

  // Fallback for skinned upright biped meshes
  if (options?.hasSkinnedMesh) {
    const maxHoriz = Math.max(rawSize.x, rawSize.z, 1e-4);
    if (rawSize.y >= maxHoriz * 0.85) {
      return 'humanoid';
    }
  }

  return 'generic';
}

/**
 * Estimates the number of vertical risers/steps on a staircase geometry by clustering
 * upward-facing horizontal tread plane Y coordinates.
 */
export function estimateStairStepCount(
  upwardFaceYs: number[],
  totalHeight: number,
  rawSize: Vec3Tuple,
  modelName = '',
  format: ModelFormat = 'glb'
): number {
  const safeH = Math.max(totalHeight, 1e-4);
  const maxHoriz = Math.max(rawSize.x, rawSize.z, 1e-4);
  const tokens = tokenizeName(modelName);
  const isNamedSingleStep =
    hasAnyToken(tokens, SINGLE_STEP_TOKENS) &&
    !tokens.includes('steps') &&
    !tokens.includes('degraus') &&
    !tokens.includes('stairs') &&
    !tokens.includes('staircase') &&
    !tokens.includes('escada');

  if (isNamedSingleStep && safeH / maxHoriz < 0.75) {
    return 1;
  }

  // Cluster distinct horizontal tread levels
  if (upwardFaceYs.length > 0) {
    const sorted = [...upwardFaceYs].sort((a, b) => a - b);
    const minY = sorted[0];
    const maxY = sorted[sorted.length - 1];
    const span = maxY - minY;
    if (span > safeH * 0.15) {
      const tol = Math.max(safeH * 0.018, 1e-4);
      const clusters: Array<{ sum: number; count: number }> = [];
      for (const y of sorted) {
        const last = clusters[clusters.length - 1];
        if (last && Math.abs(y - last.sum / last.count) <= tol) {
          last.sum += y;
          last.count += 1;
        } else {
          clusters.push({ sum: y, count: 1 });
        }
      }
      // Remove bottom floor plane if right at minY of mesh and check step count
      const distinctLevels = clusters
        .map((c) => c.sum / c.count)
        .filter((y) => y > minY - tol);

      // Ignore the ground level at very bottom if there are multiple raised treads
      const raisedTreads = distinctLevels.filter((y) => y - (maxY - safeH) > safeH * 0.02);
      const candidate = raisedTreads.length >= 1 ? raisedTreads.length : distinctLevels.length;

      if (candidate >= 1 && candidate <= 48) {
        // Verify reasonable step spacing when candidate >= 3
        if (candidate <= 2) {
          return safeH / maxHoriz < 0.45 ? 1 : candidate;
        }
        const diffs: number[] = [];
        for (let i = 1; i < raisedTreads.length; i++) {
          diffs.push(raisedTreads[i] - raisedTreads[i - 1]);
        }
        if (diffs.length > 0) {
          diffs.sort((a, b) => a - b);
          const medianDiff = diffs[Math.floor(diffs.length / 2)];
          if (medianDiff > safeH * 0.015) {
            const inferred = Math.round(safeH / medianDiff);
            if (inferred >= 2 && inferred <= 48) {
              return inferred;
            }
          }
        }
        return candidate;
      }
    }
  }

  // Fallback: infer source unit first, then divide by 0.18m riser height
  const unitScale = inferSourceUnitScale(rawSize, format);
  const metersH = safeH * unitScale;
  if (metersH < 0.28) return 1;
  return Math.max(1, Math.min(40, Math.round(metersH / METRIC_STANDARDS.STAIR_STEP_HEIGHT)));
}

/**
 * Infers source unit-to-meters multiplier for generic models (m / cm / mm / tiny double-scaled).
 */
export function inferSourceUnitScale(rawSize: Vec3Tuple, format: ModelFormat): number {
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
  if (!Number.isFinite(maxDim) || maxDim <= 1e-6) return 1;

  // Millimeters (e.g. CAD exports: 1800mm humanoid, 4500mm car, 2200mm door)
  if (maxDim > 800) {
    return 0.001;
  }

  // Centimeters (standard Autodesk FBX / Maya / 3dsMax / Mixamo unit: 180cm, 450cm, 220cm)
  if (format === 'fbx' && maxDim > 25) {
    return 0.01;
  }
  if (maxDim > 50) {
    return 0.01;
  }

  // Double-scaled microscopic imports (e.g. 0.018m instead of 1.8m) -> convert back up so never invisible
  if (maxDim < 0.05) {
    const up = maxDim * 100;
    if (up >= 0.15 && up <= 30) return 100;
    return 1.5 / maxDim;
  }

  // Already within real-world meter range (0.05m .. 50m)
  return 1.0;
}

export interface ComputedMetricScale {
  scaleFactor: number;
  targetSize: Vec3Tuple;
  appliedCategory: MetricScaleCategory;
  stepCount?: number;
  summary: string;
}

function roundMetric(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Computes the real-world metric scale factor converting raw model dimensions into meters.
 */
export function computeRealWorldMetricScale(
  category: MetricScaleCategory,
  rawSize: Vec3Tuple,
  format: ModelFormat,
  options?: {
    detectedCategory?: MetricScaleCategory;
    stepCount?: number;
  }
): ComputedMetricScale {
  const rx = Math.max(0, Number.isFinite(rawSize.x) ? rawSize.x : 0);
  const ry = Math.max(0, Number.isFinite(rawSize.y) ? rawSize.y : 0);
  const rz = Math.max(0, Number.isFinite(rawSize.z) ? rawSize.z : 0);
  const maxDim = Math.max(rx, ry, rz);

  if (maxDim <= 1e-6) {
    return {
      scaleFactor: 1,
      targetSize: { x: 1, y: 1, z: 1 },
      appliedCategory: category === 'auto' ? 'generic' : category,
      summary: '1.00m (padrão)',
    };
  }

  const effective: MetricScaleCategory =
    category === 'auto' ? options?.detectedCategory || 'generic' : category;

  let scaleFactor = 1;
  let stepCount = options?.stepCount;
  let summary = '';

  if (effective === 'humanoid') {
    const primaryAxis = ry > maxDim * 0.25 ? ry : maxDim;
    scaleFactor = METRIC_STANDARDS.HUMANOID_HEIGHT / Math.max(primaryAxis, 1e-4);
    summary = `Humanoide · ${METRIC_STANDARDS.HUMANOID_HEIGHT.toFixed(2)}m alt`;
  } else if (effective === 'car') {
    const lengthAxis = Math.max(rx, rz);
    const denom = lengthAxis > maxDim * 0.25 ? lengthAxis : maxDim;
    scaleFactor = METRIC_STANDARDS.CAR_LENGTH / Math.max(denom, 1e-4);
    summary = `Carro · ${METRIC_STANDARDS.CAR_LENGTH.toFixed(2)}m comp`;
  } else if (effective === 'door') {
    const heightAxis = ry > maxDim * 0.25 ? ry : maxDim;
    scaleFactor = METRIC_STANDARDS.DOOR_HEIGHT / Math.max(heightAxis, 1e-4);
    summary = `Porta · ${METRIC_STANDARDS.DOOR_HEIGHT.toFixed(2)}m alt`;
  } else if (effective === 'stairs') {
    const steps = Math.max(1, Math.round(stepCount || 1));
    stepCount = steps;
    const targetH = steps * METRIC_STANDARDS.STAIR_STEP_HEIGHT;
    const heightAxis = ry > 1e-4 ? ry : maxDim;
    scaleFactor = targetH / heightAxis;
    summary =
      steps === 1
        ? `Degrau · ${METRIC_STANDARDS.STAIR_STEP_HEIGHT.toFixed(2)}m alt`
        : `Escada (${steps}×${METRIC_STANDARDS.STAIR_STEP_HEIGHT.toFixed(2)}m = ${targetH.toFixed(2)}m)`;
  } else {
    scaleFactor = inferSourceUnitScale({ x: rx, y: ry, z: rz }, format);
    const sx = roundMetric(rx * scaleFactor);
    const sy = roundMetric(ry * scaleFactor);
    const sz = roundMetric(rz * scaleFactor);
    const unitTag =
      scaleFactor === 0.001
        ? 'mm→m'
        : scaleFactor === 0.01
          ? 'cm→m'
          : scaleFactor === 1
            ? '1:1 m'
            : `×${scaleFactor.toFixed(2)}`;
    summary = `${sx}×${sy}×${sz}m (${unitTag})`;
  }

  // Clamp extreme numerical outliers
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 1e-6 || scaleFactor > 1e5) {
    scaleFactor = 1.8 / maxDim;
  }

  const targetSize: Vec3Tuple = {
    x: roundMetric(rx * scaleFactor),
    y: roundMetric(ry * scaleFactor),
    z: roundMetric(rz * scaleFactor),
  };

  return {
    scaleFactor,
    targetSize,
    appliedCategory: effective,
    stepCount,
    summary,
  };
}

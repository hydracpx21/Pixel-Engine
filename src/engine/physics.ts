import {
  ColliderComponent,
  DimensionMode,
  GameObject,
  Vec3Tuple,
} from '../types/engine';
import { sampleChunkedTerrainHeight } from './worldStreaming';

export interface PhysicsBodyState {
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  grounded: boolean;
}

export interface CollisionPair {
  aId: string;
  bId: string;
  isTrigger: boolean;
}

export interface RaycastHitResult {
  entityId: string;
  name: string;
  tag: string;
  distance: number;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

function getColliderHalfExtents(obj: GameObject, col: ColliderComponent): Vec3Tuple {
  const sx = Math.abs(obj.transform.scale.x);
  const sy = Math.abs(obj.transform.scale.y);
  const sz = Math.abs(obj.transform.scale.z);

  if (col.shape === 'sphere') {
    return {
      x: col.radius * sx,
      y: col.radius * sy,
      z: col.radius * sz,
    };
  }

  if (col.shape === 'capsule') {
    const r = Math.max(0.1, col.radius);
    const h = Math.max(r * 2, col.height ?? Math.max(col.size.y, 1.8));
    return {
      x: r * sx,
      y: (h * 0.5) * sy,
      z: r * sz,
    };
  }

  return {
    x: (col.size.x * 0.5) * sx,
    y: (col.size.y * 0.5) * sy,
    z: (col.size.z * 0.5) * sz,
  };
}

function getColliderWorldCenter(obj: GameObject, col?: ColliderComponent): Vec3Tuple {
  const off = col?.offset;
  return {
    x: obj.transform.position.x + (off?.x ?? 0),
    y: obj.transform.position.y + (off?.y ?? 0),
    z: obj.transform.position.z + (off?.z ?? 0),
  };
}

function layersCanCollide(a: ColliderComponent, b: ColliderComponent): boolean {
  const layerA = 1 << (a.layer ?? 0);
  const layerB = 1 << (b.layer ?? 0);
  const maskA = a.collisionMask ?? 255;
  const maskB = b.collisionMask ?? 255;
  return (maskA & layerB) !== 0 && (maskB & layerA) !== 0;
}

/**
 * Raycasts against active physics colliders and terrain/chunked heightmaps.
 */
export function raycastPhysicsWorld(
  objects: GameObject[],
  origin: Vec3Tuple,
  direction: Vec3Tuple,
  maxDistance = 200,
  layerMask = 255
): RaycastHitResult | null {
  const len = Math.hypot(direction.x, direction.y, direction.z);
  if (len < 1e-6) return null;
  const dx = direction.x / len;
  const dy = direction.y / len;
  const dz = direction.z / len;

  let closest: RaycastHitResult | null = null;

  for (const obj of objects) {
    if (!obj.active || !obj.collider) continue;
    const col = obj.collider;
    const layerBit = 1 << (col.layer ?? 0);
    if ((layerMask & layerBit) === 0) continue;

    const c = getColliderWorldCenter(obj, col);
    const half = getColliderHalfExtents(obj, col);

    if (col.shape === 'sphere') {
      const r = Math.max(half.x, half.y, half.z);
      const ocx = origin.x - c.x;
      const ocy = origin.y - c.y;
      const ocz = origin.z - c.z;
      const b = ocx * dx + ocy * dy + ocz * dz;
      const cc = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t >= 0 && t <= maxDistance && (!closest || t < closest.distance)) {
        const px = origin.x + dx * t;
        const py = origin.y + dy * t;
        const pz = origin.z + dz * t;
        const nLen = Math.hypot(px - c.x, py - c.y, pz - c.z) || 1;
        closest = {
          entityId: obj.id,
          name: obj.name,
          tag: obj.tag,
          distance: t,
          point: { x: px, y: py, z: pz },
          normal: {
            x: (px - c.x) / nLen,
            y: (py - c.y) / nLen,
            z: (pz - c.z) / nLen,
          },
        };
      }
      continue;
    }

    // Slab AABB intersection (covers box, mesh_bounds, capsule broadphase)
    const min = { x: c.x - half.x, y: c.y - half.y, z: c.z - half.z };
    const max = { x: c.x + half.x, y: c.y + half.y, z: c.z + half.z };

    let tmin = 0;
    let tmax = maxDistance;
    let hitNormal: Vec3Tuple = { x: 0, y: 1, z: 0 };

    const axes: Array<['x' | 'y' | 'z', number]> = [
      ['x', dx],
      ['y', dy],
      ['z', dz],
    ];

    let missed = false;
    for (const [axis, dirVal] of axes) {
      if (Math.abs(dirVal) < 1e-7) {
        if (origin[axis] < min[axis] || origin[axis] > max[axis]) {
          missed = true;
          break;
        }
      } else {
        let t1 = (min[axis] - origin[axis]) / dirVal;
        let t2 = (max[axis] - origin[axis]) / dirVal;
        let nSign = -Math.sign(dirVal);
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          nSign = Math.sign(dirVal);
        }
        if (t1 > tmin) {
          tmin = t1;
          hitNormal = {
            x: axis === 'x' ? nSign : 0,
            y: axis === 'y' ? nSign : 0,
            z: axis === 'z' ? nSign : 0,
          };
        }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) {
          missed = true;
          break;
        }
      }
    }

    if (!missed && tmin >= 0 && tmin <= maxDistance && (!closest || tmin < closest.distance)) {
      closest = {
        entityId: obj.id,
        name: obj.name,
        tag: obj.tag,
        distance: tmin,
        point: {
          x: origin.x + dx * tmin,
          y: origin.y + dy * tmin,
          z: origin.z + dz * tmin,
        },
        normal: hitNormal,
      };
    }
  }

  // Terrain raymarch fallback
  const terrainObj = objects.find((o) => o.active && o.terrain);
  if (terrainObj?.terrain) {
    const step = 1.0;
    const limit = closest ? Math.min(maxDistance, closest.distance) : maxDistance;
    for (let t = step; t <= limit; t += step) {
      const px = origin.x + dx * t;
      const py = origin.y + dy * t;
      const pz = origin.z + dz * t;
      const gy = sampleChunkedTerrainHeight(
        terrainObj.terrain,
        px,
        pz,
        terrainObj.transform.position.y
      );
      if (py <= gy) {
        closest = {
          entityId: terrainObj.id,
          name: terrainObj.name,
          tag: terrainObj.tag,
          distance: t,
          point: { x: px, y: gy, z: pz },
          normal: { x: 0, y: 1, z: 0 },
        };
        break;
      }
    }
  }

  return closest;
}

export function stepPhysicsWorld(
  objects: GameObject[],
  velocities: Map<string, PhysicsBodyState>,
  dt: number,
  dimension: DimensionMode,
  gravityVec: Vec3Tuple = { x: 0, y: -19.6, z: 0 },
  substeps = 1
): CollisionPair[] {
  const steps = Math.max(1, Math.min(4, Math.round(substeps)));
  const clampedDt = Math.min(dt, 0.05) / steps;
  const collisions: CollisionPair[] = [];

  const terrainObj = objects.find((o) => o.active && o.terrain);
  const terrain = terrainObj?.terrain;
  const terrainOffsetY = terrainObj?.transform.position.y ?? 0;

  for (let stepIdx = 0; stepIdx < steps; stepIdx++) {
    // 1. Integrate linear & angular velocities with freeze constraints
    for (const obj of objects) {
      if (!obj.active || !obj.rigidbody || obj.rigidbody.enabled === false) continue;
      let state = velocities.get(obj.id);
      if (!state) {
        state = { vx: 0, vy: 0, vz: 0, avx: 0, avy: 0, avz: 0, grounded: false };
        velocities.set(obj.id, state);
      }

      if (obj.rigidbody.bodyType !== 'dynamic') {
        state.vx = 0;
        state.vy = 0;
        state.vz = 0;
        state.avx = 0;
        state.avy = 0;
        state.avz = 0;
        continue;
      }

      const freezePos = obj.rigidbody.freezePosition;
      const freezeRot = obj.rigidbody.freezeRotation;

      if (obj.rigidbody.useGravity) {
        if (!freezePos?.x) state.vx += gravityVec.x * clampedDt;
        if (!freezePos?.y) state.vy += gravityVec.y * clampedDt;
        if (dimension === '3D' && !freezePos?.z) {
          state.vz += gravityVec.z * clampedDt;
        }
      }

      const dragFactor = Math.max(0, 1 - obj.rigidbody.drag * clampedDt * 4);
      state.vx = freezePos?.x ? 0 : state.vx * dragFactor;
      state.vy = freezePos?.y ? 0 : state.vy;
      state.vz = freezePos?.z || dimension === '2D' ? 0 : state.vz * dragFactor;

      const angDrag = Math.max(0, 1 - (obj.rigidbody.angularDrag ?? 0.25) * clampedDt * 4);
      state.avx = freezeRot?.x ? 0 : state.avx * angDrag;
      state.avy = freezeRot?.y ? 0 : state.avy * angDrag;
      state.avz = freezeRot?.z ? 0 : state.avz * angDrag;

      obj.transform.position.x += state.vx * clampedDt;
      obj.transform.position.y += state.vy * clampedDt;
      if (dimension === '3D') {
        obj.transform.position.z += state.vz * clampedDt;
      } else {
        obj.transform.position.z = 0;
      }

      obj.transform.rotation.x += state.avx * clampedDt;
      obj.transform.rotation.y += state.avy * clampedDt;
      obj.transform.rotation.z += state.avz * clampedDt;

      state.grounded = false;

      // Terrain & WorldPartition chunked ground collision
      if (terrain) {
        const half = obj.collider
          ? getColliderHalfExtents(obj, obj.collider)
          : { x: 0.5, y: 0.9 * Math.abs(obj.transform.scale.y), z: 0.5 };
        const offY = obj.collider?.offset?.y ?? 0;

        const groundY = sampleChunkedTerrainHeight(
          terrain,
          obj.transform.position.x,
          obj.transform.position.z,
          terrainOffsetY
        );

        if (obj.transform.position.y + offY - half.y <= groundY) {
          obj.transform.position.y = groundY + half.y - offY;
          const bounce = Math.max(
            obj.rigidbody.bounciness,
            obj.collider?.bounciness ?? 0
          );
          if (state.vy < 0) {
            if (Math.abs(state.vy) > 1.5 && bounce > 0.1) {
              state.vy = -state.vy * bounce;
            } else {
              state.vy = 0;
            }
          }
          const groundFriction = obj.collider?.friction ?? 0.35;
          const fDamp = Math.max(0, 1 - groundFriction * clampedDt * 6);
          state.vx *= fDamp;
          state.vz *= fDamp;
          state.grounded = true;
        }
      }
    }

    // 2. Pairwise Box / Sphere / Capsule / MeshBounds collision resolution with Layers & Friction
    const collidable = objects.filter((o) => o.active && o.collider);
    for (let i = 0; i < collidable.length; i++) {
      for (let j = i + 1; j < collidable.length; j++) {
        const a = collidable[i];
        const b = collidable[j];
        const colA = a.collider!;
        const colB = b.collider!;

        if (!layersCanCollide(colA, colB)) continue;

        const cA = getColliderWorldCenter(a, colA);
        const cB = getColliderWorldCenter(b, colB);
        const hA = getColliderHalfExtents(a, colA);
        const hB = getColliderHalfExtents(b, colB);

        // Exact sphere-vs-sphere distance test when both are spheres
        if (colA.shape === 'sphere' && colB.shape === 'sphere') {
          const rA = Math.max(hA.x, hA.y, hA.z);
          const rB = Math.max(hB.x, hB.y, hB.z);
          const dx = cB.x - cA.x;
          const dy = cB.y - cA.y;
          const dz = dimension === '2D' ? 0 : cB.z - cA.z;
          const dist = Math.hypot(dx, dy, dz);
          const overlap = rA + rB - dist;
          if (overlap > 0) {
            const trigger = colA.isTrigger || colB.isTrigger;
            collisions.push({ aId: a.id, bId: b.id, isTrigger: trigger });
            if (trigger) continue;

            const aDyn = a.rigidbody?.enabled !== false && a.rigidbody?.bodyType === 'dynamic';
            const bDyn = b.rigidbody?.enabled !== false && b.rigidbody?.bodyType === 'dynamic';
            if (!aDyn && !bDyn) continue;

            const nx = dist > 1e-5 ? dx / dist : 0;
            const ny = dist > 1e-5 ? dy / dist : 1;
            const nz = dist > 1e-5 ? dz / dist : 0;
            const stateA = velocities.get(a.id);
            const stateB = velocities.get(b.id);
            const bounce = Math.max(
              a.rigidbody?.bounciness ?? 0.1,
              b.rigidbody?.bounciness ?? 0.1,
              colA.bounciness ?? 0,
              colB.bounciness ?? 0
            );

            if (aDyn && bDyn) {
              a.transform.position.x -= nx * overlap * 0.5;
              a.transform.position.y -= ny * overlap * 0.5;
              a.transform.position.z -= nz * overlap * 0.5;
              b.transform.position.x += nx * overlap * 0.5;
              b.transform.position.y += ny * overlap * 0.5;
              b.transform.position.z += nz * overlap * 0.5;
              if (stateA && stateB) {
                const rvx = stateB.vx - stateA.vx;
                const rvy = stateB.vy - stateA.vy;
                const rvz = stateB.vz - stateA.vz;
                const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;
                if (velAlongNormal < 0) {
                  const jImp = -(1 + bounce) * velAlongNormal * 0.5;
                  stateA.vx -= jImp * nx;
                  stateA.vy -= jImp * ny;
                  stateA.vz -= jImp * nz;
                  stateB.vx += jImp * nx;
                  stateB.vy += jImp * ny;
                  stateB.vz += jImp * nz;
                }
              }
            } else if (aDyn) {
              a.transform.position.x -= nx * overlap;
              a.transform.position.y -= ny * overlap;
              a.transform.position.z -= nz * overlap;
              if (stateA) {
                if (ny < -0.5) stateA.grounded = true;
                const vn = stateA.vx * nx + stateA.vy * ny + stateA.vz * nz;
                if (vn > 0) {
                  stateA.vx -= (1 + bounce) * vn * nx;
                  stateA.vy -= (1 + bounce) * vn * ny;
                  stateA.vz -= (1 + bounce) * vn * nz;
                }
              }
            } else if (bDyn) {
              b.transform.position.x += nx * overlap;
              b.transform.position.y += ny * overlap;
              b.transform.position.z += nz * overlap;
              if (stateB) {
                if (ny > 0.5) stateB.grounded = true;
                const vn = stateB.vx * nx + stateB.vy * ny + stateB.vz * nz;
                if (vn < 0) {
                  stateB.vx -= (1 + bounce) * vn * nx;
                  stateB.vy -= (1 + bounce) * vn * ny;
                  stateB.vz -= (1 + bounce) * vn * nz;
                }
              }
            }
          }
          continue;
        }

        // AABB / Capsule / MeshBounds SAT resolution
        const dx = cB.x - cA.x;
        const dy = cB.y - cA.y;
        const dz = cB.z - cA.z;

        const ox = hA.x + hB.x - Math.abs(dx);
        const oy = hA.y + hB.y - Math.abs(dy);
        const oz = dimension === '2D' ? 1 : hA.z + hB.z - Math.abs(dz);

        if (ox > 0 && oy > 0 && oz > 0) {
          const trigger = colA.isTrigger || colB.isTrigger;
          collisions.push({ aId: a.id, bId: b.id, isTrigger: trigger });
          if (trigger) continue;

          const aDyn = a.rigidbody?.enabled !== false && a.rigidbody?.bodyType === 'dynamic';
          const bDyn = b.rigidbody?.enabled !== false && b.rigidbody?.bodyType === 'dynamic';
          if (!aDyn && !bDyn) continue;

          const stateA = velocities.get(a.id);
          const stateB = velocities.get(b.id);
          const bounce = Math.max(
            a.rigidbody?.bounciness ?? 0.1,
            b.rigidbody?.bounciness ?? 0.1,
            colA.bounciness ?? 0,
            colB.bounciness ?? 0
          );
          const friction = Math.sqrt(
            Math.max(0.01, (colA.friction ?? 0.35) * (colB.friction ?? 0.35))
          );

          if (oy <= ox && oy <= oz) {
            const sign = dy >= 0 ? 1 : -1;
            if (aDyn && bDyn) {
              a.transform.position.y -= sign * oy * 0.5;
              b.transform.position.y += sign * oy * 0.5;
              if (stateA && stateB) {
                const avgVy = (stateA.vy + stateB.vy) * 0.5;
                stateA.vy = avgVy;
                stateB.vy = avgVy;
              }
            } else if (aDyn) {
              a.transform.position.y -= sign * oy;
              if (stateA) {
                if (sign < 0) stateA.grounded = true;
                if (Math.abs(stateA.vy) > 1.4 && bounce > 0.15) {
                  stateA.vy = -stateA.vy * bounce;
                } else if (sign * stateA.vy > 0) {
                  stateA.vy = 0;
                }
                const damp = Math.max(0, 1 - friction * clampedDt * 5);
                stateA.vx *= damp;
                stateA.vz *= damp;
              }
            } else if (bDyn) {
              b.transform.position.y += sign * oy;
              if (stateB) {
                if (sign > 0) stateB.grounded = true;
                if (Math.abs(stateB.vy) > 1.4 && bounce > 0.15) {
                  stateB.vy = -stateB.vy * bounce;
                } else if (sign * stateB.vy < 0) {
                  stateB.vy = 0;
                }
                const damp = Math.max(0, 1 - friction * clampedDt * 5);
                stateB.vx *= damp;
                stateB.vz *= damp;
              }
            }
          } else if (ox <= oz) {
            const sign = dx >= 0 ? 1 : -1;
            if (aDyn && bDyn) {
              a.transform.position.x -= sign * ox * 0.5;
              b.transform.position.x += sign * ox * 0.5;
              if (stateA) stateA.vx *= -bounce;
              if (stateB) stateB.vx *= -bounce;
            } else if (aDyn) {
              a.transform.position.x -= sign * ox;
              if (stateA) stateA.vx = 0;
            } else if (bDyn) {
              b.transform.position.x += sign * ox;
              if (stateB) stateB.vx = 0;
            }
          } else if (dimension === '3D') {
            const sign = dz >= 0 ? 1 : -1;
            if (aDyn && bDyn) {
              a.transform.position.z -= sign * oz * 0.5;
              b.transform.position.z += sign * oz * 0.5;
              if (stateA) stateA.vz *= -bounce;
              if (stateB) stateB.vz *= -bounce;
            } else if (aDyn) {
              a.transform.position.z -= sign * oz;
              if (stateA) stateA.vz = 0;
            } else if (bDyn) {
              b.transform.position.z += sign * oz;
              if (stateB) stateB.vz = 0;
            }
          }
        }
      }
    }
  }

  return collisions;
}

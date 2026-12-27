/**
 * Deterministic vegetation placement on the valley layout (pure CPU, no rendering).
 *
 * Rules:
 *   - nothing rooted in water or on the wet margin; no tree inside a boulder
 *   - trees keep off steep faces (normal.y), stay out of the hero sight-line corridor
 *   - hero specimens (blossom trees, flanking conifers) are hand-placed anchors
 */
import { terrainHeight, terrainNormal, waterMasks, cliffFootZ, cliffTopAtX } from '../terrain/layout.js';
import { CONFIG } from '../config.js';
import { makeRng, valueNoise2, fbm2, smoothstep, clamp } from '../utils/noise.js';

const V = CONFIG.vegetation;

/** True when (x, z) is water or within `margin` metres of the shoreline. */
export function nearWater(x, z, margin = 0.6) {
  const m = waterMasks(x, z);
  if (m.pd < 1.0 + margin / 8.6) return true;
  if (z > 9.2 - margin * 0.6 && z < 53 && Math.abs(x - m.cx) < m.hw + margin) return true;
  return false;
}

/** Distance to the nearest configured boulder footprint (0 inside). */
export function boulderDistance(x, z) {
  let best = 1e9;
  for (const b of CONFIG.boulders) {
    const d = Math.hypot(x - b[0], z - b[1]) - 0.5 * Math.max(b[2], b[4]);
    if (d < best) best = d;
  }
  return best;
}

export function slopeAt(x, z) {
  const n = terrainNormal(x, z, 0.6);
  return n[1];
}

/**
 * Meadow mask 0..1 for ground cover: lush near water and in lowland pockets,
 * thinning on steep or high ground. Shared by grass, flowers, ferns and reeds.
 */
export function lushnessAt(x, z) {
  const h = terrainHeight(x, z);
  const m = waterMasks(x, z);
  const n = fbm2(x * 0.16 + 3.7, z * 0.16 - 1.2, 3, 91); // clumpy patches
  const nearPond = smoothstep(1.9, 1.05, m.pd);
  const nearStream = (z > 9 && z < 52) ? smoothstep(m.hw + 2.2, m.hw + 0.3, Math.abs(x - m.cx)) : 0;
  const low = smoothstep(4.2, 1.1, h);
  return clamp((0.28 + 0.72 * low) * (0.5 + 0.55 * n + 0.45 * Math.max(nearPond, nearStream * 0.9)), 0, 1);
}

/* ---------------------------------------------------------------- trees */

const TREE_ZONES = [
  // [species, count, x0, x1, z0, z1, minSpacing, scaleMin, scaleMax]
  // side groves stop at z ~ 27 so the authored orbit arc above the valley stays clear
  ['oak', 7, -27.5, -13.5, -3.5, 27.0, 4.6, 0.85, 1.15],
  ['oak', 6, 13.5, 27.5, -3.5, 27.0, 4.6, 0.85, 1.15],
  ['oak', 4, -26.0, 26.0, 40.5, 49.5, 5.0, 0.85, 1.1],
  ['birch', 4, -25.0, -13.0, 0.0, 26.0, 3.4, 0.85, 1.15],
  ['birch', 4, 13.0, 25.0, 0.0, 26.0, 3.4, 0.85, 1.15],
  ['birch', 3, -22.0, 22.0, 40.5, 48.5, 3.6, 0.85, 1.1],
  // cliff-top rim behind the fall (silhouette trees)
  ['spruce', 6, -24.0, -3.2, -25.0, -12.9, 3.8, 0.85, 1.25],
  ['spruce', 6, 3.2, 24.0, -25.0, -12.9, 3.8, 0.85, 1.25],
  ['birch', 3, -20.0, -3.0, -23.0, -13.2, 3.4, 0.8, 1.1],
  ['birch', 3, 3.0, 20.0, -23.0, -13.2, 3.4, 0.8, 1.1],
  ['oak', 2, -22.0, -4.0, -24.0, -14.0, 4.6, 0.8, 1.0],
  ['oak', 2, 4.0, 22.0, -24.0, -14.0, 4.6, 0.8, 1.0],
];

// Hand-placed hero specimens: [species, x, z, scale, rotY, seedOffset]
const TREE_ANCHORS = [
  ['blossom', -11.4, 1.2, 1.12, 0.6, 0],
  ['blossom', 12.4, 13.6, 1.05, 2.4, 1],
  ['blossom', -12.6, 15.6, 0.94, 4.0, 2],
  ['blossom', 11.6, 27.0, 0.9, 1.2, 3],
  ['spruce', -15.2, -3.6, 1.12, 0.3, 10],
  ['spruce', 17.2, -3.2, 1.06, 1.7, 11],
];

function validTreeSpot(x, z, list, spacing, rimOnly) {
  const h = terrainHeight(x, z);
  if (nearWater(x, z, 1.6)) return false;
  if (boulderDistance(x, z) < 2.4) return false;
  if (slopeAt(x, z) < 0.8) return false;
  // no rootless trees poking off the cliff shoulder / face
  const shoulderZ = cliffFootZ(x) + 1.9;
  if (z > shoulderZ - 3.6 && z < 2 && Math.abs(x) < 9.5) return false; // keep the waterfall stage clear
  if (z > shoulderZ - 1.2 && z < 2.4) return false;                     // no trees on the cliff face
  if (rimOnly) {
    if (z > cliffFootZ(x) - 3.2) return false;
    if (h < cliffTopAtX(x) - 1.2) return false;
  }
  // hero sight line: keep the corridor from the camera toward the fall open
  if (Math.abs(x - 2.0) < 3.4 && z > 8 && z < 38) return false;
  // spacing against everything already placed
  for (const t of list) {
    const minD = spacing * 0.5 + t.spacing * 0.5;
    if (Math.hypot(x - t.x, z - t.z) < minD) return false;
  }
  return true;
}

/** @returns array of { species, x, y, z, scale, rotY, seed, spacing } */
export function selectTreePlacements() {
  const rng = makeRng((CONFIG.seed % 100000) + 303);
  const list = [];
  let seed = 500;
  for (const [species, x, z, scale, rotY] of TREE_ANCHORS) {
    list.push({ species, x, y: terrainHeight(x, z) - 0.06, z, scale, rotY, seed: seed++, spacing: 3.6 });
  }
  for (const [species, count, x0, x1, z0, z1, spacing, sMin, sMax] of TREE_ZONES) {
    const rimOnly = z1 < -10;
    let placed = 0;
    for (let tries = 0; tries < count * 60 && placed < count; tries++) {
      const x = x0 + rng() * (x1 - x0);
      const z = z0 + rng() * (z1 - z0);
      if (!validTreeSpot(x, z, list, spacing, rimOnly)) continue;
      // clustered, natural spacing: push oaks away from the very edge of the valley
      const scale = sMin + rng() * (sMax - sMin);
      list.push({
        species, x, y: terrainHeight(x, z) - 0.08, z, scale,
        rotY: rng() * Math.PI * 2, seed: seed++ + Math.floor(rng() * 997), spacing,
      });
      placed++;
    }
  }
  return list;
}

/* ---------------------------------------------------------------- ground cover */

/**
 * Scatter ground-cover roots with a jittered grid inside a rectangle, keeping the
 * ones accepted by `test(x, z, rng)`.
 * @returns array of [x, y, z, rngA, rngB, rngC]
 */
export function scatterGround({ x0, x1, z0, z1, cell, seed, test }) {
  const rng = makeRng(seed);
  const out = [];
  for (let z = z0; z <= z1; z += cell) {
    for (let x = x0; x <= x1; x += cell) {
      const px = x + (rng() - 0.5) * cell * 1.05;
      const pz = z + (rng() - 0.5) * cell * 1.05;
      const r1 = rng(), r2 = rng(), r3 = rng();
      if (test(px, pz, rng)) out.push([px, pz, r1, r2, r3]);
    }
  }
  return out;
}

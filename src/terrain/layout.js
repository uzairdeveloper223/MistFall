/**
 * World layout shared by CPU geometry, scattering and (later) water/vegetation.
 * Everything here is deterministic and derives from CONFIG.world.
 */
import { CONFIG } from '../config.js';
import { clamp, lerp, smoothstep, fract, fbm2, ridged2, valueNoise2 } from '../utils/noise.js';

const W = CONFIG.world;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ water basins */

export function pondDist(x, z) {
  const p = W.pond;
  const dx = (x - p.centerX) / p.radiusX;
  const dz = (z - p.centerZ) / p.radiusZ;
  return Math.sqrt(dx * dx + dz * dz) + 0.045 * fbm2(x * 0.28 + 3.1, z * 0.28 - 1.7, 2, 31);
}

export function streamCenter(z) {
  const s = W.stream;
  return s.centerAmp1 * Math.sin((z - 11.5) * 0.135) + s.centerAmp2 * Math.sin(z * 0.39 + 0.6);
}

export function streamHalfWidth(z) {
  return 5.2 - 2.2 * smoothstep(10.5, 17.0, z) + 1.1 * smoothstep(27, 50, z);
}

export function waterMasks(x, z) {
  const pd = pondDist(x, z);
  const pondCore = smoothstep(1.12, 0.9, pd);
  const pondDeep = smoothstep(1.04, 0.12, pd);
  const cx = streamCenter(z);
  const hw = streamHalfWidth(z);
  const across = Math.abs(x - cx);
  const streamCore = smoothstep(hw + 1.4, hw - 0.5, across) * smoothstep(8.8, 12.8, z);
  const streamDeep = smoothstep(hw + 0.2, hw - 1.3, across) * smoothstep(9.5, 13.5, z);
  return { pd, pondCore, pondDeep, cx, hw, across, streamCore, streamDeep };
}

export function isInWater(x, z) {
  const m = waterMasks(x, z);
  return m.pd < 1.0 || (m.across < m.hw - 0.25 && z > 10.5);
}

/* ------------------------------------------------------------------ cliff profile */

export function cliffTopAtX(x) {
  const c = W.cliff;
  const notch = Math.exp(-Math.pow(x / c.notchWidth, 2));
  return c.topBase + 1.35 * Math.sin(x * 0.26 + 0.6) - c.topNotch * notch + 0.85 * fbm2(x * 0.17, 4.3, 3, 45);
}

export function cliffFootZ(x) {
  const ax = Math.abs(x);
  return W.cliff.footZ - 0.014 * x * x - 0.9 * smoothstep(6, 18, ax);
}

/**
 * Point on the hero overhanging cliff wall.
 * x in [-19.5, 19.5]; v in [0,1] runs from below the pond bed to the plateau lip.
 */
export function heroCliffPoint(x, v) {
  const c = W.cliff;
  const topY = cliffTopAtX(x);
  const bottom = c.bottomY;
  const ax0 = Math.abs(x);
  const vv = clamp(v, 0, 1);

  // lateral warp is strongest mid-face and fades out at the lip so the top meets the terrain cleanly
  const midMask = Math.pow(Math.sin(Math.PI * vv), 0.8);
  const xWarp = x + 0.45 * fbm2(x * 0.24 + 11.3, vv * 2.0 + 3.4, 2, 81) * midMask;
  const ax = Math.abs(xWarp);
  let y = bottom + vv * (topY - bottom);

  const chute = Math.exp(-Math.pow(xWarp / 2.15, 2));
  const sideCurve = 0.0145 * x * x + 1.05 * smoothstep(7, 19, ax0);
  const baseZ = c.baseZ - sideCurve;

  const g = Math.exp(-Math.pow((vv - c.overhangCenterV) / c.overhangWidthV, 2));
  const profile = -c.stepBack * vv + c.overhang * g;
  const bulgeScale = lerp(1.0, 0.4, chute) * (1 + 0.11 * Math.sin(xWarp * 0.43 + 0.8) + 0.085 * fbm2(xWarp * 0.31, 2.3, 2, 82));

  let z = baseZ + profile * bulgeScale;
  // smooth, slightly recessed water chute in the centre of the wall
  z -= 0.6 * chute * smoothstep(0.22, 0.78, vv);

  const fadeChute = lerp(0.2, 1.0, smoothstep(0.9, 2.9, ax));
  const fadeBottom = smoothstep(0.025, 0.13, vv);
  const fadeTop = 1 - 0.45 * smoothstep(0.93, 1.0, vv);
  const dispMask = fadeChute * fadeBottom * fadeTop;

  const macro = fbm2(xWarp * 0.135 + 5.5, y * 0.115 - 2.2, 4, 71);
  const fluteN = valueNoise2(xWarp * 0.36 + 2.3, y * 0.15 + 8.1, 72);
  const flutes = 1 - Math.abs(fluteN);

  // Sedimentary beds ~0.78 m thick (8 per 6.25 m texture tile) with a shallow wobble,
  // so geometry ledges and the baked bedding share one rhythm.
  const phase = y * 1.28 + 0.55 * fbm2(xWarp * 0.14 + 1.0, y * 0.12 + 6.0, 2, 73);
  const strata = Math.tanh(3.0 * Math.sin(phase * TAU)) * 0.22 + (fract(phase) - 0.5) * 0.3;

  // three broken bedding ledges that read as overhanging shelves
  const l1 = Math.exp(-Math.pow((y - (6.4 + 1.1 * Math.sin(xWarp * 0.3 + 0.4))) / 0.55, 2));
  const l2 = Math.exp(-Math.pow((y - (11.6 + 1.0 * Math.sin(xWarp * 0.26 + 1.3))) / 0.62, 2));
  const l3 = Math.exp(-Math.pow((y - (15.1 + 0.8 * Math.sin(xWarp * 0.31 + 2.4))) / 0.46, 2));
  const ledges = l1 * 0.95 + l2 * 0.8 + l3 * 0.6;

  const flank = fbm2(xWarp * 0.42 + 4.1, y * 0.5 + 3.3, 4, 74);

  z += (macro * 1.1 + (flutes - 0.5) * 0.42 + strata * 0.9 + ledges * 1.0 + flank * 0.36) * dispMask;

  // lateral displacement breaks up the grid silhouette without pulling the lip sideways
  const lateral = fbm2(xWarp * 0.19 + 9.1, y * 0.21 + 4.4, 3, 75) * 0.9 * dispMask * midMask;
  y += valueNoise2(xWarp * 0.21 + 1.7, vv * 3.1 + 7.2, 76) * 0.32 * dispMask * midMask;

  return { x: xWarp + lateral, y, z };
}

/* ------------------------------------------------------------------ terrain height */

export function terrainHeight(x, z) {
  const ax = Math.abs(x);

  // softly rolling valley floor
  const floor = 0.78 + 0.22 * fbm2(x * 0.095 + 1.7, z * 0.095 - 0.4, 3, 3) + 0.08 * fbm2(x * 0.45, z * 0.45, 2, 4);

  // enclosing valley walls + mountains. Kept low and stepped back so the 17° golden-hour
  // sun (from +X/+Z) clears the right wall and actually reaches the pond and cliff foot.
  const sideNoise = 0.5 + 0.5 * fbm2(x * 0.055 + 5.2, z * 0.065 + 9.1, 4, 21);
  const ridge = ridged2(x * 0.085 + 3.1, z * 0.085 - 2.4, 3, 22);
  const side = 3.0 * smoothstep(10.5, 18.5, ax)
    + 14.5 * Math.pow(smoothstep(19, 48, ax), 1.35) * (0.72 + 0.4 * sideNoise)
    + ridge * 1.4 * smoothstep(20, 36, ax);

  // the amphitheatre cliff behind the fall
  const foot = cliffFootZ(x);
  const wf = smoothstep(foot + 2.0, foot - 2.15, z);
  const top = cliffTopAtX(x) + 1.35 * fbm2(x * 0.08 + 2.0, z * 0.08 - 6.0, 3, 43) * smoothstep(-12, -30, z);
  const wall = top * wf;

  // taller peaks receding behind the cliff
  const back = smoothstep(-27, -44, z) * (
    9 + 14 * (0.5 + 0.5 * ridged2(x * 0.06 + 7, z * 0.06 + 1, 3, 51))
    + 7 * Math.max(0, Math.sin(x * 0.12 + 1.2))
    + 5 * fbm2(x * 0.05, z * 0.05, 2, 52)
  );

  let h = floor + side + wall + back;

  // carve the pond and stream channel
  const m = waterMasks(x, z);
  const bedNoise = fbm2(x * 0.55 + 3, z * 0.55 + 8, 3, 61) * 0.16 + 0.06 * Math.sin(x * 1.3 + z * 0.7);
  const pondTarget = -0.2 - 1.92 * m.pondDeep + bedNoise * (0.45 + m.pondDeep);
  h = lerp(h, pondTarget, m.pondCore);

  const streamTarget = -0.2 - 0.55 * m.streamDeep + 0.085 * fbm2(x * 1.1, z * 0.9, 2, 62);
  h = lerp(h, streamTarget, m.streamCore);

  return h;
}

/** Approximate surface normal from the height function (used for placement). */
export function terrainNormal(x, z, eps = 0.35) {
  const hL = terrainHeight(x - eps, z), hR = terrainHeight(x + eps, z);
  const hD = terrainHeight(x, z - eps), hU = terrainHeight(x, z + eps);
  const nx = hL - hR, ny = 2 * eps, nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

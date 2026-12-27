/**
 * Procedural sedimentary-rock texture set baked once at startup.
 *
 * Produces tileable albedo, tangent-space normal and packed ORMH
 * (R = ambient occlusion, G = roughness, B = height, A = 1) DataTextures.
 * The bake is pure CPU JS so it works identically on every WebGPU backend.
 *
 * Design notes (see .agents/skills/threejs-terrain-and-landscapes):
 *  - the tile is ~6 m of layered limestone/sandstone: ~0.75 m beds, thin
 *    vertical joints and fine mineral grain rather than big cell "cobbles";
 *  - joints are discontinuous (only present in some beds) and narrow, so they
 *    read as fractures instead of a Voronoi diagram;
 *  - every colour, height, roughness and AO channel is driven by the same
 *    strata / fracture / grain fields.
 */
import * as THREE from 'three/webgpu';
import { clamp, lerp, smoothstep, hash1, hash2 } from '../utils/noise.js';

const TAU = Math.PI * 2;
const wrapi = (i, p) => ((i % p) + p) % p;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/* ---------- periodic noise primitives, u/v in [0,1), freq is an integer ---------- */

function tileNoise(u, v, fu, fv, seed) {
  const x = u * fu, y = v * fv;
  const xi = Math.floor(x), yi = Math.floor(y);
  const tx = x - xi, ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const x0 = wrapi(xi, fu), x1 = wrapi(xi + 1, fu);
  const y0 = wrapi(yi, fv), y1 = wrapi(yi + 1, fv);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy) * 2 - 1;
}

function tileFbm(u, v, fu, fv, octaves, seed, gain = 0.5) {
  let amp = 0.5, sum = 0, norm = 0, x = fu, y = fv;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u + i * 0.137, v + i * 0.291, x, y, seed + i * 53);
    norm += amp;
    amp *= gain;
    x *= 2; y *= 2;
  }
  return sum / norm;
}

/** Periodic anisotropic Voronoi: returns nearest and second-nearest cell distances. */
function tileVoronoi(u, v, fu, fv, seed) {
  const x = u * fu, y = v * fv;
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = xi + ox, cy = yi + oy;
      const wx = wrapi(cx, fu), wy = wrapi(cy, fv);
      const px = cx + 0.14 + 0.72 * hash2(wx, wy, seed);
      const py = cy + 0.14 + 0.72 * hash2(wx, wy, seed + 17);
      const dx = px - x, dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < f1) { f2 = f1; f1 = d; id = wx + wy * fu; }
      else if (d < f2) { f2 = d; }
    }
  }
  return { f1: Math.sqrt(f1), f2: Math.sqrt(f2), id };
}

function finishTexture(data, size, colorSpace, anisotropy = 8) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- palette (sRGB bytes) ---------- */

// Weathered limestone / sandstone: cool grey → warm ochre → pale buff.
const PALETTE = [
  [70, 66, 62],    // 0.00 dark slate
  [88, 84, 78],    // 0.25 grey-brown
  [106, 99, 90],   // 0.50 warm grey sandstone
  [124, 116, 103], // 0.75 pale ochre-grey
  [148, 138, 121], // 1.00 weathered buff
];

function paletteAt(t) {
  const x = clamp(t, 0, 1) * (PALETTE.length - 1);
  const i = Math.min(Math.floor(x), PALETTE.length - 2);
  return mix3(PALETTE[i], PALETTE[i + 1], x - i);
}

export function bakeRockTextures(size = 512, seed = 7) {
  const count = size * size;
  const albedo = new Uint8Array(count * 4);
  const normal = new Uint8Array(count * 4);
  const ormh = new Uint8Array(count * 4);
  const height = new Float32Array(count);
  const aoRaw = new Float32Array(count);
  const roughRaw = new Float32Array(count);

  const bands = 8; // 8 beds per tile
  const veinCol = [196, 188, 170];

  for (let py = 0; py < size; py++) {
    const v = (py + 0.5) / size;
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const idx = py * size + px;

      /* ---------- folded sedimentary beds ---------- */
      // Beds stay nearly planar: only a broad, shallow warp so the strata read as
      // horizontal limestone layers instead of draped ribbons (terrain-rock-and-ground-contact).
      const fold = tileFbm(u, v, 1, 1, 3, seed + 11);       // gentle folding of the whole sequence
      const ripple = tileFbm(u, v, 4, 2, 3, seed + 12);     // small undulation of bed boundaries
      const s = v * bands + fold * 0.42 + ripple * 0.08 + 0.06 * Math.sin(u * TAU + 0.9);
      const layer = Math.floor(s);
      const f = s - layer;
      const layerIdx = wrapi(layer, bands);
      const layerTone = hash1(layerIdx, seed + 21);          // colour of this bed
      const layerDepth = hash1(layerIdx, seed + 22);         // how recessed / resistant the bed is
      const layerLon = (hash2(layerIdx, 5, seed + 23) + 0.5) * TAU; // bright sin(u * TAU + layerLon)

      // crisp bedding seam between two beds
      const seam = smoothstep(0.0, 0.04, f) * smoothstep(1.0, 0.96, f);
      // stepped relief of a single bed: bench on the lower part, riser toward the top
      const riser = smoothstep(0.18, 0.86, f + 0.1 * Math.sin(u * TAU + layerLon));
      // thin internal laminations
      const lamina = 0.5 + 0.5 * Math.sin(f * TAU * 3 + layerLon + ripple * 2.0);

      /* ---------- base colour ---------- */
      const warm = 0.5 + 0.5 * tileFbm(u + 0.31, v, 3, 2, 3, seed + 25);
      const tone = clamp(0.12 + layerTone * 0.5 + warm * 0.42, 0, 1);
      let col = paletteAt(tone);
      // within-bed gradient: slightly lighter at the top of the bed, darker at the base
      const grad = 0.93 + 0.12 * f;
      const bedShade = (0.9 + 0.1 * seam) * grad * (0.97 + 0.05 * lamina);
      col = [col[0] * bedShade, col[1] * bedShade, col[2] * bedShade];

      /* ---------- vertical joints (tall, narrow Voronoi cells) ---------- */
      const vorA = tileVoronoi(u + 0.04 * fold, v + 0.015 * ripple, 4, 2, seed + 31);
      const jointMaskA = smoothstep(0.35, 0.62, tileFbm(u, v, 3, 3, 2, seed + 33) * 0.5 + 0.5 + (layerDepth - 0.5) * 0.5);
      const jointA = smoothstep(0.034, 0.0, vorA.f2 - vorA.f1) * jointMaskA;
      const cellTint = hash1(vorA.id, seed + 34);
      // small per-block tonal drift keeps joints from slicing a uniform wall
      col = col.map((c, k) => c * (0.94 + 0.12 * cellTint) * (k === 2 ? 1.02 : 1));
      col = mix3(col, [38, 36, 34], jointA * 0.55);

      // finer secondary cracks, also patchy
      const vorB = tileVoronoi(u + 0.2, v + 0.07, 7, 4, seed + 37);
      const jointMaskB = smoothstep(0.5, 0.7, tileFbm(u + 0.4, v + 0.2, 5, 4, 2, seed + 38) * 0.5 + 0.5);
      const jointB = smoothstep(0.026, 0.0, vorB.f2 - vorB.f1) * jointMaskB;
      col = mix3(col, [46, 43, 40], jointB * 0.4);

      /* ---------- calcite veining, sparse and thin ---------- */
      const veinWarp = tileFbm(u + 0.14 * Math.sin(v * TAU), v + 0.04 * Math.sin(u * TAU * 2), 4, 4, 3, seed + 41);
      const veinLine = Math.abs(veinWarp - 0.08);
      const veinMask = smoothstep(0.55, 0.75, tileFbm(u, v, 5, 3, 2, seed + 43) * 0.5 + 0.5);
      const vein = smoothstep(0.022, 0.0, veinLine) * veinMask;
      col = mix3(col, veinCol, vein * 0.4 * (0.5 + 0.5 * seam));

      /* ---------- mineral mottling, stains and grain ---------- */
      const mott = tileFbm(u, v, 10, 10, 4, seed + 51);
      const fine = tileFbm(u, v, 28, 28, 3, seed + 52);
      const drift = tileFbm(u + 0.4, v + 0.2, 2, 2, 2, seed + 53);
      const grainMul = 1 + mott * 0.08 + fine * 0.05;
      col = [
        col[0] * grainMul * (1 + drift * 0.06),
        col[1] * grainMul,
        col[2] * grainMul * (1 - drift * 0.07),
      ];
      // damp, dark runoff streaks hanging below seams
      const streakN = tileFbm(u, v, 14, 2, 3, seed + 56);
      const streak = smoothstep(0.12, 0.5, streakN) * smoothstep(0.42, 0.0, f) * 0.24;
      col = col.map((c) => c * (1 - streak));
      // faint rust / iron staining
      const rust = smoothstep(0.3, 0.62, tileFbm(u + 0.7, v + 0.1, 4, 3, 3, seed + 55));
      col = mix3(col, [134, 100, 68], rust * 0.1 * (0.5 + 0.5 * lamina));

      const o = idx * 4;
      albedo[o] = clamp(col[0], 0, 255);
      albedo[o + 1] = clamp(col[1], 0, 255);
      albedo[o + 2] = clamp(col[2], 0, 255);
      albedo[o + 3] = 255;

      /* ---------- height field (shared by normal, POM, AO) ---------- */
      const bedRelief = (0.5 - layerDepth) * 0.16 + (riser - 0.5) * 0.2 + (lamina - 0.5) * 0.035;
      const grain = tileFbm(u, v, 26, 26, 4, seed + 61) * 0.06 + tileFbm(u, v, 64, 64, 2, seed + 62) * 0.028;
      let h = 0.5 + bedRelief + grain + (cellTint - 0.5) * 0.07 + (seam - 0.5) * 0.1
        - jointA * 0.26 - jointB * 0.14 + vein * 0.06 - streak * 0.04;
      h = clamp(h, 0, 1);
      height[idx] = h;

      /* ---------- roughness / AO ---------- */
      roughRaw[idx] = clamp(
        0.8 + 0.1 * (0.5 - grain * 3) + 0.1 * jointA + 0.06 * jointB + 0.05 * (1 - seam) - vein * 0.1 + (layerTone - 0.5) * 0.08,
        0.58, 0.97,
      );
      aoRaw[idx] = clamp(0.72 + 0.3 * h - jointA * 0.3 - jointB * 0.14 - streak * 0.1, 0.34, 1);
    }
  }

  /* ---------- tangent-space normals + packed ORMH ---------- */
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < count; i++) { if (height[i] < hMin) hMin = height[i]; if (height[i] > hMax) hMax = height[i]; }
  const hInv = 1 / Math.max(hMax - hMin, 1e-5);
  const strength = size * 0.015;

  for (let py = 0; py < size; py++) {
    const ym = wrapi(py - 1, size), yp = wrapi(py + 1, size);
    for (let px = 0; px < size; px++) {
      const xm = wrapi(px - 1, size), xp = wrapi(px + 1, size);
      const idx = py * size + px;
      const hC = (height[idx] - hMin) * hInv;
      const hL = (height[py * size + xm] - hMin) * hInv;
      const hR = (height[py * size + xp] - hMin) * hInv;
      const hD = (height[ym * size + px] - hMin) * hInv;
      const hU = (height[yp * size + px] - hMin) * hInv;
      // texture space here is u = column, v = row (DataTexture is not flipped),
      // so the tangent normal is normalize(-dh/du, -dh/dv, 1)
      const dx = (hR - hL) * strength;
      const dy = (hU - hD) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = idx * 4;
      normal[o] = clamp((-dx * inv * 0.5 + 0.5) * 255, 0, 255);
      normal[o + 1] = clamp((-dy * inv * 0.5 + 0.5) * 255, 0, 255);
      normal[o + 2] = clamp((inv * 0.5 + 0.5) * 255, 0, 255);
      normal[o + 3] = 255;

      ormh[o] = clamp(aoRaw[idx] * 255, 0, 255);
      ormh[o + 1] = clamp(roughRaw[idx] * 255, 0, 255);
      ormh[o + 2] = clamp(hC * 255, 0, 255);
      ormh[o + 3] = 255;
    }
  }

  return {
    albedo: finishTexture(albedo, size, THREE.SRGBColorSpace),
    normal: finishTexture(normal, size, THREE.NoColorSpace),
    ormh: finishTexture(ormh, size, THREE.NoColorSpace),
  };
}

/**
 * Ground cover: meadow grass, wildflowers, reeds, ferns and water lilies.
 *
 * Everything here is instanced (one draw call per layer). Wind is a rooted circular-arc
 * bend computed in the vertex stage from the shared gust field: zero displacement at the
 * root, growing as t^1.5 along the blade, with tip flutter and no camera clearing disc.
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, DoubleSide } from 'three/webgpu';
import {
  vec3, float, texture, uv, attribute, uniform,
  positionGeometry, positionLocal, positionWorld, normalWorld, cameraPosition,
  sin, cos, dot, clamp, mix, max, pow, smoothstep, step,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, clamp as clampJS, lerp, fract } from '../utils/noise.js';
import { terrainHeight, waterMasks } from '../terrain/layout.js';
import { gustAt, WIND_DIR, WIND_SIDE } from './wind.js';
import { nearWater, boulderDistance, slopeAt, lushnessAt, scatterGround } from './placement.js';
import { createSssLight } from './nightLight.js';

const V = CONFIG.vegetation;

/* ================================================================ geometry builders */

/** Clump of tapered grass blades (local units: height = 1, root at y = 0). */
function buildBladeClumpGeometry({ blades, width, lean, heightSpread, radius, seed }) {
  const rng = makeRng(seed);
  const pos = [], nrm = [], uvs = [], prm = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const phi = (b / blades) * Math.PI * 2 + rng() * 1.4;
    const bx = Math.cos(phi) * radius * (0.3 + rng() * 0.7);
    const bz = Math.sin(phi) * radius * (0.3 + rng() * 0.7);
    const yaw = phi + Math.PI * 0.5 + (rng() - 0.5) * 1.1;
    const hk = 1 - heightSpread * 0.5 + rng() * heightSpread;
    const w = width * (0.75 + rng() * 0.5);
    const ln = lean * (0.6 + rng() * 0.8);
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const sx = -dz, sz = dx; // across the blade
    const base = pos.length / 3;
    const rings = [0, 0.5, 1.0];
    for (let r = 0; r < rings.length; r++) {
      const t = rings[r];
      const cx = bx + dx * ln * t * t, cz = bz + dz * ln * t * t;
      const halfW = w * 0.5 * (1 - 0.88 * t);
      const cy = hk * t * (1 - 0.12 * ln * t);
      for (const s of [-1, 1]) {
        pos.push(cx + sx * halfW * s, cy, cz + sz * halfW * s);
        const nx = dx * 0.3, ny = 1, nz = dz * 0.3;
        const l = Math.hypot(nx, ny, nz);
        nrm.push(nx / l, ny / l, nz / l);
        uvs.push(s < 0 ? 0 : 1, t);
        prm.push(t);
      }
      if (r > 0) {
        const p = base + (r - 1) * 2;
        idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aParam', new THREE.Float32BufferAttribute(prm, 1));
  g.setIndex(idx);
  return g;
}

/** Flower stem: two crossed narrow quads from y = 0 to y = 0.94. */
function buildStemGeometry(height = 0.94) {
  const pos = [], nrm = [], uvs = [], prm = [], idx = [];
  const quads = [[1, 0], [0, 1]];
  for (const [ax, az] of quads) {
    const b = pos.length / 3;
    const w = 0.016;
    for (let r = 0; r < 2; r++) {
      const t = r;
      for (const s of [-1, 1]) {
        pos.push(ax * w * s, height * t, az * w * s);
        nrm.push(ax, 0.3, az);
        uvs.push(s < 0 ? 0 : 1, t);
        prm.push(t * height);
      }
    }
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aParam', new THREE.Float32BufferAttribute(prm, 1));
  g.setIndex(idx);
  return g;
}

/** Flower head: a slightly cupped horizontal petal card sitting at the stem tip. */
function buildPetalHeadGeometry(y = 0.94, size = 0.5, tilt = 0.3) {
  const pos = [], nrm = [], uvs = [], prm = [], idx = [];
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const corners = [[-0.5, 0.0, -0.5], [0.5, 0.0, -0.5], [0.5, 0.0, 0.5], [-0.5, 0.0, 0.5]];
  const yLift = [0.02, 0.02, -0.03, -0.03]; // gentle cup
  for (let i = 0; i < 4; i++) {
    const [cx, , cz] = corners[i];
    const lx = cx * size, lz = cz * size;
    pos.push(lx, y + lz * s + yLift[i], lz * c);
    nrm.push(0, 1, 0.15);
    uvs.push(cx + 0.5, 0.5 - cz);
    prm.push(1.0);
  }
  idx.push(0, 1, 2, 0, 2, 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aParam', new THREE.Float32BufferAttribute(prm, 1));
  g.setIndex(idx);
  return g;
}

/** Fern: rosette of arching frond strips (local height ≈ 1, fronds spread outward). */
function buildFernGeometry(seed, fronds = 7) {
  const rng = makeRng(seed);
  const pos = [], nrm = [], uvs = [], prm = [], idx = [];
  const segs = 4;
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const dx = Math.cos(az), dz = Math.sin(az);
    const sx = -dz, sz = dx;
    const len = 0.75 + rng() * 0.3;
    const rise = 0.62 + rng() * 0.25;
    const base = pos.length / 3;
    for (let r = 0; r <= segs; r++) {
      const t = r / segs;
      const out = len * (t - 0.12 * t * t);
      const y = Math.sin(t * Math.PI * 0.62) * rise * (0.92 + 0.1 * rng());
      const halfW = 0.14 * (0.55 + 0.75 * Math.sin(Math.min(1, t * 1.05) * Math.PI));
      // frond tips droop
      const yy = y - 0.22 * Math.max(0, t - 0.72) * len;
      for (const s of [-1, 1]) {
        pos.push(dx * out + sx * halfW * s, yy, dz * out + sz * halfW * s);
        nrm.push(dx * 0.3, 0.95, dz * 0.3);
        uvs.push(s < 0 ? 0 : 1, t);
        prm.push(t);
      }
      if (r > 0) {
        const p = base + (r - 1) * 2;
        idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? v : v)), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aParam', new THREE.Float32BufferAttribute(prm, 1));
  g.setIndex(idx);
  return g;
}

/** Lily pad: flat 12-gon disc with a V notch, lying on the water plane. */
function buildPadGeometry() {
  const pos = [0, 0, 0], nrm = [0, 1, 0], uvs = [0.5, 0.5], prm = [0], idx = [];
  const n = 14, notch = 0.55;
  for (let i = 0; i <= n; i++) {
    const a = notch * 0.5 + (i / n) * (Math.PI * 2 - notch);
    const r = 1.0 + 0.05 * Math.sin(a * 3.0);
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    nrm.push(0, 1, 0);
    uvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
    prm.push(0);
    if (i > 0) idx.push(0, i, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aParam', new THREE.Float32BufferAttribute(prm, 1));
  g.setIndex(idx);
  return g;
}

/* ================================================================ materials */

/** Circular-arc rooted bend in blade-local space (TSL), shared by grass/reeds/flowers/ferns. */
function rootedBend(wind, { arc, flutter, flutterSpeed }) {
  const t = attribute('aParam', 'float');
  const origin = attribute('aOrigin', 'vec3');
  // aXform packs (cos yaw, sin yaw, seed) so a winded textured instance stays within
  // WebGPU's 8 vertex-buffer limit (position, normal, uv, aParam, aOrigin, aXform, aTint, matrix)
  const xf = attribute('aXform', 'vec3');
  const facing = xf.xy;
  const seed = xf.z;
  // `positionLocal` already includes the instance matrix (three applies instancing before
  // positionNode); `positionGeometry` stays the raw blade-local vertex used for the arc.
  const p = positionLocal;
  const pg = positionGeometry;
  // per-blade phase jitter from the root position so neighbours never move in lockstep
  const g = gustAt(wind, origin.x, origin.z, seed.mul(1.9));
  const phase = clamp(wind.uStrength.mul(g.mul(0.86).add(0.2)).mul(arc), 0.0, 1.46);
  const shaped = pow(t, 1.5);
  const a = phase.mul(shaped);
  const radius = float(1.0).div(max(phase, 0.001));
  const reach = radius.mul(float(1.0).sub(cos(a)));
  // blade height in unit local coordinates (1 for grass/ferns, 0.94 for flower stems)
  const drop = radius.mul(sin(a)).sub(pg.y);
  const flPhase = wind.uTime.mul(flutterSpeed).add(seed.mul(37.0)).add(origin.x.mul(0.85));
  const fl = sin(flPhase).mul(t.mul(t)).mul(flutter).mul(0.085).mul(wind.uStrength);
  const wx = reach.mul(WIND_DIR[0]).add(fl.mul(WIND_SIDE[0]));
  const wz = reach.mul(WIND_DIR[1]).add(fl.mul(WIND_SIDE[1]));
  // rotate the world offset back into blade-local space (instance rotation is yaw only)
  const lx = wx.mul(facing.x).sub(wz.mul(facing.y));
  const lz = wx.mul(facing.y).add(wz.mul(facing.x));
  return p.add(vec3(lx, drop, lz));
}

function grassLikeMaterial(wind, sunDir, sunColor, { name, arc, flutter, flutterSpeed, root, tip, translucency, rough = 0.86, patchScale = 0.22, tintGain = 1.0 }) {
  const mat = new MeshStandardNodeMaterial();
  mat.name = name;
  mat.side = DoubleSide;
  mat.roughness = rough;
  mat.metalness = 0;
  const t = attribute('aParam', 'float');
  const origin = attribute('aOrigin', 'vec3');
  const tint = attribute('aTint', 'vec3');
  const rootC = vec3(root[0], root[1], root[2]);
  const tipC = vec3(tip[0], tip[1], tip[2]);
  // macro patches drift across the meadow so the turf is never one flat green
  const patch = smoothstep(-0.25, 0.3, sin(origin.x.mul(patchScale).add(1.3)).mul(cos(origin.z.mul(patchScale * 0.8).sub(0.4))));
  const col = mix(rootC, tipC, pow(t, 0.8)).mul(mix(float(0.78), float(1.12), patch)).mul(tint).mul(tintGain);
  mat.colorNode = col;
  mat.positionNode = rootedBend(wind, { arc, flutter, flutterSpeed });
  // sun shining through the blades and petals (shared sun direction/colour from the sky)
  const viewDir = cameraPosition.sub(positionWorld).normalize();
  const sunGlow = uniform(sunDir.clone().normalize());
  const sunCol = createSssLight(sunColor);
  const glow = clamp(dot(viewDir.negate(), sunGlow).mul(0.6).add(0.4), 0.0, 1.0);
  mat.emissiveNode = col.mul(sunCol).mul(glow).mul(t).mul(translucency);
  return mat;
}

function petalMaterial(wind, petals, { arc, flutter, flutterSpeed, alphaTest = 0.35, gain = 1.0 }) {
  const mat = new MeshStandardNodeMaterial();
  mat.name = 'MistFallFlowerPetals';
  mat.side = DoubleSide;
  mat.roughness = 0.72;
  mat.metalness = 0;
  mat.map = petals;
  mat.alphaTest = alphaTest;
  const tex = texture(petals, uv());
  const tint = attribute('aTint', 'vec3');
  const col = vec3(tex.rgb).mul(tint).mul(gain);
  mat.colorNode = col;
  // petals are thin and translucent: a little self-glow keeps their colour vivid when backlit
  mat.emissiveNode = col.mul(0.26);
  mat.opacityNode = tex.a;
  mat.maskNode = tex.a.sub(alphaTest);
  mat.positionNode = rootedBend(wind, { arc, flutter, flutterSpeed });
  return mat;
}

/* ================================================================ instancing helper */

function makeInstanced(name, geometry, material, items, { castShadow = false, receiveShadow = true, yScaleIsHeight = true } = {}) {
  const count = items.length;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;

  const aOrigin = new Float32Array(count * 3);
  const aXform = new Float32Array(count * 3);
  const aTint = new Float32Array(count * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const posV = new THREE.Vector3();
  const sclV = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const it = items[i];
    const c = Math.cos(it.rotY), s = Math.sin(it.rotY);
    q.setFromAxisAngle(Y, it.rotY);
    posV.set(it.x, it.y, it.z);
    sclV.set(it.sx, it.sy, it.sz);
    m.compose(posV, q, sclV);
    mesh.setMatrixAt(i, m);
    aOrigin[i * 3] = it.x; aOrigin[i * 3 + 1] = it.y; aOrigin[i * 3 + 2] = it.z;
    aXform[i * 3] = c; aXform[i * 3 + 1] = s; aXform[i * 3 + 2] = it.seed;
    const t = it.tint || [1, 1, 1];
    aTint[i * 3] = t[0]; aTint[i * 3 + 1] = t[1]; aTint[i * 3 + 2] = t[2];
  }
  mesh.instanceMatrix.needsUpdate = true;
  geometry.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(aOrigin, 3));
  geometry.setAttribute('aXform', new THREE.InstancedBufferAttribute(aXform, 3));
  geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(aTint, 3));
  mesh.computeBoundingSphere();
  mesh.frustumCulled = false; // wind-displaced instances: the bounding sphere is only an approximation
  return mesh;
}

/* ================================================================ builders */

export function createGroundCover({ wind, petalsTex, frondTex, sunDir, sunColor }) {
  const G = V.grass, R = V.reeds, F = V.flowers, FE = V.ferns, LI = V.lilies;
  const group = new THREE.Group();
  group.name = 'MistFallGroundCover';
  const stats = {};
  // anchor points handed to Stage 4 creatures (butterflies perch around open flower heads)
  const sites = { flowers: [], lilies: [], reeds: [] };

  /* -------- meadow grass */
  {
    const seed = 4101;
    const roots = scatterGround({
      x0: G.x0, x1: G.x1, z0: G.z0, z1: G.z1, cell: G.cell, seed,
      test: (x, z, rng) => {
        const lush = lushnessAt(x, z);
        if (lush < G.minLush) return false;
        if (nearWater(x, z, 0.2)) return false;
        if (boulderDistance(x, z) < 0.12) return false;
        if (slopeAt(x, z) < 0.7) return false;
        return rng() < 0.3 + 0.68 * ((lush - G.minLush) / (1 - G.minLush));
      },
    });
    const items = roots.map(([x, z, r1, r2, r3]) => {
      const h = G.height[0] + (G.height[1] - G.height[0]) * r1;
      const wv = G.widthVar[0] + (G.widthVar[1] - G.widthVar[0]) * r2;
      // turquoise-deep to warm straw-green tint per clump
      const warm = r3 * r3;
      return {
        x, y: terrainHeight(x, z) - 0.02, z, rotY: r3 * Math.PI * 2,
        sx: h * wv, sy: h, sz: h * wv, seed: fract(r2 * 7.31 + r1 * 3.17),
        tint: [lerp(0.78, 1.16, warm), lerp(0.94, 1.04, r2), lerp(0.7, 0.82, warm)],
      };
    });
    const geo = buildBladeClumpGeometry({ blades: G.blades, width: G.bladeWidth, lean: 0.3, heightSpread: 0.32, radius: 0.07, seed: 31 });
    const mat = grassLikeMaterial(wind, sunDir, sunColor, {
      name: 'MistFallGrass', arc: V.wind.grassArc, flutter: V.wind.grassFlutter, flutterSpeed: V.wind.grassFlutterSpeed,
      root: G.rootColor, tip: G.tipColor, translucency: G.translucency, rough: 0.88, patchScale: 0.21,
    });
    const mesh = makeInstanced('MeadowGrass', geo, mat, items);
    group.add(mesh);
    stats.grass = { count: items.length, tris: items.length * (G.blades * 4) };
  }

  /* -------- reeds along the water edge */
  {
    const items = [];
    const rng = makeRng(5233);
    // walk the shoreline: sample around the pond ellipse and both stream banks
    for (let i = 0; i < R.tries; i++) {
      const z = R.z0 + rng() * (R.z1 - R.z0);
      const m = waterMasks(0, z);
      let x, ok = false;
      if (rng() < 0.45 && z < 11.5) {
        // pond rim
        const a = rng() * Math.PI * 2;
        x = Math.cos(a) * 9.9; const zz = 4.2 + Math.sin(a) * 9.2;
        if (zz < R.z0 || zz > R.z1) continue;
        const mm = waterMasks(x, zz);
        if (mm.pd > 0.93 && mm.pd < 1.07 && boulderDistance(x, zz) > 0.3) {
          items.push([x, zz, rng(), rng(), rng()]); ok = true;
        }
        continue;
      }
      if (z > 9.5 && z < 46) {
        const side = rng() < 0.5 ? -1 : 1;
        const off = (rng() - 0.35) * 1.5;
        x = m.cx + side * (m.hw + off);
        if (Math.abs(x) < 9.5 || boulderDistance(x, z) > 0.35) { items.push([x, z, rng(), rng(), rng()]); ok = true; }
      }
      if (!ok) continue;
    }
    const list = items.slice(0, R.count).map(([x, z, r1, r2, r3]) => {
      const h = R.height[0] + (R.height[1] - R.height[0]) * r1;
      return {
        x, y: Math.min(terrainHeight(x, z), 0.05) - 0.03, z, rotY: r3 * Math.PI * 2,
        sx: h * 0.9, sy: h, sz: h * 0.9, seed: fract(r1 * 5.7 + r2 * 2.3),
        tint: [lerp(0.8, 1.08, r3), lerp(0.92, 1.06, r1), lerp(0.68, 0.84, r3)],
      };
    });
    const geo = buildBladeClumpGeometry({ blades: R.blades, width: R.bladeWidth, lean: 0.16, heightSpread: 0.35, radius: 0.06, seed: 47 });
    const mat = grassLikeMaterial(wind, sunDir, sunColor, {
      name: 'MistFallReeds', arc: R.arc, flutter: V.wind.grassFlutter * 0.7, flutterSpeed: V.wind.grassFlutterSpeed * 0.8,
      root: R.rootColor, tip: R.tipColor, translucency: R.translucency, rough: 0.8, patchScale: 0.4,
    });
    const mesh = makeInstanced('Reeds', geo, mat, list);
    group.add(mesh);
    stats.reeds = { count: list.length, tris: list.length * (R.blades * 4) };
    for (const it of list) sites.reeds.push({ x: it.x, y: it.y + it.sy * 0.75, z: it.z });
  }

  /* -------- wildflowers: stems + petal heads */
  {
    const seed = 6103;
    const palette = F.palette;
    const roots = scatterGround({
      x0: F.x0, x1: F.x1, z0: F.z0, z1: F.z1, cell: F.cell, seed,
      test: (x, z, rng) => {
        const lush = lushnessAt(x, z);
        if (lush < F.minLush) return false;
        if (nearWater(x, z, 0.35)) return false;
        if (boulderDistance(x, z) < 0.25) return false;
        if (slopeAt(x, z) < 0.78) return false;
        // drift pattern: flowers cluster in bands rather than uniform scatter
        const drift = Math.sin(x * 0.42 + 1.1) * Math.sin(z * 0.36 - 0.6);
        return rng() < (0.22 + 0.5 * Math.max(0, drift)) * (0.5 + 0.5 * lush);
      },
    });
    const list = roots.slice(0, F.maxCount).map(([x, z, r1, r2, r3]) => {
      const h = F.height[0] + (F.height[1] - F.height[0]) * r1;
      const c = palette[Math.floor(r2 * palette.length) % palette.length];
      const v = 0.86 + r3 * 0.28;
      return {
        x, y: terrainHeight(x, z) - 0.02, z, rotY: r3 * Math.PI * 2,
        sx: h * 1.25, sy: h, sz: h * 1.25, seed: fract(r1 * 9.1 + r2 * 4.3),
        tint: [c[0] * v, c[1] * v, c[2] * v], tintStem: [0.85 + r1 * 0.3, 0.95 + r2 * 0.15, 0.8],
      };
    });
    const stemGeo = buildStemGeometry(0.94);
    const stemMat = grassLikeMaterial(wind, sunDir, sunColor, {
      name: 'MistFallFlowerStems', arc: V.wind.grassArc * 0.72, flutter: 0.5, flutterSpeed: V.wind.grassFlutterSpeed * 0.7,
      root: [0.045, 0.08, 0.028], tip: [0.13, 0.22, 0.06], translucency: 0.12, rough: 0.85, patchScale: 0.5,
    });
    // stems use the instance tint too (slight green variation)
    const stemList = list.map((it) => ({ ...it, tint: it.tintStem }));
    const stems = makeInstanced('FlowerStems', stemGeo, stemMat, stemList);
    // tilted ~49° from horizontal so the blossom face reads from low and high viewpoints
    const petalGeo = buildPetalHeadGeometry(0.94, F.headSize, 0.85);
    const petalMat = petalMaterial(wind, petalsTex, { arc: V.wind.grassArc * 0.72, flutter: 0.8, flutterSpeed: V.wind.grassFlutterSpeed * 0.7 });
    const heads = makeInstanced('FlowerHeads', petalGeo, petalMat, list);
    group.add(stems, heads);
    stats.flowers = { count: list.length, tris: list.length * 6 };
    for (const it of list) sites.flowers.push({ x: it.x, y: it.y + it.sy * 0.95, z: it.z });
  }

  /* -------- ferns near boulders, banks and the cliff foot */
  {
    const items = [];
    const rng = makeRng(7411);
    for (let i = 0; i < FE.tries; i++) {
      const x = FE.x0 + rng() * (FE.x1 - FE.x0);
      const z = FE.z0 + rng() * (FE.z1 - FE.z0);
      const bd = boulderDistance(x, z);
      const cliffFoot = z < -3.0 && Math.abs(x) < 15;
      let p = 0;
      if (bd > 0.25 && bd < 2.4) p = 0.75;
      else if (cliffFoot) p = 0.45;
      else if (lushnessAt(x, z) > 0.55) p = 0.05;
      if (rng() > p) continue;
      if (nearWater(x, z, 0.3)) continue;
      if (slopeAt(x, z) < 0.55) continue;
      items.push([x, z, rng(), rng(), rng()]);
      if (items.length >= FE.count) break;
    }
    const list = items.map(([x, z, r1, r2, r3]) => {
      const s = FE.size[0] + (FE.size[1] - FE.size[0]) * r1;
      return {
        x, y: terrainHeight(x, z) - 0.03, z, rotY: r2 * Math.PI * 2,
        sx: s, sy: s * 0.92, sz: s, seed: fract(r2 * 6.1 + r3 * 3.3),
        tint: [0.82 + r3 * 0.3, 0.9 + r1 * 0.18, 0.78 + r2 * 0.2],
      };
    });
    const geo = buildFernGeometry(59, FE.fronds);
    const mat = new MeshStandardNodeMaterial();
    mat.name = 'MistFallFerns';
    mat.side = DoubleSide;
    mat.roughness = 0.8;
    mat.metalness = 0;
    mat.map = frondTex;
    mat.alphaTest = 0.3;
    const tex = texture(frondTex, uv());
    const tint = attribute('aTint', 'vec3');
    mat.colorNode = vec3(tex.rgb).mul(tint).mul(0.92);
    mat.opacityNode = tex.a;
    mat.maskNode = tex.a.sub(0.3);
    mat.positionNode = rootedBend(wind, { arc: FE.arc, flutter: 0.5, flutterSpeed: V.wind.grassFlutterSpeed * 0.55 });
    const mesh = makeInstanced('Ferns', geo, mat, list);
    group.add(mesh);
    stats.ferns = { count: list.length, tris: list.length * FE.fronds * 8 };
  }

  /* -------- water lilies: pads floating on the pond + a few blossoms */
  {
    const rng = makeRng(8123);
    const pads = [], blooms = [];
    for (let i = 0; i < 900 && pads.length < LI.padCount; i++) {
      const x = (rng() - 0.5) * 19;
      const z = -4.5 + rng() * 17.5;
      const m = waterMasks(x, z);
      const depth = 1 - m.pd;            // > 0 inside the pond ellipse
      if (depth < 0.14 || depth > 0.62) continue; // keep in calm shallows/mid water, away from the shoreline
      if (Math.hypot(x, z + 2.6) < 2.6) continue; // plunge boil stays open
      let tooClose = false;
      for (const p of pads) if (Math.hypot(p.x - x, p.z - z) < 0.55) { tooClose = true; break; }
      if (tooClose) continue;
      // lilies cluster: sometimes add a second pad beside this one
      pads.push({ x, z, r: rng(), rot: rng() * 6.28, cluster: rng() });
      if (rng() < 0.45) {
        const a = rng() * 6.28, d = 0.5 + rng() * 0.35;
        pads.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, r: rng(), rot: rng() * 6.28 });
      }
      if (blooms.length < LI.bloomCount && rng() < 0.3) blooms.push({ x: x + 0.12, z: z - 0.08, r: rng(), rot: rng() * 6.28 });
    }
    const padItems = pads.map((p) => {
      const s = LI.padSize[0] + (LI.padSize[1] - LI.padSize[0]) * p.r;
      return {
        x: p.x, y: 0.022 + p.r * 0.006, z: p.z, rotY: p.rot, sx: s, sy: 1, sz: s, seed: p.r,
        tint: [lerp(0.8, 1.12, p.r), lerp(0.92, 1.08, p.cluster ?? p.r), lerp(0.78, 1.0, p.cluster ?? p.r)],
      };
    });
    const padGeo = buildPadGeometry();
    const padMat = new MeshStandardNodeMaterial();
    padMat.name = 'MistFallLilyPads';
    padMat.roughness = 0.68;
    padMat.metalness = 0;
    padMat.envMapIntensity = 0.5;
    padMat.side = DoubleSide;
    const padTint = attribute('aTint', 'vec3');
    // slightly lighter toward the pad edge (uv distance from the centre)
    const padRad = uv().sub(0.5).length().mul(1.4).clamp(0.0, 1.0);
    padMat.colorNode = vec3(0.16, 0.34, 0.09).mul(padTint).mul(padRad.mul(0.35).add(0.8));
    const padsMesh = makeInstanced('LilyPads', padGeo, padMat, padItems, { receiveShadow: true });
    padsMesh.material.side = DoubleSide;

    const bloomItems = blooms.map((b) => {
      const s = 0.34 + b.r * 0.14;
      return {
        x: b.x, y: 0.07 + b.r * 0.03, z: b.z, rotY: b.rot, sx: s, sy: s, sz: s, seed: b.r,
        tint: b.r < 0.55 ? [1.0, 0.86, 0.92] : [1.0, 0.97, 0.9],
      };
    });
    // small upright-ish petal card per blossom: tilt the pad-like head geometry upward
    const bloomGeo = buildPetalHeadGeometry(0.0, 1.6, 0.55);
    bloomGeo.rotateX(-0.22);
    const bloomMat = new MeshStandardNodeMaterial();
    bloomMat.name = 'MistFallLilyBlooms';
    bloomMat.side = DoubleSide;
    bloomMat.roughness = 0.65;
    bloomMat.metalness = 0;
    bloomMat.map = petalsTex;
    bloomMat.alphaTest = 0.35;
    const bTex = texture(petalsTex, uv());
    const bloomCol = vec3(bTex.rgb).mul(attribute('aTint', 'vec3'));
    bloomMat.colorNode = bloomCol;
    bloomMat.emissiveNode = bloomCol.mul(0.22);
    bloomMat.opacityNode = bTex.a;
    bloomMat.maskNode = bTex.a.sub(0.35);
    // blossoms ignore the meadow wind (they float): static position, no wind node
    const bloomsMesh = makeInstanced('LilyBlooms', bloomGeo, bloomMat, bloomItems);
    group.add(padsMesh, bloomsMesh);
    stats.lilies = { pads: padItems.length, blooms: bloomItems.length, tris: padItems.length * 14 + bloomItems.length * 2 };
    for (const b of blooms) sites.lilies.push({ x: b.x, y: 0.16, z: b.z });
    for (const p of pads) if (p.cluster !== undefined) sites.lilies.push({ x: p.x, y: 0.05, z: p.z });
  }

  return { group, stats, sites, materials: { grass: group.getObjectByName('MeadowGrass')?.material } };
}

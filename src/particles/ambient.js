/**
 * Stage 4 — ambient particles: falling blossom petals, tumbling leaves, drifting
 * pollen motes and blinking fireflies. All four are pure vertex-shader loops
 * (spawn data baked once from CONFIG.seed, motion derived from uTime), so they
 * cost one draw call each and zero per-frame CPU.
 *
 * Each petal / leaf has a closed life: it spawns in a tree crown, falls with the
 * shared wind drift, lands on the terrain (or floats on the pond / stream) and
 * fades out before respawning.
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial, DoubleSide, AdditiveBlending } from 'three/webgpu';
import {
  vec3, float, attribute, uniform, texture, uv, positionGeometry,
  sin, cos, fract, clamp, smoothstep, min, max, pow,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp } from '../utils/noise.js';
import { terrainHeight, isInWater } from '../terrain/layout.js';
import { selectTreePlacements } from '../vegetation/placement.js';
import { lushnessAt, nearWater, slopeAt, boulderDistance } from '../vegetation/placement.js';
import { WIND_DIR, WIND_SIDE } from '../vegetation/wind.js';
import { makeBillboardGeometry, billboardPos, spinQuad, discMask } from './billboards.js';

const P = CONFIG.particles;

/* ================================================================ falling cards */

/**
 * Petals or leaves riding a closed spawn → fall → land → fade loop.
 * @param {object} opts cfg (P.petals / P.leaves), texture, trees [{x,y,z,scale,crownR,crownH}], seed
 */
function createDriftCards({ name, cfg, texture: tex, trees, seed, uTime, floorY = 0.014 }) {
  const rng = makeRng(seed);
  const count = cfg.count;
  const aOrigin = new Float32Array(count * 3);
  const aGround = new Float32Array(count);
  const aMotion = new Float32Array(count * 4);
  const aMisc = new Float32Array(count * 4);
  const aTint = new Float32Array(count * 3);

  // area-weighted tree choice so big crowns shed more
  const weights = trees.map((t) => t.crownR * t.crownR * t.crownH);
  const wSum = weights.reduce((a, b) => a + b, 0);

  for (let i = 0; i < count; i++) {
    let pick = rng() * wSum, ti = 0;
    while (ti < trees.length - 1 && pick > weights[ti]) { pick -= weights[ti]; ti++; }
    const tree = trees[ti];

    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * tree.crownR;
    const hFrac = 0.3 + rng() * 0.7;
    const x0 = tree.x + Math.cos(ang) * rad;
    const z0 = tree.z + Math.sin(ang) * rad;
    const y0 = tree.y + hFrac * tree.crownH;

    const fall = lerp(cfg.fall[0], cfg.fall[1], rng());
    const drift = cfg.drift * lerp(0.75, 1.25, rng());
    const sway = lerp(cfg.sway[0], cfg.sway[1], rng());

    // Rest point = spawn + wind drift + frozen sway, over land or water. The CPU
    // solves the same formula the vertex shader uses, so the card lands exactly on
    // the sampled ground height (no floating / buried petals on slopes).
    const spinPhase = rng() * Math.PI * 2;
    const restY = (x, z) => (isInWater(x, z) ? floorY : Math.max(terrainHeight(x, z) + 0.012, 0.02));
    const landAt = (t) => {
      const lx = x0 + WIND_DIR[0] * drift * t + WIND_SIDE[0] * sway * Math.sin(t * 2.1 + spinPhase * 5.0);
      const lz = z0 + WIND_DIR[1] * drift * t + WIND_SIDE[1] * sway * Math.sin(t * 2.1 + spinPhase * 5.0);
      return { lx, lz, gy: restY(lx, lz) };
    };
    let tLand = Math.max(0.05, (y0 - restY(x0, z0)) / fall);
    let land = landAt(tLand);
    for (let k = 0; k < 3; k++) {
      tLand = Math.max(0.05, (y0 - land.gy) / fall);
      land = landAt(tLand);
    }
    tLand = Math.max(0.05, (y0 - land.gy) / fall);
    const groundY = land.gy;
    const rest = lerp(cfg.rest[0], cfg.rest[1], rng());
    const T = tLand + rest;

    aOrigin[i * 3] = x0; aOrigin[i * 3 + 1] = y0; aOrigin[i * 3 + 2] = z0;
    aGround[i] = groundY;
    aMotion[i * 4] = T; aMotion[i * 4 + 1] = rng(); aMotion[i * 4 + 2] = fall; aMotion[i * 4 + 3] = drift;
    aMisc[i * 4] = lerp(cfg.size[0], cfg.size[1], rng());
    const spinRate = lerp(cfg.spin[0], cfg.spin[1], rng()) * (rng() < 0.5 ? -1 : 1);
    aMisc[i * 4 + 1] = spinRate; aMisc[i * 4 + 2] = spinPhase; aMisc[i * 4 + 3] = sway;
    const tint = cfg.tints[Math.floor(rng() * cfg.tints.length) % cfg.tints.length];
    const v = 0.88 + rng() * 0.24;
    aTint[i * 3] = tint[0] * v; aTint[i * 3 + 1] = tint[1] * v; aTint[i * 3 + 2] = tint[2] * v;
  }

  const geo = makeBillboardGeometry(count, [
    ['aOrigin', aOrigin, 3], ['aGround', aGround, 1], ['aMotion', aMotion, 4], ['aMisc', aMisc, 4], ['aTint', aTint, 3],
  ]);

  const mat = new MeshBasicNodeMaterial();
  mat.name = name;
  mat.side = DoubleSide;
  mat.map = tex;
  mat.alphaTest = cfg.alphaTest;
  mat.fog = true;

  const origin = attribute('aOrigin', 'vec3');
  const groundY = attribute('aGround', 'float');
  const mo = attribute('aMotion', 'vec4');   // period, phase, fall speed, drift speed
  const mi = attribute('aMisc', 'vec4');     // size, spin rate, spin phase, sway
  const tint = attribute('aTint', 'vec3');

  const life = fract(uTime.div(mo.x).add(mo.y));          // 0..1 through the loop
  const age = life.mul(mo.x);                              // seconds since spawn
  const ground = groundY.add(0.012);
  const yAir = origin.y.sub(mo.z.mul(age));
  const air = smoothstep(ground, ground.add(0.5), yAir);   // 1 airborne → 0 at rest
  const tLand = max(origin.y.sub(groundY), 0.0).div(mo.z);
  const ageL = min(age, tLand);                            // horizontal drift freezes on landing

  const along = ageL.mul(mo.w);
  const side = sin(ageL.mul(2.1).add(mi.z.mul(5.0))).mul(mi.w);
  const wx = origin.x.add(along.mul(WIND_DIR[0])).add(side.mul(WIND_SIDE[0]));
  const wz = origin.z.add(along.mul(WIND_DIR[1])).add(side.mul(WIND_SIDE[1]));
  const flutter = sin(age.mul(3.4).add(mi.z.mul(3.0))).mul(0.075).mul(air);
  const wy = max(yAir, ground).add(flutter);
  const center = vec3(wx, wy, wz);

  // spin only while falling; once landed the card rests at its last angle
  const spinAge = min(age, tLand.add(0.25));
  const q = spinQuad(positionGeometry.x, positionGeometry.y, mi.z.add(spinAge.mul(mi.y)));
  const grow = smoothstep(0.0, 0.05, life);
  const fade = float(1.0).sub(smoothstep(0.86, 1.0, life));
  const size = mi.x.mul(grow).mul(fade);
  mat.positionNode = billboardPos(center, q.x.mul(size), q.y.mul(size));

  const t = texture(tex, uv());
  mat.colorNode = vec3(t.rgb).mul(tint).mul(1.04);
  mat.opacityNode = t.a;
  mat.maskNode = t.a.sub(cfg.alphaTest);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Crown volume of every blossom / broadleaf tree scaled by that species' crown config. */
function crownTree(species, crown, seedShift = 0) {
  const minS = 0.85, maxS = 1.25;
  return selectTreePlacements()
    .filter((p) => p.species === species)
    .map((p) => {
      const k = Math.min(1, Math.max(0, (p.scale - minS) / (maxS - minS)));
      const kk = Math.min(1, Math.max(0, k + seedShift));
      return {
        x: p.x, y: p.y, z: p.z, scale: p.scale,
        crownR: lerp(crown.radius[0], crown.radius[1], kk),
        crownH: lerp(crown.height[0], crown.height[1], 0.35 + 0.5 * kk),
      };
    });
}

/* ================================================================ pollen + fireflies */

/** Wandering additive motes: `mode` 'pollen' (soft twinkling dust) or 'firefly' (blinking). */
function createMotes({ name, mode, items, cfg, uTime }) {
  const count = items.length;
  const aOrigin = new Float32Array(count * 3);
  const aAnim = new Float32Array(count * 4);   // wander speed, phase, size, wander radius
  const aBlink = new Float32Array(count * 2);  // blink rate, base glow
  items.forEach((it, i) => {
    aOrigin[i * 3] = it.x; aOrigin[i * 3 + 1] = it.y; aOrigin[i * 3 + 2] = it.z;
    aAnim[i * 4] = it.wanderSpeed; aAnim[i * 4 + 1] = it.phase; aAnim[i * 4 + 2] = it.size; aAnim[i * 4 + 3] = it.radius;
    aBlink[i * 2] = it.blink; aBlink[i * 2 + 1] = it.base;
  });
  const geo = makeBillboardGeometry(count, [['aOrigin', aOrigin, 3], ['aAnim', aAnim, 4], ['aBlink', aBlink, 2]]);

  const mat = new MeshBasicNodeMaterial();
  mat.name = name;
  mat.side = DoubleSide;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = AdditiveBlending;
  mat.fog = false;

  const o = attribute('aOrigin', 'vec3');
  const an = attribute('aAnim', 'vec4');
  const bl = attribute('aBlink', 'vec2');
  const w = uTime.mul(an.x).add(an.y);
  // slow lissajous wander around the home point + a long lazy sway of the whole air mass
  const center = vec3(
    o.x.add(sin(w).mul(an.w)).add(sin(uTime.mul(0.07).add(an.y.mul(3.1))).mul(0.9)),
    o.y.add(sin(w.mul(0.73).add(an.y.mul(1.7))).mul(an.w.mul(0.6))),
    o.z.add(cos(w.mul(0.87).add(an.y.mul(0.6))).mul(an.w)).add(cos(uTime.mul(0.06).add(an.y.mul(2.3))).mul(0.9)),
  );
  mat.positionNode = billboardPos(center, positionGeometry.x.mul(an.z), positionGeometry.y.mul(an.z));

  const radial = discMask(mode === 'firefly' ? 2.6 : 2.2);
  if (mode === 'firefly') {
    // sharp firefly flashes with a faint ember glow in between
    const flash = pow(max(sin(uTime.mul(bl.x).add(an.y.mul(6.3))).mul(0.5).add(0.5), 0.0), 5.0);
    const glow = bl.y.add(flash);
    mat.colorNode = vec3(cfg.color[0], cfg.color[1], cfg.color[2]).mul(cfg.intensity).mul(glow.mul(0.95).add(0.12));
    mat.opacityNode = radial.mul(glow.mul(0.9).add(0.08)).clamp(0.0, 1.0);
  } else {
    const twinkle = sin(uTime.mul(bl.x).add(an.y.mul(9.0))).mul(0.5).add(0.5);
    mat.colorNode = vec3(cfg.color[0], cfg.color[1], cfg.color[2]).mul(1.5);
    mat.opacityNode = radial.mul(twinkle.mul(0.75).add(0.25)).mul(cfg.opacity);
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/* ================================================================ builder */

export function createAmbientParticles({ wind, petalsTex, leafTex }) {
  const group = new THREE.Group();
  group.name = 'MistFallAmbientParticles';
  const uTime = uniform(0);
  const rng = makeRng((CONFIG.seed % 100000) + 4041);

  // falling blossom petals (blossom crowns only)
  const blossomSites = crownTree('blossom', P.petals.crown);
  const petals = createDriftCards({
    name: 'FallingPetals', cfg: P.petals, texture: petalsTex, trees: blossomSites, seed: 4401, uTime,
  });

  // falling leaves (oak + birch crowns)
  const leafSites = [...crownTree('oak', P.leaves.crown), ...crownTree('birch', P.leaves.crown, -0.25)];
  const leaves = createDriftCards({
    name: 'FallingLeaves', cfg: P.leaves, texture: leafTex, trees: leafSites, seed: 4507, uTime,
  });
  group.add(petals, leaves);

  // pollen motes drifting in the warm air above the meadow
  const pol = P.pollen;
  const pollenItems = [];
  for (let i = 0; i < pol.count; i++) {
    pollenItems.push({
      x: lerp(pol.box.x[0], pol.box.x[1], rng()),
      y: lerp(pol.box.y[0], pol.box.y[1], rng()),
      z: lerp(pol.box.z[0], pol.box.z[1], rng()),
      wanderSpeed: lerp(0.25, 0.7, rng()), phase: rng() * Math.PI * 2,
      size: lerp(pol.size[0], pol.size[1], rng()), radius: lerp(0.3, 0.85, rng()),
      blink: lerp(pol.twinkle[0], pol.twinkle[1], rng()), base: 0.5,
    });
  }
  const pollen = createMotes({ name: 'PollenMotes', mode: 'pollen', items: pollenItems, cfg: pol, uTime });
  group.add(pollen);

  // fireflies low over lush, shaded ground near the pond, stream banks and cliff foot
  const ff = P.fireflies;
  const ffItems = [];
  for (let i = 0; i < 4000 && ffItems.length < ff.count; i++) {
    const x = lerp(-15.5, 15.5, rng());
    const z = lerp(-6.5, 31, rng());
    if (lushnessAt(x, z) < 0.34) continue;
    if (nearWater(x, z, -0.15)) continue;           // hovering right over the bank is fine
    if (slopeAt(x, z) < 0.72) continue;
    if (boulderDistance(x, z) < 0.2) continue;
    const h = terrainHeight(x, z);
    if (h > 3.2) continue;
    ffItems.push({
      x, y: onGround(x, z) + lerp(ff.height[0], ff.height[1], rng()), z,
      wanderSpeed: lerp(0.4, 1.1, rng()), phase: rng() * Math.PI * 2,
      size: lerp(ff.size[0], ff.size[1], rng()), radius: lerp(ff.wander[0], ff.wander[1], rng()),
      blink: lerp(ff.blinkHz[0], ff.blinkHz[1], rng()) * Math.PI * 2, base: 0.1,
    });
  }
  const fireflies = createMotes({ name: 'Fireflies', mode: 'firefly', items: ffItems, cfg: ff, uTime });
  group.add(fireflies);

  return {
    group, uTime,
    stats: { petals: petals.geometry.instanceCount, leaves: leaves.geometry.instanceCount, pollen: pollenItems.length, fireflies: ffItems.length },
    update(elapsed) { uTime.value = elapsed; },
  };
}

/** Ground or water-surface height used for particle placement. */
function onGround(x, z) {
  return isInWater(x, z) ? 0.02 : Math.max(terrainHeight(x, z), 0.02);
}

/**
 * Stage 4 — waterfall plunge-pool spray.
 *
 * Two shader-animated billboard layers around the landing point (`water.waterfall.impact`):
 *   - droplets: ballistic arcs thrown up and outward from the boil, gravity brings them back
 *   - mist wisps: slow soft puffs rolling up and downwind off the pool
 * Both loop in the vertex stage from CONFIG.seed attributes + uTime (no per-frame CPU).
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial, DoubleSide, NormalBlending } from 'three/webgpu';
import {
  vec3, float, attribute, uniform, uv, positionGeometry,
  sin, cos, fract, clamp, smoothstep, max, min,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp } from '../utils/noise.js';
import { WIND_DIR } from '../vegetation/wind.js';
import { makeBillboardGeometry, billboardPos, discMask } from './billboards.js';

const S = CONFIG.particles.spray;

export function createSpray({ impact, uTime }) {
  const group = new THREE.Group();
  group.name = 'MistFallSpray';
  const rng = makeRng((CONFIG.seed % 100000) + 4711);
  const [ix, iz] = impact;

  /* ---------------- ballistic droplets */
  const D = S.droplets;
  const nD = D.count;
  const dAim = new Float32Array(nD * 4);   // dirX, dirZ, outward speed, upward speed
  const dLife = new Float32Array(nD * 4);  // period, phase, size, seed
  for (let i = 0; i < nD; i++) {
    const a = rng() * Math.PI * 2;
    // bias toward the camera-facing (+Z) and lateral fan where the sheet spreads
    const r = Math.sqrt(rng());
    const dirX = Math.cos(a), dirZ = Math.sin(a);
    const speed = lerp(D.speed[0], D.speed[1], r) * lerp(0.75, 1.25, rng());
    const up = lerp(D.up[0], D.up[1], rng());
    // flight time of a ballistic arc that returns to pool level, jittered
    const flight = (2 * up) / D.gravity;
    const T = Math.max(0.35, flight * lerp(D.life[0], D.life[1], rng()));
    dAim[i * 4] = dirX; dAim[i * 4 + 1] = dirZ; dAim[i * 4 + 2] = speed; dAim[i * 4 + 3] = up;
    dLife[i * 4] = T; dLife[i * 4 + 1] = rng(); dLife[i * 4 + 2] = lerp(D.size[0], D.size[1], rng() * rng() + 0.15); dLife[i * 4 + 3] = rng();
  }
  const dGeo = makeBillboardGeometry(nD, [['aAim', dAim, 4], ['aLife', dLife, 4]]);
  const dMat = new MeshBasicNodeMaterial();
  dMat.name = 'MistFallSprayDroplets';
  dMat.side = DoubleSide;
  dMat.transparent = true;
  dMat.depthWrite = false;
  dMat.blending = NormalBlending;
  dMat.fog = true;

  {
    const aim = attribute('aAim', 'vec4');
    const lf = attribute('aLife', 'vec4');
    const age = fract(uTime.div(lf.x).add(lf.y)).mul(lf.x);
    const ageF = age.div(lf.x);
    const swayX = sin(age.mul(7.0).add(lf.w.mul(20.0))).mul(0.05).mul(ageF);
    const wx = float(ix).add(aim.x.mul(aim.z).mul(age)).add(swayX).add(float(WIND_DIR[0]).mul(age.mul(0.18)));
    const wz = float(iz).add(aim.y.mul(aim.z).mul(age)).add(float(WIND_DIR[1]).mul(age.mul(0.18)));
    const yRaw = float(0.06).add(aim.w.mul(age)).sub(age.mul(age).mul(D.gravity * 0.5));
    const wy = max(yRaw, 0.03);
    const center = vec3(wx, wy, wz);
    const size = lf.z.mul(float(1.0).sub(ageF.mul(0.45))).mul(smoothstep(0.0, 0.06, ageF));
    dMat.positionNode = billboardPos(center, positionGeometry.x.mul(size), positionGeometry.y.mul(size));
    const born = smoothstep(0.0, 0.05, ageF);
    const dying = float(1.0).sub(smoothstep(0.72, 1.0, ageF));
    const splashFade = smoothstep(0.03, 0.3, yRaw); // vanishes as it meets the pool again
    dMat.colorNode = vec3(D.color[0], D.color[1], D.color[2]);
    dMat.opacityNode = discMask(2.0).mul(born).mul(dying).mul(splashFade.add(0.35)).mul(D.opacity);
  }
  const droplets = new THREE.Mesh(dGeo, dMat);
  droplets.name = 'SprayDroplets';
  droplets.frustumCulled = false;
  droplets.renderOrder = 4;

  /* ---------------- rising mist wisps */
  const M = S.mist;
  const nM = M.count;
  const mAim = new Float32Array(nM * 4);   // dirX, dirZ, rise, drift
  const mLife = new Float32Array(nM * 4);  // period, phase, size, seed
  for (let i = 0; i < nM; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.pow(rng(), 0.7);
    mAim[i * 4] = Math.cos(a) * r; mAim[i * 4 + 1] = Math.sin(a) * r * 0.6; // mostly sideways across the sheet
    mAim[i * 4 + 2] = lerp(M.rise[0], M.rise[1], rng());
    mAim[i * 4 + 3] = lerp(M.drift[0], M.drift[1], rng());
    mLife[i * 4] = lerp(M.life[0], M.life[1], rng()); mLife[i * 4 + 1] = rng();
    mLife[i * 4 + 2] = lerp(M.size[0], M.size[1], rng()); mLife[i * 4 + 3] = rng();
  }
  const mGeo = makeBillboardGeometry(nM, [['aAim', mAim, 4], ['aLife', mLife, 4]]);
  const mMat = new MeshBasicNodeMaterial();
  mMat.name = 'MistFallSprayMist';
  mMat.side = DoubleSide;
  mMat.transparent = true;
  mMat.depthWrite = false;
  mMat.blending = NormalBlending;
  mMat.fog = true;

  {
    const aim = attribute('aAim', 'vec4');
    const lf = attribute('aLife', 'vec4');
    const age = fract(uTime.div(lf.x).add(lf.y)).mul(lf.x);
    const ageF = age.div(lf.x);
    // drift = local radial + downwind travel + gentle roll
    const along = age.mul(aim.w).mul(1.0);
    const wx = float(ix).add(aim.x.mul(M.spreadX).mul(ageF.mul(0.9).add(0.1))).add(float(WIND_DIR[0]).mul(along)).add(sin(age.mul(1.3).add(lf.w.mul(12.0))).mul(0.18));
    const wz = float(iz).add(aim.y.mul(M.spreadZ).mul(ageF.mul(0.9).add(0.1))).add(float(WIND_DIR[1]).mul(along)).add(cos(age.mul(1.1).add(lf.w.mul(9.0))).mul(0.12));
    const wy = float(0.1).add(aim.z.mul(age)).sub(ageF.mul(ageF).mul(0.35));
    const center = vec3(wx, max(wy, 0.08), wz);
    const size = lf.z.mul(ageF.mul(1.5).add(0.55));
    mMat.positionNode = billboardPos(center, positionGeometry.x.mul(size), positionGeometry.y.mul(size));
    const born = smoothstep(0.0, 0.18, ageF);
    const dying = float(1.0).sub(smoothstep(0.55, 1.0, ageF));
    mMat.colorNode = vec3(M.color[0], M.color[1], M.color[2]);
    mMat.opacityNode = discMask(1.35).mul(born).mul(dying).mul(M.opacity);
  }
  const mist = new THREE.Mesh(mGeo, mMat);
  mist.name = 'SprayMist';
  mist.frustumCulled = false;
  mist.renderOrder = 3;

  group.add(mist, droplets);
  return { group, stats: { droplets: nD, mist: nM } };
}

/**
 * Stage 4 — rain precipitation volume (threejs-precipitation-surfaces).
 *
 *   streaks  — instanced billboards wrapped in a box that follows the camera in XZ;
 *              each streak is oriented along the shared fall vector (gravity + wind tilt),
 *              so the rain visibly slants with the same wind that bends the vegetation.
 *   splashes — short expanding droplets on the ground / water surface near the hero area.
 *
 * Everything scales with the weather envelope's falling-rain intensity (`uRain`); the
 * wet-surface response (terrain albedo/roughness) and pond ripple drops are driven by the
 * same envelope (see terrain/material.js and water/rippleSim.js).
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial, DoubleSide, NormalBlending } from 'three/webgpu';
import {
  vec3, float, attribute, uniform, uv, positionGeometry, cameraPosition,
  normalize, cross, fract, smoothstep, abs, length,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp } from '../utils/noise.js';
import { terrainHeight, terrainNormal, isInWater } from '../terrain/layout.js';
import { WIND_DIR } from '../vegetation/wind.js';
import { makeBillboardGeometry, discMask } from './billboards.js';

const R = CONFIG.particles.rain;
const W = CONFIG.weather;

/** Positive modulo of a float node by a constant. */
const wrap = (x, period) => fract(x.div(period)).mul(period);

export function createRain({ weather, uTime }) {
  const group = new THREE.Group();
  group.name = 'MistFallRain';
  const rng = makeRng((CONFIG.seed % 100000) + 4881);
  const [bx, by, bz] = R.box;
  const windTilt = W.windTilt;

  /* ---------------- streaks */
  const nS = R.streaks;
  const sBase = new Float32Array(nS * 4);   // lattice position in the box, speed multiplier
  const sMisc = new Float32Array(nS * 4);   // length, width scale, opacity variation, seed
  for (let i = 0; i < nS; i++) {
    sBase[i * 4] = rng() * bx; sBase[i * 4 + 1] = rng() * by; sBase[i * 4 + 2] = rng() * bz;
    sBase[i * 4 + 3] = lerp(0.86, 1.16, rng());
    sMisc[i * 4] = lerp(R.length[0], R.length[1], rng());
    sMisc[i * 4 + 1] = lerp(0.7, 1.35, rng());
    sMisc[i * 4 + 2] = lerp(0.55, 1.0, rng());
    sMisc[i * 4 + 3] = rng();
  }
  const sGeo = makeBillboardGeometry(nS, [['aBase', sBase, 4], ['aMisc', sMisc, 4]]);
  const sMat = new MeshBasicNodeMaterial();
  sMat.name = 'MistFallRainStreaks';
  sMat.side = DoubleSide;
  sMat.transparent = true;
  sMat.depthWrite = false;
  sMat.blending = NormalBlending;
  sMat.fog = true;

  {
    const base = attribute('aBase', 'vec4');
    const misc = attribute('aMisc', 'vec4');
    const fall = uTime.mul(W.dropSpeed).mul(base.w);
    // vertical wrap: y in [camY - 2, camY - 2 + boxH]
    const yRel = wrap(base.y.sub(fall), by);
    const yWrapped = yRel.add(cameraPosition.y).sub(2.0);
    const travel = float(by).sub(yRel);                           // distance fallen in this wrap
    const driftX = travel.mul(WIND_DIR[0] * windTilt);
    const driftZ = travel.mul(WIND_DIR[1] * windTilt);
    // XZ lattice wrapped around the camera so rain always surrounds the viewer
    const relX = wrap(base.x.sub(cameraPosition.x).add(driftX), bx).sub(bx * 0.5);
    const relZ = wrap(base.z.sub(cameraPosition.z).add(driftZ), bz).sub(bz * 0.5);
    const center = vec3(cameraPosition.x.add(relX), yWrapped, cameraPosition.z.add(relZ));

    // streak axis = fall vector (down + wind tilt)
    const dir = normalize(vec3(WIND_DIR[0] * windTilt, -1.0, WIND_DIR[1] * windTilt));
    const toCam = normalize(cameraPosition.sub(center));
    const right = normalize(cross(dir, toCam).add(vec3(0.0001, 0.0, 0.0)));
    const px = positionGeometry.x.mul(R.width).mul(misc.y);
    const py = positionGeometry.y.mul(misc.x);
    sMat.positionNode = center.add(right.mul(px)).add(dir.mul(py));

    // fade the streak along its length and across its width
    const across = float(1.0).sub(abs(uv().x.mul(2.0).sub(1.0)));
    const along = smoothstep(0.0, 0.22, uv().y).mul(float(1.0).sub(smoothstep(0.72, 1.0, uv().y)));
    // no giant rods right in front of the lens, and no popping at the wrap-box edge
    const dist = length(cameraPosition.sub(center));
    const nearFade = smoothstep(0.9, 2.8, dist);
    const farFade = float(1.0).sub(smoothstep(bx * 0.36, bx * 0.5, dist));
    sMat.colorNode = vec3(R.color[0], R.color[1], R.color[2]);
    sMat.opacityNode = across.mul(along).mul(misc.z).mul(R.opacity).mul(weather.uRain).mul(nearFade).mul(farFade);
  }
  const streaks = new THREE.Mesh(sGeo, sMat);
  streaks.name = 'RainStreaks';
  streaks.frustumCulled = false;
  streaks.renderOrder = 6;

  /* ---------------- surface splashes */
  const nP = R.splashes;
  const sites = [];
  const area = R.splashArea;
  for (let i = 0; i < 6000 && sites.length < nP; i++) {
    const x = lerp(area.x[0], area.x[1], rng());
    const z = lerp(area.z[0], area.z[1], rng());
    const n = terrainNormal(x, z, 0.4);
    if (n[1] < 0.72) continue;                    // no splashes on steep faces / the cliff
    const water = isInWater(x, z);
    const h = water ? 0.035 : terrainHeight(x, z) + 0.03;
    if (h > 4.5) continue;
    sites.push({ x, y: h, z, water });
  }
  const nSite = sites.length;
  const pBase = new Float32Array(nSite * 4);    // x, y, z, phase
  const pMisc = new Float32Array(nSite * 4);    // period, size, kind (0 land, 1 water), seed
  sites.forEach((s, i) => {
    pBase[i * 4] = s.x; pBase[i * 4 + 1] = s.y; pBase[i * 4 + 2] = s.z; pBase[i * 4 + 3] = rng();
    pMisc[i * 4] = lerp(R.splashLife[0], R.splashLife[1], rng());
    pMisc[i * 4 + 1] = lerp(R.splashSize[0], R.splashSize[1], rng());
    pMisc[i * 4 + 2] = s.water ? 1 : 0;
    pMisc[i * 4 + 3] = rng();
  });
  const pGeo = makeBillboardGeometry(nSite, [['aBase', pBase, 4], ['aMisc', pMisc, 4]]);
  const pMat = new MeshBasicNodeMaterial();
  pMat.name = 'MistFallRainSplashes';
  pMat.side = DoubleSide;
  pMat.transparent = true;
  pMat.depthWrite = false;
  pMat.blending = NormalBlending;
  pMat.fog = true;

  {
    const base = attribute('aBase', 'vec4');
    const misc = attribute('aMisc', 'vec4');
    const ageF = fract(uTime.div(misc.x).add(base.w));
    // land splashes pop up a little then flatten; water splashes stay flat and spread wider
    const hop = float(1.0).sub(misc.z).mul(smoothstep(0.0, 0.35, ageF));
    const center = vec3(base.x, base.y.add(hop.mul(0.035)), base.z);
    const grow = misc.z.greaterThan(0.5).select(ageF.mul(1.5).add(0.45), ageF.mul(0.9).add(0.4));
    const size = misc.y.mul(grow);
    const toCam = normalize(cameraPosition.sub(center));
    const right = normalize(cross(vec3(0, 1, 0), toCam).add(vec3(0.0001, 0.0, 0.0)));
    const up = cross(toCam, right);
    const rx = positionGeometry.x.mul(size);
    const ry = positionGeometry.y.mul(size);
    // land splashes face the camera; water splashes lie flat on the surface (right × up)
    const cameraFacing = center.add(right.mul(rx)).add(up.mul(ry));
    const flat = center.add(right.mul(rx)).add(cross(right, vec3(0.0, 1.0, 0.0)).mul(ry));
    pMat.positionNode = misc.z.greaterThan(0.5).select(flat, cameraFacing);
    const fade = float(1.0).sub(smoothstep(0.45, 1.0, ageF));
    pMat.colorNode = vec3(0.86, 0.9, 0.94);
    pMat.opacityNode = discMask(1.5).mul(fade).mul(R.splashOpacity).mul(weather.uRain);
  }
  const splashes = new THREE.Mesh(pGeo, pMat);
  splashes.name = 'RainSplashes';
  splashes.frustumCulled = false;
  splashes.renderOrder = 5;

  group.add(streaks, splashes);
  group.visible = false;

  return {
    group, streaks, splashes,
    stats: { streaks: nS, splashes: nSite },
    update(elapsed, rainAmount) {
      uTime.value = elapsed;
      group.visible = rainAmount > 0.002;
    },
  };
}

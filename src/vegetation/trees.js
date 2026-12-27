/**
 * Tree forest: species materials (bark + alpha-cutout leaves with backlit SSS),
 * shared gusting wind deformation and merging of all grown trees into one
 * wood mesh and one leaf mesh per species (keeps draw calls low).
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, DoubleSide } from 'three/webgpu';
import {
  vec2, vec3, vec4, float, texture, uv, attribute, uniform,
  positionGeometry, positionWorld, normalWorld, cameraPosition,
  sin, cos, dot, clamp, mix, max, pow, smoothstep,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng } from '../utils/noise.js';
import { createWind, gustAt, WIND_DIR, WIND_SIDE } from './wind.js';
import { growTree } from './treeGen.js';
import { selectTreePlacements } from './placement.js';
import { createSssLight } from './nightLight.js';

const V = CONFIG.vegetation;
const speciesTints = {
  oak: { bark: [0.7, 0.64, 0.56], leaf: [0.96, 1.03, 0.84] },
  birch: { bark: [1.22, 1.2, 1.12], leaf: [1.04, 1.08, 0.8] },
  spruce: { bark: [0.6, 0.5, 0.42], leaf: [0.98, 1.08, 0.94] },
  blossom: { bark: [0.56, 0.44, 0.42], leaf: [1.0, 0.97, 0.97] },
};

/** Vertex-stage wind offset shared by bark, leaves and vines (world-space merged meshes). */
export function makeWindOffset(wind, lever, flutter, phase) {
  const p = positionGeometry;
  const g = gustAt(wind, p.x, p.z, phase);
  const t = wind.uTime;
  const swell = sin(t.mul(1.05).add(phase)).mul(0.5).add(0.5);
  const bend = lever.mul(g.mul(0.82).add(swell.mul(0.34))).mul(wind.uStrength).mul(V.wind.treeBend);
  const flPhase = t.mul(V.wind.treeFlutterSpeed).add(phase).add(p.x.mul(0.85)).add(p.z.mul(0.65)).add(p.y.mul(0.3));
  const fl = sin(flPhase).mul(flutter).mul(wind.uStrength).mul(V.wind.leafFlutterAmp);
  const fl2 = sin(flPhase.mul(1.73).add(1.3)).mul(flutter).mul(wind.uStrength).mul(V.wind.leafFlutterAmp * 0.5);
  return vec3(
    bend.mul(WIND_DIR[0]).add(fl.mul(WIND_SIDE[0])),
    fl2.mul(-1),
    bend.mul(WIND_DIR[1]).add(fl.mul(WIND_SIDE[1])),
  );
}

export function createTreeMaterials({ wind, atlas, barkTex, sunDir, sunColor }) {
  const L = V.leaf;
  const B = V.bark;

  // ---------------- bark
  const bark = new MeshStandardNodeMaterial();
  bark.name = 'MistFallBark';
  bark.map = barkTex;
  bark.roughness = B.roughness;
  bark.metalness = 0;
  const bTex = texture(barkTex, uv());
  const barkTint = attribute('aBarkTint', 'vec3');
  const bWind = attribute('aWind', 'vec3'); // x lever, y unused, z phase
  bark.colorNode = vec3(bTex.rgb).mul(barkTint).mul(B.brightness);
  bark.positionNode = positionGeometry.add(makeWindOffset(wind, bWind.x, float(0), bWind.z));

  // ---------------- leaves (alpha-cutout cards, double sided, backlit)
  const leaves = new MeshStandardNodeMaterial();
  leaves.name = 'MistFallLeaves';
  leaves.map = atlas;
  leaves.side = DoubleSide;
  leaves.roughness = L.roughness;
  leaves.metalness = 0;
  leaves.alphaTest = L.alphaTest;
  leaves.shadowSide = DoubleSide;

  const lTex = texture(atlas, uv());
  const lTint = attribute('aTint', 'vec3');
  const lWind = attribute('aWind', 'vec3'); // x lever, y flutter (card tip weight), z phase
  const leafCol = vec3(lTex.rgb).mul(lTint).mul(L.brightness);

  const lDir = uniform(sunDir.clone().normalize());
  const lCol = createSssLight(sunColor);
  const viewDir = cameraPosition.sub(positionWorld).normalize();
  // light arriving from behind the leaf (looking toward the sun) + thin wrap transmission
  const toward = clamp(dot(viewDir.negate(), lDir), 0.0, 1.0);
  const wrap = clamp(dot(normalWorld.negate(), lDir).mul(0.5).add(0.5), 0.0, 1.0);
  const trans = toward.mul(toward).mul(0.9).add(0.14).mul(wrap.mul(0.62).add(0.38));
  const sssCol = vec3(L.sssColor[0], L.sssColor[1], L.sssColor[2]);
  leaves.emissiveNode = leafCol.mul(sssCol).mul(lCol).mul(trans).mul(L.sssGain);
  leaves.colorNode = leafCol;
  leaves.opacityNode = lTex.a;
  leaves.maskNode = lTex.a.sub(L.alphaTest);
  leaves.positionNode = positionGeometry.add(makeWindOffset(wind, lWind.x, lWind.y, lWind.z));

  return { bark, leaves };
}

/** Rotate a local-space point around Y, add base. */
function placePoint(out, i, x, y, z, rot, bx, by, bz) {
  const c = Math.cos(rot), s = Math.sin(rot);
  out[i] = x * c + z * s + bx;
  out[i + 1] = y + by;
  out[i + 2] = -x * s + z * c + bz;
}

/** Grow every placed tree and merge per species into wood + leaf geometries. */
export function buildTreeForest() {
  const placements = selectTreePlacements();
  const rng = makeRng((CONFIG.seed % 100000) + 777);
  const bySpecies = {};
  const stats = { trees: placements.length, bySpecies: {} };

  for (const p of placements) {
    const tintBase = speciesTints[p.species].leaf;
    const tree = growTree(p.species, p.seed, { scale: p.scale, leafTint: tintBase });
    const b = tree.buffers;
    const bucket = bySpecies[p.species] || (bySpecies[p.species] = {
      wpos: [], wnrm: [], wuv: [], wbark: [], wwind: [], widx: [],
      lpos: [], lnrm: [], luv: [], ltint: [], lwind: [], lidx: [],
      wCount: 0, lCount: 0,
    });

    const rot = p.rotY, bx = p.x, by = p.y, bz = p.z;
    const phase = rng() * Math.PI * 2;
    const H = tree.height;
    const barkTint = speciesTints[p.species].bark;
    const wBase = bucket.wCount;
    const wVerts = b.wpos.length / 3;
    for (let i = 0; i < wVerts; i++) {
      const x = b.wpos[i * 3], y = b.wpos[i * 3 + 1], z = b.wpos[i * 3 + 2];
      const c = Math.cos(rot), s = Math.sin(rot);
      const wx = x * c + z * s + bx, wz = -x * s + z * c + bz;
      bucket.wpos.push(wx, y + by, wz);
      const nx = b.wnrm[i * 3], ny = b.wnrm[i * 3 + 1], nz = b.wnrm[i * 3 + 2];
      bucket.wnrm.push(nx * c + nz * s, ny, -nx * s + nz * c);
      bucket.wuv.push(b.wuv[i * 2], b.wuv[i * 2 + 1]);
      bucket.wbark.push(barkTint[0], barkTint[1], barkTint[2]);
      const lever = Math.pow(Math.max(0, Math.min(1, b.wlev[i] / H)), 2);
      bucket.wwind.push(lever, 0, phase);
    }
    for (const idx of b.widx) bucket.widx.push(idx + wBase);
    bucket.wCount += wVerts;

    const lBase = bucket.lCount;
    const lVerts = b.lpos.length / 3;
    for (let i = 0; i < lVerts; i++) {
      const x = b.lpos[i * 3], y = b.lpos[i * 3 + 1], z = b.lpos[i * 3 + 2];
      const c = Math.cos(rot), s = Math.sin(rot);
      bucket.lpos.push(x * c + z * s + bx, y + by, -x * s + z * c + bz);
      const nx = b.lnrm[i * 3], ny = b.lnrm[i * 3 + 1], nz = b.lnrm[i * 3 + 2];
      bucket.lnrm.push(nx * c + nz * s, ny, -nx * s + nz * c);
      bucket.luv.push(b.luv[i * 2], b.luv[i * 2 + 1]);
      bucket.ltint.push(b.ltint[i * 3], b.ltint[i * 3 + 1], b.ltint[i * 3 + 2]);
      const lever = Math.pow(Math.max(0, Math.min(1, b.llev[i] / H)), 2);
      bucket.lwind.push(lever, b.lflt[i * 3], phase);
    }
    for (const idx of b.lidx) bucket.lidx.push(idx + lBase);
    bucket.lCount += lVerts;

    stats.bySpecies[p.species] = (stats.bySpecies[p.species] || 0) + 1;
  }

  const parts = [];
  for (const [species, k] of Object.entries(bySpecies)) {
    const woodGeo = new THREE.BufferGeometry();
    woodGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k.wpos), 3));
    woodGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(k.wnrm), 3));
    woodGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(k.wuv), 2));
    woodGeo.setAttribute('aBarkTint', new THREE.BufferAttribute(new Float32Array(k.wbark), 3));
    woodGeo.setAttribute('aWind', new THREE.BufferAttribute(new Float32Array(k.wwind), 3));
    woodGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(k.widx), 1));
    woodGeo.computeBoundingSphere();

    const leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k.lpos), 3));
    leafGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(k.lnrm), 3));
    leafGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(k.luv), 2));
    leafGeo.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(k.ltint), 3));
    leafGeo.setAttribute('aWind', new THREE.BufferAttribute(new Float32Array(k.lwind), 3));
    leafGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(k.lidx), 1));
    leafGeo.computeBoundingSphere();

    parts.push({
      species, woodGeo, leafGeo,
      woodTris: k.widx.length / 3, leafTris: k.lidx.length / 3,
      trees: stats.bySpecies[species],
    });
  }
  stats.woodTris = parts.reduce((a, p) => a + p.woodTris, 0);
  stats.leafTris = parts.reduce((a, p) => a + p.leafTris, 0);
  return { parts, stats };
}

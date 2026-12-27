/**
 * Hanging vines and ivy curtains on the hero cliff face.
 *
 * Each strand is a ribbon that follows the actual cliff surface (heroCliffPoint) from
 * just under the lip downward, pushed slightly outward so it never sinks into the rock.
 * Leaf cards use the baked broadleaf atlas cell and swing on the shared gust field,
 * anchored at the root (top) and growing quadratically toward the hanging tip.
 * One stem mesh + one leaf mesh = two draw calls for the whole cliff.
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, DoubleSide } from 'three/webgpu';
import {
  vec3, vec4, float, texture, uv, attribute, uniform,
  positionGeometry, positionWorld, normalWorld, cameraPosition,
  dot, clamp, sin,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp, clamp as clampJS } from '../utils/noise.js';
import { heroCliffPoint } from '../terrain/layout.js';
import { gustAt, WIND_DIR, WIND_SIDE } from './wind.js';
import { LEAF_CELLS } from './species.js';
import { makeWindOffset } from './trees.js';
import { createSssLight } from './nightLight.js';

const V = CONFIG.vegetation;
const VC = V.vines;

function norm(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Sample points of one hanging strand in world space, following the cliff surface. */
function strandSamples(s, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const v = VC.vTop - s.lengthV * t;
    const x = clampJS(s.x + s.drift * Math.sin(t * 2.3 + s.phase) * t, -19.2, 19.2);
    const p = heroCliffPoint(x, v);
    // float a little off the wall; sag a touch more mid-strand, flick over ledges
    const off = s.offsetZ * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1)))
      + 0.07 * Math.sin(t * 11.0 + s.phase * 3.0) * t;
    const pOut = heroCliffPoint(x, v);
    pts.push({ x: pOut.x, y: pOut.y + 0.03, z: pOut.z + off, t });
  }
  return pts;
}

export function createVines({ wind, atlas, barkTex, sunDir, sunColor }) {
  const rng = makeRng((CONFIG.seed % 100000) + 9317);
  const n = Math.max(4, VC.segments);

  // ---- strand anchors: clustered, biased toward the flanks of the fall
  const strands = [];
  let attempts = 0;
  while (strands.length < VC.strands && attempts < 6000) {
    attempts++;
    const side = rng() < 0.5 ? -1 : 1;
    const u = rng();
    const ax = side * (VC.xRange[0] + Math.pow(u, 1.3) * (VC.xRange[1] - VC.xRange[0]));
    const cluster = 1 + Math.floor(rng() * 3);
    for (let c = 0; c < cluster && strands.length < VC.strands; c++) {
      const x = ax + (rng() - 0.5) * 1.15;
      if (Math.abs(x) < 2.85 || Math.abs(x) > 18.8) continue;
      const lengthV = lerp(VC.lengthV[0], VC.lengthV[1], Math.pow(rng(), 1.35));
      strands.push({
        x, lengthV,
        offsetZ: lerp(VC.offsetZ[0], VC.offsetZ[1], rng()),
        phase: rng() * Math.PI * 2,
        drift: (rng() - 0.5) * 0.9,
        seed: rng(),
        tint: [lerp(0.78, 1.06, rng()), lerp(0.9, 1.08, rng()), lerp(0.74, 0.96, rng())],
      });
    }
  }

  // ---- geometry buffers
  const spos = [], snrm = [], suv = [], stint = [], swind = [], sidx = [];
  const lpos = [], lnrm = [], luv = [], ltint = [], lwind = [], lidx = [];
  const cell = LEAF_CELLS.broadleaf;

  for (const s of strands) {
    const pts = strandSamples(s, n);

    // ----- stem ribbon
    const sBase = spos.length / 3;
    const ring = [];
    for (let i = 0; i <= n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)];
      const tan = norm(b.x - a.x, b.y - a.y, b.z - a.z);
      // horizontal side vector perpendicular to the hanging tangent
      let side = norm(tan[1], -tan[0], 0);
      const w = VC.width * (1 - 0.72 * Math.pow(p.t, 1.35)) * (0.8 + 0.4 * s.seed);
      const nx = 0, ny = 0.25, nz = 1;
      const nn = norm(nx, ny, nz);
      const lever = Math.pow(p.t, 2) * 0.96;
      for (const sg of [-1, 1]) {
        spos.push(p.x + side[0] * w * 0.5 * sg, p.y, p.z + side[2] * w * 0.5 * sg);
        snrm.push(nn[0], nn[1], nn[2]);
        suv.push(sg < 0 ? 0 : 1, p.t * 4.5 + s.seed * 3);
        stint.push(0.52 + 0.24 * s.tint[0], 0.54 + 0.22 * s.tint[1], 0.3 + 0.16 * s.tint[2]);
        swind.push(lever, 0, s.phase);
      }
      ring.push({ p, side, w });
      if (i > 0) {
        const a0 = sBase + (i - 1) * 2, b0 = a0 + 1, c0 = a0 + 2, d0 = a0 + 3;
        sidx.push(a0, c0, b0, b0, c0, d0);
      }
    }

    // ----- leaf cards along the strand
    for (let i = 1; i < n; i++) {
      const p = pts[i];
      const pa = pts[i - 1], pb = pts[Math.min(n, i + 1)];
      const tSide = norm(pb.y - pa.y, -(pb.x - pa.x), 0); // horizontal, across the strand
      for (let k = 0; k < VC.leavesPerSegment; k++) {
        if (rng() > 0.94) continue;
        const size = lerp(VC.leafSize[0], VC.leafSize[1], rng()) * (0.7 + 0.36 * (1 - p.t));
        const w = size * 0.92;
        // leaves sprout alternately left and right of the stem, then droop down and out
        const lat = (k % 2 ? 1 : -1) * (0.05 + rng() * 0.14);
        const yaw = rng() * Math.PI * 2;
        const axisDir = norm(Math.cos(yaw) * 0.62 + lat * 0.8, -1, 0.3 + Math.sin(yaw) * 0.24);
        let side0 = norm(axisDir[1] * 1, -axisDir[0] * 1, 0.12); // cross(axis, up-ish + Z)
        if (Math.hypot(side0[0], side0[1], side0[2]) < 0.1) side0 = [1, 0, 0];
        // small twist around the hanging axis
        const tw = (rng() - 0.5) * 1.0;
        const sideA = side0;
        const sideB = norm(axisDir[1] * sideA[2] - axisDir[2] * sideA[1], axisDir[2] * sideA[0] - axisDir[0] * sideA[2], axisDir[0] * sideA[1] - axisDir[1] * sideA[0]);
        const sideDir = norm(sideA[0] * Math.cos(tw) + sideB[0] * Math.sin(tw), sideA[1] * Math.cos(tw) + sideB[1] * Math.sin(tw), sideA[2] * Math.cos(tw) + sideB[2] * Math.sin(tw));
        const nrmDir = norm(sideDir[1] * axisDir[2] - sideDir[2] * axisDir[1], sideDir[2] * axisDir[0] - sideDir[0] * axisDir[2], sideDir[0] * axisDir[1] - sideDir[1] * axisDir[0]);
        // make sure the card normal faces generally outward (+Z) for consistent shading
        const flip = nrmDir[2] < 0 ? -1 : 1;
        const bx = p.x + tSide[0] * lat + sideDir[0] * (rng() - 0.5) * 0.08;
        const by = p.y + (rng() - 0.5) * 0.14;
        const bz = p.z + 0.03 + sideDir[2] * lat + rng() * 0.07;

        const lever = Math.pow(p.t, 2) * 0.96;
        const vTint = 0.82 + rng() * 0.3;
        const tr = VC.tint[0] * s.tint[0] * vTint;
        const tg = VC.tint[1] * s.tint[1] * vTint;
        const tb = VC.tint[2] * s.tint[2] * vTint;
        const base = lpos.length / 3;
        const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
        for (const [cx, cy] of corners) {
          const droop = cy * cy * size * 0.12;
          const qx = bx + sideDir[0] * cx * w + axisDir[0] * cy * size;
          const qy = by + sideDir[1] * cx * w + axisDir[1] * cy * size;
          const qz = bz + sideDir[2] * cx * w + axisDir[2] * cy * size + droop;
          lpos.push(qx, qy, qz);
          // rounded normal: card normal + axis + outward bias
          const rn = norm(nrmDir[0] * flip * 0.5 + axisDir[0] * 0.35 * cy + 0.03, nrmDir[1] * flip * 0.5 + axisDir[1] * 0.35 * cy + 0.25, nrmDir[2] * flip * 0.5 + axisDir[2] * 0.35 * cy + 0.5);
          lnrm.push(rn[0], rn[1], rn[2]);
          luv.push(cx < 0 ? cell[0] : cell[2], cy === 0 ? cell[1] : cell[3]);
          ltint.push(tr, tg, tb);
          lwind.push(lever, p.t, s.phase + i * 0.11);
        }
        lidx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
  }

  // ---- stem mesh
  const stemGeo = new THREE.BufferGeometry();
  stemGeo.setAttribute('position', new THREE.Float32BufferAttribute(spos, 3));
  stemGeo.setAttribute('normal', new THREE.Float32BufferAttribute(snrm, 3));
  stemGeo.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2));
  stemGeo.setAttribute('aTint', new THREE.Float32BufferAttribute(stint, 3));
  stemGeo.setAttribute('aWind', new THREE.Float32BufferAttribute(swind, 3));
  stemGeo.setIndex(sidx);
  stemGeo.computeBoundingSphere();
  const stemMat = new MeshStandardNodeMaterial();
  stemMat.name = 'MistFallVineStems';
  stemMat.map = barkTex;
  stemMat.side = DoubleSide;
  stemMat.roughness = 0.88;
  stemMat.metalness = 0;
  const stTex = texture(barkTex, uv());
  const stTint = attribute('aTint', 'vec3');
  const stWind = attribute('aWind', 'vec3');
  stemMat.colorNode = vec3(stTex.rgb).mul(stTint).mul(0.95);
  stemMat.positionNode = positionGeometry.add(makeWindOffset(wind, stWind.x, float(0), stWind.z));
  const stemMesh = new THREE.Mesh(stemGeo, stemMat);
  stemMesh.name = 'CliffVineStems';
  stemMesh.castShadow = false;
  stemMesh.receiveShadow = true;
  stemMesh.frustumCulled = false;

  // ---- leaf mesh (alpha cutout + backlit SSS, same look as the tree leaves)
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
  leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(lnrm, 3));
  leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
  leafGeo.setAttribute('aTint', new THREE.Float32BufferAttribute(ltint, 3));
  leafGeo.setAttribute('aWind', new THREE.Float32BufferAttribute(lwind, 3));
  leafGeo.setIndex(lidx);
  leafGeo.computeBoundingSphere();

  const L = V.leaf;
  const leafMat = new MeshStandardNodeMaterial();
  leafMat.name = 'MistFallVineLeaves';
  leafMat.map = atlas;
  leafMat.side = DoubleSide;
  leafMat.shadowSide = DoubleSide;
  leafMat.roughness = L.roughness;
  leafMat.metalness = 0;
  leafMat.alphaTest = L.alphaTest;
  const lTex = texture(atlas, uv());
  const lTint2 = attribute('aTint', 'vec3');
  const lWind2 = attribute('aWind', 'vec3');
  const leafCol = vec3(lTex.rgb).mul(lTint2).mul(L.brightness * 0.92);
  const lDir = uniform(sunDir.clone().normalize());
  const lCol = createSssLight(sunColor);
  const viewDir = cameraPosition.sub(positionWorld).normalize();
  const toward = clamp(dot(viewDir.negate(), lDir), 0.0, 1.0);
  const wrap = clamp(dot(normalWorld.negate(), lDir).mul(0.5).add(0.5), 0.0, 1.0);
  const trans = toward.mul(toward).mul(0.85).add(0.12).mul(wrap.mul(0.6).add(0.4));
  const sssCol = vec3(L.sssColor[0], L.sssColor[1] * 0.94, L.sssColor[2] * 0.9);
  leafMat.emissiveNode = leafCol.mul(sssCol).mul(lCol).mul(trans).mul(L.sssGain);
  leafMat.colorNode = leafCol;
  leafMat.opacityNode = lTex.a;
  leafMat.maskNode = lTex.a.sub(L.alphaTest);
  leafMat.positionNode = positionGeometry.add(makeWindOffset(wind, lWind2.x, lWind2.y, lWind2.z));

  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.name = 'CliffVineLeaves';
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;
  leafMesh.frustumCulled = false;

  const group = new THREE.Group();
  group.name = 'CliffVines';
  group.add(stemMesh, leafMesh);

  return {
    group,
    stats: {
      strands: strands.length,
      stemTris: sidx.length / 3,
      leafTris: lidx.length / 3,
    },
  };
}

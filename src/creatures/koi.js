/**
 * Stage 4 — koi in the pond.
 *
 * Each fish is a unit-length lofted body (elliptical rings, dorsal + forked caudal fin,
 * pectoral fins) with per-vertex colours (body → belly gradient, koi patches/spots).
 * CPU swims the bodies along closed elliptical pond paths; TSL bends the body along a
 * travelling sine wave (amplitude growing toward the tail) so the fish actually undulate.
 * Fish are opaque and depth-written, so the transparent water surface tints whatever is
 * below it through the existing absorption alpha — no special pass needed.
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, DoubleSide } from 'three/webgpu';
import {
  vec3, float, attribute, uniform, positionGeometry,
  sin, cos, clamp, pow, smoothstep, mix,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp, fract, smoothstep as smoothstepJS } from '../utils/noise.js';

const K = CONFIG.creatures.koi;
const TAU = Math.PI * 2;

/** Lofted koi geometry, nose at +Z, unit length; aBody = (t, phase, bend freq, bend amp). */
function buildKoiGeometry(rng, phase, freq, amp, palette) {
  const pos = [], col = [], body = [], idx = [];
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // colour spots on the back (t along body, phi around the ring, radii)
  const spots = [];
  const nPatch = 2 + Math.floor(rng() * 2.4);
  for (let i = 0; i < nPatch; i++) {
    spots.push({
      t: 0.16 + rng() * 0.62, phi: (rng() - 0.5) * 2.2, rt: 0.07 + rng() * 0.13, rp: 0.55 + rng() * 0.7,
      color: palette.patch,
    });
  }
  if (rng() < 0.65) {
    for (let i = 0; i < 2; i++) {
      spots.push({
        t: 0.2 + rng() * 0.55, phi: (rng() - 0.5) * 2.0, rt: 0.045 + rng() * 0.07, rp: 0.35 + rng() * 0.45,
        color: palette.accent,
      });
    }
  }

  const colorAt = (x, y, z, t) => {
    // dark back → saturated body → pale belly
    const topness = smoothstepJS(-0.02, 0.09, y);
    const belly = smoothstepJS(0.02, -0.085, y);
    let c = mix3(mix3(palette.body, [palette.body[0] * 0.86, palette.body[1] * 0.86, palette.body[2] * 0.86], 0.0), palette.belly, belly * 0.85);
    c = mix3(c, [c[0] * 0.72, c[1] * 0.72, c[2] * 0.72], (1 - topness) * 0.25 * (1 - belly));
    // patches wrap over the back and both flanks
    const phi = Math.atan2(y, x);
    for (const s of spots) {
      let dp = Math.abs(phi - s.phi);
      // spots are painted on the dorsal side, mirrored to a second lobe at phi ± π/2
      const d1 = Math.hypot((t - s.t) / s.rt, dp / s.rp);
      const d2 = Math.hypot((t - s.t) / s.rt, (Math.abs(phi) - 1.45) / (s.rp * 1.05));
      const dd = Math.min(d1, d2) + (fract(Math.sin(t * 91.7 + phi * 37.3) * 43758.5) - 0.5) * 0.28;
      if (dd < 1.0) c = mix3(c, s.color, smoothstepJS(1.0, 0.72, dd));
    }
    return c;
  };

  const tArr = [0.0, 0.055, 0.15, 0.3, 0.46, 0.62, 0.77, 0.89, 1.0];
  const wArr = [0.3, 0.62, 0.88, 1.0, 0.95, 0.78, 0.55, 0.37, 0.25];
  const hArr = [0.24, 0.6, 0.86, 0.98, 1.0, 0.88, 0.66, 0.47, 0.37];
  const HW = 0.085, HH = 0.104;
  const RAD = 10;
  const push = (x, y, z, c, t) => {
    pos.push(x, y, z); col.push(c[0], c[1], c[2]); body.push(t, phase, freq, amp);
    return pos.length / 3 - 1;
  };

  // nose apex + body rings
  const ringStart = [];
  const apex = push(0, -0.008, 0.5, colorAt(0, 0.03, 0.5, 0.0), 0.0);
  for (let r = 1; r < tArr.length; r++) {
    const t = tArr[r];
    const z = 0.5 - t;
    ringStart.push(pos.length / 3);
    for (let s = 0; s < RAD; s++) {
      const phi = (s / RAD) * TAU;
      const x = Math.cos(phi) * wArr[r] * HW;
      const y = Math.sin(phi) * hArr[r] * HH - 0.01;
      push(x, y, z, colorAt(x, y, z, t), t);
    }
  }
  for (let s = 0; s < RAD; s++) idx.push(apex, ringStart[0] + s, ringStart[0] + ((s + 1) % RAD));
  for (let r = 0; r < ringStart.length - 1; r++) {
    for (let s = 0; s < RAD; s++) {
      const a = ringStart[r] + s, b = ringStart[r] + ((s + 1) % RAD);
      const c = ringStart[r + 1] + s, d = ringStart[r + 1] + ((s + 1) % RAD);
      idx.push(a, c, b, b, c, d);
    }
  }
  // tail-base cap
  const cb = pos.length / 3 - RAD;
  const tailC = push(0, -0.01, -0.5, palette.body, 1.0);
  for (let s = 0; s < RAD; s++) idx.push(tailC, cb + ((s + 1) % RAD), cb + s);

  // fins (thin double-sided sheets)
  const finTip = mix3(palette.body, [1, 1, 1], 0.22);
  const finRoot = mix3(palette.body, palette.patch, 0.35);
  const pushTri = (a, b, c) => { idx.push(a, b, c); };
  const v3 = (x, y, z, c, t) => push(x, y, z, c, t);

  // forked caudal fin (vertical plane)
  {
    const bt = v3(0, 0.034, -0.44, finRoot, 0.97), bb = v3(0, -0.04, -0.44, finRoot, 0.97);
    const ut = v3(0, 0.17, -0.84, finTip, 1.22), nt = v3(0, 0.006, -0.67, mix3(finRoot, finTip, 0.6), 1.16), lt = v3(0, -0.165, -0.82, finTip, 1.22);
    const midT = v3(0, 0.085, -0.66, mix3(finRoot, finTip, 0.5), 1.14), midB = v3(0, -0.085, -0.65, mix3(finRoot, finTip, 0.5), 1.14);
    pushTri(bt, midT, nt); pushTri(midT, ut, nt);
    pushTri(bb, nt, midB); pushTri(midB, nt, lt);
    pushTri(bt, nt, bb);
  }
  // dorsal sail
  {
    const a = v3(0, 0.094, 0.14, finRoot, 0.36), b = v3(0, 0.092, -0.1, finRoot, 0.6);
    const c = v3(0, 0.185, -0.07, finTip, 0.58), d = v3(0, 0.165, 0.045, finTip, 0.46);
    pushTri(a, b, c); pushTri(a, c, d);
  }
  // pectoral fins (pair)
  for (const s of [-1, 1]) {
    const a = v3(s * 0.062, -0.042, 0.25, finRoot, 0.26), b = v3(s * 0.205, -0.09, 0.1, finTip, 0.4);
    const c = v3(s * 0.16, -0.118, 0.035, finTip, 0.46), d = v3(s * 0.068, -0.072, 0.19, finRoot, 0.31);
    pushTri(a, b, c); pushTri(a, c, d);
  }
  // pelvic fins (small pair)
  for (const s of [-1, 1]) {
    const a = v3(s * 0.03, -0.062, -0.08, finRoot, 0.58), b = v3(s * 0.095, -0.115, -0.2, finTip, 0.7), c = v3(s * 0.035, -0.075, -0.17, finRoot, 0.67);
    pushTri(a, b, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aBody', new THREE.Float32BufferAttribute(body, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function createKoiMaterial(uTime) {
  const mat = new MeshStandardNodeMaterial();
  mat.name = 'MistFallKoi';
  mat.side = DoubleSide;
  mat.roughness = 0.42;
  mat.metalness = 0.0;
  mat.envMapIntensity = 0.75;

  const b = attribute('aBody', 'vec4'); // t along body (0 nose → ~1.2 tail tip), phase, freq, amp
  const c = attribute('aColor', 'vec3');
  const g = positionGeometry;
  // travelling bend: the wave starts at the head and grows as t^1.6 toward the tail
  const wave = sin(b.x.mul(4.6).sub(uTime.mul(b.z)).add(b.y));
  const dx = wave.mul(b.w).mul(pow(clamp(b.x, 0.0, 1.3), 1.6));
  mat.positionNode = g.add(vec3(dx, 0.0, 0.0));
  // shaded, slightly self-lit body so koi stay readable under the water tint
  const lit = mix(float(0.52), float(1.06), smoothstep(-0.1, 0.12, g.y));
  mat.colorNode = c.mul(lit).mul(1.06);
  mat.emissiveNode = c.mul(0.12);
  return mat;
}

export function createKoi() {
  const group = new THREE.Group();
  group.name = 'MistFallKoi';
  const uTime = uniform(0);
  const mat = createKoiMaterial(uTime);
  const rng = makeRng((CONFIG.seed % 100000) + 5151);
  const fish = [];

  K.paths.slice(0, K.paths.length).forEach((path, i) => {
    const [cx, cz, rx, rz, dir, ph0, depth, length] = path;
    const palette = K.palette[i % K.palette.length];
    const phase = rng() * TAU;
    const freq = lerp(K.bendFreq[0], K.bendFreq[1], rng());
    const amp = lerp(K.bendAmp[0], K.bendAmp[1], rng());
    const geo = buildKoiGeometry(rng, phase, freq, amp, palette);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `Koi_${i}`;
    mesh.scale.setScalar(length);
    mesh.frustumCulled = false;
    group.add(mesh);
    fish.push({
      mesh, cx, cz, rx, rz, dir, ph0, depth, length,
      speed: lerp(K.swimSpeed[0], K.swimSpeed[1], rng()),
      meanR: Math.max(0.5, 0.5 * (rx + rz)),
      wob: rng() * TAU,
      evalAngle(t) { return this.dir * (this.speed / this.meanR) * t + this.ph0 + 0.35 * Math.sin(t * 0.21 + this.wob); },
      posAt(th, out) {
        out.x = this.cx + Math.cos(th) * this.rx;
        out.z = this.cz + Math.sin(th) * this.rz;
        return out;
      },
    });
  });

  const pa = { x: 0, z: 0 }, pb = { x: 0, z: 0 };

  function update(elapsed) {
    uTime.value = elapsed;
    for (const f of fish) {
      const th = f.evalAngle(elapsed);
      const thN = f.evalAngle(elapsed + 0.06);
      f.posAt(th, pa); f.posAt(thN, pb);
      const vx = pb.x - pa.x, vz = pb.z - pa.z;
      f.mesh.position.set(pa.x, -f.depth + K.bob * Math.sin(elapsed * 0.7 + f.wob), pa.z);
      f.mesh.rotation.y = Math.atan2(vx, vz) + 0.06 * Math.sin(elapsed * 0.9 + f.wob);
      f.mesh.rotation.z = 0.07 * Math.sin(th * 2.0 + elapsed * 0.4 + f.wob); // gentle roll with the turn
    }
  }

  return { group, uTime, fish, stats: { fish: fish.length }, update };
}

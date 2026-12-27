/**
 * Stage 4 — butterflies and dragonflies.
 *
 * Butterflies: one instanced mesh per species (procedural wing sheet). CPU wanders each
 * insect between flower-height waypoints; TSL flaps both wings around the body axis
 * (the local flap delta is rotated into each instance's yawed frame).
 * Dragonflies: instanced body + translucent wing pair sharing transforms; CPU runs a
 * hover → dart state machine over the pond and stream, wings shimmer in TSL.
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial, DoubleSide, NormalBlending } from 'three/webgpu';
import {
  vec3, float, attribute, uniform, uv, texture, positionGeometry, positionLocal,
  sin, cos, abs, clamp, mix, smoothstep,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp, clamp as clampJS } from '../utils/noise.js';
import { terrainHeight, waterMasks } from '../terrain/layout.js';
import { bakeButterflyTexture } from '../particles/textures.js';

const B = CONFIG.creatures.butterflies;
const DF = CONFIG.creatures.dragonflies;
const TAU = Math.PI * 2;

/* ================================================================ butterflies */

/** Unit-wingspan butterfly: right/left wing quads + narrow body, in the XZ plane facing +Z. */
function buildButterflyGeometry() {
  const pos = [], uvs = [], wing = [], idx = [];
  const v = (x, y, z, u, w, wgt) => { pos.push(x, y, z); uvs.push(u, w); wing.push(wgt); return pos.length / 3 - 1; };
  // wings: root at x = 0 → u = 0.5, tip at |x| = 0.5 → u = 1 / 0
  for (const s of [1, -1]) {
    const b = pos.length / 3;
    v(0, 0, -0.5, 0.5, 0, 1);
    v(s * 0.5, 0, -0.5, s > 0 ? 1 : 0, 0, 1);
    v(s * 0.5, 0, 0.5, s > 0 ? 1 : 0, 1, 1);
    v(0, 0, 0.5, 0.5, 1, 1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // body quad sampling the dark body column
  {
    const b = pos.length / 3;
    const hw = 0.031;
    v(-hw, 0.006, -0.34, 0.47, 0.16, 0);
    v(hw, 0.006, -0.34, 0.53, 0.16, 0);
    v(hw, 0.006, 0.4, 0.53, 0.9, 0);
    v(-hw, 0.006, 0.4, 0.47, 0.9, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setIndex(idx);
  return g;
}

/** Wing-flap position node shared by butterflies: positionLocal already has the instance matrix. */
function wingFlapNode(uTime) {
  const w = attribute('aWing', 'float');
  const flip = attribute('aFlip', 'vec2');   // phase, flap speed (rad/s)
  const yaw = attribute('aYaw', 'vec3');     // cos(yaw), sin(yaw), scale
  const g = positionGeometry;
  const angle = float(0.3).add(sin(uTime.mul(flip.y).add(flip.x)).mul(0.95)); // rad: negative fold → past vertical
  const ca = cos(angle), sa = sin(angle);
  const dxLocal = g.x.mul(ca).sub(g.x).mul(w);
  const dyLocal = abs(g.x).mul(sa).mul(w);
  // rotate the local delta into the instance's yawed, scaled frame
  return positionLocal.add(vec3(
    yaw.x.mul(dxLocal).mul(yaw.z),
    dyLocal.mul(yaw.z),
    yaw.y.negate().mul(dxLocal).mul(yaw.z),
  ));
}

function createButterflies({ uTime, flowers }) {
  const group = new THREE.Group();
  group.name = 'MistFallButterflies';
  const rng = makeRng((CONFIG.seed % 100000) + 5301);
  const geo = buildButterflyGeometry();

  // spread the count over the species round-robin, shuffled deterministically
  const nSpecies = B.species.length;
  const buckets = Array.from({ length: nSpecies }, () => []);
  for (let i = 0; i < B.count; i++) buckets[rng() < 0.5 ? (i % nSpecies) : Math.floor(rng() * nSpecies)].push(i);

  // flower homes: prefer blossoms in the hero basin (z 4..34, |x| < 15)
  const homes = flowers.filter((f) => f.z > 3.5 && f.z < 35 && Math.abs(f.x) < 15.5);
  const homeList = homes.length ? homes : flowers;
  const pickHome = () => {
    const f = homeList[Math.floor(rng() * homeList.length) % homeList.length];
    return { x: f.x + (rng() - 0.5) * 1.2, z: f.z + (rng() - 0.5) * 1.2 };
  };

  const meshes = [];
  buckets.forEach((members, k) => {
    if (!members.length) return;
    const sp = B.species[k];
    const tex = bakeButterflyTexture(sp, 900 + k * 17);
    const mat = new MeshBasicNodeMaterial();
    mat.name = `MistFallButterfly_${k}`;
    mat.map = tex;
    mat.alphaTest = 0.36;
    mat.side = DoubleSide;
    mat.fog = true;
    const t = texture(tex, uv());
    const tint = attribute('aTint', 'vec3');
    mat.colorNode = vec3(t.rgb).mul(tint).mul(1.1);
    mat.opacityNode = t.a;
    mat.maskNode = t.a.sub(0.36);
    mat.positionNode = wingFlapNode(uTime);

    const n = members.length;
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = `Butterflies_${k}`;
    mesh.frustumCulled = false;
    const aFlip = new Float32Array(n * 2), aTint = new Float32Array(n * 3), aYaw = new Float32Array(n * 3);
    const agents = [];
    for (let i = 0; i < n; i++) {
      const home = pickHome();
      const gy = terrainHeight(home.x, home.z);
      const a = {
        home, homeY: gy, pos: new THREE.Vector3(home.x, gy + 0.7 + rng() * 0.5, home.z),
        target: new THREE.Vector3(home.x, gy + 0.8, home.z), vel: new THREE.Vector3(), timer: 0,
        yaw: rng() * TAU, yawRate: 0,
        speed: lerp(B.speed[0], B.speed[1], rng()), size: lerp(B.size[0], B.size[1], rng()),
        phase: rng() * TAU, flapSpeed: lerp(B.flapHz[0], B.flapHz[1], rng()) * TAU, seed: rng() * TAU,
        range: 0.9 + rng() * 1.9,
      };
      agents.push(a);
      aFlip[i * 2] = a.phase; aFlip[i * 2 + 1] = a.flapSpeed;
      const v = lerp(0.82, 1.1, rng());
      aTint[i * 3] = v; aTint[i * 3 + 1] = v; aTint[i * 3 + 2] = v;
    }
    // each species mesh needs its own per-instance attribute buffers, so clone the base geometry
    const own = geo.clone();
    own.setAttribute('aFlip', new THREE.InstancedBufferAttribute(aFlip, 2));
    own.setAttribute('aTint', new THREE.InstancedBufferAttribute(aTint, 3));
    own.setAttribute('aYaw', new THREE.InstancedBufferAttribute(aYaw, 3));
    mesh.geometry = own;
    meshes.push({ mesh, agents, aYaw });
    group.add(mesh);
  });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3();
  const dir = new THREE.Vector3();

  function retarget(a) {
    for (let tries = 0; tries < 4; tries++) {
      const ang = rng() * TAU, rad = Math.sqrt(rng()) * a.range;
      const tx = a.home.x + Math.cos(ang) * rad, tz = a.home.z + Math.sin(ang) * rad;
      const ty = terrainHeight(tx, tz) + 0.35 + rng() * 0.85;
      if (ty > a.homeY + 2.4 || ty < -0.2) continue;
      a.target.set(tx, ty, tz);
      a.timer = 1.4 + rng() * 3.4;
      return;
    }
    a.target.set(a.home.x, a.homeY + 0.9, a.home.z);
    a.timer = 2.0;
  }

  function update(elapsed, dt) {
    for (const { mesh, agents, aYaw } of meshes) {
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i];
        a.timer -= dt;
        dir.subVectors(a.target, a.pos);
        const dist = dir.length();
        if (a.timer <= 0 || dist < 0.24) retarget(a);
        const sp = a.speed;
        if (dist > 1e-4) {
          dir.multiplyScalar(sp / dist);
          const k = Math.min(1, dt * 2.6);
          a.vel.x += (dir.x - a.vel.x) * k;
          a.vel.y += (dir.y - a.vel.y) * k;
          a.vel.z += (dir.z - a.vel.z) * k;
        }
        a.pos.addScaledVector(a.vel, dt);
        // keep a safe height over the ground / water
        const floor = Math.max(terrainHeight(a.pos.x, a.pos.z), 0.04) + 0.22;
        if (a.pos.y < floor) a.pos.y = floor;

        const hSpeed = Math.hypot(a.vel.x, a.vel.z);
        const targetYaw = hSpeed > 0.05 ? Math.atan2(a.vel.x, a.vel.z) : a.yaw;
        let dy = targetYaw - a.yaw;
        while (dy > Math.PI) dy -= TAU;
        while (dy < -Math.PI) dy += TAU;
        a.yaw += dy * Math.min(1, dt * 5.0);

        // bouncy flutter + gentle bank into turns
        const bounce = Math.sin(elapsed * 7.5 + a.seed) * 0.05;
        const roll = Math.sin(elapsed * 2.3 + a.seed * 1.7) * 0.22 + clampJS(dy * 0.6, -0.45, 0.45);
        const pitch = -0.16 * Math.min(1, hSpeed / Math.max(0.2, a.speed));
        p3.set(a.pos.x, a.pos.y + bounce, a.pos.z);
        e.set(pitch, a.yaw, roll, 'YXZ');
        q.setFromEuler(e);
        s3.setScalar(a.size);
        m4.compose(p3, q, s3);
        mesh.setMatrixAt(i, m4);
        aYaw[i * 3] = Math.cos(a.yaw); aYaw[i * 3 + 1] = Math.sin(a.yaw); aYaw[i * 3 + 2] = a.size;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aYaw.needsUpdate = true;
    }
  }

  return { group, meshes, stats: { butterflies: B.count, species: meshes.length }, update };
}

/* ================================================================ dragonflies */

/** Unit-length dragonfly body (tail −Z → head +Z) with a per-ring colour gradient. */
function buildDragonflyBodyGeometry() {
  const rings = [
    // z, radius, colour
    [-0.52, 0.012, [0.2, 0.52, 0.78]],
    [-0.4, 0.02, [0.14, 0.42, 0.68]],
    [-0.24, 0.026, [0.07, 0.26, 0.44]],
    [-0.08, 0.03, [0.05, 0.18, 0.3]],
    [0.0, 0.052, [0.1, 0.22, 0.14]],
    [0.12, 0.06, [0.12, 0.24, 0.13]],
    [0.2, 0.03, [0.08, 0.13, 0.1]],
    [0.235, 0.03, [0.05, 0.1, 0.11]],
    [0.275, 0.052, [0.04, 0.13, 0.16]],
    [0.31, 0.03, [0.03, 0.09, 0.11]],
  ];
  const RAD = 7;
  const pos = [], col = [], idx = [];
  for (let r = 0; r < rings.length; r++) {
    const [z, rad, c] = rings[r];
    for (let s = 0; s < RAD; s++) {
      const a = (s / RAD) * TAU;
      pos.push(Math.cos(a) * rad, Math.sin(a) * rad * 0.92, z);
      // bright dorsal stripe on the abdomen, darker flanks
      const top = Math.max(0, Math.sin(a));
      col.push(c[0] * (0.85 + top * 0.5), c[1] * (0.85 + top * 0.45), c[2] * (0.85 + top * 0.35));
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < RAD; s++) {
      const a = r * RAD + s, b = r * RAD + ((s + 1) % RAD), c = a + RAD, d = b + RAD;
      idx.push(a, b, c, b, d, c);
    }
  }
  // tail tip + face caps
  const tip = pos.length / 3; pos.push(0, 0, -0.54); col.push(0.22, 0.56, 0.82);
  for (let s = 0; s < RAD; s++) idx.push(tip, (s + 1) % RAD, s);
  const face = pos.length / 3; pos.push(0, 0, 0.335); col.push(0.03, 0.08, 0.1);
  const last = (rings.length - 1) * RAD;
  for (let s = 0; s < RAD; s++) idx.push(face, last + s, last + ((s + 1) % RAD));

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Four narrow wing quads (two per side), hinge along the body axis. */
function buildDragonflyWingGeometry() {
  const pos = [], idx = [];
  const quad = (p0, p1, p2, p3) => {
    const b = pos.length / 3;
    pos.push(...p0, ...p1, ...p2, ...p3);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (const s of [1, -1]) {
    // fore wing
    quad([s * 0.03, 0.03, 0.16], [s * 0.8, 0.03, 0.23], [s * 0.78, 0.03, 0.1], [s * 0.03, 0.03, 0.07]);
    // hind wing (swept back, slightly wider)
    quad([s * 0.03, 0.02, 0.0], [s * 0.76, 0.02, -0.03], [s * 0.72, 0.02, -0.15], [s * 0.03, 0.02, -0.1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function createDragonflies({ uTime }) {
  const group = new THREE.Group();
  group.name = 'MistFallDragonflies';
  const rng = makeRng((CONFIG.seed % 100000) + 5491);
  const n = DF.count;

  // body
  const bodyMat = new MeshBasicNodeMaterial();
  bodyMat.name = 'MistFallDragonflyBody';
  bodyMat.side = DoubleSide;
  bodyMat.colorNode = attribute('aColor', 'vec3').mul(1.18);
  const bodyGeo = buildDragonflyBodyGeometry();
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
  bodies.name = 'DragonflyBodies';
  bodies.frustumCulled = false;

  // wings (transparent, shimmering)
  const wingMat = new MeshBasicNodeMaterial();
  wingMat.name = 'MistFallDragonflyWings';
  wingMat.side = DoubleSide;
  wingMat.transparent = true;
  wingMat.depthWrite = false;
  wingMat.blending = NormalBlending;
  const wingGeo = buildDragonflyWingGeometry();
  const aFlip = new Float32Array(n * 2), aYaw = new Float32Array(n * 3);
  wingGeo.setAttribute('aFlip', new THREE.InstancedBufferAttribute(aFlip, 2));
  wingGeo.setAttribute('aYaw', new THREE.InstancedBufferAttribute(aYaw, 3));
  {
    const flip = attribute('aFlip', 'vec2');
    const yaw = attribute('aYaw', 'vec3');
    const g = positionGeometry;
    const angle = float(0.14).add(sin(uTime.mul(flip.y).add(flip.x)).mul(0.3));
    const ca = cos(angle), sa = sin(angle);
    const dxLocal = g.x.mul(ca).sub(g.x);
    const dyLocal = abs(g.x).mul(sa).add(g.y);
    wingMat.positionNode = positionLocal.add(vec3(
      yaw.x.mul(dxLocal).mul(yaw.z), dyLocal.mul(yaw.z), yaw.y.negate().mul(dxLocal).mul(yaw.z),
    ));
    const shimmer = sin(uTime.mul(2.1).add(flip.x)).mul(0.5).add(0.5);
    wingMat.colorNode = vec3(DF.wingColor[0], DF.wingColor[1], DF.wingColor[2]).mul(shimmer.mul(0.3).add(0.85));
    wingMat.opacityNode = float(DF.wingOpacity).add(shimmer.mul(0.12));
  }
  const wings = new THREE.InstancedMesh(wingGeo, wingMat, n);
  wings.name = 'DragonflyWings';
  wings.frustumCulled = false;
  wings.renderOrder = 4;

  // water/reed sites for anchors: random points over the pond + mouth of the stream
  const waterPoint = () => {
    for (let i = 0; i < 60; i++) {
      const x = (rng() - 0.5) * 17;
      const z = -2.6 + rng() * 17.5;
      const m = waterMasks(x, z);
      if (m.pd < 0.86 || (m.across < m.hw - 0.6 && z > 10.5 && z < 20)) return { x, z };
    }
    return { x: 0, z: 6 };
  };

  const agents = [];
  for (let i = 0; i < n; i++) {
    const w = waterPoint();
    const a = {
      pos: new THREE.Vector3(w.x, 0.55 + rng() * 0.5, w.z),
      anchor: new THREE.Vector3(), target: new THREE.Vector3(), from: new THREE.Vector3(),
      state: 'hover', timer: 0.4 + rng() * 1.6, t: 0, dur: 0.4,
      yaw: rng() * TAU, seed: rng() * TAU, scale: DF.length * lerp(0.9, 1.12, rng()),
      hoverA: 0.08 + rng() * 0.14, hoverB: 0.06 + rng() * 0.1, hoverF: 1.1 + rng() * 0.9, hoverH: 0.3 + rng() * 0.5,
    };
    const w2 = waterPoint();
    a.anchor.set(w2.x, (terrainHeight(w2.x, w2.z) > 0 ? 0 : 0) + a.hoverH + 0.12, w2.z);
    a.target.copy(a.anchor);
    agents.push(a);
    aFlip[i * 2] = a.seed; aFlip[i * 2 + 1] = 58 + rng() * 14;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3();

  function startDart(a) {
    // short darts to a nearby patch of water, so speed matches DF.speed instead of
    // teleporting across the whole pond
    for (let k = 0; k < 14; k++) {
      const ang = rng() * TAU, rad = 1.0 + rng() * 2.8;
      const x = a.pos.x + Math.cos(ang) * rad, z = a.pos.z + Math.sin(ang) * rad;
      const m = waterMasks(x, z);
      const overWater = m.pd < 0.9 || (z > 10.5 && z < 26 && Math.abs(x - m.cx) < m.hw - 0.5);
      if (!overWater) continue;
      a.from.copy(a.pos);
      a.target.set(x, 0.3 + rng() * 0.7, z);
      a.dur = Math.max(DF.dart[0], Math.min(DF.dart[1] * 1.3, rad / DF.speed));
      a.t = 0;
      a.state = 'dart';
      return;
    }
    a.timer = 0.4 + rng() * 0.9; // no water nearby: stay hovering and retry later
  }
  function startHover(a) {
    // settle around wherever the dart ended, with a small lissajous drift
    a.anchor.copy(a.pos);
    a.anchor.y = Math.max(0.26, Math.min(1.25, a.anchor.y));
    a.timer = lerp(DF.hover[0], DF.hover[1], rng());
    a.state = 'hover';
  }

  function update(elapsed, dt) {
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      let roll = 0;
      if (a.state === 'hover') {
        a.timer -= dt;
        const w = elapsed * a.hoverF + a.seed;
        const px = a.anchor.x + Math.sin(w) * a.hoverA, pz = a.anchor.z + Math.cos(w * 0.83) * a.hoverB;
        const py = a.anchor.y + Math.sin(w * 1.7) * 0.06;
        const vx = px - a.pos.x, vz = pz - a.pos.z;
        a.pos.x += vx * Math.min(1, dt * 7); a.pos.z += vz * Math.min(1, dt * 7); a.pos.y += (py - a.pos.y) * Math.min(1, dt * 7);
        // hover: face the wind/sway direction loosely
        a.yaw += Math.sin(w * 0.5) * dt * 1.4;
        if (a.timer <= 0) startDart(a);
      } else {
        a.t += dt;
        const k = Math.min(1, a.t / a.dur);
        const e2 = k * k * (3 - 2 * k);
        const nx = a.from.x + (a.target.x - a.from.x) * e2;
        const nz = a.from.z + (a.target.z - a.from.z) * e2;
        const ny = a.from.y + (a.target.y - a.from.y) * e2 + Math.sin(Math.PI * k) * 0.22;
        const dx = nx - a.pos.x, dz = nz - a.pos.z;
        if (Math.hypot(dx, dz) > 0.002) {
          const ty = Math.atan2(dx, dz);
          let dy = ty - a.yaw;
          while (dy > Math.PI) dy -= TAU;
          while (dy < -Math.PI) dy += TAU;
          a.yaw += dy * Math.min(1, dt * 16);
          roll = -Math.max(-0.5, Math.min(0.5, dy * 1.1));
        }
        a.pos.set(nx, ny, nz);
        if (k >= 1) startHover(a);
      }
      e.set(0.06, a.yaw, roll, 'YXZ');
      q.setFromEuler(e);
      s3.setScalar(a.scale);
      m4.compose(a.pos, q, s3);
      bodies.setMatrixAt(i, m4);
      wings.setMatrixAt(i, m4);
      aYaw[i * 3] = Math.cos(a.yaw); aYaw[i * 3 + 1] = Math.sin(a.yaw); aYaw[i * 3 + 2] = a.scale;
    }
    bodies.instanceMatrix.needsUpdate = true;
    wings.instanceMatrix.needsUpdate = true;
    wingGeo.attributes.aYaw.needsUpdate = true;
  }

  group.add(bodies, wings);
  return { group, stats: { dragonflies: n }, update };
}

/* ================================================================ builder */

export function createInsects({ flowers = [] }) {
  const group = new THREE.Group();
  group.name = 'MistFallInsects';
  const uTime = uniform(0);
  const butterflies = createButterflies({ uTime, flowers });
  const dragonflies = createDragonflies({ uTime });
  group.add(butterflies.group, dragonflies.group);
  return {
    group, uTime,
    stats: { ...butterflies.stats, ...dragonflies.stats },
    update(elapsed, dt) {
      uTime.value = elapsed;
      butterflies.update(elapsed, dt);
      dragonflies.update(elapsed, dt);
    },
  };
}

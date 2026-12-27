/**
 * Stage 4 — high-circling birds.
 *
 * One instanced mesh: a tapered body with a forked tail and two swept wings.
 * CPU flies each bird on a tilted circle high above the valley (thermal
 * circling); TSL flaps the wings around the shoulder axis, with the flap
 * amplitude growing toward the tips. At this distance the birds read as dark
 * silhouettes against the bright sky, so the material is a simple matte
 * standard surface tinted per instance.
 */
import * as THREE from 'three/webgpu';
import { MeshStandardNodeMaterial, DoubleSide } from 'three/webgpu';
import { vec3, float, attribute, uniform, positionGeometry, positionLocal, sin, cos, abs, max } from 'three/tsl';
import { CONFIG } from '../config.js';
import { makeRng, lerp } from '../utils/noise.js';

const B = CONFIG.creatures.birds;
const TAU = Math.PI * 2;

/**
 * Winged silhouette, nose at +Z, wingspan 1 along X.
 * aWing: 0 for the body, else the normalised distance from the shoulder (0 root → 1 tip).
 */
function buildBirdGeometry() {
  const pos = [], wing = [], idx = [];
  const v = (x, y, z, w) => { pos.push(x, y, z); wing.push(w); return pos.length / 3 - 1; };
  const tri = (a, b, c) => idx.push(a, b, c);

  const nose = v(0, 0.0, 0.5, 0);
  const top = v(0, 0.075, 0.08, 0);
  const bot = v(0, -0.07, 0.08, 0);
  const sL = v(-0.085, 0.0, 0.1, 0);
  const sR = v(0.085, 0.0, 0.1, 0);
  const tail = v(0, 0.02, -0.42, 0);
  const tailL = v(-0.13, 0.015, -0.58, 0);
  const tailR = v(0.13, 0.015, -0.58, 0);
  const tailM = v(0, 0.02, -0.46, 0);
  // body: octahedral fuselage
  tri(nose, top, sR); tri(nose, sR, bot); tri(nose, bot, sL); tri(nose, sL, top);
  tri(tail, sR, top); tri(tail, bot, sR); tri(tail, sL, bot); tri(tail, top, sL);
  // forked tail fan
  tri(tailM, tailL, sL); tri(tailM, tail, tailL);
  tri(tailM, sR, tailR); tri(tailM, tailR, tail);

  // wings: root chord z 0.2 … -0.16, swept tip at |x| = 0.5
  for (const s of [-1, 1]) {
    const r0 = v(s * 0.07, 0.045, 0.2, 0.0);
    const r1 = v(s * 0.07, 0.03, -0.17, 0.0);
    const m0 = v(s * 0.3, 0.05, 0.16, 0.48);
    const m1 = v(s * 0.3, 0.04, -0.14, 0.48);
    const t0 = v(s * 0.5, 0.045, 0.02, 1.0);
    const t1 = v(s * 0.42, 0.04, -0.16, 0.9);
    tri(r0, m0, m1); tri(r0, m1, r1);
    tri(m0, t0, t1); tri(m0, t1, m1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createBirds() {
  const group = new THREE.Group();
  group.name = 'MistFallBirds';
  const uTime = uniform(0);
  const rng = makeRng((CONFIG.seed % 100000) + 5631);
  const n = B.count;
  const geo = buildBirdGeometry();

  const aFlap = new Float32Array(n * 4);   // phase, flap speed (rad/s), amplitude, unused
  const aYaw = new Float32Array(n * 3);    // cos(yaw), sin(yaw), span
  const aTint = new Float32Array(n * 3);
  geo.setAttribute('aFlap', new THREE.InstancedBufferAttribute(aFlap, 4));
  geo.setAttribute('aYaw', new THREE.InstancedBufferAttribute(aYaw, 3));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(aTint, 3));

  const mat = new MeshStandardNodeMaterial();
  mat.name = 'MistFallBirds';
  mat.side = DoubleSide;
  mat.roughness = 0.92;
  mat.metalness = 0.0;
  mat.envMapIntensity = 0.25;

  {
    const w = attribute('aWing', 'float');
    const flap = attribute('aFlap', 'vec4');
    const yaw = attribute('aYaw', 'vec3');
    const g = positionGeometry;
    // glide-biased flap: long upstroke, quick downstroke, wings held at a shallow dihedral;
    // `flap.z` eases between full flapping and a near-glide so the phase never jumps
    const beat = sin(uTime.mul(flap.y).add(flap.x));
    const angle = float(0.16).add(beat.mul(0.62).mul(flap.z)).add(beat.mul(beat).mul(0.1).mul(flap.z));
    const ca = cos(angle), sa = sin(angle);
    const ax = abs(g.x);
    const dxLocal = g.x.mul(ca).sub(g.x).mul(w);
    const dyLocal = ax.mul(sa).mul(w).mul(0.92);
    mat.positionNode = positionLocal.add(vec3(
      yaw.x.mul(dxLocal).mul(yaw.z),
      dyLocal.mul(yaw.z),
      yaw.y.negate().mul(dxLocal).mul(yaw.z),
    ));
    mat.colorNode = attribute('aTint', 'vec3');
  }

  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.name = 'Birds';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  group.add(mesh);

  // circling lanes: centres sit over the left-hand valley shoulder, so from the hero
  // camera the flock sweeps across the open sky left of the cliff spur
  const agents = [];
  for (let i = 0; i < n; i++) {
    const radius = lerp(B.radius[0], B.radius[1], rng());
    const speed = lerp(B.speed[0], B.speed[1], rng());
    const a = {
      cx: lerp(-40, -28, rng()), cz: lerp(-22, -6, rng()),
      radius, radiusZ: radius * lerp(0.62, 0.95, rng()),
      y: lerp(B.height[0], B.height[1], rng()),
      bobA: lerp(0.5, 1.8, rng()), bobF: lerp(0.12, 0.3, rng()), bobP: rng() * TAU,
      dir: rng() < 0.75 ? 1 : -1,
      omega: speed / radius,
      phase: rng() * TAU,
      span: lerp(B.span[0], B.span[1], rng()),
      bank: B.bank * lerp(0.7, 1.25, rng()),
      flapChance: lerp(0.35, 0.75, rng()),         // fraction of the cycle spent flapping
      flapHz: lerp(B.flapHz[0], B.flapHz[1], rng()),
    };
    agents.push(a);
    aFlap[i * 4] = rng() * TAU;
    aFlap[i * 4 + 1] = a.flapHz * TAU;
    aFlap[i * 4 + 2] = 1;
    const v = lerp(0.82, 1.28, rng());
    aTint[i * 3] = B.color[0] * v; aTint[i * 3 + 1] = B.color[1] * v; aTint[i * 3 + 2] = B.color[2] * v;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3();

  function update(elapsed, dt = 0.016) {
    uTime.value = elapsed;
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      const th = a.phase + a.dir * a.omega * elapsed;
      const x = a.cx + Math.cos(th) * a.radius;
      const z = a.cz + Math.sin(th) * a.radiusZ;
      const y = a.y + Math.sin(elapsed * a.bobF + a.bobP) * a.bobA;
      // tangent of the ellipse (direction of flight)
      const tx = -Math.sin(th) * a.radius * a.dir;
      const tz = Math.cos(th) * a.radiusZ * a.dir;
      const yaw = Math.atan2(tx, tz);
      // flap in bursts, glide in between: the cycle eases the amplitude (never the phase)
      const cyc = Math.sin(elapsed * 0.33 * a.dir + a.phase * 3.1);
      const want = cyc < a.flapChance * 2 - 1 ? 1 : 0.12;
      aFlap[i * 4 + 2] += (want - aFlap[i * 4 + 2]) * Math.min(1, dt * 1.8);
      if (aFlap[i * 4 + 2] < 0.14) aFlap[i * 4] += dt * a.flapHz * TAU * (1 - aFlap[i * 4 + 2] / 1.0); // hold the wing while gliding
      const bank = -a.bank * a.dir;
      p3.set(x, y, z);
      e.set(-0.05 * Math.sin(elapsed * 0.2 + a.phase), yaw, bank, 'YXZ');
      q.setFromEuler(e);
      s3.setScalar(a.span);
      m4.compose(p3, q, s3);
      mesh.setMatrixAt(i, m4);
      aYaw[i * 3] = Math.cos(yaw); aYaw[i * 3 + 1] = Math.sin(yaw); aYaw[i * 3 + 2] = a.span;
    }
    mesh.instanceMatrix.needsUpdate = true;
    geo.attributes.aYaw.needsUpdate = true;
    geo.attributes.aFlap.needsUpdate = true;
  }

  return { group, mesh, stats: { birds: n }, update };
}

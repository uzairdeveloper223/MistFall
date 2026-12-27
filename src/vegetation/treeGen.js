/**
 * Procedural tree growth (CPU, deterministic).
 *
 * A plant is a growth hierarchy, not scattered cylinders:
 *   1. per-level species table (length, radius, sections, radial segments, children, …)
 *   2. queue-driven growth: every branch emits oriented tube rings with an intentional
 *      UV seam, advances with gnarliness amplified by 1/sqrt(radius) and tropism ∝ 1/radius
 *   3. stratified lateral children (seeded longitudinal slots, permuted angular slots)
 *      plus one terminal continuation per deciduous level
 *   4. leaves only after topology is stable: alpha cards along final-level twigs, double
 *      perpendicular cards, rounded normals from card normal + leaf axis + crown volume
 *
 * Output is in tree-local space (base at y = 0, +Y up), ready to be transformed and
 * merged by trees.js. All arrays are plain JS arrays; trees.js converts to typed arrays.
 */
import * as THREE from 'three/webgpu';
import { makeRng, clamp } from '../utils/noise.js';
import { SPECIES, LEAF_CELLS } from './species.js';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TAU = Math.PI * 2;

const qRotY = (a) => new THREE.Quaternion().setFromAxisAngle(UP, a);
const qRotX = (a) => new THREE.Quaternion().setFromAxisAngle(X_AXIS, a);
const qRotZ = (a) => new THREE.Quaternion().setFromAxisAngle(Z_AXIS, a);

function newTreeBuffers() {
  return {
    wpos: [], wnrm: [], wuv: [], wlev: [], widx: [],
    lpos: [], lnrm: [], luv: [], ltint: [], llev: [], lflt: [], lidx: [],
    leafRefs: [], // per-vertex helper data for the rounded normal pass
  };
}

/** Rotate `quat` so its local +Y bends toward `target` by at most `amount` radians. */
function applyTropism(quat, target, amount) {
  if (!(amount > 0)) return;
  const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const ang = Math.acos(clamp(dir.dot(target), -1, 1));
  if (ang < 1e-4) return;
  const axis = new THREE.Vector3().crossVectors(dir, target);
  if (axis.lengthSq() < 1e-10) return;
  axis.normalize();
  quat.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, Math.min(ang, amount)));
  quat.normalize();
}

/** Emit one tube ring per section. Returns stored sections for child placement. */
function emitTube(job, lvl, spec, rng, out, tropismTarget, tropismScale) {
  const n = job.sections;
  const step = job.length / n;
  const origin = job.origin.clone();
  const quat = job.quat.clone();
  const radial = Math.max(3, job.radial);
  const wraps = Math.max(1, Math.round(2 * Math.PI * job.radius / spec.barkWraps));
  const base = out.wpos.length / 3;
  const sections = [];
  const Y = new THREE.Vector3(), X = new THREE.Vector3(), Z = new THREE.Vector3();

  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let r = job.radius * (1 - lvl.taper * t);
    if (job.flare) r *= 1 + job.flare * Math.exp(-i * 1.1);
    r = Math.max(0.005, r);
    sections.push({ origin: origin.clone(), quat: quat.clone(), radius: r });

    Y.set(0, 1, 0).applyQuaternion(quat);
    X.set(1, 0, 0).applyQuaternion(quat);
    Z.set(0, 0, 1).applyQuaternion(quat);
    const v = t * job.length * 0.6;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      const nx = X.x * c + Z.x * s, ny = X.y * c + Z.y * s, nz = X.z * c + Z.z * s;
      out.wpos.push(origin.x + nx * r, origin.y + ny * r, origin.z + nz * r);
      out.wnrm.push(nx, ny, nz);
      out.wuv.push((j / radial) * wraps, v);
      out.wlev.push(origin.y + ny * r);
    }

    if (i < n) {
      origin.addScaledVector(Y, step);
      const gn = Math.max(1, 1 / Math.sqrt(Math.max(r, 0.02))) * lvl.gnarl * (job.gnarlMul ?? 1);
      quat.multiply(qRotX((rng() - 0.5) * 2 * gn));
      quat.multiply(qRotZ((rng() - 0.5) * 2 * gn));
      if (lvl.twist) quat.multiply(qRotY(lvl.twist * 0.5));
      // tropism: stronger on thin shoots (force / radius), capped below 0.2 rad per section
      applyTropism(quat, tropismTarget, Math.min(0.2, tropismScale / Math.max(r, 0.03)));
    }
  }

  const stride = radial + 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < radial; j++) {
      const a = base + i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      out.widx.push(a, c, b, b, c, d);
    }
  }
  return sections;
}

/** Interpolate a stored section list at along ∈ [0,1]. */
function sectionAt(sections, along) {
  const n = sections.length - 1;
  const s = clamp(along, 0, 1) * n;
  const i0 = Math.min(n - 1, Math.floor(s));
  const f = s - i0;
  const A = sections[i0], B = sections[i0 + 1];
  return {
    origin: A.origin.clone().lerp(B.origin, f),
    quat: B.quat.clone().slerp(A.quat, f), // starts from B toward A, per growth contract
    radius: A.radius + (B.radius - A.radius) * f,
  };
}

/** Stratified + permuted slot helper shared by lateral children and leaves. */
function makeSlots(count, start, rng) {
  const perm = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const k = Math.floor(rng() * (i + 1));
    [perm[i], perm[k]] = [perm[k], perm[i]];
  }
  const offset = rng();
  const slots = [];
  for (let s = 0; s < count; s++) {
    slots.push({
      along: start + (s + rng()) * ((1 - start) / count),
      azimuth: TAU * ((offset + (perm[s] + (rng() - 0.5) * 0.6)) / count),
    });
  }
  return slots;
}

/** Emit leaf cards along a final-level branch. */
function emitLeafCards(sections, leaf, rng, out, tint, leafMix) {
  const slots = makeSlots(leaf.perBranch, leaf.start, rng);
  const cellBlossom = LEAF_CELLS[leaf.cell];
  const cellLeaf = LEAF_CELLS.broadleaf;
  for (const slot of slots) {
    const sec = sectionAt(sections, slot.along);
    const useLeaf = leafMix && rng() < leafMix;
    const cell = useLeaf ? cellLeaf : cellBlossom;
    const size = leaf.size * (1 + (rng() - 0.5) * 2 * leaf.sizeVar);
    const q0 = sec.quat.clone().multiply(qRotY(slot.azimuth)).multiply(qRotX(leaf.angle + (rng() - 0.5) * 0.35));
    const cardCount = leaf.double ? 2 : 1;
    // leaf card base sits just off the twig surface
    const baseOrigin = sec.origin.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(sec.quat), -0.02);
    const leafOrigin = baseOrigin.clone();
    const tintVar = 0.84 + rng() * 0.32;
    const tr = tint[0] * tintVar * (useLeaf ? 1.0 : 1.0), tg = tint[1] * tintVar, tb = tint[2] * tintVar;

    for (let c = 0; c < cardCount; c++) {
      const q = q0.clone().multiply(qRotY(c === 1 ? Math.PI * 0.5 : 0));
      const nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const w = size;
      const L = size;
      const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
      const base = out.lpos.length / 3;
      for (const [cx, cy] of corners) {
        const p = leafOrigin.clone().addScaledVector(side, cx * w).addScaledVector(axis, cy * L);
        // gentle forward droop at the tip
        p.addScaledVector(nrm, -0.1 * L * cy * cy);
        out.lpos.push(p.x, p.y, p.z);
        // rounded leaf normal: card normal + axis from the leaf root (+ crown blend later)
        const rounded = nrm.clone().multiplyScalar(0.45).addScaledVector(axis, 0.85).addScaledVector(side, cx * 0.35).normalize();
        out.lnrm.push(rounded.x, rounded.y, rounded.z);
        const u = cx < 0 ? cell[0] : cell[2];
        const v = cy === 0 ? cell[1] : cell[3];
        out.luv.push(u, v);
        out.ltint.push(tr, tg, tb);
        out.llev.push(sec.origin.y);
        out.lflt.push(cy, cx < 0 ? 0 : 1, 0);
        out.leafRefs.push({ p, nrm: rounded.clone() });
      }
      out.lidx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
}

/**
 * Grow a branching (deciduous) tree from its species table.
 * @returns tree buffers + { height, crownCenter }
 */
export function growBranchingTree(speciesKey, seed, opts = {}) {
  const spec = SPECIES[speciesKey];
  const rng = makeRng(seed);
  const out = newTreeBuffers();
  const lastLevel = spec.levels.length - 1;
  const scale = opts.scale ?? 1;
  const leaf = { ...spec.leaf, size: spec.leaf.size * scale };

  // queue of branch jobs (BFS by level so budgets stay inspectable)
  const queue = [{
    level: 0,
    origin: new THREE.Vector3(0, 0, 0),
    quat: new THREE.Quaternion(),
    length: spec.levels[0].len * scale * (0.92 + rng() * 0.16),
    radius: spec.levels[0].radius * scale * (0.9 + rng() * 0.2),
    sections: spec.levels[0].sections,
    radial: spec.levels[0].radial,
    flare: spec.flare,
  }];

  while (queue.length) {
    const job = queue.shift();
    const lvl = spec.levels[job.level];
    const sections = emitTube(job, { ...lvl, taper: lvl.taper }, spec, rng, out, UP, spec.tropism);

    if (job.level < lastLevel) {
      const next = spec.levels[job.level + 1];
      // stratified lateral children
      if (lvl.children > 0) {
        const slots = makeSlots(lvl.children, lvl.childStart, rng);
        for (const slot of slots) {
          const sec = sectionAt(sections, slot.along);
          const ang = (lvl.childAngle + (rng() - 0.5) * 16) * Math.PI / 180;
          const quat = sec.quat.clone().multiply(qRotY(slot.azimuth)).multiply(qRotX(ang));
          queue.push({
            level: job.level + 1,
            origin: sec.origin.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(sec.quat), -0.03 * scale),
            quat,
            length: next.len * scale * (0.82 + rng() * 0.36),
            radius: next.radiusFactor * sec.radius,
            sections: next.sections,
            radial: next.radial,
          });
        }
      }
      // terminal continuation inherits the final section pose and radius
      const tip = sections[sections.length - 1];
      queue.push({
        level: job.level + 1,
        origin: tip.origin.clone(),
        quat: tip.quat.clone(),
        length: next.len * scale * (0.85 + rng() * 0.3),
        radius: Math.max(tip.radius * 1.15, 0.012 * scale),
        sections: Math.max(3, next.sections - 1),
        radial: next.radial,
      });
    } else {
      // leaves only on final-level twigs
      emitLeafCards(sections, leaf, rng, out, opts.leafTint || [1, 1, 1], leaf.leafMix || 0);
    }
  }

  return finalizeTree(out, scale);
}

/** Grow a conifer: leader trunk + horizontal needle-spray whorls with drooping, curling tips. */
export function growConifer(speciesKey, seed, opts = {}) {
  const spec = SPECIES[speciesKey];
  const rng = makeRng(seed);
  const out = newTreeBuffers();
  const scale = opts.scale ?? 1;
  const t = spec.trunk;
  const w = spec.whorl;
  const leaf = { ...spec.leaf, size: spec.leaf.size * scale };

  // leader
  const leaderJob = {
    level: 0,
    origin: new THREE.Vector3(0, 0, 0),
    quat: new THREE.Quaternion(),
    length: t.len * scale * (0.9 + rng() * 0.2),
    radius: t.radius * scale * (0.9 + rng() * 0.2),
    sections: t.sections,
    radial: t.radial,
    flare: spec.flare,
  };
  const leaderLvl = { taper: t.taper, gnarl: t.gnarl, twist: 0 };
  const leader = emitTube(leaderJob, leaderLvl, spec, rng, out, UP, spec.tropism);
  const H = leaderJob.length;

  // whorls from start..end of the leader
  const count = Math.max(4, Math.round((w.end - w.start) * H / (w.step * H)));
  for (let k = 0; k < count; k++) {
    const along = w.start + (k + rng() * 0.5) * ((w.end - w.start) / count);
    const sec = sectionAt(leader, along);
    const hf = clamp((along - w.start) / (w.end - w.start), 0, 1);
    // cone profile: longest whorls near the bottom, short near the tip
    const baseLen = w.lengthBase * scale * Math.pow(1 - hf, w.lengthPow) * (0.82 + rng() * 0.36) + 0.28 * scale;
    const per = Math.max(4, Math.round(w.perWhorl * (1 - 0.35 * hf)));
    const offset = rng() * TAU + k * GOLDEN;
    for (let c = 0; c < per; c++) {
      const az = offset + (c / per) * TAU + (rng() - 0.5) * 0.5;
      const droop = (w.droop + rng() * 0.1) + 0.2 * (1 - hf);
      // start slightly below horizontal, droop along the limb, then curl the tip upward
      let quat = sec.quat.clone().multiply(qRotY(az)).multiply(qRotX(Math.PI * 0.5 + droop * 0.4));
      const bj = {
        level: 1,
        origin: sec.origin.clone(),
        quat,
        length: baseLen,
        radius: Math.max(0.012 * scale, sec.radius * 0.34),
        sections: w.sections,
        radial: w.radial,
      };
      // custom taper: limbs taper to a fine tip; droop early then curl up
      const sections = [];
      {
        const n = bj.sections, step = bj.length / n;
        const origin = bj.origin.clone();
        quat = bj.quat.clone();
        const radial = bj.radial;
        const base = out.wpos.length / 3;
        const X = new THREE.Vector3(), Z = new THREE.Vector3(), Y = new THREE.Vector3();
        for (let i = 0; i <= n; i++) {
          const ti = i / n;
          const r = Math.max(0.006 * scale, bj.radius * (1 - 0.85 * ti));
          sections.push({ origin: origin.clone(), quat: quat.clone(), radius: r });
          Y.set(0, 1, 0).applyQuaternion(quat);
          X.set(1, 0, 0).applyQuaternion(quat);
          Z.set(0, 0, 1).applyQuaternion(quat);
          for (let j = 0; j <= radial; j++) {
            const a = (j / radial) * TAU, cc = Math.cos(a), ss = Math.sin(a);
            const nx = X.x * cc + Z.x * ss, ny = X.y * cc + Z.y * ss, nz = X.z * cc + Z.z * ss;
            out.wpos.push(origin.x + nx * r, origin.y + ny * r, origin.z + nz * r);
            out.wnrm.push(nx, ny, nz);
            out.wuv.push((j / radial) * 2, ti * bj.length * 0.6);
            out.wlev.push(origin.y);
          }
          if (i < n) {
            origin.addScaledVector(Y, step);
            // droop for the first 60% of the limb, curl upward afterwards
            applyTropism(quat, ti < 0.6 ? DOWN : UP, (ti < 0.6 ? w.droop : w.curl) * (0.6 + 0.6 * rng()));
          }
        }
        const stride = radial + 1;
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < radial; j++) {
            const a0 = base + i * stride + j, b = a0 + 1, c = a0 + stride, d = c + 1;
            out.widx.push(a0, c, b, b, c, d);
          }
        }
      }
      // needle-spray cards along the limb. Each spray points outward along the limb,
      // tilted to follow its droop; two rolls per slot give the bough real volume.
      const slots = makeSlots(leaf.perBranch, leaf.start, rng);
      const cell = LEAF_CELLS.conifer;
      const tint = opts.leafTint || [1, 1, 1];
      const limbDir = new THREE.Vector3(), sideAxis = new THREE.Vector3(), rollAxis = new THREE.Vector3();
      const axis = new THREE.Vector3(), side = new THREE.Vector3(), drop = new THREE.Vector3();
      const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpP = new THREE.Vector3();
      for (const slot of slots) {
        const s2 = sectionAt(sections, slot.along);
        const size = leaf.size * (1 + (rng() - 0.5) * 2 * leaf.sizeVar) * (0.72 + 0.5 * (1 - slot.along));
        limbDir.set(0, 1, 0).applyQuaternion(s2.quat).normalize();
        sideAxis.crossVectors(limbDir, UP);
        if (sideAxis.lengthSq() < 1e-4) sideAxis.set(1, 0, 0);
        sideAxis.normalize();
        // spray axis: along the limb, angled down/around a little so cards fan out
        axis.copy(limbDir).addScaledVector(sideAxis, (rng() - 0.5) * 0.55).addScaledVector(UP, (rng() - 0.5) * 0.35).normalize();
        drop.crossVectors(sideAxis, axis).normalize();
        const tintVar = 0.82 + rng() * 0.34;
        const cards = 2;
        for (let c = 0; c < cards; c++) {
          const roll = (c === 0 ? 1 : -1) * (0.5 + rng() * 0.3);
          const cr = Math.cos(roll), sr = Math.sin(roll);
          side.copy(sideAxis).multiplyScalar(cr).addScaledVector(drop, sr);
          // card normal from axis × side; biased upward/outward for soft needle shading
          tmpA.crossVectors(axis, side).normalize();
          if (tmpA.dot(UP) < 0) tmpA.negate();
          tmpB.copy(tmpA).multiplyScalar(0.55).addScaledVector(UP, 0.55).addScaledVector(axis, 0.35).normalize();
          const w = size * 0.86;
          const base = out.lpos.length / 3;
          for (const [cx, cy] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
            // tip droops under its own weight and the card curls slightly
            const droop = cy * cy * size * 0.16;
            tmpP.copy(s2.origin)
              .addScaledVector(side, cx * w)
              .addScaledVector(axis, cy * size + 0.04)
              .addScaledVector(UP, -droop);
            out.lpos.push(tmpP.x, tmpP.y, tmpP.z);
            out.lnrm.push(tmpB.x, tmpB.y, tmpB.z);
            out.luv.push(cx < 0 ? cell[0] : cell[2], cy === 0 ? cell[1] : cell[3]);
            out.ltint.push(tint[0] * tintVar, tint[1] * tintVar, tint[2] * tintVar);
            out.llev.push(s2.origin.y);
            out.lflt.push(cy, cx < 0 ? 0 : 1, 0);
            out.leafRefs.push({ p: tmpP.clone(), nrm: tmpB.clone(), conifer: true });
          }
          out.lidx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
    }
  }
  return finalizeTree(out, scale);
}

/** Blend leaf normals toward the crown volume and compute height/crown stats. */
function finalizeTree(out, scale) {
  const vertCount = out.lpos.length / 3;
  let maxY = 1;
  for (let i = 0; i < out.wpos.length; i += 3) maxY = Math.max(maxY, out.wpos[i + 1]);
  for (let i = 1; i < out.lpos.length; i += 3) maxY = Math.max(maxY, out.lpos[i]);

  // crown centre = average of leaf positions (fall back to the trunk top)
  const crown = new THREE.Vector3(0, maxY * 0.62, 0);
  if (vertCount > 0) {
    let sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < out.lpos.length; i += 3) { sx += out.lpos[i]; sy += out.lpos[i + 1]; sz += out.lpos[i + 2]; }
    crown.set(sx / vertCount, sy / vertCount, sz / vertCount);
  }
  const dir = new THREE.Vector3();
  for (let i = 0; i < vertCount; i++) {
    const p = out.leafRefs[i].p;
    const n = out.leafRefs[i].nrm;
    dir.set(crown.x - p.x, crown.y - p.y, crown.z - p.z).normalize();
    const k = out.leafRefs[i].conifer ? 0.3 : 0.45;
    const nx = n.x * (1 - k) + dir.x * k, ny = n.y * (1 - k) + dir.y * k, nz = n.z * (1 - k) + dir.z * k;
    const l = Math.hypot(nx, ny, nz) || 1;
    out.lnrm[i * 3] = nx / l; out.lnrm[i * 3 + 1] = ny / l; out.lnrm[i * 3 + 2] = nz / l;
  }
  out.leafRefs = null;
  return { buffers: out, height: maxY, crownCenter: crown, scale };
}

export function growTree(speciesKey, seed, opts = {}) {
  const spec = SPECIES[speciesKey];
  const res = spec.kind === 'conifer' ? growConifer(speciesKey, seed, opts) : growBranchingTree(speciesKey, seed, opts);
  return { ...res, species: speciesKey };
}

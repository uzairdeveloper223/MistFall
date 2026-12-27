/**
 * Hero waterfall: one continuous ribbon mesh (plateau brook → cliff lip → ballistic
 * fall → plunge pool) shaded entirely with TSL, plus soft mist sprites at the impact.
 *
 * Geometry is derived from CONFIG.waterfall: the falling sheet follows
 *   y(t) = lipY - ½ g t²,   z(t) = lipZ + flowSpeed · t (+ a slight outward bow)
 * so it launches off the cliff lip and lands just in front of the rock wall.
 *
 * The shader is procedural whitewater: noise stretched along the fall gives
 * filaments that advect downward; aeration ramps up from the lip; the approach
 * section stays darker and more translucent. Alpha-tested-free, blended normally.
 */
import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial, SpriteNodeMaterial, DoubleSide, NormalBlending } from 'three/webgpu';
import {
  vec3, float, uv, uniform, mix, clamp, smoothstep, sin, length,
  mx_noise_float, mx_fractal_noise_float,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { terrainHeight, cliffTopAtX } from '../terrain/layout.js';

const WF = CONFIG.waterfall;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Build the ribbon rows from the config and return geometry + lip row fraction. */
/**
 * Shared launch parameters: the lip ramp descends linearly from the brook on the
 * plateau to the cliff edge, and the free fall leaves with exactly that downward
 * velocity so the ribbon is tangent-continuous over the lip.
 */
/** Water level of the plateau brook at z: deep and wide upstream, easing down to the shoulder. */
function brookLevelAt(z) {
  const t = sstep(WF.brookFullZ, WF.approachZ, z);
  return terrainHeight(WF.x, z) + lerp(WF.brookLiftUp, WF.brookLiftLip, t);
}

/** Upper envelope of the rock near the cliff: plateau terrain and the cliff-mesh top edge. */
function rockTopAt(x, z) {
  return Math.max(terrainHeight(x, z), cliffTopAtX(x));
}

/**
 * Channel extents at (z, y): scan outward from the centreline until the rock rises
 * through the water surface, so the ribbon's edges always meet the banks (no floating wings).
 */
function channelExtents(z, y, maxHalf) {
  let L = 0, R = 0;
  const step = 0.03;
  for (let d = step; d <= maxHalf + 1e-6; d += step) {
    if (rockTopAt(WF.x - d, z) <= y) L = d; else break;
  }
  for (let d = step; d <= maxHalf + 1e-6; d += step) {
    if (rockTopAt(WF.x + d, z) <= y) R = d; else break;
  }
  const minHalf = 0.2;
  return { L: Math.max(L, minHalf), R: Math.max(R, minHalf) };
}

/**
 * Smooth the scanned bank extents along z so the ribbon outline flows instead of
 * following single-row rock bumps: dilate (max of neighbours) then a 3-tap binomial.
 * The plate may end up a few cm inside the rock, where the rock simply clips it —
 * that reads as water slipping between rocks rather than a ragged, pinched edge.
 */
function smoothExtents(rows) {
  const rawL = rows.map((r) => WF.x - r.xL); // extents as positive distances
  const rawR = rows.map((r) => r.xR - WF.x);
  const at = (arr, i) => arr[Math.min(arr.length - 1, Math.max(0, i))];
  const dilL = rawL.map((_, i) => Math.max(at(rawL, i - 1), rawL[i], at(rawL, i + 1)));
  const dilR = rawR.map((_, i) => Math.max(at(rawR, i - 1), rawR[i], at(rawR, i + 1)));
  for (let i = 0; i < rows.length; i++) {
    const L = (at(dilL, i - 1) + 2 * dilL[i] + at(dilL, i + 1)) / 4;
    const R = (at(dilR, i - 1) + 2 * dilR[i] + at(dilR, i + 1)) / 4;
    rows[i].xL = WF.x - L;
    rows[i].xR = WF.x + R;
  }
}

function launchState() {
  const hApproach = brookLevelAt(WF.approachZ);
  const yLip = WF.lipY + 0.035;
  const chordSlope = (hApproach - yLip) / (WF.approachZ - WF.lipZ); // dy / dz along the ramp
  const vy0 = chordSlope * WF.flowSpeed;                            // negative = downward
  // time to reach the pond surface (y = 0) along y(t) = lipY + vy0·t − ½ g t²
  const tSurface = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * WF.gravity * WF.lipY)) / WF.gravity;
  return { hApproach, yLip, vy0, tSurface };
}

function buildRibbonGeometry(launch) {
  const cols = WF.cols;
  const rows = [];
  const { hApproach, yLip, vy0 } = launch;

  // 1) plateau brook feeding the lip: surface fitted to the rocky gully
  for (let r = 0; r <= WF.sourceRows; r++) {
    const t = r / WF.sourceRows;
    const z = lerp(WF.sourceZ, WF.approachZ, t);
    const y = brookLevelAt(z);
    const { L, R } = channelExtents(z, y, WF.brookScanMax);
    rows.push({ kind: 'approach', z, y, xL: WF.x - L, xR: WF.x + R });
  }
  // 2) over the shoulder and the lip: linear ramp with the same slope as the launch,
  //    plus a small backwater bulge where the shoulder rock pinches the channel
  const lipRows = WF.lipRows;
  for (let r = 1; r <= lipRows; r++) {
    const t = r / lipRows;
    const z = lerp(WF.approachZ, WF.lipZ, t);
    const bulge = WF.brookNeckLift * Math.exp(-Math.pow((z - WF.brookNeckZ) / WF.brookNeckWidth, 2));
    const y = lerp(hApproach, yLip, t) + bulge; // chord slope matches vy0 at the lip
    const { L, R } = channelExtents(z, y, WF.brookScanMax);
    rows.push({ kind: 'lip', z, y, xL: WF.x - L, xR: WF.x + R });
  }
  smoothExtents(rows);
  // 3) free fall along the ballistic arc; the top rows open up from the notch width
  const fallStart = rows.length;
  const lipRow = rows[rows.length - 1];
  const lipMid = 0.5 * (lipRow.xL + lipRow.xR) - WF.x;
  const lipHalf = 0.5 * (lipRow.xR - lipRow.xL);
  const fallTime = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * WF.gravity * (WF.lipY - WF.bottomY))) / WF.gravity;
  for (let r = 1; r <= WF.fallRows; r++) {
    const k = r / WF.fallRows;
    const t = k * fallTime;
    const wOpen = lerp(WF.halfWidthLip, WF.halfWidthImpact, sstep(0.12, 1.0, k)) * (1 + 0.05 * Math.sin(Math.PI * k));
    const blend = sstep(0.0, 0.1, k);
    rows.push({
      kind: 'fall', k,
      z: WF.lipZ + WF.flowSpeed * t + WF.bow * Math.sin(Math.PI * k),
      y: WF.lipY + vy0 * t - 0.5 * WF.gravity * t * t,
      halfW: lerp(lipHalf, wOpen, blend),
      xShift: lerp(lipMid, 0, blend) + WF.sway * Math.sin(Math.PI * k) * (0.55 + 0.45 * Math.sin(k * 6.0 + 0.7)),
    });
  }

  const total = rows.length;
  const nx = cols + 1;
  const positions = new Float32Array(total * nx * 3);
  const uvs = new Float32Array(total * nx * 2);
  let p = 0, q = 0;

  for (let r = 0; r < total; r++) {
    const row = rows[r];
    const v = r / (total - 1);
    for (let c = 0; c < nx; c++) {
      const u = c / cols;
      const sx = u * 2 - 1; // -1..1 across
      let x, y = row.y, z = row.z;
      if (row.kind === 'fall') {
        x = WF.x + row.xShift + sx * row.halfW;
        y -= 0.06 * sx * sx;                          // slight crown so edges trail
        z += 0.09 * (1 - sx * sx) * (0.35 + 0.65 * row.k); // rounded sheet bulging toward the view
      } else {
        // brook and lip rows span exactly between the scanned channel banks
        x = lerp(row.xL, row.xR, u);
      }
      positions[p++] = x; positions[p++] = y; positions[p++] = z;
      uvs[q++] = u; uvs[q++] = v;
    }
  }

  const indices = new Uint32Array((total - 1) * cols * 6);
  let n = 0;
  for (let r = 0; r < total - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * nx + c, b = a + 1, d = a + nx, e = d + 1;
      indices[n++] = a; indices[n++] = d; indices[n++] = b;
      indices[n++] = b; indices[n++] = d; indices[n++] = e;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  // uv.y of the last flat row before the free fall begins
  const vLip = (fallStart - 1) / (total - 1);
  return { geometry, vLip, total };
}

function createFallMaterial(vLip) {
  const material = new MeshBasicNodeMaterial();
  material.name = 'MistFallWaterfall';
  material.transparent = true;
  material.depthWrite = false;
  material.side = DoubleSide;
  material.blending = NormalBlending;
  material.fog = true;

  const uTime = uniform(0);
  const u = uv().x;
  const v = uv().y;
  const totalLen = 25.0;
  const s = v.mul(totalLen);

  // 0 on the plateau / lip, 1 at the impact
  const fall = clamp(v.sub(vLip).div(1 - vLip), 0.0, 1.0);
  const aer = smoothstep(0.0, 0.46, fall); // aeration ramp

  // filaments stretched along the fall, advecting downward (-v)
  const down = s.mul(1.25).sub(uTime.mul(WF.streakSpeed * 3.1));
  const nA = mx_noise_float(vec3(u.mul(WF.streakScaleU), down.mul(0.2), uTime.mul(0.11)));
  const nB = mx_noise_float(vec3(u.mul(WF.streakScaleU * 2.4), down.mul(0.5), 4.7));
  const nC = mx_fractal_noise_float(vec3(u.mul(WF.noiseScale), down.mul(0.9), uTime.mul(0.24)), 2).mul(0.55);
  const nD = mx_noise_float(vec3(u.mul(WF.streakScaleU * 5.2), down.mul(1.35), 8.3));
  const streakRaw = nA.mul(0.44).add(nB.mul(0.3)).add(nC.mul(0.26)).add(nD.mul(0.2)).mul(0.55).add(0.5);
  // S-curve: crisp bright filaments with quieter gaps instead of soft mid-grey
  const streak = smoothstep(0.3, 0.74, streakRaw);

  // large slow clumps: thick white curtains alternating with thin glassy sheets
  const clumpN = mx_noise_float(vec3(u.mul(2.1).add(0.37), down.mul(0.09), 1.7)).mul(0.5).add(0.5);
  const clump = smoothstep(0.28, 0.78, clumpN);
  const thick = clamp(streak.mul(clump.mul(0.6).add(0.52)).mul(1.12), 0.0, 1.0);

  // slow sheet fold so the ribbon reads as a curved volume of water
  const fold = sin(u.mul(Math.PI * 3.0).add(s.mul(0.32)).add(uTime.mul(0.85))).mul(0.5).add(0.5);

  // colour: dark blue-grey glass in thin gaps → warm sunlit white in the threads
  const sunC = vec3(WF.sunTint[0], WF.sunTint[1], WF.sunTint[2]);
  const shadeC = vec3(WF.shadeTint[0], WF.shadeTint[1], WF.shadeTint[2]);
  const glassC = vec3(0.34, 0.44, 0.52);
  const whiteness = clamp(thick.mul(1.15).add(aer.mul(0.18)), 0.0, 1.0);
  const baseCol = mix(shadeC, sunC, whiteness).mul(0.95);
  const gapCol = mix(glassC, shadeC, aer.mul(0.6));
  const tint = mix(gapCol, baseCol, whiteness);
  const bright = float(0.5).add(thick.mul(1.05)).add(fold.mul(0.14)).mul(mix(0.62, 1.0, aer));
  const color = tint.mul(bright).mul(WF.brightness);

  // alpha: thin translucent gaps, dense white threads; tapering at the sheet edges
  const uJ = u.add(nA.mul(0.035));
  const edge = smoothstep(0.0, 0.15, uJ).mul(float(1.0).sub(smoothstep(0.85, 1.0, uJ)));
  const body = mix(0.1, 0.2, aer);
  const peak = mix(0.46, 0.93, aer);
  const threads = mix(body, peak, thick.mul(0.9).add(clump.mul(0.1)));
  const veil = float(WF.veilAlpha).mul(fold.mul(0.6).add(0.5)).mul(aer);
  const alpha = clamp(threads.add(veil), 0.0, 0.95).mul(edge);

  // ---- upstream brook + lip carry -----------------------------------------------
  // The approach section is a shallow, shadowed brook on the plateau, so it needs its
  // own brighter shading: teal body, fast advected whitewater ribbons and foam, with
  // high opacity. `brook` is 1 on the plateau and fades across the lip; `lipCarry`
  // carries that opacity/brightness a little way into the fall so there is no dip.
  const brook = float(1.0).sub(smoothstep(vLip - 0.035, vLip + 0.01, v));
  const lipCarry = float(1.0).sub(smoothstep(vLip, vLip + 0.06, v));
  const bFlow = s.mul(1.5).sub(uTime.mul(WF.streakSpeed * 2.6)); // downstream (+v) advection
  // noise is stretched along the flow: fine across the channel, long downstream
  const bA = mx_noise_float(vec3(u.mul(6.0), bFlow.mul(1.1), uTime.mul(0.2)));
  const bB = mx_fractal_noise_float(vec3(u.mul(3.2).add(2.7), bFlow.mul(0.55), 5.1), 2).mul(0.55);
  const bC = mx_noise_float(vec3(u.mul(13.0), bFlow.mul(2.4), 9.4));
  const bRaw = bA.mul(0.4).add(bB.mul(0.42)).add(bC.mul(0.22)).mul(0.66).add(0.5);
  // where we are along the brook: 0 at the source → 1 at the lip (rapids build up toward the drop)
  const bT = clamp(v.div(vLip), 0.0, 1.0);
  const bRapid = smoothstep(0.6, 0.98, bT);
  const sxB = u.mul(2.0).sub(1.0);                              // -1..1 across the channel
  const bBank = smoothstep(0.74, 1.0, sxB.abs());               // water crowding the rocky banks
  const bFoam = smoothstep(0.58, 0.86, bRaw);
  const bDeepC = vec3(WF.brookDeep[0], WF.brookDeep[1], WF.brookDeep[2]);
  const bBrightC = vec3(WF.brookBright[0], WF.brookBright[1], WF.brookBright[2]);
  const bFoamC = vec3(WF.brookFoam[0], WF.brookFoam[1], WF.brookFoam[2]);
  // deep teal body with bright sky-lit streaks; contrast comes from the stretched noise
  const bBody = mix(bDeepC, bBrightC, smoothstep(0.36, 0.8, bRaw));
  // small crisp sky glints riding the ripples
  const bSheen = smoothstep(0.6, 0.9, bC.mul(0.55).add(bA.mul(0.45)).mul(0.5).add(0.5));
  const bSheenC = vec3(0.72, 0.82, 0.86);
  const bColBody = mix(bBody, bSheenC, bSheen.mul(0.45));
  // whitewater: crisp foam streaks + heavy rapids near the shoulder + lace along the banks
  const bFoamAmt = clamp(
    bFoam.mul(bRapid.mul(1.05).add(bBank.mul(0.5)).add(0.16)).add(bRapid.mul(0.26)),
    0.0, 1.0,
  );
  const bRill = bColBody;
  const bCol = mix(bColBody, bFoamC, bFoamAmt).mul(0.95);
  const bEdge = smoothstep(0.0, 0.06, u).mul(float(1.0).sub(smoothstep(0.94, 1.0, u)));
  const bFade = smoothstep(0.0, WF.brookFadeEnd, v);
  const bAlpha = clamp(float(WF.brookAlpha).add(bFoamAmt.mul(0.1)), 0.0, 0.95).mul(bEdge).mul(bFade);
  const carryAlpha = clamp(float(WF.brookAlpha).add(bFoamAmt.mul(0.08)), 0.0, 0.95);

  const fallAlpha = mix(alpha, bAlpha, brook);
  const fallColor = mix(color, bCol, brook);
  const carry = lipCarry.mul(0.85);
  const finalAlpha = mix(fallAlpha, clamp(fallAlpha.add(carryAlpha), 0.0, 0.95), carry);
  const finalColor = mix(fallColor, bCol, carry);

  // Optional diagnostic view (CONFIG.waterfall.debugView): renders one shader term
  // as greyscale, opaque, so the whitewater terms can be checked in isolation.
  const debugTerms = {
    u, v, fall, aer, streak, streakRaw, clump, clumpN, thick, fold, bright, edge,
    brook, lipCarry, bFoam, bRill, bFoamAmt, bAlpha, finalAlpha,
  };
  const debugNode = WF.debugView ? debugTerms[WF.debugView] : null;
  if (debugNode) {
    material.transparent = false;
    material.depthWrite = true;
    material.colorNode = vec3(debugNode, debugNode, debugNode);
    material.opacityNode = float(1.0);
  } else {
    material.colorNode = finalColor;
    material.opacityNode = finalAlpha;
  }

  return { material, uTime };
}

function createMistSprites(uTime, launch) {
  const m = WF.mist;
  const group = new THREE.Group();
  group.name = 'MistFallMist';
  const sprites = [];
  // deterministic layout: around the plunge line (impact z ≈ lipZ + flowSpeed·t0)
  const layout = [
    [-0.75, 0.42, 0.0, 3.2], [0.7, 0.4, 0.12, 3.0], [0.0, 0.62, -0.08, 3.8],
    [-1.2, 0.85, 0.25, 2.8], [1.15, 0.9, 0.2, 2.9], [0.15, 1.35, 0.15, 3.4],
    [-0.3, 0.3, 0.3, 2.6],
  ];

  for (let i = 0; i < Math.min(m.count, layout.length); i++) {
    const [ox, oy, oz, size] = layout[i];
    const seed = i * 1.37 + 0.6;
    const mat = new SpriteNodeMaterial();
    mat.name = `MistFallMist${i}`;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.blending = NormalBlending;
    mat.fog = true;

    const uvs = uv();
    const c = uvs.sub(0.5);
    // eroding noise window drifts up and sideways so the puffs roll
    const drift = uTime.mul(0.16 + 0.03 * i);
    const n = mx_fractal_noise_float(
      vec3(
        uvs.x.mul(2.1).add(seed * 3.1).sub(uTime.mul(0.05 * (i % 2 === 0 ? 1 : -1))),
        uvs.y.mul(2.1).add(seed * 1.7).sub(drift.mul(2.0)),
        drift.mul(0.6).add(seed * 2.0),
      ),
      3,
    ).mul(0.5).add(0.5);
    const radial = float(1.0).sub(smoothstep(0.04, 0.48, length(c))); // 1 at centre → 0 at rim
    const a = clamp(radial.mul(n.mul(2.1).sub(0.42)), 0.0, 1.0);
    const shade = float(0.66).add(n.mul(0.46));

    mat.colorNode = vec3(m.color[0], m.color[1], m.color[2]).mul(shade);
    mat.opacityNode = a.mul(m.opacity);

    const sprite = new THREE.Sprite(mat);
    const baseZ = WF.lipZ + WF.flowSpeed * launch.tSurface - 0.15 + oz;
    const baseY = oy * m.rise + 0.1;
    sprite.position.set(ox * m.spreadX, baseY, baseZ);
    const sc = (size / 3.6) * m.baseSize;
    sprite.scale.set(sc, sc * 0.82, 1);
    sprite.renderOrder = 3;
    sprite.userData = { baseX: sprite.position.x, baseY, baseZ: sprite.position.z, seed: i * 1.9, size: sc };
    group.add(sprite);
    sprites.push(sprite);
  }
  return { group, sprites };
}

export function createWaterfall() {
  const launch = launchState();
  const { geometry, vLip, total } = buildRibbonGeometry(launch);
  const { material, uTime } = createFallMaterial(vLip);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MistFallWaterfall';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const mist = createMistSprites(uTime, launch);

  // Landing point at the pond surface: drives the ripple plunger and impact foam.
  const impact = [WF.x, WF.lipZ + WF.flowSpeed * launch.tSurface + WF.bow * 0.35];

  return {
    mesh, material, mist: mist.group, sprites: mist.sprites, uTime,
    impact, rows: total, vLip, launch,
    update(elapsed) {
      uTime.value = elapsed;
      for (const s of mist.sprites) {
        const d = s.userData;
        s.position.x = d.baseX + Math.sin(elapsed * 0.33 + d.seed) * 0.22;
        s.position.y = d.baseY + Math.sin(elapsed * 0.45 + d.seed * 1.7) * 0.16 + Math.sin(elapsed * 0.13 + d.seed) * 0.1;
        s.position.z = d.baseZ + Math.sin(elapsed * 0.29 + d.seed * 0.7) * 0.18;
        const pulse = 1 + 0.07 * Math.sin(elapsed * 0.6 + d.seed * 2.3);
        s.scale.set(d.size * pulse, d.size * 0.82 * (2 - pulse), 1);
      }
    },
  };
}

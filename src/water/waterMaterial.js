/**
 * Pond + stream water material (TSL), built on the water-optics contract:
 *
 *   1. Shared analytic wave bands (XZ directional trains) give height, slope and
 *      crest from one evaluation; the same sums drive vertex displacement and
 *      the shading normal. Micro bands are filtered by pixel footprint.
 *   2. The GPU ripple simulation adds plunging-waterfall rings (slope from the
 *      simulated height field, not a scrolling texture).
 *   3. Air-side Fresnel (eta = 1 / 1.333) mixes a sharp HDRI sky reflection
 *      (downward rays fade to warm bank bounce) with the transmitted body.
 *   4. Transmission is real alpha blending over the actual bed. Beer–Lambert
 *      extinction uses an analytic path length from the baked bed-height field
 *      (water depth / |refracted dir.y|) — a depth estimate, not screen-space
 *      refraction, so there are no edge smears and no hidden pass.
 *   5. Foam consumes the shared crest/slope metric, the baked shore weight, the
 *      stream flow factor and ripple energy; it never scrolls independently of
 *      the flow that drives the stream waves.
 *
 * Output is premultiplied:  rgb = F·reflection + (1-F)(1-T)·scatter + foam + glint
 *                           alpha = F + (1-F)(1-T) + foam
 * Blending NormalBlending with premultipliedAlpha: out = rgb + dst·(1 - alpha).
 */
import { MeshBasicNodeMaterial, NormalBlending } from 'three/webgpu';
import {
  vec2, vec3, float, texture, uniform, positionWorld, cameraPosition,
  mix, clamp, abs, pow, max, min, normalize, smoothstep, dot, sin, cos, exp,
  reflect, refract, length, fwidth, equirectUV, positionGeometry,
  mx_noise_float, mx_fractal_noise_float,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { DEPTH_MAX } from './waterField.js';

const W = CONFIG.water;
const GRAVITY = 9.81;

const falloff = (lo, hi, x) => float(1.0).sub(smoothstep(lo, hi, x));

/** Directional wave train with gravity–capillary dispersion. */
function makeBand([dx, dz, lambda, amp, q], advectSpeed = null) {
  const len = Math.hypot(dx, dz) || 1;
  const k = (Math.PI * 2) / lambda;
  const omega = advectSpeed != null ? advectSpeed * k : Math.sqrt(GRAVITY * k + W.waves.capillary * k * k * k);
  return { dx: dx / len, dz: dz / len, k, omega, amp, q };
}

/**
 * Shared wave evaluation. Returns height, slope sums and crest for world XZ.
 * Options:
 *   micro  — include pixel-footprint-filtered micro bands (fragment stage only;
 *            `fwidth` is not available in vertex shaders)
 *   stream — include the flow-advected stream trains (ignored when flow is 0)
 */
export function buildWaveField(t, flow, { micro: useMicro = true, stream: useStream = true } = {}) {
  const pond = W.waves.bands.map((b) => makeBand(b));
  const micro = useMicro ? W.waves.micro.map((b) => makeBand(b)) : [];
  const stream = useStream ? W.waves.streamBands.map((b) => makeBand(b, W.waves.flowSpeed)) : [];

  // Wave sums are built by chaining immutable expression nodes (no TSL vars), so
  // the same builder works in the vertex and fragment stages without Fn().
  return (xz) => {
    let h = float(0);
    let slopeX = float(0);
    let slopeZ = float(0);
    let ny = float(0);
    let crest = float(0);

    const addTrain = (b, weight) => {
      const phase = xz.x.mul(b.dx * b.k).add(xz.y.mul(b.dz * b.k)).sub(t.mul(b.omega));
      const s = sin(phase), c = cos(phase);
      const amp = float(b.amp).mul(weight);
      const kA = amp.mul(b.k);
      h = h.add(s.mul(amp));
      slopeX = slopeX.add(s.mul(kA).mul(b.dx));
      slopeZ = slopeZ.add(s.mul(kA).mul(b.dz));
      ny = ny.add(c.mul(kA).mul(b.q));
      crest = crest.add(pow(max(c, 0.0), 5.0).mul(kA).mul(b.q)); // sharp peaks at wave crests
    };

    const pondWeight = float(W.waves.amplitude);
    for (const b of pond) addTrain(b, pondWeight);

    // stream trains live where the baked flow factor is non-zero
    const streamWeight = flow.mul(W.waves.streamStrength);
    for (const b of stream) addTrain(b, streamWeight);

    // micro bands: attenuated by pixel footprint so they never alias into sparkle
    if (useMicro) {
      const foot = max(fwidth(xz.x), fwidth(xz.y));
      for (const b of micro) {
        const filter = falloff(0.55, 1.5, foot.mul(b.k));
        addTrain(b, float(W.waves.microStrength).mul(filter));
      }
    }

    return { h, slopeX, slopeZ, ny, crest };
  };
}

export function createWaterMaterial({ fieldTexture, rippleSampler, sky, envTexture, skyRadiance = null, impact = [0, -3.4] }) {
  const material = new MeshBasicNodeMaterial();
  material.name = 'MistFallWater';
  material.transparent = true;
  material.depthWrite = false;
  material.premultipliedAlpha = true;
  material.blending = NormalBlending;
  material.fog = true;

  const uTime = uniform(0);

  const p = positionWorld;
  const V = normalize(cameraPosition.sub(p));
  const L = normalize(uniform(sky.sunDir.clone()));
  const field = W.field;
  const bedUv = vec2(
    p.x.sub(field.minX).div(field.maxX - field.minX),
    p.z.sub(field.minZ).div(field.maxZ - field.minZ),
  );
  const sampleField = texture(fieldTexture, bedUv);
  const depth = sampleField.g.mul(DEPTH_MAX);
  const flow = sampleField.b;

  /* ---------- waves ---------- */
  const waves = buildWaveField(uTime, flow);
  const wv = waves(p.xz);

  const ripple = rippleSampler(p.x, p.z);
  const rippleGain = float(W.ripples.slopeGain);

  const sx = wv.slopeX.add(ripple.slopeX.mul(rippleGain));
  const sz = wv.slopeZ.add(ripple.slopeZ.mul(rippleGain));
  const N = normalize(vec3(sx.negate(), float(1.0).sub(wv.ny), sz.negate()));

  /* ---------- vertex displacement ----------
   * Same pond wave bands as the shading field, evaluated at the undisplaced
   * geometry position. Stream trains and micro bands stay normal-only (micro
   * needs fragment derivatives; stream flow would require a vertex texture fetch). */
  const vertexWaves = buildWaveField(uTime, float(0.0), { micro: false, stream: false });
  const wvV = vertexWaves(positionGeometry.xz);
  material.positionNode = vec3(
    positionGeometry.x,
    positionGeometry.y.add(wvV.h.mul(W.waves.displacement)),
    positionGeometry.z,
  );

  /* ---------- Fresnel (air side) ---------- */
  const nDotV = clamp(dot(N, V), 0.0, 1.0);
  const fresnel = float(W.optics.f0).add(float(1.0 - W.optics.f0).mul(pow(float(1.0).sub(nDotV), 5.0)));

  /* ---------- reflection ----------
   * Sharp HDRI sky wherever the reflected ray actually sees open sky. The valley
   * around the pond occludes much of the upper hemisphere, so two cheap analytic
   * occlusion terms darken the mirror: an azimuth-dependent ridge horizon (side
   * hills + plateau behind the cliff) and an explicit hit test against the hero
   * cliff wall, which the pond sits right against. Rays pointing below the
   * horizon fall back to warm bank bounce. */
  const R = reflect(V.negate(), N);
  // Stage 5: mirror the live golden-hour sky (warm horizon + drifting clouds) when available
  const skyRefl = skyRadiance
    ? skyRadiance(R)
    : texture(envTexture, equirectUV(R)).rgb.mul(CONFIG.sky.backgroundIntensity);
  const earthCol = vec3(W.optics.earthReflection[0], W.optics.earthReflection[1], W.optics.earthReflection[2]);

  // horizon ridge elevation by azimuth (0 toward +Z, the open stream valley; π toward the cliff)
  const lenXZ = max(length(R.xz), 0.001);
  const dirX = R.x.div(lenXZ);
  const cosAz = R.z.div(lenXZ);
  const away = float(0.5).sub(cosAz.mul(0.5)); // 0 → open valley (+Z), 1 → behind the cliff (-Z)
  const horizon = float(0.04).add(pow(away, 0.8).mul(0.46));
  const elevR = R.y.div(lenXZ);
  const ridge = float(1.0).sub(smoothstep(horizon.sub(0.03), horizon.add(0.025), elevR)); // 1 → ray blocked by ridge
  const hillCol = mix(vec3(0.13, 0.13, 0.085), vec3(0.16, 0.13, 0.095), smoothstep(-0.6, 0.6, dirX));

  // explicit cliff-wall hit: plane z = w.optics.cliffReflectZ with an approximate top profile
  const cliffZ = W.optics.cliffReflectZ;
  const rz = min(R.z, -0.02);
  const tCliff = float(cliffZ).sub(p.z).div(rz);
  const yHit = p.y.add(R.y.mul(tCliff));
  const xHit = p.x.add(R.x.mul(tCliff));
  const axHit = abs(xHit);
  const cliffTop = float(21.9)
    .sub(exp(axHit.mul(axHit).div(-5.76)).mul(3.9))
    .add(sin(xHit.mul(0.26).add(0.6)).mul(0.9))
    .add(smoothstep(19.0, 40.0, axHit).mul(7.0));
  const towardCliff = float(1.0).sub(smoothstep(-0.14, -0.025, R.z)); // 1 when the ray heads toward -Z
  const cliffHit = towardCliff
    .mul(float(1.0).sub(smoothstep(cliffTop.sub(1.3), cliffTop.add(1.3), yHit)))
    .mul(smoothstep(-0.6, 0.2, yHit));
  // sunlit rock reflection: brighter toward the top where the sun grazes the wall
  const rockRefl = mix(vec3(0.19, 0.15, 0.1), vec3(0.46, 0.37, 0.26), smoothstep(1.0, 15.0, yHit));

  const below = float(1.0).sub(smoothstep(-0.16, 0.02, R.y)); // 1 when the reflected ray points below the horizon
  let refl = mix(skyRefl, earthCol.mul(wv.ny.mul(0.3).add(0.85)), below);
  refl = mix(refl, hillCol, ridge.mul(float(1.0).sub(below)).mul(0.86));
  refl = mix(refl, rockRefl, cliffHit.mul(0.9));
  const reflection = refl.mul(W.optics.reflectionBoost);

  /* ---------- transmission: Beer–Lambert along an analytic depth estimate ---------- */
  const Nrefr = refract(V.negate(), N, 1.0 / W.optics.ior); // incident from camera toward surface
  const refrY = max(abs(Nrefr.y), W.optics.minRefractY);
  const pathLen = depth.div(refrY).clamp(0.0, 40.0);
  const ext = vec3(W.optics.extinction[0], W.optics.extinction[1], W.optics.extinction[2]);
  const transmittance = exp(ext.mul(pathLen).negate());

  // in-scattered body light: ambient + sun diffuse, slightly warmer in sun
  const sunAmount = max(dot(N, L), 0.0).mul(CONFIG.sky.sunIntensity).mul(0.22);
  const bodyLight = float(0.9).add(sunAmount);
  const scatter = vec3(W.optics.scatter[0], W.optics.scatter[1], W.optics.scatter[2]).mul(bodyLight);
  const oneMinusF = float(1.0).sub(fresnel);
  const absorb = float(1.0).sub(transmittance.x.mul(0.35).add(transmittance.y.mul(0.4)).add(transmittance.z.mul(0.25)));
  const body = scatter.mul(absorb).mul(oneMinusF).mul(W.optics.scatterGain);

  /* ---------- sun glint (shared normal) ---------- */
  const H = normalize(V.add(L));
  const nDotH = max(dot(N, H), 0.0);
  const glintSharp = pow(nDotH, W.optics.specPower).mul(W.optics.specIntensity);
  const glintWide = pow(nDotH, W.optics.specPower * 0.1).mul(W.optics.specIntensity).mul(0.045);
  const glint = glintSharp.add(glintWide).mul(sunAmount.mul(6.0).add(0.35));
  const spec = vec3(1.0, 0.9, 0.76).mul(glint);

  /* ---------- foam from shared surface metrics ---------- */
  // Shore lace: shallow fringe, broken by slowly evolving noise.
  const shoreNoise = mx_fractal_noise_float(vec3(p.x.mul(1.35), uTime.mul(0.12), p.z.mul(1.35)), 3).mul(0.5).add(0.5);
  const shoreFoam = sampleField.a.mul(shoreNoise.mul(1.35).sub(0.42)).clamp(0.0, 1.0);

  // Stream whitecaps: only sharp crests of the flowing wave trains carry foam,
  // advected downstream (+Z) at the same flowSpeed as the trains themselves.
  const adv = p.z.sub(uTime.mul(W.waves.flowSpeed));
  const flowNoiseA = mx_fractal_noise_float(vec3(p.x.mul(1.1), float(0.35), adv.mul(0.75)), 3).mul(0.5).add(0.5);
  const flowNoiseB = mx_noise_float(vec3(p.x.mul(3.4), float(1.7), adv.mul(2.1))).mul(0.5).add(0.5);
  const cap = wv.crest.mul(5.0).clamp(0.0, 1.5);
  const streamFoam = flow.mul(flow).mul(
    cap.mul(flowNoiseA.mul(0.62).add(0.38)).add(cap.mul(cap).mul(0.55)).add(flowNoiseB.mul(0.16)).sub(0.2),
  ).clamp(0.0, 1.0);

  // Plunge-pool boil: an irregular churned core under the fall (radial distance
  // warped by low-frequency noise, interior thresholded by churn noise) plus wispy
  // foam lace beyond it driven by simulated ripple energy.
  const toImpact = vec2(p.x.sub(impact[0]), p.z.sub(impact[1]));
  const distI = length(toImpact);
  const warp = mx_noise_float(vec3(p.x.mul(0.42), 2.3, p.z.mul(0.42))).mul(0.75);
  const distW = distI.add(warp);
  const boilCore = float(1.0).sub(smoothstep(0.55, 2.5, distW));
  // fractal sums of perlin octaves are wider than 0..1; normalise back to ~0..1
  const churn = mx_fractal_noise_float(vec3(p.x.mul(1.5), uTime.mul(0.65), p.z.mul(1.5)), 3).mul(0.36).add(0.5);
  const churnFine = mx_noise_float(vec3(p.x.mul(4.4), uTime.mul(1.9), p.z.mul(4.4))).mul(0.5).add(0.5);
  const ripE = abs(ripple.h).mul(46.0).add(length(vec2(ripple.slopeX, ripple.slopeZ)).mul(1.8)).clamp(0.0, 1.4);
  const churnMix = churn.add(churnFine.mul(0.32));
  const coreFoam = pow(boilCore, 1.35).mul(clamp(churnMix.sub(0.5).mul(3.4), 0.0, 1.0)).mul(1.05);
  const outer = float(1.0).sub(smoothstep(1.8, 5.2, distW));
  const laceMask = smoothstep(0.3, 0.62, churnMix); // breaks ring crests into drifting wisps
  const laceFoam = outer.mul(ripE).mul(laceMask).mul(clamp(churnMix.sub(0.42).mul(1.8), 0.0, 1.0)).mul(0.62);
  const impactFoam = clamp(max(coreFoam, laceFoam), 0.0, 1.0);

  const foam = clamp(shoreFoam.mul(W.optics.foam.shore).add(streamFoam.mul(W.optics.foam.stream)).add(impactFoam.mul(W.optics.foam.impact)), 0.0, 0.94);
  const foamLit = float(0.66).add(sunAmount.mul(0.85)).add(max(dot(N, L), 0.0).mul(0.22));
  const foamCol = vec3(W.optics.foam.color[0], W.optics.foam.color[1], W.optics.foam.color[2]).mul(foamLit);

  /* ---------- premultiplied composite ---------- */
  // extinction weight for alpha: how much of the bed the body hides (luminance-ish mix)
  const rgb = reflection.mul(fresnel).add(body).add(foamCol.mul(foam)).add(spec);
  const alpha = fresnel.add(oneMinusF.mul(absorb).mul(W.optics.bodyOpacity)).add(foam).clamp(0.0, 1.0);

  material.colorNode = rgb;
  material.opacityNode = alpha;

  return { material, uTime };
}

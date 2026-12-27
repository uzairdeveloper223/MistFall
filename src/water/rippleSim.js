/**
 * GPU ripple simulation (TSL compute) for the pond surface.
 *
 * A bounded 2D wave equation on a regular grid covering the pond and stream mouth:
 *   h(t+dt) = (2h(t) - h(t-dt) + c² dt² ∇²h) · damping + forcing
 * The waterfall plunge pool is an oscillating gaussian source, so rings radiate
 * outward, reflect softly off the sponge border and die out on dry ground.
 * Two storage buffers are ping-ponged each frame (`parity` selects the newest one
 * for the water material, which reads it with manual bilinear filtering).
 */
import {
  Fn, instancedArray, instanceIndex, uniform, float, vec2, select, texture, exp, sin, smoothstep, fract,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { DEPTH_MAX } from './waterField.js';

export function createRippleSim(fieldTexture, impact = CONFIG.water.ripples.impact) {
  const cfg = CONFIG.water.ripples;
  const field = CONFIG.water.field;
  const N = cfg.grid;
  const size = cfg.size;
  const dx = size / N;
  const count = N * N;
  const originX = cfg.center[0] - size * 0.5;
  const originZ = cfg.center[1] - size * 0.5;

  const stateA = instancedArray(count, 'vec2'); // (height, previous height)
  const stateB = instancedArray(count, 'vec2');

  const parity = uniform(0.0);    // > 0.5 → stateA is the newest field
  const simTime = uniform(0.0);
  const dtU = uniform(1 / 60);

  const impactX = uniform(impact[0]);
  const impactZ = uniform(impact[1]);
  const impactAmp = uniform(cfg.impactAmp);
  const impactSigma = uniform(cfg.impactSigma);
  const impactOmega = uniform(Math.PI * 2 * cfg.impactHz);
  const waveSpeed = uniform(cfg.waveSpeed);
  const damping = uniform(cfg.damping);
  // rain coupling (Stage 4): sparse random impulses re-rolled at `rate` Hz
  const rain = uniform(0);
  const rainCfg = CONFIG.weather.ripples;

  const fMinX = field.minX, fSizeX = field.maxX - field.minX;
  const fMinZ = field.minZ, fSizeZ = field.maxZ - field.minZ;

  /** Kernel that reads `src` and writes the next state into `dst`. */
  const makeStep = (src, dst) => Fn(() => {
    const ix = instanceIndex.mod(N).toInt();
    const iz = instanceIndex.div(N).toInt();
    const ixL = ix.sub(1).max(0), ixR = ix.add(1).min(N - 1);
    const izD = iz.sub(1).max(0), izU = iz.add(1).min(N - 1);
    const row = iz.mul(N);

    const c = src.element(instanceIndex);
    const h = c.x.toVar();
    const hPrev = c.y;
    const hL = src.element(row.add(ixL)).x;
    const hR = src.element(row.add(ixR)).x;
    const hD = src.element(izD.mul(N).add(ix)).x;
    const hU = src.element(izU.mul(N).add(ix)).x;

    const lap = hL.add(hR).add(hD).add(hU).sub(h.mul(4.0)).div(dx * dx);
    const c2dt2 = waveSpeed.mul(waveSpeed).mul(dtU).mul(dtU);
    const acc = h.mul(2.0).sub(hPrev).add(lap.mul(c2dt2));

    // world position of the cell centre
    const wx = float(originX).add(ix.toFloat().add(0.5).mul(dx));
    const wz = float(originZ).add(iz.toFloat().add(0.5).mul(dx));

    // dry cells stay at rest; shallow water has extra friction
    const bedUv = vec2(wx.sub(fMinX).div(fSizeX), wz.sub(fMinZ).div(fSizeZ));
    const depth = texture(fieldTexture, bedUv).g.mul(DEPTH_MAX);
    const wet = smoothstep(0.015, 0.07, depth);

    // sponge border + shallow friction
    const lastF = float(N - 1);
    const ixF = ix.toFloat(), izF = iz.toFloat();
    const edge = ixF.min(lastF.sub(ixF)).min(izF).min(lastF.sub(izF));
    const sponge = smoothstep(0.0, 7.0, edge).mul(0.16).add(0.84);
    const shallowFriction = smoothstep(0.0, 0.55, depth).mul(0.014).add(0.986);
    const damp = damping.mul(sponge).mul(shallowFriction);

    // plunging waterfall: oscillating gaussian plunger with a secondary chatter
    const rx = wx.sub(impactX), rz = wz.sub(impactZ);
    const gauss = exp(rx.mul(rx).add(rz.mul(rz)).div(impactSigma.mul(impactSigma).mul(-2.0)));
    const chatter = sin(simTime.mul(impactOmega.mul(2.37)).add(rx.mul(2.1))).mul(0.28);
    const plunge = sin(simTime.mul(impactOmega)).mul(0.62).add(0.62).add(chatter);
    // raindrop rings: every cell re-rolls a hashed die `rate` times per second; a small
    // fraction fire (density), each as a short impulse of random sign so single-cell
    // drops launch expanding rings that interfere with their neighbours
    const rainSlot = simTime.mul(rainCfg.rate).floor();
    const rainPhase = fract(simTime.mul(rainCfg.rate));
    const rainPulse = smoothstep(0.0, 0.05, rainPhase).mul(float(1.0).sub(smoothstep(0.05, 0.42, rainPhase)));
    const dropHash = fract(sin(ix.toFloat().mul(12.9898).add(iz.toFloat().mul(78.233)).add(rainSlot.mul(37.719))).mul(43758.5453));
    const dropFire = select(dropHash.greaterThan(float(1.0 - rainCfg.density)), 1.0, 0.0);
    const dropSign = fract(dropHash.mul(15731.743)).mul(2.0).sub(1.0);
    const rainForce = dropFire.mul(dropSign).mul(rainPulse).mul(rain).mul(rainCfg.strength).mul(wet);
    const forcing = gauss.mul(plunge).mul(impactAmp).add(rainForce);

    const next = acc.mul(damp).add(forcing).mul(select(wet.greaterThan(0.02), 1.0, 0.0));
    dst.element(instanceIndex).assign(vec2(next, select(wet.greaterThan(0.02), h, 0.0)));
  })().compute(count);

  // parity > 0.5 means stateA is the newest: the next step then writes stateB.
  const stepAtoB = makeStep(stateA, stateB);
  const stepBtoA = makeStep(stateB, stateA);

  /**
   * Advance the simulation by one frame. `compute(node)` is renderer.compute.
   */
  function update(compute, dtSeconds, elapsed) {
    dtU.value = Math.min(Math.max(dtSeconds, 1 / 240), 1 / 30);
    simTime.value = elapsed;
    if (parity.value > 0.5) {
      compute(stepAtoB);      // A is newest → write B
      parity.value = 0;
    } else {
      compute(stepBtoA);      // B is newest → write A
      parity.value = 1;
    }
  }

  return { N, size, dx, originX, originZ, stateA, stateB, parity, rain, update };
}

/**
 * Returns a TSL sampler `(wx, wz) => { h, dx, dz }` reading the newest ripple field
 * with manual bilinear filtering (storage reads are point-sampled).
 */
export function makeRippleSampler(sim) {
  const { N, dx, originX, originZ, stateA, stateB, parity } = sim;
  const last = N - 1;

  const readAt = (ix, iz) => {
    const idx = iz.mul(N).add(ix);
    const a = stateA.element(idx).x;
    const b = stateB.element(idx).x;
    return select(parity.greaterThan(0.5), a, b);
  };

  const sample = (gx, gz) => {
    const cx = gx.max(0.0).min(last - 0.001);
    const cz = gz.max(0.0).min(last - 0.001);
    const x0 = cx.floor().toInt();
    const z0 = cz.floor().toInt();
    const fx = cx.sub(x0.toFloat());
    const fz = cz.sub(z0.toFloat());
    const h00 = readAt(x0, z0), h10 = readAt(x0.add(1), z0);
    const h01 = readAt(x0, z0.add(1)), h11 = readAt(x0.add(1), z0.add(1));
    const a = h00.add(h10.sub(h00).mul(fx));
    const b = h01.add(h11.sub(h01).mul(fx));
    return a.add(b.sub(a).mul(fz));
  };

  return (wx, wz) => {
    const gx = wx.sub(originX).div(dx).sub(0.5);
    const gz = wz.sub(originZ).div(dx).sub(0.5);
    const h = sample(gx, gz);
    const hR = sample(gx.add(1.0), gz);
    const hU = sample(gx, gz.add(1.0));
    return {
      h,
      slopeX: hR.sub(h).div(dx),
      slopeZ: hU.sub(h).div(dx),
    };
  };
}

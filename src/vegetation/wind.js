/**
 * Stage 3 shared wind field.
 *
 * One travelling gust field (TSL) drives every plant in the scene — trees, leaves,
 * grass, flowers, reeds and vines — so waves of wind cross the meadow and the
 * canopies together. Rooted deformation rules (threejs-procedural-vegetation):
 * displacement is zero at the ground/attachment and grows quadratically along the
 * member; amplitude comes from member length/stiffness, never world height.
 */
import { uniform, float, sin, vec2 } from 'three/tsl';
import { CONFIG } from '../config.js';

const V = CONFIG.vegetation.wind;
const LEN = Math.hypot(V.dir[0], V.dir[1]) || 1;
/** Unit 2D wind direction (world XZ) the gusts travel along. */
export const WIND_DIR = [V.dir[0] / LEN, V.dir[1] / LEN];
/** Unit 2D perpendicular (for flutter side-to-side). */
export const WIND_SIDE = [-WIND_DIR[1], WIND_DIR[0]];

export const WIND_DIR_VEC2 = vec2(WIND_DIR[0], WIND_DIR[1]);

/**
 * Shared gust field node. x, z and phase are TSL float nodes; returns 0..1.
 * A travelling swell with sharpened fronts and a faster low-amplitude chop.
 */
export function gustAt(wind, x, z, phase) {
  const along = x.mul(WIND_DIR[0]).add(z.mul(WIND_DIR[1]));
  const p = along.mul(V.gustScale).sub(wind.uTime.mul(V.gustSpeed)).add(phase);
  const w = sin(p).mul(0.5).add(0.5);
  const front = w.mul(w); // sharpened gust fronts
  const chop = sin(p.mul(2.7).add(1.3)).mul(0.5).add(0.5);
  return front.mul(0.74).add(chop.mul(0.26));
}

export function createWind() {
  const uTime = uniform(0);
  const uStrength = uniform(V.strength);

  /** CPU mirror of the gust field (used for placement diagnostics / tests). */
  function gustJS(x, z, t, phase = 0) {
    const along = x * WIND_DIR[0] + z * WIND_DIR[1];
    const p = along * V.gustScale - t * V.gustSpeed + phase;
    const w = Math.sin(p) * 0.5 + 0.5;
    const chop = Math.sin(p * 2.7 + 1.3) * 0.5 + 0.5;
    return w * w * 0.74 + chop * 0.26;
  }

  return {
    uTime, uStrength, dir: WIND_DIR, side: WIND_SIDE,
    gustJS,
    setTime(t) { uTime.value = t; },
  };
}

/** Small helper: a float node of 0..1 oscillation with the shared wind clock. */
export function windOsc(wind, freq, phase = float(0)) {
  return sin(wind.uTime.mul(freq).add(phase)).mul(0.5).add(0.5);
}

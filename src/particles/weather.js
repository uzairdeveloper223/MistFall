/**
 * Stage 4 — weather envelope (threejs-precipitation-surfaces).
 *
 * One shared state drives every rain-coupled system so the falling rain, the
 * surfaces it wets and the rings it kicks into the pond always agree:
 *   - `uRain`    falling precipitation intensity (rain streaks + splashes + ripple drops)
 *   - `uWetness` slower surface soak (terrain albedo darkening + roughness drop)
 * `CONFIG.weather.rain` is the target (0 dry golden hour … 1 steady rain).
 */
import { uniform } from 'three/tsl';
import { CONFIG } from '../config.js';

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function createWeather() {
  const W = CONFIG.weather;
  const uRain = uniform(0);
  const uWetness = uniform(0);

  let target = clamp01(W.rain);
  let rain = 0;
  let wet = 0;

  /** Set the target rain amount (0..1); the envelope eases toward it each frame. */
  function setRain(v) {
    target = clamp01(v);
    W.rain = target;
  }

  function approach(cur, goal, upRate, downRate, dt) {
    const delta = goal - cur;
    if (delta === 0) return cur;
    const rate = delta > 0 ? upRate : downRate;
    return cur + Math.sign(delta) * Math.min(Math.abs(delta), rate * dt);
  }

  function update(dt) {
    const d = Math.min(Math.max(dt, 0), 0.1);
    rain = approach(rain, target, W.rainRiseRate, W.rainFallRate, d);
    // surfaces soak toward the current rain amount and dry a little slower
    wet = approach(wet, rain, W.wetnessRiseRate, W.wetnessFallRate, d);
    uRain.value = rain;
    uWetness.value = wet;
  }

  return {
    uRain, uWetness, setRain, update,
    get target() { return target; },
    get rain() { return rain; },
    get wetness() { return wet; },
  };
}

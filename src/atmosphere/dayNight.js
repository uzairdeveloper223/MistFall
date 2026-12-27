/**
 * Stage 6 — day–night state (0 = golden hour, 1 = moonlit night).
 *
 * Drives the sky model's `night` uniform through `sky.setNight`, dims the sun
 * into cool moonlight, lowers the calibrated HDRI probe and cools the valley
 * fog so sky, water reflection, lighting and haze all agree. The post pipeline
 * fades its sun shafts out separately from `value`.
 */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function createDayNight({ scene, sky, sunLight, onChange = null }) {
  const N = CONFIG.sky.night;
  const baseSun = sunLight ? sunLight.intensity : 1;
  const baseSunColor = sunLight ? sunLight.color.clone() : new THREE.Color(0xffffff);
  const baseEnv = scene.environmentIntensity ?? 1;
  const fog = scene.fog;
  const baseFog = fog ? fog.color.clone() : new THREE.Color(0xffffff);
  const nightSun = new THREE.Color(N.sunColor);
  const nightFog = new THREE.Color(N.fogColor);

  let target = 0;
  let value = 0;
  const rate = 1 / Math.max(0.2, N.transition);

  function apply(n) {
    sky.setNight?.(n);
    if (sunLight) {
      sunLight.intensity = baseSun * (1 + (N.sunFactor - 1) * n);
      sunLight.color.copy(baseSunColor).lerp(nightSun, n);
    }
    scene.environmentIntensity = baseEnv * (1 + (N.envFactor - 1) * n);
    if (fog) fog.color.copy(baseFog).lerp(nightFog, n);
    onChange?.(n);
  }

  return {
    /** 0 = golden hour … 1 = full night. Eases toward the target each update. */
    set(v) { target = clamp01(v); },
    get target() { return target; },
    get value() { return value; },
    /** Jump straight to a value without easing (boot / restore). */
    snap(v) {
      target = clamp01(v);
      value = target;
      apply(value);
    },
    update(dt) {
      const d = Math.min(Math.max(dt, 0), 0.1);
      if (value !== target) {
        value += (target - value) * (1 - Math.exp(-d * rate));
        if (Math.abs(target - value) < 0.0005) value = target;
        apply(value);
      }
    },
  };
}

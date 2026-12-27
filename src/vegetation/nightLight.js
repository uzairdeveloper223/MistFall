/**
 * Stage 6 — shared backlight (SSS) colour for foliage.
 *
 * Leaves, grass, ferns, reeds and vines carry an emissive translucency term tinted
 * with the sun colour captured at boot. Left alone it would keep glowing warm gold
 * after dark, so every foliage material registers here and `setFoliageNight(n)`
 * lerps the shared uniform toward a dim, cool moonlight tint as the day–night
 * slider moves (called from dayNight's apply()).
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { CONFIG } from '../config.js';

const N = CONFIG.sky.night;
const nightTint = new THREE.Color(N.sunColor);
const entries = [];

/** Register a sun-coloured SSS uniform; pass the sun colour that the foliage was built with. */
export function createSssLight(sunColor) {
  const day = sunColor.clone();
  const night = day.clone().lerp(nightTint, 0.94).multiplyScalar(N.sssFactor ?? 0.32);
  const node = uniform(day.clone());
  entries.push({ node, day, night });
  return node;
}

/** 0 = golden hour (warm backlight) … 1 = moonlit night (dim, cool backlight). */
export function setFoliageNight(n) {
  const k = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
  for (const e of entries) e.node.value.copy(e.day).lerp(e.night, k);
}

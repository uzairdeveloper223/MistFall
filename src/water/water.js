/**
 * Stage 2 water orchestrator: pond + stream surface (TSL optics + compute ripples)
 * and the hero waterfall with impact mist. Builds everything, adds it to the scene
 * and advances the per-frame simulation/shader time from the main loop.
 */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';
import { bakeWaterField, createWaterSurfaceGeometry } from './waterField.js';
import { createRippleSim, makeRippleSampler } from './rippleSim.js';
import { createWaterMaterial } from './waterMaterial.js';
import { createWaterfall } from './waterfall.js';

export function createWater({ scene, renderer, sky, envTexture, weather = null }) {
  const fieldTexture = bakeWaterField(CONFIG.seed % 1000);

  // The waterfall decides where it actually lands; the ripple plunger and the
  // impact foam read that same point so the coupling stays in sync automatically.
  const waterfall = createWaterfall();
  const sim = createRippleSim(fieldTexture, waterfall.impact);
  const rippleSampler = makeRippleSampler(sim);

  const { material, uTime } = createWaterMaterial({ fieldTexture, rippleSampler, sky, envTexture, skyRadiance: sky.radiance || null, impact: waterfall.impact });
  const surface = new THREE.Mesh(createWaterSurfaceGeometry(), material);
  surface.name = 'MistFallWaterSurface';
  surface.renderOrder = 1; // after opaque terrain, before the fall ribbon and mist
  surface.frustumCulled = false; // displaced in the vertex shader

  const group = new THREE.Group();
  group.name = 'MistFallWater';
  group.add(surface, waterfall.mesh, waterfall.mist);
  scene.add(group);

  const compute = (node) => renderer.compute(node);

  function update(dt, elapsed) {
    uTime.value = elapsed;
    waterfall.update(elapsed);
    sim.rain.value = weather ? weather.rain : 0; // Stage 4: raindrop rings in the pond
    sim.update(compute, dt, elapsed);
  }

  return {
    group, surface, waterfall, rippleSim: sim, fieldTexture,
    materials: { surface: material, waterfall: waterfall.material, mist: waterfall.sprites.map((s) => s.material) },
    update,
  };
}

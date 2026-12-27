/**
 * Stage 4 particle orchestrator: ambient drift (petals, leaves, pollen, fireflies),
 * waterfall plunge spray (droplets + mist wisps) and the rain volume. All systems
 * share one shader clock (uTime) and animate entirely in the vertex stage; the
 * rain visibility follows the weather envelope set by main.js.
 */
import * as THREE from 'three/webgpu';
import { createAmbientParticles } from './ambient.js';
import { createSpray } from './spray.js';
import { createRain } from './rain.js';

export function createParticles({ wind, petalsTex, leafTex, impact, weather }) {
  const group = new THREE.Group();
  group.name = 'MistFallParticles';

  const ambient = createAmbientParticles({ wind, petalsTex, leafTex });
  const spray = createSpray({ impact, uTime: ambient.uTime });
  const rain = createRain({ weather, uTime: ambient.uTime });
  group.add(ambient.group, spray.group, rain.group);

  return {
    group, ambient, spray, rain,
    stats: { ...ambient.stats, spray: spray.stats, rain: rain.stats },
    update(elapsed) {
      ambient.update(elapsed);
      rain.update(elapsed, weather.rain);
    },
  };
}

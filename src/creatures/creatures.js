/**
 * Stage 4 creature orchestrator: pond koi, butterflies + dragonflies around the
 * flower banks, and high-circling birds. Each subsystem owns its own animation;
 * the main loop only calls `update(elapsed, dt)`.
 */
import * as THREE from 'three/webgpu';
import { createKoi } from './koi.js';
import { createInsects } from './insects.js';
import { createBirds } from './birds.js';

export function createCreatures({ sites = {} } = {}) {
  const group = new THREE.Group();
  group.name = 'MistFallCreatures';

  const koi = createKoi();
  const insects = createInsects({ flowers: sites.flowers || [] });
  const birds = createBirds();
  group.add(koi.group, insects.group, birds.group);

  return {
    group, koi, insects, birds,
    stats: { ...koi.stats, ...insects.stats, ...birds.stats },
    update(elapsed, dt) {
      koi.update(elapsed);
      insects.update(elapsed, dt);
      birds.update(elapsed, dt);
    },
  };
}

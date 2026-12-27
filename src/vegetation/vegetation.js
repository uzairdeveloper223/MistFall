/**
 * Stage 3 vegetation orchestrator.
 *
 * Builds, in order: the shared wind clock, procedural leaf/bark/petal textures,
 * tree materials, the grown tree forest (merged per species into wood + leaf meshes),
 * instanced ground cover (grass, reeds, wildflowers, ferns, water lilies) and the
 * hanging cliff vines. Per frame the main loop only advances the shared wind clock.
 * Also exports the procedural textures (petals feed Stage 4 falling petals) and the
 * flower / lily / reed anchor sites (Stage 4 butterflies and dragonflies).
 */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';
import { createWind } from './wind.js';
import { bakeLeafAtlas, bakeBarkTexture, bakePetalTexture, bakeGroundLeafTexture } from './textures.js';
import { createTreeMaterials, buildTreeForest } from './trees.js';
import { createGroundCover } from './groundcover.js';
import { createVines } from './vines.js';

export function createVegetation({ scene, sky }) {
  const group = new THREE.Group();
  group.name = 'MistFallVegetation';

  const wind = createWind();
  const sunDir = sky.sunDir;
  const sunColor = sky.sunLight?.color || new THREE.Color(1.0, 0.9, 0.78);

  // ---- procedural textures
  const atlas = bakeLeafAtlas((CONFIG.seed % 1000) + 7);
  const barkTex = bakeBarkTexture((CONFIG.seed % 1000) + 11);
  const petalTex = bakePetalTexture((CONFIG.seed % 1000) + 19);
  const frondTex = bakeGroundLeafTexture((CONFIG.seed % 1000) + 23);

  // ---- trees
  const treeMats = createTreeMaterials({ wind, atlas, barkTex, sunDir, sunColor });
  treeMats.leaves.shadowSide = THREE.DoubleSide;
  const forest = buildTreeForest();
  const treeGroup = new THREE.Group();
  treeGroup.name = 'MistFallTrees';
  for (const part of forest.parts) {
    const wood = new THREE.Mesh(part.woodGeo, treeMats.bark);
    wood.name = `Trees_${part.species}_wood`;
    wood.castShadow = true;
    wood.receiveShadow = true;
    wood.frustumCulled = false;
    const leaf = new THREE.Mesh(part.leafGeo, treeMats.leaves);
    leaf.name = `Trees_${part.species}_leaves`;
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.frustumCulled = false;
    treeGroup.add(wood, leaf);
  }
  group.add(treeGroup);

  // ---- ground cover
  const ground = createGroundCover({ wind, petalsTex: petalTex, frondTex, sunDir, sunColor });
  group.add(ground.group);

  // ---- cliff vines
  const vines = createVines({ wind, atlas, barkTex, sunDir, sunColor });
  group.add(vines.group);

  scene.add(group);

  const stats = {
    trees: forest.stats,
    ground: ground.stats,
    vines: vines.stats,
  };

  return {
    group,
    wind,
    stats,
    textures: { atlas, barkTex, petalTex, frondTex },
    sites: ground.sites,
    update(elapsed) {
      wind.setTime(elapsed);
    },
  };
}

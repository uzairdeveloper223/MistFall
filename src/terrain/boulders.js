/** Noise-displaced boulders sharing the terrain's triplanar rock material. */
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { terrainHeight } from './layout.js';
import { fbm3 } from '../utils/noise.js';

function makeBoulderGeometry(seed, detail) {
  let geometry = new THREE.IcosahedronGeometry(1, detail);
  geometry = mergeVertices(geometry, 1e-4);
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');

  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const lump = fbm3(v.x * 1.35 + seed * 1.3, v.y * 1.35 - seed * 0.4, v.z * 1.35 + seed * 0.7, 4, seed * 13 + 3, 0.52);
    const chunk = fbm3(v.x * 3.4 - 2.1, v.y * 2.9 + 4.2, v.z * 3.4 + seed, 3, seed * 17 + 5, 0.5);
    const strataPhase = v.y * 6.2 + fbm3(v.x * 2.0, v.y * 2.0, v.z * 2.0, 2, seed + 31, 0.5) * 1.8;
    const strata = Math.tanh(3.0 * Math.sin(strataPhase)) * 0.035;
    const r = 0.88 + lump * 0.33 + chunk * 0.11 + strata;
    pos.setXYZ(i, v.x * r, v.y * r * 0.88, v.z * r);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function createBoulders(material) {
  const group = new THREE.Group();
  group.name = 'Boulders';

  const variants = [];
  for (let i = 0; i < CONFIG.boulderVariants; i++) {
    variants.push(makeBoulderGeometry(CONFIG.seed % 97 + i * 7.3, CONFIG.boulderDetail));
  }

  const entries = CONFIG.boulders;
  for (let i = 0; i < entries.length; i++) {
    const [x, z, sx, sy, sz, sink, rotY, variant] = entries[i];
    const mesh = new THREE.Mesh(variants[variant % variants.length], material);
    const ground = terrainHeight(x, z);
    mesh.position.set(x, ground + sy * (1 - sink), z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(0, rotY, 0.03 * Math.sin(rotY * 2.3));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `Boulder_${i}`;
    group.add(mesh);
  }

  return { group, variants };
}

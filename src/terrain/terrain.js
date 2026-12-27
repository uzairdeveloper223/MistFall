/** Heightfield valley + hero overhanging cliff mesh builders. */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';
import { terrainHeight, heroCliffPoint } from './layout.js';

export function createTerrainMesh(material) {
  const t = CONFIG.world.terrain;
  const nx = t.segmentsX + 1;
  const nz = t.segmentsZ + 1;
  const vertexCount = nx * nz;
  const positions = new Float32Array(vertexCount * 3);

  let o = 0;
  for (let iz = 0; iz < nz; iz++) {
    const z = t.minZ + (t.maxZ - t.minZ) * (iz / t.segmentsZ);
    for (let ix = 0; ix < nx; ix++) {
      const x = t.minX + (t.maxX - t.minX) * (ix / t.segmentsX);
      positions[o++] = x;
      positions[o++] = terrainHeight(x, z);
      positions[o++] = z;
    }
  }

  const indices = new Uint32Array(t.segmentsX * t.segmentsZ * 6);
  let q = 0;
  for (let iz = 0; iz < t.segmentsZ; iz++) {
    for (let ix = 0; ix < t.segmentsX; ix++) {
      const a = iz * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // alternating diagonals keep the grid from showing a directional grain
      if ((ix + iz) & 1) {
        indices[q++] = a; indices[q++] = c; indices[q++] = b;
        indices[q++] = b; indices[q++] = c; indices[q++] = d;
      } else {
        indices[q++] = a; indices[q++] = c; indices[q++] = d;
        indices[q++] = a; indices[q++] = d; indices[q++] = b;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ValleyTerrain';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function createHeroCliffMesh(material) {
  const c = CONFIG.world.cliff;
  const nx = c.segX + 1;
  const nv = c.segV + 1;
  const positions = new Float32Array(nx * nv * 3);

  let o = 0;
  for (let j = 0; j < nv; j++) {
    const v = j / c.segV;
    for (let i = 0; i < nx; i++) {
      const x = c.xMin + (c.xMax - c.xMin) * (i / c.segX);
      const p = heroCliffPoint(x, v);
      positions[o++] = p.x;
      positions[o++] = p.y;
      positions[o++] = p.z;
    }
  }

  const indices = new Uint32Array(c.segX * c.segV * 6);
  let q = 0;
  for (let j = 0; j < c.segV; j++) {
    for (let i = 0; i < c.segX; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const cc = a + nx;
      const d = cc + 1;
      indices[q++] = a; indices[q++] = b; indices[q++] = cc;
      indices[q++] = b; indices[q++] = d; indices[q++] = cc;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'HeroCliff';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

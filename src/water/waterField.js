/**
 * Water field data shared by the CPU geometry, the GPU ripple simulation and the
 * water shading: one baked texture holding the pond/stream bed height, water depth
 * and stream flow factor, plus the flat pond+stream surface mesh.
 *
 * Region (see CONFIG.water.field): x ∈ [minX, maxX], z ∈ [minZ, maxZ], water plane y = 0.
 * Texture rows run from minZ to maxZ (DataTexture, no flipY), so v = (z - minZ) / sizeZ.
 */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';
import { terrainHeight, waterMasks } from '../terrain/layout.js';
import { clamp, smoothstep, fbm2 } from '../utils/noise.js';

export const BED_DECODE = { min: -3.2, range: 9.0 }; // bed height = R * range + min
export const DEPTH_MAX = 3.2;                         // G channel stores depth / DEPTH_MAX

export function fieldUv(x, z) {
  const f = CONFIG.water.field;
  return [(x - f.minX) / (f.maxX - f.minX), (z - f.minZ) / (f.maxZ - f.minZ)];
}

/** CPU bed height lookup for a point in the water region (used for ripple/wet checks). */
export function bedHeightAt(x, z) {
  return terrainHeight(x, z);
}

/**
 * Bake the RGBA8 water field texture.
 *   R = bed height (normalized, BED_DECODE)
 *   G = water depth (normalized, DEPTH_MAX)
 *   B = stream flow factor 0..1
 *   A = shore/shallow foam weight 0..1
 */
export function bakeWaterField(seed = 1) {
  const f = CONFIG.water.field;
  const W = f.texX, H = f.texZ;
  const data = new Uint8Array(W * H * 4);
  const level = CONFIG.world.waterLevel;

  for (let j = 0; j < H; j++) {
    const z = f.minZ + (j + 0.5) / H * (f.maxZ - f.minZ);
    for (let i = 0; i < W; i++) {
      const x = f.minX + (i + 0.5) / W * (f.maxX - f.minX);
      const h = terrainHeight(x, z);
      const depth = Math.max(0, level - h);
      const m = waterMasks(x, z);

      // flow accelerates where the channel narrows and is fastest mid-stream
      const streamMask = smoothstep(m.hw + 0.7, m.hw - 1.0, m.across) * smoothstep(8.4, 11.2, z);
      const core = smoothstep(m.hw, m.hw * 0.3, m.across);
      const flow = clamp(streamMask * (0.55 + 0.45 * core) * (0.85 + 0.15 * fbm2(x * 0.3, z * 0.22 + 4.1, 2, seed + 7)), 0, 1);

      // foam gathers on the shallow fringe of the pond and along the stream banks
      const shallow = smoothstep(0.02, 0.16, depth) * (1 - smoothstep(0.16, 0.42, depth));
      const shore = clamp(shallow * (0.55 + 0.45 * (0.5 + 0.5 * fbm2(x * 0.9 + 2.3, z * 0.9 - 1.1, 3, seed + 11))), 0, 1);

      const o = (j * W + i) * 4;
      data[o] = clamp((h - BED_DECODE.min) / BED_DECODE.range * 255, 0, 255);
      data[o + 1] = clamp(depth / DEPTH_MAX * 255, 0, 255);
      data[o + 2] = clamp(flow * 255, 0, 255);
      data[o + 3] = clamp(shore * 255, 0, 255);
    }
  }

  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flat water surface grid over the whole water region. The z-buffer resolves the
 * shoreline against the carved terrain bed; `positionNode` adds the shared wave height.
 */
export function createWaterSurfaceGeometry() {
  const f = CONFIG.water.field;
  const segX = CONFIG.water.surface.segX;
  const segZ = CONFIG.water.surface.segZ;
  const nx = segX + 1, nz = segZ + 1;
  const positions = new Float32Array(nx * nz * 3);
  let o = 0;
  for (let j = 0; j < nz; j++) {
    const z = f.minZ + (f.maxZ - f.minZ) * (j / segZ);
    for (let i = 0; i < nx; i++) {
      const x = f.minX + (f.maxX - f.minX) * (i / segX);
      positions[o++] = x;
      positions[o++] = CONFIG.world.waterLevel;
      positions[o++] = z;
    }
  }
  const indices = new Uint32Array(segX * segZ * 6);
  let q = 0;
  for (let j = 0; j < segZ; j++) {
    for (let i = 0; i < segX; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      indices[q++] = a; indices[q++] = c; indices[q++] = b;
      indices[q++] = b; indices[q++] = c; indices[q++] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

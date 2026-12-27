/**
 * Stage 5 — subtle spectral bow in the waterfall mist (the Stage 2 "rainbow in
 * the spray" item, finished here with the TSL material pipeline).
 *
 * A thin arc mesh stands in front of the plunge pool, billboarded around Y so it
 * always faces the camera, leaning with `tilt`. Fragment colour runs from violet
 * on the inner edge to red on the outer edge with soft band edges, slow mist
 * shimmer and faded arc ends. It only appears when the sun is behind the viewer
 * (the view points away from the sun by at least `alignMin`), which is also when the hero camera
 * faces the fall, so the bow reads as light caught in the spray rather than a
 * painted decal. Additive, depth-tested, ignored by fog and the AO pre-pass.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, vec3, float, uv, uniform, smoothstep, mix, sin, positionLocal,
} from 'three/tsl';
import { CONFIG } from '../config.js';
import { smoothstep as smoothstepJS } from '../utils/noise.js';

const spectral = Fn(([v]) => {
  let c = vec3(0.5, 0.2, 0.95).toVar();
  c.assign(mix(c, vec3(0.2, 0.42, 1.0), smoothstep(0.0, 0.17, v)));
  c.assign(mix(c, vec3(0.16, 0.82, 0.95), smoothstep(0.14, 0.32, v)));
  c.assign(mix(c, vec3(0.3, 0.95, 0.42), smoothstep(0.3, 0.48, v)));
  c.assign(mix(c, vec3(0.98, 0.95, 0.32), smoothstep(0.46, 0.64, v)));
  c.assign(mix(c, vec3(1.0, 0.6, 0.18), smoothstep(0.62, 0.8, v)));
  c.assign(mix(c, vec3(1.0, 0.22, 0.14), smoothstep(0.78, 0.98, v)));
  return c;
});

function buildArcGeometry(radius, bowWidth, span, segU = 64, segV = 4) {
  const positions = new Float32Array((segU + 1) * (segV + 1) * 3);
  const uvs = new Float32Array((segU + 1) * (segV + 1) * 2);
  const indices = [];
  const half = radius * bowWidth * 0.5;
  for (let j = 0; j <= segV; j++) {
    const v = j / segV;
    const r = radius + (v - 0.5) * 2 * half;
    for (let i = 0; i <= segU; i++) {
      const u = i / segU;
      const a = (u - 0.5) * span; // 0 = straight up
      const k = j * (segU + 1) + i;
      positions[k * 3] = Math.sin(a) * r;
      positions[k * 3 + 1] = Math.cos(a) * r;
      positions[k * 3 + 2] = 0;
      uvs[k * 2] = u;
      uvs[k * 2 + 1] = v;
    }
  }
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * (segU + 1) + i;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * @param {{sunDir: THREE.Vector3}} opts
 */
export function createRainbow({ sunDir }) {
  const cfg = CONFIG.atmosphere.rainbow;
  const group = new THREE.Group();
  group.name = 'MistFallRainbow';

  const geometry = buildArcGeometry(cfg.radius, cfg.bowWidth, cfg.span);
  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'RainbowBow';
  material.transparent = true;
  material.depthWrite = false;
  material.side = THREE.DoubleSide;
  material.blending = THREE.AdditiveBlending;
  material.fog = false;

  const uTime = uniform(0);
  const uFacing = uniform(1);
  const uOpacity = uniform(cfg.opacity);

  const vCoord = uv().y;
  const uCoord = uv().x;

  // soft band profile: strongest toward the red side, feathered on both edges
  const bandIn = smoothstep(0.02, 0.26, vCoord);
  const bandOut = float(1.0).sub(smoothstep(0.74, 0.99, vCoord));
  const edgeGain = float(0.5).add(vCoord.mul(0.5));

  // arc ends dissolve; the bottom of the bow sinks into the plunge-pool spray
  const arcFade = smoothstep(0.0, 0.2, uCoord).mul(float(1.0).sub(smoothstep(0.8, 1.0, uCoord)));
  const sinkFade = smoothstep(-cfg.radius * 0.62, -cfg.radius * 0.2, positionLocal.y);

  // slow breathing with the mist, plus a faint drifting ripple along the bow
  const shimmer = float(1.0).sub(float(cfg.shimmer)).add(
    sin(uTime.mul(1.3).add(uCoord.mul(9.0)).add(vCoord.mul(4.0))).mul(cfg.shimmer * 0.6)
      .add(sin(uTime.mul(0.7).add(vCoord.mul(11.0))).mul(cfg.shimmer * 0.4)),
  );

  const alpha = bandIn.mul(bandOut).mul(edgeGain).mul(arcFade).mul(sinkFade).mul(shimmer).mul(uOpacity).mul(uFacing);
  material.colorNode = spectral(vCoord).mul(cfg.intensity);
  material.opacityNode = alpha;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'RainbowArc';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4; // after water surface and waterfall ribbon

  group.position.fromArray(cfg.center);
  group.add(mesh);

  const tmpDir = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  group.getWorldPosition(tmpPos);

  /** Stage 6 — a sun bow fades away as the valley turns to moonlight. */
  function setNight(n) {
    const k = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
    uOpacity.value = cfg.opacity * (1 - 0.94 * k);
  }

  function update(elapsed, camera) {
    if (!cfg.enabled) return;
    uTime.value = elapsed;
    camera.getWorldDirection(tmpDir);
    // a bow needs the sun behind the viewer: looking away from the sun (viewDir·sunDir < 0)
    const facing = smoothstepJS(cfg.alignMin - 0.25, cfg.alignMin + 0.2, -tmpDir.dot(sunDir));
    uFacing.value = facing;
    mesh.visible = facing > 0.002;
    // billboard around Y toward the camera, leaning with the low sun
    const yaw = Math.atan2(camera.position.x - tmpPos.x, camera.position.z - tmpPos.z);
    mesh.rotation.set(0, yaw, cfg.tilt, 'YXZ');
  }

  mesh.visible = cfg.enabled;
  return { group, mesh, material, update, setNight, uniforms: { uTime, uFacing, uOpacity } };
}

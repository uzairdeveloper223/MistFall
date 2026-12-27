/**
 * Shared TSL helpers for shader-animated billboard particles (Stage 4).
 *
 * Every system here is one InstancedBufferGeometry of unit quads. Per-instance
 * attributes carry the spawn data; the vertex stage derives the motion from a
 * shared `uTime` uniform, so nothing is allocated or uploaded per frame.
 * Vertex-buffer budget (WebGPU allows 8): position, uv + up to 5 instance
 * attributes (vec4 slot can pack two vec2s).
 */
import * as THREE from 'three/webgpu';
import {
  vec3, float, attribute, cameraPosition, normalize, cross, abs, smoothstep, sin, cos, fract, clamp, uv, max, pow,
} from 'three/tsl';

/**
 * Unit quad in [-0.5, 0.5]² with uv 0..1, instanced `count` times.
 * @param {Array<[string, Float32Array, number]>} attrs per-instance attributes
 */
export function makeBillboardGeometry(count, attrs) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, arr, size] of attrs) geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, size));
  geo.instanceCount = count;
  return geo;
}

/** Camera-facing world position of a billboard point around world-space `center`. */
export function billboardPos(center, offsetX, offsetY) {
  const toCam = normalize(cameraPosition.sub(center));
  // guard the degenerate case of a mote directly above/below the camera
  const vertical = smoothstep(0.985, 0.999, abs(toCam.y));
  const right = normalize(cross(vec3(0, 1, 0), toCam).add(vec3(vertical, 0.0001, 0)));
  const up = cross(toCam, right);
  return center.add(right.mul(offsetX)).add(up.mul(offsetY));
}

/** Rotate the quad's local xy by an angle node (radians). */
export function spinQuad(px, py, angle) {
  const c = cos(angle), s = sin(angle);
  return { x: px.mul(c).sub(py.mul(s)), y: px.mul(s).add(py.mul(c)) };
}

/** Soft radial falloff 1 at the centre → 0 at the quad edge. */
export function discMask(sharpness = 2.0) {
  const d = uv().sub(0.5).mul(2.0);
  const r = clamp(float(1.0).sub(d.x.mul(d.x).add(d.y.mul(d.y)).sqrt()), 0.0, 1.0);
  return pow(r, sharpness);
}

export { attribute, fract, clamp, max, smoothstep, sin, cos, float, vec3, uv };

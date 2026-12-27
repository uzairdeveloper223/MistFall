/** Damped orbit camera with composition-preserving limits and ground clearance. */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG } from './config.js';
import { terrainHeight } from './terrain/layout.js';

export function createCameraRig(domElement) {
  const cfg = CONFIG.camera;
  const camera = new THREE.PerspectiveCamera(cfg.fov, window.innerWidth / window.innerHeight, cfg.near, cfg.far);
  camera.position.fromArray(cfg.position);

  const controls = new OrbitControls(camera, domElement);
  controls.target.fromArray(cfg.target);
  controls.enableDamping = true;
  controls.dampingFactor = cfg.damping;
  controls.enablePan = false;
  controls.rotateSpeed = cfg.rotateSpeed;
  controls.zoomSpeed = cfg.zoomSpeed;
  controls.minDistance = cfg.minDistance;
  controls.maxDistance = cfg.maxDistance;
  controls.minPolarAngle = cfg.minPolarAngle;
  controls.maxPolarAngle = cfg.maxPolarAngle;
  controls.minAzimuthAngle = cfg.minAzimuthAngle;
  controls.maxAzimuthAngle = cfg.maxAzimuthAngle;
  controls.update();

  function keepAboveGround() {
    const p = camera.position;
    const floor = terrainHeight(p.x, p.z) + cfg.groundClearance;
    if (p.y < floor) {
      p.y = floor;
      camera.lookAt(controls.target);
    }
  }

  function update() {
    controls.update();
    keepAboveGround();
  }

  function resize(width, height) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function reset() {
    camera.position.fromArray(cfg.position);
    controls.target.fromArray(cfg.target);
    controls.update();
  }

  return { camera, controls, update, resize, reset };
}

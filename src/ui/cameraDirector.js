/**
 * Stage 6 — camera director: viewpoint presets, eased flights and the slow auto-tour.
 *
 * While a flight or the tour is running the director owns the camera and `update()`
 * returns true, so the main loop skips its own orbit update. Any pointer drag, wheel
 * or `cancel()` hands control straight back to OrbitControls from the current pose.
 */
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config.js';

const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10); // smootherstep
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createCameraDirector({ cameraRig, onChange = () => {}, onTourChange = () => {} }) {
  const { camera, controls } = cameraRig;
  const presets = CONFIG.camera.presets || [];
  const T = CONFIG.camera.tour || { dwell: 8.5, transitionMin: 2.0, transitionMax: 3.2, drift: 0.009, lift: 0.08 };

  let activeIndex = 0;
  let flight = null; // { fromPos, fromTgt, fromFov, toPos, toTgt, toFov, t, dur, lift, index }
  let tour = false;
  let tourTimer = 0;

  const vec = (a) => new THREE.Vector3().fromArray(a);

  function snapToPreset(p) {
    camera.position.fromArray(p.position);
    controls.target.fromArray(p.target);
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
  }

  function flightDuration(fromPos, toPos) {
    const dist = fromPos.distanceTo(toPos);
    if (dist < 1.2) return 0.9;
    return clamp(dist / 30, T.transitionMin, T.transitionMax);
  }

  /** Fly to preset `index`. */
  function goTo(index, { duration } = {}) {
    const p = presets[index];
    if (!p) return;
    const fromPos = camera.position.clone();
    const toPos = vec(p.position);
    const dist = fromPos.distanceTo(toPos) + controls.target.distanceTo(vec(p.target)) * 0.5;
    flight = {
      fromPos,
      fromTgt: controls.target.clone(),
      fromFov: camera.fov,
      toPos,
      toTgt: vec(p.target),
      toFov: p.fov,
      t: 0,
      dur: duration ?? flightDuration(fromPos, toPos),
      lift: Math.min(6, dist * T.lift),
      index,
    };
    activeIndex = index;
    controls.enabled = false;
    onChange(activeIndex, { arrived: false, tour });
  }

  function startTour() {
    if (tour || presets.length < 2) return;
    tour = true;
    onTourChange(true);
    goTo((activeIndex + 1) % presets.length);
  }

  function stopTour() {
    if (!tour) return;
    tour = false;
    flight = null;
    controls.enabled = true;
    controls.update();
    onTourChange(false);
  }

  function toggleTour() {
    if (tour) stopTour();
    else startTour();
  }

  /** User grabbed the camera: abandon the tour / flight from the current pose. */
  function cancel() {
    if (!flight && !tour) return;
    flight = null;
    controls.enabled = true;
    controls.update();
    if (tour) {
      tour = false;
      onTourChange(false);
    }
  }

  /**
   * Advance the director. Returns true while it owns the camera this frame.
   */
  function update(dt) {
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / flight.dur);
      const e = ease(flight.t);
      camera.position.lerpVectors(flight.fromPos, flight.toPos, e);
      camera.position.y += Math.sin(Math.PI * e) * flight.lift;
      controls.target.lerpVectors(flight.fromTgt, flight.toTgt, e);
      camera.fov = flight.fromFov + (flight.toFov - flight.fromFov) * e;
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
      if (flight.t >= 1) {
        const p = presets[flight.index];
        snapToPreset(p);
        flight = null;
        controls.enabled = true;
        controls.update();
        if (tour) tourTimer = T.dwell;
        onChange(activeIndex, { arrived: true, tour });
      }
      return true;
    }

    if (tour) {
      // slow drift around the target while holding the view
      tourTimer -= dt;
      const a = T.drift * dt;
      const ox = camera.position.x - controls.target.x;
      const oz = camera.position.z - controls.target.z;
      const ca = Math.cos(a), sa = Math.sin(a);
      camera.position.x = controls.target.x + ox * ca + oz * sa;
      camera.position.z = controls.target.z - ox * sa + oz * ca;
      camera.lookAt(controls.target);
      cameraRig.update(dt); // keeps the orbit limits + ground clearance
      if (tourTimer <= 0) {
        goTo((activeIndex + 1) % presets.length);
      }
      return true;
    }

    return false;
  }

  return {
    presets,
    goTo,
    next() { goTo((activeIndex + 1) % presets.length); },
    startTour,
    stopTour,
    toggleTour,
    cancel,
    update,
    get activeIndex() { return activeIndex; },
    get touring() { return tour; },
    get flying() { return !!flight; },
  };
}

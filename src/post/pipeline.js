/**
 * Stage 5 — HDR post pipeline (WebGPU / TSL, one RenderPipeline).
 *
 * Signal order (single tone-map owner, see docs/BUILD_LOG.md):
 *   opaque pre-pass (depth + view normals)
 *     -> GTAO, applied to indirect lighting only through builtinAOContext,
 *        relaxed to 1.0 with view distance so the horizon never bar-codes
 *   beauty scene pass (HDR)
 *     -> + god rays (shadow-mapped sun shafts, visible when facing the sun)
 *     -> depth of field (focus on the orbit target)
 *     -> + HDR bloom above a threshold calibrated above ordinary sunlit surfaces
 *     -> renderOutput: ACES / AgX tone map + sRGB encode (exposure lives in
 *        renderer.toneMappingExposure; auto exposure only scales that value)
 *     -> display-referred grade (split-tone, contrast, gamut-limited saturation,
 *        vignette, shadow-weighted grain)
 *
 * Auto exposure is a closed loop: a 64x36 meter reads the pre-bloom HDR scene
 * every N frames, encodes it through the current exposure, and the multiplier
 * is steered toward the brightness measured in the opening view, within the
 * clamped range from CONFIG.post.autoExposure.
 */
import * as THREE from 'three/webgpu';
import {
  pass, mrt, normalView, screenUV, uv, builtinAOContext, smoothstep, mix, float, vec2, vec3, vec4, uniform, Fn,
  luminance, clamp, max, min, pow, fract, sin, renderOutput, positionView,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { CONFIG } from '../config.js';

const toneMappingConstant = (name) => {
  switch (name) {
    case 'AgX': return THREE.AgXToneMapping;
    case 'Neutral': return THREE.NeutralToneMapping;
    case 'Reinhard': return THREE.ReinhardToneMapping;
    default: return THREE.ACESFilmicToneMapping;
  }
};

/** Display-referred saturation that never pushes a channel outside [0, 1]. */
const saturateInGamut = Fn(([c, amount]) => {
  const l = luminance(c);
  const d = c.sub(vec3(l));
  const up = vec3(1.0).sub(vec3(l)).div(max(d, vec3(1e-6)));
  const dn = vec3(l).div(max(d.negate(), vec3(1e-6)));
  const lim = min(min(min(up.x, up.y), up.z), min(min(dn.x, dn.y), dn.z));
  const k = min(float(amount), max(lim, float(1.0)));
  return vec3(l).add(d.mul(k));
});

/**
 * @param {{renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
 *          sunLight: THREE.DirectionalLight}} opts
 */
export function createPostPipeline({ renderer, scene, camera, sunLight }) {
  const P = CONFIG.post;
  const R = CONFIG.render;
  const G = P.grade;
  const GR = CONFIG.atmosphere.godrays;
  const AE = P.autoExposure;

  // debug switches (URL): ?noao=1 ?nogodrays=1 ?nodof=1 ?nobloom=1 ?nograde=1 ?noautoexp=1
  const Q = new URLSearchParams(window.location.search);
  if (Q.has('noao')) P.ao.enabled = false;
  if (Q.has('nogodrays')) CONFIG.atmosphere.godrays.enabled = false;
  if (Q.has('nodof')) P.dof.enabled = false;
  if (Q.has('nobloom')) P.bloom.enabled = false;
  if (Q.has('nograde')) P.grade.enabled = false;
  if (Q.has('noautoexp')) AE.enabled = false;

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;

  const uTime = uniform(0);
  const uAspect = uniform(16 / 9);
  const uFocus = uniform(30);
  const uExpMeter = uniform(R.exposure);
  const uRays = uniform(GR.strength); // god-ray strength (scaled down at night via setNight)

  /* ---------------------------------------------------------- 1. GTAO */
  let aoPass = null;
  if (P.ao.enabled) {
    const prePass = pass(scene, camera);
    prePass.setMRT(mrt({ output: normalView }));
    prePass.transparent = false; // opaque silhouettes only: sky, water, particles, mist stay out

    aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
    aoPass.radius.value = P.ao.radius;
    aoPass.thickness.value = P.ao.thickness;
    aoPass.samples.value = P.ao.samples;
    aoPass.distanceExponent.value = P.ao.distanceExponent;
    aoPass.distanceFallOff.value = P.ao.distanceFallOff;
    aoPass.resolutionScale = P.ao.resolutionScale;
  }

  /* ---------------------------------------------------------- 2. beauty pass */
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output'); // HDR linear, vec4
  const sceneDepth = scenePass.getTextureNode('depth');
  const viewZ = scenePass.getViewZNode();
  const dist = viewZ.negate();

  if (aoPass) {
    // far fade from the fragment's own view depth (sampling the scene pass depth here
    // would read the texture that is bound as the pass's depth attachment)
    const farT = smoothstep(P.ao.farFade[0], P.ao.farFade[1], positionView.z.negate());
    const aoTex = aoPass.getTextureNode().sample(screenUV).r;
    const maskedAO = mix(float(1.0), aoTex, float(1.0).sub(farT).mul(P.ao.strength));
    scenePass.contextNode = builtinAOContext(maskedAO);
  }

  /* ---------------------------------------------------------- 3. god rays */
  let hdr = sceneColor.rgb;
  let raysPass = null;
  if (GR.enabled && sunLight && sunLight.shadow) {
    raysPass = godrays(sceneDepth, camera, sunLight);
    raysPass.density.value = GR.density;
    raysPass.maxDensity.value = GR.maxDensity;
    raysPass.distanceAttenuation.value = GR.distanceAttenuation;
    raysPass.raymarchSteps.value = GR.raymarchSteps;
    raysPass.resolutionScale = GR.resolutionScale;
    const rays = raysPass.getTextureNode().sample(screenUV).r;
    const tint = new THREE.Color(GR.color);
    hdr = hdr.add(vec3(tint.r, tint.g, tint.b).mul(rays.mul(uRays)));
  }

  /* ---------------------------------------------------------- 4. depth of field */
  let img;
  let dofPass = null;
  if (P.dof.enabled) {
    dofPass = dof(vec4(hdr, 1.0), viewZ, uFocus, float(P.dof.focalRange), float(P.dof.bokehScale));
    img = dofPass;
  } else {
    img = vec4(hdr, 1.0);
  }

  /* ---------------------------------------------------------- 5. HDR bloom */
  let imgRgb = img.rgb;
  let bloomPass = null;
  if (P.bloom.enabled) {
    bloomPass = bloom(img, P.bloom.strength, P.bloom.radius, P.bloom.threshold);
    bloomPass.smoothWidth.value = P.bloom.smoothWidth;
    imgRgb = imgRgb.add(bloomPass.rgb);
  }

  /* ---------------------------------------------------------- 6. one tone map + encode */
  const display = renderOutput(vec4(imgRgb, 1.0), toneMappingConstant(R.toneMapping), THREE.SRGBColorSpace);

  /* ---------------------------------------------------------- 7. display grade + lens traits */
  const gradeFn = Fn(([cIn, t, aspect]) => {
    let c = clamp(cIn, 0.0, 1.0).toVar();
    const l0 = luminance(c);

    // split-tone: cool violet lift in shadows, warm gold in highlights
    const hi = smoothstep(0.12, 0.86, l0);
    const tint = mix(vec3(G.shadowTint[0], G.shadowTint[1], G.shadowTint[2]),
      vec3(G.highlightTint[0], G.highlightTint[1], G.highlightTint[2]), hi);
    c.assign(c.mul(mix(vec3(1.0), tint, float(G.tintStrength))));
    c.assign(c.mul(vec3(1.0 + G.warmth, 1.0, 1.0 - G.warmth)));

    // contrast around mid grey
    c.assign(clamp(c.sub(vec3(0.5)).mul(float(G.contrast)).add(vec3(0.5)), 0.0, 1.0));

    // gamut-limited saturation with a vibrance lift on muted pixels
    const mx = max(c.r, max(c.g, c.b));
    const amt = float(G.saturation).add(float(G.vibrance).mul(float(1.0).sub(mx)));
    c.assign(saturateInGamut(c, amt));

    // vignette: gentle cos^4-style falloff, ellipse follows the aspect ratio
    const p = uv().sub(0.5).mul(vec2(aspect, 1.0));
    const vig = float(1.0).sub(smoothstep(0.32, 1.08, p.length()).mul(float(G.vignette)));
    c.assign(c.mul(vig));

    // sensor grain: luminance-weighted, strongest in the shadows, re-seeded every frame
    const seed = uv().mul(vec2(1273.1, 915.7)).add(vec2(t.mul(31.7), t.mul(17.3)));
    const n = fract(sin(seed.x.add(seed.y).mul(12.9898)).mul(43758.5453)).sub(0.5);
    const gAmt = float(G.grain).mul(float(1.0).sub(luminance(c).mul(0.82)));
    c.assign(c.add(vec3(n.mul(gAmt))));

    return clamp(c, 0.0, 1.0);
  });

  let graded;
  if (G.enabled) graded = vec4(gradeFn(display.rgb, uTime, uAspect), 1.0);
  else graded = display;
  pipeline.outputNode = graded;
  pipeline.needsUpdate = true;

  /* ---------------------------------------------------------- auto-exposure meter */
  const METER_W = 64, METER_H = 36;
  const meterRT = new THREE.RenderTarget(METER_W, METER_H, {
    depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
  });
  meterRT.texture.name = 'MistFall.AutoExposureMeter';

  // meter: 4 taps per cell → exposure-scaled luminance mapped through x/(1+x) and gamma
  const meterFn = Fn(() => {
    const l0 = luminance(sceneColor.sample(uv().add(vec2(-0.22, -0.22))).rgb);
    const l1 = luminance(sceneColor.sample(uv().add(vec2(0.22, -0.22))).rgb);
    const l2 = luminance(sceneColor.sample(uv().add(vec2(-0.22, 0.22))).rgb);
    const l3 = luminance(sceneColor.sample(uv().add(vec2(0.22, 0.22))).rgb);
    const L = l0.add(l1).add(l2).add(l3).mul(0.25);
    const x = L.mul(uExpMeter);
    const d = pow(clamp(x.div(x.add(1.0)), 0.0, 1.0), 0.4545);
    return vec4(d, d, d, 1.0);
  });
  const meterMat = new THREE.NodeMaterial();
  meterMat.fragmentNode = meterFn();
  meterMat.name = 'MistFallAutoExposureMeter';
  const meterQuad = new THREE.QuadMesh(meterMat);

  const state = {
    adapt: 1,           // current multiplier on CONFIG.render.exposure
    targetAdapt: 1,
    calibrated: false,
    refDisplay: 0,      // mean display brightness of the opening view
    meanDisplay: 0,
    pending: false,
    failed: false,
    frames: 0,
  };

  async function meterTick() {
    if (state.pending || state.failed) return;
    state.pending = true;
    try {
      uExpMeter.value = renderer.toneMappingExposure;
      const prevTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(meterRT);
      meterQuad.render(renderer);
      renderer.setRenderTarget(prevTarget);
      const px = await renderer.readRenderTargetPixelsAsync(meterRT, 0, 0, METER_W, METER_H);
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += px[i];
      const mean = sum / ((px.length / 4) * 255);
      state.meanDisplay = mean;
      if (!state.calibrated) {
        state.refDisplay = mean;
        state.calibrated = true;
      }
    } catch (err) {
      state.failed = true;
      state.adapt = 1;
      state.targetAdapt = 1;
      renderer.toneMappingExposure = R.exposure;
      console.warn('[MistFall] Auto-exposure meter unavailable, keeping fixed exposure.', err?.message || err);
    } finally {
      state.pending = false;
    }
  }

  return {
    pipeline,
    passes: { aoPass, raysPass, dofPass, bloomPass },
    state,
    _meter: { rt: meterRT, quad: meterQuad, mat: meterMat },
    /** call once per frame before render() */
    update(dt, elapsed, focusDistance = null) {
      uTime.value = elapsed;
      if (typeof focusDistance === 'number' && Number.isFinite(focusDistance)) uFocus.value = focusDistance;

      if (AE.enabled && !state.failed) {
        state.frames++;
        if (state.frames % AE.interval === 0) meterTick();
        if (state.calibrated && state.meanDisplay > 0.001 && !state.pending) {
          const ratio = state.refDisplay / state.meanDisplay;
          if (Math.abs(1 - ratio) > AE.deadband) {
            state.targetAdapt = Math.min(AE.max, Math.max(AE.min, state.adapt * ratio));
          }
          const speed = state.targetAdapt > state.adapt ? AE.speedUp : AE.speedDown;
          const amount = 1 - Math.exp(-Math.max(dt, 0) * speed);
          state.adapt += (state.targetAdapt - state.adapt) * amount;
        }
      } else {
        state.targetAdapt = 1;
        state.adapt = 1;
      }
      renderer.toneMappingExposure = R.exposure * state.adapt;
    },
    render() {
      pipeline.render();
    },
    setSize(w, h) {
      uAspect.value = w / Math.max(1, h);
    },
    /** Stage 6 — fade sun shafts out as the scene turns to moonlight. */
    setNight(n) {
      const k = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
      uRays.value = GR.strength * (1 - k * 0.94);
    },
    dispose() {
      pipeline.dispose();
      meterRT.dispose();
      meterMat.dispose();
      aoPass?.dispose?.();
      raysPass?.dispose?.();
      dofPass?.dispose?.();
      bloomPass?.dispose?.();
    },
  };
}

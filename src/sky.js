/**
 * Golden-hour HDRI sky, aligned directional sun and a TSL procedural fallback.
 *
 * The HDRI is Poly Haven "Industrial Sunset (Pure Sky)" 1k (CC0).
 *
 * Lighting model (see .agents/skills/threejs-lighting-and-gi):
 *   1. One sun vector: detected from the HDRI's brightest sky cluster, rotated into
 *      world space, and shared by the DirectionalLight, its shadow camera and the
 *      procedural fallback sky.
 *   2. The visible background keeps the original HDRI (sun disc included).
 *   3. The environment probe is built from a copy where the solar disc is replaced
 *      with ring-averaged sky radiance (no unshadowed "second sun") and the lower
 *      hemisphere is replaced with warm earth bounce.
 *   4. scene.environmentIntensity is calibrated so the up-facing sky irradiance is
 *      E_sky = sunIntensity * skyToSunRatio, derived from the measured mean upper
 *      hemisphere radiance of the stripped probe.
 */
import * as THREE from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import {
  Fn, vec3, color, float, mix, clamp, pow, max, normalize, smoothstep, dot, positionWorldDirection, uniform,
} from 'three/tsl';
import { CONFIG } from './config.js';
import { createGoldenSky } from './atmosphere/skyShader.js';

const SKY = CONFIG.sky;
const HALF_PI = Math.PI * 0.5;

/** World direction sampled by an equirect texel (flipY = true: row 0 is the zenith). */
function texDirAt(x, y, W, H) {
  const lon = ((x + 0.5) / W - 0.5) * Math.PI * 2;
  const lat = (0.5 - (y + 0.5) / H) * Math.PI;
  const cl = Math.cos(lat);
  return [cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon)];
}

const lumOf = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;

/**
 * Find the brightest sky cluster in the equirect HDR.
 * @returns {{texDir:THREE.Vector3, worldDir:THREE.Vector3}|null}
 */
function findHdriSun(hdr, rotation) {
  const { width: W, height: H, data } = hdr.image;
  const toF = THREE.DataUtils.fromHalfFloat;
  const skyRows = Math.floor(H * 0.5);
  const lums = new Float32Array(W * skyRows);
  let maxLum = 0;

  for (let y = 0; y < skyRows; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const lum = lumOf(toF(data[o]), toF(data[o + 1]), toF(data[o + 2]));
      lums[y * W + x] = lum;
      if (lum > maxLum) maxLum = lum;
    }
  }
  if (!(maxLum > 0.5)) return null;

  const threshold = maxLum * 0.4;
  let sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < skyRows; y++) {
    for (let x = 0; x < W; x++) {
      const lum = lums[y * W + x];
      if (lum >= threshold) {
        const w = lum * lum;
        sx += (x + 0.5) * w; sy += (y + 0.5) * w; sw += w;
      }
    }
  }
  if (sw <= 0) return null;

  const dir = texDirAt(sx / sw - 0.5, sy / sw - 0.5, W, H);
  const texDir = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const worldDir = texDir.clone().applyEuler(rotation).normalize();
  return { texDir, worldDir };
}

/**
 * Build the environment-probe HDRI: solar disc stripped and replaced by surrounding
 * sky, lower hemisphere replaced by a warm earth tone. Returns a cloned texture plus
 * the measured mean upper-hemisphere radiance (L̄, so irradiance E = π·L̄).
 */
function prepareEnvironmentHdri(hdr, texSunDir, stripRadius) {
  const W = hdr.image.width, H = hdr.image.height;
  const src = hdr.image.data;
  const out = new Uint16Array(src.length);
  out.set(src);
  const toF = THREE.DataUtils.fromHalfFloat, toH = THREE.DataUtils.toHalfFloat;

  const sx = texSunDir.x, sy = texSunDir.y, sz = texSunDir.z;
  const ringOuter = stripRadius * 1.9;
  const cosStrip = Math.cos(stripRadius), cosRing = Math.cos(ringOuter);

  // pass 1: ring radiance around the sun
  let rSum = 0, gSum = 0, bSum = 0, rCount = 0;
  const dirs = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = texDirAt(x, y, W, H);
      const i3 = (y * W + x) * 3;
      dirs[i3] = d[0]; dirs[i3 + 1] = d[1]; dirs[i3 + 2] = d[2];
      const c = d[0] * sx + d[1] * sy + d[2] * sz;
      if (c <= cosStrip && c >= cosRing) {
        const o = (y * W + x) * 4;
        rSum += toF(src[o]); gSum += toF(src[o + 1]); bSum += toF(src[o + 2]); rCount++;
      }
    }
  }
  const ring = rCount > 0 ? [rSum / rCount, gSum / rCount, bSum / rCount] : [1, 0.8, 0.6];
  // horizon haze colour from the band just above the horizon, used for the ground blend
  const lower = SKY.envLowerColor;

  let lSum = 0, wSum = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i3 = (y * W + x) * 3;
      const dy = dirs[i3 + 1];
      const o = (y * W + x) * 4;
      const cosA = dirs[i3] * sx + dy * sy + dirs[i3 + 2] * sz;

      let r = toF(src[o]), g = toF(src[o + 1]), b = toF(src[o + 2]);

      if (cosA > cosStrip) {
        // inside the solar disc → ring-averaged sky
        r = ring[0]; g = ring[1]; b = ring[2];
      } else if (dy < 0.0) {
        // lower hemisphere: fade from the real horizon into warm earth bounce
        const t = Math.min(1, Math.max(0, -dy / 0.22));
        const st = t * t * (3 - 2 * t);
        r = r * (1 - st) + lower[0] * st;
        g = g * (1 - st) + lower[1] * st;
        b = b * (1 - st) + lower[2] * st;
      }

      out[o] = toH(r); out[o + 1] = toH(g); out[o + 2] = toH(b); out[o + 3] = toH(1);

      // upper-hemisphere radiance integrated with cos(lat)·sin(lat) weight
      if (dy > 0) {
        const lat = Math.asin(dy);
        const wgt = Math.sin(lat) * Math.cos(lat);
        lSum += lumOf(r, g, b) * wgt;
        wSum += wgt;
      }
    }
  }

  const envHdri = hdr.clone();
  envHdri.image = { ...hdr.image, data: out };
  envHdri.flipY = hdr.flipY;
  envHdri.mapping = THREE.EquirectangularReflectionMapping;
  envHdri.colorSpace = THREE.LinearSRGBColorSpace;
  envHdri.needsUpdate = true;

  return { texture: envHdri, meanRadiance: wSum > 0 ? lSum / wSum : 1 };
}

function createSunLight(scene, sunDir, intensity) {
  const s = SKY.sunShadow;
  const target = new THREE.Object3D();
  target.position.set(0, 7.0, -4.0);
  scene.add(target);

  const light = new THREE.DirectionalLight(SKY.sunColor, intensity);
  light.position.copy(sunDir).multiplyScalar(90).add(target.position);
  light.target = target;
  light.castShadow = true;

  light.shadow.mapSize.set(s.mapSize, s.mapSize);
  const cam = light.shadow.camera;
  cam.left = -s.cameraSize;
  cam.right = s.cameraSize;
  cam.top = s.cameraSize;
  cam.bottom = -s.cameraSize;
  cam.near = s.near;
  cam.far = s.far;
  cam.updateProjectionMatrix();
  light.shadow.bias = s.bias;
  light.shadow.normalBias = s.normalBias;
  light.shadow.radius = s.radius;

  scene.add(light);
  return light;
}

/**
 * Stage 5 — the visible sky is the TSL golden-hour model (drifting clouds, warm
 * horizon, Belt of Venus, sun disc). The HDRI probe above only lights the scene.
 * Returns a small handle so the render loop can advance the cloud drift.
 */
function installGoldenSky(scene, sunDir) {
  const time = uniform(0);
  const night = uniform(0);
  const golden = createGoldenSky({ sunDir, time, night });
  scene.background = null;
  scene.backgroundRotation.set(0, 0, 0);
  scene.backgroundIntensity = 1.0;
  scene.backgroundNode = golden.radiance(normalize(positionWorldDirection));
  return {
    radiance: golden.radiance,
    update(elapsed) { time.value = elapsed; },
    /** 0 = golden hour … 1 = moonlit night (Stage 6 day–night slider). */
    setNight(v) { night.value = v; },
  };
}

/**
 * Tiny equirectangular HDR used for water reflections when the HDRI file is
 * unavailable: matches the procedural sky gradient so the fallback stays coherent.
 */
function makeFallbackEnvTexture() {
  const W = 64, H = 32;
  const data = new Uint16Array(W * H * 4);
  const toH = THREE.DataUtils.toHalfFloat;
  const f = SKY.fallback;
  const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const zenith = lin(f.zenithColor), horizon = lin(f.horizonColor), ground = lin(f.groundColor);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI;
    const dy = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      let c;
      if (dy >= 0) {
        const t = Math.pow(dy, 0.55);
        c = [0, 1, 2].map((i) => horizon[i] * (1 - t) + zenith[i] * t);
      } else {
        c = [0, 1, 2].map((i) => horizon[i] * 0.6 + ground[i] * 0.4);
      }
      const o = (y * W + x) * 4;
      data[o] = toH(c[0]); data[o + 1] = toH(c[1]); data[o + 2] = toH(c[2]); data[o + 3] = toH(1);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * @returns {Promise<{source:'hdri'|'procedural', sunDir:THREE.Vector3, sunLight:THREE.DirectionalLight,
 *   environmentIntensity:number, skyIrradiance:number, envTexture:THREE.Texture}>}
 * `envTexture` is the raw equirect sky (the visible backdrop) used for water reflections.
 */
export async function setupSky(scene, renderer, onStatus = () => {}) {
  const euler = new THREE.Euler(SKY.rotation[0], SKY.rotation[1], SKY.rotation[2], 'XYZ');
  let hdr = null;

  try {
    onStatus('Loading golden-hour sky');
    const loader = new HDRLoader();
    hdr = await loader.loadAsync(SKY.hdriUrl);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    hdr.colorSpace = THREE.LinearSRGBColorSpace;
  } catch (err) {
    console.warn('[MistFall] HDRI unavailable, using procedural sky fallback.', err?.message || err);
    hdr = null;
  }

  if (hdr) {
    onStatus('Aligning the golden-hour sun');
    const found = findHdriSun(hdr, euler);
    const sunDir = found ? found.worldDir : new THREE.Vector3().fromArray(SKY.fallback.sunDirection).normalize();
    const texSunDir = found ? found.texDir : sunDir.clone().applyEuler(euler.clone().invert()).normalize();

    // Visible backdrop: relaxing golden-hour sky aligned to the HDRI sun; the HDRI
    // itself is kept only as the (sun-stripped, calibrated) environment probe.
    const golden = installGoldenSky(scene, sunDir);

    onStatus('Prefiltering sky lighting');
    const probe = prepareEnvironmentHdri(hdr, texSunDir, SKY.stripSunRadius);
    let envMap = probe.texture;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromEquirectangular(probe.texture);
      envMap = envRT.texture;
      pmrem.dispose();
    } catch (err) {
      console.warn('[MistFall] PMREM generation failed, keeping the stripped HDRI as environment.', err?.message || err);
    }
    scene.environment = envMap;
    scene.environmentRotation.copy(euler);
    // Calibrated fill: up-facing sky irradiance E_sky = π·L̄·envIntensity
    const targetE = SKY.sunIntensity * SKY.skyToSunRatio;
    const envIntensity = targetE / Math.max(Math.PI * probe.meanRadiance, 1e-4);
    scene.environmentIntensity = envIntensity;

    const sunLight = createSunLight(scene, sunDir, SKY.sunIntensity);
    return {
      source: 'hdri', skyKind: 'golden', sunDir, sunLight, environmentIntensity: envIntensity,
      skyIrradiance: targetE, envTexture: hdr, radiance: golden.radiance, update: golden.update, setNight: golden.setNight,
    };
  }

  // Procedural fallback: same golden-hour sky model, hemisphere fill instead of HDRI probe.
  const sunDir = new THREE.Vector3().fromArray(SKY.fallback.sunDirection).normalize();
  const golden = installGoldenSky(scene, sunDir);
  scene.environment = null;
  scene.environmentIntensity = 1.0;

  const targetE = SKY.sunIntensity * SKY.skyToSunRatio * 1.15;
  const hemi = new THREE.HemisphereLight(0x9db8dd, 0x5a4836, targetE);
  scene.add(hemi);
  const sunLight = createSunLight(scene, sunDir, SKY.sunIntensity * 0.92);
  return {
    source: 'procedural', skyKind: 'golden', sunDir, sunLight, environmentIntensity: 1.0,
    skyIrradiance: targetE, envTexture: makeFallbackEnvTexture(), radiance: golden.radiance, update: golden.update, setNight: golden.setNight,
  };
}

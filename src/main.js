/**
 * MistFall — boot: WebGPU check, renderer, sky, terrain, water, vegetation,
 * weather/particles, creatures and the post pipeline, then the render loop.
 * Completed stages: 1 terrain/camera/sky · 2 water · 3 vegetation/wind · 4 particles/creatures ·
 * 5 golden-hour sky, rainbow, god rays, GTAO, DOF, bloom, auto exposure and grading ·
 * 6 procedural Web Audio, day–night slider, viewpoint presets, auto-tour, photo mode and settings UI.
 */
import './style.css';
import * as THREE from 'three/webgpu';
import { CONFIG } from './config.js';
import { setupSky } from './sky.js';
import { createCameraRig } from './camera.js';
import { bakeRockTextures } from './terrain/textures.js';
import { createRockMaterial } from './terrain/material.js';
import { createTerrainMesh, createHeroCliffMesh } from './terrain/terrain.js';
import { createBoulders } from './terrain/boulders.js';
import { createWater } from './water/water.js';
import { createVegetation } from './vegetation/vegetation.js';
import { createWeather } from './particles/weather.js';
import { createParticles } from './particles/particles.js';
import { createCreatures } from './creatures/creatures.js';
import { bakeFallLeafTexture } from './particles/textures.js';
import { createPostPipeline } from './post/pipeline.js';
import { createRainbow } from './atmosphere/rainbow.js';
import { createDayNight } from './atmosphere/dayNight.js';
import { createSoundscape } from './audio/soundscape.js';
import { createCameraDirector } from './ui/cameraDirector.js';
import { createInterface } from './ui/interface.js';
import { streamCenter } from './terrain/layout.js';
import { setFoliageNight } from './vegetation/nightLight.js';
import { createFilmFallback } from './filmFallback.js';

const $ = (id) => document.getElementById(id);
const loadingEl = $('loading');
const loadingStatus = $('loading-status');
const fatalEl = $('fatal');
const fpsEl = $('fps');
const statsInfoEl = $('stats-info');

// URL switches, read once before anything boots. `?capture=1` always wins over `?film=1`.
const urlParams = new URLSearchParams(window.location.search);
const captureMode = urlParams.get('capture') === '1';
const forceFilm = urlParams.get('film') === '1' && !captureMode;
const fallbackOff = urlParams.get('fallback') === '0';
const fpsMinParam = parseFloat(urlParams.get('fpsmin'));

let filmHooks = null;
const film = createFilmFallback({
  ...CONFIG.fallback,
  auto: !fallbackOff,
  minFps: Number.isFinite(fpsMinParam) && fpsMinParam >= 0 ? fpsMinParam : CONFIG.fallback.minFps,
  onShow: (kind, fps) => filmHooks?.show?.(kind, fps),
  onResume: () => filmHooks?.resume?.(),
});
// Available from the very first paint, including on the fatal card and the `?film=1` fast path.
window.__mistfall = { ...(window.__mistfall || {}), film };

function setStatus(text) {
  if (loadingStatus) loadingStatus.textContent = text;
}

function showFatal(title, detail) {
  if (loadingEl) loadingEl.hidden = true;
  if (fatalEl) {
    $('fatal-title').textContent = title;
    $('fatal-detail').textContent = detail;
    fatalEl.hidden = false;
  }
  document.body.classList.add('has-fatal');
}

// Devices without WebGPU can still watch the making-of film from the fatal card.
$('fatal-film')?.addEventListener('click', () => {
  if (fatalEl) fatalEl.hidden = true;
  document.body.classList.remove('has-fatal');
  film.show({ kind: 'fatal', canRetry: false });
});

function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

async function checkWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return {
      ok: false,
      title: 'WebGPU is required',
      detail: 'MistFall renders exclusively with Three.js WebGPURenderer and TSL. Open it in a current desktop Chrome or Edge with hardware acceleration enabled. Firefox and Safari need a WebGPU-enabled build.',
    };
  }
  // Some setups (headless Linux, virtualised GPUs, recent NVIDIA drivers) return null for one
  // power preference while offering a perfectly good adapter for another — try the options in turn.
  const prefs = [{ powerPreference: 'high-performance' }, undefined, { powerPreference: 'low-power' }];
  let lastErr = null;
  for (const options of prefs) {
    try {
      const adapter = await navigator.gpu.requestAdapter(options);
      if (adapter) return { ok: true, adapter };
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) {
    return {
      ok: false,
      title: 'WebGPU initialisation failed',
      detail: `The browser rejected the WebGPU adapter request: ${lastErr?.message || lastErr}`,
    };
  }
  return {
    ok: false,
    title: 'No compatible GPU adapter',
    detail: 'Your browser exposes WebGPU, but it could not acquire a GPU adapter. Enable hardware acceleration, update your graphics drivers, or try another browser. On Linux you may need to launch Chrome with WebGPU enabled (and lift Dawn\'s adapter blocklist with --enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist on NVIDIA driver 570+).',
  };
}

function toneMappingConstant(name) {
  switch (name) {
    case 'AgX': return THREE.AgXToneMapping;
    case 'Neutral': return THREE.NeutralToneMapping;
    case 'Reinhard': return THREE.ReinhardToneMapping;
    default: return THREE.ACESFilmicToneMapping;
  }
}

async function boot() {
  // `?film=1`: open the making-of film straight away — no WebGPU probe, no valley to build.
  if (forceFilm) {
    if (loadingEl) loadingEl.hidden = true;
    window.__mistfall = { ...(window.__mistfall || {}), film };
    film.play();
    return;
  }

  const gpu = await checkWebGPU();
  if (!gpu.ok) {
    showFatal(gpu.title, gpu.detail);
    return;
  }

  setStatus('Starting WebGPU renderer');
  const renderCfg = CONFIG.render;
  let renderer;
  try {
    renderer = new THREE.WebGPURenderer({
      antialias: renderCfg.antialias,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, renderCfg.pixelRatioCap));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = toneMappingConstant(renderCfg.toneMapping);
    renderer.toneMappingExposure = renderCfg.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    await renderer.init();
  } catch (err) {
    showFatal('WebGPU could not start', `The WebGPU device or renderer failed to initialise: ${err?.message || err}`);
    return;
  }

  if (renderer.backend && renderer.backend.isWebGPUBackend === false) {
    showFatal('WebGPU backend unavailable', 'Three.js fell back to WebGL2, which this project does not support. Enable WebGPU and hardware acceleration in your browser, then reload.');
    renderer.dispose();
    return;
  }

  const stage = $('stage');
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'MistFall — a procedural waterfall valley at golden hour');
  stage.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.name = 'MistFall';
  scene.fog = new THREE.FogExp2(CONFIG.atmosphere.fogColor, CONFIG.atmosphere.fogDensity);

  const cameraRig = createCameraRig(canvas);
  const { camera, controls } = cameraRig;

  // Optional URL pre-sets: `?rain=0.8` (0 dry … 1 steady rain) and `?night=0.6` (0 golden hour … 1 night)
  const rainParam = parseFloat(urlParams.get('rain'));
  if (Number.isFinite(rainParam)) CONFIG.weather.rain = Math.min(1, Math.max(0, rainParam));
  const weather = createWeather();

  setStatus('Aligning the golden-hour sky');
  await nextPaint();
  const sky = await setupSky(scene, renderer, setStatus);

  // Stage 6 — day–night state: blends the sky toward moonlight, dims the sun, cools the fog
  // (onChange fires on every applied step; the hooks are attached once the rainbow exists)
  let nightHooks = null;
  const dayNight = createDayNight({
    scene,
    sky,
    sunLight: sky.sunLight,
    onChange: (n) => nightHooks?.(n),
  });
  const nightParam = parseFloat(urlParams.get('night'));
  if (Number.isFinite(nightParam)) dayNight.snap(Math.min(1, Math.max(0, nightParam)));

  setStatus('Baking rock textures');
  await nextPaint();
  const maps = bakeRockTextures(CONFIG.rock.textureSize, CONFIG.seed % 1000);

  setStatus('Sculpting the valley');
  await nextPaint();
  const rockMaterial = createRockMaterial(maps, weather);
  const terrain = createTerrainMesh(rockMaterial);
  const cliff = createHeroCliffMesh(rockMaterial);
  const boulders = createBoulders(rockMaterial);
  scene.add(terrain, cliff, boulders.group);

  setStatus('Filling the pond and waterfall');
  await nextPaint();
  const water = createWater({ scene, renderer, sky, envTexture: sky.envTexture, weather });

  setStatus('Growing the valley forest');
  await nextPaint();
  const vegetation = createVegetation({ scene, sky });

  setStatus('Waking the valley — petals, spray and wildlife');
  await nextPaint();
  const particles = createParticles({
    wind: vegetation.wind,
    petalsTex: vegetation.textures.petalTex,
    leafTex: bakeFallLeafTexture((CONFIG.seed % 1000) + 29),
    impact: water.waterfall.impact,
    weather,
  });
  const creatures = createCreatures({ sites: vegetation.sites });
  scene.add(particles.group, creatures.group);

  // Stage 5 — spectral bow in the waterfall spray (visible when the sun is behind the viewer)
  const rainbow = CONFIG.atmosphere.rainbow.enabled ? createRainbow({ sunDir: sky.sunDir }) : null;
  if (rainbow) scene.add(rainbow.group);
  nightHooks = (n) => {
    setFoliageNight(n);
    rainbow?.setNight?.(n);
  };
  nightHooks(dayNight.value);

  // Stage 5 — HDR post pipeline: GTAO (indirect only), sun god rays, DOF, bloom,
  // auto exposure, one ACES tone map, display grade. Falls back to direct rendering.
  let post = null;
  if (CONFIG.post.enabled) {
    setStatus('Wiring the post pipeline');
    await nextPaint();
    try {
      post = createPostPipeline({ renderer, scene, camera, sunLight: sky.sunLight });
      post.setSize(window.innerWidth, window.innerHeight);
      post.setNight(dayNight.value);
    } catch (err) {
      console.warn('[MistFall] Post pipeline unavailable, using the direct render path.', err?.message || err);
      post = null;
    }
  }

  // surface validity + a few numbers for the Stage 1 stats pill
  const nativeSize = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rendererLabel = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'GPU';
  const bufferSize = new THREE.Vector2();

  // ---------------------------------------------------------------- render resolution
  // The canvas always fills the window in CSS pixels; lowering the scale shrinks only
  // the drawing buffer (and with it the GPU cost), while the HUD stays crisp.
  const resSelect = $('res-select');
  const RES_STORAGE_KEY = 'mistfall.renderScale';
  const resolutionOptions = Array.isArray(renderCfg.resolutionOptions) && renderCfg.resolutionOptions.length
    ? renderCfg.resolutionOptions
    : [1];
  const basePixelRatio = () => Math.min(window.devicePixelRatio || 1, renderCfg.pixelRatioCap);

  const updateStatsLabel = () => {
    renderer.getDrawingBufferSize(bufferSize);
    const w = Math.round(bufferSize.x);
    const h = Math.round(bufferSize.y);
    statsInfoEl.textContent = `${rendererLabel} · ${w}×${h} · golden sky${post ? ' + post' : ''}`;
    if (resSelect) {
      const compact = window.innerWidth <= 720; // narrow HUD: percentages only, sizes stay in the tooltip
      for (const opt of resSelect.options) {
        const s = parseFloat(opt.value);
        opt.textContent = compact
          ? `${Math.round(s * 100)}%`
          : `${Math.round(s * 100)}% · ${Math.max(1, Math.floor(window.innerWidth * basePixelRatio() * s))}×${Math.max(1, Math.floor(window.innerHeight * basePixelRatio() * s))}`;
      }
      resSelect.title = `Render resolution — ${w}×${h} internal buffer. Lower it for a higher frame rate; the interface stays sharp.`;
    }
  };

  function applyResolution(scale, persist = true) {
    const s = Math.min(1, Math.max(0.25, Number.isFinite(scale) ? scale : 1));
    renderCfg.resolutionScale = s;
    renderer.setPixelRatio(basePixelRatio() * s);
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    cameraRig.resize(w, h);
    if (post) post.setSize(w, h);
    updateStatsLabel();
    if (persist) {
      try { window.localStorage.setItem(RES_STORAGE_KEY, String(s)); } catch { /* private mode — keep it session-only */ }
    }
  }

  /** Stage 6 — rebuild the post chain after an effect toggle (AO, god rays, DOF, bloom, grade). */
  function rebuildPost() {
    if (post) {
      try { post.dispose(); } catch { /* already gone */ }
      post = null;
    }
    if (CONFIG.post.enabled) {
      try {
        post = createPostPipeline({ renderer, scene, camera, sunLight: sky.sunLight });
        post.setSize(window.innerWidth, window.innerHeight);
        post.setNight(dayNight.value);
      } catch (err) {
        console.warn('[MistFall] Post pipeline could not be rebuilt, using the direct render path.', err?.message || err);
        post = null;
      }
    }
    if (window.__mistfall) window.__mistfall.post = post;
    updateStatsLabel();
    return post;
  }

  function initResolutionControl() {
    let initial = renderCfg.resolutionScale ?? 1;
    try {
      const stored = parseFloat(window.localStorage.getItem(RES_STORAGE_KEY));
      if (Number.isFinite(stored) && stored >= 0.25 && stored <= 1) initial = stored;
    } catch { /* storage unavailable — use the configured default */ }
    initial = Math.min(1, Math.max(0.25, Number.isFinite(initial) ? initial : 1));

    if (resSelect) {
      const scales = [...new Set([...resolutionOptions, initial].map((v) => Math.min(1, Math.max(0.25, v))))]
        .sort((a, b) => b - a);
      resSelect.replaceChildren(...scales.map((s) => {
        const opt = document.createElement('option');
        opt.value = String(s);
        opt.textContent = `${Math.round(s * 100)}%`;
        return opt;
      }));
      resSelect.value = String(initial);
      resSelect.addEventListener('change', () => {
        const s = parseFloat(resSelect.value);
        if (Number.isFinite(s)) applyResolution(s);
      });
    }
    applyResolution(initial, false);
  }
  initResolutionControl();

  if (CONFIG.debug.logRenderer) {
    const vs = vegetation.stats;
    const speciesStr = Object.entries(vs.trees.bySpecies).map(([k, n]) => `${k} ${n}`).join(', ');
    console.info(`[MistFall] Stage 3 ready — ${rendererLabel}, ${nativeSize.x}×${nativeSize.y}, sky ${sky.source}, ${vs.trees.trees} trees (${speciesStr}) with ${vs.trees.woodTris} bark + ${vs.trees.leafTris} leaf tris, grass ${vs.ground.grass.count} clumps, flowers ${vs.ground.flowers.count}, reeds ${vs.ground.reeds.count}, ferns ${vs.ground.ferns.count}, lily pads ${vs.ground.lilies.pads} + ${vs.ground.lilies.blooms} blooms, vines ${vs.vines.strands} strands (${vs.vines.stemTris + vs.vines.leafTris} tris).`);
    const ps = particles.stats, cs = creatures.stats;
    console.info(`[MistFall] Stage 4 ready — petals ${ps.petals}, leaves ${ps.leaves}, pollen ${ps.pollen}, fireflies ${ps.fireflies}, spray ${ps.spray.droplets} droplets + ${ps.spray.mist} mist wisps, rain ${ps.rain.streaks} streaks + ${ps.rain.splashes} splashes (target ${weather.target}); koi ${cs.fish}, butterflies ${cs.butterflies} in ${cs.species} species, dragonflies ${cs.dragonflies}, birds ${cs.birds}.`);
    const po = CONFIG.post, at = CONFIG.atmosphere;
    const parts = [
      `visible sky: golden-hour TSL (drifting clouds, Belt of Venus, sun disc) with ${sky.source === 'hdri' ? 'HDRI-calibrated lighting' : 'procedural fill lighting'}`,
      po.enabled && post
        ? `post: ${po.ao.enabled ? `GTAO r${po.ao.radius} ×${po.ao.samples}` : 'no AO'}, ${at.godrays.enabled ? 'god rays' : 'no god rays'}, ${po.dof.enabled ? 'DOF' : 'no DOF'}, bloom ${po.bloom.strength}/${po.bloom.threshold}, ${CONFIG.render.toneMapping} exposure ${CONFIG.render.exposure}, auto exposure ${po.autoExposure.enabled ? `${po.autoExposure.min}–${po.autoExposure.max}×` : 'off'}, display grade`
        : 'post pipeline disabled (direct render)',
      `fog ${at.fogDensity}, rainbow ${at.rainbow.enabled ? 'on' : 'off'}`,
    ];
    console.info(`[MistFall] Stage 5 ready — ${parts.join('; ')}.`);
  }

  // ---------------------------------------------------------------- Stage 6: director, sound, interface
  let ui = null;
  const director = createCameraDirector({
    cameraRig,
    onChange: (index, info) => ui?.syncDirector(index, info),
    onTourChange: (on) => ui?.syncTour(on),
  });
  if (CONFIG.camera.presets?.length) director.goTo(0, { duration: 0.0001 }); // settle on the opening view

  const soundscape = createSoundscape({
    camera,
    weather,
    wind: vegetation.wind,
    waterfallImpact: [water.waterfall.impact[0], 0.2, water.waterfall.impact[1]], // waterfall.impact is [x, z]
    pondCenter: [CONFIG.world.pond.centerX, 0.15, CONFIG.world.pond.centerZ],
    streamPoint: [streamCenter(12.0), 0.1, 12.0],
  });

  let worldTime = 0;
  const pad2 = (n) => String(n).padStart(2, '0');
  function photoName() {
    const d = new Date();
    return `mistfall-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}.png`;
  }

  /** Photo mode — render the current frame and hand the PNG to the browser as a download. */
  function savePhoto() {
    return new Promise((resolve, reject) => {
      try {
        if (post) {
          post.update(0, worldTime, camera.position.distanceTo(controls.target));
          post.render();
        } else {
          renderer.render(scene, camera);
        }
      } catch (err) { reject(err); return; }
      const name = photoName();
      const download = (href, revoke) => {
        const a = document.createElement('a');
        a.href = href;
        a.download = name;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revoke) setTimeout(() => URL.revokeObjectURL(href), 5000);
        resolve(name);
      };
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => {
          if (!blob) { reject(new Error('Canvas returned no image data')); return; }
          download(URL.createObjectURL(blob), true);
        }, 'image/png');
      } else {
        download(canvas.toDataURL('image/png'), false);
      }
    });
  }

  const effectItems = [
    { id: 'ao', label: 'Ambient occlusion', sub: 'GTAO', get: () => !!CONFIG.post.ao.enabled, set: (on) => { CONFIG.post.ao.enabled = on; rebuildPost(); } },
    { id: 'godrays', label: 'God rays', sub: 'sun shafts', get: () => !!CONFIG.atmosphere.godrays.enabled, set: (on) => { CONFIG.atmosphere.godrays.enabled = on; rebuildPost(); } },
    { id: 'dof', label: 'Depth of field', get: () => !!CONFIG.post.dof.enabled, set: (on) => { CONFIG.post.dof.enabled = on; rebuildPost(); } },
    { id: 'bloom', label: 'Bloom', get: () => !!CONFIG.post.bloom.enabled, set: (on) => { CONFIG.post.bloom.enabled = on; rebuildPost(); } },
    { id: 'grade', label: 'Film grade', sub: 'tone & grain', get: () => !!CONFIG.post.grade.enabled, set: (on) => { CONFIG.post.grade.enabled = on; rebuildPost(); } },
    { id: 'autoexp', label: 'Auto exposure', get: () => !!CONFIG.post.autoExposure.enabled, set: (on) => { CONFIG.post.autoExposure.enabled = on; } },
  ];

  ui = createInterface({ soundscape, weather, dayNight, director, effects: effectItems, savePhoto });

  if (CONFIG.debug.logRenderer) {
    console.info(`[MistFall] Stage 6 ready — ${director.presets.length} viewpoints + auto-tour, day–night slider (${CONFIG.sky.night.transition}s ease), procedural Web Audio (waterfall, brook, leaf wind, birdsong, rain, pond), photo mode, hide-UI; keys 1–6 views · T tour · P photo · M mute · H hide · R rain · Esc back.`);
  }

  window.addEventListener('resize', () => {
    applyResolution(renderCfg.resolutionScale, false);
  });

  // Expose a small debug surface for profiling in the console.
  window.__mistfall = { renderer, scene, camera, controls, config: CONFIG, sky, water, vegetation, weather, particles, creatures, rainbow, post, dayNight, director, soundscape, interface: ui, film };

  /** One simulation step (all Stage 1–6 systems, no drawing). Shared with capture mode. */
  function advance(dt) {
    worldTime += dt;
    // Stage 6: the director flies between presets / drifts during the tour; OrbitControls
    // only updates when the director is not holding the camera.
    const directed = director.update(dt);
    if (!directed) cameraRig.update(dt);
    dayNight.update(dt);
    post?.setNight?.(dayNight.value);
    sky.update?.(worldTime);
    rainbow?.update(worldTime, camera);
    weather.update(dt);
    water.update(dt, worldTime);
    vegetation.update(worldTime);
    particles.update(worldTime);
    creatures.update(worldTime, dt);
    soundscape.update(dt, worldTime);
  }

  /** Draw the current state (post pipeline when present, direct render otherwise). */
  function renderWorld(dt = 0) {
    if (post) {
      post.update(dt, worldTime, camera.position.distanceTo(controls.target));
      post.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  // Making-of capture mode (`?capture=1`): no interface, no real-time loop — the page
  // exposes window.__mistfall.capture and waits for a driver (making-of/capture/collect.mjs).
  if (captureMode) {
    document.body.classList.add('capture-mode');
    if (loadingEl) loadingEl.hidden = true;
    const { createCapture } = await import('./capture.js');
    window.__mistfall.capture = createCapture({
      canvas, camera, controls, cameraRig, director, dayNight, weather, rainbow, soundscape,
      advance, renderWorld, getPost: () => post,
      setWorldTime: (t) => { worldTime = t; }, getWorldTime: () => worldTime,
    });
    return; // the driver steps the world; the real-time loop never starts
  }

  let last = performance.now();
  let firstFrame = 0;
  let fpsFrames = 0;
  let fpsSince = last;

  // Low-FPS fallback: when the film opens, pause the loop and the soundscape (without touching
  // the stored mute/volume settings); "Try MistFall anyway" resumes the valley for this page load.
  filmHooks = {
    show(kind, fps) {
      renderer.setAnimationLoop(null);
      hideLoading();
      soundscape.pause();
      if (kind === 'slow') {
        console.warn(`[MistFall] Rendering at ${fps.toFixed(1)} fps, below the ${film.threshold} fps minimum — paused the valley and opened the making-of film. Add ?fallback=0 to disable this fallback.`);
      }
    },
    resume() {
      last = performance.now();
      fpsSince = last;
      fpsFrames = 0;
      firstFrame = 2;
      hideLoading();
      soundscape.resume();
      renderer.setAnimationLoop(animate);
    },
  };

  const loading = loadingEl;
  function hideLoading() {
    if (!loading || loading.hidden) return;
    loading.classList.add('is-done');
    setTimeout(() => { loading.hidden = true; }, 650);
  }

  function animate(now) {
    if (film.open) return;
    const dt = Math.min(Math.max((now - last) / 1000, 0.0001), 0.05);
    last = now;
    advance(dt);
    renderWorld(dt);

    firstFrame++;
    if (firstFrame === 2) hideLoading();

    fpsFrames++;
    const elapsed = now - fpsSince;
    if (elapsed >= 500) {
      const fps = (fpsFrames * 1000) / elapsed;
      fpsEl.textContent = String(Math.round(fps));
      fpsFrames = 0;
      fpsSince = now;
    }

    // Watchdog: stops the loop itself (via the show hook) when the average drops below the limit.
    film.tick(now);
  }

  setStatus('Compiling shaders');
  await nextPaint();
  renderer.setAnimationLoop(animate);
  last = performance.now();
  fpsSince = last;
  film.arm(last);

  // If pipeline compilation takes longer than expected the overlay keeps the user informed.
  setTimeout(() => { if (firstFrame === 0) setStatus('Still compiling pipelines — dense rock shaders take a moment on first load'); }, 5000);
}

boot().catch((err) => {
  console.error('[MistFall] Startup failed:', err);
  showFatal('MistFall failed to start', err?.message || String(err));
});

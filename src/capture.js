/**
 * Making-of capture mode — enabled only when the page is opened with `?capture=1`.
 *
 * The normal app never imports this module. In capture mode the render loop is paused,
 * the interface is hidden, and the whole world is stepped by a fixed 1/fps so the same
 * timeline produces the same frames on any machine:
 *
 *   - `renderFrame(i)` applies the timeline beats due at frame i, advances one step,
 *     renders, and (when a name is given) POSTs the canvas PNG to `../__save?name=…`.
 *   - `renderSoundscape()` replays the same timeline on a virtual audio clock into an
 *     OfflineAudioContext and POSTs `soundscape.wav` (stereo, 48 kHz, 16-bit PCM), so the
 *     ambient track follows the camera, weather and rain exactly.
 *   - `probeStats()` reports the luminance spread of the last rendered frame (blank check).
 *
 * The 60 s footage timeline lives in `BEATS` below; the Remotion editor only needs the
 * rendered clip + soundscape.
 */
import { CONFIG } from './config.js';

export const FOOTAGE_DURATION = 60;

/** Preset indices match CONFIG.camera.presets: 0 golden · 1 lakeside · 2 plunge · 3 pond · 4 overlook · 5 meadow. */
const BEATS = [
  { t: 0.0, kind: 'snap', preset: 0 },                              // opening — golden hour hero
  { t: 6.5, kind: 'fly', preset: 1, duration: 2.4 },                // lakeside rocks
  { t: 15.0, kind: 'fly', preset: 2, duration: 2.6 },               // the plunge
  { t: 19.6, kind: 'rainbow', on: false },                          // rainbow off
  { t: 22.0, kind: 'rainbow', on: true },                           // rainbow back on
  { t: 24.0, kind: 'fly', preset: 3, duration: 2.4 },               // lily pond
  { t: 27.5, kind: 'rain', value: 1 },                              // rain arrives
  { t: 32.0, kind: 'fly', preset: 5, duration: 2.8 },               // meadow in the rain
  { t: 36.2, kind: 'rain', value: 0 },                              // rain passes
  { t: 40.0, kind: 'fly', preset: 4, duration: 3.0 },               // valley overlook
  { t: 43.0, kind: 'night', value: 0.38 },                          // dusk
  { t: 46.6, kind: 'night', value: 0.7 },                           // blue hour
  { t: 50.0, kind: 'night', value: 1.0 },                           // moonlit night
  { t: 53.5, kind: 'fly', preset: 0, duration: 3.0 },               // closing hero, night
];

const DRIFT_RATE = 0.011; // rad/s — slow orbit around the target while holding a view
const SETTLE_FRAMES = 45; // simulated + rendered before frame 0 so water/weather/auto-exposure settle

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function encodeWav16(buffer) {
  const ch = buffer.numberOfChannels;
  const len = buffer.length;
  const rate = buffer.sampleRate;
  const bytes = 44 + len * ch * 2;
  const out = new ArrayBuffer(bytes);
  const dv = new DataView(out);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, bytes - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, len * ch * 2, true);
  const chans = [];
  for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      dv.setInt16(o, Math.round(s * 32767), true);
      o += 2;
    }
  }
  return out;
}

export function createCapture(deps) {
  const {
    canvas, camera, controls, cameraRig, director, dayNight, weather, rainbow, soundscape,
    advance, renderWorld, getPost, setWorldTime, getWorldTime,
  } = deps;

  let fps = 30;
  let beatIndex = 0;
  let audioOnly = false;
  let lastStats = null;

  function applyBeat(b) {
    if (b.kind === 'snap' || b.kind === 'fly') {
      director.goTo(b.preset, { duration: b.kind === 'snap' ? 0.0001 : b.duration });
      if (b.kind === 'snap') director.update(1); // land immediately
    } else if (b.kind === 'rain') {
      weather.setRain(b.value);
    } else if (b.kind === 'night') {
      dayNight.set(b.value);
    } else if (b.kind === 'rainbow' && !audioOnly && rainbow?.group) {
      rainbow.group.visible = b.on;
    }
  }

  function applyBeats(t) {
    while (beatIndex < BEATS.length && BEATS[beatIndex].t <= t + 1e-6) {
      applyBeat(BEATS[beatIndex]);
      beatIndex++;
    }
  }

  function drift(dt) {
    if (director.flying) return;
    const a = DRIFT_RATE * dt;
    const ox = camera.position.x - controls.target.x;
    const oz = camera.position.z - controls.target.z;
    const ca = Math.cos(a), sa = Math.sin(a);
    camera.position.x = controls.target.x + ox * ca + oz * sa;
    camera.position.z = controls.target.z - ox * sa + oz * ca;
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }

  /** Reset the world to the opening state and (for video) settle it for a moment. */
  function resetAndSettle(render) {
    beatIndex = 0;
    applyBeat({ kind: 'snap', preset: 0 });
    dayNight.snap(0);
    weather.setRain(0);
    if (rainbow?.group) rainbow.group.visible = true;
    setWorldTime(0);
    const dt = 1 / fps;
    for (let i = 0; i < SETTLE_FRAMES; i++) {
      advance(dt);
      if (render) renderWorld(dt);
    }
    beatIndex = 0; // any beat at t = 0 is applied again by the first real frame
  }

  function init(useFps) {
    fps = Math.min(120, Math.max(1, Number(useFps) || 30));
    audioOnly = false;
    resetAndSettle(true);
    return { fps, frames: Math.round(FOOTAGE_DURATION * fps), duration: FOOTAGE_DURATION };
  }

  async function post(name, blob) {
    const res = await fetch(`../__save?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
    if (!res.ok) throw new Error(`save ${name} failed: HTTP ${res.status}`);
    return res.json();
  }

  /** Render frame `i` (0-based) and save it as `frames/000001.png` when `name` is provided. */
  async function renderFrame(i, name) {
    const t0 = performance.now();
    const dt = 1 / fps;
    const t = i * dt;
    applyBeats(t);
    drift(dt);
    advance(dt);
    renderWorld(dt);
    lastStats = null;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('canvas.toBlob returned no data');
    if (name) await post(name, blob);
    return { i, t: +t.toFixed(3), bytes: blob.size, ms: Math.round(performance.now() - t0), worldTime: +getWorldTime().toFixed(2) };
  }

  /** Apply the timeline and advance one simulation step without rendering (path checks / audio pass). */
  function advanceOnly(i) {
    const dt = 1 / fps;
    const t = i * dt;
    applyBeats(t);
    drift(dt);
    advance(dt);
    return { i, t: +t.toFixed(3) };
  }

  /** Luminance spread of the current canvas (0 = flat frame, > ~20 = real picture). */
  async function probeStats() {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const bmp = await createImageBitmap(blob);
    const w = 48, h = 27;
    const oc = new OffscreenCanvas(w, h);
    const g = oc.getContext('2d');
    g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let sum = 0, sum2 = 0, n = w * h;
    const rgb = [];
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      rgb.push([d[i], d[i + 1], d[i + 2]]);
      sum += l; sum2 += l * l;
    }
    const mean = sum / n;
    const variance = Math.max(0, sum2 / n - mean * mean);
    return { bytes: blob.size, mean: +mean.toFixed(1), std: +Math.sqrt(variance).toFixed(1), topLeft: rgb[0], center: rgb[(13 * w) + 24], bottomRight: rgb[n - 1] };
  }

  /** Replay the footage timeline into an OfflineAudioContext and save `soundscape.wav`. */
  async function renderSoundscape({ save = true } = {}) {
    const dt = 1 / fps;
    audioOnly = true;
    resetAndSettle(false);
    const ok = soundscape.beginOffline?.({ sampleRate: 48000, duration: FOOTAGE_DURATION });
    if (!ok) throw new Error('soundscape offline mode unavailable');
    const frames = Math.round(FOOTAGE_DURATION * fps);
    for (let i = 0; i < frames; i++) {
      const t = i * dt;
      soundscape.setOfflineTime(t);
      applyBeats(t);
      drift(dt);
      advance(dt);
    }
    const buffer = await soundscape.renderOffline();
    audioOnly = false;
    const wav = encodeWav16(buffer);
    // rough loudness for the log (RMS in dBFS over the whole mix)
    const ch0 = buffer.getChannelData(0);
    let acc = 0, peak = 0;
    for (let i = 0; i < ch0.length; i += 8) { const s = ch0[i]; acc += s * s; if (Math.abs(s) > peak) peak = Math.abs(s); }
    const rms = Math.sqrt(acc / Math.ceil(ch0.length / 8));
    let saved = 0;
    if (save) {
      const r = await post('soundscape.wav', new Blob([wav], { type: 'audio/wav' }));
      saved = r.bytes || wav.byteLength;
    }
    return { seconds: +buffer.duration.toFixed(2), sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, bytes: wav.byteLength, saved, rms: +rms.toFixed(4), peak: +peak.toFixed(3) };
  }

  return {
    BEATS,
    duration: FOOTAGE_DURATION,
    init,
    renderFrame,
    advanceOnly,
    probeStats,
    renderSoundscape,
    settle: sleep,
    get fps() { return fps; },
    get post() { return getPost(); },
    get state() {
      const post = getPost();
      return {
        fps, worldTime: +getWorldTime().toFixed(3), frame: Math.round(getWorldTime() * fps),
        camera: camera.position.toArray().map((v) => +v.toFixed(2)),
        target: controls.target.toArray().map((v) => +v.toFixed(2)), fov: camera.fov,
        night: +dayNight.value.toFixed(3), nightTarget: dayNight.target,
        rain: +weather.rain.toFixed(3), rainTarget: weather.target,
        preset: director.activeIndex, flying: director.flying,
        rainbowVisible: rainbow?.group ? rainbow.group.visible : null,
        post: !!post, buffer: [canvas.width, canvas.height],
        config: { postEnabled: CONFIG.post.enabled, rainbowEnabled: CONFIG.atmosphere.rainbow.enabled },
      };
    },
  };
}

/**
 * Stage 6 — procedural Web Audio soundscape (no audio files, no samples).
 *
 * Layers (built lazily inside the first user gesture, so autoplay rules are happy):
 *   - waterfall  : filtered noise stack (rumble + body + hiss), distance-attenuated
 *                  and stereo-panned toward the plunge from the camera's position
 *   - brook      : band-passed noise bed plus granular rising sine "bubbles"
 *   - leaf wind  : low noise bed driven by the shared vegetation gust field, plus
 *                  a brighter leaf-rustle layer that follows the gusts
 *   - rain       : bright hiss that follows the Stage 4 weather envelope
 *   - bird song  : scheduled phrases (whistles, trills, chatter) when it is dry
 *   - pond plips : sparse low koi/bubble bloops near the pond
 *
 * Everything runs through one master gain → gentle compressor → destination.
 * Volume / mute are stored in localStorage (`mistfall.audio`).
 *
 * Offline render (making-of capture mode): `beginOffline({ sampleRate, duration })` builds the
 * same graph on an OfflineAudioContext; the caller then sets the virtual clock each frame with
 * `setOfflineTime(t)`, calls `update(dt, elapsed)` as usual, and awaits `renderOffline()`.
 */
import { CONFIG } from '../config.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => clamp(Number.isFinite(v) ? v : 0, 0, 1);
const rand = (a, b) => a + Math.random() * (b - a);
const STORE_KEY = 'mistfall.audio';

export function createSoundscape({ camera, weather, wind, waterfallImpact, pondCenter = [0, 0.15, 4.2], streamPoint = [0, 0.2, 13.0] }) {
  const A = CONFIG.audio;
  let ctx = null;
  let started = false;
  let failed = false;
  let volume = clamp01(A.masterVolume);
  let muted = false;
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null');
    if (raw && Number.isFinite(raw.volume)) volume = clamp01(raw.volume);
    if (raw && typeof raw.muted === 'boolean') muted = raw.muted;
  } catch { /* storage unavailable — defaults */ }

  let master = null;
  let layers = null;
  let whiteBuf = null;
  let brownBuf = null;
  let offline = false;   // true while rendering into an OfflineAudioContext
  let clock = 0;         // virtual audio time used in offline mode
  const timeNow = () => (offline ? clock : ctx.currentTime);

  // smoothed layer levels (avoid zipper noise on the gain nodes)
  const sm = { fall: 0, brook: 0, wind: 0, leaf: 0, rain: 0 };
  let bubbleTimer = 0;
  let plipTimer = rand(1, 3);
  let birdTimer = rand(1.2, 3.2);

  function save() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify({ volume, muted })); } catch { /* ignore */ }
  }

  function makeNoise(c, brown) {
    const len = Math.floor(c.sampleRate * 4);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      } else {
        d[i] = w;
      }
    }
    // cross-fade the last 0.25 s into the first so the loop seam is silent
    const fade = Math.min(Math.floor(c.sampleRate * 0.25), len >> 2);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      const a = len - fade + i;
      d[a] = d[a] * (1 - t) + d[i] * t;
    }
    return buf;
  }

  function build(c) {
    ctx = c;
    whiteBuf = makeNoise(c, false);
    brownBuf = makeNoise(c, true);

    master = c.createGain();
    master.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.28;
    master.connect(comp);
    comp.connect(c.destination);

    const gain = (v) => { const g = c.createGain(); g.gain.value = v; return g; };
    const pan = (v) => {
      if (typeof c.createStereoPanner === 'function') { const p = c.createStereoPanner(); p.pan.value = v; return p; }
      return gain(1); // very old browsers: no panning, still audible
    };
    const noise = (buf, rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * 2);
      return s;
    };
    const filter = (type, freq, q = 0.7) => {
      const f = c.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      return f;
    };

    // ---------------------------------------------------------------- waterfall
    const wfGain = gain(0), wfPan = pan(0);
    wfGain.connect(wfPan); wfPan.connect(master);
    noise(whiteBuf).connect(filter('lowpass', 430, 0.6)).connect(gain(0.8)).connect(wfGain);
    noise(whiteBuf, 1.07).connect(filter('bandpass', 1050, 0.65)).connect(gain(0.34)).connect(wfGain);
    noise(whiteBuf, 0.94).connect(filter('highpass', 3000)).connect(filter('lowpass', 7200, 0.5)).connect(gain(0.1)).connect(wfGain);
    noise(brownBuf).connect(filter('lowpass', 90, 0.5)).connect(gain(1.0)).connect(wfGain);

    // ---------------------------------------------------------------- brook
    const bkGain = gain(0), bkPan = pan(0);
    bkGain.connect(bkPan); bkPan.connect(master);
    noise(whiteBuf, 1.11).connect(filter('bandpass', 1350, 0.85)).connect(gain(0.5)).connect(bkGain);
    noise(whiteBuf, 0.92).connect(filter('bandpass', 2650, 1.3)).connect(gain(0.22)).connect(bkGain);
    noise(whiteBuf).connect(filter('lowpass', 640, 0.6)).connect(gain(0.3)).connect(bkGain);

    // ---------------------------------------------------------------- leaf wind
    const wnGain = gain(0), leafGain = gain(0);
    wnGain.connect(master); leafGain.connect(master);
    noise(whiteBuf).connect(filter('bandpass', 330, 0.55)).connect(gain(1.0)).connect(wnGain);
    noise(whiteBuf, 1.15).connect(filter('highpass', 2700)).connect(filter('lowpass', 6800, 0.5)).connect(leafGain);

    // ---------------------------------------------------------------- rain
    const rnGain = gain(0);
    rnGain.connect(master);
    noise(whiteBuf, 1.2).connect(filter('highpass', 1300)).connect(filter('lowpass', 7200, 0.5)).connect(gain(0.72)).connect(rnGain);
    noise(whiteBuf, 0.86).connect(filter('bandpass', 520, 0.45)).connect(gain(0.36)).connect(rnGain);

    // ---------------------------------------------------------------- events
    const birdBus = gain(1); birdBus.connect(master); // note gains carry the level
    const plipGain = gain(1), plipPan = pan(0);
    plipGain.connect(plipPan); plipPan.connect(master);

    layers = { wfGain, wfPan, bkGain, bkPan, wnGain, leafGain, rnGain, birdBus, plipGain, plipPan };
  }

  function applyMaster(tc = 0.1) {
    if (!ctx || !master) return;
    const target = muted ? 0 : Math.pow(volume, 1.4) * 0.95;
    master.gain.setTargetAtTime(target, ctx.currentTime, tc);
  }

  async function start() {
    if (failed) return false;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { failed = true; return false; }
      try {
        build(new AC({ latencyHint: 'playback' }));
      } catch (err) {
        failed = true;
        console.warn('[MistFall] Web Audio unavailable, continuing without sound.', err?.message || err);
        return false;
      }
    }
    try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* try to use it anyway */ }
    const ok = ctx.state === 'running';
    if (ok) { started = true; applyMaster(0.9); }
    return ok;
  }

  async function toggle() {
    if (failed) return false;
    if (!started) {
      const ok = await start();
      if (!ok) return false;
      muted = false;
      applyMaster(0.25);
      save();
      return true;
    }
    muted = !muted;
    applyMaster(0.12);
    save();
    return !muted;
  }

  function setVolume(v) {
    volume = clamp01(v);
    applyMaster(0.08);
    save();
  }

  function setMuted(m) {
    muted = !!m;
    applyMaster(0.12);
    save();
  }

  /** Suspend audio output without touching the stored mute / volume settings (film fallback). */
  async function pause() {
    if (!ctx || offline || !started) return;
    try { if (ctx.state === 'running') await ctx.suspend(); } catch { /* ignore */ }
  }

  /** Undo pause(). Safe to call when audio was never started. */
  async function resume() {
    if (!ctx || offline || !started) return;
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* ignore */ }
  }

  /* ------------------------------------------------------------ event voices */

  function tone(t0, dur, f0, f1, peak, panner) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(panner);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function sing(rain) {
    const t0 = timeNow() + 0.03;
    const panNode = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : ctx.createGain();
    if (panNode.pan) panNode.pan.value = rand(-0.85, 0.85);
    panNode.connect(layers.birdBus);
    const near = rand(0.35, 1.0); // distant birds are quieter
    const dry = 1 - clamp01(rain * 1.6);
    const g = A.birdGain * near * (0.55 + 0.45 * dry);
    const sp = Math.random();
    if (sp < 0.26) {
      // two-note whistle
      tone(t0, 0.18, 2600, 3250, g, panNode);
      tone(t0 + 0.24, 0.26, 3200, 2300, g * 0.9, panNode);
    } else if (sp < 0.5) {
      // falling trill
      const n = 5 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const k = i / n;
        tone(t0 + i * 0.062, 0.042, 3900 - k * 500, 3600 - k * 500, g * (0.55 + 0.35 * Math.sin(Math.PI * k)), panNode);
      }
    } else if (sp < 0.72) {
      // rising chatter
      let f = rand(2000, 2600);
      for (let i = 0; i < 5; i++) {
        const nf = f * rand(0.86, 1.32);
        tone(t0 + i * 0.085, 0.06, f, nf, g * rand(0.5, 0.85), panNode);
        f = clamp(nf, 1900, 3700);
      }
    } else if (sp < 0.9) {
      // long sweet call
      tone(t0, 0.34, 2200, 2850, g, panNode);
      tone(t0 + 0.42, 0.44, 3000, 2450, g * 0.85, panNode);
    } else {
      // short warble
      for (let i = 0; i < 4; i++) {
        tone(t0 + i * 0.115, 0.1, 2850 + (i % 2) * 520, 3250 - (i % 2) * 420, g * 0.8, panNode);
      }
    }
    // release the panner once the phrase has finished (never offline: the graph is still rendering)
    if (!offline) { try { setTimeout(() => panNode.disconnect(), 1600); } catch { /* ignore */ } }
  }

  function bubble(peak) {
    const t = timeNow() + 0.008;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = rand(430, 1150);
    const dur = rand(0.04, 0.085);
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * rand(1.25, 1.8), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(layers.bkGain); // shares the brook level + panner
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  function plip(panVal, peak) {
    const t = timeNow() + 0.01;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = rand(230, 520);
    const dur = rand(0.07, 0.12);
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * rand(1.35, 1.7), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(layers.plipGain);
    setParam(layers.plipPan.pan, panVal, timeNow(), 0.08);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  /* ------------------------------------------------------------ per-frame mix */

  const rel = (point) => {
    const p = camera.position;
    const dx = point[0] - p.x, dy = point[1] - p.y, dz = point[2] - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(d) || d < 0.001) return { d: 0.001, pan: 0 };
    const e = camera.matrixWorld.elements;
    // camera right axis in world space, dotted with the direction to the source
    let panVal = (dx * e[0] + dy * e[1] + dz * e[2]) / d;
    if (!Number.isFinite(panVal)) panVal = 0;
    return { d, pan: clamp(panVal, -1, 1) * 0.8 };
  };
  const att = (d, ref, pow) => {
    const v = 1 / (1 + Math.pow(Math.max(0, d) / ref, pow));
    return Number.isFinite(v) ? v : 0;
  };
  const setParam = (param, value, now, tc) => {
    if (param && Number.isFinite(value)) param.setTargetAtTime(value, now, tc);
  };

  function update(dt, elapsed) {
    if (!ctx || !started || failed || !layers) return;
    const d = Math.min(Math.max(dt, 0), 0.1);
    const now = timeNow();
    const audible = offline || (!muted && ctx.state === 'running');
    const blend = 1 - Math.exp(-d * 4.5);

    // waterfall
    const fall = rel(waterfallImpact);
    const fallT = A.fallGain * att(fall.d, A.fallRef, 1.15);
    sm.fall += (fallT - sm.fall) * blend;
    layers.wfGain.gain.setTargetAtTime(sm.fall, now, 0.12);
    setParam(layers.wfPan.pan, fall.pan, now, 0.18);

    // brook / stream
    const brook = rel(streamPoint);
    const bkAtt = att(brook.d, A.brookRef, 1.2);
    const brookT = A.brookGain * bkAtt;
    sm.brook += (brookT - sm.brook) * blend;
    layers.bkGain.gain.setTargetAtTime(sm.brook, now, 0.12);
    setParam(layers.bkPan.pan, brook.pan, now, 0.18);

    // leaf wind driven by the shared gust field
    const p = camera.position;
    const gustRaw = wind && wind.gustJS ? wind.gustJS(p.x * 0.25, p.z * 0.25, elapsed, 0) : 0.5;
    const gust = Number.isFinite(gustRaw) ? clamp01(gustRaw) : 0.5;
    const slow = 0.5 + 0.5 * Math.sin(elapsed * 0.13 + 1.1);
    const gustMix = 0.58 * gust + 0.42 * slow;
    sm.wind += (A.windBase + A.windGain * gustMix - sm.wind) * blend;
    sm.leaf += (A.windGain * 1.25 * (0.15 + 0.85 * gust) - sm.leaf) * blend;
    layers.wnGain.gain.setTargetAtTime(sm.wind, now, 0.2);
    layers.leafGain.gain.setTargetAtTime(sm.leaf, now, 0.12);

    // rain follows the weather envelope
    const rain = weather ? clamp01(weather.rain) : 0;
    sm.rain += (A.rainGain * rain - sm.rain) * blend;
    layers.rnGain.gain.setTargetAtTime(sm.rain, now, 0.15);

    if (!audible) return;

    // granular brook bubbles
    bubbleTimer -= d;
    if (bubbleTimer <= 0) {
      bubbleTimer = rand(0.04, 0.26) / (0.35 + bkAtt * 1.9);
      if (bkAtt > 0.06) bubble(0.028 * bkAtt * rand(0.5, 1.2));
    }

    // pond plips near the pond
    plipTimer -= d;
    if (plipTimer <= 0) {
      plipTimer = rand(A.plipMin, A.plipMax);
      const pond = rel(pondCenter);
      const pa = att(pond.d, 6.5, 1.3);
      if (pa > 0.08) plip(pond.pan, A.plipGain * pa * rand(0.55, 1.1));
    }

    // birdsong phrases when it is not raining
    birdTimer -= d;
    if (birdTimer <= 0) {
      birdTimer = rand(A.birdMin, A.birdMax) / (0.55 + 0.45 * (1 - rain));
      if (rain < 0.5 && (offline || ctx.state === 'running')) sing(rain);
    }
  }

  /* ------------------------------------------------------------ offline render */

  /** Build the graph on an OfflineAudioContext. Returns false when offline audio is unavailable. */
  function beginOffline({ sampleRate = 48000, duration = 60 } = {}) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return false;
    try {
      offline = true;
      clock = 0;
      ctx = new OAC(2, Math.ceil(sampleRate * duration), sampleRate);
      failed = false;
      started = true;
      muted = false;
      build(ctx);
      for (const k of Object.keys(sm)) sm[k] = 0;
      bubbleTimer = 0;
      plipTimer = rand(1, 3);
      birdTimer = rand(1.2, 3.2);
      // master opens straight to the configured level (no start-up ramp in the offline mix)
      master.gain.value = Math.pow(volume, 1.4) * 0.95;
      return true;
    } catch (err) {
      failed = true;
      offline = false;
      return false;
    }
  }

  function setOfflineTime(t) {
    clock = Number.isFinite(t) ? t : 0;
  }

  function renderOffline() {
    return ctx.startRendering();
  }

  return {
    start, toggle, setVolume, setMuted, pause, resume, update, beginOffline, setOfflineTime, renderOffline,
    get state() {
      return { started, muted, volume, failed, context: ctx ? ctx.state : 'none', offline };
    },
  };
}

/**
 * Stage 6 — interface controller: sound dock, valley settings panel (sound, rain,
 * daylight, viewpoints, effects), photo mode, hide-UI and keyboard shortcuts.
 *
 * Pure DOM wiring: every capability lives in its own module (soundscape, weather,
 * dayNight, cameraDirector, post pipeline) and this file only connects controls to
 * those APIs and keeps the controls in sync with the underlying state.
 */
const timeName = (v) => {
  if (v < 0.18) return 'Golden hour';
  if (v < 0.45) return 'Dusk';
  if (v < 0.78) return 'Blue hour';
  return 'Moonlit night';
};

const presetTimeLabel = (v) => {
  switch (timeName(v)) {
    case 'Dusk': return 'Dusk — the sun sinks, colours deepen.';
    case 'Blue hour': return 'Blue hour — twilight settles over the falls.';
    case 'Moonlit night': return 'Moonlit night — stars and cool moonlight.';
    default: return 'Golden hour — warm evening light over the valley.';
  }
};

const isTypingTarget = (el) => {
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
};

/**
 * @param {object} deps
 * @param {ReturnType<import('../audio/soundscape.js').createSoundscape>} deps.soundscape
 * @param {ReturnType<import('../particles/weather.js').createWeather>} deps.weather
 * @param {ReturnType<import('../atmosphere/dayNight.js').createDayNight>} deps.dayNight
 * @param {ReturnType<import('./cameraDirector.js').createCameraDirector>} deps.director
 * @param {Array<{id:string,label:string,sub?:string,get:()=>boolean,set:(on:boolean)=>void}>} deps.effects
 * @param {() => Promise<string>} deps.savePhoto
 * @param {() => void} [deps.onPostRebuild] optional hook when an effect needs a pipeline rebuild
 */
export function createInterface({ soundscape, weather, dayNight, director, effects = [], savePhoto }) {
  const $ = (id) => document.getElementById(id);
  const body = document.body;

  const panel = $('panel');
  const optionsBtn = $('options-btn');
  const panelClose = $('panel-close');
  const soundBtn = $('sound-btn');
  const tourBtn = $('tour-btn');
  const photoBtn = $('photo-btn');
  const hideBtn = $('hide-btn');
  const muteSwitch = $('mute-switch');
  const volRange = $('vol-range');
  const soundNote = $('sound-note');
  const rainSwitch = $('rain-switch');
  const todRange = $('tod-range');
  const todNote = $('tod-note');
  const presetList = $('preset-list');
  const presetBlurb = $('preset-blurb');
  const tourSwitch = $('tour-switch');
  const fxList = $('fx-list');
  const photoBar = $('photo-bar');
  const saveBtn = $('save-photo');
  const exitPhotoBtn = $('exit-photo');
  const toastEl = $('toast');
  const canvas = document.querySelector('#stage canvas');
  const hintSoft = document.querySelector('.hint-soft');

  const state = { photo: false, hidden: false, panelOpen: false };

  /* ------------------------------------------------------------ toast */

  let toastHideTimer = 0;
  let toastClearTimer = 0;
  function toast(message, ms = 2400) {
    if (!toastEl) return;
    window.clearTimeout(toastHideTimer);
    window.clearTimeout(toastClearTimer);
    toastEl.textContent = message;
    toastEl.hidden = false;
    // next frame so the fade-in transition plays even on back-to-back toasts
    requestAnimationFrame(() => toastEl.classList.add('is-on'));
    toastHideTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-on');
      toastClearTimer = window.setTimeout(() => { toastEl.hidden = true; }, 280);
    }, ms);
  }

  /* ------------------------------------------------------------ panel */

  function setPanel(open) {
    state.panelOpen = open;
    if (panel) panel.hidden = !open;
    if (optionsBtn) {
      optionsBtn.setAttribute('aria-expanded', String(open));
      optionsBtn.classList.toggle('is-active', open);
    }
  }
  const openPanel = () => { if (state.hidden) setHidden(false); setPanel(true); };
  const closePanel = () => setPanel(false);
  const togglePanel = () => setPanel(!state.panelOpen);

  /* ------------------------------------------------------------ sound */

  function syncSound() {
    const s = soundscape.state;
    const audible = s.started && !s.muted && !s.failed;
    if (soundBtn) {
      soundBtn.setAttribute('aria-pressed', String(audible));
      soundBtn.classList.toggle('is-warn', !!s.failed);
      soundBtn.title = s.failed ? 'Audio unavailable in this browser' : audible ? 'Mute sound (M)' : 'Play sound (M)';
    }
    if (muteSwitch) {
      muteSwitch.setAttribute('aria-checked', String(audible));
      muteSwitch.disabled = !!s.failed;
    }
    if (soundNote) {
      if (s.failed) {
        soundNote.textContent = 'Web Audio is unavailable in this browser, so the valley stays silent. Everything else keeps working.';
      } else if (!s.started) {
        soundNote.textContent = 'Procedural waterfall, brook, leaf wind, birdsong and rain — synthesised live, no audio files. Click play to begin.';
      } else if (s.muted) {
        soundNote.textContent = 'Muted — click the switch or press M to bring the valley back.';
      } else {
        soundNote.textContent = 'Procedural waterfall, brook, leaf wind, birdsong and rain — synthesised live, no audio files.';
      }
    }
    if (soundBtn) soundBtn.setAttribute('aria-label', audible ? 'Mute sound' : 'Play sound');
  }

  async function toggleSound() {
    const before = soundscape.state.started;
    const ok = await soundscape.toggle();
    syncSound();
    if (soundscape.state.failed) toast('Audio is unavailable in this browser');
    else if (!before && ok) toast('Valley soundscape on');
    else if (!before && !ok) toast('Click again to start audio');
    else toast(ok ? 'Sound on' : 'Muted');
  }

  async function toggleMuteSwitch() {
    const s = soundscape.state;
    if (s.failed) return;
    if (!s.started) {
      const ok = await soundscape.start();
      if (ok && s.muted) soundscape.setMuted(false);
      syncSound();
      if (ok) toast('Valley soundscape on');
      else if (soundscape.state.failed) toast('Audio is unavailable in this browser');
      return;
    }
    soundscape.setMuted(!s.muted);
    syncSound();
  }

  /* ------------------------------------------------------------ rain */

  const rainOn = () => (weather ? weather.target > 0.5 : false);

  function syncRain() {
    const on = rainOn();
    if (rainSwitch) rainSwitch.setAttribute('aria-checked', String(on));
  }

  function setRain(on, { announce = true } = {}) {
    if (!weather) return;
    weather.setRain(on ? 1 : 0);
    syncRain();
    if (announce) toast(on ? 'Rain rolling in over the valley' : 'Skies clearing');
  }

  /* ------------------------------------------------------------ daylight */

  function syncDaylight() {
    const v = dayNight.target;
    const pct = Math.round(v * 100);
    if (todRange && Number(todRange.value) !== pct) todRange.value = String(pct);
    if (todRange) todRange.style.setProperty('--fill', `${pct}%`);
    if (todNote) todNote.textContent = presetTimeLabel(v);
    if (hintSoft) hintSoft.textContent = `${timeName(v)} · waterfall valley`;
  }

  /* ------------------------------------------------------------ viewpoints */

  const presetButtons = [];
  function buildPresets() {
    if (!presetList) return;
    presetList.replaceChildren(...director.presets.map((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preset';
      b.dataset.index = String(i);
      b.title = `${p.name} (${i + 1})`;
      const num = document.createElement('span');
      num.className = 'preset-num';
      num.textContent = String(i + 1);
      const name = document.createElement('span');
      name.className = 'preset-name';
      name.textContent = p.name;
      b.append(num, name);
      b.addEventListener('click', () => selectPreset(i));
      presetButtons.push(b);
      return b;
    }));
  }

  function syncDirector(index, info = {}) {
    presetButtons.forEach((b, i) => {
      const active = i === index;
      b.classList.toggle('is-active', active);
      if (active) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    const p = director.presets[index];
    if (presetBlurb) {
      presetBlurb.textContent = p
        ? `${p.blurb}${info.tour ? ' · auto-tour' : ''}`
        : '';
    }
  }

  function selectPreset(i, { quiet = false } = {}) {
    const p = director.presets[i];
    if (!p) return;
    if (director.touring) director.stopTour();
    director.goTo(i);
    if (!quiet && state.photo) toast(`${p.name} — press P or Esc to leave photo mode when ready`);
  }

  function syncTour(on) {
    if (tourBtn) {
      tourBtn.setAttribute('aria-pressed', String(on));
      tourBtn.title = on ? 'Stop auto-tour (T)' : 'Auto-tour (T)';
      tourBtn.setAttribute('aria-label', on ? 'Stop auto-tour' : 'Start auto-tour');
    }
    if (tourSwitch) tourSwitch.setAttribute('aria-checked', String(on));
    if (on) toast('Auto-tour started — drag anywhere to take the camera');
  }

  function toggleTour() {
    if (director.touring) {
      director.stopTour();
      toast('Auto-tour stopped');
    } else {
      if (state.hidden) setHidden(false);
      director.startTour();
    }
  }

  /* ------------------------------------------------------------ effects */

  const fxButtons = [];
  function buildEffects() {
    if (!fxList) return;
    fxList.replaceChildren(...effects.map((fx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fx';
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', 'false');
      b.dataset.fx = fx.id;
      const label = document.createElement('span');
      label.className = 'fx-name';
      label.textContent = fx.label;
      if (fx.sub) {
        const sub = document.createElement('span');
        sub.className = 'fx-sub';
        sub.textContent = fx.sub;
        label.append(sub);
      }
      const sw = document.createElement('span');
      sw.className = 'switch';
      sw.setAttribute('aria-hidden', 'true');
      const knob = document.createElement('span');
      knob.className = 'switch-knob';
      sw.append(knob);
      b.append(label, sw);
      b.addEventListener('click', () => {
        const next = !fx.get();
        try {
          fx.set(next);
        } catch (err) {
          console.warn('[MistFall] Effect toggle failed:', err?.message || err);
          toast(`${fx.label} could not be changed`);
        }
        syncFx();
      });
      fxButtons.push({ b, fx });
      return b;
    }));
  }

  function syncFx() {
    for (const { b, fx } of fxButtons) {
      let on = false;
      try { on = !!fx.get(); } catch { on = false; }
      b.setAttribute('aria-checked', String(on));
    }
  }

  /* ------------------------------------------------------------ hide UI / photo */

  function syncHidden() {
    body.classList.toggle('hud-hidden', state.hidden);
    if (hideBtn) {
      hideBtn.setAttribute('aria-pressed', String(state.hidden));
      hideBtn.title = state.hidden ? 'Show interface (H)' : 'Hide interface (H)';
      hideBtn.setAttribute('aria-label', state.hidden ? 'Show interface' : 'Hide interface');
    }
  }

  function dismissToast() {
    if (!toastEl) return;
    window.clearTimeout(toastHideTimer);
    window.clearTimeout(toastClearTimer);
    toastEl.classList.remove('is-on');
    toastHideTimer = window.setTimeout(() => { toastEl.hidden = true; }, 280);
  }

  function setHidden(hidden, { announce = true } = {}) {
    state.hidden = !!hidden;
    if (state.hidden) setPanel(false);
    syncHidden();
    if (state.hidden && announce) toast('Interface hidden — press H or Esc to bring it back');
    else if (!state.hidden) dismissToast();
  }

  function syncPhoto() {
    body.classList.toggle('photo-mode', state.photo);
    if (photoBar) photoBar.hidden = !state.photo;
    if (photoBtn) {
      photoBtn.setAttribute('aria-pressed', String(state.photo));
      photoBtn.title = state.photo ? 'Exit photo mode (P)' : 'Photo mode (P)';
      photoBtn.setAttribute('aria-label', state.photo ? 'Exit photo mode' : 'Enter photo mode');
    }
  }

  function enterPhoto() {
    if (state.photo) return;
    // stop the tour/flight so the frame holds still while composing
    if (director.touring || director.flying) director.cancel();
    state.photo = true;
    setPanel(false);
    syncPhoto();
  }

  function exitPhoto() {
    if (!state.photo) return;
    state.photo = false;
    syncPhoto();
  }

  const togglePhoto = () => (state.photo ? exitPhoto() : enterPhoto());

  async function handleSavePhoto() {
    if (!savePhoto) return;
    if (saveBtn) saveBtn.disabled = true;
    try {
      const name = await savePhoto();
      toast(`Photo saved — ${name}`, 3200);
    } catch (err) {
      console.warn('[MistFall] Photo save failed:', err?.message || err);
      toast('Could not save the photo in this browser');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  /* ------------------------------------------------------------ events */

  optionsBtn?.addEventListener('click', () => (state.panelOpen ? closePanel() : openPanel()));
  panelClose?.addEventListener('click', closePanel);
  soundBtn?.addEventListener('click', toggleSound);
  muteSwitch?.addEventListener('click', toggleMuteSwitch);
  volRange?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(volRange.value) / 100));
    volRange.style.setProperty('--fill', `${Math.round(v * 100)}%`);
    soundscape.setVolume(v);
    syncSound();
  });
  rainSwitch?.addEventListener('click', () => setRain(!rainOn()));
  todRange?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(todRange.value) / 100));
    dayNight.set(v);
    // instant feedback on the labels; the scene itself eases over CONFIG.sky.night.transition
    todRange.style.setProperty('--fill', `${Math.round(v * 100)}%`);
    if (todNote) todNote.textContent = presetTimeLabel(v);
    if (hintSoft) hintSoft.textContent = `${timeName(v)} · waterfall valley`;
  });
  tourBtn?.addEventListener('click', toggleTour);
  tourSwitch?.addEventListener('click', toggleTour);
  photoBtn?.addEventListener('click', togglePhoto);
  hideBtn?.addEventListener('click', () => setHidden(!state.hidden));
  saveBtn?.addEventListener('click', handleSavePhoto);
  exitPhotoBtn?.addEventListener('click', exitPhoto);

  // Reaching for the camera releases the tour or finishes the flight early.
  if (canvas) {
    const release = () => { if (director.touring || director.flying) director.cancel(); };
    canvas.addEventListener('pointerdown', release, { capture: true });
    canvas.addEventListener('wheel', release, { capture: true, passive: true });
  }

  function onKeyDown(e) {
    if (e.defaultPrevented) return;
    // The low-FPS film fallback owns the keyboard while it is open (Esc resumes the valley there).
    if (document.body.classList.contains('film-mode')) return;

    if (e.key === 'Escape') {
      if (state.photo) { exitPhoto(); e.preventDefault(); return; }
      if (state.panelOpen) { closePanel(); e.preventDefault(); return; }
      if (state.hidden) { setHidden(false); e.preventDefault(); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (isTypingTarget(e.target)) return;

    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k >= '1' && k <= '9') {
      const i = Number(k) - 1;
      if (i < director.presets.length) { selectPreset(i); e.preventDefault(); }
      return;
    }
    switch (k) {
      case 't': toggleTour(); e.preventDefault(); break;
      case 'p': togglePhoto(); e.preventDefault(); break;
      case 'm': toggleSound(); e.preventDefault(); break;
      case 'h': setHidden(!state.hidden); e.preventDefault(); break;
      case 'r': setRain(!rainOn()); e.preventDefault(); break;
      default: break;
    }
  }
  window.addEventListener('keydown', onKeyDown);

  /* ------------------------------------------------------------ init */

  buildPresets();
  buildEffects();
  if (volRange) {
    const pct = Math.round(soundscape.state.volume * 100);
    volRange.value = String(pct);
    volRange.style.setProperty('--fill', `${pct}%`);
  }
  setPanel(false);
  syncSound();
  syncRain();
  syncDaylight();
  syncDirector(director.activeIndex, { tour: director.touring });
  syncTour(director.touring);
  syncFx();
  syncPhoto();
  syncHidden();

  return {
    openPanel, closePanel, togglePanel,
    enterPhoto, exitPhoto, togglePhoto,
    setHidden, setRain, selectPreset, toggleTour, toggleSound,
    syncSound, syncRain, syncDaylight, syncDirector, syncTour, syncFx, syncPhoto, syncHidden,
    toast,
    get state() { return { ...state }; },
  };
}

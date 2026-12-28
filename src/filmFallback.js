/**
 * Low-FPS film fallback.
 *
 * MistFall is a heavy WebGPU scene: on weak integrated GPUs, software adapters or remote desktops it
 * can drop well below 10 fps. When that happens — measured over a real window of frames, after the
 * shaders have had time to compile — the page offers the 2 min 19 s making-of film instead, hosted
 * on the Internet Archive. The valley keeps running underneath, and "Try MistFall anyway" brings it
 * back for the rest of the page load.
 *
 * URL switches (read in main.js): `?film=1` force the film, `?fallback=0` switch the watchdog off,
 * `?fpsmin=<n>` override the threshold (for testing).
 *
 * This module only touches the overlay and counts frames; main.js pauses the render loop and the
 * soundscape through the onShow / onResume callbacks.
 *
 * The stage shows a loading scene (bundled poster still + spinner + status copy) while the Internet
 * Archive embed fetches; it fades away when the iframe's own load event fires. If loading drags on,
 * the status copy changes to explain and point at the direct Archive link.
 */
import stillUrl from './assets/film-still.jpg';

export function createFilmFallback({
  minFps = 10,
  warmupSeconds = 5,
  windowSeconds = 4,
  monitorSeconds = 40,
  embed = 'https://archive.org/embed/mistfall-uzairdeveloper223',
  details = 'https://archive.org/details/mistfall-uzairdeveloper223',
  auto = true,
  onShow = null,
  onResume = null,
} = {}) {
  const $ = (id) => document.getElementById(id);
  const overlay = $('film');
  const player = $('film-player');
  const titleEl = $('film-title');
  const reasonEl = $('film-reason');
  const retryBtn = $('film-retry');
  const liveLink = $('film-live');
  const linkEl = $('film-link');
  const hintEl = $('film-hint');
  const loadingEl = $('film-loading');
  const loadingNote = $('film-loading-note');
  const posterEl = $('film-poster');

  const LOADING_COPY = {
    initial: 'Fetching the player and stream from the Internet Archive…',
    slow: 'Still loading — the Internet Archive player can take a few seconds on a slow connection.',
    stalled: 'This is taking longer than usual. You can open the film directly on the Internet Archive with the button above.',
  };
  const SLOW_AFTER_MS = 7000;
  const STALLED_AFTER_MS = 22000;

  const warmupMs = Math.max(0, warmupSeconds) * 1000;
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const monitorMs = Math.max(0, monitorSeconds) * 1000;
  const threshold = Number.isFinite(minFps) && minFps >= 0 ? minFps : 10;

  let open = false;
  let canRetry = false;
  let forced = false;
  let autoArmed = !!auto;
  const m = { active: false, last: 0, warmupEnd: 0, windowEnd: 0, until: 0, frames: 0, resync: false };

  if (linkEl) linkEl.href = details;
  // The loading-still is bundled with the app (hashed by Vite) but only requested the first time
  // the dialog opens, so a normal visit to the valley does not download it.
  function ensureStill() {
    if (posterEl && !posterEl.getAttribute('src')) posterEl.src = stillUrl;
  }

  /* ------------------------------------------------------------------ loading scene */

  let awaitingLoad = false;
  let slowTimer = 0;
  let stalledTimer = 0;

  function clearLoadTimers() {
    clearTimeout(slowTimer);
    clearTimeout(stalledTimer);
    slowTimer = 0;
    stalledTimer = 0;
  }

  function startLoading() {
    if (!loadingEl) return;
    clearLoadTimers();
    awaitingLoad = true;
    if (loadingNote) loadingNote.textContent = LOADING_COPY.initial;
    loadingEl.classList.remove('is-done');
    slowTimer = setTimeout(() => {
      if (awaitingLoad && loadingNote) loadingNote.textContent = LOADING_COPY.slow;
    }, SLOW_AFTER_MS);
    stalledTimer = setTimeout(() => {
      if (awaitingLoad && loadingNote) loadingNote.textContent = LOADING_COPY.stalled;
    }, STALLED_AFTER_MS);
  }

  function finishLoading() {
    awaitingLoad = false;
    clearLoadTimers();
    if (loadingEl) loadingEl.classList.add('is-done');
  }

  // The iframe fires `load` for the embed page (and for about:blank when closing). Only the embed
  // load while we are waiting counts — cross-origin, so the player's own buffering is not visible.
  player?.addEventListener('load', () => {
    if (!awaitingLoad) return;
    if (player.getAttribute('src') !== embed) return;
    finishLoading();
  });

  /* ------------------------------------------------------------------ watchdog */

  function arm(now = performance.now()) {
    if (!overlay || !autoArmed) return;
    m.active = true;
    m.last = now;
    m.warmupEnd = now + warmupMs;
    m.windowEnd = m.warmupEnd + windowMs;
    m.until = m.windowEnd + monitorMs;
    m.frames = 0;
    m.resync = false;
  }

  // A hidden tab does not render frames at all; restart the measurement when the user comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      m.last = performance.now();
    } else if (m.active) {
      m.resync = true;
    }
  });

  /**
   * Call once per rendered frame with the rAF timestamp. Returns true when the watchdog fired on
   * this frame (the caller should stop the loop).
   */
  function tick(now) {
    if (!m.active || open || !autoArmed) return false;
    if (document.hidden) { m.last = now; return false; }

    const gap = now - m.last;
    if (m.resync || gap > 15000) {
      // came back from a hidden tab, or the machine slept — start a fresh warm-up + window
      m.resync = false;
      m.warmupEnd = now + warmupMs;
      m.windowEnd = m.warmupEnd + windowMs;
      m.frames = 0;
      m.last = now;
      return false;
    }
    m.last = now;

    if (now >= m.warmupEnd && now < m.windowEnd) m.frames += 1;

    if (now >= m.windowEnd) {
      const fps = (m.frames * 1000) / windowMs;
      if (fps < threshold) {
        m.active = false;
        show({ fps, canRetry: true });
        return true;
      }
      if (now >= m.until) { m.active = false; return false; }
      m.frames = 1; // this frame belongs to the next window
      m.windowEnd = now + windowMs;
    }
    return false;
  }

  /* ------------------------------------------------------------------ overlay */

  function setReason(kind, fps) {
    if (!reasonEl) return;
    if (kind === 'forced') {
      reasonEl.textContent = `This is the full 2 min 19 s film of how the valley was built — rendered at full quality on a Google Colab T4, with no live rendering needed on this device.`;
    } else if (kind === 'slow') {
      const shown = fps < 1 ? fps.toFixed(2) : fps.toFixed(1);
      reasonEl.textContent = `The live valley is rendering at ${shown} fps on this device — below the ${threshold} fps needed to explore it smoothly. Here is the making-of film instead, rendered at full quality on a Google Colab T4.`;
    } else if (kind === 'fatal') {
      reasonEl.textContent = `The live valley could not start on this device. Here is the making-of film instead — 2 min 19 s of how the valley was built, rendered at full quality on a Google Colab T4.`;
    } else {
      reasonEl.textContent = '';
    }
  }

  function setHint(kind) {
    if (!hintEl) return;
    hintEl.textContent =
      kind === 'slow'
        ? 'The valley is paused underneath — Esc or “Try MistFall anyway” brings it back.'
        : kind === 'forced'
          ? 'Prefer the live valley? “Open the live valley” loads it in a new tab (it needs a WebGPU-capable browser and a reasonably fast GPU).'
          : 'The live valley could not start on this device — the film runs right here in your browser.';
  }

  /**
   * Show the film overlay.
   *   kind: 'slow' (watchdog) | 'forced' (?film=1) | 'fatal' (no WebGPU / boot failed)
   */
  function show({ kind = 'slow', fps = 0, canRetry: retry = false } = {}) {
    if (!overlay) return;
    const first = !open;
    open = true;
    canRetry = !!retry;
    forced = kind === 'forced';

    if (titleEl) {
      titleEl.textContent =
        kind === 'slow' ? 'This valley is too heavy for this device' : 'MistFall — The Making of';
    }
    setReason(kind, fps);
    setHint(kind);
    if (retryBtn) retryBtn.hidden = !canRetry;
    if (liveLink) liveLink.hidden = !forced;
    if (liveLink) liveLink.href = liveHref();

    ensureStill();
    overlay.hidden = false;
    document.body.classList.add('film-mode');
    // Load the third-party player only when the film is actually shown; the loading scene covers
    // the stage until the embed has loaded.
    if (player && player.getAttribute('src') !== embed) {
      startLoading();
      player.setAttribute('src', embed);
    }

    if (first && onShow) onShow(kind, fps);
    // Move focus into the card so keyboard and screen-reader users land on the dialog.
    (canRetry ? retryBtn : titleEl)?.focus?.({ preventScroll: true });
  }

  function close() {
    if (!open) return;
    open = false;
    awaitingLoad = false;
    clearLoadTimers();
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('film-mode');
    // Stop playback: dropping the embed document halts the video and its audio.
    if (player) player.setAttribute('src', 'about:blank');
    retryBtn?.blur?.();
  }

  /** "Try MistFall anyway": hide the film and never auto-open it again for this page load. */
  function retry() {
    if (!open || !canRetry) return;
    autoArmed = false;
    m.active = false;
    close();
    if (onResume) onResume();
  }

  /** Same page without `?film=1`, so "Open the live valley" really tries the 3D scene. */
  function liveHref() {
    const u = new URL(window.location.href);
    u.searchParams.delete('film');
    return u.href;
  }

  retryBtn?.addEventListener('click', retry);

  // Escape dismisses the film when the valley can be resumed underneath.
  document.addEventListener('keydown', (e) => {
    if (!open || e.key !== 'Escape' || !canRetry) return;
    e.preventDefault();
    e.stopPropagation();
    retry();
  }, true);

  return {
    arm,
    tick,
    show,
    retry,
    close,
    play() { show({ kind: 'forced', canRetry: false }); },
    get open() { return open; },
    get loading() { return awaitingLoad; },
    get monitoring() { return m.active && autoArmed; },
    get threshold() { return threshold; },
  };
}

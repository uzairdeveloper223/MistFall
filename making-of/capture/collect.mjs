#!/usr/bin/env node
/**
 * MistFall making-of — footage collector (runs on a machine with a real WebGPU Chrome,
 * e.g. a Colab T4 runtime, or locally for a quick probe).
 *
 *   node making-of/capture/collect.mjs --mode probe
 *   node making-of/capture/collect.mjs --mode all --fps 30 --encode
 *   node making-of/capture/collect.mjs --mode frames --start 0 --end 120 --fps 30
 *   node making-of/capture/collect.mjs --mode audio
 *   node making-of/capture/collect.mjs --mode encode
 *
 * It serves the built app (`dist/`, override with --root) on a local port, opens it with
 * `?capture=1` in headless Chrome (Vulkan → WebGPU), and drives `window.__mistfall.capture`:
 * frames are POSTed by the page to `/__save?name=frames/000001.png` and written to `--out`.
 *
 * Flags: --mode probe|frames|audio|encode|all   --fps 30   --width 1920 --height 1080
 *        --start 0 --end <frames>              --crf 16   --out <dir>  --root <dist dir>
 *        --chrome <path>  (or env CHROME_PATH) --verbose
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..', '..');

let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch (err) {
  console.error(`[collect] cannot load playwright-core from ${PROJECT} — run \`npm ci\` in the project folder (Colab setup cell 1), or \`npm install\` locally.`);
  console.error(String(err?.message || err));
  process.exit(1);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[k] = true;
      else { out[k] = next; i++; }
    } else out._.push(a);
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const MODE = String(args.mode || 'probe');
const FPS = Number(args.fps || 30);
const WIDTH = Number(args.width || 1920);
const HEIGHT = Number(args.height || 1080);
const OUT = path.resolve(String(args.out || path.join(PROJECT, 'making-of', 'colab-out')));
const ROOT = path.resolve(String(args.root || path.join(PROJECT, 'dist')));
const CRF = String(args.crf || 16);
const VERBOSE = !!args.verbose;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.hdr': 'application/octet-stream', '.md': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
};

function findChrome() {
  const cands = [args.chrome, process.env.CHROME_PATH, '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error(`No Chrome found. Tried: ${cands.join(', ')} — pass --chrome <path> or set CHROME_PATH.`);
}

function startServer(root, outDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && url.pathname === '/__save') {
        const name = url.searchParams.get('name') || '';
        const target = path.resolve(outDir, name);
        if (!name || !target.startsWith(outDir + path.sep)) { res.writeHead(400); res.end('bad name'); return; }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          try {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            const buf = Buffer.concat(chunks);
            fs.writeFileSync(target, buf);
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: true, path: target, bytes: buf.length }));
          } catch (err) {
            res.writeHead(500); res.end(String(err?.message || err));
          }
        });
        return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const file = path.resolve(root, '.' + rel);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const pad6 = (n) => String(n).padStart(6, '0');
const frameName = (i) => `frames/${pad6(i + 1)}.png`;
const fmtMin = (sec) => `${Math.floor(sec / 60)}m ${String(Math.round(sec % 60)).padStart(2, '0')}s`;

async function encode(outDir, fps) {
  const wav = path.join(outDir, 'soundscape.wav');
  const hasWav = fs.existsSync(wav);
  const outFile = path.join(outDir, 'footage.mp4');
  const ff = [
    '-y', '-framerate', String(fps), '-start_number', '1', '-i', path.join(outDir, 'frames', '%06d.png'),
    ...(hasWav ? ['-i', wav] : []),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    ...(hasWav ? ['-c:a', 'aac', '-b:a', '256k', '-shortest'] : []),
    outFile,
  ];
  console.log(`[encode] ffmpeg ${ff.join(' ')}`);
  const r = spawnSync('ffmpeg', ff, { stdio: ['ignore', 'inherit', 'pipe'] });
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) throw new Error(`ffmpeg failed with status ${r.status}`);
  console.log(`[encode] wrote ${outFile} (${(fs.statSync(outFile).size / 1048576).toFixed(1)} MB)`);
  return outFile;
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer(ROOT, OUT);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  if (MODE === 'encode') { server.close(); await encode(OUT, FPS); return; }

  // Fail fast with a useful message when the built app is missing — otherwise the tiny server answers
  // "not found" and the page just sits there without MistFall's HTML.
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
    server.close();
    throw new Error(`built app not found: ${path.join(ROOT, 'index.html')} does not exist — run \`npm ci && npm run build\` in ${PROJECT} first (or re-run Colab cell 1).`);
  }

  const chrome = findChrome();
  console.log(`[collect] mode=${MODE} fps=${FPS} size=${WIDTH}x${HEIGHT} root=${ROOT} out=${OUT}`);
  console.log(`[collect] chrome=${chrome} serving ${base}`);
  const tLaunch = Date.now();
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: [
      '--no-sandbox', '--disable-dev-shm-usage',
      '--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface',
      '--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
      // Colab's NVIDIA drivers are 570+ and Chrome's Dawn engine keeps a separate adapter blocklist
      // that rejects them (navigator.gpu exists, requestAdapter() returns null) — these two flags lift it.
      '--enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist',
      '--disable-dawn-features=disallow_unsafe_apis',
      '--disable-gpu-sandbox',
      '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    ],
  });
  console.log(`[collect] Chrome ${browser.version()} launched in ${((Date.now() - tLaunch) / 1000).toFixed(1)}s`);
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(600000);

  const errors = [];
  page.on('console', (m) => {
    const t = m.type();
    if (t === 'error' || t === 'warning') errors.push(`[console.${t}] ${m.text().slice(0, 500)}`);
    else if (VERBOSE || /\[MistFall\] Stage/.test(m.text())) console.log(`  page: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => { if (!r.url().includes('favicon')) errors.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText || ''}`); });

  const tLoad = Date.now();
  await page.goto(`${base}/?capture=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  console.log(`[collect] page DOM loaded in ${((Date.now() - tLoad) / 1000).toFixed(1)}s — waiting for app boot (WebGPU pipeline compile)…`);

  // Wait for the app to expose the capture API, with a heartbeat so a stalled boot is visible in the log.
  const READY_TIMEOUT = (Number(args['ready-timeout']) || 240) * 1000;
  const pageDiag = () => page.evaluate(() => {
    const fatalEl = document.getElementById('fatal');
    return {
      title: document.title,
      bodyClass: document.body?.className || '',
      app: !!document.getElementById('app'),
      text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      hasMistfall: !!window.__mistfall,
      capture: !!window.__mistfall?.capture,
      renderer: !!window.__mistfall?.renderer,
      loadText: (document.getElementById('loading')?.textContent || '').trim().slice(0, 120),
      fatal: fatalEl && !fatalEl.hidden ? (document.getElementById('fatal-title')?.textContent || '') + ' — ' + (document.getElementById('fatal-detail')?.textContent || '') : null,
    };
  }).catch((e) => ({ evalError: String(e?.message || e) }));

  const tReady = Date.now();
  let ready = false, lastBeat = 0, diag = null;
  while (Date.now() - tReady < READY_TIMEOUT) {
    ready = await page.evaluate(() => !!(window.__mistfall && window.__mistfall.capture)).catch(() => false);
    if (ready) break;
    const el = (Date.now() - tReady) / 1000;
    if (el >= lastBeat + 15) {
      lastBeat = el;
      diag = await pageDiag();
      console.log(`[collect] still booting after ${el.toFixed(0)}s… ${JSON.stringify(diag)}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) {
    diag = diag || await pageDiag();
    console.log(`[collect] APP NOT READY after ${READY_TIMEOUT / 1000}s — last state: ${JSON.stringify(diag)}`);
    if (errors.length) console.log(`[collect] page errors so far (${errors.length}):\n  ` + errors.slice(0, 15).join('\n  '));
    throw new Error(`app did not expose window.__mistfall.capture within ${READY_TIMEOUT / 1000}s — see diagnostics above`);
  }
  console.log(`[collect] app booted in ${((Date.now() - tLoad) / 1000).toFixed(1)}s — reading GPU info…`);
  const boot = await page.evaluate(() => {
    const r = window.__mistfall.renderer;
    return {
      webgpu: !!r.backend?.isWebGPUBackend,
      backend: r.backend?.constructor?.name || 'unknown',
      adapter: window.__mistfall.sky?.adapterInfo || null,
      canvas: [r.domElement.width, r.domElement.height],
      bodyClass: document.body.className,
      fatalHidden: document.getElementById('fatal')?.hidden ?? true,
    };
  });
  const gpu = await page.evaluate(async () => {
    try {
      let a = null;
      for (const opt of [{ powerPreference: 'high-performance' }, undefined, { powerPreference: 'low-power' }]) {
        a = await navigator.gpu.requestAdapter(opt);
        if (a) break;
      }
      return a?.info ? { vendor: a.info.vendor, architecture: a.info.architecture, device: a.info.device, description: a.info.description } : null;
    } catch { return null; }
  }).catch(() => null);
  console.log(`[collect] page ready in ${((Date.now() - tLoad) / 1000).toFixed(1)}s`, JSON.stringify({ ...boot, adapter: gpu }));

  const tInit = Date.now();
  console.log(`[collect] capture init (settling ${FPS} fps world, first pipeline draws)…`);
  const init = await page.evaluate((fps) => window.__mistfall.capture.init(fps), FPS);
  console.log(`[collect] capture init in ${((Date.now() - tInit) / 1000).toFixed(1)}s:`, JSON.stringify(init));
  const total = init.frames;

  // Probe: sample frames across the timeline (only in probe mode — it jumps the world state).
  if (MODE === 'probe') {
    const probeIndex = [0, Math.floor(total / 3), Math.floor((total * 2) / 3), total - 2];
    const probe = [];
    let woundTo = 0;
    console.log('[probe] rendering sample frames…');
    for (const i of probeIndex) {
      // wind the simulation forward (no drawing) so each sample frame shows its real moment of the timeline
      if (i > woundTo) {
        const tW = Date.now();
        while (woundTo < i) {
          const to = Math.min(i, woundTo + 100);
          await page.evaluate(([from, end]) => {
            const c = window.__mistfall.capture;
            for (let k = from; k < end; k++) c.advanceOnly(k);
          }, [woundTo, to]);
          woundTo = to;
          if (woundTo < i) console.log(`[probe] winding to frame ${i}: ${woundTo}/${i} (${((Date.now() - tW) / 1000).toFixed(1)}s)`);
        }
        console.log(`[probe] wound forward to frame ${i} in ${((Date.now() - tW) / 1000).toFixed(1)}s`);
      }
      console.log(`[probe] rendering frame ${i} + PNG readback…`);
      const r = await page.evaluate(([idx, name]) => window.__mistfall.capture.renderFrame(idx, name), [i, `probe-${pad6(i + 1)}.png`]);
      const s = await page.evaluate(() => window.__mistfall.capture.probeStats());
      const st = await page.evaluate(() => window.__mistfall.capture.state);
      probe.push({ ...r, stats: s, state: st });
      console.log(`[probe] frame ${i} (t=${r.t}s) ${r.ms}ms ${(r.bytes / 1048576).toFixed(2)}MB std=${s.std} mean=${s.mean} night=${st.night} rain=${st.rain} cam=${st.camera.join(',')} bytes=${r.bytes}`);
    }
    const blank = probe.filter((p) => p.stats.std < 3).length;
    const steady = probe.slice(1).map((p) => p.ms).sort((a, b) => a - b);
    const steadyAvg = steady.length ? steady[Math.floor(steady.length / 2)] / 1000 : probe[0].ms / 1000;
    console.log(`[probe] steady ${steadyAvg.toFixed(2)} s/frame (median of frames 2–${probe.length}, includes PNG readback) · first frame ${(probe[0].ms / 1000).toFixed(1)} s`);
    console.log(`[probe] estimate: ${fmtMin(steadyAvg * total)} for ${total} frames at ${FPS} fps · ${fmtMin(steadyAvg * total * 2)} at ${FPS * 2} fps`);
    console.log(`[probe] blank frames: ${blank}/${probe.length} · webgpu=${boot.webgpu} · body="${boot.bodyClass}"`);
    await browser.close(); server.close();
    console.log('[probe] done' + (blank ? ' — WARNING: canvas looks blank on this machine.' : ' — canvas output OK.'));
    if (!boot.webgpu || blank) process.exitCode = 2;
    return;
  }

  if (MODE === 'frames' || MODE === 'all') {
    const start = Math.max(0, Number(args.start || 0));
    const end = Math.min(total, Number(args.end || total));
    const t0 = Date.now();
    console.log(`[frames] rendering ${start}..${end - 1} → ${path.join(OUT, 'frames')}`);
    // the timeline is sequential: silently wind the simulation forward to `start`
    if (start > 0) {
      await page.evaluate((n) => { const c = window.__mistfall.capture; for (let i = 0; i < n; i++) c.advanceOnly(i); }, start);
      console.log(`[frames] wound forward to frame ${start}`);
    }
    for (let i = start; i < end; i++) {
      const r = await page.evaluate(([idx, name]) => window.__mistfall.capture.renderFrame(idx, name), [i, frameName(i)]);
      const done = i - start + 1;
      if (done % 30 === 0 || i === end - 1) {
        const el = (Date.now() - t0) / 1000;
        const per = el / done;
        const left = (end - i - 1) * per;
        console.log(`[frames] ${i + 1}/${total}  ${per.toFixed(2)} s/frame  elapsed ${fmtMin(el)}  eta ${fmtMin(left)}  (${(r.bytes / 1048576).toFixed(2)} MB, t=${r.t}s)`);
      }
    }
    console.log(`[frames] done in ${fmtMin((Date.now() - t0) / 1000)}`);
  }

  if (MODE === 'audio' || MODE === 'all') {
    console.log('[audio] rendering soundscape offline…');
    const r = await page.evaluate(() => window.__mistfall.capture.renderSoundscape({ save: true }));
    console.log('[audio]', JSON.stringify(r));
  }

  if (errors.length) console.log(`[collect] page errors/warnings (${errors.length}):\n  ` + errors.slice(0, 12).join('\n  '));
  else console.log('[collect] page console clean');

  await browser.close();
  server.close();

  if (MODE === 'all' || args.encode) {
    const framesDir = path.join(OUT, 'frames');
    if (fs.existsSync(framesDir)) await encode(OUT, FPS);
    else console.log('[encode] no frames directory — skipping encode');
  }
  console.log('[collect] finished');
}

run().catch((err) => { console.error('[collect] FAILED:', err?.stack || err); process.exit(1); });

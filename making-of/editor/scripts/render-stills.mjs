#!/usr/bin/env node
/**
 * Render a set of key stills from the timeline (title, every story still, the cue, the
 * footage slot, the end card) so framing and captions can be reviewed without a full render.
 *
 *   node scripts/render-stills.mjs            → out/stills/*.jpg
 *   node scripts/render-stills.mjs --only stage5,cue
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeTimeline, FPS } from '../src/timeline.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EDITOR = path.resolve(HERE, '..');
const OUT_DIR = path.join(EDITOR, 'out', 'stills');
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set((process.argv[onlyArg + 1] || '').split(',').filter(Boolean)) : null;

const tl = computeTimeline();
const jobs = [];

if (!only || only.has('title')) jobs.push({ name: 'title', comp: 'PartOne', frame: Math.round(4.6 * FPS) });
for (const ch of tl.chapters) {
  if (!ch.stills.length) continue;
  if (!only || only.has(ch.id)) {
    ch.stills.forEach((st) => {
      const mid = (st.start + st.end) / 2;
      jobs.push({ name: `${ch.id}-${String(st.index + 1).padStart(2, '0')}`, comp: 'PartOne', frame: Math.round(mid * FPS) });
    });
  }
  const cue = ch.lines.find((l) => l.id === 'cue');
  if (cue && (!only || only.has('cue'))) {
    jobs.push({ name: 'cue', comp: 'PartOne', frame: Math.round((cue.start + cue.seconds * 0.5) * FPS) });
  }
}
if (!only || only.has('footage')) jobs.push({ name: 'footage', comp: 'MakingOf', frame: tl.footageStartFrame + Math.round(3.2 * FPS) });
if (!only || only.has('end')) jobs.push({ name: 'end', comp: 'MakingOf', frame: tl.endStartFrame + Math.round(3.0 * FPS) });

fs.mkdirSync(OUT_DIR, { recursive: true });
const bin = path.join(EDITOR, 'node_modules', '.bin', 'remotion');
const npx = fs.existsSync(bin) ? bin : 'npx';
for (const job of jobs) {
  const out = path.join(OUT_DIR, `${job.name}.jpg`);
  const args = npx === 'npx'
    ? ['remotion', 'still', 'src/index.jsx', job.comp, out, `--frame=${job.frame}`, '--log=error']
    : ['still', 'src/index.jsx', job.comp, out, `--frame=${job.frame}`, '--log=error'];
  const r = spawnSync(npx, args, { cwd: EDITOR, stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(`${r.status === 0 ? 'ok ' : 'FAILED'}  ${job.name.padEnd(14)} ${job.comp.padEnd(8)} frame ${job.frame}  → out/stills/${job.name}.jpg`);
  if (r.status !== 0) process.exitCode = 1;
}
console.log(`\n${jobs.length} still(s) in out/stills/`);

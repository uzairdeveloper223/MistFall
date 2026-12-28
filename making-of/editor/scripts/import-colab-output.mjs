#!/usr/bin/env node
/**
 * Bring the Colab render output into the editor:
 *
 *   node scripts/import-colab-output.mjs ~/Downloads/mistfall-render-output.zip
 *   node scripts/import-colab-output.mjs /path/to/unzipped/mistfall-render-output
 *
 * Copies footage.mp4 → public/footage.mp4, soundscape.wav → public/audio/soundscape.wav,
 * narration/*.wav → public/audio/narration/ (overwriting placeholders) and refreshes
 * src/narration.json. Probe images and the capture log are kept in editor/colab-log/.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EDITOR = path.resolve(HERE, '..');
const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/import-colab-output.mjs <mistfall-render-output.zip | unzipped dir>');
  process.exit(1);
}
const src = path.resolve(input.replace(/^~(?=$|[\\/])/, os.homedir()));
if (!fs.existsSync(src)) { console.error('not found:', src); process.exit(1); }

let root = src;
let tmp = null;
if (fs.statSync(src).isDirectory()) {
  // allow pointing at a folder that contains the unzipped folder
  if (!fs.existsSync(path.join(src, 'footage.mp4')) && fs.existsSync(path.join(src, 'mistfall-render-output', 'footage.mp4'))) root = path.join(src, 'mistfall-render-output');
} else {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mistfall-colab-'));
  const r = spawnSync('unzip', ['-q', '-o', src, '-d', tmp], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('unzip failed'); process.exit(1); }
  root = fs.existsSync(path.join(tmp, 'footage.mp4')) ? tmp : path.join(tmp, 'mistfall-render-output');
  if (!fs.existsSync(root)) { console.error('could not find footage.mp4 inside the zip'); process.exit(1); }
}

const pub = path.join(EDITOR, 'public');
const audioDir = path.join(pub, 'audio');
const narrDir = path.join(audioDir, 'narration');
fs.mkdirSync(narrDir, { recursive: true });
const logDir = path.join(EDITOR, 'colab-log');
fs.mkdirSync(logDir, { recursive: true });
const say = (msg) => console.log(msg);

const footage = path.join(root, 'footage.mp4');
if (fs.existsSync(footage)) { fs.copyFileSync(footage, path.join(pub, 'footage.mp4')); say(`footage.mp4 → public/footage.mp4 (${(fs.statSync(footage).size / 1048576).toFixed(1)} MB)`); }
else say('! footage.mp4 not in the output folder');

const sound = path.join(root, 'soundscape.wav');
if (fs.existsSync(sound)) { fs.copyFileSync(sound, path.join(audioDir, 'soundscape.wav')); say('soundscape.wav → public/audio/soundscape.wav'); }
else say('! soundscape.wav not in the output folder');

let clips = 0;
const narrRoot = path.join(root, 'narration');
if (fs.existsSync(narrRoot)) {
  for (const f of fs.readdirSync(narrRoot)) {
    if (!f.endsWith('.wav')) continue;
    fs.copyFileSync(path.join(narrRoot, f), path.join(narrDir, f));
    clips++;
  }
}
say(`narration clips imported: ${clips}`);

for (const f of fs.readdirSync(root)) {
  if (f.startsWith('probe-') && f.endsWith('.png')) fs.copyFileSync(path.join(root, f), path.join(logDir, f));
}
if (fs.existsSync(path.join(root, 'capture.log'))) fs.copyFileSync(path.join(root, 'capture.log'), path.join(logDir, 'capture.log'));

if (tmp) fs.rmSync(tmp, { recursive: true, force: true });

// refresh the measured durations
const r = spawnSync(process.execPath, [path.join(HERE, 'prepare-audio.mjs')], { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status || 1);

const nm = path.join(EDITOR, 'node_modules');
say(nm ? '\nNext: npm run render   (in making-of/editor)' : '\nNext: npm install && npm run render   (in making-of/editor)');

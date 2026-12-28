#!/usr/bin/env node
/**
 * Measure the narration clips (and create silent placeholders for any that are missing),
 * then write src/narration.json — the timing table the editor reads.
 *
 *   node scripts/prepare-audio.mjs
 *
 * Sources: public/audio/narration/<id>.wav (real WAVs: from Colab TTS or your own recordings).
 * Missing clips get a silent WAV whose length is estimated from the line's word count, so the
 * whole film can be previewed before the Colab render exists. Placeholders are flagged in the
 * JSON and listed in the output; importing Colab output overwrites them with the real clips.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EDITOR = path.resolve(HERE, '..');
const PROJECT = path.resolve(EDITOR, '..', '..');
const LINES = JSON.parse(fs.readFileSync(path.join(PROJECT, 'making-of', 'voice', 'lines.json'), 'utf8'));
const NARR_DIR = path.join(EDITOR, 'public', 'audio', 'narration');
fs.mkdirSync(NARR_DIR, { recursive: true });

/** Read a PCM WAV's duration from its header (any bit depth / channel count). */
function wavSeconds(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let off = 12, fmt = null, dataSize = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === 'data') { dataSize = Math.min(size, buf.length - off - 8); break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt || dataSize === null || !fmt.rate) return null;
  return dataSize / (fmt.rate * fmt.channels * (fmt.bits / 8));
}

function writeSilentWav(file, seconds, rate = 24000) {
  const n = Math.max(1, Math.round(seconds * rate));
  const dataBytes = n * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii'); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii'); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii'); buf.writeUInt32LE(dataBytes, 40);
  fs.writeFileSync(file, buf);
}

const estimate = (text) => Math.max(1.7, text.split(/\s+/).filter(Boolean).length * 0.37 + 0.45);

const lines = {};
const placeholders = [];
const real = [];
for (const L of LINES.narration) {
  const rel = `audio/narration/${L.id}.wav`;
  const abs = path.join(EDITOR, 'public', rel);
  let seconds = null;
  if (fs.existsSync(abs)) seconds = wavSeconds(abs);
  if (seconds === null) {
    const est = estimate(L.text);
    writeSilentWav(abs, est);
    seconds = est;
    placeholders.push(L.id);
    lines[L.id] = { file: rel, seconds: +seconds.toFixed(3), text: L.text, placeholder: true };
  } else {
    real.push(L.id);
    lines[L.id] = { file: rel, seconds: +seconds.toFixed(3), text: L.text, placeholder: false };
  }
}

// which big media files exist — the components read these flags from narration.json
const footage = path.join(EDITOR, 'public', 'footage.mp4');
const sound = path.join(EDITOR, 'public', 'audio', 'soundscape.wav');
const story = JSON.parse(fs.readFileSync(path.join(EDITOR, 'story.json'), 'utf8'));
const stillSrcs = story.chapters.flatMap((c) => c.stills.map((s) => s.src.split('/').pop().replace(/\.[^.]+$/, '') + '.jpg'));
const missingStills = stillSrcs.filter((f) => !fs.existsSync(path.join(EDITOR, 'public', 'story', f)));
const assets = {
  footage: fs.existsSync(footage),
  soundscape: fs.existsSync(sound),
  stills: stillSrcs.length - missingStills.length,
  stillsMissing: missingStills,
};

const out = {
  generatedAt: new Date().toISOString(),
  source: placeholders.length ? 'placeholders + measured clips' : 'measured clips',
  assets,
  lines,
};
fs.writeFileSync(path.join(EDITOR, 'src', 'narration.json'), JSON.stringify(out, null, 2) + '\n');

const total = Object.values(lines).reduce((a, l) => a + l.seconds, 0);
console.log(`narration: ${real.length} measured clip(s), ${placeholders.length} placeholder(s), ${total.toFixed(1)} s of speech in total`);
if (placeholders.length) console.log('  placeholders (silent): ' + placeholders.join(' '));
console.log(`footage.mp4: ${assets.footage ? 'present (' + (fs.statSync(footage).size / 1048576).toFixed(1) + ' MB)' : 'MISSING — import the Colab output before rendering the full film'}`);
console.log(`soundscape.wav: ${assets.soundscape ? 'present' : 'MISSING — import the Colab output before rendering the full film'}`);
console.log(`story stills: ${assets.stills}/${stillSrcs.length}${missingStills.length ? ' (missing: ' + missingStills.join(', ') + ' — run scripts/prepare-stills.py)' : ''}`);
console.log('wrote src/narration.json');

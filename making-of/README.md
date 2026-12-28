# MistFall — making-of

A ~2½ minute making-of film: **Part 1** tells the story in six stages (the in-progress stills,
prepared into `editor/public/story/`, with verdict captions — what didn’t work, what was a pass,
what we agreed), **Part 2** is a
clean 60-second render of the valley with no interface at all, joined by the line
*“And this is where we are standing.”* The narration is the **`bm_lewis`** voice from Kokoro-82M
from start to end.

| Where | What runs there |
| --- | --- |
| **Laptop** | the Colab zip builder, the **Remotion edit** (`making-of/editor/`), the final MP4 (and optionally the voice recorder `making-of/voice/`) |
| **Colab free T4** | 60 s footage render (WebGPU in headless Chrome), offline procedural soundscape, Kokoro-82M narration in the `bm_lewis` voice — one clip per line |

```
mistfall-colab.zip ──► Colab T4 ──► footage.mp4 · soundscape.wav · narration/*.wav
                       (notebook)                    │
                                                     ▼  import-colab-output.mjs
story stills ──► Remotion editor (laptop) ──► out/mistfall-making-of.mp4
```

## 1 · The narrator voice (`bm_lewis`)

The 17 narration lines are spoken by **`bm_lewis`** — a deep, measured British voice from
**Kokoro-82M** (Apache-2.0 model, MIT-style ONNX runtime via `kokoro-onnx`, runs on CPU in about a
minute, no account and no voice sample needed). Colab cell 4 generates the clips.

Sixteen auditioned voices are in [`voices-samples/`](voices-samples/) — each clip reads three real
lines from the film:

```bash
python3 -m http.server 8790 --directory making-of/voices-samples
# open http://127.0.0.1:8790/ and click "Use this voice" under the one you like
```

To change the narrator, set `VOICE = '<id>'` in **cell 4** of the notebook (or run
`python making-of/tts/generate.py --engine kokoro --voice <id> --out …`). US female `af_*`, US male
`am_*`, UK female `bf_*`, UK male `bm_*` — the full list is printed by the script; the samples page
has the 16 curated ones.

**Prefer your own cloned voice instead?** Record the two-sentence sample with the recorder
(`node making-of/voice/serve.mjs` → `voice-sample.wav`, see [`voice/script.md`](voice/script.md))
and use the F5-TTS command kept as a comment at the bottom of cell 4 (`--sample …`), or Chatterbox
(`--engine chatterbox`). F5-TTS code is MIT, its weights CC-BY-NC (non-commercial); Chatterbox is
MIT. The recorder also has a tab to read individual narration lines yourself.

## 2 · Build the Colab zip

```bash
bash making-of/make-colab-zip.sh          # → making-of/mistfall-colab.zip (~1 MB)
```

It packs the app (`index.html`, `src/`, `public/`, lockfile), the capture driver, the TTS script,
`lines.json` and the notebook — not `node_modules`, `opencode/`, `artifacts/`, `voices-samples/` or the editor.

## 3 · Run the Colab notebook (free T4)

1. Open [Google Colab](https://colab.research.google.com) → **File → Upload notebook** →
   `making-of/colab-render.ipynb`.
2. **Runtime → Change runtime type → T4 GPU** → Save.
3. Upload `mistfall-colab.zip` (folder icon, left panel). Nothing else is needed.
4. Run the cells top to bottom:

| Cell | What it does | Time on a T4 |
| --- | --- | --- |
| 1 · Setup | Vulkan on the T4, Chrome stable, Node, unzip + `npm ci && npm run build` | 3–5 min |
| 2 · Probe | checks WebGPU + non-blank canvas, times frames, **picks 30 or 60 fps** (`60` if ≤ 0.30 s/frame); self-heals missing `node_modules`/`dist` | 1–2 min |
| 3 · Capture | renders every frame at 1920×1080, renders the soundscape offline, encodes `footage.mp4` (prints progress + ETA live) | 15–45 min |
| 4 · Narration | installs `kokoro-onnx`, generates `narration/<id>.wav` with **`bm_lewis`** | 1–2 min |
| 5 · Package | zips everything into `mistfall-render-output.zip` and downloads it | 1–2 min |

Each slow cell streams its log live. If the probe fails, **don’t run cell 3** — the notes at the
bottom of the notebook list fixes (Dawn adapter blocklist on NVIDIA 570+, missing `dist/`,
blank canvas, FPS override, runtime resets). All three failure modes hit during development are
already handled in the current zip: the Dawn flags
`--enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist --disable-dawn-features=disallow_unsafe_apis`
are in `collect.mjs`, the adapter request retries power preferences, and the probe/capture cells run
`npm ci` + `npm run build` when `node_modules`/`dist` went missing.

## 4 · Import and render on the laptop

```bash
node making-of/editor/scripts/import-colab-output.mjs ~/Downloads/mistfall-render-output.zip
cd making-of/editor
npm install            # first time only: Remotion + its headless Chrome
npm run render         # → out/mistfall-making-of.mp4 (1920×1080, H.264 + AAC)
```

`import-colab-output.mjs` copies `footage.mp4`, `soundscape.wav` and `narration/*.wav` into
`making-of/editor/public/`, keeps the probe images and `capture.log` in `editor/colab-log/`, measures
every clip and rewrites `src/narration.json` — the timeline is recomputed from real clip lengths, so
chapter and beat timing follow the narration automatically.

### Preview without Colab output

```bash
cd making-of/editor
npm run studio            # Remotion Studio in the browser — pick MakingOf or PartOne
npm run render:part1      # story only, no footage needed → out/mistfall-making-of-part1.mp4
npm run stills            # a JPEG per story still + title, cue, footage slot, end card → out/stills/
```

Until the Colab output is imported, missing narration clips are silent placeholder WAVs (length
estimated from the word count; the film shows a small “preview build” badge), and Part 2 shows a
placeholder card with these same instructions instead of crashing. `npm run audio` re-measures
`public/audio/narration/` and regenerates `src/narration.json` at any time.

## How the film is put together

- **`editor/story.json`** — the edit, all in one file: chapters, `lines` (ids from `lines.json`),
  stills with `caption` + `tone` (`fail` ✕ Didn’t work · `mid` ↻ A pass · `ok` ✓ Agreed), the footage
  beats, the end card. Change a caption or swap a still and re-render. The 37 prepared stills in
  `editor/public/story/` (1600×900 JPEG) are committed, so rendering works in a fresh clone;
  `python3 scripts/prepare-stills.py` only needs to be re-run if you change a still’s `src` in
  `story.json` — it then reads the raw development screenshots (`opencode/`, `artifacts/`), which are
  not part of the repository.
- **`editor/src/timeline.js`** — computes every start time: chapter length = lead 0.8 s + narration
  clips + 0.38 s gaps + tail 0.9 s (at least the chapter’s `minDuration`); in Stage 6 the last still
  holds the cue line. Footage = 60 s with narration at 1.0 / 9.3 / 17.9 / 27.6 / 43.4 / 56.2 s; end
  card = 4 s.
- **Part 1** — title card, then one chapter per stage: full-bleed stills with a slow Ken Burns move
  and crossfades, a persistent “STAGE 0N · title” header, still counter and progress bars, a verdict
  chip + caption per still, and the cue line centred over the last still.
- **Part 2** — `footage.mp4` muted over `soundscape.wav` (separate audio, fades at both ends) plus
  the footage narration lines and soft lower-third captions. No controls or UI are in the picture.
- **Narration** — one `<Audio>` per line, placed by start time; nothing is baked into the footage, so
  re-timing is free.

### The 60-second footage timeline (`src/capture.js` → `BEATS`)

| t (s) | beat |
| --- | --- |
| 0.0 | golden-hour hero (opening view) |
| 6.5 | fly to lakeside rocks (2.4 s) |
| 15.0 | fly to the plunge (2.6 s) |
| 19.6 / 22.0 | rainbow off, then back on |
| 24.0 | fly to the lily pond (2.4 s) |
| 27.5 | rain on · 32.0 fly to the meadow (2.8 s) · 36.2 rain off |
| 40.0 | fly to the valley overlook (3.0 s) |
| 43.0 / 46.6 / 50.0 | dusk 0.38 → blue hour 0.70 → moonlit night 1.0 |
| 53.5 | fly back to the golden-hour hero view, held to 60.0 |

A slow drift (0.011 rad/s) keeps every held view alive. Capture mode (`?capture=1`) hides the HUD and
steps the world by exactly `1/fps`, so the same timeline gives the same frames at 30 or 60 fps.

## Folder map

| Path | Role |
| --- | --- |
| `voice/` | `index.html` + `serve.mjs` recorder (optional own voice), `lines.json` (sampling sentences + 17 narration lines), `script.md` |
| `voices-samples/` | 16 Kokoro voice auditions (`index.html` + `audio/<voice>.mp3` + `samples.json`) |
| `capture/collect.mjs` | headless-Chrome driver: `--mode probe · frames · audio · encode · all` |
| `tts/generate.py` | narration generator: Kokoro preset voice (`--engine kokoro --voice bm_lewis`) or F5-TTS / CLI / Chatterbox cloning (`--sample`); `--only`, `--seed`, `--skip-existing` |
| `tts/kokoro_preview.py` | builds the `voices-samples/` audition clips |
| `colab-render.ipynb` | the Colab T4 notebook (setup, probe, capture, narration, package) |
| `make-colab-zip.sh` | builds `mistfall-colab.zip` |
| `editor/` | Remotion project (`story.json`, `src/`, `scripts/`), prepared story stills in `public/story/`, output in `editor/out/` (ignored) |
| `../../src/capture.js` | capture API + footage timeline, lazily loaded only with `?capture=1` |

## Troubleshooting

- **`Cannot find package 'playwright-core'` in Colab** — `/content/mistfall/node_modules` is missing
  or incomplete (new runtime, or the zip was only partially unzipped). The probe/capture cells now
  self-heal (`ensure_project()` runs `npm ci` and `npm run build` when needed); otherwise run
  `!cd /content/mistfall && npm ci --include=dev && npm run build`.
- **`built app not found: …/dist/index.html`** (or the probe heartbeat shows `app:false`, empty
  title/body) — `npm run build` never completed, so there is no `dist/` to serve. Run
  `!cd /content/mistfall && npm ci --include=dev && npm run build` and check it prints `built in …`.
- **Colab page shows "No compatible GPU adapter"** (`requestAdapter()` returns null although the T4 is
  visible in `vulkaninfo`) — Chrome's Dawn engine has its own adapter blocklist that rejects NVIDIA
  drivers 570+ (Colab now ships 580). `collect.mjs` lifts it with
  `--enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist --disable-dawn-features=disallow_unsafe_apis`
  (plus `--disable-gpu-sandbox`), and the app retries the adapter request with high/default/low power
  preference. If you launch Chrome by hand, pass those flags.
- **Colab probe says the canvas is blank** — Chrome on Colab sometimes loses WebGPU canvas
  presentation with headless Vulkan. Re-run setup once (check `vulkaninfo --summary` shows the T4),
  then read the notebook notes. Local headless Chrome (software Vulkan) renders non-blank frames
  with the same flags, just slowly (~0.4 s/frame at 960×540).
- **Re-render only some narration lines** — `python making-of/tts/generate.py --engine kokoro --voice bm_lewis --out … --only cue footage-2`
  then re-run cell 5 and import again (or copy the WAVs into `editor/public/audio/narration/` and `npm run audio`).
- **A line sounds too slow/fast for its slot** — re-generate with another `--seed`, or edit the
  text; the timeline adapts when `import-colab-output.mjs` / `npm run audio` is run again.
- **Change the join line or any narration text** — edit `making-of/voice/lines.json`, rebuild the zip,
  regenerate narration (cell 4); the editor reads the text and clip lengths from `narration.json` on import.
- **Different fps** — the editor always outputs 30 fps; the footage is 30 or 60 fps, both play in
  real time for 60 s, so nothing else changes.

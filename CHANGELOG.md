# Changelog

All notable changes to MistFall are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Low-FPS film fallback** ([`src/filmFallback.js`](src/filmFallback.js), `CONFIG.fallback`): after a
  5 s warm-up the app averages render throughput over 4 s windows; below 10 fps it pauses the loop
  and the soundscape (without changing saved mute/volume), opens **MistFall — The Making of** from
  the Internet Archive in a dialog, and offers **Try MistFall anyway** / `Esc` to resume the valley
  for the rest of the page load.
- Devices without WebGPU get a **▶ Watch the making-of film instead** button on the error card.
- URL switches `?film=1` (skip WebGPU, open the film immediately), `?fallback=0` (disable the
  watchdog) and `?fpsmin=<n>` (override the threshold for testing). `?capture=1` still wins over
  `?film=1`.
- Live demo links in the README: <https://great-waterfall.devs.surf/> (devs.surf, primary) and
  <https://mistfall-ten.vercel.app> (Vercel).
- `soundscape.pause()` / `soundscape.resume()` — suspend and resume the AudioContext without
  touching `localStorage`.

- **Film loading scene**: while the Internet Archive embed loads, the film stage shows the hero still
  behind a dark scrim with a gold spinner and “Loading the film” status copy (`role="status"`). The
  copy changes after 7 s (slow connection) and 22 s (points at the direct Archive button), and the
  scene fades out on the iframe's `load` event. Backdrop bundled as `src/assets/film-still.jpg`.
- **Site metadata**: canonical URL, description, author, keywords and robots tags; Open Graph
  (`og:image` 1200×630 `public/og.jpg`, `og:video` for the film) and Twitter `summary_large_image`
  card; JSON-LD for `WebSite`, `SoftwareSourceCode` and `VideoObject`; `public/robots.txt` and
  `public/sitemap.xml`; `docs/screenshots/film-itemimage.jpg` ready to upload as the film's Internet
  Archive thumbnail. Documented in the README and `docs/PUBLISHING.md#site-metadata--link-previews`.

### Changed

- README film poster now links to the Internet Archive item
  (<https://archive.org/details/mistfall-uzairdeveloper223>); `tools/set-video-url.mjs` canonicalises
  Internet Archive storage-node and `/download/` URLs to the item's details page.
- Keyboard shortcuts are ignored while the film fallback dialog is open.

## [0.1.0] - 2026-12-28

First public release: the complete valley, the making-of film pipeline and the repository.

### Added — the valley

- **Stage 1 · Terrain, camera, sky** — procedural hero cliff, valley and boulders; baked rock PBR
  texture set with triplanar parallax-occlusion mapping and whiteout normals; authored camera rig
  and the single-source [`src/config.js`](src/config.js).
- **Stage 2 · Water** — TSL pond, stream and plateau brook with shared wave bands, Fresnel, sky
  reflection and Beer–Lambert absorption; 128² GPU compute ripple simulation; ballistic waterfall
  ribbon with whitewater shader and mist.
- **Stage 3 · Forest** — queue-based tree generator; 53 oak, birch, spruce and blossom trees with
  wind and backlit leaves; 8,116 grass clumps, 1,100 flowers, 620 reeds, 280 ferns, lily pads and
  blooms; 62 hanging cliff-vine strands; one travelling gust field shared by GPU and CPU.
- **Stage 4 · Life and weather** — rain envelope with wet surfaces and ripple impulses; 1,300 rain
  streaks, 190 splashes, petals, leaves, pollen, fireflies and plunge spray; 9 koi, 22 butterflies
  in 5 species, 7 dragonflies and 9 circling birds.
- **Stage 5 · Light and lens** — procedural TSL golden-hour sky with drifting cumulus, Belt of
  Venus and sun disc; day–night blend with stars and moon; mist rainbow; single `RenderPipeline`
  with GTAO, god rays, depth of field, bloom, ACES tone mapping, auto exposure and display grading.
- **Stage 6 · Sound and controls** — procedural Web Audio soundscape (waterfall, brook, leaf wind,
  birdsong, rain, pond); six authored viewpoints with eased flights and auto-tour; day–night
  slider; photo mode; hide-UI; resolution selector; effect toggles; keyboard shortcuts.

### Added — making-of film

- `?capture=1` deterministic capture timeline and headless-Chrome driver
  (`making-of/capture/collect.mjs`) for 60 s of UI-free 1920×1080 footage plus an offline-rendered
  soundscape.
- Colab T4 notebook (`making-of/colab-render.ipynb`) that renders footage, soundscape and
  narration in one run and packages them into `mistfall-render-output.zip`.
- Narration with the **Kokoro-82M** voice `bm_lewis` via `kokoro-onnx`
  (`making-of/tts/generate.py --engine kokoro`), with 16 audition clips in
  `making-of/voices-samples/`; optional F5-TTS / Chatterbox voice cloning from a browser recording.
- Remotion editor (`making-of/editor/`) producing the 2 min 19 s film: six story chapters with
  verdict captions, the 60 s footage with captions, and an end card.
- Runbook in [`making-of/README.md`](making-of/README.md) and build log in
  [`docs/BUILD_LOG.md`](docs/BUILD_LOG.md).

### Added — repository

- README with real screenshots from the T4 render and the film, MIT [`LICENSE`](LICENSE),
  [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md),
  [`SECURITY.md`](SECURITY.md).
- GitHub Actions: build check (app + editor audio pipeline) and GitHub Pages deployment.
- Issue forms, pull-request template, `.editorconfig`, `.gitattributes`, `.gitignore` guards
  against committing media.
- Film poster and [`docs/PUBLISHING.md`](docs/PUBLISHING.md) plus `tools/set-video-url.mjs` for
  hosting the film externally.

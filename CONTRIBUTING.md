# Contributing to MistFall

Thanks for wanting to make the valley better. Bug reports, performance fixes, visual improvements,
docs and making-of tweaks are all welcome. This guide explains how the project is put together and
what a good pull request looks like here.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). For security issues,
please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Ways to help

- **Report a bug** — use the issue form and include browser, GPU, console output and a screenshot.
- **Improve the valley** — lighting, water, vegetation, creatures, post-processing, audio, UI.
- **Performance** — fewer draw calls, cheaper shaders, better frame pacing on integrated GPUs.
- **Making-of** — narration, edit, captions, the Colab notebook or the Remotion editor.
- **Docs** — this README, the making-of runbook, screenshots.

## Ground rules

These keep the project what it is:

1. **Three.js stays pinned at `0.185.1`.** The renderer is `WebGPURenderer` with TSL and compute
   only. Do not add a WebGL fallback or a second rendering path.
2. **Everything is procedural.** No 3D models, image textures, fonts or audio files are added to the
   app. The only external asset is the CC0 HDRI used as a lighting probe; any new external asset must
   be CC0 (or equivalently permissive), and its source and licence must be added to
   [`public/assets/CREDITS.md`](public/assets/CREDITS.md).
3. **ES modules, plain JavaScript.** No TypeScript, no transpiler plugins. `src/config.js` is the
   single source of truth for tunables — add settings there, not as literals in a shader.
4. **The console stays clean.** No errors, no new warnings. `?capture=1` must keep producing
   deterministic frames and `?noao=1`, `?nogodrays=1`, `?nodof=1`, `?nobloom=1`, `?nograde=1`,
   `?noautoexp=1` must keep working.
5. **No large media in git.** Videos, WAVs, ZIPs, `dist/`, `node_modules/`, `artifacts/` and
   `opencode/` are ignored on purpose. Screenshots for a PR can be attached to the PR itself.
6. **Keep the HUD honest.** UI copy should describe what the code actually does.

## Development setup

You need **Node 20 or newer** (built on Node 22) and a browser with **WebGPU** — current desktop
Chrome or Edge is the recommended target. Hardware acceleration must be on.

```bash
git clone https://github.com/uzairdeveloper223/MistFall.git
cd MistFall
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle in dist/
npm run preview    # serves dist/ at http://localhost:4173
```

The app has no backend, no environment variables and no secrets.

## Where things live

| Path | What it does |
| --- | --- |
| `src/config.js` | every tunable: seed, render, terrain, water, vegetation, sky, camera presets |
| `src/main.js` | WebGPU boot, adapter check, builds the six stages in order, render loop |
| `src/terrain/` | cliff and valley meshes, rock texture bake, TSL rock material, boulders, layout |
| `src/water/` | pond/stream/brook meshes and material, waterfall ribbon, compute ripple sim |
| `src/vegetation/` | tree generator, species, placement, wind field, vines, ground cover |
| `src/particles/` + `src/creatures/` | weather envelope, rain, petals, spray, fireflies, koi, birds, insects |
| `src/atmosphere/` + `src/sky.js` + `src/post/` | TSL sky, day–night blend, mist rainbow, post pipeline |
| `src/audio/` | procedural Web Audio soundscape (no samples) |
| `src/ui/` + `src/camera.js` + `src/style.css` | camera director, viewpoints, HUD, settings panel, photo mode |
| `src/capture.js` | `?capture=1` timeline used by the making-of renderer |
| `making-of/` | Colab T4 render driver, narration (Kokoro), Remotion editor, notebook |
| `docs/` | [build log](docs/BUILD_LOG.md), [film publishing guide](docs/PUBLISHING.md), screenshots |
| `tools/` | small repo maintenance scripts |

[`docs/BUILD_LOG.md`](docs/BUILD_LOG.md) records what each stage implemented and how it was
verified — a good read before changing a subsystem.

## Before you open a pull request

1. **Build it.** `npm run build` must succeed with no new warnings.
2. **Look at it.** Open the production preview (or dev server), check the console is clean, and walk
   through: all six viewpoints (`1`–`6`), auto-tour (`T`) and taking the camera back, rain (`R` /
   settings switch), the daylight slider, one effect toggle, resolution change, photo mode (`P`) and
   hide UI (`H` / `Esc`).
3. **Try a combination:** `?rain=0.8&night=0.55` and `?capture=1` (HUD hidden, no fatal errors).
4. **Attach evidence for visual changes.** Before/after screenshots (or a short clip) make review
   much faster. For shader changes, mention the frame time or draw calls you measured if you can.
5. **Update the docs that care:** `README.md` for user-facing changes, `making-of/README.md` for the
   film pipeline, `CHANGELOG.md` under `Unreleased`.

If a change touches many systems or reworks a stage, open an issue first so we can agree on the
approach before you spend time on it.

## Style

- Two-space indentation, single quotes, semicolons, ES modules (matches the existing code).
- Small focused commits, imperative subject lines (`feat(water): …`, `fix(post): …`,
  `perf(trees): …`, `docs: …`). Explain *why* in the body when it is not obvious.
- Comment the non-obvious: formulas, shader tricks, ordering constraints, GPU limits.
- No commented-out code or leftover debug logging in a PR.

## Making-of changes

The film has its own runbook: [`making-of/README.md`](making-of/README.md). If you change narration
text, edit `making-of/voice/lines.json`, regenerate the zip with `bash making-of/make-colab-zip.sh`
and re-run Colab cell 4. Never commit `footage.mp4`, the narration WAVs, the soundscape or the
rendered film — the editor regenerates placeholders and the media come from Colab.

The post-production editor lives in `making-of/editor/` (`npm install && npm run studio`). It is a
separate npm project from the app, so run its commands from that folder.

## Licence

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).

<!--
Thanks for contributing to MistFall! Keep the summary short — the checklist is what reviewers check first.
-->

## Summary

<!-- What does this change, and why? -->

## Type

- [ ] Bug fix
- [ ] New feature / visual improvement
- [ ] Performance
- [ ] Making-of pipeline / editor
- [ ] Documentation / repository
- [ ] Refactor (no behaviour change)

## How it was tested

<!-- Browser + GPU, dev or preview, what you clicked/pressed, and anything you measured. -->

- Browser / GPU:
- Checked:
  - [ ] `npm run build` succeeds without new warnings
  - [ ] Console is clean
  - [ ] Viewpoints `1`–`6`, auto-tour (`T`) and taking the camera back
  - [ ] Rain (`R`), daylight slider, one effect toggle, resolution change
  - [ ] Photo mode (`P`), hide UI (`H`), `Esc`
  - [ ] `?rain=0.8&night=0.55` and `?capture=1` still behave
  - [ ] Editor changes: `npm run audio` (and `npm run studio` / `npm run stills`) still work

## Screenshots / measurements

<!-- Before/after images or a short clip for visual changes; frame time, draw calls or triangle counts for shader/perf changes. -->

## Checklist

- [ ] Three.js stays pinned at `0.185.1`; WebGPURenderer + TSL only, ES modules
- [ ] Everything new is procedural (or a CC0 asset credited in `public/assets/CREDITS.md`)
- [ ] No large media committed (`.mp4`, `.wav`, `.zip`, `dist/`, `node_modules/`, `artifacts/`, `opencode/`)
- [ ] Docs updated where needed (`README.md`, `making-of/README.md`, `docs/BUILD_LOG.md`, `CHANGELOG.md`)
- [ ] I agree my contribution is licensed under the [MIT License](https://github.com/uzairdeveloper223/MistFall/blob/main/LICENSE)

# MistFall — voice script

Open **`recorder.html`** in the browser through the tiny local server (the microphone does not work from `file://`):

```bash
node making-of/voice/serve.mjs
# → open http://localhost:8787/
```

Nothing is uploaded: recording, trimming, normalising and WAV conversion all happen in the browser.

## 1 · Cloning sample (record this first)

Read the two sentences below **back to back, in one take**, at a relaxed pace (~9–11 s total — F5-TTS clips references longer than ~12 s).
The same text is sent to the TTS engine as the reference transcript, so avoid skipping or changing words.

> 1. Golden light settles on the water, and the evening mist drifts through the trees.
> 2. Every ripple and every sound in this valley was grown from code.

Press **Stop** when you finish → the take appears below the button → check the notes (duration, peak, clipping)
→ **Download voice-sample.wav** → upload that file to Colab when the notebook asks for it.

If a take is too short (< 7 s), too quiet, or clipped, just record again — takes are kept so you can compare.

## 2 · Narration lines (optional — only if you prefer your own voice over TTS)

The plan is: Colab clones your voice from the sample and speaks the lines below. If you would rather read
them yourself, record each line on tab 2 and keep the downloaded `line-<id>.wav` files
(`making-of/editor/public/audio/narration/`).

| id | where | text |
| --- | --- | --- |
| `intro-1` | Part 1 · opening | This is MistFall — a waterfall valley that exists only as code. |
| `intro-2` | Part 1 · opening | We built it in six stages, and not every attempt survived. |
| `stage1-a` | Stage 1 · terrain | We started with the terrain. The first render came back completely blank. |
| `stage1-b` | Stage 1 · terrain | Then came the sculpting, pass after pass, until the hero cliff felt right. |
| `stage2-a` | Stage 2 · water | The water was harder. The early attempts looked flat, and the plunge took several tries. |
| `stage3-a` | Stage 3 · forest | Next we planted a forest: fifty-three trees and thousands of grass clumps, all grown from code. |
| `stage4-a` | Stage 4 · life | Then the living things. Petals, fireflies, koi, butterflies, and rain that changes the whole valley. |
| `stage5-a` | Stage 5 · light | The sky went through its own versions before the light settled. |
| `stage5-b` | Stage 5 · light | And with bloom, depth of field or grading switched off, the difference was obvious. |
| `stage6-a` | Stage 6 · sound & controls | Finally, sound and controls: a rain switch, six viewpoints, a slow tour, and a day that turns into night. |
| `cue` | **the join** | And this is where we are standing. |
| `footage-1` | Part 2 · rendered footage | Everything from here on is rendered straight from the project. No interface, just the valley. |
| `footage-2` | Part 2 · rendered footage | Standing by the lake, watching the blossom and the spray. |
| `footage-3` | Part 2 · rendered footage | Closer to the plunge, the air is full of mist. |
| `footage-4` | Part 2 · rendered footage | Then the rain arrives, and changes the light, the water, and the sound. |
| `footage-5` | Part 2 · rendered footage | Afternoon turns to dusk, then blue hour, and finally a moonlit night. |
| `footage-6` | Part 2 · rendered footage | MistFall. Built in the browser, one stage at a time. |

`cue` is the last line of Part 1; the 60-second rendered footage follows it. `footage-1` … `footage-6` are
placed over the footage by the editor at fixed times (see `editor/src/timeline.js`), so they should be read
fairly evenly and not rushed.

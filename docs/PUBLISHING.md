# Publishing & hosting

This guide covers the two things that live **outside** the repository:

1. the making-of film (uploaded to a free host, linked from the README), and
2. the live demo (a static deploy of the built app).

Everything else — source, screenshots, poster, story stills, voice samples — is in git.

## What lives where

| Thing | Size | Where it lives | Why |
| --- | --- | --- | --- |
| App source, making-of pipeline, docs | ~20 MB | **this repository** | small, reviewable, diffable |
| Screenshots, poster, six build-stage stills | ~4 MB | `docs/screenshots/` | so the README and film page work without external media |
| Prepared story stills (37 JPEGs) | ~9 MB | `making-of/editor/public/story/` | lets anyone re-render the film |
| Sixteen audition voice clips | ~3 MB | `making-of/voices-samples/audio/` | lets anyone compare narrator voices |
| 60 s footage, soundscape, narration WAVs, Colab bundle, final film | 400 MB+ | **not in git** — regenerated | binaries do not belong in a source repo |
| Rendered making-of film (236 MB, 2 min 19 s) | 236 MB | **free external host** (below) | streamed/embedded, linked from the README |

`.gitignore` blocks `*.mp4`, `*.mov`, `*.webm`, `*.wav`, `*.zip` and the scratch folders, so none of
the generated media can be committed by accident.

## Watch the film

The README shows the poster (`docs/screenshots/making-of-poster.jpg`) which links to wherever the
film is hosted. Until you upload it that link points here. The film is the [MistFall making-of
render](https://github.com/uzairdeveloper223/MistFall/tree/main/making-of): 2 min 19 s, 1920×1080,
30 fps, H.264 + AAC — Part 1 tells the story in six stages, Part 2 is 60 seconds of the valley
without any interface, narrated by Kokoro-82M voice `bm_lewis`.

### 1 · Upload the film (pick one free host)

| Host | Cost | Link you get | Notes |
| --- | --- | --- | --- |
| **YouTube — Unlisted** (recommended) | free | `https://youtu.be/<id>` | Handles 236 MB easily, streams everywhere, embeddable, comments/analytics if you want them. "Unlisted" means only people with the link (your README) can watch. |
| **Internet Archive** | free | `https://archive.org/details/<item>` | Non-profit, permanent, direct MP4 download + built-in player. Takes a few minutes to derive the stream. Best if you want no platform account at all. |
| **Streamable** | free | `https://streamable.com/<id>` | Fast, no-frills video hosting with clean embeds; free tier has limits (10 min per video) — the film is 2:19. |

<details>
<summary><strong>YouTube — step by step</strong></summary>

1. Go to [studio.youtube.com](https://studio.youtube.com) → **Create → Upload videos**.
2. Pick `making-of/editor/out/mistfall-making-of.mp4` (after rendering it locally — see
   [`making-of/README.md`](../making-of/README.md)).
3. **Details** — title: `MistFall — The Making of`. Paste the description below. Add the poster
   (`docs/screenshots/making-of-poster.jpg`) as the thumbnail.
4. **Audience** — "No, it's not made for kids". **Next** through Video elements, Checks, Visibility.
5. **Visibility** — choose **Unlisted** (or Public if you want it discoverable), then **Save**.
6. Copy the link (`https://youtu.be/…`) and run `set-video-url` in step 2.

Ready-to-paste description:

```text
MistFall — The Making of (2:19)

A waterfall valley that exists only as code — built in six stages with Three.js WebGPU and TSL,
rendered on a free Colab T4, edited with Remotion.

0:00 Part 1 — six stages: what failed, what survived
1:14 Part 2 — 60 seconds of the valley, no interface
2:14 End card

Code: https://github.com/uzairdeveloper223/MistFall
Narration: Kokoro-82M voice "bm_lewis" (Apache-2.0)
Sound: 100% procedural soundscape rendered by the engine itself — no samples.

Made by Uzair Mughal
https://uzair.is-a.dev · https://github.com/uzairdeveloper223
```

</details>

<details>
<summary><strong>Internet Archive — step by step</strong></summary>

1. Sign in at [archive.org](https://archive.org) and open **Upload**.
2. Upload `mistfall-making-of.mp4` together with `making-of-poster.jpg` (rename it
   `mistfall-making-of.jpg` so it becomes the item thumbnail) and a short `README.txt` or
   `description.txt`.
3. Title: `MistFall — The Making of`; Creator: `Uzair Mughal`; License: `Creative Commons
   Attribution 4.0` (or "Public Domain" if you prefer); Language: English.
4. Publish the item, wait for the MP4 derivative to finish ("Derive" task), then open
   `https://archive.org/details/<your-item>` and paste that URL in step 2.

</details>

### 2 · Point the README at the video

```bash
node tools/set-video-url.mjs https://youtu.be/XXXXXXXXXXX
git diff README.md          # the poster + "Watch" links change, nothing else
git commit -am "docs: link the making-of film" && git push
```

The script understands YouTube (`youtu.be`, `watch?v=`, `shorts/`, `live/`, `embed/`), Internet
Archive, Streamable and Vimeo links and canonicalises them for you; any other `https://` URL works
too. Run `node tools/set-video-url.mjs` with no arguments to see the current link, or `--reset` to
go back to the placeholder. The only thing it edits is the block between the `watch:start` and
`watch:end` markers in `README.md`.

Verify the result in a private/incognito window: the poster must show, and clicking it must open
the film without a sign-in prompt.

> > The film is currently hosted at <https://archive.org/details/mistfall-uzairdeveloper223>; the README
> poster links there and the low-FPS fallback embeds `https://archive.org/embed/mistfall-uzairdeveloper223`.

> The film file itself should also be attached to the GitHub release (optional): `gh release upload
> v0.1.0 making-of/editor/out/mistfall-making-of.mp4` gives people a direct download without
> touching git history. Never `git add` it.

## Publishing the live demo

The app is a plain static site (`npm run build` → `dist/`), so any static host works.

### Where it is live

| Host | URL | Role |
| --- | --- | --- |
| **devs.surf** | **<https://great-waterfall.devs.surf/>** | Primary — set as the repository's **Website** field and linked from the README |
| **Vercel** | <https://mistfall-ten.vercel.app> | Mirror — deploys from `main` through `vercel.json` |

The devs.surf subdomain is `great-waterfall` on purpose: the first choice, `mistfall`, was rejected
under their terms (likely a name collision), and the project name stayed in the path of the app
itself. Both hosts serve the same static bundle, so a push to `main` updates both; the low-FPS
film fallback (below) ships with the next deploy.

### Vercel (configured in `vercel.json`)

1. [vercel.com/new](https://vercel.com/new) → **Import Git Repository** →
   `uzairdeveloper223/MistFall`.
2. Framework preset **Vite** is detected; build command `npm run build`, output directory `dist` —
   already declared in [`vercel.json`](../vercel.json), so you can accept the defaults.
3. **Deploy**. Every push to `main` now redeploys automatically.
4. To point the repository's **Website** field at a different URL:
   `gh repo edit uzairdeveloper223/MistFall --homepage https://your-url`.

### Site metadata & link previews

Everything crawlers and chat apps read lives in [`index.html`](../index.html) and `public/`:

| What | Where | Value / note |
| --- | --- | --- |
| Canonical URL | `index.html` → `<link rel="canonical">` | `https://great-waterfall.devs.surf/` |
| Description, author, keywords, robots | `index.html` → `<meta name>` | also used by search engines |
| Open Graph | `index.html` → `og:title`, `og:description`, `og:url`, `og:image` (1200×630), `og:video` (the film MP4 on the Internet Archive) | used by Discord, Telegram, Slack, WhatsApp, Facebook, LinkedIn… |
| Twitter / X card | `index.html` → `twitter:card=summary_large_image`, `twitter:title`, `twitter:description`, `twitter:image` | large image card |
| Link-preview image | [`public/og.jpg`](../public/og.jpg) (1200×630, ≈ 176 KB) served at `/og.jpg` | cropped from the real T4 hero frame; referenced by absolute URL |
| Structured data (JSON-LD) | `index.html` → `WebSite`, `SoftwareSourceCode`, `VideoObject` | repo, licence, author and the film's duration, thumbnail, embed and content URLs |
| Crawlers | [`public/robots.txt`](../public/robots.txt), [`public/sitemap.xml`](../public/sitemap.xml) | allow all; sitemap lists the canonical URL |

If the **primary host ever changes**, update the absolute `great-waterfall.devs.surf` URLs in
`index.html` (canonical, `og:url`, `og:image`, `og:video`, `twitter:image`, JSON-LD), `public/robots.txt`
and `public/sitemap.xml`, then re-check a preview (for example `https://www.opengraph.xyz/` or
Discord's link embed). The `og:image` and `twitter:image` URLs must be absolute — they cannot be
relative to the page — and the image must be reachable at that URL once the site is deployed
(`curl -I https://great-waterfall.devs.surf/og.jpg` → `200 image/jpeg`).

### Slow devices: the film fallback

The app ships with its own safety net for weak GPUs (`src/filmFallback.js`, tunables in
`CONFIG.fallback` in `src/config.js`). It does not depend on the host:

- After a 5 s warm-up, render throughput is averaged over 4 s windows for about 50 s. A window below
  **10 fps** pauses the loop and the soundscape and opens **MistFall — The Making of** in a dialog,
  embedded from `https://archive.org/embed/mistfall-uzairdeveloper223`.
- If the device has no WebGPU at all, the error card's **▶ Watch the making-of film instead** button
  opens the same dialog.
- `?film=1` skips WebGPU and opens the film immediately; `?fallback=0` disables the watchdog;
  `?fpsmin=<n>` overrides the threshold for testing. `?capture=1` always wins over `?film=1`, so the
  making-of capture pipeline is unaffected.

While the Archive embed loads, the stage shows a loading scene: the bundled hero still
(`src/assets/film-still.jpg`, hashed by Vite) behind a dark scrim with a spinner and a status line.
After 7 s without the iframe's `load` event the line switches to a slow-connection note; after 22 s it
points at **Open on the Internet Archive**. The scene fades out when the embed loads and resets the
next time the dialog opens. To restyle it, edit `.film-loading` in `src/style.css`; the copy lives in
`LOADING_COPY` at the top of `src/filmFallback.js`.

The embed URL lives in `CONFIG.fallback.embed` and the link targets in `CONFIG.fallback.details` —
change both if the film ever moves to another Internet Archive item. To set the film's **thumbnail /
poster on the Internet Archive**, upload one JPEG to the existing item with a filename ending in
`_itemimage.jpg` (see below) — no need to re-upload the video.

#### Film thumbnail on the Internet Archive

The item at <https://archive.org/details/mistfall-uzairdeveloper223> currently has no image file, so
search results, the details page and the embedded player show a black poster. To fix it:

1. Open the item page → **Edit** → **Change the files / Upload files** (or the upload form on the item).
2. Upload [`docs/screenshots/film-itemimage.jpg`](../docs/screenshots/film-itemimage.jpg) and name it
   `mistfall_itemimage.jpg` — the `_itemimage.jpg` suffix is what tells the Internet Archive to use it
   as the item image. (Any JPEG/PNG works; 16:9 suits the player.)
3. Wait a minute, then check `https://archive.org/services/img/mistfall-uzairdeveloper223` — it should
   return the image instead of redirecting to `notfound2x.png`. The embed player picks it up as its
   poster.

From the command line (after a one-time `ia configure` with your archive.org login):

```bash
ia upload mistfall-uzairdeveloper223 docs/screenshots/film-itemimage.jpg --remote-name mistfall_itemimage.jpg
```

### GitHub Pages

A manual workflow is included ([`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml)) —
it only runs when you ask it to, so pushes do not fail while Pages is switched off. Enable Pages
once under **Settings → Pages → Build and deployment → Source: GitHub Actions**, then run it:

```bash
gh workflow run deploy-pages.yml
```

The app is then published at `https://uzairdeveloper223.github.io/MistFall/`. `vite.config.js` uses
a relative `base`, so it works from any sub-path. Re-run the workflow after app changes.

### Anywhere else

Upload the contents of `dist/` to Netlify, Cloudflare Pages, Surge, an S3 bucket, or your own
server. No environment variables, no server code, no rewrites needed (there is only one page).

## Release checklist

```bash
# 1. everything green locally
npm ci && npm run build
(cd making-of/editor && npm ci && npm run audio)

# 2. tag and release
git tag -a v0.1.0 -m "MistFall 0.1.0"
git push origin main --tags
gh release create v0.1.0 --title "MistFall 0.1.0" --generate-notes
```

- [ ] CI is green on `main`
- [ ] README poster link opens the externally hosted film (incognito test)
- [ ] Live demo URLs in the README respond and serve the newest build
      (`https://great-waterfall.devs.surf/` and `https://mistfall-ten.vercel.app/`)
- [ ] Live demo URL is in the repository's **Website** field
- [ ] Fallback dialog loads the film on both hosts: open `…?film=1` and confirm the Archive player
      appears; open `…?fallback=0` and confirm the valley runs without the watchdog
- [ ] GitHub Pages (if used) serves the app
- [ ] Repository topics set: `threejs`, `webgpu`, `tsl`, `procedural-generation`, `creative-coding`,
      `shaders`, `vite`, `remotion`
- [ ] No media slipped into git: `git ls-files | grep -E '\.(mp4|mov|wav|zip)$'` prints nothing

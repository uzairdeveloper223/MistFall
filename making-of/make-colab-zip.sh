#!/usr/bin/env bash
# Build mistfall-colab.zip — the minimal project the Colab T4 notebook needs.
#
#   bash making-of/make-colab-zip.sh
#
# Included: the app source + lockfile (Colab runs `npm ci && npm run build`), public/ (HDRI),
#           the capture driver, the TTS script, the narration texts and the notebook.
# Excluded: node_modules, dist, opencode/, artifacts/, the Remotion editor and the recorder UI.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="$ROOT/making-of/mistfall-colab.zip"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

for item in index.html package.json package-lock.json vite.config.js vercel.json src public docs; do
  [ -e "$item" ] && cp -r "$item" "$STAGE/"
done
mkdir -p "$STAGE/making-of/capture" "$STAGE/making-of/tts" "$STAGE/making-of/voice"
cp making-of/capture/collect.mjs "$STAGE/making-of/capture/"
cp making-of/tts/generate.py "$STAGE/making-of/tts/"
cp making-of/voice/lines.json "$STAGE/making-of/voice/"
cp making-of/colab-render.ipynb "$STAGE/making-of/"
[ -f making-of/README.md ] && cp making-of/README.md "$STAGE/making-of/"

find "$STAGE" -name '.DS_Store' -delete
rm -f "$OUT"
(cd "$STAGE" && zip -q -r -X "$OUT" .)

echo "built $OUT ($(du -h "$OUT" | cut -f1), $(unzip -l "$OUT" | tail -1 | awk '{print $2}') files)"

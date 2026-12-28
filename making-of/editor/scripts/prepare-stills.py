#!/usr/bin/env python3
"""
Copy the story stills listed in story.json into the editor's public folder.

    python3 scripts/prepare-stills.py

Sources are the raw project screenshots (opencode/*.png and artifacts/stage*.png).
Each still is written to public/story/<basename>.jpg at 1600x900 (JPEG q84), which is the
path src/theme.js storyFile() derives. The prepared stills are committed, so this script is only
needed when you change story.json or add a still — it then needs the raw development screenshots
(opencode/*.png, artifacts/stage*.png) that are not part of the repository. A contact sheet of everything lands in
out/_story-sheet.jpg so the selection can be reviewed at a glance.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
EDITOR = os.path.dirname(HERE)
PROJECT = os.path.dirname(os.path.dirname(EDITOR))
OUT_DIR = os.path.join(EDITOR, 'public', 'story')
TARGET = (1600, 900)


def main():
    story = json.load(open(os.path.join(EDITOR, 'story.json'), encoding='utf-8'))
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.join(EDITOR, 'out'), exist_ok=True)

    picked = []
    for ch in story['chapters']:
        for st in ch['stills']:
            picked.append((ch['id'], st))

    missing = [st['src'] for _, st in picked if not os.path.exists(os.path.join(PROJECT, st['src']))]
    if missing:
        print('Missing source stills:\n  ' + '\n  '.join(missing))
        return 1

    total = 0
    for _, st in picked:
        src = os.path.join(PROJECT, st['src'])
        name = os.path.splitext(os.path.basename(st['src']))[0] + '.jpg'
        dst = os.path.join(OUT_DIR, name)
        im = Image.open(src).convert('RGB')
        if im.size != TARGET:
            upscale = im.size[0] < TARGET[0]
            im = im.resize(TARGET, Image.LANCZOS)
            if upscale:  # 1280x720 -> 1600x900: recover a little crispness after scaling
                im = im.filter(ImageFilter.UnsharpMask(radius=1.4, percent=55, threshold=2))
        im.save(dst, 'JPEG', quality=84, optimize=True, progressive=True)
        total += os.path.getsize(dst)
    print(f'{len(picked)} stills -> public/story/ ({total / 1048576:.1f} MB total)')

    # contact sheet for review
    cols, tw, th = 4, 460, 259
    rows = (len(picked) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * (th + 26)), (16, 14, 12))
    draw = ImageDraw.Draw(sheet)
    for i, (cid, st) in enumerate(picked):
        name = os.path.splitext(os.path.basename(st['src']))[0] + '.jpg'
        tile = Image.open(os.path.join(OUT_DIR, name)).resize((tw, th), Image.LANCZOS)
        x, y = (i % cols) * tw, (i // cols) * (th + 26)
        sheet.paste(tile, (x, y + 26))
        draw.text((x + 6, y + 6), f"{cid} · {os.path.basename(st['src'])[:-4]} [{st['tone']}] {st['caption'][:44]}", fill=(240, 200, 120))
    sheet_path = os.path.join(EDITOR, 'out', '_story-sheet.jpg')
    sheet.save(sheet_path, 'JPEG', quality=84)
    print('contact sheet:', sheet_path)
    return 0


if __name__ == '__main__':
    sys.exit(main())

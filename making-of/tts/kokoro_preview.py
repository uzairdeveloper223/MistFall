#!/usr/bin/env python3
"""
MistFall making-of — Kokoro-82M voice audition samples (for picking a narrator voice).

    pip install kokoro-onnx soundfile numpy        # Apache-2.0 model, no account, runs on CPU
    # model files (once):
    #   https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
    #   https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
    python making-of/tts/kokoro_preview.py --model-dir /tmp/opencode/kokoro --out making-of/voices-samples/audio

Writes one MP3 per voice reading three real narration lines (intro-1, stage1-a, cue) plus
`samples.json` (voice → file/duration), which making-of/voices-samples/index.html plays.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINES = os.path.join(HERE, '..', 'voice', 'lines.json')

# Curated English voices (Kokoro v1.0 names): 6 US female, 5 US male, 4 UK female, 4 UK male.
VOICES = [
    ('af_heart', 'US female', 'warm, steady storytelling voice'),
    ('af_bella', 'US female', 'bright and clear, a little energetic'),
    ('af_nicole', 'US female', 'soft, gentle, close-mic feel'),
    ('af_sarah', 'US female', 'calm and even, classic narrator'),
    ('af_aoede', 'US female', 'polished, slightly deeper'),
    ('af_kore', 'US female', 'confident, clear articulation'),
    ('am_michael', 'US male', 'natural, conversational'),
    ('am_fenrir', 'US male', 'low and calm, documentary weight'),
    ('am_onyx', 'US male', 'deep, resonant movie-trailer tone'),
    ('am_puck', 'US male', 'warm, friendly storyteller'),
    ('am_adam', 'US male', 'straightforward, news-anchor clarity'),
    ('bf_emma', 'UK female', 'elegant British narration'),
    ('bf_alice', 'UK female', 'crisp and articulate'),
    ('bm_george', 'UK male', 'classic BBC-style documentary'),
    ('bm_lewis', 'UK male', 'deep, measured British voice'),
    ('bm_daniel', 'UK male', 'natural British, relaxed pace'),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model-dir', required=True, help='directory with kokoro-v1.0.onnx + voices-v1.0.bin')
    ap.add_argument('--out', required=True, help='output directory for <voice>.mp3 + samples.json')
    ap.add_argument('--voices', nargs='*', help='subset of voice ids (default: all curated)')
    ap.add_argument('--speed', type=float, default=1.0)
    ap.add_argument('--clip-ids', nargs='*', default=['intro-1', 'stage1-a', 'cue'])
    ap.add_argument('--onix', action='store_true', help='bypass kokoro-onnx (not used)')
    args = ap.parse_args()

    from kokoro_onnx import Kokoro
    import numpy as np
    import soundfile as sf

    with open(LINES, 'r', encoding='utf-8') as fh:
        spec = json.load(fh)
    by_id = {l['id']: l['text'] for l in spec['narration']}
    texts = [by_id[i] for i in args.clip_ids]

    os.makedirs(args.out, exist_ok=True)
    k = Kokoro(os.path.join(args.model_dir, 'kokoro-v1.0.onnx'), os.path.join(args.model_dir, 'voices-v1.0.bin'))
    have = set(k.get_voices())
    picked = [(v, a, d) for (v, a, d) in VOICES if (not args.voices or v in args.voices) and v in have]
    if args.voices:
        for v in args.voices:
            if v not in have:
                print('unknown voice:', v)
    meta = []
    sr = 24000
    for voice, accent, blurb in picked:
        lang = 'en-gb' if voice.startswith(('bf_', 'bm_')) else 'en-us'
        chunks = [np.zeros(int(sr * 0.25), dtype=np.float32)]
        for text in texts:
            samples, sr = k.create(text, voice=voice, speed=args.speed, lang=lang)
            chunks.append(np.asarray(samples, dtype=np.float32))
            chunks.append(np.zeros(int(sr * 0.38), dtype=np.float32))
        clip = np.concatenate(chunks)
        clip = clip / max(1e-6, float(np.max(np.abs(clip)))) * 0.9
        wav = os.path.join(args.out, voice + '.wav')
        mp3 = os.path.join(args.out, voice + '.mp3')
        sf.write(wav, clip, sr, subtype='PCM_16')
        if shutil.which('ffmpeg'):
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '128k', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', mp3], check=True)
            os.remove(wav)
        else:
            mp3 = wav
        meta.append({'voice': voice, 'accent': accent, 'blurb': blurb, 'file': os.path.basename(mp3), 'seconds': round(len(clip) / sr, 1)})
        print(f'  {voice:12s} {meta[-1]["seconds"]:5.1f}s  {blurb}', flush=True)
    with open(os.path.join(args.out, '..', 'samples.json'), 'w', encoding='utf-8') as fh:
        json.dump({'texts': texts, 'voices': meta}, fh, indent=2)
    print(f'wrote {len(meta)} samples to {args.out}')


if __name__ == '__main__':
    main()

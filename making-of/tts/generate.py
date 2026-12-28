#!/usr/bin/env python3
"""
MistFall making-of — cloned-voice narration (runs on a Colab T4 or any CUDA machine).

    python making-of/tts/generate.py --sample /content/voice-sample.wav --out /content/out/narration
    python making-of/tts/generate.py --sample ... --out ... --only cue footage-1   # regenerate some lines
    python making-of/tts/generate.py --sample ... --out ... --engine chatterbox     # different zero-shot model

Texts come from making-of/voice/lines.json (the same file the recorder page uses):
  - `sample.sentences` joined is the reference transcript for the voice sample
  - every entry in `narration` becomes one clip  <out>/<id>.wav  (mono, peak-normalised)

Engines:
  kokoro      Kokoro-82M preset voice (pip install kokoro-onnx soundfile; Apache-2.0, CPU-fast, no sample needed)
              pick the voice id from making-of/voices-samples (af_heart, am_onyx, bm_george, …)
              python making-of/tts/generate.py --engine kokoro --voice am_onyx --out out/narration
  f5          F5-TTS zero-shot voice cloning from --sample (pip install f5-tts; MIT code / CC-BY-NC weights)
  cli         F5-TTS command line (one process per line) — used automatically if the Python API import fails
  chatterbox  Chatterbox zero-shot cloning from --sample (pip install chatterbox-tts; MIT)
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
LINES = os.path.join(HERE, '..', 'voice', 'lines.json')
MODEL = 'F5TTS_v1_Base'
KOKORO_BASE = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0'
KOKORO_FILES = ['kokoro-v1.0.onnx', 'voices-v1.0.bin']


def default_kokoro_dir():
    """Where the Kokoro model files live (override with --kokoro-dir or KOKORO_DIR)."""
    env = os.environ.get('KOKORO_DIR')
    if env:
        return env
    if os.path.isdir('/content'):
        return '/content/kokoro-models'
    return os.path.join(os.path.expanduser('~'), '.cache', 'mistfall-kokoro')


def ensure_kokoro_files(model_dir):
    """Download kokoro-v1.0.onnx (~310 MB) and voices-v1.0.bin (~28 MB) once."""
    os.makedirs(model_dir, exist_ok=True)
    for name in KOKORO_FILES:
        dst = os.path.join(model_dir, name)
        if os.path.exists(dst) and os.path.getsize(dst) > 1_000_000:
            continue
        url = f'{KOKORO_BASE}/{name}'
        print(f'  downloading {name} …', flush=True)
        tmp = dst + '.part'
        urllib.request.urlretrieve(url, tmp)
        os.replace(tmp, dst)
    return [os.path.join(model_dir, n) for n in KOKORO_FILES]


def normalize_wav(path, target_peak=0.84):
    """Peak-normalise a generated clip to about -1.5 dBFS (mono PCM16)."""
    try:
        import numpy as np
        import soundfile as sf
        x, sr = sf.read(path, always_2d=False)
        if getattr(x, 'ndim', 1) > 1:
            x = x.mean(axis=1)
        peak = float(np.max(np.abs(x))) if len(x) else 0.0
        if peak < 0.02:
            print(f'    ! {os.path.basename(path)} is almost silent — check the reference sample')
            return False
        sf.write(path, (x * (target_peak / peak)).astype('float32'), sr, subtype='PCM_16')
        return True
    except Exception as err:  # soundfile missing — keep the raw clip
        print(f'    (normalise skipped: {err})')
        return True


def wav_seconds(path):
    try:
        import soundfile as sf
        info = sf.info(path)
        return info.frames / float(info.samplerate)
    except Exception:
        return None


def run_kokoro(lines, out_dir, voice, speed, model_dir):
    try:
        import numpy as np
        import soundfile as sf
        from kokoro_onnx import Kokoro
    except ImportError as err:
        print('Kokoro needs: pip install kokoro-onnx soundfile numpy  (%s)' % err)
        raise SystemExit(1)
    onnx_path, voices_path = ensure_kokoro_files(model_dir)
    k = Kokoro(onnx_path, voices_path)
    have = sorted(k.get_voices())
    if voice not in have:
        print(f'Unknown Kokoro voice "{voice}". English voices: ' + ', '.join(v for v in have if v.startswith(('af_', 'am_', 'bf_', 'bm_'))))
        raise SystemExit(1)
    lang = 'en-gb' if voice.startswith(('bf_', 'bm_')) else 'en-us'
    for line in lines:
        dst = os.path.join(out_dir, f"{line['id']}.wav")
        t0 = time.time()
        samples, sr = k.create(line['text'], voice=voice, speed=speed, lang=lang)
        sf.write(dst, np.asarray(samples, dtype='float32'), sr, subtype='PCM_16')
        ok = normalize_wav(dst)
        sec = wav_seconds(dst)
        print(f"  [{line['id']}] {'ok' if ok else 'silent'} {sec if sec is None else format(sec, '.2f') + 's'} ({time.time() - t0:.1f}s)", flush=True)


def run_f5(sample, ref_text, lines, out_dir, seed):
    from f5_tts.api import F5TTS  # pip install f5-tts
    tts = F5TTS(model=MODEL)
    for line in lines:
        dst = os.path.join(out_dir, f"{line['id']}.wav")
        t0 = time.time()
        tts.infer(
            ref_file=sample,
            ref_text=ref_text,
            gen_text=line['text'],
            file_wave=dst,
            seed=seed,
            remove_silence=False,
        )
        ok = normalize_wav(dst)
        sec = wav_seconds(dst)
        print(f"  [{line['id']}] {'ok' if ok else 'silent'} {sec if sec is None else format(sec, '.2f') + 's'} ({time.time() - t0:.1f}s)")


def run_cli(sample, ref_text, lines, out_dir, seed):
    for line in lines:
        t0 = time.time()
        tmp = os.path.join(out_dir, '_cli_tmp')
        os.makedirs(tmp, exist_ok=True)
        cmd = [
            sys.executable, '-m', 'f5_tts.infer.infer_cli',
            '--model', MODEL,
            '--ref_audio', sample,
            '--ref_text', ref_text,
            '--gen_text', line['text'],
            '--output_dir', tmp,
            '--output_file', f"{line['id']}.wav",
        ]
        r = subprocess.run(cmd, capture_output=True, text=True)
        src = os.path.join(tmp, f"{line['id']}.wav")
        if r.returncode != 0 or not os.path.exists(src):
            print(f"  [{line['id']}] CLI failed:\n{r.stdout[-800:]}\n{r.stderr[-1200:]}")
            raise SystemExit(1)
        dst = os.path.join(out_dir, f"{line['id']}.wav")
        os.replace(src, dst)
        ok = normalize_wav(dst)
        sec = wav_seconds(dst)
        print(f"  [{line['id']}] {'ok' if ok else 'silent'} {sec if sec is None else format(sec, '.2f') + 's'} ({time.time() - t0:.1f}s)")


def run_chatterbox(sample, ref_text, lines, out_dir, seed):
    import torch
    import torchaudio
    from chatterbox.tts import ChatterboxTTS  # pip install chatterbox-tts
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = ChatterboxTTS.from_pretrained(device=device)
    for line in lines:
        dst = os.path.join(out_dir, f"{line['id']}.wav")
        t0 = time.time()
        wav = model.generate(line['text'], audio_prompt_path=sample, exaggeration=0.45, cfg_weight=0.5)
        torchaudio.save(dst, wav.cpu(), model.sr)
        ok = normalize_wav(dst)
        sec = wav_seconds(dst)
        print(f"  [{line['id']}] {'ok' if ok else 'silent'} {sec if sec is None else format(sec, '.2f') + 's'} ({time.time() - t0:.1f}s)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sample', help='voice sample wav (needed for f5 / cli / chatterbox; not for kokoro)')
    ap.add_argument('--voice', help='Kokoro voice id, e.g. af_heart, am_onyx, bm_george (engine kokoro)')
    ap.add_argument('--speed', type=float, default=1.0, help='Kokoro speaking speed (default 1.0)')
    ap.add_argument('--kokoro-dir', default=default_kokoro_dir(), help='where the Kokoro model files are cached/downloaded')
    ap.add_argument('--out', required=True, help='output directory for <id>.wav clips')
    ap.add_argument('--engine', default='f5', choices=['f5', 'cli', 'chatterbox', 'kokoro'])
    ap.add_argument('--only', nargs='*', help='only (re)generate these ids')
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--skip-existing', action='store_true')
    args = ap.parse_args()

    with open(LINES, 'r', encoding='utf-8') as fh:
        spec = json.load(fh)
    ref_text = ' '.join(spec['sample']['sentences'])
    todo = spec['narration']
    if args.only:
        wanted = set(args.only)
        todo = [l for l in todo if l['id'] in wanted]
        missing = wanted - {l['id'] for l in todo}
        if missing:
            print('Unknown line ids:', ', '.join(sorted(missing)))
    if args.skip_existing:
        todo = [l for l in todo if not os.path.exists(os.path.join(args.out, f"{l['id']}.wav"))]

    os.makedirs(args.out, exist_ok=True)
    if args.engine == 'kokoro':
        if not args.voice:
            print('Kokoro needs a voice id: --voice af_heart  (see making-of/voices-samples)')
            raise SystemExit(1)
        print(f'engine=kokoro  voice={args.voice}  lines={len(todo)}  speed={args.speed}')
        run_kokoro(todo, args.out, args.voice, args.speed, args.kokoro_dir)
    else:
        if not args.sample:
            print(f'engine {args.engine} needs --sample <voice-sample.wav> (or use --engine kokoro --voice <id>)')
            raise SystemExit(1)
        sample = os.path.abspath(args.sample)
        if not os.path.exists(sample):
            print(f'Voice sample not found: {sample}')
            raise SystemExit(1)
        print(f'engine={args.engine}  lines={len(todo)}  sample={sample}')
        print(f'ref_text: {ref_text}')
        try:
            import torch
            if torch.cuda.is_available():
                print('GPU:', torch.cuda.get_device_name(0))
            else:
                print('WARNING: no CUDA GPU visible — this will be slow on CPU')
        except Exception as err:
            print('torch check skipped:', err)

        if args.engine == 'f5':
            try:
                run_f5(sample, ref_text, todo, args.out, args.seed)
            except ImportError as err:
                print('F5-TTS Python API unavailable (%s) — falling back to the command line.' % err)
                run_cli(sample, ref_text, todo, args.out, args.seed)
        elif args.engine == 'cli':
            run_cli(sample, ref_text, todo, args.out, args.seed)
        else:
            run_chatterbox(sample, ref_text, todo, args.out, args.seed)

    done = sorted(f for f in os.listdir(args.out) if f.endswith('.wav') and not f.startswith('_'))
    print(f'Done — {len(done)} clips in {args.out}: {" ".join(done)}')


if __name__ == '__main__':
    main()

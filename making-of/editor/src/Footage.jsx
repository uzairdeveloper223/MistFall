import React from 'react';
import { AbsoluteFill, Audio, interpolate, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Narration } from './Narration';
import { colors, sans, serif } from './theme';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

/**
 * Part 2 — the 60-second UI-free render from Colab: footage.mp4 (muted) over the separately
 * rendered soundscape.wav, with the cloned narration placed at fixed beats. Until the Colab
 * output has been imported (public/footage.mp4 missing) a clearly marked placeholder card is
 * shown instead — narration and soundscape still play if they are present.
 */
export const Footage = ({ lines, durationInFrames, assets }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = durationInFrames;
  const hasVideo = !!assets.footage;
  const hasSound = !!assets.soundscape;

  // picture fades up from the story's last dark frame and back down before the end card
  const pictureOpacity = hasVideo
    ? Math.min(
        interpolate(frame, [0, 18], [0, 1], clamp),
        interpolate(frame, [dur - 44, dur - 14], [1, 0], clamp),
      )
    : 1;

  // lower-third captions for the narration lines during the footage
  let cap = null;
  for (const l of lines) {
    const s = Math.round(l.at * fps);
    const e = s + Math.round((l.seconds + 0.28) * fps);
    if (frame >= s - 2 && frame < e + 6) {
      const op = Math.min(
        interpolate(frame, [s - 2, s + 6], [0, 1], clamp),
        interpolate(frame, [e - 2, e + 6], [1, 0], clamp),
      );
      cap = { text: l.text, op };
      break;
    }
  }

  return (
    <AbsoluteFill style={{ backgroundColor: '#050403' }}>
      {hasVideo ? (
        <AbsoluteFill style={{ opacity: pictureOpacity }}>
          <OffthreadVideo
            src={staticFile('footage.mp4')}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </AbsoluteFill>
      ) : (
        <PlaceholderCard />
      )}

      {hasSound && (
        <Audio
          src={staticFile('audio/soundscape.wav')}
          volume={(f) => interpolate(f, [0, Math.round(fps * 1.2), dur - Math.round(fps * 2.4), dur - 12], [0, 1, 1, 0], clamp)}
        />
      )}
      <Narration items={lines} />

      {/* caption gradient + subtitle */}
      {hasVideo && cap && cap.op > 0.001 && (
        <>
          <AbsoluteFill
            style={{
              opacity: cap.op,
              background: 'linear-gradient(0deg, rgba(5,4,3,0.62) 0%, rgba(5,4,3,0.0) 22%)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 120,
              right: 120,
              bottom: 62,
              display: 'flex',
              justifyContent: 'center',
              opacity: cap.op,
            }}
          >
            <div
              style={{
                fontFamily: serif,
                fontSize: 40,
                lineHeight: 1.3,
                color: '#fbf3e4',
                textAlign: 'center',
                textShadow: '0 2px 16px rgba(0,0,0,0.9), 0 0 4px rgba(0,0,0,0.8)',
                maxWidth: 1500,
              }}
            >
              {cap.text}
            </div>
          </div>
        </>
      )}
    </AbsoluteFill>
  );
};

/** Shown in place of footage.mp4 until the Colab render has been imported. */
const PlaceholderCard = () => (
  <AbsoluteFill
    style={{
      background:
        'radial-gradient(1000px 640px at 50% 110%, rgba(240,150,70,0.22), rgba(240,150,70,0) 70%), linear-gradient(180deg, #14110d 0%, #0c0a08 100%)',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <div style={{ textAlign: 'center', maxWidth: 1420, padding: '0 60px' }}>
      <div style={{ fontFamily: sans, fontSize: 25, fontWeight: 700, letterSpacing: 8, color: colors.gold }}>PART 2 · RENDERED FOOTAGE</div>
      <div style={{ fontFamily: serif, fontSize: 74, lineHeight: 1.12, color: colors.inkBright, margin: '26px 0 22px' }}>
        The 60-second footage isn’t here yet.
      </div>
      <div style={{ fontFamily: sans, fontSize: 30, lineHeight: 1.5, color: colors.dim, margin: '0 auto 34px', maxWidth: 1180 }}>
        Run the Colab T4 notebook to render <b style={{ color: colors.ink }}>footage.mp4</b>,{' '}
        <b style={{ color: colors.ink }}>soundscape.wav</b> and the narration clips, download{' '}
        <b style={{ color: colors.ink }}>mistfall-render-output.zip</b>, then import it on the laptop:
      </div>
      <div
        style={{
          display: 'inline-block',
          fontFamily: '"DejaVu Sans Mono", Menlo, Consolas, monospace',
          fontSize: 25,
          color: colors.goldSoft,
          background: 'rgba(240,180,90,0.08)',
          border: '1.5px solid rgba(240,180,90,0.35)',
          borderRadius: 12,
          padding: '18px 30px',
          marginBottom: 34,
        }}
      >
        node making-of/editor/scripts/import-colab-output.mjs ~/Downloads/mistfall-render-output.zip
      </div>
      <div style={{ fontFamily: serif, fontStyle: 'italic', fontSize: 34, color: '#d9ccb4', lineHeight: 1.4 }}>
        Golden hour hero → lakeside rocks → the plunge → rain at the pond → meadow → overlook → dusk → moonlit night.
      </div>
      <div style={{ fontFamily: sans, fontSize: 23, color: colors.faint, marginTop: 30, letterSpacing: 1 }}>
        This card only appears in the full film while footage.mp4 is missing — the story part (PartOne) plays on its own.
      </div>
    </div>
  </AbsoluteFill>
);

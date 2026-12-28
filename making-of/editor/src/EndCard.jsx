import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { colors, sans, serif } from './theme';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

const rise = (frame, delay, length = 20, distance = 22) => {
  const p = interpolate(frame, [delay, delay + length], [0, 1], clamp);
  const eased = 1 - Math.pow(1 - p, 3);
  return { opacity: eased, transform: `translateY(${(1 - eased) * distance}px)` };
};

/** Closing card — name, one-line summary, the six stages checked off, credits. */
export const EndCard = ({ end, stages }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const fadeOut = interpolate(frame, [durationInFrames - 26, durationInFrames - 2], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: '#000', opacity: fadeOut }}>
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(1050px 680px at 50% 116%, rgba(240,150,70,0.30), rgba(240,150,70,0) 70%), radial-gradient(800px 520px at 50% -10%, rgba(90,125,195,0.16), rgba(90,125,195,0) 70%), #0c0a08',
        }}
      />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', padding: '0 140px' }}>
          <div style={{ ...rise(frame, 6, 22, 30), fontFamily: serif, fontSize: 168, lineHeight: 1, letterSpacing: -2, color: colors.inkBright }}>
            {end.title}
          </div>
          <div style={{ ...rise(frame, 18, 20, 0), width: 110, height: 4, borderRadius: 2, background: colors.gold, margin: '34px auto 30px' }} />
          <div style={{ ...rise(frame, 24, 22, 16), fontFamily: serif, fontStyle: 'italic', fontSize: 50, color: '#e6d9c2' }}>
            {end.subtitle}
          </div>

          <div style={{ ...rise(frame, 46, 20, 14), display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 56 }}>
            {stages.map((st) => (
              <div
                key={st.id}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 10,
                  border: '1.5px solid rgba(143,209,143,0.4)',
                  background: 'rgba(143,209,143,0.08)',
                  borderRadius: 999,
                  padding: '11px 22px',
                }}
              >
                <span style={{ fontFamily: sans, fontSize: 21, fontWeight: 700, color: colors.ok }}>✓</span>
                <span style={{ fontFamily: sans, fontSize: 21, fontWeight: 700, letterSpacing: 2, color: colors.dim }}>{st.number}</span>
                <span style={{ fontFamily: sans, fontSize: 24, color: colors.ink }}>{st.title}</span>
              </div>
            ))}
          </div>
        </div>
      </AbsoluteFill>

      <div
        style={{
          ...rise(frame, 70, 22, 0),
          position: 'absolute',
          left: 120,
          right: 120,
          bottom: 58,
          textAlign: 'center',
          fontFamily: sans,
          fontSize: 22,
          letterSpacing: 1.5,
          lineHeight: 1.5,
          color: colors.faint,
        }}
      >
        {end.meta}
        <br />
        Footage and soundscape rendered on a Colab T4 · voice cloned with F5-TTS from the author’s own sample · edit assembled with Remotion
      </div>
    </AbsoluteFill>
  );
};

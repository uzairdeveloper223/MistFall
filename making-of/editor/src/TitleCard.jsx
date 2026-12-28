import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { colors, credit, sans, serif } from './theme';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

const rise = (frame, delay, length = 20, distance = 26) => {
  const p = interpolate(frame, [delay, delay + length], [0, 1], clamp);
  const eased = 1 - Math.pow(1 - p, 3);
  return { opacity: eased, transform: `translateY(${(1 - eased) * distance}px)` };
};

/** Opening title card: name, promise, and the six stages as a row of chips. */
export const TitleCard = ({ chapter, stages }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const out = interpolate(frame, [durationInFrames - 16, durationInFrames], [1, 0], clamp);
  const drift = interpolate(frame, [0, durationInFrames], [-40, 40], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: colors.bg, overflow: 'hidden', opacity: out }}>
      {/* warm + cool glows */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(1100px 720px at 80% 84%, rgba(240,150,70,0.32), rgba(240,150,70,0) 70%), radial-gradient(900px 620px at 8% 6%, rgba(90,125,195,0.22), rgba(90,125,195,0) 70%)',
        }}
      />
      {/* faint drifting light streaks, like sun through haze */}
      <div
        style={{
          position: 'absolute',
          inset: -200,
          backgroundImage:
            'repeating-linear-gradient(112deg, rgba(255,238,214,0.028) 0 2px, rgba(255,238,214,0) 2px 150px)',
          transform: `translateX(${drift}px)`,
        }}
      />

      <div
        style={{
          ...rise(frame, 16, 20, 10),
          position: 'absolute',
          right: 140,
          top: 62,
          textAlign: 'right',
          fontFamily: sans,
        }}
      >
        <div style={{ fontSize: 25, fontWeight: 600, letterSpacing: 2.4, color: colors.goldSoft }}>
          Made by {credit.name}
        </div>
        <div style={{ fontSize: 19, letterSpacing: 1.6, color: colors.faint, marginTop: 6 }}>
          {credit.links}
        </div>
      </div>

      <div style={{ position: 'absolute', left: 140, right: 140, top: 222 }}>
        <div style={{ ...rise(frame, 6, 18, 14), fontFamily: sans, fontSize: 26, fontWeight: 700, letterSpacing: 9, color: colors.gold }}>
          A MAKING-OF IN SIX STAGES
        </div>
        <div
          style={{
            ...rise(frame, 12, 26, 34),
            fontFamily: serif,
            fontSize: 216,
            lineHeight: 0.98,
            letterSpacing: -3,
            color: colors.inkBright,
            marginTop: 26,
            textShadow: '0 8px 50px rgba(0,0,0,0.55)',
          }}
        >
          MistFall
        </div>
        <div style={{ ...rise(frame, 26, 20, 0), width: 132, height: 4, borderRadius: 2, background: colors.gold, margin: '38px 0 30px' }} />
        <div style={{ ...rise(frame, 32, 22, 18), fontFamily: serif, fontStyle: 'italic', fontSize: 45, color: '#e3d6bf' }}>
          A waterfall valley that exists only as code.
        </div>
      </div>

      <div style={{ position: 'absolute', left: 140, right: 140, top: 786, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {stages.map((st, i) => (
          <div
            key={st.id}
            style={{
              ...rise(frame, 56 + i * 7, 16, 16),
              display: 'flex',
              alignItems: 'baseline',
              gap: 12,
              border: '1.5px solid rgba(240,180,90,0.36)',
              background: 'rgba(240,180,90,0.08)',
              borderRadius: 999,
              padding: '13px 26px',
            }}
          >
            <span style={{ fontFamily: sans, fontSize: 22, fontWeight: 700, letterSpacing: 2, color: colors.gold }}>{st.number}</span>
            <span style={{ fontFamily: sans, fontSize: 26, color: colors.ink }}>{st.title}</span>
          </div>
        ))}
      </div>

      <div
        style={{
          ...rise(frame, 104, 22, 0),
          position: 'absolute',
          left: 140,
          right: 140,
          bottom: 64,
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: sans,
          fontSize: 23,
          letterSpacing: 2,
          color: colors.faint,
        }}
      >
        <span>three.js WebGPU + TSL · procedural everything, one CC0 HDRI</span>
        <span>what we tried · what didn’t work · what we agreed</span>
      </div>
    </AbsoluteFill>
  );
};

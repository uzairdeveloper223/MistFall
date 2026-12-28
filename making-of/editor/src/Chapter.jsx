import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { KenBurns } from './KenBurns';
import { colors, sans, serif, storyFile, TONES } from './theme';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
const FADE = 12; // frames of crossfade between stills / at chapter edges

const ToneChip = ({ tone }) => {
  const t = TONES[tone] || TONES.mid;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 12,
        fontFamily: sans,
        fontSize: 24,
        fontWeight: 700,
        letterSpacing: 3.5,
        textTransform: 'uppercase',
        color: t.color,
        background: t.bg,
        border: `1.5px solid ${t.border}`,
        borderRadius: 999,
        padding: '10px 24px 10px 18px',
      }}
    >
      <span style={{ fontSize: 26, lineHeight: 1 }}>{t.mark}</span>
      {t.label}
    </span>
  );
};

/**
 * One story chapter: full-bleed stills with a slow Ken Burns move, a verdict chip + caption per
 * still, a persistent chapter header, still progress bars, and (for the last stage) the
 * centred cue line that hands over to the rendered footage.
 */
export const Chapter = ({ chapter, cue }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const stills = chapter.stills;

  const startOf = (st) => Math.round((st.start - chapter.start) * fps);
  const endOf = (st) => Math.round((st.end - chapter.start) * fps);

  const rootOpacity = Math.min(
    interpolate(frame, [0, 8], [0, 1], clamp),
    interpolate(frame, [durationInFrames - FADE, durationInFrames], [1, 0], clamp),
  );

  // which still is on screen right now (the last one before the frame, if none matches)
  let active = -1;
  for (let i = 0; i < stills.length; i++) {
    if (frame >= startOf(stills[i]) && frame < endOf(stills[i])) {
      active = i;
      break;
    }
  }
  if (active < 0) active = frame < startOf(stills[0]) ? 0 : stills.length - 1;
  const act = stills[active];
  const actStart = startOf(act);
  const actEnd = endOf(act);

  const capOpacity = Math.min(
    interpolate(frame, [actStart + 2, actStart + 12], [0, 1], clamp),
    interpolate(frame, [actEnd - 5, actEnd + 1], [1, 0], clamp),
  );

  // the cue line ("And this is where we are standing.") sits on the last still of the last stage
  let cueOpacity = 0;
  let cueS = 0;
  let cueE = 0;
  if (cue) {
    cueS = Math.round((cue.start - chapter.start) * fps);
    cueE = cueS + Math.round((cue.seconds + 0.55) * fps);
    cueOpacity = Math.min(
      interpolate(frame, [cueS, cueS + 9], [0, 1], clamp),
      interpolate(frame, [cueE - 12, cueE], [1, 0], clamp),
    );
    if (cueOpacity < 0.001) cueOpacity = 0;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: colors.bg, opacity: rootOpacity, overflow: 'hidden' }}>
      {/* image layers — every still stays mounted so nothing pops in late during a render */}
      {stills.map((st, i) => {
        const s = startOf(st);
        const e = endOf(st);
        const opacity = Math.min(
          interpolate(frame, [s, s + FADE], [0, 1], clamp),
          interpolate(frame, [e, e + FADE], [1, 0], clamp),
        );
        if (opacity <= 0.001) return null;
        return (
          <AbsoluteFill key={st.src} style={{ opacity }}>
            <KenBurns src={storyFile(st.src)} startFrame={s} durationInFrames={Math.max(1, e - s)} index={i} />
          </AbsoluteFill>
        );
      })}

      {/* scrims: darken top for the header and bottom for the caption */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(8,7,5,0.74) 0%, rgba(8,7,5,0.18) 13%, rgba(8,7,5,0) 26%, rgba(8,7,5,0) 58%, rgba(8,7,5,0.88) 100%)',
        }}
      />

      {/* persistent chapter header */}
      <div
        style={{
          position: 'absolute',
          top: 46,
          left: 72,
          right: 72,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline' }}>
          <span style={{ fontFamily: sans, fontSize: 25, fontWeight: 700, letterSpacing: 7, color: colors.gold }}>STAGE {chapter.number}</span>
          <span style={{ margin: '0 20px', color: colors.dim, fontSize: 30 }}>·</span>
          <span style={{ fontFamily: serif, fontSize: 40, color: colors.ink, textShadow: '0 2px 14px rgba(0,0,0,0.6)' }}>{chapter.title}</span>
        </div>
        <div style={{ fontFamily: sans, fontSize: 24, letterSpacing: 3, color: colors.dim, fontVariantNumeric: 'tabular-nums' }}>
          {String(active + 1).padStart(2, '0')} / {String(stills.length).padStart(2, '0')}
        </div>
      </div>

      {/* caption + progress bars */}
      <div
        style={{
          position: 'absolute',
          left: 72,
          right: 72,
          bottom: 58,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 48,
        }}
      >
        <div style={{ opacity: capOpacity * Math.max(0, 1 - cueOpacity * 2.2) }}>
          <ToneChip tone={act.tone} />
          <div
            style={{
              fontFamily: serif,
              fontSize: 54,
              lineHeight: 1.16,
              color: colors.inkBright,
              marginTop: 18,
              maxWidth: 1480,
              textShadow: '0 2px 20px rgba(0,0,0,0.8)',
            }}
          >
            {act.caption}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', paddingBottom: 10, opacity: 1 - cueOpacity }}>
          {stills.map((st, i) => (
            <div
              key={st.src}
              style={{
                width: i === active ? 56 : 26,
                height: 6,
                borderRadius: 3,
                background: i === active ? colors.gold : i < active ? 'rgba(240,180,90,0.55)' : 'rgba(243,234,217,0.28)',
              }}
            />
          ))}
        </div>
      </div>

      {/* the join: cue line centred over a soft veil */}
      {cue && cueOpacity > 0 && (
        <AbsoluteFill
          style={{
            backgroundColor: `rgba(8,7,5,${(0.62 * cueOpacity).toFixed(3)})`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              opacity: cueOpacity,
              transform: `translateY(${((1 - cueOpacity) * 16).toFixed(2)}px)`,
              textAlign: 'center',
              padding: '0 140px',
            }}
          >
            <div style={{ width: 96, height: 3, background: colors.gold, margin: '0 auto 40px', borderRadius: 2 }} />
            <div style={{ fontFamily: serif, fontStyle: 'italic', fontSize: 86, lineHeight: 1.15, color: '#fbf3e4', textShadow: '0 4px 34px rgba(0,0,0,0.7)' }}>
              “{cue.text}”
            </div>
            <div style={{ width: 96, height: 3, background: colors.gold, margin: '40px auto 0', borderRadius: 2 }} />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

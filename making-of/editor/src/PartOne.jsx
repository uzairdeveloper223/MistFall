import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Chapter } from './Chapter';
import { Narration } from './Narration';
import { TitleCard } from './TitleCard';
import { colors } from './theme';
import { computeTimeline, FPS } from './timeline';

/**
 * Part 1 — the story: title card + six stage chapters with stills, verdicts and captions.
 * Previewable (and renderable) on its own, without any Colab output.
 */
export const PartOne = () => {
  const tl = computeTimeline();
  const stages = tl.chapters.filter((c) => c.number);

  return (
    <AbsoluteFill style={{ backgroundColor: colors.bg }}>
      {tl.chapters.map((ch) => (
        <Sequence
          key={ch.id}
          from={Math.round(ch.start * FPS)}
          durationInFrames={Math.round(ch.seconds * FPS)}
          name={`chapter · ${ch.title || ch.id}`}
        >
          {ch.id === 'title' ? (
            <TitleCard chapter={ch} stages={stages} />
          ) : (
            <Chapter chapter={ch} cue={ch.lines.find((l) => l.id === 'cue') || null} />
          )}
        </Sequence>
      ))}
      <Narration items={tl.chapters.flatMap((ch) => ch.lines.map((l) => ({ ...l, at: l.start })))} />
    </AbsoluteFill>
  );
};

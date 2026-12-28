import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { EndCard } from './EndCard';
import { Footage } from './Footage';
import { Narration } from './Narration';
import { PartOne } from './PartOne';
import { computeTimeline } from './timeline';

/**
 * The full film: Part 1 (story) → Part 2 (60 s rendered footage + soundscape) → end card.
 * Narration runs continuously: Part 1's lines live inside <PartOne>, the footage lines are
 * placed here at composition level on the fixed footage beats from story.json.
 */
export const MakingOf = () => {
  const tl = computeTimeline();
  const stages = tl.chapters.filter((c) => c.number);
  const todo = tl.placeholders.length;

  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <Sequence from={0} durationInFrames={tl.part1Frames} name="Part 1 · the story">
        <PartOne />
      </Sequence>
      <Sequence from={tl.footageStartFrame} durationInFrames={tl.footageFrames} name="Part 2 · rendered footage">
        <Footage lines={tl.footageLines} durationInFrames={tl.footageFrames} assets={tl.assets} />
      </Sequence>
      <Sequence from={tl.endStartFrame} durationInFrames={tl.endFrames} name="End card">
        <EndCard end={tl.end} stages={stages} />
      </Sequence>
      <Narration items={tl.footageLines.map((l) => ({ ...l, at: l.start }))} />
      {todo > 0 && (
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          <div
            style={{
              position: 'absolute',
              left: 24,
              bottom: 18,
              fontFamily: 'Inter, "DejaVu Sans", sans-serif',
              fontSize: 17,
              letterSpacing: 1,
              color: 'rgba(255,184,107,0.82)',
              background: 'rgba(12,10,8,0.62)',
              borderRadius: 8,
              padding: '5px 11px',
            }}
          >
            preview build · {todo} narration clip{todo === 1 ? '' : 's'} are silent placeholders until Colab output is imported
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

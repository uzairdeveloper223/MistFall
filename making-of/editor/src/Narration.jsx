import React from 'react';
import { Audio, Sequence, staticFile } from 'remotion';
import { FPS } from './timeline';

/**
 * Places one voice clip per narration line.
 * `items` need { id, at, file, placeholder } where `at` is in seconds relative to the
 * enclosing sequence. Placeholder clips (silent WAVs made before Colab output exists)
 * are skipped — they only reserve time on the timeline.
 */
export const Narration = ({ items, gain = 1 }) => (
  <>
    {items
      .filter((l) => l.file && !l.placeholder)
      .map((l) => (
        <Sequence key={l.id} from={Math.max(0, Math.round(l.at * FPS))} layout="none" name={`voice · ${l.id}`}>
          <Audio src={staticFile(l.file)} volume={gain} />
        </Sequence>
      ))}
  </>
);

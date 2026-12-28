import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

/**
 * A still that slowly pushes in (or pulls back) and pans a little while it is on screen.
 * `startFrame` / `durationInFrames` are in the local frame space of the enclosing sequence.
 */
export const KenBurns = ({ src, startFrame = 0, durationInFrames = 1, index = 0, strength = 1 }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [startFrame, startFrame + Math.max(1, durationInFrames)], [0, 1], clamp);
  const pushIn = index % 2 === 0;
  const zoomFrom = pushIn ? 1.045 : 1.045 + 0.065 * strength;
  const zoomTo = pushIn ? 1.045 + 0.065 * strength : 1.045;
  const scale = zoomFrom + (zoomTo - zoomFrom) * p;
  const dirX = [1, -1, 1, -1][index % 4];
  const dirY = [1, 1, -1, -1][index % 4];
  const panX = dirX * interpolate(p, [0, 1], [-1.2, 1.2]);
  const panY = dirY * interpolate(p, [0, 1], [-0.6, 0.6]);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Img
        src={staticFile(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `translate(${panX}%, ${panY}%) scale(${scale})`,
        }}
      />
    </AbsoluteFill>
  );
};

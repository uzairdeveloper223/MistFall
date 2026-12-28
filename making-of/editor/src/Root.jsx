import React from 'react';
import { Composition } from 'remotion';
import { MakingOf } from './MakingOf';
import { PartOne } from './PartOne';
import { computeTimeline, FPS, HEIGHT, WIDTH } from './timeline';

const tl = computeTimeline();

export const RemotionRoot = () => (
  <>
    <Composition
      id="MakingOf"
      component={MakingOf}
      durationInFrames={tl.totalFrames}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
    <Composition
      id="PartOne"
      component={PartOne}
      durationInFrames={tl.part1Frames}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  </>
);

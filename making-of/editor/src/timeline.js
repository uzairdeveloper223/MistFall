/**
 * Timeline — every timing in the film is derived here from story.json (chapters, stills,
 * footage beats) and narration.json (measured durations of the narration clips).
 * No component hard-codes a start time.
 */
import narration from './narration.json' with { type: 'json' };
import story from '../story.json' with { type: 'json' };

export const FPS = story.fps || 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

const LEAD = 0.8;   // silence before the first line of a chapter
const GAP = 0.38;   // pause between narration lines
const TAIL = 0.9;   // breathing room after the last line
const CUE_GAP = 0.3;

const lineOf = (id) => narration.lines[id] || { seconds: 2.6, text: '', file: '' };
const secondsOf = (id) => {
  const s = lineOf(id).seconds;
  return Number.isFinite(s) && s > 0.3 ? s : 2.6;
};

export function computeTimeline() {
  const chapters = [];
  let t = 0;
  for (const ch of story.chapters) {
    const hasCue = ch.lines[ch.lines.length - 1] === 'cue';
    const spoken = hasCue ? ch.lines.slice(0, -1) : ch.lines;
    const lines = [];
    let lt = LEAD;
    for (const id of spoken) {
      const L = lineOf(id);
      lines.push({ id, start: t + lt, seconds: secondsOf(id), text: L.text || '', file: L.file || '', placeholder: !!L.placeholder });
      lt += secondsOf(id) + GAP;
    }
    const spokenEnd = lt - GAP;
    const cueSeconds = hasCue ? secondsOf('cue') : 0;
    const seconds = Math.max(ch.minDuration, spokenEnd + TAIL, hasCue ? spokenEnd + CUE_GAP + cueSeconds + 0.55 : 0);

    const n = ch.stills.length;
    let stills = [];
    if (n > 0) {
      // without a cue every still gets an equal slot; with a cue the last still holds the cue
      // line (at least its own fair share, at most 55 % of the chapter)
      const lastShare = hasCue ? Math.min(seconds * 0.55, Math.max(seconds / n, cueSeconds + CUE_GAP + 0.55)) : 0;
      const restShare = hasCue ? (n > 1 ? (seconds - lastShare) / (n - 1) : seconds) : seconds / n;
      let st = 0;
      stills = ch.stills.map((s, i) => {
        const share = n === 1 ? seconds : hasCue && i === n - 1 ? lastShare : restShare;
        const o = { ...s, index: i, of: n, start: t + st, end: t + st + share, share };
        st += share;
        return o;
      });
    }
    if (hasCue) {
      const C = lineOf('cue');
      const cueStart = t + seconds - cueSeconds - 0.55;
      lines.push({ id: 'cue', start: cueStart, seconds: cueSeconds, text: C.text || '', file: C.file || '', placeholder: !!C.placeholder });
    }
    chapters.push({ id: ch.id, number: ch.number || '', title: ch.title || '', start: t, seconds, lines, stills });
    t += seconds;
  }

  const part1Seconds = t;
  const part1Frames = Math.round(part1Seconds * FPS);

  const f = story.footage;
  const footage = { ...f, start: part1Seconds, seconds: f.seconds, end: part1Seconds + f.seconds };
  const footageFrames = Math.round(f.seconds * FPS);
  const footageLines = f.lines.map((l) => {
    const L = lineOf(l.id);
    return { id: l.id, at: l.at, start: footage.start + l.at, seconds: secondsOf(l.id), text: L.text || '', file: L.file || '', placeholder: !!L.placeholder };
  });

  const end = { ...story.endCard, start: footage.end, end: footage.end + story.endCard.seconds };
  const totalSeconds = end.end;

  const allLines = [...chapters.flatMap((c) => c.lines), ...footageLines];
  const placeholders = allLines.filter((l) => l.placeholder).map((l) => l.id);
  const assets = narration.assets || { footage: false, soundscape: false, stills: 0, stillsMissing: [] };

  return {
    fps: FPS, width: WIDTH, height: HEIGHT, assets,
    chapters, part1Seconds, part1Frames,
    footage, footageFrames, footageLines, footageStartFrame: part1Frames,
    end, endStartFrame: part1Frames + footageFrames, endFrames: Math.round(end.seconds * FPS),
    totalSeconds, totalFrames: Math.round(totalSeconds * FPS),
    allLines, placeholders,
  };
}

export const sec = (s) => Math.round(s * FPS);

import { ALLOWED_SETS, countWords, type SetId, type ShotHint, type StoryMood, type StoryScript } from './schema.ts';

export interface TimelineBeat {
  id: string;
  index: number;
  startFrame: number;
  endFrame: number; // exclusive
  durationFrames: number;
  narration: string;
  set: SetId;
  crowd: number;
  shot: ShotHint;
  light: string;
  mood: StoryMood;
  badge?: string;
  flash: boolean;
  kick: boolean;
  audioFile?: string;
  audioDurationSec?: number;
  backgroundUrl?: string;
}

export interface BeatTimeline {
  title: string;
  fps: number;
  totalFrames: number;
  beats: TimelineBeat[];
}

const ALLOWED_SET_LOOKUP = new Set<string>(ALLOWED_SETS);

export function buildBeatTimeline(
  script: StoryScript,
  opts?: {
    fps?: number;
    beatAudio?: Array<{ file: string; durationSec: number }>;
    beatBackgrounds?: Record<string, string>;
    pauseSec?: number;
  },
): BeatTimeline {
  const fps = opts?.fps ?? 30;
  const pauseSec = opts?.pauseSec ?? 0.35;
  const totalWords = Math.max(1, script.beats.reduce((s, b) => s + countWords(b.narration), 0));

  let cursor = 0;
  const beats: TimelineBeat[] = script.beats.map((b, i) => {
    const audio = opts?.beatAudio?.[i];
    const durSec = audio
      ? audio.durationSec + pauseSec
      : Math.max(1.5, (countWords(b.narration) / totalWords) * script.duration);
    const durationFrames = Math.max(1, Math.round(durSec * fps));
    const startFrame = cursor;
    const endFrame = startFrame + durationFrames;
    cursor = endFrame;

    const set: SetId = ALLOWED_SET_LOOKUP.has(b.set) ? (b.set as SetId) : 'stage';
    return {
      id: b.id,
      index: i,
      startFrame,
      endFrame,
      durationFrames,
      narration: b.narration,
      set,
      crowd: Math.max(0, Math.round(b.crowd)),
      shot: b.shot,
      light: b.light,
      mood: b.mood ?? script.mood ?? 'warm',
      badge: b.badge,
      flash: Boolean(b.flash),
      kick: Boolean(b.kick),
      audioFile: audio?.file,
      audioDurationSec: audio?.durationSec,
      backgroundUrl: opts?.beatBackgrounds?.[b.id],
    };
  });

  return {
    title: script.title,
    fps,
    totalFrames: Math.max(1, cursor),
    beats,
  };
}

export function beatAtFrame(timeline: BeatTimeline, frame: number): TimelineBeat {
  for (const b of timeline.beats) {
    if (frame >= b.startFrame && frame < b.endFrame) return b;
  }
  return timeline.beats[timeline.beats.length - 1];
}


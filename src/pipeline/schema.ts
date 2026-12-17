export type DurationOption = 30 | 45 | 60;
export type ShotHint = 'wide' | 'medium' | 'close' | 'establishing' | 'tracking';
export type StoryMood = 'warm' | 'tense' | 'melancholy' | 'hopeful' | 'dramatic';

export interface BeatSpec {
  id: string;
  narration: string;
  set: string;
  light: string;
  cast: string[];
  crowd: number;
  shot: ShotHint;
  badge?: string;
  flash?: boolean;
  kick?: boolean;
  mood?: StoryMood;
}

export interface StoryScript {
  title: string;
  duration: DurationOption;
  mood?: StoryMood;
  beats: BeatSpec[];
}

const VALID_DURATIONS = new Set<number>([30, 45, 60]);
const VALID_SHOTS = new Set<string>(['wide', 'medium', 'close', 'establishing', 'tracking']);
const VALID_MOODS = new Set<string>(['warm', 'tense', 'melancholy', 'hopeful', 'dramatic']);

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function wordBudget(duration: DurationOption): { min: number; max: number; wps: number } {
  const wps = 2.5;
  return {
    wps,
    min: Math.floor(duration * 1.5),
    max: Math.ceil(duration * 3.0),
  };
}

export function validateScript(
  input: unknown,
): { ok: true; data: StoryScript } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Root must be a JSON object'] };
  }

  const obj = input as Record<string, unknown>;
  if (!isNonEmptyString(obj.title)) errors.push('title must be a non-empty string');

  if (typeof obj.duration !== 'number' || !VALID_DURATIONS.has(obj.duration)) {
    errors.push('duration must be 30, 45, or 60');
  }

  if (obj.mood !== undefined && (!isNonEmptyString(obj.mood) || !VALID_MOODS.has(obj.mood))) {
    errors.push(`mood must be one of: ${[...VALID_MOODS].join(', ')}`);
  }

  const beatIds = new Set<string>();
  let totalWords = 0;

  if (!Array.isArray(obj.beats) || obj.beats.length === 0) {
    errors.push('beats must be a non-empty array');
  } else {
    obj.beats.forEach((b, i) => {
      if (!b || typeof b !== 'object' || Array.isArray(b)) {
        errors.push(`beats[${i}] must be an object`);
        return;
      }
      const bt = b as Record<string, unknown>;
      if (!isNonEmptyString(bt.id)) {
        errors.push(`beats[${i}].id must be a non-empty string`);
      } else if (beatIds.has(bt.id)) {
        errors.push(`beats[${i}].id "${bt.id}" is duplicated`);
      } else {
        beatIds.add(bt.id);
      }

      if (!isNonEmptyString(bt.narration)) {
        errors.push(`beats[${i}].narration must be a non-empty string`);
      } else {
        totalWords += countWords(bt.narration);
      }

      if (!isNonEmptyString(bt.set)) errors.push(`beats[${i}].set must be a non-empty string`);
      if (!isNonEmptyString(bt.light)) errors.push(`beats[${i}].light must be a non-empty string`);

      if (!Array.isArray(bt.cast) || bt.cast.some((c) => !isNonEmptyString(c))) {
        errors.push(`beats[${i}].cast must be an array of non-empty strings`);
      }

      if (typeof bt.crowd !== 'number' || !Number.isInteger(bt.crowd) || bt.crowd < 0) {
        errors.push(`beats[${i}].crowd must be a non-negative integer`);
      }

      if (!isNonEmptyString(bt.shot) || !VALID_SHOTS.has(bt.shot)) {
        errors.push(`beats[${i}].shot must be one of: ${[...VALID_SHOTS].join(', ')}`);
      }

      if (bt.badge !== undefined && !isNonEmptyString(bt.badge)) {
        errors.push(`beats[${i}].badge must be a non-empty string if provided`);
      }
      if (bt.flash !== undefined && typeof bt.flash !== 'boolean') {
        errors.push(`beats[${i}].flash must be a boolean if provided`);
      }
      if (bt.kick !== undefined && typeof bt.kick !== 'boolean') {
        errors.push(`beats[${i}].kick must be a boolean if provided`);
      }
      if (bt.mood !== undefined && (!isNonEmptyString(bt.mood) || !VALID_MOODS.has(bt.mood))) {
        errors.push(`beats[${i}].mood must be one of: ${[...VALID_MOODS].join(', ')}`);
      }
    });
  }

  if (typeof obj.duration === 'number' && VALID_DURATIONS.has(obj.duration) && Array.isArray(obj.beats) && obj.beats.length > 0) {
    const budget = wordBudget(obj.duration as DurationOption);
    if (totalWords < budget.min || totalWords > budget.max) {
      errors.push(`total narration words (${totalWords}) outside budget [${budget.min}, ${budget.max}] for ${obj.duration}s`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: input as StoryScript };
}

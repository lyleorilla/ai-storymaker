export type DurationOption = 30 | 45 | 60;
export type LanguageCode = 'tl' | 'en';
export type ShotHint = 'wide' | 'medium' | 'close' | 'establishing' | 'tracking';
export type StoryMood = 'warm' | 'tense' | 'melancholy' | 'hopeful' | 'dramatic';

export const ALLOWED_SETS = ['street-market', 'house-interior', 'open-field', 'stage'] as const;
export type SetId = (typeof ALLOWED_SETS)[number];

export const WPS_BY_LANG: Record<LanguageCode, number> = {
  tl: 3.2,
  en: 3.7,
};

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
  lang?: LanguageCode;
  mood?: StoryMood;
  beats: BeatSpec[];
}

const VALID_DURATIONS = new Set<number>([30, 45, 60]);
const VALID_SHOTS = new Set<string>(['wide', 'medium', 'close', 'establishing', 'tracking']);
const VALID_MOODS = new Set<string>(['warm', 'tense', 'melancholy', 'hopeful', 'dramatic']);
const ALLOWED_SET_LOOKUP = new Set<string>(ALLOWED_SETS);

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function wordBudget(duration: DurationOption, lang: LanguageCode = 'tl', wpsOverride?: number) {
  const wps = wpsOverride ?? WPS_BY_LANG[lang];
  const target = duration * wps;
  return {
    wps,
    target,
    warnMin: Math.floor(target * 0.9),
    warnMax: Math.ceil(target * 1.1),
    min: Math.floor(target * 0.75),
    max: Math.ceil(target * 1.25),
  };
}

export function validateScript(
  input: unknown,
  opts?: { lang?: LanguageCode; wps?: number },
): { ok: true; data: StoryScript; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Root must be a JSON object'], warnings };
  }

  const obj = input as Record<string, unknown>;
  if (!isNonEmptyString(obj.title)) errors.push('title must be a non-empty string');

  if (typeof obj.duration !== 'number' || !VALID_DURATIONS.has(obj.duration)) {
    errors.push('duration must be 30, 45, or 60');
  }

  const lang: LanguageCode = obj.lang === 'en' ? 'en' : opts?.lang ?? 'tl';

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

      if (!isNonEmptyString(bt.set)) {
        errors.push(`beats[${i}].set must be a non-empty string`);
      } else if (!ALLOWED_SET_LOOKUP.has(bt.set)) {
        warnings.push(`beats[${i}].set "${bt.set}" unknown; falling back to "stage"`);
        bt.set = 'stage';
      }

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
    const budget = wordBudget(obj.duration as DurationOption, lang, opts?.wps);
    if (totalWords < budget.min || totalWords > budget.max) {
      errors.push(
        `total narration words (${totalWords}) outside +-25% budget [${budget.min}, ${budget.max}] for ${obj.duration}s (${lang} @ ${budget.wps} WPS)`,
      );
    } else if (totalWords < budget.warnMin || totalWords > budget.warnMax) {
      warnings.push(
        `total narration words (${totalWords}) outside +-10% target [${budget.warnMin}, ${budget.warnMax}] for ${obj.duration}s (${lang} @ ${budget.wps} WPS)`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors, warnings };
  return { ok: true, data: input as StoryScript, warnings };
}

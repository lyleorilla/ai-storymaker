export type CameraFraming = 'wide' | 'medium' | 'close' | 'establishing' | 'tracking';

export type StoryMood = 'warm' | 'tense' | 'melancholy' | 'hopeful' | 'dramatic';

export interface CharacterSpec {
  id: string;
  name: string;
  role: string;
}

export interface DialogueLine {
  speaker: string;
  line: string;
}

export interface ShotSpec {
  id: string;
  durationSec: number;
  set: string;
  camera: CameraFraming;
  action: string;
  characters?: string[];
  dialogue?: DialogueLine[];
}

export interface StoryScript {
  title: string;
  mood: StoryMood;
  characters: CharacterSpec[];
  shots: ShotSpec[];
}

const VALID_CAMERAS = new Set<string>(['wide', 'medium', 'close', 'establishing', 'tracking']);
const VALID_MOODS = new Set<string>(['warm', 'tense', 'melancholy', 'hopeful', 'dramatic']);

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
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
  if (!isNonEmptyString(obj.mood) || !VALID_MOODS.has(obj.mood)) {
    errors.push(`mood must be one of: ${[...VALID_MOODS].join(', ')}`);
  }

  const characterIds = new Set<string>();
  if (!Array.isArray(obj.characters) || obj.characters.length === 0) {
    errors.push('characters must be a non-empty array');
  } else {
    obj.characters.forEach((c, i) => {
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        errors.push(`characters[${i}] must be an object`);
        return;
      }
      const ch = c as Record<string, unknown>;
      if (!isNonEmptyString(ch.id)) errors.push(`characters[${i}].id must be a non-empty string`);
      else characterIds.add(ch.id);
      if (!isNonEmptyString(ch.name)) errors.push(`characters[${i}].name must be a non-empty string`);
      if (!isNonEmptyString(ch.role)) errors.push(`characters[${i}].role must be a non-empty string`);
    });
  }

  const shotIds = new Set<string>();
  if (!Array.isArray(obj.shots) || obj.shots.length === 0) {
    errors.push('shots must be a non-empty array');
  } else {
    obj.shots.forEach((s, i) => {
      if (!s || typeof s !== 'object' || Array.isArray(s)) {
        errors.push(`shots[${i}] must be an object`);
        return;
      }
      const sh = s as Record<string, unknown>;
      if (!isNonEmptyString(sh.id)) {
        errors.push(`shots[${i}].id must be a non-empty string`);
      } else if (shotIds.has(sh.id)) {
        errors.push(`shots[${i}].id "${sh.id}" is duplicated`);
      } else {
        shotIds.add(sh.id);
      }

      if (typeof sh.durationSec !== 'number' || !Number.isFinite(sh.durationSec) || sh.durationSec <= 0 || sh.durationSec > 60) {
        errors.push(`shots[${i}].durationSec must be a number in (0, 60]`);
      }
      if (!isNonEmptyString(sh.set)) errors.push(`shots[${i}].set must be a non-empty string`);
      if (!isNonEmptyString(sh.camera) || !VALID_CAMERAS.has(sh.camera)) {
        errors.push(`shots[${i}].camera must be one of: ${[...VALID_CAMERAS].join(', ')}`);
      }
      if (!isNonEmptyString(sh.action)) errors.push(`shots[${i}].action must be a non-empty string`);

      if (sh.characters !== undefined) {
        if (!Array.isArray(sh.characters)) {
          errors.push(`shots[${i}].characters must be an array`);
        } else {
          sh.characters.forEach((cid, j) => {
            if (!isNonEmptyString(cid)) {
              errors.push(`shots[${i}].characters[${j}] must be a non-empty string`);
            } else if (characterIds.size > 0 && !characterIds.has(cid)) {
              errors.push(`shots[${i}].characters[${j}] "${cid}" is not in characters`);
            }
          });
        }
      }

      if (sh.dialogue !== undefined) {
        if (!Array.isArray(sh.dialogue)) {
          errors.push(`shots[${i}].dialogue must be an array`);
        } else {
          sh.dialogue.forEach((d, j) => {
            if (!d || typeof d !== 'object' || Array.isArray(d)) {
              errors.push(`shots[${i}].dialogue[${j}] must be an object`);
              return;
            }
            const dl = d as Record<string, unknown>;
            if (!isNonEmptyString(dl.speaker)) {
              errors.push(`shots[${i}].dialogue[${j}].speaker must be a non-empty string`);
            } else if (characterIds.size > 0 && !characterIds.has(dl.speaker)) {
              errors.push(`shots[${i}].dialogue[${j}].speaker "${dl.speaker}" is not in characters`);
            }
            if (!isNonEmptyString(dl.line)) {
              errors.push(`shots[${i}].dialogue[${j}].line must be a non-empty string`);
            }
          });
        }
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: input as StoryScript };
}

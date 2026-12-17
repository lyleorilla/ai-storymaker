import { wordBudget, type DurationOption } from './schema.ts';

export const SYSTEM_PROMPT = `You are a storyboard and scriptwriter for a 3D animated short film.
Output ONLY a valid JSON object matching this exact beat-model schema:
{
  "title": "string",
  "duration": 30 | 45 | 60,
  "mood": "warm" | "tense" | "melancholy" | "hopeful" | "dramatic",
  "beats": [
    {
      "id": "string",
      "narration": "string",
      "set": "string",
      "light": "string",
      "cast": ["string"],
      "crowd": number (integer >= 0),
      "shot": "wide" | "medium" | "close" | "establishing" | "tracking",
      "badge": "string (optional)",
      "flash": boolean (optional),
      "kick": boolean (optional),
      "mood": "warm" | "tense" | "melancholy" | "hopeful" | "dramatic" (optional)
    }
  ]
}
Rules:
- Use hard cuts between beats (no crossfades or transitions).
- Keep total narration words within the duration word budget (~2.5 words/sec).
- Return raw JSON only, with no markdown fences or commentary.`;

export function buildUserPrompt(
  premise: string,
  opts?: { duration?: DurationOption; maxBeats?: number },
): string {
  const duration: DurationOption = opts?.duration ?? 30;
  const maxBeats = opts?.maxBeats ?? 6;
  const budget = wordBudget(duration);
  return `Write a ${duration}s (${maxBeats}-beat, ${budget.min}–${budget.max} narration words) 3D animated short script for this premise:\n\n${premise.trim()}`;
}

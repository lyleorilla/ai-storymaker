export const SYSTEM_PROMPT = `You are a storyboard and scriptwriter for a 3D animated short film.
Output ONLY a valid JSON object matching this exact schema:
{
  "title": "string",
  "mood": "warm" | "tense" | "melancholy" | "hopeful" | "dramatic",
  "characters": [
    { "id": "string", "name": "string", "role": "string" }
  ],
  "shots": [
    {
      "id": "string",
      "durationSec": number (0 < durationSec <= 60),
      "set": "string",
      "camera": "wide" | "medium" | "close" | "establishing" | "tracking",
      "action": "string",
      "characters": ["character_id"],
      "dialogue": [{ "speaker": "character_id", "line": "string" }]
    }
  ]
}
Rules:
- Use hard cuts between shots (no crossfades or transitions).
- Keep a single consistent mood across the entire script.
- Every character id in shots[].characters and shots[].dialogue[].speaker must exist in characters[].id.
- Return raw JSON only, with no markdown fences or commentary.`;

export function buildUserPrompt(
  premise: string,
  opts?: { maxShots?: number; targetDurationSec?: number },
): string {
  const maxShots = opts?.maxShots ?? 6;
  const targetDurationSec = opts?.targetDurationSec ?? 30;
  return `Write a ${maxShots}-shot (approx ${targetDurationSec}s total) 3D animated short script for this premise:\n\n${premise.trim()}`;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompts.ts';
import { countWords, validateScript, wordBudget, type DurationOption, type StoryScript } from './schema.ts';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const REQUIRED_ENV = ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'] as const;

export function parseDotEnv(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function loadLlmConfig(cwd = process.cwd()): { config?: LlmConfig; missing: string[] } {
  const envPath = path.join(cwd, '.env');
  const fileEnv = fs.existsSync(envPath) ? parseDotEnv(fs.readFileSync(envPath, 'utf8')) : {};
  const get = (k: string) => process.env[k]?.trim() || fileEnv[k]?.trim() || '';

  const missing = REQUIRED_ENV.filter((k) => !get(k));
  if (missing.length > 0) return { missing: [...missing] };

  return {
    missing: [],
    config: {
      baseUrl: get('LLM_BASE_URL').replace(/\/+$/, ''),
      apiKey: get('LLM_API_KEY'),
      model: get('LLM_MODEL'),
    },
  };
}

function redactSecret(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join('[REDACTED]') : text;
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Could not extract valid JSON object from LLM response');
  }
}

export function shortenBeatsToBudget(script: StoryScript): StoryScript {
  const budget = wordBudget(script.duration);
  const total = script.beats.reduce((sum, b) => sum + countWords(b.narration), 0);
  if (total <= budget.max) return script;

  const ratio = budget.max / total;
  return {
    ...script,
    beats: script.beats.map((b) => {
      const words = b.narration.trim().split(/\s+/);
      const keep = Math.max(1, Math.floor(words.length * ratio));
      return { ...b, narration: words.slice(0, keep).join(' ') };
    }),
  };
}

async function fetchWithBackoff(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  apiKey: string,
  sleepFn: (ms: number) => Promise<void>,
): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetchFn(url, init);
    if (res.status !== 429 && res.status < 500) return res;
    if (attempt < 2) {
      await sleepFn(200 * 2 ** attempt);
      continue;
    }
    const body = redactSecret(await res.text().catch(() => ''), apiKey);
    throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 200)}`);
  }
  throw new Error('LLM request failed after retries');
}

export async function generateScript(
  premise: string,
  opts?: {
    duration?: DurationOption;
    maxBeats?: number;
    config?: LlmConfig;
    fetchImpl?: typeof fetch;
    cacheDir?: string;
    noCache?: boolean;
    review?: boolean;
    sleepFn?: (ms: number) => Promise<void>;
    onProgress?: (msg: string) => void;
  },
): Promise<{ script: StoryScript; cached: boolean; review: boolean }> {
  let config = opts?.config;
  if (!config) {
    const loaded = loadLlmConfig();
    if (!loaded.config) {
      throw new Error(`Missing LLM environment variables: ${loaded.missing.join(', ')}`);
    }
    config = loaded.config;
  }

  const duration: DurationOption = opts?.duration ?? 30;
  const review = opts?.review ?? process.argv.includes('--review');
  const log = opts?.onProgress ?? (() => {});
  log(`Model: ${config.model} | Base URL: ${config.baseUrl}`);

  const cacheDir = opts?.cacheDir ?? path.join(process.cwd(), '.cache', 'llm');
  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({ model: config.model, duration, premise: premise.trim() }))
    .digest('hex');
  const cachePath = path.join(cacheDir, `${cacheKey}.json`);

  if (!opts?.noCache && fs.existsSync(cachePath)) {
    const cachedJson = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    const checked = validateScript(cachedJson);
    if (checked.ok) {
      const words = checked.data.beats.reduce((s, b) => s + countWords(b.narration), 0);
      const b = wordBudget(checked.data.duration, checked.data.lang ?? 'tl');
      log(`Cache: hit | Words: ${words} (budget ${b.min}–${b.max}, target ${Math.round(b.target)})`);
      return { script: checked.data, cached: true, review };
    }
  }
  log('Cache: miss');
  log('Calling LLM...');

  const fetchFn = opts?.fetchImpl ?? fetch;
  const sleepFn = opts?.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(premise, { duration, maxBeats: opts?.maxBeats }) },
  ];

  let lastError = 'Unknown validation error';
  for (let attempt = 0; attempt < 3; attempt++) {
    log(`Attempt ${attempt + 1}/3...`);
    const res = await fetchWithBackoff(
      fetchFn,
      `${config.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          messages,
        }),
      },
      config.apiKey,
      sleepFn,
    );

    if (!res.ok) {
      const body = redactSecret(await res.text().catch(() => ''), config.apiKey);
      throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      lastError = 'LLM response missing choices[0].message.content';
      continue;
    }

    try {
      const parsed = extractJson(content);
      const checked = validateScript(parsed);
      if (checked.ok) {
        const finalScript = shortenBeatsToBudget(checked.data);
        const words = finalScript.beats.reduce((s, b) => s + countWords(b.narration), 0);
        const b = wordBudget(finalScript.duration, finalScript.lang ?? 'tl');
        log(`Validated | Words: ${words} (budget ${b.min}–${b.max}, target ${Math.round(b.target)})`);
        if (!opts?.noCache) {
          fs.mkdirSync(cacheDir, { recursive: true });
          fs.writeFileSync(cachePath, JSON.stringify(finalScript, null, 2));
        }
        return { script: finalScript, cached: false, review };
      }
      lastError = checked.errors.join('; ');
      log(`Attempt ${attempt + 1} validation errors: ${lastError}`);
      messages.push({ role: 'assistant', content });
      messages.push({
        role: 'user',
        content: `Fix these schema errors and return ONLY valid JSON:\n- ${checked.errors.join('\n- ')}`,
      });
    } catch (err) {
      lastError = redactSecret(err instanceof Error ? err.message : String(err), config.apiKey);
      log(`Attempt ${attempt + 1} JSON error: ${lastError}`);
      messages.push({ role: 'assistant', content });
      messages.push({
        role: 'user',
        content: `Your response was not valid JSON (${lastError}). Return ONLY valid JSON.`,
      });
    }
  }

  throw new Error(`Invalid script from LLM after 3 attempts: ${lastError}`);
}

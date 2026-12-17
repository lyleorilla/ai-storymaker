import fs from 'node:fs';
import path from 'node:path';
import { buildUserPrompt, SYSTEM_PROMPT } from './prompts.ts';
import { validateScript, type StoryScript } from './schema.ts';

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

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

export async function generateScript(
  premise: string,
  opts?: {
    maxShots?: number;
    targetDurationSec?: number;
    config?: LlmConfig;
    fetchImpl?: typeof fetch;
  },
): Promise<StoryScript> {
  let config = opts?.config;
  if (!config) {
    const loaded = loadLlmConfig();
    if (!loaded.config) {
      throw new Error(`Missing LLM environment variables: ${loaded.missing.join(', ')}`);
    }
    config = loaded.config;
  }

  const fetchFn = opts?.fetchImpl ?? fetch;
  const res = await fetchFn(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(premise, opts) },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('LLM response missing choices[0].message.content');
  }

  const parsed = extractJson(content);
  const checked = validateScript(parsed);
  if (!checked.ok) {
    throw new Error(`Invalid script from LLM: ${checked.errors.join('; ')}`);
  }
  return checked.data;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadLlmConfig } from './llm.ts';
import type { StoryScript } from './schema.ts';

export interface ImageProvider {
  name: string;
  ext: 'png' | 'svg';
  generate(prompt: string, outPath: string): Promise<void>;
}

export class OpenAiImageProvider implements ImageProvider {
  name = 'openai-images';
  ext = 'png' as const;
  private baseUrl: string;
  private apiKey: string;
  private model: string;
  private fetchImpl: typeof fetch;

  constructor(opts: { baseUrl: string; apiKey: string; model?: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? 'dall-e-3';
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async generate(prompt: string, outPath: string): Promise<void> {
    const res = await this.fetchImpl(`${this.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        prompt,
        n: 1,
        size: '1024x1792',
        response_format: 'b64_json',
      }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).split(this.apiKey).join('[REDACTED]');
      throw new Error(`Image API failed (${res.status}): ${body.slice(0, 200)}`);
    }
    const data = (await res.json()) as { data?: Array<{ b64_json?: string }> };
    const b64 = data.data?.[0]?.b64_json;
    if (!b64) throw new Error('Image API response missing data[0].b64_json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
  }
}

export class PlaceholderImageProvider implements ImageProvider {
  name = 'placeholder-svg';
  ext = 'svg' as const;

  async generate(prompt: string, outPath: string): Promise<void> {
    const hash = crypto.createHash('md5').update(prompt).digest('hex');
    const c1 = `#${hash.slice(0, 6)}`;
    const c2 = `#${hash.slice(6, 12)}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
  <rect width="1080" height="1920" fill="url(#g)"/>
</svg>`;
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, svg, 'utf8');
  }
}

export function buildBackgroundPrompt(set: string, light: string, mood: string): string {
  return [
    `Detailed illustrated background for a vertical 9:16 animated short film.`,
    `Setting: ${set}. Lighting: ${light}. Mood: ${mood}.`,
    `Clean composition with open foreground space for simple stickman characters.`,
    `No text, no captions, no watermarks, no logos, no characters.`,
  ].join(' ');
}

export async function generateSceneBackgrounds(
  script: StoryScript,
  opts?: {
    provider?: ImageProvider;
    cacheDir?: string;
  },
): Promise<Record<string, string>> {
  let provider = opts?.provider;
  if (!provider) {
    const baseUrl = process.env.IMAGE_BASE_URL?.trim();
    const apiKey = process.env.IMAGE_API_KEY?.trim();
    const model = process.env.IMAGE_MODEL?.trim();
    if (baseUrl && apiKey) {
      provider = new OpenAiImageProvider({ baseUrl, apiKey, model });
    } else {
      const llm = loadLlmConfig();
      provider = llm.config && process.env.IMAGE_MODEL?.trim()
        ? new OpenAiImageProvider({ baseUrl: llm.config.baseUrl, apiKey: llm.config.apiKey, model: process.env.IMAGE_MODEL.trim() })
        : new PlaceholderImageProvider();
    }
  }

  const cacheDir = opts?.cacheDir ?? path.join(process.cwd(), 'public', 'backgrounds');
  fs.mkdirSync(cacheDir, { recursive: true });

  const sceneCache = new Map<string, string>();
  const out: Record<string, string> = {};

  for (const beat of script.beats) {
    const mood = beat.mood ?? script.mood ?? 'warm';
    const sceneKey = `${beat.set}|${beat.light}|${mood}`;
    let publicUrl = sceneCache.get(sceneKey);

    if (!publicUrl) {
      const prompt = buildBackgroundPrompt(beat.set, beat.light, mood);
      const hash = crypto.createHash('sha256').update(`${provider.name}|${prompt}`).digest('hex');
      const fileName = `${hash}.${provider.ext}`;
      const filePath = path.join(cacheDir, fileName);
      if (!fs.existsSync(filePath)) {
        await provider.generate(prompt, filePath);
      }
      publicUrl = `/backgrounds/${fileName}`;
      sceneCache.set(sceneKey, publicUrl);
    }
    out[beat.id] = publicUrl;
  }

  return out;
}


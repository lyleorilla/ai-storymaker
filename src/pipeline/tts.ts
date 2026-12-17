import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { countWords, type LanguageCode, type StoryScript } from './schema.ts';

export interface TtsResult {
  file: string;
  durationSec: number;
  words: number;
  measuredWps: number;
  cached: boolean;
}

export interface TtsProvider {
  name: string;
  synthesize(text: string, lang: LanguageCode, outPath: string): Promise<number>;
}

export function probeAudioDurationSec(filePath: string): number {
  const out = execFileSync('afinfo', [filePath], { encoding: 'utf8' });
  const m = out.match(/estimated duration:\s*([\d.]+)\s*sec/i);
  if (m) return Number(m[1]);
  throw new Error(`Could not parse audio duration from afinfo for ${filePath}`);
}

export class MacSayTtsProvider implements TtsProvider {
  name = 'macos-say';

  async synthesize(text: string, _lang: LanguageCode, outPath: string): Promise<number> {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    execFileSync('say', ['-o', outPath, text]);
    return probeAudioDurationSec(outPath);
  }
}

export async function synthesizeScriptAudio(
  script: StoryScript,
  opts?: {
    provider?: TtsProvider;
    cacheDir?: string;
    lang?: LanguageCode;
  },
): Promise<{ beats: TtsResult[]; avgWps: number }> {
  const provider = opts?.provider ?? new MacSayTtsProvider();
  const cacheDir = opts?.cacheDir ?? path.join(process.cwd(), 'public', 'tts');
  const lang: LanguageCode = opts?.lang ?? script.lang ?? 'tl';
  fs.mkdirSync(cacheDir, { recursive: true });

  const results: TtsResult[] = [];
  let totalWords = 0;
  let totalSec = 0;

  for (const beat of script.beats) {
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify({ provider: provider.name, lang, text: beat.narration }))
      .digest('hex');
    const audioPath = path.join(cacheDir, `${key}.aiff`);
    const metaPath = path.join(cacheDir, `${key}.json`);
    const words = countWords(beat.narration);

    let durationSec: number;
    let cached = false;
    if (fs.existsSync(audioPath) && fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { durationSec: number };
      durationSec = meta.durationSec;
      cached = true;
    } else {
      durationSec = await provider.synthesize(beat.narration, lang, audioPath);
      fs.writeFileSync(metaPath, JSON.stringify({ durationSec, words, lang }));
    }

    totalWords += words;
    totalSec += durationSec;
    results.push({
      file: `/tts/${path.basename(audioPath)}`,
      durationSec,
      words,
      measuredWps: durationSec > 0 ? Number((words / durationSec).toFixed(2)) : 0,
      cached,
    });
  }

  return {
    beats: results,
    avgWps: totalSec > 0 ? Number((totalWords / totalSec).toFixed(2)) : 0,
  };
}

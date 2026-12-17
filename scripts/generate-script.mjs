import fs from 'node:fs';
import path from 'node:path';
import { generateScript } from '../src/pipeline/llm.ts';

const args = process.argv.slice(2);
const review = args.includes('--review');
const durIdx = args.indexOf('--duration');
const duration = durIdx !== -1 ? Number(args[durIdx + 1]) : 30;
const inputArg = args.find((a, i) => !a.startsWith('--') && (durIdx === -1 || i !== durIdx + 1));

if (!inputArg) {
  console.error('Usage: node scripts/generate-script.mjs "<story|path/to/story.md>" [--duration 30|45|60] [--review]');
  process.exit(1);
}

const isFile = fs.existsSync(inputArg);
console.log(isFile ? `Story file: ${path.resolve(inputArg)}` : 'Story input: inline premise');
const story = isFile ? fs.readFileSync(inputArg, 'utf8') : inputArg;

try {
  const res = await generateScript(story, {
    duration: duration === 45 || duration === 60 ? duration : 30,
    review,
    onProgress: (msg) => console.log(msg),
  });

  const outPath = path.join(process.cwd(), 'out', 'script.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(res.script, null, 2));
  console.log(`Success: wrote ${outPath} (cached=${res.cached}, review=${res.review})`);
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

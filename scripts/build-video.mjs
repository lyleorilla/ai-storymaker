import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { generateSceneBackgrounds } from '../src/pipeline/images.ts';
import { generateScript } from '../src/pipeline/llm.ts';
import { validateScript } from '../src/pipeline/schema.ts';
import { buildBeatTimeline } from '../src/pipeline/timeline.ts';
import { synthesizeScriptAudio } from '../src/pipeline/tts.ts';

const args = process.argv.slice(2);
const flagVal = (name, def) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : def;
};

const storyPath = args.find((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--'))) ?? 'story.md';
const preset = flagVal('--preset', 'block');
const duration = Number(flagVal('--duration', '30'));
const outPath = flagVal('--out', 'out/story/final.mp4');
const frames = flagVal('--frames', '');
const scriptPath = flagVal('--script', 'out/script.json');
const skipLlm = args.includes('--skip-llm');
const skipTts = args.includes('--skip-tts');
const skipImages = args.includes('--skip-images');

let script;
if (skipLlm && fs.existsSync(scriptPath)) {
  const raw = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
  const checked = validateScript(raw);
  if (!checked.ok) {
    console.error('Invalid script:', checked.errors.join('; '));
    process.exit(1);
  }
  script = checked.data;
  console.log(`Loaded script: ${scriptPath}`);
} else {
  const premise = fs.readFileSync(storyPath, 'utf8');
  const res = await generateScript(premise, {
    duration: duration === 45 || duration === 60 ? duration : 30,
    onProgress: (m) => console.log(m),
  });
  script = res.script;
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.writeFileSync(scriptPath, JSON.stringify(script, null, 2));
}

let beatAudio;
if (!skipTts) {
  const tts = await synthesizeScriptAudio(script);
  console.log(`TTS (${tts.beats.filter((b) => b.cached).length}/${tts.beats.length} cached) | measured avg WPS: ${tts.avgWps}`);
  beatAudio = tts.beats.map((b) => ({ file: b.file, durationSec: b.durationSec }));
}

let beatBackgrounds;
if (!skipImages) {
  beatBackgrounds = await generateSceneBackgrounds(script);
  console.log(`Backgrounds: ${new Set(Object.values(beatBackgrounds)).size} unique scenes`);
}

const timeline = buildBeatTimeline(script, { beatAudio, beatBackgrounds });
const timelinePath = path.join(path.dirname(outPath), 'timeline.json');
fs.mkdirSync(path.dirname(timelinePath), { recursive: true });
fs.writeFileSync(timelinePath, JSON.stringify(timeline, null, 2));
console.log(`Timeline: ${timeline.beats.length} beats, ${timeline.totalFrames} frames @ ${timeline.fps}fps`);

const propsFile = path.join(path.dirname(outPath), 'render-props.json');
fs.writeFileSync(propsFile, JSON.stringify({ perf: preset, timeline }));

execFileSync(
  'npx',
  [
    'remotion',
    'render',
    'StoryShort',
    outPath,
    `--props=${propsFile}`,
    '--concurrency=1',
    '--muted',
    ...(frames ? [`--frames=${frames}`] : []),
    '--browser-executable=/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '--gl=angle',
  ],
  { stdio: 'inherit' },
);
console.log(`Rendered: ${outPath}`);

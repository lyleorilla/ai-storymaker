// Phase 3 bench: renders a CONTIGUOUS frame range of real story content as an actual mp4
// through the Node API (bundle + browser excluded from fps math but included in wall time).
// Usage:
//   node scripts/bench.mjs [--preset=draft] [--concurrency=1] [--frames=300-359]
//                          [--format=jpeg|png] [--jpeg-quality=90] [--out=out/story/bench.json]
// Prints a JSON line: { preset, concurrency, imageFormat, frames, fps, renderSeconds, ... }
import { selectComposition, renderMedia } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";
import { arg, bundleOnce, openRenderBrowser, BROWSER_EXECUTABLE } from "./render-common.mjs";

const preset = arg("preset", "draft");
const concurrency = Number(arg("concurrency", 1));
const range = arg("frames", "300-359").split("-").map(Number);
const imageFormat = arg("format", "png");
const jpegQuality = Number(arg("jpeg-quality", "") || 90);
const outJson = arg("out", "out/story/bench.json");

const t0 = Date.now();
const serveUrl = await bundleOnce();
const { browser, gl } = await openRenderBrowser();
const comp = await selectComposition({
  serveUrl,
  id: "StoryShort",
  inputProps: { perf: preset },
  browserExecutable: BROWSER_EXECUTABLE,
  chromiumOptions: { gl },
  logLevel: "error",
});
const bundleSeconds = (Date.now() - t0) / 1000;

const renderStart = Date.now();
await renderMedia({
  composition: { ...comp, durationInFrames: range[1] - range[0] + 1 },
  serveUrl,
  inputProps: { perf: preset },
  envVariables: { REMOTION_PERF: preset },
  codec: "h264",
  crf: 18,
  imageFormat,
  jpegQuality,
  frameRange: [0, range[1] - range[0]],
  concurrency,
  puppeteerInstance: browser,
  chromiumOptions: { gl },
  browserExecutable: BROWSER_EXECUTABLE,
  outputLocation: `out/story/bench-${preset}-c${concurrency}-${imageFormat}.mp4`,
  overwrite: true,
  logLevel: "error",
});
const renderSeconds = (Date.now() - renderStart) / 1000;
await browser.close(true);

const frames = range[1] - range[0] + 1;
const result = {
  preset, concurrency, imageFormat, jpegQuality,
  frameRange: `${range[0]}-${range[1]}`, frames,
  renderSeconds: +renderSeconds.toFixed(2),
  fps: +(frames / renderSeconds).toFixed(3),
  bundleSeconds: +bundleSeconds.toFixed(2),
  gl,
  estimatedMinutesFor45s: +((45 * 30) / (frames / renderSeconds) / 60).toFixed(1),
};
fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.writeFileSync(outJson, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));

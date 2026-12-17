// Phase 3.5 ablation matrix: one bundle, one browser, N runs over the same 60 draft frames,
// one change at a time. Prints a markdown table (change, fps, delta vs baseline) and writes
// out/story/ablation.json. Usage: node scripts/ablate.mjs [--frames=300-359] [--concurrency=1]
// [--only=name,name] [--out=path] (baseline stays results[0]; include it when using --only)
import { selectComposition, renderMedia } from "@remotion/renderer";
import { arg, bundleOnce, openRenderBrowser, BROWSER_EXECUTABLE } from "./render-common.mjs";
import fs from "node:fs";
import path from "node:path";

const concurrency = Number(arg("concurrency", 1));
const range = arg("frames", "300-359").split("-").map(Number);
const frames = range[1] - range[0] + 1;

const VARIANTS = [
  { name: "baseline-draft", inputProps: { perf: "draft" } },
  { name: "no-ink-pass", inputProps: { perf: "draft", post: { ink: false } } },
  { name: "no-bloom", inputProps: { perf: "draft", post: { bloom: false } } },
  { name: "msaa-0", inputProps: { perf: "draft", perfOverride: { msaa: 0 } } },
  { name: "shadows-off", inputProps: { perf: "draft", perfOverride: { shadowScale: 0 } } },
  { name: "crowd-0", inputProps: { perf: "draft", perfOverride: { crowdScale: 0 } } },
  { name: "textures-025", inputProps: { perf: "draft", perfOverride: { paintScale: 0.25 } } },
  { name: "simple-world", inputProps: { perf: "draft", ablate: "simpleWorld", perfOverride: { crowdScale: 0.05 } } },
  { name: "empty-post-only", inputProps: { perf: "draft", ablate: "empty" } },
  // stacking / mechanism probes: does the capture cost follow WebGL fill rate, and do the wins stack?
  { name: "dpr-05", inputProps: { perf: "draft", post: { dpr: 0.5 } } },
  { name: "combo-noink-noshadow-nocrowd", inputProps: { perf: "draft", post: { ink: false }, perfOverride: { shadowScale: 0, crowdScale: 0 } } },
];

const only = String(arg("only", ""));
const variants = only ? VARIANTS.filter((v) => only.split(",").includes(v.name)) : VARIANTS;
const outPath = String(arg("out", "out/story/ablation.json"));

const serveUrl = await bundleOnce();
const { browser, gl } = await openRenderBrowser();
const comp = await selectComposition({
  serveUrl,
  id: "StoryShort",
  inputProps: { perf: "draft" },
  browserExecutable: BROWSER_EXECUTABLE,
  chromiumOptions: { gl },
  logLevel: "error",
});

const results = [];
for (const v of variants) {
  const t = Date.now();
  await renderMedia({
    composition: { ...comp, durationInFrames: frames },
    serveUrl,
    inputProps: v.inputProps,
    envVariables: { REMOTION_PERF: "draft" },
    codec: "h264",
    crf: 18,
    imageFormat: "png",
    frameRange: [0, frames - 1],
    concurrency,
    puppeteerInstance: browser,
    chromiumOptions: { gl },
    browserExecutable: BROWSER_EXECUTABLE,
    outputLocation: `out/story/ablate-${v.name}.mp4`,
    overwrite: true,
    logLevel: "error",
  });
  const secs = (Date.now() - t) / 1000;
  results.push({ name: v.name, inputProps: v.inputProps, seconds: +secs.toFixed(2), fps: +(frames / secs).toFixed(3) });
  console.error(JSON.stringify(results[results.length - 1]));
}
await browser.close(true);

const base = results[0].fps;
const rows = results.map((r) => ({ ...r, delta: +(r.fps - base).toFixed(3), x: +(r.fps / base).toFixed(2) }));
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(rows, null, 2));
console.log("| change | fps | delta vs baseline |");
console.log("|---|---|---|");
for (const r of rows) console.log(`| ${r.name} | ${r.fps} | ${r.delta >= 0 ? "+" : ""}${r.delta} (${r.x}x) |`);

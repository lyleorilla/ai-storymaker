// Phase 2 measurement harness: renders a fixed frame list of one composition in ONE browser
// (bundle + browser not included in per-frame timings) and prints per-frame wall time.
// One invocation per preset: PERF is module-level state, so presets must not share a JS context.
// Usage: node scripts/perf6.mjs --comp=BridgeShort|--comp=StoryShort --perf=final|draft|lite --out=out/perf/<dir>
import { bundle } from "@remotion/bundler";
import { openBrowser, selectComposition, renderFrames } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const comp = arg("comp", "StoryShort");
const perf = arg("perf", "");
const outDir = arg("out", "out/perf/run");

const FRAMES = arg("frames", "")
  .split(",")
  .filter(Boolean)
  .map(Number);
const FRAME_LIST = FRAMES.length ? FRAMES : [0, 150, 380, 1005, 1135, 1660, 1750]; // frame 0 = warm-up, excluded from the report
const inputProps = perf ? { perf } : {};
const envVariables = perf ? { REMOTION_PERF: perf } : {};

fs.mkdirSync(outDir, { recursive: true });

console.error(`bundling for ${comp} (perf=${perf || "-"})...`);
const serveUrl = await bundle({ entryPoint: "src/index.ts", onProgress: () => {} });

const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE ??
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const browser = await openBrowser("chrome", {
  browserExecutable,
  chromiumOptions: { gl: "angle" },
  logLevel: "error",
});

const composition = await selectComposition({
  serveUrl,
  id: comp,
  inputProps,
  browserExecutable,
  chromiumOptions: { gl: "angle" },
  logLevel: "error",
});

const times = new Map();
const t0 = Date.now();
await renderFrames({
  composition,
  serveUrl,
  inputProps,
  envVariables,
  frames: FRAME_LIST,
  concurrency: 1,
  puppeteerInstance: browser,
  imageFormat: "png",
  outputDir: outDir,
  outputFramesInSequence: true,
  chromiumOptions: { gl: "angle" },
  browserExecutable: process.env.REMOTION_BROWSER_EXECUTABLE ??
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  onFrameUpdate: (_n, _i, ms) => times.set(_i, ms),
  logLevel: "error",
});
const wall = (Date.now() - t0) / 1000;
await browser.close(true);

const report = { comp, perf, wallSeconds: wall, frames: {} };
for (const f of FRAME_LIST) report.frames[f] = times.get(f) ?? null;
fs.writeFileSync(path.join(outDir, "timing.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));

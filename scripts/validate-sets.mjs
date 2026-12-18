// Phase 12 integration validation: one timeline that walks through all four environments
// (market -> house -> field -> stage -> market again) with crowd variation, exercising set
// switches, visibility toggling and cast repositioning. Renders stills at transition
// boundaries and benches each set segment separately.
// Usage: node scripts/validate-sets.mjs [--bench]
import { selectComposition, renderStill, renderMedia } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";
import { bundleOnce, openRenderBrowser, BROWSER_EXECUTABLE } from "./render-common.mjs";

const OUT = "out/story/toon-preview";
const FPS = 30;
const BEAT = 60;

const cast = ["mang ben", "aling rosa"];
const walk = [
  { id: "m1", set: "street-market", shot: "medium", crowd: 8, narration: "Umaga sa palengke." },
  { id: "m2", set: "street-market", shot: "wide", crowd: 8, narration: "Buong palengke." },
  { id: "h1", set: "house-interior", shot: "medium", crowd: 2, narration: "Sa loob ng bahay." },
  { id: "h2", set: "house-interior", shot: "close", crowd: 0, narration: "Malapitan sa bahay." },
  { id: "f1", set: "open-field", shot: "wide", crowd: 6, narration: "Sa bukid." },
  { id: "f2", set: "open-field", shot: "tracking", crowd: 0, narration: "Naglalakad sa bukid." },
  { id: "s1", set: "stage", shot: "medium", crowd: 4, narration: "Sa entablado." },
  { id: "s2", set: "stage", shot: "wide", crowd: 0, narration: "Buong entablado." },
  { id: "m3", set: "street-market", shot: "medium", crowd: 8, narration: "Bumalik sa palengke." },
];
let cursor = 0;
const beats = walk.map((b, i) => {
  const beat = {
    id: b.id, index: i, startFrame: cursor, endFrame: cursor + BEAT, durationFrames: BEAT,
    narration: b.narration, set: b.set, cast, crowd: b.crowd, shot: b.shot, light: "morning",
    mood: "warm", flash: false, kick: false,
  };
  cursor += BEAT;
  return beat;
});
const timeline = { title: "Phase 12 Integration Walk", fps: FPS, totalFrames: cursor, beats };
// transition boundary stills: first frame after each cut (cuts at 120/240/360/480) + ends
const stills = [
  ["walk-market-wide", 118],
  ["cut-market-house", 120],
  ["cut-house-field", 240],
  ["cut-field-stage", 360],
  ["cut-stage-market", 480],
  ["walk-final", 539],
];

fs.mkdirSync(OUT, { recursive: true });
console.log("bundling...");
const serveUrl = await bundleOnce();
const { browser, gl } = await openRenderBrowser();
const comp = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "preview", timeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});

if (process.argv.includes("--bench")) {
  // bench each set segment: 30 frames inside that segment's beat
  for (const seg of [
    ["street-market", 10], ["house-interior", 130], ["open-field", 250], ["stage", 370],
  ]) {
    const [name, frame0] = seg;
    const profEntries = [];
    const onBrowserLog = (log) => {
      if (typeof log?.text === "string" && log.text.startsWith("__PROF__")) {
        try { profEntries.push(JSON.parse(log.text.slice(8))); } catch { /* ignore */ }
      }
    };
    const t0 = Date.now();
    await renderMedia({
      composition: comp,
      serveUrl, inputProps: { perf: "preview", timeline, profile: true },
      envVariables: { REMOTION_PERF: "preview" },
      codec: "h264", crf: 18, imageFormat: "jpeg", jpegQuality: 90,
      frameRange: [frame0, frame0 + 29], concurrency: 1, muted: true,
      puppeteerInstance: browser, onBrowserLog,
      chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
      outputLocation: path.join(OUT, `walk-${name}.mp4`), overwrite: true, logLevel: "error",
    });
    const secs = (Date.now() - t0) / 1000;
    const med = (xs) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
    const recs = profEntries.filter((r) => r.calls > 0);
    console.log(
      `${name}: 30 frames in ${secs.toFixed(1)} s = ${(30 / secs).toFixed(2)} fps | render ${med(recs.map((r) => r.renderMs)).toFixed(1)} ms, gpu ${med(recs.map((r) => r.gpuMs)).toFixed(1)} ms, draw calls ${med(recs.map((r) => r.calls))}, tris ${med(recs.map((r) => r.triangles))}`,
    );
  }
  await browser.close(true);
  console.log("bench done");
  process.exit(0);
}

for (const [name, frame] of stills) {
  await renderStill({
    composition: comp, serveUrl, frame,
    inputProps: { perf: "preview", timeline },
    output: path.join(OUT, `${name}.png`), overwrite: true,
    puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    imageFormat: "png", logLevel: "error",
  });
  console.log(`${name}: ${path.join(OUT, `${name}.png`)}`);
}
await browser.close(true);
console.log("done");

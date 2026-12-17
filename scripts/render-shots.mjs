// Node-API shot renderer (plan Phase 3 / design decision 2-3): bundles ONCE, reuses ONE browser,
// renders each shot as out/story/shots/<id>.mp4 with a hash cache, then concatenates with ffmpeg.
// Usage:
//   node scripts/render-shots.mjs [--shots=all|1,2,3] [--preset=draft|final|lite|preview|block]
//        [--format=png|jpeg] [--concurrency=1] [--no-concat]
import { selectComposition, renderMedia } from "@remotion/renderer";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { arg, bundleOnce, openRenderBrowser, BROWSER_EXECUTABLE, shotHash } from "./render-common.mjs";

const PRESET = arg("preset", "draft");
const IMAGE_FORMAT = arg("format", PRESET === "preview" ? "jpeg" : "png");
const JPEG_QUALITY = Number(arg("jpeg-quality", "") || 90);
const CONCURRENCY = Number(arg("concurrency", 1));
const SHOTS_ARG = String(arg("shots", "all"));
const DO_CONCAT = !process.argv.includes("--no-concat");

// shot table comes from the story module (pure data; Phase 6 swaps in compiled story.data.json)
const { SHOTS, XFADE, TOTAL } = await import("../src/videos/story/story.ts");
const shotCount = SHOTS.length;
const shotStart = (i) => SHOTS[i - 1].a - Math.floor((XFADE[i] ?? 0) / 2);
const shotEnd = (i) => (i < shotCount ? shotStart(i + 1) : TOTAL);

const wanted = SHOTS_ARG === "all" ? SHOTS.map((s) => s.id) : SHOTS_ARG.split(",").map(Number);
const outDir = "out/story/shots";
fs.mkdirSync(outDir, { recursive: true });

let serveUrl, browser, gl, comp;
const ensureRuntime = async () => {
  if (serveUrl) return;
  const t0 = Date.now();
  serveUrl = await bundleOnce();
  console.error(`bundled in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  ({ browser, gl } = await openRenderBrowser());
  comp = await selectComposition({
    serveUrl, id: "StoryShort", inputProps: { perf: PRESET },
    browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
  });
};

let totalRendered = 0, totalSkipped = 0, renderSecondsAll = 0;
const rendered = [];
for (const id of wanted) {
  const slice = { id, start: shotStart(id), end: shotEnd(id), frames: shotEnd(id) - shotStart(id) };
  const hash = shotHash({ shotSlice: slice, presetName: PRESET, imageFormat: IMAGE_FORMAT });
  const mp4 = path.join(outDir, `${id}.mp4`);
  const metaPath = path.join(outDir, `${id}.json`);
  const cached = fs.existsSync(mp4) && fs.existsSync(metaPath) && JSON.parse(fs.readFileSync(metaPath, "utf8")).hash === hash;
  if (cached) {
    totalSkipped++;
    console.log(`shot ${id}: cache hit (${slice.frames} f)`);
    rendered.push(id);
    continue;
  }
  await ensureRuntime();
  const t0 = Date.now();
  await renderMedia({
    composition: { ...comp, durationInFrames: slice.frames },
    serveUrl,
    inputProps: { perf: PRESET, shotId: id },
    envVariables: { REMOTION_PERF: PRESET },
    codec: "h264",
    crf: 18,
    imageFormat: IMAGE_FORMAT,
    jpegQuality: JPEG_QUALITY,
    frameRange: [0, slice.frames - 1],
    concurrency: CONCURRENCY,
    puppeteerInstance: browser,
    chromiumOptions: { gl },
    browserExecutable: BROWSER_EXECUTABLE,
    outputLocation: mp4,
    overwrite: true,
    logLevel: "error",
  });
  const secs = (Date.now() - t0) / 1000;
  renderSecondsAll += secs;
  totalRendered++;
  fs.writeFileSync(metaPath, JSON.stringify({ hash, frames: slice.frames, renderSeconds: +secs.toFixed(2), preset: PRESET, format: IMAGE_FORMAT }));
  console.log(`shot ${id}: rendered ${slice.frames} f in ${secs.toFixed(1)} s (${(slice.frames / secs).toFixed(3)} fps)`);
  rendered.push(id);
}

if (DO_CONCAT && rendered.length === shotCount && totalSkipped + totalRendered === shotCount) {
  const list = path.join(outDir, "concat.txt");
  fs.writeFileSync(list, SHOTS.map((s) => `file '${path.resolve(outDir, `${s.id}.mp4`)}'`).join("\n") + "\n");
  const target = `out/story/${PRESET}.mp4`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", target]);
  const dur = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", target]).toString().trim();
  console.log(`concat -> ${target} (${dur} s, ${TOTAL} frames = ${(TOTAL / 30).toFixed(1)} s)`);
  if (PRESET === "final") {
    const mix = "out/story/mix.wav"; // produced by the Phase 8 audio pipeline
    if (fs.existsSync(mix)) {
      const tmp = target.replace(/\.mp4$/, "-mux.mp4");
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", target, "-i", mix, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-shortest", tmp]);
      fs.renameSync(tmp, target);
      console.log(`muxed audio into ${target}`);
    } else {
      console.log("final: no out/story/mix.wav yet (Phase 8) — video only");
    }
  }
} else if (DO_CONCAT) {
  console.log(`concat skipped (${rendered.length}/${shotCount} shots present)`);
}

const lastBench = fs.existsSync("out/story/bench.json") ? JSON.parse(fs.readFileSync("out/story/bench.json", "utf8")) : null;
if (lastBench?.fps && lastBench.preset === PRESET) {
  const f = SHOTS.reduce((a, s) => a + (shotEnd(s.id) - shotStart(s.id)), 0);
  console.log(`estimate: ${f} frames at ${lastBench.fps} fps (${lastBench.preset} bench) = ${(f / lastBench.fps / 60).toFixed(1)} min`);
}
await browser?.close(true);
console.log(`done: ${totalRendered} rendered, ${totalSkipped} cache hits, ${renderSecondsAll.toFixed(1)} s render time`);

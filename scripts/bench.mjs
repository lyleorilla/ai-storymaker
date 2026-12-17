// Phase 3/3.5 bench: renders a CONTIGUOUS frame range of real story content as an actual mp4
// through the Node API (bundle + browser excluded from fps math but included in wall time).
// Usage:
//   node scripts/bench.mjs [--preset=draft] [--concurrency=1] [--frames=300-359]
//                          [--format=jpeg|png] [--jpeg-quality=90] [--out=out/story/bench.json]
//                          [--post={"ink":false}] [--override={"msaa":0}] [--ablate=simpleWorld]
//                          [--profile=true] [--tag=name]
// Prints a JSON line: { preset, concurrency, imageFormat, frames, fps, renderSeconds, ... , prof }
// With --profile=true, per-frame __PROF__ records are collected from the page console (prof.ts)
// and written next to the mp4 as *.prof.json; summary medians are included in the result line.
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
const post = arg("post", "");
const override = arg("override", "");
const ablate = arg("ablate", "");
const profile = arg("profile", "") === "true";
const tag = arg("tag", "");
const compId = arg("comp", "StoryShort");

const inputProps = {
  perf: preset,
  ...(post ? { post: JSON.parse(post) } : {}),
  ...(override ? { perfOverride: JSON.parse(override) } : {}),
  ...(ablate ? { ablate } : {}),
  ...(profile ? { profile: true } : {}),
};

const t0 = Date.now();
const serveUrl = await bundleOnce();
const { browser, gl } = await openRenderBrowser();
// collect __PROF__ lines (prof.ts) from every page Remotion opens during the render
const profEntries = [];
const onBrowserLog = (log) => {
  if (typeof log?.text === "string" && log.text.startsWith("__PROF__")) {
    try { profEntries.push(JSON.parse(log.text.slice(8))); } catch { /* ignore */ }
  }
};
// CDP call accounting (seek evaluates, waitForReady polls, screenshots): Remotion wraps the browser
// (no targetcreated events), so patch the fork's CDPSession prototype via a probe page instead —
// every session Remotion opens shares that class.
const cdpCalls = [];
const TRACE = process.env.REMOTION_TRACE === "1";
const traceEvents = [];
let traceState = 0; // 0 idle, 1 armed, 2 collecting, 3 done
{
  const probe = await browser.newPage({ logLevel: "error", indent: false, pageIndex: -1, onBrowserLog: null, onLog: () => {} });
  const proto = Object.getPrototypeOf(probe._client());
  const origSend = proto.send;
  const noBeyond = process.env.REMOTION_NO_BEYOND === "1"; // measurement: strip captureBeyondViewport
  const kick = process.env.REMOTION_KICK === "1"; // measurement: dirty the page before each capture
  const win = process.env.REMOTION_WIN === "1"; // measurement: captureWindow (current surface, no frame wait)
  proto.send = async function (method, params) {
    if (win && method === "Page.captureScreenshot" && params && typeof params === "object") {
      params.captureWindow = true;
      delete params.captureBeyondViewport;
    }
    if (kick && method === "Page.captureScreenshot") {
      await origSend.call(this, "Runtime.evaluate", {
        expression: "(() => { let d = document.getElementById('_kick'); if (!d) { d = document.createElement('div'); d.id = '_kick'; d.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px'; document.body.appendChild(d); } d.style.backgroundColor = d.style.backgroundColor === 'rgb(255, 255, 254)' ? 'rgb(255, 255, 255)' : 'rgb(255, 255, 254)'; })()",
      }).catch(() => {});
    }
    if (TRACE && method === "Page.captureScreenshot" && traceState === 0) {
      traceState = 1;
      this.on("Tracing.dataCollected", (e) => { if (e?.value) traceEvents.push(...e.value); });
      await origSend.call(this, "Tracing.start", {
        traceConfig: { includedCategories: ["disabled-by-default-devtools.timeline", "toplevel", "disabled-by-default-blink.debug.layout", "gpu"], recordMode: "recordUntilFull" },
      }).catch(() => {});
    }
    if (noBeyond && method === "Page.captureScreenshot" && params && typeof params === "object") {
      delete params.captureBeyondViewport;
    }
    const s = Date.now();
    const res = await origSend.call(this, method, params);
    const ms = Date.now() - s;
    if (TRACE && method === "Page.captureScreenshot" && traceState === 1) {
      traceState = 2;
      await origSend.call(this, "Tracing.end", {}).catch(() => {});
      await new Promise((r) => setTimeout(r, 2500));
      fs.writeFileSync("out/story/trace.json", JSON.stringify(traceEvents));
      traceState = 3;
      console.error(`trace: ${traceEvents.length} events written to out/story/trace.json`);
    }
    if (ms >= 5 || method === "Page.captureScreenshot") {
      cdpCalls.push({ method, ms, bytes: method === "Page.captureScreenshot" ? (res?.data?.length ?? (res?.byteLength ?? 0)) : 0 });
    }
    return res;
  };
  await probe.close();
}
// Remotion-side per-frame wall time: timestamps on each renderedFrames change
const progressTicks = [];
let lastCount = -1;
const onProgress = (p) => {
  const n = p?.renderedFrames ?? -1;
  if (n !== lastCount) { lastCount = n; progressTicks.push({ n, t: Date.now() }); }
};
const smcFlags = process.env.REMOTION_NO_SMC === "1" ? { "remotion-shared-memory-capture": false } : undefined;
const comp = await selectComposition({
  serveUrl,
  id: compId,
  inputProps,
  browserExecutable: BROWSER_EXECUTABLE,
  chromiumOptions: { gl, ...(smcFlags ? { flags: smcFlags } : {}) },
  logLevel: "error",
});
const bundleSeconds = (Date.now() - t0) / 1000;

const renderStart = Date.now();
await renderMedia({
  composition: { ...comp, durationInFrames: range[1] - range[0] + 1 },
  serveUrl,
  inputProps,
  envVariables: { REMOTION_PERF: preset },
  codec: "h264",
  crf: 18,
  imageFormat,
  jpegQuality,
  frameRange: [0, range[1] - range[0]],
  concurrency,
  puppeteerInstance: browser,
  onBrowserLog,
  onProgress,
  chromiumOptions: { gl, ...(smcFlags ? { flags: smcFlags } : {}) },
  browserExecutable: BROWSER_EXECUTABLE,
  outputLocation: `out/story/bench-${compId}${preset !== "draft" || tag ? "-" + preset + (tag ? "-" + tag : "") : ""}-c${concurrency}-${imageFormat}.mp4`,
  overwrite: true,
  logLevel: "error",
});
const renderSeconds = (Date.now() - renderStart) / 1000;
await browser.close(true);

const frames = range[1] - range[0] + 1;
const result = {
  preset, concurrency, imageFormat, jpegQuality,
  ...(compId !== "StoryShort" ? { comp: compId } : {}),
  ...(post ? { post } : {}), ...(override ? { override } : {}), ...(ablate ? { ablate } : {}),
  frameRange: `${range[0]}-${range[1]}`, frames,
  renderSeconds: +renderSeconds.toFixed(2),
  fps: +(frames / renderSeconds).toFixed(3),
  bundleSeconds: +bundleSeconds.toFixed(2),
  gl,
  estimatedMinutesFor45s: +((45 * 30) / (frames / renderSeconds) / 60).toFixed(1),
};

// Remotion-side per-frame wall time (median interval between renderedFrames changes)
if (progressTicks.length > 2) {
  const deltas = [];
  for (let i = 1; i < progressTicks.length; i++) deltas.push(progressTicks[i].t - progressTicks[i - 1].t);
  deltas.sort((a, b) => a - b);
  result.remotionFrameMsMedian = +deltas[Math.floor(deltas.length / 2)].toFixed(0);
  result.remotionFrameMsFirst = deltas[0];
  result.remotionFrameMsMax = deltas[deltas.length - 1];
}

// CDP call accounting: which Remotion calls burn the wall time (calls >= 5 ms tracked)
if (cdpCalls.length) {
  const med = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  };
  const byMethod = new Map();
  for (const c of cdpCalls) {
    const e = byMethod.get(c.method) ?? { ms: [], bytes: [] };
    e.ms.push(c.ms);
    if (c.bytes) e.bytes.push(c.bytes);
    byMethod.set(c.method, e);
  }
  result.cdp = Object.fromEntries([...byMethod.entries()].map(([m, e]) => [m, {
    n: e.ms.length,
    totalMs: Math.round(e.ms.reduce((a, b) => a + b, 0)),
    medianMs: med(e.ms),
    maxMs: Math.max(...e.ms),
    medianKb: e.bytes.length ? Math.round(med(e.bytes) / 1024) : undefined,
  }]));
}

if (profile && profEntries.length) {
  profEntries.sort((a, b) => a.startMs - b.startMs);
  const med = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? +s[Math.floor(s.length / 2)].toFixed(1) : 0;
  };
  const rest = profEntries.slice(1); // frame 0 carries shader compile + texture uploads
  result.prof = {
    frames: profEntries.length,
    startupMsToFirstFrame: +profEntries[0].startMs.toFixed(0),
    firstFrameGpuMs: +profEntries[0].gpuMs.toFixed(0),
    steadyGpuMsMedian: med(rest.map((r) => r.gpuMs)),
    steadyUpdateMsMedian: med(rest.map((r) => r.updateMs)),
    steadyRenderMsMedian: med(rest.map((r) => r.renderMs)),
    steadyShadowMsMedian: med(rest.map((r) => r.shadowMs)),
    steadyPoolMsMedian: med(rest.map((r) => r.poolMs)),
    renderCallsMedian: med(rest.map((r) => r.renderN)),
    drawCallsMedian: med(rest.map((r) => r.calls)),
    trianglesMedian: med(rest.map((r) => r.triangles)),
    texturesMedian: med(rest.map((r) => r.textures)),
    poolDrawsMedian: med(rest.map((r) => r.poolDraws)),
  };
  const profFile = outJson.replace(/\.json$/, "") + (tag ? "-" + tag : "") + "-prof.json";
  fs.writeFileSync(profFile, JSON.stringify(profEntries, null, 2));
}
fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.writeFileSync(outJson, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));

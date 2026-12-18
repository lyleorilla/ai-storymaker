// Phase 10B character preview: renders stills of the StoryShort composition with a timeline that
// exercises the toon cast — hero talking, listener, background crowd, close/medium/tracking/wide
// cameras. --bench renders 30 frames with the profiler and prints fps + per-frame stats.
// Usage: node scripts/render-toon-preview.mjs [--bench]
import { selectComposition, renderStill, renderMedia } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";
import { bundleOnce, openRenderBrowser, BROWSER_EXECUTABLE } from "./render-common.mjs";

const OUT = "out/story/toon-preview";
const FPS = 30;
const BEAT = 60; // frames per beat

// cast names drive the deterministic outfits (tooncast.ts outfitFor): two named mains + 8 extras
const script = {
  title: "Phase 10B Toon Cast Preview",
  duration: 30,
  mood: "warm",
  beats: [
    { id: "p1", narration: "Si Mang Ben ay nagbibili ng sapatos sa kanyang maliit na tindahan tuwing umaga.", set: "street-market", light: "morning", cast: ["mang ben", "aling rosa"], crowd: 8, shot: "medium" },
    { id: "p2", narration: "Masaya siyang bumibili ng sapatos sa kanyang maliit na tindahan tuwing umaga.", set: "street-market", light: "morning", cast: ["mang ben", "aling rosa"], crowd: 8, shot: "close" },
    { id: "p3", narration: "Naglalakad si Mang Ben sa palengke habang ang mga tao ay masayang naghihintay sa kanya.", set: "street-market", light: "morning", cast: ["mang ben", "aling rosa"], crowd: 8, shot: "tracking" },
    { id: "p4", narration: "Ang buong palengke ay masaya tuwing umaga sa maliit na tindahan ni Mang Ben sa kalye.", set: "street-market", light: "morning", cast: ["mang ben", "aling rosa"], crowd: 8, shot: "wide" },
  ],
};

let cursor = 0;
const beats = script.beats.map((b, i) => {
  const beat = {
    id: b.id, index: i, startFrame: cursor, endFrame: cursor + BEAT, durationFrames: BEAT,
    narration: b.narration, set: b.set, cast: b.cast, crowd: b.crowd, shot: b.shot, light: b.light,
    mood: script.mood, flash: false, kick: false,
  };
  cursor += BEAT;
  return beat;
});
const timeline = { title: script.title, fps: FPS, totalFrames: cursor, beats };

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify(timeline, null, 2));

console.log("bundling...");
const serveUrl = await bundleOnce();
const { browser, gl } = await openRenderBrowser();
const comp = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "preview", timeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});

const stills = [
  ["medium", 40], // hero talking + listener + crowd, different clothes/hairstyles
  ["close", 100], // face: talking mouth + blink
  ["tracking", 160], // walking
  ["wide", 220], // everything visible at distance
];

// Phase 11A: the same four shots inside the house interior
const houseBeats = script.beats.map((b, i) => ({ ...b, set: "house-interior", crowd: i === 0 ? 2 : 0 }));
let hc = 0;
const houseTimeline = {
  title: "Phase 11A House Interior Preview",
  fps: FPS,
  totalFrames: houseBeats.length * BEAT,
  beats: houseBeats.map((b, i) => {
    const beat = {
      id: b.id, index: i, startFrame: hc, endFrame: hc + BEAT, durationFrames: BEAT,
      narration: b.narration, set: b.set, cast: b.cast, crowd: b.crowd, shot: b.shot, light: b.light,
      mood: script.mood, flash: false, kick: false,
    };
    hc += BEAT;
    return beat;
  }),
};
const houseStills = [
  ["house-medium", 40],
  ["house-close", 100],
  ["house-tracking", 160],
  ["house-wide", 220],
];

// Phase 11B: the same four shots in the open field
const fieldBeats = script.beats.map((b) => ({ ...b, set: "open-field", crowd: 4 }));
let fc = 0;
const fieldTimeline = {
  title: "Phase 11B Open Field Preview",
  fps: FPS,
  totalFrames: fieldBeats.length * BEAT,
  beats: fieldBeats.map((b, i) => {
    const beat = {
      id: b.id, index: i, startFrame: fc, endFrame: fc + BEAT, durationFrames: BEAT,
      narration: b.narration, set: b.set, cast: b.cast, crowd: b.crowd, shot: b.shot, light: b.light,
      mood: script.mood, flash: false, kick: false,
    };
    fc += BEAT;
    return beat;
  }),
};
const fieldStills = [
  ["field-medium", 40],
  ["field-close", 100],
  ["field-tracking", 160],
  ["field-wide", 220],
];

// Phase 11C: the same four shots on the stage
const stageBeats = script.beats.map((b) => ({ ...b, set: "stage", crowd: 4 }));
let sc = 0;
const stageTimeline = {
  title: "Phase 11C Stage Preview",
  fps: FPS,
  totalFrames: stageBeats.length * BEAT,
  beats: stageBeats.map((b, i) => {
    const beat = {
      id: b.id, index: i, startFrame: sc, endFrame: sc + BEAT, durationFrames: BEAT,
      narration: b.narration, set: b.set, cast: b.cast, crowd: b.crowd, shot: b.shot, light: b.light,
      mood: script.mood, flash: false, kick: false,
    };
    sc += BEAT;
    return beat;
  }),
};
const stageStills = [
  ["stage-medium", 40],
  ["stage-close", 100],
  ["stage-tracking", 160],
  ["stage-wide", 220],
];

if (process.argv.includes("--bench")) {
  const profEntries = [];
  const onBrowserLog = (log) => {
    if (typeof log?.text === "string" && log.text.startsWith("__PROF__")) {
      try { profEntries.push(JSON.parse(log.text.slice(8))); } catch { /* ignore */ }
    }
  };
  const t0 = Date.now();
  await renderMedia({
    composition: { ...comp, durationInFrames: 30 },
    serveUrl, inputProps: { perf: "preview", timeline, profile: true },
    envVariables: { REMOTION_PERF: "preview" },
    codec: "h264", crf: 18, imageFormat: "jpeg", jpegQuality: 90,
    frameRange: [0, 29], concurrency: 1, muted: true,
    puppeteerInstance: browser, onBrowserLog,
    chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    outputLocation: path.join(OUT, "bench.mp4"), overwrite: true, logLevel: "error",
  });
  const secs = (Date.now() - t0) / 1000;
  const med = (xs) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
  const recs = profEntries.filter((r) => r.calls > 0);
  console.log(`bench: 30 frames in ${secs.toFixed(1)} s = ${(30 / secs).toFixed(2)} fps (preview preset, 540x960)`);
  if (recs.length) {
    console.log(`per-frame medians: update ${(med(recs.map((r) => r.updateMs))).toFixed(1)} ms, pool ${(med(recs.map((r) => r.poolMs))).toFixed(1)} ms (${med(recs.map((r) => r.poolDraws))} draws), render ${med(recs.map((r) => r.renderMs)).toFixed(1)} ms, gpu ${med(recs.map((r) => r.gpuMs)).toFixed(1)} ms, draw calls ${med(recs.map((r) => r.calls))}, triangles ${med(recs.map((r) => r.triangles))}`);
    fs.writeFileSync(path.join(OUT, "bench.prof.json"), JSON.stringify(profEntries, null, 2));
  } else {
    console.log("no __PROF__ records captured");
  }
  await browser.close(true);
  console.log("done");
  process.exit(0);
}

for (const [name, frame] of stills) {
  const t0 = Date.now();
  await renderStill({
    composition: comp, serveUrl, frame,
    inputProps: { perf: "preview", timeline },
    output: path.join(OUT, `${name}.png`), overwrite: true,
    puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    imageFormat: "png", logLevel: "error",
  });
  console.log(`${name}: ${path.join(OUT, `${name}.png`)} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
for (const [name, frame] of houseStills) {
  const hcomp = await selectComposition({
    serveUrl, id: "StoryShort", inputProps: { perf: "preview", timeline: houseTimeline },
    browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
  });
  await renderStill({
    composition: hcomp, serveUrl, frame,
    inputProps: { perf: "preview", timeline: houseTimeline },
    output: path.join(OUT, `${name}.png`), overwrite: true,
    puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    imageFormat: "png", logLevel: "error",
  });
  console.log(`${name}: ${path.join(OUT, `${name}.png`)}`);
}
// one full-resolution still (draft preset = 1080x1920) for detail approval
const compFhd = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "draft", timeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
await renderStill({
  composition: compFhd, serveUrl, frame: 40,
  inputProps: { perf: "draft", timeline },
  output: path.join(OUT, "medium-1080.png"), overwrite: true,
  puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
  imageFormat: "png", logLevel: "error",
});
console.log(`medium-1080: ${path.join(OUT, "medium-1080.png")}`);
fs.copyFileSync(path.join(OUT, "medium-1080.png"), path.join(OUT, "market-environment.png"));
console.log(`market-environment: ${path.join(OUT, "market-environment.png")}`);
const compHouseFhd = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "draft", timeline: houseTimeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
await renderStill({
  composition: compHouseFhd, serveUrl, frame: 40,
  inputProps: { perf: "draft", timeline: houseTimeline },
  output: path.join(OUT, "house-environment.png"), overwrite: true,
  puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
  imageFormat: "png", logLevel: "error",
});
console.log(`house-environment: ${path.join(OUT, "house-environment.png")}`);
const compField = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "preview", timeline: fieldTimeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
for (const [name, frame] of fieldStills) {
  await renderStill({
    composition: compField, serveUrl, frame,
    inputProps: { perf: "preview", timeline: fieldTimeline },
    output: path.join(OUT, `${name}.png`), overwrite: true,
    puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    imageFormat: "png", logLevel: "error",
  });
  console.log(`${name}: ${path.join(OUT, `${name}.png`)}`);
}
const compFieldFhd = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "draft", timeline: fieldTimeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
await renderStill({
  composition: compFieldFhd, serveUrl, frame: 40,
  inputProps: { perf: "draft", timeline: fieldTimeline },
  output: path.join(OUT, "field-environment.png"), overwrite: true,
  puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
  imageFormat: "png", logLevel: "error",
});
console.log(`field-environment: ${path.join(OUT, "field-environment.png")}`);
const compStage = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "preview", timeline: stageTimeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
for (const [name, frame] of stageStills) {
  await renderStill({
    composition: compStage, serveUrl, frame,
    inputProps: { perf: "preview", timeline: stageTimeline },
    output: path.join(OUT, `${name}.png`), overwrite: true,
    puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
    imageFormat: "png", logLevel: "error",
  });
  console.log(`${name}: ${path.join(OUT, `${name}.png`)}`);
}
const compStageFhd = await selectComposition({
  serveUrl, id: "StoryShort", inputProps: { perf: "draft", timeline: stageTimeline },
  browserExecutable: BROWSER_EXECUTABLE, chromiumOptions: { gl }, logLevel: "error",
});
await renderStill({
  composition: compStageFhd, serveUrl, frame: 40,
  inputProps: { perf: "draft", timeline: stageTimeline },
  output: path.join(OUT, "stage-environment.png"), overwrite: true,
  puppeteerInstance: browser, chromiumOptions: { gl }, browserExecutable: BROWSER_EXECUTABLE,
  imageFormat: "png", logLevel: "error",
});
console.log(`stage-environment: ${path.join(OUT, "stage-environment.png")}`);
await browser.close(true);
console.log("done");

// Phase 3.5 profiler (story copy only). Active ONLY with inputProps {profile:true}: it measures per-frame
// CPU/GPU cost inside the page and emits each record as a __PROF__ console line, which the Node harness
// collects. Never changes what is rendered. Crossfade frames record each canvas separately.
import { PROF } from "./perf.ts";
import type * as THREE from "three";

export { PROF };

export const PROF_TAG = "__PROF__";

export type FrameRec = {
  f: number; // absolute frame (Remotion-local per shot page, but ranges here are whole-video)
  startMs: number; // performance.now() at frame render start
  updateMs: number; // world.update + pose work (CPU)
  poolDraws: number; // new sprite canvases drawn this frame (CPU, Canvas2D)
  poolMs: number;
  renderN: number; // WebGLRenderer.render calls (scene render + every composer quad)
  renderMs: number; // CPU dispatch time of those calls
  shadowMs: number; // of which: WebGLShadowMap.render
  gpuMs: number; // wall time from frame start to gl.finish() draining the GPU
  readSyncMs: number; // 1x1 readPixels: forces Chromium to flush + sync the WebGL surface
  readFullMs: number; // full-canvas readPixels: sync + readback cost on the real render page
  calls: number; // renderer.info totals for the whole frame
  triangles: number;
  textures: number; // live GL textures
  geometries: number; // live GL geometries
  programs: number; // live shader programs
  docW?: number; // document scroll size (captureBeyondViewport re-rasters this)
  docH?: number;
  ctx?: Record<string, unknown>; // real WebGL context attributes of the render canvas
};

const fresh = (f: number): FrameRec => ({
  f, startMs: performance.now(), updateMs: 0, poolDraws: 0, poolMs: 0,
  renderN: 0, renderMs: 0, shadowMs: 0, gpuMs: 0, readSyncMs: 0, readFullMs: 0, calls: 0, triangles: 0, textures: 0, geometries: 0, programs: 0,
});

const recs = new WeakMap<THREE.WebGLRenderer, FrameRec>();
const wrapped = new WeakSet<THREE.WebGLRenderer>();
const logged = new WeakSet<FrameRec>();
let pool = { draws: 0, ms: 0 };

export const installProfiling = (gl: THREE.WebGLRenderer): void => {
  if (!PROF || wrapped.has(gl)) return;
  wrapped.add(gl);
  gl.info.autoReset = false; // accumulate over the whole frame; snapshot at endFrame
  const origRender = gl.render.bind(gl);
  gl.render = ((scene: THREE.Object3D, camera: THREE.Camera) => {
    const r = recs.get(gl);
    if (!r) return origRender(scene, camera);
    const t0 = performance.now();
    origRender(scene, camera);
    r.renderN++;
    r.renderMs += performance.now() - t0;
  }) as THREE.WebGLRenderer["render"];
  const origShadow = gl.shadowMap.render.bind(gl.shadowMap);
  gl.shadowMap.render = ((lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) => {
    const r = recs.get(gl);
    if (!r) return origShadow(lights, scene, camera);
    const t0 = performance.now();
    origShadow(lights, scene, camera);
    r.shadowMs += performance.now() - t0;
  }) as THREE.WebGLRenderer["shadowMap"]["render"];
};

export const beginFrame = (gl: THREE.WebGLRenderer, f: number): void => {
  if (!PROF) return;
  const info = gl.info;
  info.autoReset = false;
  info.reset();
  if (recs.has(gl)) return; // already recording this frame on this canvas
  recs.set(gl, fresh(f));
};

export const markUpdate = (gl: THREE.WebGLRenderer, ms: number): void => {
  const r = recs.get(gl);
  if (r) r.updateMs += ms;
};

export const notePool = (drawMs: number): void => {
  if (!PROF) return;
  pool.draws++;
  pool.ms += drawMs;
};

/** registered in Inner as useFrame(cb, 0): runs after the composer's priority-1 pass, per canvas */
export const endFrame = (gl: THREE.WebGLRenderer): void => {
  if (!PROF) return;
  const r = recs.get(gl);
  if (!r || logged.has(r)) return;
  logged.add(r);
  r.docW = document.documentElement.scrollWidth;
  r.docH = document.documentElement.scrollHeight;
  const ctx = gl.getContext();
  ctx.finish();
  const info = gl.info;
  r.gpuMs = performance.now() - r.startMs;
  // gl.finish() does not prove the GPU is done on ANGLE/Metal. A readPixels forces Chromium to flush
  // the command stream and sync the WebGL surface, so these two fences reveal whether the frame's GPU
  // work is actually still running when finish() returns — and what a real-page readback costs.
  const t0 = performance.now();
  const one = new Uint8Array(4);
  ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one);
  r.readSyncMs = performance.now() - t0;
  const t1 = performance.now();
  if (r.docW && r.docH) {
    const full = new Uint8Array(r.docW * r.docH * 4);
    ctx.readPixels(0, 0, r.docW, r.docH, ctx.RGBA, ctx.UNSIGNED_BYTE, full);
    r.readFullMs = performance.now() - t1;
  }
  r.calls = info.render.calls;
  r.triangles = info.render.triangles;
  r.textures = info.memory.textures;
  r.geometries = info.memory.geometries;
  r.programs = info.programs?.length ?? 0;
  r.ctx = gl.getContextAttributes() as unknown as Record<string, unknown>;
  r.poolDraws = pool.draws; // approximate on crossfade frames (Canvas2D pool is shared per page)
  r.poolMs = pool.ms;
  pool = { draws: 0, ms: 0 };
  console.log(PROF_TAG + JSON.stringify(r));
  recs.delete(gl);
};

# Local notes (not for publication)

**Current status:** Done: Phase 0, 0.5, 1, 2, 3. Done with changes: Phase 3.5 (accepted `block`/`draft`/`final` presets; deferred capture-sink & GPU/draw-call rules to Phase 5). Phase 4/4b: done with deviations, fix-up pending (Phase 4.5). Next: Phase 4.5, then Phase 5.

Machine-specific findings for the story → animated-short pipeline. Everything here was measured on
this machine; numbers are for `StoryShort` at 1080×1920, draft preset unless stated.

## Hardware / environment constraints

- macOS 12 Monterey + OpenCore Legacy Patcher, Intel **HD 4000** (Ivy Bridge).
- Render browser must be **Brave 150** (`BROWSER_EXECUTABLE` in `scripts/render-common.mjs`):
  Remotion's bundled `chrome-headless-shell` 158 crashes here (missing VideoToolbox symbol).
- `--use-gl=angle` (hardware GL) works; swiftshader context creation fails on Brave 150
  ("BindToCurrentSequence failed"). `captureScreenshot({fromSurface:false})` is unsupported here.
- `src/videos/story/perf.ts` presets: `final` / `draft` (default) / `lite` / `preview` / `block`
  (Phase 3.5 blocking pass), chosen by `inputProps.perf` or `REMOTION_PERF`. Phase 3.5 also added
  `perfOverride` (partial override), `ablate: "simpleWorld" | "empty"`, `PROF`, `NO_STATIC`,
  `EMPTY_SCENE` — measurement-only and off by default, so the shipped render path is unchanged.

## Phase 2 result (post-processing)

Toggling post passes at runtime corrupts pixels, so `final` keeps the lens passes **mounted** with
an early-out inside the shaders. Verified bit-identical against the pre-preset output.

## Phase 3 tooling

- `npm run bench` → `node scripts/bench.mjs`: bundles once, renders a frame range, reports wall
  seconds, fps, per-frame Remotion wall time (`onProgress` deltas) and a CDP call breakdown.
- `node scripts/render-shots.mjs` → per-shot Node-API renders (`out/story/shots/*.mp4` + `.json`).
- Experiment flags (bench only, never in production): `REMOTION_HEADLESS=0`, `REMOTION_GL`,
  `REMOTION_NO_SMC`, `REMOTION_NO_BEYOND`, `REMOTION_WIN`, `REMOTION_KICK`, `REMOTION_TRACE`.
- `node scripts/perf6.mjs`: still-frame harness used for the bit-identity regression
  (`out/perf/final36` vs `out/perf/orig`).
- Remotion quirks that cost time to learn:
  - the forked puppeteer `Page` does **not** emit `console` events — collect in-page logs through
    `renderMedia({ onBrowserLog })` (this is how `__PROF__` lines reach the Node side);
  - pages come from a wrapped browser, so `targetcreated` is not propagated — CDP accounting is done
    by patching `CDPSession.prototype.send` from a probe page's `page._client()`;
  - `@remotion/three` runs `advance()` in a microtask (`frameloop="never"`);
  - R3F sorts `useFrame` subscribers **ascending**, so `useFrame(cb, 2)` runs *after* the
    composer's priority-1 hook — that is where the per-frame profiler closes its timings.

## Phase 3.5 — where the 3 s per frame actually goes

Draft baseline: **3.02 s/frame** (60-frame ablation run; 6-frame bench gives 2.76 s) → 1350 frames × 3.02 s ≈ 68 min.

### 1. The in-page profile is a floor, not the model

`src/videos/story/prof.ts` (inputProps `{profile:true}` only), steady frames:

| stage | draft ms | block ms | notes |
|---|---|---|---|
| `world.update()` | 39.8 | 2.9 | animation, crowd, pose work |
| Canvas2D texture pool (`Pool.flush`) | 33.4 | 0 | 39 sprite canvases/frame; crowd-driven |
| `renderer.render` dispatch (CPU) | 11.7 | 3.9 | 12 render calls (draft) / 8 (block) |
| shadow map | 1.5 | 0 | +~610 ms once on the first frame (shadow-map init) |
| `gl.finish()` "GPU drain" | 55.4 | 7.4 | **not** a fence — see 2 |
| 1×1 `readPixels` right after `finish()` | **2533** | **827** | the real GPU completion wait |
| full 1080×1920 `readPixels` after that | 10.8 | 10.5 | readback itself is cheap |
| draw calls / triangles | 574 / 1.89 M | 146 / 632 k | `renderer.info` for the whole frame |

Draft also has 154 live GL textures, 29 programs, 147 geometries.

### 2. `gl.finish()` is not a fence — the frame really costs ~2.5 s of GPU

This is the finding that reframes everything. Immediately after `gl.finish()` returns (55 ms), a
**1×1** `readPixels` blocks for **2.5 s** on draft frames, while a full 8 MB readback afterwards takes
11 ms. So on this stack (ANGLE → Metal on HD 4000) `finish()` returns as soon as the command buffer is
accepted, and the actual GPU work for the frame takes ~2.5 s. `Page.captureScreenshot` blocks on that
same work: the "2.1–2.7 s capture stall" is our own frame finishing on the GPU, not a Brave bug. The
Chromium trace's "~2 s idle wait" is the GPU process waiting for command-buffer completion while the
renderer threads sit idle.

Corollary: measure GPU cost with a `readPixels` fence (`readSyncMs` in `prof.ts`), never with
`gl.finish()`.

Node-side CDP accounting for the same run (`scripts/bench.mjs` patches `CDPSession.prototype.send`):

| CDP call | n | median | max |
|---|---|---|---|
| `Page.captureScreenshot` (real render page) | 6 | 2664 ms | 2725 ms |
| `Runtime.callFunctionOn` (seek + evaluate) | 17 | 48 ms | 5577 ms (first seek) |
| everything else (`Page.enable`, `getFrameTree`, …) | — | ≤107 ms | one-off per page |

`captureScreenshot` median (2664 ms) ≈ `readSyncMs` (2533 ms): the screenshot call is the fence.

### 3. Ablation matrix (one change at a time, 60 draft frames 300–359)

`node scripts/ablate.mjs` → `out/story/ablation.json`; `--only=name,name --out=path` for subsets.

| change | s/frame | fps | vs baseline |
|---|---|---|---|
| baseline-draft | 3.02 | 0.331 | 1.00× |
| no-ink-pass | 2.12 | 0.471 | **1.42×** |
| shadows-off (`shadowScale: 0`) | 2.47 | 0.405 | 1.22× |
| crowd-0 (`crowdScale: 0`) | 2.55 | 0.393 | 1.19× |
| no-bloom (`bloomLevels: 0`) | 3.00 | 0.333 | 1.01× |
| msaa-0 | 2.98 | 0.335 | 1.01× |
| textures-025 (`paintScale: 0.25`) | 3.02 | 0.331 | 1.00× |
| **combo**: no ink + no shadows + no crowd | 1.14 | 0.876 | **2.65×** |
| dpr 0.5 (WebGL buffer 540×960, same scene) | 2.91 | 0.344 | 1.04× |
| simple-world (ground quad + small cast) | 0.30 | 3.286 | 9.93× |
| empty-post-only (post chain, no world) | 0.20 | 5.072 | 15.32× |

The `dpr: 0.5` probe is the discriminator: quartering the pixel count buys nothing (1.04×) while
halving draw calls buys 1.42×. Per-frame cost is **draw-call / geometry-bound**, not fill-rate, and the
cuts stack super-additively (2.65× measured vs 2.06× multiplied).

### 4. Pipeline and format knobs: no effect, as expected once the cost is GPU work

All measured on the full draft scene (capture median): `captureBeyondViewport` off 2.0 s,
`captureWindow: true` 2.1 s, `--disable-features=remotion-shared-memory-capture` 2.0 s, headed
(`REMOTION_HEADLESS=0`) 2.8 s, JPEG q90 instead of PNG 2.0 s, page "kick" before capture 2.1 s, GPU
memory pressure / content change: no change. RAF rate on the render page is 61 fps
(`scripts/raf-fps.mjs`), so it is not RAF throttling. None of these change GPU work, so none move more
than ±0.7 s. Synthetic pages with byte-identical CDP parameters capture in ~84 ms because there is no
real work to wait for (`scripts/shot-cost.mjs`).

### 5. Safe speedups implemented

- `ink` is now a preset knob (`Perf.ink`); `Bridge.toggles()` defaults to `PERF.ink` and
  `inputProps.post.ink` still overrides it for stills. `final`/`draft`/`lite`/`preview` keep
  `ink: true`, so their output is unchanged.
- New preset **`block`** for blocking/timing passes: draft knobs minus ink, minus shadow pass, minus
  crowd (`msaa`/`bloom`/`paintScale` kept at draft values because they measured as free). Measured
  0.833 fps = **2.52× draft**, 146 draw calls, 632 k triangles, 827 ms GPU fence, **27 min per 45 s**.
- Measurement-only plumbing stays off by default: `perfOverride`, `ablate`, `profile`, `NO_STATIC`,
  `EMPTY_SCENE`, `prof.ts`.
- Regression: `final` re-rendered with all of this (`out/perf/final36` via `scripts/perf6.mjs`) is
  **bit-identical to `out/perf/orig` on all 7 sampled frames (byte diff 0)**.

### 6. Conclusions / Design rules for Phase 5 (library)

1. **The lever is GPU work per frame, not the capture API.** A custom in-page capture sink is no
   longer the hoped-for 10–20× win: capture is just waiting for our own frame to finish, and after the
   sync a full readback costs ~11 ms. A sink could remove the residual CDP/encode overhead
   (~0.1–0.3 s/frame) and unlock concurrency/`--scale` tricks, but it cannot recover the ~2.5 s.
2. Ranked candidates for the full-quality look, by measured signal: (a) cut draw calls — 574 draws for
   a mostly static world screams for merged/instanced static geometry (block's 146 draws already cost
   only 827 ms); (b) stop re-rendering the whole world for the ink pass (silhouette/edge geometry
   only, or a reduced-resolution ink buffer) — 1.42× sits there; (c) refresh the shadow map only when
   casters actually change instead of every frame (`shadowMap.autoUpdate=false` + explicit
   `needsUpdate`) — 1.22× is available with identical output if the refresh condition is provably
   correct; (d) instance the crowd (1.19×).
3. Stop spending preset budget on bloom, MSAA and painted-texture scale: all measured ≤1.01× on this
   GPU. `lite` can keep draft-quality values for those knobs at no cost.
4. Day-to-day: `block` for blocking and timing (27 min per 45 s), `preview` (540×960) plus short frame
   ranges for framing checks, `draft` (~1 h per 45 s) for look review, `final` for the deliverable.


### Regression check with Phase 3.5 code

`final` preset re-rendered with the new code (`out/perf/final35`, via `scripts/perf6.mjs`) is
**bit-identical to `out/perf/orig` on all 7 sampled frames (max diff 0)**. The profiler, ablation
gates and `perfOverride` do not touch the default path.

// "The Bridge That Fell for a Song": our original 67 s short in the flat-characters-in-a-3D-toon-world style.
// One three.js world (world.ts) posed per frame from the story timeline (story.ts). Post chain (look-match pass):
//   InkPass (world ink lines, own pass) -> lens blur pre + main (thin-lens DOF per shot from dofAt) ->
//   [bloom (emissive only) + NEUTRAL tone mapping + colour grade] (one merged EffectPass), MSAA 4.
// Ink runs before the DOF so lines blur with what they belong to; bloom after the DOF so glows defocus with their
// source; the grade is display-referred, so it comes after tone mapping. Every pixel-sized parameter is specified at
// 1080x1920 and scaled with the output size, so stills at --scale 0.5 and the 1440x2560 final match.
// Place changes crossfade by stacking a second canvas for the fade frames; the hook ends on a 4-frame white flash.
import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { AbsoluteFill, Audio, CalculateMetadataFunction, Sequence, staticFile, continueRender, delayRender, getInputProps, useCurrentFrame, useVideoConfig } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useFrame, useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import { BlendFunction, BloomEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { World, loadKit } from "./world";
import { InkPass, noInkFallback, NOINK } from "./ink";
import { LensBlur, GrainEffect } from "./lensblur";
import { GradeEffect, GRADES, GRADE_STRENGTH, gradeFor } from "./grade";
import { Kit } from "./build";
import { TOTAL, FLASH_AT, SHOTS, XFADE, layersAt, dofAt } from "./story";
import { PERF, PERF_PRESETS, PHASE5_CROWD, PHASE5_SET, PHASE7_TIMELINE, crowdN } from "./perf";
import { beatAtFrame } from "../../pipeline/timeline";
import { buildSet } from "../../lib/sets";
import { flushToon } from "../../lib/tooncast";
import { PROF, beginFrame, endFrame, installProfiling, markUpdate } from "./prof";

export const BRIDGE_FRAMES = TOTAL;

/** A/B switches for test stills only (Remotion inputProps `{ post: { ink: false, ... } }`); the preset decides `ink`. */
type PostToggles = { ink: boolean; lens: boolean; pre: boolean; bloom: boolean; grade: boolean; grain: boolean };
const toggles = (): PostToggles => ({ ink: PERF.ink, lens: true, pre: true, bloom: true, grade: true, grain: false, ...((getInputProps() as { post?: Partial<PostToggles> }).post ?? {}) });

/** Bloom for emissive sources only (depth.md 6.4). Its MIP chain always starts at 540x960 (half of 1080x1920),
 *  whatever the output size, so the glow keeps the same size relative to the frame (e-fold ~30 px at 1080p,
 *  ~1.5 % of the frame height) at 540, 1080 and 1440 widths. ADD blend: HDR-safe (SCREEN darkens values > 1). */
const makeBloom = () => {
  const b = new BloomEffect({ blendFunction: BlendFunction.ADD, intensity: 0.5, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true, levels: PERF.bloomLevels, radius: 0.6 });
  const mip = b.mipmapBlurPass;
  const setSize = mip.setSize.bind(mip);
  mip.setSize = (w: number, h: number) => setSize(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  return b;
};

const fwd = new THREE.Vector3(), fpt = new THREE.Vector3();
// stable identity: an inline object here re-applies in a layout effect after Inner's body, which
// resets the camera to (0,0,5) every frame and silently overrides the per-shot camera poses
const CAM_CFG = { fov: 40, near: 0.2, far: 1500 };
// one shared fog instance for the set modes: allocating a Fog per frame in useFrame is waste
const SET_FOG = new THREE.Fog(0xcfe3f2, 12, 55);

const useKit = () => {
  const [kit, setKit] = useState<Kit | null>(null);
  const [handle] = useState(() => delayRender("bridge kit"));
  useEffect(() => { loadKit().then((k) => { setKit(k); continueRender(handle); }); }, [handle]);
  return kit;
};

const Inner: React.FC<{ id: number; kit: Kit }> = ({ id, kit }) => {
  const f = useCurrentFrame();
  const { camera, scene, gl } = useThree();
  const world = useMemo(() => new World(kit), [kit]);
  const phase5Group = useMemo(() => (PHASE5_SET ? buildSet(PHASE5_SET, { crowd: crowdN(PHASE5_CROWD) }) : null), []);
  const timelineGroups = useMemo(() => {
    if (!PHASE7_TIMELINE) return null;
    const map = new Map<string, THREE.Group>();
    const root = new THREE.Group();
    for (const b of PHASE7_TIMELINE.beats) {
      const cn = crowdN(b.crowd);
      const key = `${b.set}:${cn}`;
      if (!map.has(key)) {
        const g = buildSet(b.set, { crowd: cn, cast: b.cast });
        map.set(key, g);
        root.add(g);
      }
    }
    return { root, map };
  }, []);
  const target = useMemo(() => new THREE.Vector3(), []);
  const on = useMemo(toggles, []);
  const fx = useMemo(() => ({
    ink: new InkPass(scene, camera as THREE.PerspectiveCamera),
    lens: new LensBlur({ maxCoC: 24, nearScale: 1.2 }),
    bloom: PERF.bloomLevels > 0 ? makeBloom() : null,
    tone: new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
    grade: new GradeEffect(GRADES.day, GRADE_STRENGTH.day),
    grain: new GrainEffect({ amount: 0.025, cellPx: 1.5 }), // film grain, OFF by default (inputProps post.grain): the reference measures no grain and it quadruples the file size
  }), [camera, scene]);
  useEffect(() => () => fx.ink.dispose(), [fx]);
  // PERF.lensPasses=false (draft/lite) never mounts the DOF passes at all — a whole-run constant,
  // so the composer never rebuilds mid-video. In `final` the passes always run and the shader's
  // cInf<0.25 early-out handles no-DOF frames (measured pixel-identical; toggling pass.enabled
  // or remounting mid-sequence corrupts later frames on this stack, so runtime skipping is OFF).
  const post = useMemo(() => (
    <EffectComposer multisampling={PERF.msaa}>
      {on.ink ? <primitive object={fx.ink} dispose={null} /> : null}
      {PERF.lensPasses && on.pre ? <primitive object={fx.lens.pre} dispose={null} /> : null}
      {PERF.lensPasses ? <primitive object={fx.lens.main} dispose={null} /> : null}
      {PERF.bloomLevels > 0 && on.bloom && fx.bloom ? <primitive object={fx.bloom} dispose={null} /> : null}
      <primitive object={fx.tone} dispose={null} />
      {on.grade ? <primitive object={fx.grade} dispose={null} /> : null}
      {on.grain ? <primitive object={fx.grain} dispose={null} /> : null}
    </EffectComposer>
  ), [fx, on]);
  const cam = camera as THREE.PerspectiveCamera;
  let noDof = false;
  // Phase 3.5 profiling (inputProps {profile:true} only): CPU pose time, all renderer.render calls and GPU
  // fences after the composer (useFrame priority 2 runs after the composer's priority 1; R3F calls
  // subscribers in ascending priority order). gl.finish() alone is NOT a fence on ANGLE/Metal — see prof.ts.
  if (PROF) installProfiling(gl);
  if (PROF) beginFrame(gl, f);
  const t0 = PROF ? performance.now() : 0;
  if (PHASE7_TIMELINE || PHASE5_SET) {
    // these modes render only the built set (world.root is not mounted): skip the Bridge world pose
    // (camAt + its whole canvas-pool redraw, ~35 ms/frame) but keep its camera side effects: the
    // no-ink layer must stay visible on the camera (character cards live on it)
    target.set(0, 1, 0);
    cam.layers.enable(NOINK);
    scene.fog = SET_FOG; // soft atmospheric depth (world.update's fog is skipped above)
    noDof = true; // the Bridge DOF table does not apply to the sets
  } else {
    noDof = false;
    target.copy(world.update(id, f, cam, scene));
  }
  if (PHASE7_TIMELINE && timelineGroups) {
    const b = beatAtFrame(PHASE7_TIMELINE, f);
    const cn = crowdN(b.crowd);
    const activeKey = `${b.set}:${cn}`;
    for (const [k, g] of timelineGroups.map) {
      g.visible = k === activeKey;
      if (g.visible) g.userData.toon?.pose({ shot: b.shot, mood: b.mood, time: f / 30 });
    }
    flushToon();
    const t = (f - b.startFrame) / Math.max(1, b.durationFrames);
    if (b.shot === "close") cam.position.set(0, 1.4, 3.2);
    else if (b.shot === "medium") cam.position.set(0.6, 1.6, 5.2);
    else if (b.shot === "establishing") cam.position.set(0, 4.5, 11);
    else if (b.shot === "tracking") cam.position.set(-2 + t * 4, 2.0, 6.5);
    else cam.position.set(0, 2.4, 8.5);
    cam.lookAt(0, 1.0, 0);
  } else if (PHASE5_SET && phase5Group) {
    phase5Group.userData.toon?.pose({ shot: "medium", mood: "warm", time: f / 30 });
    flushToon();
    cam.position.set(0, 3.2, 9.5);
    cam.lookAt(0, 1.4, -2.5);
  }
  noInkFallback(world.root);
  // thin-lens focus: distance along the view axis to the shot's focus point (default: the camera's look target)
  const d = dofAt(f);
  cam.getWorldDirection(fwd);
  if (d.focus) fpt.set(...d.focus(f)); else fpt.copy(target);
  fx.lens.focus = Math.max(0.3, fpt.sub(cam.position).dot(fwd));
  fx.lens.cInf = noDof ? 0 : d.cInf; // the lens shader early-outs for cInf < 0.25 (no cost)
  gradeFor(fx.grade, SHOTS[id - 1].light);
  fx.grain.seed = f; // deterministic per frame
  if (PROF) markUpdate(gl, performance.now() - t0);
  useFrame(() => { if (PROF) endFrame(gl); }, 2);
  return (
    <>
      {(PHASE7_TIMELINE || PHASE5_SET) && (
        <>
          <hemisphereLight args={[0xfffbeb, 0x9ca3af, 1.1]} />
          <directionalLight position={[8, 14, 10]} intensity={1.8} />
        </>
      )}
      <primitive object={timelineGroups?.root ?? phase5Group ?? world.root} dispose={null} />
      {post}
    </>
  );
};

/** test stills only: inputProps `{ post: { dpr: 0.5 } }` forces the WebGL buffer size (R3F clamps dpr to >= 1 by default) */
const dprOverride = () => (getInputProps() as { post?: { dpr?: number } }).post?.dpr;
const ShotView: React.FC<{ id: number; kit: Kit; alpha: number }> = ({ id, kit, alpha }) => {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ opacity: alpha }}>
      <ThreeCanvas width={width} height={height} {...(dprOverride() ? { dpr: dprOverride() } : {})} shadows gl={{ antialias: false, stencil: false, powerPreference: "high-performance", toneMappingExposure: 1.0 }}
        camera={CAM_CFG}>
        <Inner id={id} kit={kit} />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

// ---- per-shot rendering (plan design decision 2): inputProps `{ shotId }` renders exactly this
// shot's frame range; local frame -> absolute frame (shotStart + f) so all story functions stay
// absolute-frame based. The fade h_i = floor(XFADE[i]/2) makes neighbours overlap the crossfade.
export const shotStart = (shotId: number): number =>
  SHOTS[shotId - 1].a - Math.floor((XFADE[shotId] ?? 0) / 2);
export const shotEnd = (shotId: number): number =>
  shotId < SHOTS.length ? shotStart(shotId + 1) : TOTAL;
export const shotFrames = (shotId: number): number => shotEnd(shotId) - shotStart(shotId);

/** calculateMetadata for the StoryShort composition: per-shot duration + 540x960 for PERF=preview */
export const storyCompMetadata: CalculateMetadataFunction<{ shotId?: number; perf?: string; timeline?: { totalFrames: number; fps: number } }> = ({ props }) => {
  const meta: { durationInFrames?: number; fps?: number; width?: number; height?: number } = {};
  if (props?.timeline) {
    meta.durationInFrames = props.timeline.totalFrames;
    meta.fps = props.timeline.fps;
  } else if (props?.shotId) {
    meta.durationInFrames = shotFrames(props.shotId);
  }
  if (PERF_PRESETS[props?.perf ?? ""]?.halfRes) { meta.width = 540; meta.height = 960; }
  return meta;
};

export const StoryShort: React.FC = () => {
  const base = useCurrentFrame();
  const { shotId } = getInputProps() as { shotId?: number };
  const f = shotId ? shotStart(shotId) + base : base;
  const kit = useKit();
  if (!kit) return null;
  const flash = f >= FLASH_AT && f < FLASH_AT + 4 ? [1, 0.75, 0.45, 0.2][f - FLASH_AT] : 0;
  return (
    <AbsoluteFill style={{ background: "#cfe3f2" }}>
      {PHASE7_TIMELINE ? (
        <>
          <ShotView id={1} kit={kit} alpha={1} />
          {PHASE7_TIMELINE.beats.map((b) =>
            b.audioFile ? (
              <Sequence key={b.id} from={b.startFrame} durationInFrames={b.durationFrames}>
                <Audio src={staticFile(b.audioFile.replace(/^\//, ""))} />
              </Sequence>
            ) : null,
          )}
        </>
      ) : (
        <>
          {layersAt(f).map((l, i) => <ShotView key={i ? "over" : "base"} id={l.id} kit={kit} alpha={l.alpha} />)}
          {flash > 0 && <AbsoluteFill style={{ background: "#ffffff", opacity: flash }} />}
        </>
      )}
    </AbsoluteFill>
  );
};

// Performance presets (plan design decision 4). Selected by inputProps `{ perf: "..." }` or the
// REMOTION_PERF env var (REMOTION_ prefix is required for env vars to reach the Remotion bundle);
// default "draft". "final" must be visually identical to the original template values.
import type { SetId } from "../../pipeline/schema";
import type { BeatTimeline } from "../../pipeline/timeline";
import { getInputProps } from "remotion";

export type Perf = {
  name: string;
  msaa: number; // EffectComposer multisampling; 0 = off
  bloomLevels: number; // BloomEffect mipmap levels; 0 = no bloom pass
  lensPasses: boolean; // lens DOF pre+main passes mounted at all (the shader early-out for cInf < 0.25 stays in all presets)
  ink: boolean; // world ink pass (full world re-render with overrideMaterial); Phase 3.5: the single biggest GPU lever
  paintScale: number; // multiplier for painted-texture canvas sizes (paint.ts)
  crowdScale: number; // multiplier for crowd counts (cast.ts)
  shadowScale: number; // multiplier for the sun shadow map size (world.ts, 4096 base)
  halfRes?: boolean; // render at 540x960 (composition dims, not --scale) for fast checks
};

export const PERF_PRESETS: Record<string, Perf> = {
  final: { name: "final", msaa: 4, bloomLevels: 6, lensPasses: true, ink: true, paintScale: 1, crowdScale: 1, shadowScale: 1 },
  draft: { name: "draft", msaa: 2, bloomLevels: 3, lensPasses: false, ink: true, paintScale: 0.75, crowdScale: 0.7, shadowScale: 0.5 },
  lite: { name: "lite", msaa: 0, bloomLevels: 0, lensPasses: false, ink: true, paintScale: 0.5, crowdScale: 0.5, shadowScale: 0.25 },
  // fast checks: same knobs as draft at 540x960 (fill-rate-bound renderer -> ~3-4x faster)
  preview: { name: "preview", msaa: 2, bloomLevels: 3, lensPasses: false, ink: true, paintScale: 0.75, crowdScale: 0.7, shadowScale: 0.5, halfRes: true },
  // Phase 3.5 blocking pass (measured 2.65x on draft frames, 1.14 s/frame): the per-frame GPU cost is
  // draw-call/geometry-bound, so this drops the world re-render (ink), the shadow pass and the crowd.
  // bloom/msaa/paint scale measured as no-ops (<=1.01x), so block keeps draft quality on those.
  block: { name: "block", msaa: 2, bloomLevels: 3, lensPasses: false, ink: false, paintScale: 0.75, crowdScale: 0, shadowScale: 0 },
};

type StoryInput = { perf?: string; perfOverride?: Partial<Perf>; ablate?: string; profile?: boolean; set?: SetId; crowd?: number; timeline?: BeatTimeline };
const INPUT = getInputProps() as StoryInput;

export const PHASE5_SET: SetId | null = INPUT?.set ?? null;
export const PHASE5_CROWD: number = INPUT?.crowd ?? 0;
export const PHASE7_TIMELINE: BeatTimeline | null = INPUT?.timeline ?? null;

export const PERF_NAME: string = INPUT?.perf ?? process.env.REMOTION_PERF ?? "draft";

// perfOverride is Phase 3.5 measurement plumbing (bench/ablation runs only); production presets pass none,
// so final/draft/lite keep their preset values untouched.
export const PERF: Perf = { ...(PERF_PRESETS[PERF_NAME] ?? PERF_PRESETS.draft), ...(INPUT?.perfOverride ?? {}) };

/** ablation flags (measurement only): "simpleWorld" = ground plane + small cast; "empty" = nothing but the post chain */
export const ABLATE: string | null = INPUT?.ablate ?? null;
export const NO_STATIC = ABLATE === "simpleWorld" || ABLATE === "empty";
export const EMPTY_SCENE = ABLATE === "empty";

/** profiler gate (prof.ts): emits __PROF__ console lines; changes nothing else */
export const PROF: boolean = INPUT?.profile === true || process.env.REMOTION_PROFILE === "1";

/** scaled integer count for a crowd of n */
export const crowdN = (n: number): number =>
  PERF.crowdScale <= 0 ? 0 : Math.max(1, Math.round(n * PERF.crowdScale));
/** evenly sample n entries out of a list (keeps both banks / the spread representative) */
export const spreadN = <T,>(list: T[], n: number): T[] => {
  if (n >= list.length) return list;
  const step = list.length / n;
  return Array.from({ length: n }, (_, j) => list[Math.floor(j * step)]);
};

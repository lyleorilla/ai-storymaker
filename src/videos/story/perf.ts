// Performance presets (plan design decision 4). Selected by inputProps `{ perf: "..." }` or the
// REMOTION_PERF env var (REMOTION_ prefix is required for env vars to reach the Remotion bundle);
// default "draft". "final" must be visually identical to the original template values.
import { getInputProps } from "remotion";

export type Perf = {
  name: string;
  msaa: number; // EffectComposer multisampling; 0 = off
  bloomLevels: number; // BloomEffect mipmap levels; 0 = no bloom pass
  lensPasses: boolean; // lens DOF pre+main passes mounted at all (the shader early-out for cInf < 0.25 stays in all presets)
  paintScale: number; // multiplier for painted-texture canvas sizes (paint.ts)
  crowdScale: number; // multiplier for crowd counts (cast.ts)
  shadowScale: number; // multiplier for the sun shadow map size (world.ts, 4096 base)
  halfRes?: boolean; // render at 540x960 (composition dims, not --scale) for fast checks
};

export const PERF_PRESETS: Record<string, Perf> = {
  final: { name: "final", msaa: 4, bloomLevels: 6, lensPasses: true, paintScale: 1, crowdScale: 1, shadowScale: 1 },
  draft: { name: "draft", msaa: 2, bloomLevels: 3, lensPasses: false, paintScale: 0.75, crowdScale: 0.7, shadowScale: 0.5 },
  lite: { name: "lite", msaa: 0, bloomLevels: 0, lensPasses: false, paintScale: 0.5, crowdScale: 0.5, shadowScale: 0.25 },
  // fast checks: same knobs as draft at 540x960 (fill-rate-bound renderer -> ~3-4x faster)
  preview: { name: "preview", msaa: 2, bloomLevels: 3, lensPasses: false, paintScale: 0.75, crowdScale: 0.7, shadowScale: 0.5, halfRes: true },
};

export const PERF_NAME: string =
  (getInputProps() as { perf?: string })?.perf ?? process.env.REMOTION_PERF ?? "draft";

export const PERF: Perf = PERF_PRESETS[PERF_NAME] ?? PERF_PRESETS.draft;

/** scaled integer count for a crowd of n */
export const crowdN = (n: number): number => Math.max(1, Math.round(n * PERF.crowdScale));
/** evenly sample n entries out of a list (keeps both banks / the spread representative) */
export const spreadN = <T,>(list: T[], n: number): T[] => {
  if (n >= list.length) return list;
  const step = list.length / n;
  return Array.from({ length: n }, (_, j) => list[Math.floor(j * step)]);
};

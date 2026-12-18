// StoryShort cast: reuses the Bridge canvas cartoon characters (toon.ts drawings + cast.ts Pool) as
// camera-facing cards in the four StoryShort sets. One canvas per distinct drawing, so identical
// crowd members share a texture. Outfits come deterministically from the StoryScript cast names, so
// a character looks the same in every scene. Loads in plain Node (draw-call check): canvases and the
// pool are only touched from pose()/flushToon(), which run inside the Remotion browser.
import * as THREE from "three";
import { BODY, Pool, lidAt, type Req } from "../videos/story/cast.ts";
import { CARD_K, cardShade } from "../videos/story/cardshade.ts";
import { NOINK } from "../videos/story/ink.ts";
import { Pen, bodyFront, bodySide, KID, SKINS, type Expr, type FrontOpts, type Outfit, type SideOpts } from "../videos/story/toon.ts";
import type { StoryMood } from "../pipeline/schema.ts";

const POOL = new Pool();
const ACTORS = new Set<ToonActor>();
/** after posing the visible group's actors: draw new canvases, hand textures to the meshes */
export const flushToon = () => {
  POOL.flush();
  for (const a of ACTORS) a.bind();
};

// ---------------- outfits ----------------
const HAIR = ["#2a1f1a", "#5a3b2a", "#8a5a2a", "#c9a227", "#3a3d47", "#7a2d1e"];
const TOPS = ["#3f6fb5", "#8c3b4a", "#5d7a3a", "#b5653f", "#2f5f6a", "#7b5ac9", "#c2453a", "#d9a441"];
const DRESSES = ["#d9a441", "#c25a7a", "#5a8fc2", "#7b5ac9"];
const CAPS = ["#e2453c", "#3f6fb5", "#2f8a4a", "#d9a441"];
const PANTS = ["#3b3f52", "#4a3426", "#2f5f6a", "#3d4440"];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
};

/** deterministic outfit for a cast name: skin tone, hairstyle, clothes — the same name, the same look everywhere */
export const outfitFor = (name: string): Outfit => {
  const h = hash(name);
  const o: Outfit = { skin: SKINS[h % SKINS.length], jacket: TOPS[(h >> 3) % TOPS.length], pants: PANTS[(h >> 5) % PANTS.length], boots: "#4a3426" };
  if (h % 5 < 2) {
    o.dress = DRESSES[(h >> 7) % DRESSES.length];
    o.sleeve = "short";
    if ((h >> 9) % 4) { o.hat = "hair"; o.hair = HAIR[(h >> 11) % HAIR.length]; } else o.hat = "bonnet";
    if ((h >> 17) % 3 === 0) o.pattern = "dot";
  } else {
    const k = (h >> 9) % 5;
    o.kind = (h >> 15) % 2 ? "jacket" : "shirt";
    o.sleeve = o.kind === "jacket" ? "long" : (h >> 19) % 2 ? "short" : "long";
    if (k === 0) { o.hat = "cap"; o.cap = CAPS[(h >> 11) % CAPS.length]; }
    else if (k === 1) { o.hat = "hair"; o.hair = HAIR[(h >> 11) % HAIR.length]; }
    if ((h >> 13) % 4 === 0) o.moustache = "#4a3426";
    const pk = (h >> 17) % 5;
    if (pk === 0) o.pattern = "stripe";
    else if (pk === 1) o.pattern = "check";
  }
  return o;
};
/** background cast: same design, deterministic per slot (slot i looks the same in every scene) */
export const crowdOutfit = (i: number): Outfit => (i % 5 === 4 ? { ...KID, kind: "shirt", sleeve: "short" } : outfitFor(`extra#${i}`));

// ---------------- pose mapping ----------------
/** open / open / closed mouth cycle at syllable rate (~6 Hz), per mood; open states use the dialogue mouths */
const TALK: Record<StoryMood, [Expr, Expr, Expr]> = {
  warm: ["talk_open", "laugh", "smile_closed"],
  hopeful: ["talk_open", "grin", "smile_closed"],
  tense: ["talk_open", "neutral", "stern"],
  melancholy: ["talk_open", "neutral", "smile_closed"],
  dramatic: ["talk_wide", "talk_open", "stern"],
};
const LISTEN: Record<StoryMood, [Expr, Expr]> = {
  warm: ["smile_closed", "smile"], hopeful: ["smile", "grin"], tense: ["neutral", "nervous"],
  melancholy: ["neutral", "smile_closed"], dramatic: ["shock", "neutral"],
};
const CROWD_EXPR: Expr[] = ["neutral", "smile", "smile_closed", "grin", "neutral", "laugh"];

/** canvas distance per shot hint (matches the camera positions posed in Bridge.tsx) */
const SHOT_DIST: Record<string, number> = { close: 2.5, medium: 5.2, wide: 8.5, establishing: 11, tracking: 6.5 };
/** drawing resolution tiers [w, h, scale] (cast.ts tier(): sized for the 1080x1920 frame) */
const TIERS: [number, number, number][] = [[240, 400, 0.4], [480, 800, 0.8], [1080, 1800, 1.8], [1800, 3000, 3]];
const q = (v: number, n: number) => Math.round(v * n) / n;

export type ToonRole = "hero" | "listener" | "crowd";

export type ToonCfg = { role: ToonRole; x: number; y: number; z: number; scale: number; outfit: Outfit; i: number; side?: boolean; mirror?: boolean };

export class ToonActor {
  mesh: THREE.Mesh;
  private mat: THREE.MeshLambertMaterial;
  private r: Req | null = null;
  cfg: ToonCfg;
  constructor(parent: THREE.Object3D, cfg: ToonCfg) {
    this.cfg = cfg;
    // no map at build time (this module also loads in plain Node); bind() attaches the canvas texture
    this.mat = cardShade(new THREE.MeshLambertMaterial({ alphaTest: 0.5, side: THREE.DoubleSide }));
    this.mat.alphaToCoverage = false;
    this.mesh = new THREE.Mesh(BODY, this.mat);
    this.mesh.position.set(cfg.x, cfg.y, cfg.z);
    this.mesh.scale.set(cfg.mirror ? -cfg.scale : cfg.scale, cfg.scale, cfg.scale);
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
    this.mesh.layers.set(NOINK);
    // rim width is in output pixels: shared uniform, same trick as cast.ts Actor
    this.mesh.onBeforeRender = (r) => {
      const rt = r.getRenderTarget();
      CARD_K.uPx.value = (rt ? rt.height : r.domElement.height) / 1920;
    };
    parent.add(this.mesh);
    ACTORS.add(this);
  }
  /** request this frame's drawing (cheap unless the key is new); flushToon() draws + binds */
  pose(o: { shot: string; mood: StoryMood; time: number }) {
    const { role, outfit, i, side, scale } = this.cfg;
    const t = o.time, mood = o.mood;
    const d = SHOT_DIST[o.shot] ?? 8.5;
    const px = ((2.16 * scale) / (2 * d * Math.tan((20 * Math.PI) / 180))) * 1920;
    const [w, h, k] = TIERS.find(([, hh]) => hh >= px) ?? TIERS[3];
    const lid = lidAt(t, i);
    let fo: FrontOpts, so: SideOpts, key: string;
    if (role === "hero") {
      // talk: open/closed mouth cycle at a per-character syllable rate; gesture burst every ~2.8 s; walk on tracking
      const walk = o.shot === "tracking";
      const phase = walk ? q((t * 1.6) % 1, 12) : 0; // stand mode ignores phase: keep the key stable
      const gest = (t % 2.8) < 1 ? q(Math.sin(t * 7), 2) : undefined;
      const rate = 5.5 + (i % 3) * 0.7;
      const T = TALK[mood], expr = T[[0, 2, 1, 2][((t * rate) % 4) | 0]];
      fo = { mode: walk ? "stroll" : "stand", phase, expr, look: 0, blink: lid, wave: gest };
      so = { mode: walk ? "march" : "stand", phase, expr, blink: lid, stomp: 0.6 };
      key = `hero${i}|${o.shot}|${mood}`;
    } else if (role === "listener") {
      // listen: slow nod toward the speaker, eyes flicked to the hero, occasional reaction face
      const T = LISTEN[mood], expr = T[(t * 0.7) % 2 | 0];
      const tilt = q(Math.sin(t * 1.7) * 1.5, 1);
      fo = { mode: "stand", expr, look: -0.7, blink: lid, headTilt: tilt };
      so = { mode: "stand", expr, blink: lid };
      key = `listener${i}|${o.shot}|${mood}`;
    } else {
      // crowd: stand and watch (side views face the centre); some wave on a staggered beat
      const expr = CROWD_EXPR[i % CROWD_EXPR.length];
      const waver = i % 4 === 1 && (t / 2.2 + i * 0.61) % 4 < 1;
      const wave = waver ? q(Math.sin(t * 8 + i), 2) : undefined;
      fo = { mode: "stand", expr, look: 0, blink: lid, wave };
      so = { mode: "stand", expr, blink: lid };
      key = `crowd${i}|${o.shot}`;
    }
    // painted crescents from the set's key light (up-right), 45-degree steps like cast.ts light2D
    const LIGHT = -Math.PI / 4;
    this.r = POOL.req(`toon|${key}`, w, h, k, (p: Pen) => {
      if (side) bodySide(p, outfit, { ...so, light: LIGHT, seed: (i % 7) + 1 });
      else bodyFront(p, outfit, { ...fo, light: LIGHT, seed: (i % 7) + 1 });
    });
  }
  bind() {
    const t = this.r?.tex;
    if (!t) return;
    if (!this.mat.map) this.mat.needsUpdate = true; // first map attach recompiles the shader
    this.mat.map = t;
    this.mesh.visible = true;
  }
}

// ---------------- stage ----------------
/** the toon cast of one set: hero + optional listener + background crowd */
export class ToonStage {
  private actors: ToonActor[] = [];
  constructor(parent: THREE.Object3D, cast: string[], crowd: number) {
    if (cast[0] !== "none") {
      const hero = new ToonActor(parent, { role: "hero", x: -0.2, y: 0, z: 0.7, scale: 1, outfit: outfitFor(cast[0] ?? "hero"), i: 1 });
      this.actors.push(hero);
      if (cast.length > 1)
        this.actors.push(new ToonActor(parent, { role: "listener", x: 0.38, y: 0, z: 0.3, scale: 0.97, outfit: outfitFor(cast[1]), i: 2 }));
    }
    for (let i = 0; i < crowd; i++) {
      // a tight queue arc behind and beside the mains (the market crowd), sized so members stay in
      // frame at every shot and never reach the stall counters
      const ang = Math.PI * (0.08 + 0.84 * (i / Math.max(1, crowd))) + ((hash(`pos${i}`) % 17) / 17 - 0.5) * 0.22;
      const r = 1.5 + ((i * 1.37) % 2.3);
      const x = Math.cos(ang) * r, z = -Math.abs(Math.sin(ang)) * r * 0.45 - 0.6;
      const kid = i % 5 === 4, sc = kid ? 0.72 : 0.78 + (i % 4) * 0.06;
      // outer slots in profile looking in at the speaker (drawing faces screen-right); kids face the lens
      const side = !kid && r > 4;
      this.actors.push(new ToonActor(parent, { role: "crowd", x, y: 0, z, scale: sc, outfit: crowdOutfit(i), i: 10 + i, side, mirror: side && x > 0 }));
    }
  }
  /** pose every actor of the visible group; one flushToon() after all groups are posed */
  pose(o: { shot: string; mood: StoryMood; time: number }) {
    for (const a of this.actors) a.pose(o);
  }
}

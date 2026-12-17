// Shared plumbing for the Node-API render pipeline (plan Phase 3): bundle once, open the
// render browser once (Brave, --gl=angle with a swiftshader fallback), shot hashing for the cache.
import { bundle } from "@remotion/bundler";
import { openBrowser } from "@remotion/renderer";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Never render with the system temp dir (plan): redirect os.tmpdir() (reads TMPDIR on macOS)
// to the user-chosen ~/remotion-tmp BEFORE any Remotion call. Runs at import time, before use.
export const REMOTION_TMP = process.env.REMOTION_TMP ?? path.join(os.homedir(), "remotion-tmp");
process.env.TMPDIR = REMOTION_TMP;
process.env.TMP = REMOTION_TMP;
process.env.TEMP = REMOTION_TMP;
fs.mkdirSync(REMOTION_TMP, { recursive: true });

export const BROWSER_EXECUTABLE =
  process.env.REMOTION_BROWSER_EXECUTABLE ??
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";

export const arg = (k, d) => {
  const inline = process.argv.find((a) => a.startsWith(`--${k}=`));
  if (inline !== undefined) return inline.slice(k.length + 3);
  const i = process.argv.indexOf(`--${k}`);
  if (i !== -1) return process.argv[i + 1] ?? true;
  return d;
};

/** bundle once per invocation; returns a serveUrl */
export const bundleOnce = async (onProgress = () => {}) =>
  bundle({ entryPoint: "src/index.ts", onProgress });

/** open the render browser; --gl=angle first, swiftshader fallback (plan: render rule).
 *  Phase 3.5: REMOTION_HEADLESS=0 runs Brave headed (window server compositor) — measurement only. */
export const openRenderBrowser = async (logLevel = "error") => {
  const headless = process.env.REMOTION_HEADLESS !== "0";
  const forced = process.env.REMOTION_GL; // Phase 3.5 measurement override: "swiftshader" | "angle"
  // Phase 3.5 measurement: disable Remotion's shared-memory frame capture (Brave 150 supports it;
  // on this GPU the shared-memory path costs ~2.7 s per screenshot vs ~0.1 s for the plain path)
  const flags = process.env.REMOTION_NO_SMC === "1" ? { "remotion-shared-memory-capture": false } : undefined;
  if (forced) {
    return { browser: await openBrowser("chrome", { browserExecutable: BROWSER_EXECUTABLE, headless, chromiumOptions: { gl: forced, flags }, logLevel }), gl: forced };
  }
  try {
    return { browser: await openBrowser("chrome", { browserExecutable: BROWSER_EXECUTABLE, headless, chromiumOptions: { gl: "angle", flags }, logLevel }), gl: "angle" };
  } catch (e) {
    console.error(`--gl=angle failed (${String(e).slice(0, 120)}); retrying with --gl=swiftshader`);
    return { browser: await openBrowser("chrome", { browserExecutable: BROWSER_EXECUTABLE, headless, chromiumOptions: { gl: "swiftshader", flags }, logLevel }), gl: "swiftshader" };
  }
};

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** cache hash (plan design decision 3): shot slice + preset + format + sorted code hashes + remotion version */
export const shotHash = ({ shotSlice, presetName, imageFormat }) => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk("src/videos/story");
  files.push("src/Root.tsx", "src/index.ts");
  files.sort();
  const codeHashes = files.map((p) => sha256(fs.readFileSync(p))).join("");
  const remotionVersion = JSON.parse(fs.readFileSync("node_modules/remotion/package.json", "utf8")).version;
  return sha256(JSON.stringify({ shotSlice, presetName, imageFormat }) + codeHashes + remotionVersion);
};

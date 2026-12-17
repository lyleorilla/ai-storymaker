// GPU probe: launches Brave headless exactly like a renderer run and prints
// WebGL renderer info via raw Chrome DevTools Protocol.
// Usage: node scripts/glinfo.mjs [--gl=angle|swiftshader|...]
// (maps the same way Remotion does: --gl=X -> --use-gl=X / --use-angle=X)
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const glArg = process.argv.find((a) => a.startsWith("--gl="))?.slice(5) ?? null;
const executable =
  process.env.REMOTION_BROWSER_EXECUTABLE ??
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";

const userDataDir = fs.mkdtempSync(
  path.join(os.tmpdir(), "glinfo-profile-"),
);

const args = [
  "--headless=new",
  "--no-first-run",
  `--user-data-dir=${userDataDir}`,
  "--remote-debugging-port=0",
  "--remote-debugging-address=127.0.0.1",
  "--disable-features=DialMediaRouteProvider",
  "--no-proxy-server",
  "--allow-pre-commit-input",
  "--disable-background-media-suspend",
];
if (glArg === "swiftshader") {
  args.push("--use-gl=angle", "--use-angle=swiftshader");
} else if (glArg) {
  args.push(`--use-gl=${glArg}`);
}

const proc = spawn(executable, args, { stdio: ["ignore", "pipe", "pipe"] });
const wsUrl = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("no DevTools line in 20s")), 20000);
  const onData = (buf) => {
    const m = String(buf).match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) {
      clearTimeout(timer);
      resolve(m[1]);
    }
  };
  proc.stdout.on("data", onData);
  proc.stderr.on("data", onData);
  proc.on("exit", (code) => reject(new Error(`browser exited early: ${code}`)));
});

const ws = new WebSocket(wsUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}, sessionId = undefined) =>
  new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(
      JSON.stringify(
        sessionId ? { id: msgId, method, params, sessionId } : { id: msgId, method, params },
      ),
    );
  });
ws.onmessage = (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
};
await new Promise((r) => (ws.onopen = r));

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", {
  targetId,
  flatten: true,
});
await send("Page.enable", {}, sessionId);
await send("Runtime.enable", {}, sessionId);
const eval_ = async (expression) => {
  const res = await send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
  );
  return res.result.value;
};

const probe = `(() => {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return { error: "NO WEBGL CONTEXT" };
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const info = {
    version: String(gl.getParameter(gl.VERSION)),
    glsl: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
    maskedRenderer: String(gl.getParameter(gl.RENDERER)),
    maskedVendor: String(gl.getParameter(gl.VENDOR)),
    unmaskedRenderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : null,
    unmaskedVendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : null,
  };
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return info;
})()`;

console.log(`# --gl=${glArg ?? "(default: Chrome decides)"}`);
console.log(JSON.stringify(await eval_(probe), null, 2));

ws.close();
proc.kill();
fs.rmSync(userDataDir, { recursive: true, force: true });
process.exit(0);

// Phase 3.5 isolation test: how much does one CDP screenshot cost in the render browser,
// independent of Remotion's frame loop? Times Page.captureScreenshot variants on a trivial
// page (solid colour div) at 1080x1920 and 540x960. Usage: node scripts/shot-cost.mjs
import http from "node:http";
import { arg, openRenderBrowser } from "./render-common.mjs";

const N = Number(arg("n", 5));
const srv = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<body style='background:#cfe3f2'><div style='width:100px;height:100px;background:#333'></div></body>"); });
await new Promise((res) => srv.listen(0, "127.0.0.1", res));
const url = `http://127.0.0.1:${srv.address().port}/`;
const { browser } = await openRenderBrowser();
const page = await browser.newPage({ logLevel: "error", indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => {} });
await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
const client = page._client();
await client.send("Page.enable");
await Promise.all([
  new Promise((res, rej) => { const h = () => { client.off("Page.loadEventFired", h); res(); }; client.on("Page.loadEventFired", h); setTimeout(() => rej(new Error("nav timeout")), 10000); }),
  client.send("Page.navigate", { url }),
]);

const timeShots = async (label, params) => {
  try {
    await client.send("Page.captureScreenshot", params); // warm-up
    const t0 = Date.now();
    for (let i = 0; i < N; i++) await client.send("Page.captureScreenshot", params);
    const ms = (Date.now() - t0) / N;
    console.log(`${label}: ${ms.toFixed(0)} ms/shot`);
    return ms;
  } catch (e) {
    console.error(`${label}: FAILED ${String(e).slice(0, 160)}`);
    return -1;
  }
};

const base = { clip: { x: 0, y: 0, width: 1080, height: 1920, scale: 1 }, fromSurface: true };

// --- alpha:true + premultiplied (the R3F context attrs) with real fragment content ---
const alphaTests = async () => {
  await client.send("Runtime.evaluate", { awaitPromise: true, expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv";
    const gl = c.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, stencil: false, powerPreference: "high-performance" });
    const vs = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";
    const fs = "precision highp float; void main(){ gl_FragColor = vec4(0.35, 0.62, 0.9, 1.0) * (gl_FragCoord.x / 1080.0); }";
    const prog = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, 1080, 1920); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    document.body.innerHTML = ""; document.body.appendChild(c);
  })()` });
  await timeShots("webgl-alpha-quad png (beyond)", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
  await timeShots("webgl-alpha-quad jpeg (beyond)", { ...base, format: "jpeg", quality: 90, captureBeyondViewport: true, optimizeForSpeed: true });
};

if (arg("alpha", "") === "true") await alphaTests();

// --- captureWindow:true: capture the CURRENT compositor surface without forcing a new frame ---
if (arg("win", "") === "true") {
  await timeShots("png 1080x1920 captureWindow", { ...base, format: "png", captureWindow: true });
  await timeShots("png 1080x1920 captureWindow+beyond", { ...base, format: "png", captureWindow: true, captureBeyondViewport: true });
}

// --- in-page capture alternatives: toDataURL / toBlob / readPixels (bypass the compositor) ---
const inPageTests = async () => {
  await client.send("Runtime.evaluate", { awaitPromise: true, expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv";
    const gl = c.getContext("webgl2", { alpha: true, antialias: false, stencil: false, powerPreference: "high-performance" });
    gl.clearColor(0.35, 0.62, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    document.body.innerHTML = ""; document.body.appendChild(c);
    window.__c = c; window.__gl = gl;
  })()` });
  const t = async (label, expr) => {
    const r = await client.send("Runtime.evaluate", { expression: `(async () => { const t0 = performance.now(); ${expr}; return performance.now() - t0; })()`, awaitPromise: true, returnByValue: true });
    const v = r?.result?.value;
    console.log(`${label}: ${typeof v === "number" ? Math.round(v) + " ms" : "RAW " + JSON.stringify(r).slice(0, 140)}`);
  };
  await t("toDataURL png", "const u = __c.toDataURL('image/png'); void u;");
  await t("toDataURL jpeg q90", "const u = __c.toDataURL('image/jpeg', 0.9); void u;");
  await t("toBlob png", "await new Promise((r) => __c.toBlob(r, 'image/png'));");
  await t("toBlob jpeg q90", "await new Promise((r) => __c.toBlob(r, 'image/jpeg', 0.9));");
  await t("readPixels 1080x1920", "const px = new Uint8Array(1080 * 1920 * 4); __gl.readPixels(0, 0, 1080, 1920, __gl.RGBA, __gl.UNSIGNED_BYTE, px); void px;");
};
if (arg("inpage", "") === "true") await inPageTests();

// --- change-detection: is a capture slow only when the canvas content changed since the last commit? ---
const changeTests = async () => {
  const draw = "(() => { const gl = window.__gl; gl.clearColor(0.1 + 0.05 * (window.__n = (window.__n ?? 0) + 1) % 0.9, 0.6, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT); })()";
  await client.send("Runtime.evaluate", { awaitPromise: true, expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv";
    const gl = c.getContext("webgl2", { alpha: true, antialias: false, stencil: false, powerPreference: "high-performance" });
    window.__gl = gl; window.__n = 0;
    document.body.innerHTML = ""; document.body.appendChild(c);
    ${draw};
  })()` });
  const p = { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true };
  await timeShots("unchanged x5", p);
  // change + capture, alternating
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) {
    await client.send("Runtime.evaluate", { expression: draw });
    await client.send("Page.captureScreenshot", p);
  }
  console.log(`changed+capture x3: ${((Date.now() - t0) / 3).toFixed(0)} ms/shot`);
  await timeShots("unchanged again x3", p);
};
if (arg("change", "") === "true") await changeTests();

// --- GPU memory pressure: do many resident textures/RTs make screenshots slow? ---
const pressureTests = async () => {
  const setup = async (nTex, texSize, msaa) => {
    await client.send("Runtime.evaluate", { awaitPromise: true, expression: `(() => {
      const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv";
      const gl = c.getContext("webgl2", { antialias: false, stencil: false, powerPreference: "high-performance" });
      window.__gl = gl;
      // big resident textures with real content
      const px = new Uint8Array(${texSize} * ${texSize} * 4);
      for (let i = 0; i < px.length; i += 4) { px[i] = i % 255; px[i+1] = (i * 7) % 255; px[i+2] = (i * 13) % 255; px[i+3] = 255; }
      for (let t = 0; t < ${nTex}; t++) { const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ${texSize}, ${texSize}, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      // fbos: one non-MSAA, one MSAA (like the composer)
      const mk = (ms) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        if (ms) { gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ${msaa}, gl.RGBA8, ${texSize}, ${texSize}); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb); }
        else { gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, ${texSize}, ${texSize}); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb); }
        const db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, db);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, ${texSize}, ${texSize});
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, db); };
      mk(false); mk(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0.3, 0.6, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      document.body.innerHTML = ""; document.body.appendChild(c);
    })()` });
  };
  await setup(16, 1024, 2);   // ~80 MB
  await timeShots("pressure 16x1024 png", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
  await setup(48, 2048, 4);   // ~800 MB
  await timeShots("pressure 48x2048+msaa4 png", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
};

if (arg("pressure", "") === "true") await pressureTests();

// --- canvas variants: does a (WebGL) canvas make screenshots expensive? ---
const canvasTests = async () => {
  // 1) 2D canvas full of noise (worst-case PNG entropy)
  await client.send("Runtime.evaluate", { expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "cv";
    const g = c.getContext("2d"); const im = g.createImageData(1080, 1920);
    for (let i = 0; i < im.data.length; i += 4) { im.data[i] = Math.random() * 255; im.data[i+1] = Math.random() * 255; im.data[i+2] = Math.random() * 255; im.data[i+3] = 255; }
    g.putImageData(im, 0, 0); document.body.innerHTML = ""; document.body.appendChild(c);
  })()`, awaitPromise: true });
  await timeShots("2d-noise png 1080x1920", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
  await timeShots("2d-noise jpeg q90 1080x1920", { ...base, format: "jpeg", quality: 90, captureBeyondViewport: true, optimizeForSpeed: true });
  // 2) WebGL canvas (static frame drawn once, preserveDrawingBuffer false = R3F default)
  await client.send("Runtime.evaluate", { expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv";
    const gl = c.getContext("webgl2", { antialias: false, stencil: false, powerPreference: "high-performance" });
    gl.clearColor(0.3, 0.6, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    document.body.innerHTML = ""; document.body.appendChild(c);
  })()`, awaitPromise: true });
  await timeShots("webgl-static png 1080x1920 (no beyond)", { ...base, format: "png" });
  await timeShots("webgl-static png 1080x1920 (beyond)", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
  // 3) same but preserveDrawingBuffer: true
  await client.send("Runtime.evaluate", { expression: `(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; c.id = "glcv2";
    const gl = c.getContext("webgl2", { antialias: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
    gl.clearColor(0.3, 0.6, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    document.body.innerHTML = ""; document.body.appendChild(c);
  })()`, awaitPromise: true });
  await timeShots("webgl-static pdb png 1080x1920 (beyond)", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
};

if (arg("canvas", "") === "true") await canvasTests();
await timeShots("png 1080x1920 surface+beyond", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true });
await timeShots("png 1080x1920 surface, no beyond", { ...base, format: "png" });
await timeShots("jpeg q90 1080x1920 surface+beyond", { ...base, format: "jpeg", quality: 90, captureBeyondViewport: true, optimizeForSpeed: true });
await timeShots("jpeg q90 1080x1920 surface, no beyond", { ...base, format: "jpeg", quality: 90 });
await timeShots("png 540x960 surface+beyond", { ...base, format: "png", clip: { x: 0, y: 0, width: 540, height: 960, scale: 1 }, captureBeyondViewport: true, optimizeForSpeed: true });
process.env.DISABLE_FROM_SURFACE = "1";
await timeShots("png 1080x1920 no-surface+beyond", { ...base, format: "png", captureBeyondViewport: true, optimizeForSpeed: true, fromSurface: false });

// puppeteer page.screenshot (the path Remotion actually uses through its fork)
const t0 = Date.now();
for (let i = 0; i < N; i++) await page.screenshot({ type: "png" });
console.log(`page.screenshot png (fork): ${((Date.now() - t0) / N).toFixed(0)} ms/shot`);

await browser.close(true);

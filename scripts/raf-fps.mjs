// Phase 3.5: measure requestAnimationFrame frequency inside the render browser's pages.
// Remotion's waitForReady() polls remotion_renderReady via puppeteer waitForFunction with the
// default RAF polling — if RAF is throttled in the render page, every frame pays that latency.
import http from "node:http";
import { openRenderBrowser } from "./render-common.mjs";

const srv = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<html><body>hi</body></html>"); });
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
await new Promise((r) => setTimeout(r, 500));
const raf = await page.evaluate(`new Promise((resolve) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 > 2000) resolve(n / 2); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
console.log("RAF fps (evaluate):", raf.value ?? raf);
// also via Runtime.callFunctionOn with awaitPromise (how waitForFunction polls):
const { result } = await client.send("Runtime.evaluate", { expression: `new Promise((resolve) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 > 2000) resolve(n / 2); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`, awaitPromise: true, returnByValue: true });
console.log("RAF fps (Runtime.evaluate):", result.value);
await browser.close(true);

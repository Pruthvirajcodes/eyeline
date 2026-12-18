#!/usr/bin/env bun
/**
 * Deterministic Three.js / HTML frame & contact-sheet capturer using macOS Chrome Metal GPU over CDP.
 *
 * Usage on Mac:
 *   bun render_mac.mjs --html page.html --out out.png --width 1280 --height 720 --times 0
 *   bun render_mac.mjs --html page.html --sheet sheet.png --cols 3 --width 640 --height 480 --times 0,1,2,3,4,5
 *   bun render_mac.mjs --html page.html --video out.mp4 --fps 30 --duration 28 --width 1920 --height 1080
 */
import { spawn } from "bun";
import { existsSync, mkdirSync, rmSync } from "fs";
import { dirname, resolve } from "path";

const args = process.argv.slice(2);
function getArg(name, def = null) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}

const htmlArg = getArg("--html");
if (!htmlArg) {
  console.error("Missing --html <path>");
  process.exit(1);
}
const rootDir = resolve(getArg("--root", process.cwd()));
const htmlRel = htmlArg.startsWith("/") ? htmlArg.replace(rootDir, "") : "/" + htmlArg;
const width = parseInt(getArg("--width", "1280"), 10);
const height = parseInt(getArg("--height", "720"), 10);
const outPng = getArg("--out");
const sheetPng = getArg("--sheet");
const cols = parseInt(getArg("--cols", "3"), 10);
const videoOut = getArg("--video");
const fps = parseInt(getArg("--fps", "30"), 10);
const duration = parseFloat(getArg("--duration", "10"));
const timesStr = getArg("--times", "0");

// Serve project root locally on an ephemeral port
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const u = new URL(req.url);
    const p = resolve(rootDir, "." + decodeURIComponent(u.pathname));
    if (!p.startsWith(rootDir) || !existsSync(p)) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(Bun.file(p));
  },
});

const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const userDataDir = `/tmp/chrome-film-${process.pid}-${Date.now()}`;
mkdirSync(userDataDir, { recursive: true });

const chrome = spawn([
  chromePath,
  "--headless=new",
  "--remote-debugging-port=0",
  `--user-data-dir=${userDataDir}`,
  `--window-size=${width},${height}`,
  "--use-gl=angle",
  "--use-angle=metal",
  "--enable-webgl",
  "--ignore-gpu-blocklist",
  "--hide-scrollbars",
  "--mute-audio",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-timer-throttling",
  "about:blank",
], { stdout: "pipe", stderr: "pipe" });

async function readDebugPort(stream) {
  const reader = stream.getReader();
  let buf = "";
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += new TextDecoder().decode(value);
    const m = buf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/);
    if (m) return { wsUrl: m[1], port: m[2] };
  }
  throw new Error("Timed out waiting for Chrome DevTools port. stderr:\n" + buf);
}

let cdpWs;
let msgId = 0;
const pending = new Map();

function sendCDP(method, params = {}) {
  return new Promise((res, rej) => {
    const id = ++msgId;
    pending.set(id, { res, rej });
    cdpWs.send(JSON.stringify({ id, method, params }));
  });
}

try {
  const { port } = await readDebugPort(chrome.stderr);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];
  cdpWs = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    cdpWs.onopen = res;
    cdpWs.onerror = rej;
  });
  cdpWs.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    }
  };

  await sendCDP("Page.enable");
  await sendCDP("Runtime.enable");
  await sendCDP("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const targetUrl = `http://127.0.0.1:${server.port}${htmlRel}`;
  await sendCDP("Page.navigate", { url: targetUrl });

  // Wait for window.__ready === true (or document.readyState === 'complete')
  const startWait = Date.now();
  while (Date.now() - startWait < 20000) {
    const r = await sendCDP("Runtime.evaluate", {
      expression: "Boolean(window.__ready || (document.readyState === 'complete' && !window.__waitForReady))",
      returnByValue: true,
    });
    if (r.result?.value === true) break;
    await Bun.sleep(50);
  }

  // Verify WebGL renderer
  const glInfo = await sendCDP("Runtime.evaluate", {
    expression: `(() => {
      const c = document.querySelector('canvas');
      if (!c) return 'no-canvas';
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return '2d-canvas';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    })()`,
    returnByValue: true,
  });
  console.log("GPU Renderer:", glInfo.result?.value);

  async function renderAt(t) {
    await sendCDP("Runtime.evaluate", {
      expression: `Promise.resolve(window.__setTime ? window.__setTime(${t}) : null).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`,
      awaitPromise: true,
    });
    const shot = await sendCDP("Page.captureScreenshot", { format: "png" });
    return Buffer.from(shot.data, "base64");
  }

  if (outPng) {
    const t = parseFloat(timesStr.split(",")[0]);
    const buf = await renderAt(t);
    mkdirSync(dirname(resolve(outPng)), { recursive: true });
    await Bun.write(outPng, buf);
    console.log("Wrote", outPng, buf.length, "bytes");
  } else if (sheetPng) {
    const times = timesStr.split(",").map((s) => parseFloat(s.trim()));
    const tmpDir = `/tmp/sheet-${process.pid}-${Date.now()}`;
    mkdirSync(tmpDir, { recursive: true });
    for (let i = 0; i < times.length; i++) {
      const buf = await renderAt(times[i]);
      await Bun.write(`${tmpDir}/f_${String(i).padStart(4, "0")}.png`, buf);
    }
    const rows = Math.ceil(times.length / cols);
    mkdirSync(dirname(resolve(sheetPng)), { recursive: true });
    const ff = spawn([
      "ffmpeg", "-y", "-v", "error",
      "-i", `${tmpDir}/f_%04d.png`,
      "-vf", `tile=${cols}x${rows}`,
      "-frames:v", "1",
      sheetPng,
    ]);
    const code = await ff.exited;
    rmSync(tmpDir, { recursive: true, force: true });
    if (code !== 0) throw new Error(`ffmpeg tile exited ${code}`);
    console.log("Wrote contact sheet", sheetPng, `(${times.length} frames, ${cols}x${rows})`);
  } else if (videoOut) {
    const totalFrames = Math.round(duration * fps);
    mkdirSync(dirname(resolve(videoOut)), { recursive: true });
    const ff = spawn([
      "ffmpeg", "-y", "-v", "error",
      "-f", "image2pipe", "-vcodec", "png", "-framerate", String(fps), "-i", "pipe:0",
      "-c:v", "h264_videotoolbox", "-b:v", "12M", "-pix_fmt", "yuv420p",
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
      "-movflags", "+faststart",
      videoOut,
    ], { stdin: "pipe", stderr: "inherit" });

    const tStart = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      const t = f / fps;
      const buf = await renderAt(t);
      ff.stdin.write(buf);
      if (f % (fps * 3) === 0 || f === totalFrames - 1) {
        const pct = Math.round(((f + 1) / totalFrames) * 100);
        const sec = ((Date.now() - tStart) / 1000).toFixed(1);
        console.log(`Rendered ${f + 1}/${totalFrames} (${pct}%) in ${sec}s`);
      }
    }
    ff.stdin.end();
    const code = await ff.exited;
    if (code !== 0) throw new Error(`ffmpeg video exited ${code}`);
    console.log("Wrote video", videoOut);
  }
} finally {
  try { cdpWs?.close(); } catch {}
  try { chrome.kill(); } catch {}
  server.stop(true);
  rmSync(userDataDir, { recursive: true, force: true });
}

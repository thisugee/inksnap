#!/usr/bin/env node
// Records the demo as the README's GIF: `pnpm gif`.
//
// It starts the demo server (`pnpm demo`), opens it in headless
// Chrome, plays the steps in `scripts/demo-gif.mjs` with real mouse and key input over the
// DevTools protocol, captures a frame after each step, and joins the frames with ffmpeg. Needs
// Google Chrome and ffmpeg. Frames are taken one by one, not filmed, so the GIF plays the same
// on every machine however fast it ran.

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FPS = 25;

const name = "inksnap";
const demo = (await import(new URL("./demo-gif.mjs", import.meta.url))).default;

const work = await mkdtemp(join(tmpdir(), `demo-gif-${name}-`));
const server = spawn("pnpm", ["demo"], { stdio: "ignore", detached: true });
let chrome;

try {
  await waitForServer(demo.url);
  chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${join(work, "profile")}`,
      "--hide-scrollbars",
      "--mute-audio",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );
  const browserUrl = await new Promise((resolve, reject) => {
    let output = "";
    chrome.stderr.on("data", chunk => {
      output += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (match) resolve(match[1]);
    });
    chrome.on("exit", () => reject(new Error(`Chrome exited:\n${output}`)));
  });

  const cdp = await connect(browserUrl);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => cdp.send(method, params, sessionId);

  await page("Emulation.setDeviceMetricsOverride", {
    width: demo.width,
    height: demo.height,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await page("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: demo.colorScheme ?? "light" }],
  });
  await page("Page.enable");
  const loaded = cdp.once("Page.loadEventFired", sessionId);
  await page("Page.navigate", { url: demo.url });
  await loaded;
  await sleep(500);

  let frames = 0;
  const frame = async (count = 1) => {
    const { data } = await page("Page.captureScreenshot", { format: "png" });
    for (let index = 0; index < count; index++) {
      await writeFile(join(work, `frame-${String(frames).padStart(5, "0")}.png`), Buffer.from(data, "base64"));
      frames += 1;
    }
  };
  const mouse = (type, x, y) =>
    page("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
      pointerType: "mouse",
    });
  const KEYS = {
    Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
    ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
    ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38 },
    Backspace: { code: "Backspace", windowsVirtualKeyCode: 8 },
    Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
  };

  await demo.play({
    /** Holds the current picture for `seconds`. */
    hold: seconds => frame(Math.max(1, Math.round(seconds * FPS))),
    /** Draws through `points`, a frame every `perFrame` points, pressing at the first and lifting at the last. */
    async draw(points, { perFrame = 3, lift = true } = {}) {
      await mouse("mousePressed", points[0][0], points[0][1]);
      for (let index = 1; index < points.length; index++) {
        await mouse("mouseMoved", points[index][0], points[index][1]);
        if (index % perFrame === 0) await frame();
      }
      await frame();
      if (lift) await mouse("mouseReleased", points.at(-1)[0], points.at(-1)[1]);
    },
    /** Types `text` a character a frame, `perChar` frames each. */
    async type(text, { perChar = 2 } = {}) {
      for (const char of text) {
        await page("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char });
        await page("Input.dispatchKeyEvent", { type: "keyUp", key: char });
        await sleep(30);
        await frame(perChar);
      }
    },
    async press(key) {
      await page("Input.dispatchKeyEvent", { type: "rawKeyDown", key, ...KEYS[key] });
      if (KEYS[key]?.text) await page("Input.dispatchKeyEvent", { type: "char", key, ...KEYS[key] });
      await page("Input.dispatchKeyEvent", { type: "keyUp", key, ...KEYS[key] });
      await sleep(30);
    },
    click: async (x, y) => {
      await mouse("mousePressed", x, y);
      await mouse("mouseReleased", x, y);
    },
    evaluate: async expression =>
      (await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value,
    sleep,
  });
  cdp.close();

  await mkdir(dirname(demo.out), { recursive: true });
  const palette = `fps=${FPS},scale=${demo.width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${demo.colors ?? 96}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
  await run("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    join(work, "frame-%05d.png"),
    "-vf",
    palette,
    "-loop",
    "0",
    demo.out,
  ]);
  console.log(`${demo.out}: ${frames} frames, ${(frames / FPS).toFixed(1)} s`);
} finally {
  if (chrome && chrome.exitCode === null) {
    const exited = new Promise(resolve => chrome.once("exit", resolve));
    chrome.kill();
    await exited;
  }
  try {
    process.kill(-server.pid);
  } catch {
    // Already gone
  }
  await rm(work, { recursive: true, force: true });
}

async function waitForServer(url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet
    }
    await sleep(200);
  }
  throw new Error(`The demo didn't start at ${url}`);
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("exit", code => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))));
  });
}

/** A DevTools protocol connection over Node's WebSocket. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
      else resolve(message.result);
    } else {
      for (const listener of listeners) listener(message);
    }
  };
  return {
    send(method, params = {}, sessionId) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    once(method, sessionId) {
      return new Promise(resolve => {
        const listener = message => {
          if (message.method === method && message.sessionId === sessionId) {
            listeners.delete(listener);
            resolve(message.params);
          }
        };
        listeners.add(listener);
      });
    },
    close: () => socket.close(),
  };
}

#!/usr/bin/env node
// Bakes T3 Monitor's motion into firmware animation files. The BUSY Bar plays them smoothly by itself;
// JavaScript redraws only about 3.5 times a second (DESIGN.md: "Smooth motion ships as firmware .anim files").
//
//   node tools/build-anims.mjs             writes src/animations/*.anim
//   node tools/build-anims.mjs --preview   also writes previews/*.png (frames at 8x, left to right)
//
// icons.anim  9x10   one cell per thread: the 7x7 status icon at x 1, y 0 and its glow on rows 7-9.
//                    Sections, per state: <state> (resting, loops), <state>-in<k> (warms up after k x 70 ms),
//                    <state>-hit (the moment it turned this state), <state>-out (fades), <state>-dim (stale).
// burst.anim  72x16  the green wave that leaves an icon when its thread is done: g<cx>, one per icon centre.
// glow.anim   72x4   the light under the wheel and under Start, breathing (DESIGN.md rule 2).
//
// Timings are shared with shared/motion.ts. A test checks the section names.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { encodeAnim, decodeAnim } from "./bicycle.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FPS = 30;

// ---------- Colour ----------

// mid: the dark end of the ramp. hot: the state. tip: the palest tint, for the brightest light.
const RAMPS = {
  approval: { mid: "#7A5200", hot: "#FFB000", tip: "#FFE2A0" },
  question: { mid: "#2E2C8A", hot: "#615FFF", tip: "#D2D1FF" },
  working: { mid: "#08506E", hot: "#00A6F4", tip: "#C4EBFF" },
  waiting: { mid: "#333333", hot: "#888888", tip: "#C8C8C8" },
  done: { mid: "#1A6B42", hot: "#3DDC84", tip: "#C9F7DE" },
  failed: { mid: "#8C2226", hot: "#E5484D", tip: "#FFC4C6" },
};
const STATES = Object.keys(RAMPS);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const clamp = (v) => Math.max(0, Math.min(1, v));
const easeOut = (u) => 1 - Math.pow(1 - clamp(u), 3);
const smooth = (u) => {
  const x = clamp(u);
  return x * x * (3 - 2 * x);
};
const WHITE = [255, 255, 255];

/** A frame from a function of the pixel: returns [colour, alpha] or null for see-through. */
function frame(w, h, at) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = at(x, y);
      if (!p || p[1] < 0.02) continue;
      const o = (y * w + x) * 4;
      out[o] = Math.round(Math.max(0, Math.min(255, p[0][0])));
      out[o + 1] = Math.round(Math.max(0, Math.min(255, p[0][1])));
      out[o + 2] = Math.round(Math.max(0, Math.min(255, p[0][2])));
      out[o + 3] = Math.round(clamp(p[1]) * 255);
    }
  }
  return out;
}
const times = (seconds, fps = FPS) => Array.from({ length: Math.max(1, Math.round(seconds * fps)) }, (_, i) => i / fps);

// ---------- Icons (7x7, drawn from T3 Code's Lucide icons, docs/t3-icons/) ----------

const ICONS = {
  // shield-question-mark: a solid shield with the ? cut out
  approval: ["#######", "##...##", "####.##", "###.###", "#######", ".##.##.", "..###.."],
  // message-circle-question-mark: only the ? survives at 7x7
  question: [".####..", "#....#.", ".....#.", "...##..", "...#...", ".......", "...#..."],
  // circle-alert
  failed: ["..###..", ".#.#.#.", "#..#..#", "#..#..#", "#.....#", ".#.#.#.", "..###.."],
  // circle-dashed: drawn as a full ring, the light runs around it
  working: ["..###..", ".#...#.", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."],
  // circle-dot-dashed
  waiting: ["..###..", ".......", "#..#..#", "#.###.#", "#..#..#", ".......", "..###.."],
  // circle-check
  done: ["..###..", ".#...#.", "#...#.#", "#.#.#.#", "#..#..#", ".#...#.", "..###.."],
};
const lit = (state, ix, iy) => ICONS[state][iy]?.[ix] === "#";

// The ring's pixels in clockwise order from the top, for the light that runs around "working".
const RING = [];
for (let iy = 0; iy < 7; iy++) for (let ix = 0; ix < 7; ix++) if (lit("working", ix, iy)) RING.push([ix, iy]);
RING.sort((a, b) => Math.atan2(a[0] - 3, -(a[1] - 3)) - Math.atan2(b[0] - 3, -(b[1] - 3)));
const ringIndex = new Map(RING.map(([ix, iy], i) => [`${ix},${iy}`, i]));

// Lit from the top right (DESIGN.md: icons "lit from the top right"): those pixels lean towards the tip.
const tone = (ix, iy) => clamp((ix + (6 - iy) - 6) / 6) * 0.35;

// The glow under an icon (DESIGN.md rule 1, "glow under a control": 40%, 18%, 8%, 1 px narrower per side).
const BLOOM = [0.4, 0.18, 0.08];

/**
 * One 9x10 cell. `level` is how lit the icon is (0-1), `heat` pushes it towards white,
 * `pixel(ix, iy)` can override a pixel's [level, heat] (for the running light).
 */
function cell(state, { level = 1, heat = 0, bloom = 1, pixel = null } = {}) {
  const r = RAMPS[state];
  const mid = rgb(r.mid), hot = rgb(r.hot), tip = rgb(r.tip);
  return frame(9, 10, (x, y) => {
    const ix = x - 1, iy = y;
    if (iy < 7) {
      if (!lit(state, ix, iy)) return null;
      let [lv, ht] = pixel ? pixel(ix, iy) : [level, heat];
      lv *= level;
      if (lv <= 0) return null;
      // Dim light goes towards the ramp's dark end, not just transparent: it keeps its colour.
      let c = mix(mid, hot, clamp(lv * 1.25));
      c = mix(c, tip, tone(ix, iy) * clamp(lv));
      c = ht > 0 ? mix(c, ht > 1 ? WHITE : tip, Math.min(1, ht)) : c;
      return [c, Math.min(1, 0.35 + lv)];
    }
    if (state === "waiting") return null; // grey light would read as a grey track
    const row = iy - 7;
    const a = 1 + row, b = 7 - row;
    if (ix < a || ix > b) return null;
    return [hot, BLOOM[row] * bloom * level];
  });
}

// Resting loops
function resting(state) {
  if (state === "working") {
    // A light runs around the ring once every 1.6 s and leaves a trail (DESIGN.md: "moving light leaves a trail").
    return times(1.6).map((t) => {
      const head = (t / 1.6) * RING.length;
      return cell(state, {
        bloom: 0.6,
        pixel: (ix, iy) => {
          const k = ringIndex.get(`${ix},${iy}`);
          const behind = (head - k + RING.length) % RING.length;
          if (behind < 1) return [1, 0.55];
          if (behind < 8) return [0.22 + 0.78 * Math.pow(1 - behind / 8, 2), 0];
          return [0.22, 0];
        },
      });
    });
  }
  if (state === "approval" || state === "question") {
    // Needs you: swaps hot and dark once a second, like DESIGN.md's late warning, with a 120 ms blend.
    return times(2).map((t) => {
      const up = t < 1 ? smooth(t / 0.12) : 1 - smooth((t - 1) / 0.12);
      return cell(state, { level: 0.42 + 0.58 * up, bloom: up });
    });
  }
  if (state === "waiting") {
    // The dot in the middle breathes (DESIGN.md: 8 steps x 150 ms).
    const BREATH = [1, 0.9, 0.75, 0.6, 0.5, 0.6, 0.75, 0.9];
    return BREATH.flatMap((f) =>
      times(0.15).map(() => cell(state, { pixel: (ix, iy) => (Math.abs(ix - 3) + Math.abs(iy - 3) <= 1 ? [f, 0] : [0.8, 0]) })),
    );
  }
  return [cell(state)];
}

// Warm-up: dark, then up to the tip in 90 ms (DESIGN.md: lamp warm-up), settling into the resting frame.
const IN_STAGGER = 0.07;
const IN_LENGTH = 0.3;
function warmUp(state, k) {
  return times(k * IN_STAGGER + IN_LENGTH).map((t) => {
    const u = t - k * IN_STAGGER;
    if (u < 0) return cell(state, { level: 0 });
    if (u < 0.09) return cell(state, { level: easeOut(u / 0.09), heat: 0.6 * (u / 0.09), bloom: u / 0.09 });
    const s = smooth((u - 0.09) / 0.2);
    return u >= IN_LENGTH - 1 / FPS ? resting(state)[0] : cell(state, { heat: 0.6 * (1 - s), bloom: 1 + 0.5 * (1 - s) });
  });
}

// The moment a thread turns done, approval or question: white-hot, then settling into its colour.
const HIT_LENGTH = 0.5;
function hit(state) {
  return times(HIT_LENGTH).map((t) => {
    if (t < 0.1) return cell(state, { heat: 1.2, bloom: 2.2 });
    const s = easeOut((t - 0.1) / 0.32);
    return t >= HIT_LENGTH - 1 / FPS ? resting(state)[0] : cell(state, { heat: 1.2 * (1 - s), bloom: 1 + 1.2 * (1 - s) });
  });
}

// Leaving: quieter and faster than arriving (150 ms).
const OUT_LENGTH = 0.15;
const fadeOut = (state) => times(OUT_LENGTH).map((t) => cell(state, { level: 1 - smooth(t / OUT_LENGTH), bloom: 1 - t / OUT_LENGTH }));

const iconSections = [];
for (const state of STATES) {
  iconSections.push([state, resting(state)]);
  for (let k = 0; k < 8; k++) iconSections.push([`${state}-in${k}`, warmUp(state, k)]);
  iconSections.push([`${state}-out`, fadeOut(state)]);
  iconSections.push([`${state}-dim`, [cell(state, { level: 0.25, bloom: 0 })]]);
  if (state === "done" || state === "approval" || state === "question") iconSections.push([`${state}-hit`, hit(state)]);
}

// ---------- The wave out of an icon ----------

/** Every centre an icon can have: x0 + 3 + 9i for 1-8 threads, x0 = floor((74 - 9n) / 2). Keep in step with shared/motion.ts. */
const CENTRES = [...new Set(Array.from({ length: 8 }, (_, n) => n + 1).flatMap((n) => {
  const x0 = Math.floor((74 - 9 * n) / 2);
  return Array.from({ length: n }, (_, i) => x0 + 3 + 9 * i);
}))].sort((a, b) => a - b);
const CY = 6; // ROW_Y 3 + 3, the icon centre row
const BURST_LENGTH = 1.3;

function burstFrame(state, cx, t) {
  const r = RAMPS[state], hot = rgb(r.hot), tip = rgb(r.tip);
  // A flash that falls off with distance and fades fast, then two rings rolling out (ease-out cubic,
  // fading (1 - u)^2, DESIGN.md signal waves) with a trail behind each.
  const wash = 0.9 * Math.pow(1 - clamp(t / 0.55), 2);
  const rings = [
    { start: 0, len: 1.1, reach: 46, strength: 1 },
    { start: 0.22, len: 1.05, reach: 40, strength: 0.55 },
  ];
  return frame(72, 16, (x, y) => {
    const d = Math.hypot(x - cx, (y - CY) * 2);
    let best = null;
    const keep = (c, a) => {
      if (a > 0.02 && (!best || a > best[1])) best = [c, a];
    };
    keep(mix(hot, tip, 0.6 * Math.exp(-d / 6)), wash * Math.exp(-d / 22));
    for (const ring of rings) {
      const u = clamp((t - ring.start) / ring.len);
      if (t < ring.start || u >= 1) continue;
      const front = ring.reach * easeOut(u);
      const fade = Math.pow(1 - u, 2) * ring.strength;
      const behind = front - d;
      if (Math.abs(behind) < 1.2) keep(mix(hot, tip, 0.7), (1 - Math.abs(behind) / 1.2) * fade);
      if (behind > 0 && behind < 9) keep(hot, Math.pow(1 - behind / 9, 2) * 0.6 * fade);
    }
    return best;
  });
}

const burstSections = [];
// Only completion gets the wave (it is the moment worth celebrating); 20 FPS keeps the file small.
const BURST_FPS = 20;
for (const cx of CENTRES) burstSections.push([`g${cx}`, times(BURST_LENGTH, BURST_FPS).map((t) => burstFrame("done", cx, t))]);

// ---------- The glow under a control (DESIGN.md rule 2) ----------

const BREATH = [1, 0.9, 0.75, 0.6, 0.5, 0.6, 0.75, 0.9];
const SHADOW = [1, 0.4, 0.18, 0.08];
function glowFrame(x0, x1, colour, factor) {
  const c = rgb(colour);
  return frame(72, 4, (x, y) => {
    const narrow = Math.max(0, y - 1);
    const a = x0 + narrow, b = x1 - narrow;
    if (x >= a && x <= b) return [c, SHADOW[y] * factor];
    if (x === a - 1 || x === b + 1) return [c, SHADOW[y] * factor * (y === 0 ? 0.35 : 0.5)];
    return null;
  });
}
const breathe = (x0, x1, colour) => BREATH.flatMap((f) => times(0.15).map(() => glowFrame(x0, x1, colour, f)));
const glowSections = [
  ["wheel", breathe(56, 67, "#FFD24A")],
  ["start", breathe(17, 54, "#3DDC84")],
];

// ---------- Preview ----------

function png(w, h, rgba) {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** One row per section, N frames each, on black at 8x. */
function sheet(anim, names, N = 8) {
  const S = 8, GAP = 8;
  const W = N * (anim.width * S + GAP), H = names.length * (anim.height * S + GAP);
  const out = new Uint8Array(W * H * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  names.forEach((name, row) => {
    const s = anim.sections.find((x) => x.name === name);
    for (let n = 0; n < N; n++) {
      const f = anim.frames[s.start + Math.floor((n * (s.end - s.start + 1)) / N)];
      for (let y = 0; y < anim.height * S; y++) {
        for (let x = 0; x < anim.width * S; x++) {
          if (x % S === S - 1 || y % S === S - 1) continue;
          const o = (Math.floor(y / S) * anim.width + Math.floor(x / S)) * 4;
          const q = ((row * (anim.height * S + GAP) + y) * W + n * (anim.width * S + GAP) + x) * 4;
          for (let c = 0; c < 3; c++) out[q + c] = Math.round((f[o + c] * f[o + 3]) / 255) || 10;
        }
      }
    }
  });
  return png(W, H, out);
}

// ---------- Write ----------

function build(width, height, list, fps = FPS) {
  const frames = [];
  const sections = [];
  for (const [name, own] of list) {
    sections.push({ name, start: frames.length, end: frames.length + own.length - 1 });
    frames.push(...own);
  }
  return { width, height, fps, colorMode: "argb8888", frames, sections };
}

const files = {
  icons: build(9, 10, iconSections),
  burst: build(72, 16, burstSections, BURST_FPS),
  glow: build(72, 4, glowSections),
};
fs.mkdirSync(path.join(ROOT, "src/animations"), { recursive: true });
for (const [name, anim] of Object.entries(files)) {
  const bytes = encodeAnim(anim);
  const back = decodeAnim(bytes);
  anim.frames.forEach((f, i) => {
    if (!Buffer.from(f).equals(Buffer.from(back.frames[i]))) throw new Error(`${name}: frame ${i} does not round-trip`);
  });
  fs.writeFileSync(path.join(ROOT, "src/animations", `${name}.anim`), bytes);
  console.log(`${name}.anim: ${anim.frames.length} frames, ${anim.sections.length} sections, ${bytes.length} bytes`);
}
fs.writeFileSync(
  path.join(ROOT, "tools/sections.json"),
  JSON.stringify(Object.fromEntries(Object.entries(files).map(([k, a]) => [k, a.sections.map((s) => s.name)])), null, 1) + "\n",
);
if (process.argv.includes("--preview")) {
  fs.mkdirSync(path.join(ROOT, "previews"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "previews/icons.png"), sheet(files.icons, STATES.flatMap((s) => [s, `${s}-in2`]).concat(["done-hit", "approval-hit", "done-out"]), 12));
  fs.writeFileSync(path.join(ROOT, "previews/burst.png"), sheet(files.burst, ["g35", "g13", "g58"], 6));
  fs.writeFileSync(path.join(ROOT, "previews/glow.png"), sheet(files.glow, ["wheel", "start"], 4));
  console.log("previews/*.png written");
}
console.log("burst centres:", CENTRES.join(","));

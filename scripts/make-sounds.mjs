// Writes src/sounds/*.snd: raw mono 44.1 kHz signed 16-bit little-endian PCM, the BUSY Bar's sound format.
// Run: node scripts/make-sounds.mjs
import { writeFileSync } from "node:fs";

const RATE = 44100;

/** Notes: [frequency Hz, duration s]. A short fade on each note avoids clicks. */
function tone(notes, gain = 0.5) {
  const total = notes.reduce((n, [, d]) => n + Math.floor(RATE * d), 0);
  const buf = Buffer.alloc(total * 2);
  let at = 0;
  for (const [freq, dur] of notes) {
    const n = Math.floor(RATE * dur);
    const fade = Math.min(400, n / 4);
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / fade, (n - i) / fade) * Math.exp((-3 * i) / n);
      const v = freq ? Math.sin((2 * Math.PI * freq * i) / RATE) * env * gain * 32767 : 0;
      buf.writeInt16LE(Math.round(v), (at + i) * 2);
    }
    at += n;
  }
  return buf;
}

const out = new URL("../src/sounds/", import.meta.url);
// Watched teammate is free: a soft rising pair, quieter than an alert.
writeFileSync(new URL("free.snd", out), tone([[660, 0.14], [0, 0.04], [990, 0.24]], 0.35));
console.log("wrote src/sounds/free.snd");

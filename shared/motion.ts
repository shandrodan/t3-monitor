/**
 * Layout and timing of T3 Monitor's motion. The frames are baked by tools/build-anims.mjs; these numbers
 * must match it (test/app.test.mjs checks the section names against tools/sections.json).
 */
import type { MemberState } from "./types";

/** The front row: icons 7 px wide, 2 px apart, centred. The icon's cell (with its glow) starts 1 px left. */
export const ICON_PITCH = 9;
export const ROW_Y = 3;

/** x of the icon (not the cell) for thread i of n. */
export function iconX(n: number, i: number): number {
  return Math.floor((74 - ICON_PITCH * n) / 2) + ICON_PITCH * i;
}

/** The wave's centre column for an icon at x; one burst.anim section per centre ("g<cx>"). */
export const burstCentre = (x: number): number => x + 3;

/** Entrance: icon k warms up 70 ms after icon k-1 and is at rest 300 ms after it starts. */
export const IN_STAGGER_MS = 70;
export const IN_MS = 300;
export const MAX_STAGGER = 7;
export const inLength = (k: number): number => Math.min(k, MAX_STAGGER) * IN_STAGGER_MS + IN_MS;

/** The moment a thread turns done, approval or question: white-hot, then its colour. */
export const HIT_MS = 500;
export const HAS_HIT: ReadonlySet<MemberState> = new Set(["done", "approval", "question"]);

/** Leaving is faster than arriving. */
export const OUT_MS = 150;

/** The green wave when a thread is done. */
export const BURST_MS = 1300;

/** The back screen names the thread that finished or needs you, for 2 s (DESIGN.md: flash 2 s, once). */
export const FLASH_MS = 2000;

/** Thread view: 1.2 s without a turn moves to the Start step; 8 s without input goes back to the row. */
export const SETTLE_MS = 1200;
export const THREAD_IDLE_MS = 8000;

/** The spark under the wheel: 2 px, six positions across columns 56-67. */
export const SPARK_STEPS = 6;
export const SPARK_COLOR = "#FFF6D6FF";

/** How an icon is playing right now. `seq` makes each play a new element, so the firmware restarts it. */
export type IconPlay = { kind: "in"; k: number; seq: number; until: number } | { kind: "hit"; seq: number; until: number };

/** A thread that left the feed, fading out where it was. */
export interface Leaving {
  id: string;
  state: MemberState;
  x: number;
  seq: number;
  until: number;
}

export interface Burst {
  cx: number;
  seq: number;
  until: number;
}

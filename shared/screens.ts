import { measure, type DisplayElements } from "@busy-app/busy-lib";
import { computeTiming, formatHeaderAge, formatLongDuration, formatShortDuration } from "./feed";
import {
  HAS_HIT,
  ROW_Y,
  SPARK_COLOR,
  SPARK_STEPS,
  burstCentre,
  iconX,
  type Burst,
  type IconPlay,
  type Leaving,
} from "./motion";
import type { AppSettings, MemberState, OneShot, TeamFeed, TeamMember, ThreadStep, ViewPhase } from "./types";

export type Element = DisplayElements["elements"][number];
export type FontName = "small" | "bold" | "large" | "normal" | "extra_large";

export const BACK_LEFT_X = 4;
export const BACK_MAX_X = 144; // status bar starts at x=148
export const BACK_CONTENT_W = BACK_MAX_X - BACK_LEFT_X; // 140 px

const WHITE = "#FFFFFFFF";
const GREY = "#888888FF";
const DIVIDER = "#111111FF";

/** The hero (DESIGN.md "Icon and value"): icon at x 1, y 4; number from x 12; unit 2 px after it. */
const HERO_ICON_Y = 4;
const VALUE_X = 12;
const BIG_Y = 1;
const UNIT_Y = 6;
const UNIT_GAP = 2;

const STATE_WORD: Record<MemberState, string> = {
  approval: "Needs approval",
  question: "Awaiting input",
  working: "Working",
  waiting: "Waiting",
  done: "Done",
  failed: "Failed",
};

const ROW_WORD: Record<MemberState, string> = {
  approval: "Allow",
  question: "Input",
  working: "Work",
  waiting: "Wait",
  done: "Done",
  failed: "Fail",
};

const SETUP_STEPS = ["1. Open T3 Code", "2. Install the companion", "3. t3-monitor run (bar on USB)"];

export interface ScreenInput {
  loading: boolean;
  feed: TeamFeed | null;
  updatedFirstReadAtMs: number | null;
  nowMs: number;
  settings: AppSettings;
  view: ViewPhase;
  step: ThreadStep;
  selectedId: string | null;
  watchedId: string | null;
  /** The back screen's message for a thread that just finished or needs you. */
  flash: OneShot | null;
  plays: ReadonlyMap<string, IconPlay>;
  leaving: readonly Leaving[];
  burst: Burst | null;
}

export function measureTextWidth(text: string, font: FontName): number {
  if (!text) return 0;
  return measure({ type: "text", id: "_m", text, font }).width;
}

export function truncateWidth(text: string, font: FontName, maxWidth: number): string {
  if (maxWidth <= 0 || !text) return "";
  if (measureTextWidth(text, font) <= maxWidth) return text;
  const ellipsis = "...";
  if (measureTextWidth(ellipsis, font) > maxWidth) {
    let end = text.length;
    while (end > 0 && measureTextWidth(text.slice(0, end), font) > maxWidth) end -= 1;
    return text.slice(0, end);
  }
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measureTextWidth(text.slice(0, mid) + ellipsis, font) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + ellipsis;
}

function solidRect(
  display: "front" | "back",
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fillColor: string,
  zIndex = 10,
): Element {
  return { id, type: "rectangle", display, x, y, width, height, fill: "solid", fill_colors: [fillColor], border_width: 0, z_index: zIndex };
}

function textEl(
  display: "front" | "back",
  id: string,
  text: string,
  x: number,
  y: number,
  font: FontName,
  color: string,
  align: "top_left" | "top_mid" | "top_right" = "top_left",
  zIndex = 10,
): Element {
  return { id, type: "text", display, x, y, font, color, align, text, z_index: zIndex };
}

/** A firmware animation on the front. Loops only for a resting state; a play runs once. */
function anim(id: string, file: string, section: string, x: number, y: number, loop: boolean, zIndex: number): Element {
  return {
    id,
    type: "animation",
    display: "front",
    path: `animations/${file}.anim`,
    section,
    loop,
    x,
    y,
    align: "top_left",
    z_index: zIndex,
  } as Element;
}

/**
 * A thread's icon cell (9x10: the icon 1 px in, its glow under it). The firmware ignores a redraw that
 * only changes the section, so the section and the play are part of the id.
 */
function iconCell(prefix: string, id: string, state: MemberState, x: number, y: number, stale: boolean, play: IconPlay | undefined): Element {
  let section: string = state;
  let loop = true;
  let tag = `${prefix}_${id}_${x}_${y}`;
  if (stale) {
    section = `${state}-dim`;
  } else if (play?.kind === "in") {
    section = `${state}-in${play.k}`;
    loop = false;
    tag += `_${play.seq}`;
  } else if (play?.kind === "hit" && HAS_HIT.has(state)) {
    section = `${state}-hit`;
    loop = false;
    tag += `_${play.seq}`;
  }
  return anim(`${tag}_${section}`, "icons", section, x - 1, y, loop, 10);
}

/** A big number and its small unit: `{big: "12", unit: "min"}`. Seconds, then min, h, d. */
export function heroParts(sec: number): { big: string; unit: string } {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return { big: String(s), unit: "sec" };
  const m = Math.floor(s / 60);
  if (m < 60) return { big: String(m), unit: "min" };
  const h = Math.floor(m / 60);
  if (h < 48) return { big: String(h), unit: "h" };
  return { big: String(Math.min(999, Math.floor(h / 24))), unit: "d" };
}

/** No data: a grey "--" where the number goes, and one or two grey words (DESIGN.md). */
function noData(words: string): Element[] {
  const dashW = measureTextWidth("--", "extra_large");
  return [
    textEl("front", "f_nd_big", "--", VALUE_X, BIG_Y, "extra_large", GREY),
    textEl("front", "f_nd_word", words, VALUE_X + dashW + UNIT_GAP, UNIT_Y, "small", GREY),
  ];
}

function backTitle(title: string, right: string | null): Element[] {
  const els: Element[] = [];
  const rightW = right ? measureTextWidth(right, "small") + 6 : 0;
  els.push(textEl("back", "b_hdr", truncateWidth(title, "small", BACK_CONTENT_W - rightW), BACK_LEFT_X, 2, "small", GREY));
  if (right) els.push(textEl("back", "b_age", right, BACK_MAX_X, 2, "small", GREY, "top_right"));
  els.push(solidRect("back", "b_div", BACK_LEFT_X, 9, BACK_CONTENT_W, 1, DIVIDER));
  return els;
}

function backFooter(text: string): Element {
  return textEl("back", "b_foot", text, BACK_LEFT_X, 69, "small", GREY);
}

function buildLoading(): Element[] {
  return [...noData("Loading"), ...backTitle("T3 MONITOR", null), textEl("back", "b_load", "Reading the feed...", BACK_LEFT_X, 14, "small", GREY)];
}

function buildNotSetup(): Element[] {
  const els: Element[] = [...noData("No feed"), ...backTitle("NOT SET UP", null)];
  for (let i = 0; i < SETUP_STEPS.length; i++) {
    els.push(textEl("back", `b_s${i}`, SETUP_STEPS[i], BACK_LEFT_X, 16 + i * 14, "small", WHITE));
  }
  return els;
}

/** The back while a thread has just finished or needs you. The front keeps the row and its wave. */
function flashBack(flash: OneShot): Element[] {
  const title = flash.kind === "approval" ? "APPROVAL" : flash.kind === "question" ? "QUESTION" : "FINISHED";
  const line = flash.kind === "approval" ? "Needs your approval" : flash.kind === "question" ? "Asked you a question" : "Just finished";
  return [
    ...backTitle(title, null),
    textEl("back", "b_fl_name", truncateWidth(flash.name, "large", BACK_CONTENT_W), BACK_LEFT_X, 14, "large", WHITE),
    textEl("back", "b_fl_line", line, BACK_LEFT_X, 32, "small", WHITE),
  ];
}

function buildThreadView(
  feed: TeamFeed,
  member: TeamMember,
  effectiveNowSec: number,
  updateAgeSec: number,
  isStale: boolean,
  isWatched: boolean,
  step: ThreadStep,
  plays: ReadonlyMap<string, IconPlay>,
): Element[] {
  const sinceSec = Math.max(0, effectiveNowSec - member.since);
  const hero = heroParts(sinceSec);
  const bigW = measureTextWidth(hero.big, "extra_large");
  const unitX = VALUE_X + bigW + UNIT_GAP;
  const nameX = unitX + measureTextWidth(hero.unit, "small") + 3;
  const index = feed.people.findIndex((p) => p.id === member.id);
  const color = isStale ? GREY : WHITE;

  const els: Element[] = [
    iconCell("pv", member.id, member.state, 1, HERO_ICON_Y, isStale, plays.get(member.id)),
    textEl("front", "f_big", hero.big, VALUE_X, BIG_Y, "extra_large", color),
    textEl("front", "f_unit", hero.unit, unitX, UNIT_Y, "small", color),
    // The name beside the number, white (DESIGN.md rule 4): the initials fit, the full name is on the back.
    textEl("front", "f_name", truncateWidth(member.initials, "normal", Math.max(0, 71 - nameX)), 71, 4, "normal", WHITE, "top_right"),
  ];

  // The light under the control you use next (DESIGN.md rule 2).
  if (step === "choose") {
    els.push(anim("f_glow_wheel", "glow", "wheel", 0, 0, true, 15));
    const spark = ((index % SPARK_STEPS) + SPARK_STEPS) % SPARK_STEPS;
    els.push(solidRect("front", `f_spark`, 56 + 2 * spark, 0, 2, 1, SPARK_COLOR, 16));
  } else {
    els.push(anim("f_glow_start", "glow", "start", 0, 0, true, 15));
  }

  els.push(
    ...backTitle(`${index + 1} OF ${feed.people.length}`, formatHeaderAge(updateAgeSec, isStale)),
    textEl("back", "b_pv_name", truncateWidth(member.name, "large", BACK_CONTENT_W), BACK_LEFT_X, 14, "large", WHITE),
    textEl(
      "back",
      "b_pv_state",
      truncateWidth(`${STATE_WORD[member.state]} for ${formatLongDuration(sinceSec)}`, "small", BACK_CONTENT_W),
      BACK_LEFT_X,
      32,
      "small",
      WHITE,
    ),
    textEl("back", "b_pv_watch", isWatched ? "Watching until done" : "Not watched", BACK_LEFT_X, 44, "small", isWatched ? WHITE : GREY),
    backFooter(step === "choose" ? "TURN: NEXT   BACK: ALL" : isWatched ? "START: STOP WATCHING" : "START: WATCH UNTIL DONE"),
  );
  return els;
}

function buildRow(input: ScreenInput, feed: TeamFeed, effectiveNowSec: number, updateAgeSec: number, isStale: boolean): Element[] {
  const els: Element[] = [];
  const n = feed.people.length;

  for (const l of input.leaving) {
    els.push(anim(`out_${l.id}_${l.seq}`, "icons", `${l.state}-out`, l.x - 1, ROW_Y, false, 9));
  }
  if (input.burst) {
    els.push(anim(`burst_${input.burst.seq}`, "burst", `g${input.burst.cx}`, 0, 0, false, 5));
  }

  if (input.flash === null) {
    els.push(...backTitle("T3 MONITOR", formatHeaderAge(updateAgeSec, isStale)));
  } else {
    els.push(...flashBack(input.flash));
  }

  if (n === 0) {
    els.push(...noData("No threads"));
    if (input.flash === null) els.push(textEl("back", "b_empty", "No open threads", BACK_LEFT_X, 14, "small", GREY));
    return els;
  }

  for (let i = 0; i < n; i++) {
    const p = feed.people[i];
    const x = iconX(n, i);
    els.push(iconCell("ic", p.id, p.state, x, ROW_Y, isStale, input.plays.get(p.id)));
    if (input.watchedId !== null && p.id === input.watchedId) {
      els.push(solidRect("front", "f_watch", x + 2, 1, 3, 1, WHITE, 15));
    }
    if (input.flash !== null) continue;
    const rowY = 12 + i * 7;
    const sinceSec = Math.max(0, effectiveNowSec - p.since);
    const c = isStale ? GREY : WHITE;
    els.push(
      textEl("back", `b_r${i}_n`, truncateWidth(p.name, "small", 88), BACK_LEFT_X, rowY, "small", c),
      textEl("back", `b_r${i}_s`, ROW_WORD[p.state], 96, rowY, "small", c),
      textEl("back", `b_r${i}_t`, formatShortDuration(sinceSec), BACK_MAX_X, rowY, "small", GREY, "top_right"),
    );
  }
  if (input.flash === null && n <= 7) els.push(backFooter("TURN: PICK A THREAD"));
  return els;
}

export function buildElements(input: ScreenInput): Element[] {
  if (input.loading) return buildLoading();
  if (input.feed === null || input.updatedFirstReadAtMs === null) return buildNotSetup();

  const timing = computeTiming(input.feed, input.updatedFirstReadAtMs, input.nowMs, input.settings.staleMinutes);

  if (input.view === "thread" && input.selectedId !== null) {
    const selected = input.feed.people.find((p) => p.id === input.selectedId);
    if (selected) {
      return buildThreadView(
        input.feed,
        selected,
        timing.effectiveNowSec,
        timing.updateAgeSec,
        timing.isStale,
        input.watchedId === selected.id,
        input.step,
        input.plays,
      );
    }
  }
  return buildRow(input, input.feed, timing.effectiveNowSec, timing.updateAgeSec, timing.isStale);
}

/** The wave's section for the icon of thread i of n. */
export const burstFor = (n: number, i: number): number => burstCentre(iconX(n, i));

/**
 * emmy, the mascot: a small pixel em square with a face that sleeps in the bottom right corner.
 * A click wakes it up: it stretches, reads a book for a few seconds and falls asleep again.
 * A right click opens a menu that can turn it off. It is white on dark themes and black on light themes.
 */
import { openMenu } from "./menu";

/** What the mascot is doing. */
export type MascotState = "sleep" | "wake" | "read";

/** The sprite is a square grid of this many pixels. */
export const MASCOT_GRID = 20;

/** One pixel of the sprite. `ink` pixels use the mascot color, the others the page background. */
export interface MascotPixel {
  x: number;
  y: number;
  ink: boolean;
}

/** The number of frames of each state. */
export const MASCOT_FRAMES: Record<MascotState, number> = { sleep: 2, wake: 3, read: 4 };

/** The frames that play after a click, with their duration in milliseconds. Then the mascot sleeps again. */
export const WAKE_SEQUENCE: [MascotState, number, number][] = [
  ["wake", 0, 450],
  ["wake", 1, 750],
  ["wake", 2, 600],
  ["read", 0, 700],
  ["read", 1, 700],
  ["read", 2, 700],
  ["read", 3, 450],
  ["read", 0, 700],
  ["read", 1, 700],
  ["read", 2, 700],
  ["read", 3, 450],
  ["read", 0, 900],
  ["wake", 0, 700],
];

/** How long each of the two sleeping frames shows, in milliseconds. */
const SLEEP_FRAME_MS = 900;

const Z_SMALL = ["111", "001", "010", "111"];
const Z_LARGE = ["1111", "0010", "0100", "1111"];
const EXCLAMATION = ["1", "1", "1", "0", "1"];

/** Returns the pixels of one frame. Later pixels at the same place replace earlier ones. */
export function mascotPixels(state: MascotState, frame: number): MascotPixel[] {
  const px = new Map<string, MascotPixel>();
  const set = (x: number, y: number, ink = true) => {
    if (x >= 0 && y >= 0 && x < MASCOT_GRID && y < MASCOT_GRID) px.set(`${x},${y}`, { x, y, ink });
  };
  const rect = (x: number, y: number, w: number, h: number, ink = true) => {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) set(x + i, y + j, ink);
  };
  const pattern = (x: number, y: number, rows: string[]) =>
    rows.forEach((row, j) => [...row].forEach((c, i) => c === "1" && set(x + i, y + j)));
  /** Closed eyes as small arcs. `up` arcs look happy, the others sleepy. */
  const arcs = (y: number, up: boolean) =>
    [6, 7, 8].forEach((x, i) => {
      const dy = (i === 1) === up ? 0 : 1;
      set(x, y + dy);
      set(x + 5, y + dy);
    });

  const sleeping = state === "sleep";
  const stretching = state === "wake" && frame === 1;
  // Asleep it sits, and breathes by sinking one pixel on every second frame.
  const height = sleeping && frame % 2 === 1 ? 9 : 10;
  const top = sleeping ? 16 - height : stretching ? 3 : 4;
  const eyes = top + 3;

  // Feet when sitting, legs when standing.
  if (sleeping) {
    rect(5, 16, 3, 1);
    rect(12, 16, 3, 1);
  } else {
    const leg = stretching ? 3 : 2;
    rect(7, top + 10, 1, leg);
    rect(12, top + 10, 1, leg);
    rect(6, 16, 2, 1);
    rect(12, 16, 2, 1);
  }

  // The body: the outline of an em square with soft corners.
  rect(6, top, 8, 1);
  rect(6, top + height - 1, 8, 1);
  rect(5, top + 1, 1, height - 2);
  rect(14, top + 1, 1, height - 2);

  if (sleeping) {
    arcs(eyes + 1, false);
    rect(9, eyes + 4, 2, 1);
    pattern(16, frame % 2 === 1 ? 6 : 7, Z_LARGE);
    if (frame % 2 === 1) pattern(17, 1, Z_SMALL);
  }

  if (state === "wake") {
    if (frame === 0) {
      // One eye opens.
      [6, 7, 8].forEach((x, i) => set(x, eyes + (i === 1 ? 1 : 2)));
      rect(11, eyes, 2, 2);
      rect(9, eyes + 4, 2, 1);
    } else if (frame === 1) {
      // A happy stretch with both arms up.
      arcs(eyes, true);
      set(8, eyes + 3);
      rect(9, eyes + 4, 2, 1);
      set(11, eyes + 3);
      for (const [x, dy] of [[4, 4], [3, 3], [2, 2], [2, 1], [15, 4], [16, 3], [17, 2], [17, 1]]) set(x, top + dy);
    } else {
      // Awake and smiling.
      rect(7, eyes, 2, 2);
      rect(11, eyes, 2, 2);
      set(8, eyes + 4);
      rect(9, eyes + 5, 2, 1);
      set(11, eyes + 4);
      pattern(16, 1, EXCLAMATION);
    }
    if (frame !== 1) {
      rect(4, top + 5, 1, 3);
      rect(15, top + 5, 1, 3);
    }
  }

  if (state === "read") {
    // The eyes move along the lines and peek over the book.
    const look = [-1, 0, 1, 0][frame % 4];
    rect(7 + look, eyes + 1, 2, 2);
    rect(11 + look, eyes + 1, 2, 2);
    // The back of an open book, held in both hands. On the last frame the right half lifts to turn the page.
    const book = top + 7;
    const turn = frame % 4 === 3 ? 1 : 0;
    rect(3, book - 1, 14, 6, false);
    rect(4, book + 1, 5, 3);
    rect(5, book, 4, 1);
    rect(11, book + 1 - turn, 5, 3);
    rect(11, book - turn, 4, 1);
    rect(9, book + 1, 2, 4);
    set(6, book + 2, false);
    set(7, book + 2, false);
    set(13, book + 2 - turn, false);
    rect(2, book, 1, 2);
    rect(17, book, 1, 2);
  }

  return [...px.values()];
}

/** Returns one frame as SVG markup. The pixels use the CSS variables --emmy-ink and --emmy-bg. */
export function mascotSvg(state: MascotState, frame: number): string {
  const rects = mascotPixels(state, frame)
    .map((p) => `<rect x="${p.x}" y="${p.y}" width="1" height="1" fill="var(${p.ink ? "--emmy-ink" : "--emmy-bg"})"/>`)
    .join("");
  return `<svg viewBox="0 0 ${MASCOT_GRID} ${MASCOT_GRID}" width="40" height="40" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

let el: HTMLButtonElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows or hides the mascot. `onDeactivate` runs when the user turns it off from its menu. */
export function setMascot(enabled: boolean, onDeactivate: () => void): void {
  document.body.classList.toggle("emmy-mascot-on", enabled);
  if (!enabled) {
    clearTimeout(timer);
    el?.remove();
    el = undefined;
    return;
  }
  if (el) return;

  const button = document.createElement("button");
  button.className = "emmy-mascot";
  button.title = "emmy";
  button.setAttribute("aria-label", "emmy. Click to wake it up.");
  document.body.append(button);
  el = button;

  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let sleepFrame = 0;
  let step = -1;
  const show = (state: MascotState, frame: number) => {
    button.innerHTML = mascotSvg(state, frame);
  };
  const run = () => {
    clearTimeout(timer);
    if (el !== button) return;
    if (step >= 0 && step < WAKE_SEQUENCE.length) {
      const [state, frame, ms] = WAKE_SEQUENCE[step++];
      show(state, frame);
      timer = setTimeout(run, ms);
      return;
    }
    step = -1;
    sleepFrame = still ? 0 : sleepFrame ^ 1;
    show("sleep", sleepFrame);
    if (!still) timer = setTimeout(run, SLEEP_FRAME_MS);
  };
  const wake = () => {
    if (step >= 0) return;
    step = 0;
    run();
  };

  button.addEventListener("click", wake);
  button.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    openMenu(new DOMRect(e.clientX, e.clientY, 0, 0), [
      { label: "Wake up", onSelect: wake },
      "separator",
      { label: "Deactivate emmy", onSelect: onDeactivate },
    ]);
  });
  run();
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { MASCOT_FRAMES, MASCOT_GRID, WAKE_SEQUENCE, mascotPixels, mascotSvg, type MascotState } from "../src/editor/mascot";

const frames = (Object.keys(MASCOT_FRAMES) as MascotState[]).flatMap((state) =>
  Array.from({ length: MASCOT_FRAMES[state] }, (_, frame) => [state, frame] as const),
);
const key = (state: MascotState, frame: number) =>
  mascotPixels(state, frame)
    .map((p) => `${p.x},${p.y},${p.ink}`)
    .sort()
    .join(" ");

test("every frame stays inside the grid and has no pixel twice", () => {
  for (const [state, frame] of frames) {
    const pixels = mascotPixels(state, frame);
    assert.ok(pixels.length > 40, `${state} ${frame} has pixels`);
    for (const p of pixels) assert.ok(p.x >= 0 && p.y >= 0 && p.x < MASCOT_GRID && p.y < MASCOT_GRID);
    assert.equal(new Set(pixels.map((p) => `${p.x},${p.y}`)).size, pixels.length);
  }
});

test("all frames look different, so every step of the animation moves", () => {
  const all = frames.map(([state, frame]) => key(state, frame));
  assert.equal(new Set(all).size, all.length);
});

test("the mascot stands on the same floor line in every frame", () => {
  for (const [state, frame] of frames) {
    const bottom = Math.max(...mascotPixels(state, frame).map((p) => p.y));
    assert.equal(bottom, 16, `${state} ${frame}`);
  }
});

test("only the book uses background pixels", () => {
  for (const [state, frame] of frames) {
    const cut = mascotPixels(state, frame).some((p) => !p.ink);
    assert.equal(cut, state === "read", `${state} ${frame}`);
  }
});

test("the wake sequence uses existing frames and ends after a few seconds", () => {
  for (const [state, frame] of WAKE_SEQUENCE) assert.ok(frame < MASCOT_FRAMES[state]);
  const ms = WAKE_SEQUENCE.reduce((sum, [, , d]) => sum + d, 0);
  assert.ok(ms >= 5000 && ms <= 12000, `${ms} ms`);
  assert.equal(WAKE_SEQUENCE[0][0], "wake");
  assert.ok(WAKE_SEQUENCE.some(([state]) => state === "read"));
});

test("mascotSvg draws with the theme colors", () => {
  const svg = mascotSvg("read", 0);
  assert.match(svg, /^<svg viewBox="0 0 20 20"/);
  assert.match(svg, /var\(--emmy-ink\)/);
  assert.match(svg, /var\(--emmy-bg\)/);
});

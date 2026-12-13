import { test } from "node:test";
import assert from "node:assert/strict";
import { labelPosition, splitLabel } from "../src/editor/tooltip";

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

test("splitLabel separates the key from the text", () => {
  assert.deepEqual(splitLabel("Close (Esc)"), { text: "Close", key: "Esc" });
  assert.deepEqual(splitLabel("Full screen"), { text: "Full screen", key: null });
});

test("labelPosition centers the label below the control", () => {
  assert.deepEqual(labelPosition(rect(100, 50, 20, 20), { width: 60, height: 20 }, { width: 800, height: 600 }), { left: 80, top: 76 });
});

test("labelPosition keeps the label inside the window", () => {
  assert.equal(labelPosition(rect(780, 50, 20, 20), { width: 60, height: 20 }, { width: 800, height: 600 }).left, 736);
  assert.equal(labelPosition(rect(100, 570, 20, 20), { width: 60, height: 20 }, { width: 800, height: 600 }).top, 544);
});

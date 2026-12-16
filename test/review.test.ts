import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptHunk, blocks, compare, rejectHunk, wordDiff } from "../src/review";

const OLD = `# Plan

The editor ships on Friday.

- Fix the handle
- Write notes

The mascot is off.

Undo works.
`;

const NEW = `# Plan

The editor ships on Monday with the find bar.

- Fix the handle
- Write notes for the marketplace
- Test in Cursor

Undo works.

Known issue: diagrams flash.
`;

test("blocks lists the text blocks of a document with their source ranges", () => {
  const list = blocks(OLD);
  assert.deepEqual(
    list.map((b) => [b.key, b.text]),
    [
      ["heading1", "Plan"],
      ["paragraph", "The editor ships on Friday."],
      ["paragraph", "Fix the handle"],
      ["paragraph", "Write notes"],
      ["paragraph", "The mascot is off."],
      ["paragraph", "Undo works."],
    ],
  );
  assert.equal(OLD.slice(list[0].start, list[0].end), "# Plan");
});

test("compare finds one hunk for each changed, added and removed block", () => {
  const review = compare(OLD, NEW);
  assert.deepEqual(
    review.hunks.map((h) => h.kind),
    ["mod", "mod", "del", "add", "add"],
  );
});

test("accepting every hunk turns the baseline into the current text", () => {
  let baseline = OLD;
  for (;;) {
    const review = compare(baseline, NEW);
    if (!review.hunks.length) break;
    baseline = acceptHunk(review, review.hunks[0], baseline, NEW);
  }
  assert.equal(baseline, NEW);
});

test("rejecting every hunk turns the current text into the baseline", () => {
  let current = NEW;
  for (;;) {
    const review = compare(OLD, current);
    if (!review.hunks.length) break;
    current = rejectHunk(review, review.hunks[review.hunks.length - 1], OLD, current);
  }
  assert.equal(current, OLD);
});

test("hunks can be decided in any order and leave the others alone", () => {
  const review = compare(OLD, NEW);
  const removed = review.hunks.find((h) => h.kind === "del")!;
  const current = rejectHunk(review, removed, OLD, NEW);
  assert.match(current, /The mascot is off\./);
  const next = compare(OLD, current);
  assert.equal(next.hunks.length, review.hunks.length - 1);
});

test("wordDiff marks the changed words and keeps the rest", () => {
  assert.deepEqual(wordDiff("ships on Friday.", "ships on Monday."), [
    { type: "eq", text: "ships on " },
    { type: "del", text: "Friday" },
    { type: "ins", text: "Monday" },
    { type: "eq", text: "." },
  ]);
  const pieces = wordDiff("test on macOS only, then send", "test on macOS and Windows, then publish");
  assert.equal(pieces.filter((p) => p.type !== "del").map((p) => p.text).join(""), "test on macOS and Windows, then publish");
  assert.equal(pieces.filter((p) => p.type !== "ins").map((p) => p.text).join(""), "test on macOS only, then send");
});

const LONG_OLD = `# Plan

Keep this.

First removed.

Second removed.

- Third removed
- Fourth removed

Keep this too.
`;
const LONG_NEW = `# Plan

Keep this.

Keep this too.
`;

test("consecutive removed blocks are one hunk that can be accepted or rejected", () => {
  const review = compare(LONG_OLD, LONG_NEW);
  assert.deepEqual(review.hunks.map((h) => h.kind), ["del"]);
  assert.equal(acceptHunk(review, review.hunks[0], LONG_OLD, LONG_NEW), LONG_NEW);
  assert.equal(rejectHunk(review, review.hunks[0], LONG_OLD, LONG_NEW), LONG_OLD);
});

test("removed blocks at the start of the document are one hunk", () => {
  const old = "One.\n\nTwo.\n\nKeep.\n";
  const review = compare(old, "Keep.\n");
  assert.equal(review.hunks.length, 1);
  assert.equal(acceptHunk(review, review.hunks[0], old, "Keep.\n"), "Keep.\n");
  assert.equal(rejectHunk(review, review.hunks[0], old, "Keep.\n"), old);
});

test("blocks gives the first block of a list item its label", () => {
  const list = blocks("- One\n- Two\n\n3. Three\n\n- [x] Done\n");
  assert.deepEqual(list.map((b) => b.marker), ["•", "•", "3.", "☑"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema } from "@milkdown/kit/prose/model";
import { findMatches, firstMatchFrom } from "../src/editor/find";

const schema = new Schema({
  nodes: { doc: { content: "block+" }, paragraph: { group: "block", content: "text*" }, text: {} },
  marks: { strong: {} },
});

test("findMatches finds every match without regard to case, also across marks", () => {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("Sub "), schema.text("one", [schema.mark("strong")]), schema.text(" sub")]),
    schema.node("paragraph", null, [schema.text("nothing")]),
  ]);
  const matches = findMatches(doc, "SUB ONE");
  assert.equal(matches.length, 1);
  assert.equal(doc.textBetween(matches[0].from, matches[0].to), "Sub one");
  assert.equal(findMatches(doc, "sub").length, 2);
  assert.deepEqual(findMatches(doc, ""), []);
});

test("firstMatchFrom picks the first match after the cursor and wraps to the start", () => {
  const matches = [
    { from: 2, to: 4 },
    { from: 10, to: 12 },
  ];
  assert.equal(firstMatchFrom(matches, 5), 1);
  assert.equal(firstMatchFrom(matches, 20), 0);
  assert.equal(firstMatchFrom([], 0), -1);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { textOfBlock } from "../src/editor/block-handle";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    code_block: { group: "block", content: "text*", code: true },
    text: {},
  },
});

const doc = schema.node("doc", null, [
  schema.node("paragraph", null, [schema.text("Hello")]),
  schema.node("paragraph"),
  schema.node("code_block", null, [schema.text("x = 1")]),
]);

test("textOfBlock selects all the text of a paragraph", () => {
  const selection = textOfBlock(NodeSelection.create(doc, 0));
  assert.ok(selection instanceof TextSelection);
  assert.equal(doc.textBetween(selection.from, selection.to), "Hello");
});

test("textOfBlock returns null for an empty paragraph", () => {
  assert.equal(textOfBlock(NodeSelection.create(doc, 7)), null);
});

test("textOfBlock keeps the block selection for a code block", () => {
  assert.equal(textOfBlock(NodeSelection.create(doc, 9)), null);
});

test("textOfBlock ignores a text selection", () => {
  assert.equal(textOfBlock(TextSelection.create(doc, 1, 3)), null);
});

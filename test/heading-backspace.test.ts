import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { headingBackspace } from "../src/editor/heading-backspace";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: { group: "block", content: "text*", attrs: { level: { default: 2 } } },
    hr: { group: "block" },
    text: {},
  },
});

/** Builds a document from short codes: "h:A" is a heading, "p:x" a paragraph, "p" an empty paragraph, "hr" a divider. */
function doc(...blocks: string[]): ProseNode {
  return schema.node(
    "doc",
    null,
    blocks.map((b) => {
      const [kind, text] = b.split(":");
      if (kind === "hr") return schema.node("hr");
      const content = text ? [schema.text(text)] : [];
      return schema.node(kind === "h" ? "heading" : "paragraph", null, content);
    }),
  );
}

/** Returns a state with the cursor at the start of the top-level block at `index`. */
function stateAt(d: ProseNode, index: number): EditorState {
  let pos = 1;
  for (let i = 0; i < index; i++) pos += d.child(i).nodeSize;
  return EditorState.create({ doc: d, selection: TextSelection.create(d, pos) });
}

/** Returns the type and text of each top-level block. */
const shape = (d: ProseNode): string =>
  Array.from({ length: d.childCount }, (_, i) => `${d.child(i).type.name[0]}:${d.child(i).textContent}`).join(",");

test("Backspace at a heading start removes the empty paragraph above and keeps the heading", () => {
  const result = headingBackspace(stateAt(doc("p:x", "p", "h:Related"), 2));
  assert.ok(result && result !== "keep");
  assert.equal(shape(result.doc), "p:x,h:Related");
});

test("Backspace at a heading start after text keeps everything", () => {
  assert.equal(headingBackspace(stateAt(doc("p:x", "h:Related"), 1)), "keep");
  assert.equal(headingBackspace(stateAt(doc("h:Top", "p:x"), 0)), "keep");
});

test("Backspace in an empty heading turns it into a paragraph", () => {
  const result = headingBackspace(stateAt(doc("p:x", "h"), 1));
  assert.ok(result && result !== "keep");
  assert.equal(shape(result.doc), "p:x,p:");
});

test("Backspace outside the start of a heading uses the default behavior", () => {
  assert.equal(headingBackspace(stateAt(doc("p", "p:x"), 1)), null);
});

test("Backspace at a heading start removes the divider above and keeps the heading", () => {
  const result = headingBackspace(stateAt(doc("p:x", "hr", "h:Scope"), 2));
  assert.ok(result && result !== "keep");
  assert.equal(shape(result.doc), "p:x,h:Scope");
});

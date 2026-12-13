import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { moveRange, sectionEnd } from "../src/editor/section-drag";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: { group: "block", content: "text*", attrs: { level: { default: 1 } } },
    text: {},
  },
});

/** Builds a document from short codes: "h2:A" is a level 2 heading, "p:x" is a paragraph. */
function doc(...blocks: string[]): ProseNode {
  return schema.node(
    "doc",
    null,
    blocks.map((b) => {
      const [kind, text] = b.split(":");
      const content = text ? [schema.text(text)] : [];
      return kind === "p" ? schema.node("paragraph", null, content) : schema.node("heading", { level: Number(kind[1]) }, content);
    }),
  );
}

/** Returns the text of each top-level block, joined with commas. */
const order = (d: ProseNode): string => Array.from({ length: d.childCount }, (_, i) => d.child(i).textContent).join(",");

/** Returns the position before the top-level block at `index`. */
function posOf(d: ProseNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += d.child(i).nodeSize;
  return pos;
}

test("sectionEnd includes subsections and stops at the next heading of the same level", () => {
  const d = doc("h2:A", "p:a", "h2:B", "p:b", "h3:Bs", "p:bs", "h2:C", "p:c");
  assert.equal(sectionEnd(d, posOf(d, 2)), posOf(d, 6));
});

test("sectionEnd runs to the document end but leaves an empty last paragraph", () => {
  const d = doc("h2:A", "p:a", "h2:C", "p:c", "p");
  assert.equal(sectionEnd(d, posOf(d, 2)), posOf(d, 4));
});

test("moveRange moves a section down and up", () => {
  const d = doc("h2:A", "p:a", "h2:B", "p:b", "h3:Bs", "h2:C", "p:c");
  const down = moveRange(EditorState.create({ doc: d }).tr, posOf(d, 2), posOf(d, 5), d.content.size);
  assert.equal(order(down!.doc), "A,a,C,c,B,b,Bs");
  const up = moveRange(EditorState.create({ doc: d }).tr, posOf(d, 5), d.content.size, 0);
  assert.equal(order(up!.doc), "C,c,A,a,B,b,Bs");
});

test("moveRange does nothing when the target lies inside the section", () => {
  const d = doc("h2:A", "p:a", "h2:B", "p:b");
  assert.equal(moveRange(EditorState.create({ doc: d }).tr, posOf(d, 2), d.content.size, posOf(d, 3)), null);
});

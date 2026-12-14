import { test } from "node:test";
import assert from "node:assert/strict";
import type { Heading, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { isCollapsibleHeading, readCollapsibles, sectionLayout } from "../src/collapsible";
import { collapsibleBackspace, collapsibleInput, layoutDocument, toggleCollapsible } from "../src/editor/collapsible";
import { renderStaticBody } from "../src/static-view";

const read = (md: string): Root => {
  const tree = fromMarkdown(md);
  readCollapsibles(tree);
  return tree;
};

test("readCollapsibles reads the heading marker and keeps the heading text", () => {
  const tree = read("## Title <!-- collapsible -->\n\n## Other");
  const [first, second] = tree.children as Heading[];
  assert.equal(isCollapsibleHeading(first), true);
  assert.deepEqual(first.children.map((c) => ("value" in c ? c.value : "")), ["Title"]);
  assert.equal(isCollapsibleHeading(second), false);
});

test("readCollapsibles leaves HTML details blocks as raw HTML", () => {
  const tree = read("<details>\n<summary>T</summary>\n\nbody\n\n</details>");
  assert.deepEqual(tree.children.map((c) => c.type), ["html", "paragraph", "html"]);
});

test("sectionLayout indents collapsible headings and their sections, and hides closed sections", () => {
  const h = (level: number, collapsible = false, collapsed = false) => ({ level, collapsible, collapsed });
  const p = { level: 0, collapsible: false, collapsed: false };
  const layout = sectionLayout([p, h(2, true), p, h(3, true, true), p, h(3), p, h(2), p]);
  assert.deepEqual(
    layout.map((l) => l.indent),
    [0, 1, 1, 2, 2, 1, 1, 0, 0],
  );
  assert.deepEqual(
    layout.map((l) => l.hidden),
    [false, false, false, false, true, false, false, false, false],
  );
});

test("renderStaticBody shows sections open, with the triangle and the indentation", () => {
  const html = renderStaticBody("## T <!-- collapsible -->\n\ntext");
  assert.ok(html.includes('<h2 class="emma-toggle-block"><span class="emma-toggle"'));
  assert.ok(html.includes("--emma-indent: 24px"));
  assert.ok(!html.includes("collapsible --&gt;"));
});

// ----- Editor commands -----

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: { group: "block", content: "text*", attrs: { level: { default: 1 }, collapsible: { default: false } } },
    text: {},
  },
});

const p = (text = ""): ProseNode => schema.node("paragraph", null, text ? [schema.text(text)] : []);
const h = (text: string, collapsible = false): ProseNode => schema.node("heading", { level: 2, collapsible }, [schema.text(text)]);

/** Returns a state with the cursor at `pos`, or a selection from `pos` to `to`. */
const stateAt = (doc: ProseNode, pos: number, to = pos): EditorState =>
  EditorState.create({ doc, selection: TextSelection.create(doc, pos, to) });

test("toggleCollapsible switches a heading between collapsible and normal", () => {
  const state = stateAt(schema.node("doc", null, [h("Title")]), 2);
  const on = toggleCollapsible(state)!;
  assert.equal(on.doc.firstChild!.attrs.collapsible, true);
  const off = toggleCollapsible(state.apply(on))!;
  assert.equal(off.doc.firstChild!.attrs.collapsible, false);
});

test("toggleCollapsible does nothing outside a heading", () => {
  const doc = schema.node("doc", null, [h("Title"), p("text")]);
  assert.equal(toggleCollapsible(stateAt(doc, 9, 11)), null);
});

test('"> " makes a heading collapsible, and leaves a text line to the quote rule', () => {
  const heading = schema.node("doc", null, [schema.node("heading", { level: 2 }, [schema.text(">Goals")])]);
  const tr = collapsibleInput(stateAt(heading, 2), 2, 2, " ")!;
  assert.equal(tr.doc.firstChild!.attrs.collapsible, true);
  assert.equal(tr.doc.firstChild!.textContent, "Goals");

  const line = schema.node("doc", null, [p(">Notes")]);
  assert.equal(collapsibleInput(stateAt(line, 2), 2, 2, " "), null);
});

test("Backspace at the start of a collapsible heading makes it a normal heading", () => {
  const doc = schema.node("doc", null, [h("Title", true)]);
  const tr = collapsibleBackspace(stateAt(doc, 1))!;
  assert.equal(tr.doc.firstChild!.attrs.collapsible, false);
  assert.equal(collapsibleBackspace(stateAt(doc, 3)), null);
});

test("layoutDocument hides the blocks of a closed heading section", () => {
  const doc = schema.node("doc", null, [h("A", true), p("x"), p("y"), h("B"), p("z")]);
  const layout = layoutDocument(doc, new Set([0]));
  assert.deepEqual(layout.toggles.map((t) => t.pos), [0]);
  assert.equal(layout.hidden.length, 2);
  assert.ok(layout.hidden.every((r) => r.owner === 0));
});

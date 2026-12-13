import { test } from "node:test";
import assert from "node:assert/strict";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { arrowNavKey, isMermaid, selectedDiagramCode, verticalMove } from "../src/editor/arrow-nav";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    hr: { group: "block" },
    code_block: { group: "block", content: "text*", attrs: { language: { default: "" } } },
    table: { group: "block", content: "table_header_row table_row*" },
    table_header_row: { content: "table_header+" },
    table_row: { content: "table_cell+" },
    table_header: { content: "paragraph" },
    table_cell: { content: "paragraph" },
    text: {},
  },
});

const p = (text = ""): ProseNode => schema.node("paragraph", null, text ? [schema.text(text)] : []);
const hr = (): ProseNode => schema.node("hr");
const diagram = (): ProseNode => schema.node("code_block", { language: "mermaid" }, [schema.text("graph TD")]);
const cell = (type: string, text: string): ProseNode => schema.node(type, null, [p(text)]);
const table = (): ProseNode =>
  schema.node("table", null, [
    schema.node("table_header_row", null, [cell("table_header", "a"), cell("table_header", "b")]),
    schema.node("table_row", null, [cell("table_cell", "1"), cell("table_cell", "2")]),
  ]);
const always = (): boolean => true;

/** Returns the position of the top-level block at `index`. */
const posOf = (doc: ProseNode, index: number): number => {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
};

test("isMermaid accepts only mermaid code blocks", () => {
  assert.equal(isMermaid(diagram()), true);
  assert.equal(isMermaid(schema.node("code_block", { language: "js" })), false);
});

test("ArrowDown at the end of a paragraph selects the divider below it", () => {
  const doc = schema.node("doc", null, [p("one"), hr(), p("two")]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  const tr = verticalMove(state, 1, true, always);
  assert.ok(tr?.selection instanceof NodeSelection);
  assert.equal(tr.selection.from, posOf(doc, 1));
});

test("ArrowUp selects a diagram above a paragraph", () => {
  const doc = schema.node("doc", null, [diagram(), p("two")]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, 1) + 1) });
  const tr = verticalMove(state, -1, true, always);
  assert.ok(tr?.selection instanceof NodeSelection);
  assert.equal(tr.selection.from, 0);
});

test("A cursor that is not on the edge line keeps the default behavior", () => {
  const doc = schema.node("doc", null, [p("one"), hr()]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
  assert.equal(verticalMove(state, 1, false, always), null);
});

test("ArrowDown from a paragraph enters the first row of a table", () => {
  const doc = schema.node("doc", null, [p("one"), table()]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  const tr = verticalMove(state, 1, true, always);
  assert.ok(tr?.selection instanceof TextSelection);
  assert.equal(tr.selection.$from.parent.textContent, "a");
});

test("ArrowUp from a paragraph enters the last row of a table", () => {
  const doc = schema.node("doc", null, [table(), p("two")]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, 1) + 1) });
  const tr = verticalMove(state, -1, true, always);
  assert.equal(tr?.selection.$from.parent.textContent, "1");
});

test("A cursor in the middle row of a table keeps the default behavior", () => {
  const doc = schema.node("doc", null, [p("one"), table(), p("two")]);
  // The cursor is in the header row, and ArrowDown moves to the next row of the table.
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, 1) + 4) });
  assert.equal(state.selection.$from.parent.textContent, "a");
  assert.equal(verticalMove(state, 1, true, always), null);
});

test("ArrowDown between a table and a divider adds a temporary empty line", () => {
  const doc = schema.node("doc", null, [table(), hr()]);
  const lastRow = posOf(doc, 1) - 2 - doc.child(0).lastChild!.nodeSize;
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, lastRow + 3) });
  assert.equal(state.selection.$from.parent.textContent, "1");
  const tr = verticalMove(state, 1, true, always);
  assert.ok(tr);
  assert.deepEqual(
    Array.from({ length: tr.doc.childCount }, (_, i) => tr.doc.child(i).type.name),
    ["table", "paragraph", "hr"],
  );
  assert.equal(tr.getMeta(arrowNavKey), posOf(tr.doc, 1));
  assert.equal(tr.selection.from, posOf(tr.doc, 1) + 1);
  assert.equal(tr.getMeta("addToHistory"), false);
});

test("ArrowUp from a selected divider below a diagram adds a temporary line above the divider", () => {
  const doc = schema.node("doc", null, [diagram(), hr()]);
  const state = EditorState.create({ doc, selection: NodeSelection.create(doc, posOf(doc, 1)) });
  const tr = verticalMove(state, -1, true, always);
  assert.deepEqual(
    Array.from({ length: tr!.doc.childCount }, (_, i) => tr!.doc.child(i).type.name),
    ["code_block", "paragraph", "hr"],
  );
});

test("A code block that shows its code is not selected as a whole block", () => {
  const doc = schema.node("doc", null, [p("one"), diagram()]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  assert.equal(
    verticalMove(state, 1, true, () => false),
    null,
  );
});

test("selectedDiagramCode returns the code of a selected diagram only", () => {
  const doc = schema.node("doc", null, [diagram(), p("two")]);
  assert.equal(selectedDiagramCode(EditorState.create({ doc, selection: NodeSelection.create(doc, 0) })), "graph TD");
  assert.equal(selectedDiagramCode(EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, 1) + 1) })), null);
});

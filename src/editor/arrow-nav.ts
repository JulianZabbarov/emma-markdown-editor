/**
 * Moves the cursor between blocks with ArrowUp and ArrowDown, like in Linear.
 * - A divider and a diagram are selected as a whole block.
 * - A table is entered, so the cursor moves through its cells.
 * - Between two blocks that have no text, such as a table and a divider, a temporary empty line appears.
 *   The line stays when the user types in it. It disappears when the cursor leaves it while it is empty.
 */
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

/** The direction of a vertical move: 1 is down, -1 is up. */
export type Direction = 1 | -1;

/** Tells if the code block at `pos` shows as a diagram, without its code. */
export type DiagramCheck = (node: ProseNode, pos: number) => boolean;

/** Blocks that contain no text that the cursor can move through line by line. */
const BARRIERS = new Set(["hr", "table", "code_block", "image-block"]);

/** Rows of a table. The cursor can leave a table from any cell of its first or last row. */
const ROWS = new Set(["table_row", "table_header_row"]);

/** The plugin state: the position of the temporary empty line, or null. */
type TempLine = number | null;

export const arrowNavKey = new PluginKey<TempLine>("emmaArrowNav");

/** Returns true for a mermaid code block. */
export function isMermaid(node: ProseNode): boolean {
  return node.type.name === "code_block" && String(node.attrs.language ?? "").toLowerCase() === "mermaid";
}

/** Returns true for a paragraph without content. */
function isEmptyParagraph(node: ProseNode | null | undefined): boolean {
  return !!node && node.type.name === "paragraph" && node.content.size === 0;
}

/**
 * Returns the index of the top-level block that the cursor leaves with a move in `dir`, or null.
 * A text cursor leaves its block only at the last line (down) or the first line (up) of the block.
 */
function leavingIndex(state: EditorState, dir: Direction, atLineEdge: boolean): number | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    return selection.$from.depth === 0 ? selection.$from.index(0) : null;
  }
  if (!selection.empty || !atLineEdge) return null;
  const $head = selection.$head;
  if ($head.depth < 1) return null;
  for (let depth = $head.depth - 1; depth >= 1; depth--) {
    if (ROWS.has($head.node(depth).type.name)) continue;
    const index = $head.index(depth);
    const last = $head.node(depth).childCount - 1;
    if (dir === 1 ? index !== last : index !== 0) return null;
  }
  return $head.index(0);
}

/** Returns the position of the top-level block at `index`. */
function blockPos(doc: ProseNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

/** Puts the cursor in the first row (down) or the last row (up) of the table at `pos`. */
function enterTable(tr: Transaction, pos: number, dir: Direction): Transaction | null {
  const table = tr.doc.nodeAt(pos);
  if (!table || table.childCount === 0) return null;
  const rowPos = dir === 1 ? pos + 1 : pos + table.nodeSize - 1 - table.lastChild!.nodeSize;
  const selection = Selection.findFrom(tr.doc.resolve(rowPos + 1), 1, true);
  return selection ? tr.setSelection(selection) : null;
}

/**
 * Builds the change for ArrowUp or ArrowDown, or returns null to keep the default behavior.
 * `atLineEdge` tells if a text cursor is on the last line (down) or the first line (up) of its text block.
 */
export function verticalMove(state: EditorState, dir: Direction, atLineEdge: boolean, isDiagram: DiagramCheck): Transaction | null {
  const index = leavingIndex(state, dir, atLineEdge);
  if (index === null) return null;
  const { doc } = state;
  const next = index + dir;
  if (next < 0 || next >= doc.childCount) return null;
  const current = doc.child(index);
  const target = doc.child(next);
  const targetPos = blockPos(doc, next);
  const tr = state.tr;
  if (BARRIERS.has(current.type.name) && BARRIERS.has(target.type.name)) {
    const paragraph = state.schema.nodes.paragraph;
    if (!paragraph) return null;
    const at = dir === 1 ? targetPos : targetPos + target.nodeSize;
    tr.insert(at, paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, at + 1));
    return tr.setMeta(arrowNavKey, at).setMeta("addToHistory", false).scrollIntoView();
  }
  if (target.type.name === "hr" || (target.type.name === "code_block" && isDiagram(target, targetPos))) {
    return tr.setSelection(NodeSelection.create(doc, targetPos)).scrollIntoView();
  }
  if (target.type.name === "table") return enterTable(tr, targetPos, dir)?.scrollIntoView() ?? null;
  return null;
}

/** Returns the code of the selected mermaid diagram, or null when no diagram is selected as a whole block. */
export function selectedDiagramCode(state: EditorState): string | null {
  const { selection } = state;
  return selection instanceof NodeSelection && isMermaid(selection.node) ? selection.node.textContent : null;
}

/** Returns the change that removes the temporary line when the cursor has left it, or null. */
export function removeTempLine(state: EditorState): Transaction | null {
  const pos = arrowNavKey.getState(state);
  if (pos === null || pos === undefined) return null;
  const node = state.doc.nodeAt(pos);
  if (!isEmptyParagraph(node)) return state.tr.setMeta(arrowNavKey, null);
  const { from, to } = state.selection;
  if (from === pos + 1 && to === pos + 1) return null;
  return state.tr
    .delete(pos, pos + node!.nodeSize)
    .setMeta(arrowNavKey, null)
    .setMeta("addToHistory", false);
}

/** Tells if the code block at `pos` shows its diagram and hides its code. */
function showsDiagram(view: EditorView): DiagramCheck {
  return (node, pos) => {
    if (!isMermaid(node)) return false;
    const dom = view.nodeDOM(pos);
    return !(dom instanceof HTMLElement && dom.querySelector(".codemirror-host:not(.hidden)"));
  };
}

/** The plugin for ArrowUp and ArrowDown between blocks. */
export const arrowNav = $prose(
  () =>
    new Plugin<TempLine>({
      key: arrowNavKey,
      state: {
        init: () => null,
        apply(tr, value) {
          const meta = tr.getMeta(arrowNavKey) as TempLine | undefined;
          if (meta !== undefined) return meta;
          if (value === null) return null;
          const result = tr.mapping.mapResult(value);
          if (result.deleted) return null;
          // Text in the temporary line makes the line permanent.
          return isEmptyParagraph(tr.doc.nodeAt(result.pos)) ? result.pos : null;
        },
      },
      appendTransaction: (_trs, _old, state) => removeTempLine(state),
      props: {
        // The table plugin moves the cursor out of a table and skips a diagram. This handler runs before it.
        handleDOMEvents: { keydown: (view, event) => handleArrow(view, event) },
      },
    }),
);

/** Handles ArrowUp and ArrowDown. Returns true when the key moved the cursor. */
function handleArrow(view: EditorView, event: KeyboardEvent): boolean {
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return false;
  const dir: Direction = event.key === "ArrowDown" ? 1 : -1;
  const atLineEdge = view.endOfTextblock(dir === 1 ? "down" : "up");
  const tr = verticalMove(view.state, dir, atLineEdge, showsDiagram(view));
  if (!tr) return false;
  event.preventDefault();
  view.dispatch(tr);
  // A selected code block moves the focus into its hidden code editor. The keys must stay in the document.
  if (tr.selection instanceof NodeSelection) view.focus();
  return true;
}

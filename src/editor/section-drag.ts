/**
 * Dragging a heading with the block handle moves its whole section: the heading and
 * every block below it until the next heading of the same or a higher level.
 * A heading or a divider can only be dropped between top-level blocks. While it is dragged,
 * a line shows the gap where it lands. Over its own place the line is hidden, because a drop there changes nothing.
 */
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, Plugin, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

/** Returns the heading level of a node, or 0 if the node is not a heading. */
function headingLevel(node: ProseNode): number {
  return node.type.name === "heading" ? Number(node.attrs.level) || 1 : 0;
}

/**
 * Returns the end position of the section that starts with the top-level heading at `from`.
 * The section ends before the next heading of the same or a higher level, or at the document end.
 * An empty last paragraph of the document is not part of the section.
 */
export function sectionEnd(doc: ProseNode, from: number): number {
  const heading = doc.nodeAt(from);
  const level = heading ? headingLevel(heading) : 0;
  let pos = from + (heading ? heading.nodeSize : 0);
  if (!level) return pos;
  const start = doc.resolve(from).index(0) + 1;
  for (let i = start; i < doc.childCount; i++) {
    const child = doc.child(i);
    const childLevel = headingLevel(child);
    if (childLevel && childLevel <= level) break;
    // The empty paragraph at the end of the document stays in place.
    if (i === doc.childCount - 1 && child.type.name === "paragraph" && child.content.size === 0) break;
    pos += child.nodeSize;
  }
  return pos;
}

/**
 * Moves the top-level range `from`–`to` to the top-level position `target`.
 * Returns the transaction, or null if the target lies inside the range.
 */
export function moveRange(tr: Transaction, from: number, to: number, target: number): Transaction | null {
  if (target >= from && target <= to) return null;
  const content = tr.doc.slice(from, to).content;
  if (target > to) {
    tr.insert(target, content);
    tr.delete(from, to);
  } else {
    tr.delete(from, to);
    tr.insert(target, content);
  }
  return tr;
}

/** Returns true when the top-level block at `pos` is hidden in a closed section. */
function isHidden(view: EditorView, pos: number): boolean {
  const dom = view.nodeDOM(pos);
  return dom instanceof HTMLElement && dom.classList.contains("emma-hidden");
}

/**
 * Returns the top-level position between blocks that is nearest to the pointer.
 * A position in front of hidden blocks moves past them, so a dropped block never lands in a closed section.
 */
function topLevelDropPos(view: EditorView, event: DragEvent): number | null {
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return null;
  const { doc } = view.state;
  const $pos = doc.resolve(found.pos);
  let target = $pos.depth === 0 ? found.pos : $pos.before(1);
  if ($pos.depth > 0) {
    const dom = view.nodeDOM(target);
    if (dom instanceof HTMLElement) {
      const rect = dom.getBoundingClientRect();
      if (event.clientY >= rect.top + rect.height / 2) target = $pos.after(1);
    }
  }
  while (target < doc.content.size && isHidden(view, target)) target += doc.nodeAt(target)!.nodeSize;
  return target;
}

/** Returns the dragged top-level heading or divider as its range, or null for any other drag. */
function draggedBlock(view: EditorView): { from: number; to: number } | null {
  const dragging = view.dragging as { move?: boolean; node?: NodeSelection } | null;
  const selection = dragging?.node;
  if (!dragging?.move || !(selection instanceof NodeSelection) || selection.$from.depth !== 0) return null;
  if (!headingLevel(selection.node) && selection.node.type.name !== "hr") return null;
  return { from: selection.from, to: sectionEnd(view.state.doc, selection.from) };
}

/** The line that shows where a dragged heading or divider lands. */
let dropLine: HTMLElement | null = null;

/** Shows the drop line in the gap at the top-level position `pos`. */
function showDropLine(view: EditorView, pos: number): void {
  const { doc } = view.state;
  const $pos = doc.resolve(pos);
  const index = $pos.index(0);
  const before = index > 0 ? view.nodeDOM(pos - doc.child(index - 1).nodeSize) : null;
  const after = index < doc.childCount ? view.nodeDOM(pos) : null;
  const a = before instanceof HTMLElement ? before.getBoundingClientRect() : null;
  const b = after instanceof HTMLElement ? after.getBoundingClientRect() : null;
  const box = view.dom.getBoundingClientRect();
  const y = a && b ? (a.bottom + b.top) / 2 : a ? a.bottom + 4 : b ? b.top - 4 : box.top;
  if (!dropLine) {
    dropLine = document.createElement("div");
    dropLine.className = "emma-drop-line";
    document.body.append(dropLine);
  }
  Object.assign(dropLine.style, { top: `${y - 1}px`, left: `${box.left}px`, width: `${box.width}px`, display: "block" });
}

/** Hides the drop line and shows the default drop cursor again. */
function endBlockDrag(): void {
  document.body.classList.remove("emma-block-drag");
  if (dropLine) dropLine.style.display = "none";
}

/** Shows the drop line for a dragged heading or divider. Returns false for any other drag. */
function onDragOver(view: EditorView, event: DragEvent): boolean {
  const block = draggedBlock(view);
  if (!block) return false;
  // The default drop cursor can show places inside lists or tables. The drop line replaces it.
  document.body.classList.add("emma-block-drag");
  event.preventDefault();
  const target = topLevelDropPos(view, event);
  if (target === null || (target >= block.from && target <= block.to)) {
    if (dropLine) dropLine.style.display = "none";
  } else showDropLine(view, target);
  return true;
}

/** Moves a dropped heading with its section, or a dropped divider, to the gap under the pointer. Returns false for any other drop. */
function onDrop(view: EditorView, event: DragEvent): boolean {
  endBlockDrag();
  const block = draggedBlock(view);
  if (!block) return false;
  const target = topLevelDropPos(view, event);
  event.preventDefault();
  event.stopImmediatePropagation();
  view.dragging = null;
  if (target === null) return true;
  const { from, to: end } = block;
  const tr = moveRange(view.state.tr, from, end, target);
  // A drop on its own place changes nothing.
  if (!tr) return true;
  const newFrom = target > end ? target - (end - from) : target;
  tr.setSelection(NodeSelection.create(tr.doc, newFrom));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/**
 * ProseMirror plugin for dragging a heading or a divider with the block handle.
 * It listens on the editor element before every other handler, so blocks such as tables cannot stop the events.
 */
export const sectionDrag = $prose(
  () =>
    new Plugin({
      view: (view) => {
        const over = (e: DragEvent): void => void onDragOver(view, e);
        const drop = (e: DragEvent): void => void onDrop(view, e);
        view.dom.addEventListener("dragover", over, true);
        view.dom.addEventListener("drop", drop, true);
        // A drop outside the document ends the drag without a drop event in the editor.
        document.addEventListener("dragend", endBlockDrag, true);
        return {
          destroy: () => {
            view.dom.removeEventListener("dragover", over, true);
            view.dom.removeEventListener("drop", drop, true);
            document.removeEventListener("dragend", endBlockDrag, true);
          },
        };
      },
    }),
);

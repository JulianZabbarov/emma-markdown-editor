/**
 * Extra behavior for the block handle (the plus and six-dot buttons left of a block).
 * The handle follows the pointer in the left margin, and a click on the six dots selects the text of the block.
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, Selection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

type Run = <T>(fn: (ctx: Ctx) => T) => T | undefined;

/** Width of the margin left of the text in which the handle follows the pointer, in pixels. */
const MARGIN = 80;

/** Blocks whose text a click on the handle selects. Other blocks keep the block selection. */
const TEXT_BLOCKS = new Set(["paragraph", "heading", "blockquote", "bullet_list", "ordered_list"]);

/**
 * Returns a text selection over all the text of the selected block, or null when the block has no text to select.
 */
export function textOfBlock(selection: Selection): TextSelection | null {
  if (!(selection instanceof NodeSelection) || !TEXT_BLOCKS.has(selection.node.type.name)) return null;
  const { doc } = selection.$from;
  const start = Selection.findFrom(doc.resolve(selection.from), 1, true);
  const end = Selection.findFrom(doc.resolve(selection.to), -1, true);
  if (!start || !end || start.from >= end.to) return null;
  return TextSelection.create(doc, start.from, end.to);
}

/**
 * Sends pointer moves in the left margin to the editor, so the handle moves to the block at the pointer's height.
 * Without this, the handle only moves when the pointer is over the text.
 */
function followPointerInMargin(view: () => EditorView | undefined): void {
  document.addEventListener("pointermove", (e) => {
    if (!e.isTrusted) return;
    const v = view();
    if (!v || !v.editable) return;
    const target = e.target as Element | null;
    if (target && (v.dom.contains(target) || target.closest(".outline, .emma-menu, .milkdown-toolbar"))) return;
    const rect = v.dom.getBoundingClientRect();
    if (e.clientX >= rect.left || e.clientX < rect.left - MARGIN) return;
    if (e.clientY < rect.top || e.clientY > rect.bottom) return;
    v.dom.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: rect.left + 1, clientY: e.clientY, pointerType: e.pointerType }));
  });
}

/** Class on the body that hides the block highlight while a handle click changes the block selection to a text selection. */
const SELECTING_TEXT = "emma-handle-select-text";

/** Returns true when the event target is the six-dot handle. */
function isDotHandle(e: Event): boolean {
  return !!(e.target as Element | null)?.closest(".milkdown-block-handle .operation-item:not(.add)");
}

/**
 * Selects the text of the block when the six-dot handle is clicked, so the format toolbar opens.
 * The block is never shown as selected during the click. Only its text is marked.
 */
function selectTextOnClick(run: Run): void {
  document.addEventListener("pointerdown", (e) => {
    if (isDotHandle(e)) document.body.classList.add(SELECTING_TEXT);
  });
  // A drag keeps the block selection, so the block highlight comes back when a drag starts.
  document.addEventListener("dragstart", () => document.body.classList.remove(SELECTING_TEXT));
  document.addEventListener("click", (e) => {
    if (!isDotHandle(e)) {
      document.body.classList.remove(SELECTING_TEXT);
      return;
    }
    // The block handle selects the block and focuses the editor in the next frame. The text selection comes after that.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        run((ctx) => {
          const v = ctx.get(editorViewCtx);
          const selection = textOfBlock(v.state.selection);
          if (!selection) return;
          v.focus();
          v.dispatch(v.state.tr.setSelection(selection));
        });
        document.body.classList.remove(SELECTING_TEXT);
      }),
    );
  });
}

/** Blocks whose handle is centered on their first line of text. A table's handle sits at its top left, level with the header row. */
const LINE_BLOCKS = new Set([...TEXT_BLOCKS, "list_item", "task_list_item", "table"]);

/**
 * Blocks without a first text line, such as diagrams and code blocks. Their handle sits at their top left,
 * level with their button bar at the top right. Without a bar, its center is TOP_HANDLE_CENTER pixels below the top edge.
 */
const TOP_BLOCKS = new Set(["code_block"]);
const TOP_HANDLE_CENTER = 22;

/** Returns the box of the visible button bar at the top right of a diagram or code block, or null. */
function cornerBar(el: HTMLElement): DOMRect | null {
  for (const bar of Array.from(el.querySelectorAll<HTMLElement>(".emma-diagram .card-toolbar, .tools"))) {
    const rect = bar.getBoundingClientRect();
    if (rect.height > 0) return rect;
  }
  return null;
}

/** Gap between the handle and the block, in pixels. */
const HANDLE_GAP = 16;

/** Width of the open or close button left of a collapsible heading, in pixels. */
const TOGGLE_WIDTH = 24;

/** The parts of a block that the handle position depends on. */
interface HandleContext {
  active: { node: { type: { name: string } }; el: HTMLElement };
  blockDom: HTMLElement;
}

/** Returns the vertical center of the first line of text in an element, or null when it has no text. */
function firstLineCenter(el: HTMLElement): number | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  const text = walker.nextNode();
  let line = text?.parentElement ?? null;
  // Inline elements such as italic or bold text only span the font height. Their parent block has the full line box.
  while (line && line !== el && window.getComputedStyle(line).display === "inline") line = line.parentElement;
  if (!line) return null;
  return lineCenter(line);
}

/** Returns the vertical center of the first line of an element, or null when it has no box. */
function lineCenter(line: HTMLElement): number | null {
  const rect = line.getClientRects()[0];
  if (!rect) return null;
  // The line box of the text element is used, because a range over one letter is only as high as the font.
  const style = window.getComputedStyle(line);
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const lineHeight = Number.parseFloat(style.lineHeight) || rect.height - paddingTop;
  return rect.top + paddingTop + lineHeight / 2;
}

/** Places the handle at the top of text blocks, tables, diagrams and code blocks, so it can be moved to their first line or top left. */
export function handlePlacement(ctx: HandleContext): "left" | "left-start" {
  const name = ctx.active.node.type.name;
  return LINE_BLOCKS.has(name) || TOP_BLOCKS.has(name) ? "left-start" : "left";
}

/** Moves the handle of a text block down, so its center is on the center of the first line of text. */
export function handleOffset(ctx: HandleContext): { mainAxis: number; crossAxis: number } {
  // A collapsible heading has its open or close button on the left. The handle sits left of that button.
  const mainAxis = ctx.active.el.classList.contains("emma-toggle-block") && ctx.active.node.type.name === "heading" ? HANDLE_GAP + TOGGLE_WIDTH : HANDLE_GAP;
  if (TOP_BLOCKS.has(ctx.active.node.type.name)) {
    const handleHeight = ctx.blockDom.getBoundingClientRect().height;
    const bar = cornerBar(ctx.active.el);
    // The handle lines up with the button bar at the top right of a diagram or code block.
    const center = bar ? bar.top + bar.height / 2 - ctx.active.el.getBoundingClientRect().top : TOP_HANDLE_CENTER;
    return { mainAxis, crossAxis: center - handleHeight / 2 };
  }
  if (!LINE_BLOCKS.has(ctx.active.node.type.name)) return { mainAxis, crossAxis: 0 };
  const center = firstLineCenter(ctx.active.el);
  if (center === null) return { mainAxis, crossAxis: 0 };
  const top = ctx.active.el.getBoundingClientRect().top;
  return { mainAxis, crossAxis: center - top - ctx.blockDom.getBoundingClientRect().height / 2 };
}

/** Adds the extra handle behavior to the editor. */
export function setupBlockHandle(run: Run): void {
  followPointerInMargin(() => run((ctx) => ctx.get(editorViewCtx)));
  selectTextOnClick(run);
}

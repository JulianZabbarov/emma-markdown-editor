/**
 * Collapsible headings in the editor.
 *
 * A heading can be collapsible. A triangle left of it opens or closes its section: every block below it
 * until the next heading of the same or a higher level. The toolbar button or "> " at the start of a heading
 * makes a heading collapsible.
 *
 * Opening and closing a section changes only the view. The file keeps the heading as it is.
 * The Markdown format is described in `../collapsible.ts`.
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { headingSchema } from "@milkdown/kit/preset/commonmark";
import { $prose, $remark, $useKeymap } from "@milkdown/kit/utils";
import type { Root } from "mdast";
import { COLLAPSIBLE_MARK, SECTION_INDENT, type SectionBlock, isCollapsibleHeading, readCollapsibles, sectionLayout } from "../collapsible";

/** The text that the empty first line of a section shows. */
const CONTENT_PLACEHOLDER = "Add section content…";

// ---------------------------------------------------------------------------------------------------------------
// Markdown and schema
// ---------------------------------------------------------------------------------------------------------------

/** Reads the markers of collapsible headings when the editor reads Markdown. */
export const collapsibleRemark = $remark("emmaCollapsible", () => () => (tree: unknown) => readCollapsibles(tree as Root));

/** Adds the collapsible attribute to headings and reads and writes the marker at the end of the heading line. */
export function configureCollapsibleHeading(ctx: Ctx): void {
  ctx.update(headingSchema.key, (prev) => (c) => {
    const base = prev(c);
    return {
      ...base,
      attrs: { ...base.attrs, collapsible: { default: false } },
      parseMarkdown: {
        match: base.parseMarkdown.match,
        runner: (state, node, type) => {
          state.openNode(type, { level: (node as { depth?: number }).depth, collapsible: isCollapsibleHeading(node as never) });
          state.next(node.children);
          state.closeNode();
        },
      },
      toMarkdown: {
        match: base.toMarkdown.match,
        runner: (state, node) => {
          state.openNode("heading", undefined, { depth: node.attrs.level });
          // A hard break at the end of a heading is not written, the same as in the default heading.
          const last = node.lastChild;
          const content: ProseNode[] = [];
          node.forEach((child) => content.push(child));
          if (last && last.type.name === "hardbreak") content.pop();
          state.next(Fragment.fromArray(content));
          if (node.attrs.collapsible) {
            if (node.content.size) state.addNode("text", undefined, " ");
            state.addNode("html", undefined, COLLAPSIBLE_MARK);
          }
          state.closeNode();
        },
      },
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------------------------

/** Returns true when the selection is in a heading. Only headings can be collapsible. */
export function isInHeading(state: EditorState): boolean {
  const { $from, $to } = state.selection;
  return $from.parent.type.name === "heading" && $to.parent === $from.parent;
}

/** Returns true when the selection is in a collapsible heading. */
export function isCollapsibleActive(state: EditorState): boolean {
  return isInHeading(state) && state.selection.$from.parent.attrs.collapsible === true;
}

/** Switches the heading of the selection between collapsible and normal, or returns null outside a heading. */
export function toggleCollapsible(state: EditorState): Transaction | null {
  if (!isInHeading(state)) return null;
  const { $from } = state.selection;
  const heading = $from.parent;
  return state.tr.setNodeMarkup($from.before(), undefined, { ...heading.attrs, collapsible: !heading.attrs.collapsible });
}

/** Handles "> " at the start of a heading, which makes the heading collapsible, or returns null. */
export function collapsibleInput(state: EditorState, from: number, to: number, text: string): Transaction | null {
  if (text !== " " || from !== to) return null;
  const $from = state.doc.resolve(from);
  const heading = $from.parent;
  if (heading.type.name !== "heading" || heading.attrs.collapsible) return null;
  if ($from.parentOffset !== 1 || heading.textBetween(0, 1) !== ">") return null;
  const start = $from.start();
  return state.tr.delete(start, start + 1).setNodeMarkup(start - 1, undefined, { ...heading.attrs, collapsible: true });
}

/** Builds the change for Backspace at the start of a collapsible heading: it becomes a normal heading. */
export function collapsibleBackspace(state: EditorState): Transaction | null {
  const { selection } = state;
  if (!selection.empty || selection.$from.parentOffset !== 0) return null;
  const { $from } = selection;
  const heading = $from.parent;
  if (heading.type.name !== "heading" || !heading.attrs.collapsible) return null;
  return state.tr.setNodeMarkup($from.before(), undefined, { ...heading.attrs, collapsible: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Layout: indentation, hidden blocks, triangles and the placeholder
// ---------------------------------------------------------------------------------------------------------------

/** A collapsible heading and its position. */
export interface Toggle {
  pos: number;
  node: ProseNode;
}

/** The view of a document: decorations, the open or close buttons and the closed ranges. */
interface Layout {
  decorations: Decoration[];
  toggles: Toggle[];
  /** Ranges of blocks that a closed section hides, with the position of the section's toggle. */
  hidden: { owner: number; from: number; to: number }[];
}

/** Returns the section block of a node for the indentation rules. */
function sectionBlock(node: ProseNode, pos: number, collapsed: ReadonlySet<number>): SectionBlock {
  const heading = node.type.name === "heading";
  return {
    level: heading ? Number(node.attrs.level) || 1 : 0,
    collapsible: heading && node.attrs.collapsible === true,
    collapsed: collapsed.has(pos),
  };
}

/** Returns true for an empty text line. */
function isEmptyParagraph(node: ProseNode): boolean {
  return node.type.name === "paragraph" && node.content.size === 0;
}

/** Adds the layout of the top-level blocks of the document. */
function layoutBlocks(doc: ProseNode, collapsed: ReadonlySet<number>, out: Layout): void {
  const items: { node: ProseNode; pos: number }[] = [];
  doc.forEach((node, pos) => items.push({ node, pos }));
  const layout = sectionLayout(items.map(({ node, pos }) => sectionBlock(node, pos, collapsed)));
  items.forEach(({ node, pos }, i) => {
    const { indent, hidden, owner } = layout[i];
    const classes: string[] = [];
    const attrs: Record<string, string> = {};
    if (indent) {
      classes.push("emma-indented");
      attrs.style = `--emma-indent: ${indent * SECTION_INDENT}px`;
    }
    if (hidden) {
      classes.push("emma-hidden");
      const ownerPos = items[owner]?.pos;
      if (ownerPos !== undefined) out.hidden.push({ owner: ownerPos, from: pos, to: pos + node.nodeSize });
    }
    if (node.type.name === "heading" && node.attrs.collapsible === true) {
      classes.push("emma-toggle-block");
      if (collapsed.has(pos)) classes.push("emma-collapsed");
      out.toggles.push({ pos, node });
    }
    // The empty first line of a section shows a placeholder.
    const firstOfHeading = owner >= 0 && owner === i - 1 && items[owner].node.type.name === "heading";
    if (firstOfHeading && isEmptyParagraph(node)) {
      classes.push("emma-section-placeholder");
      attrs["data-emma-placeholder"] = CONTENT_PLACEHOLDER;
    }
    if (classes.length) out.decorations.push(Decoration.node(pos, pos + node.nodeSize, { ...attrs, class: classes.join(" ") }));
  });
}

/** Returns the view of the document for the set of closed sections. */
export function layoutDocument(doc: ProseNode, collapsed: ReadonlySet<number>): Layout {
  const out: Layout = { decorations: [], toggles: [], hidden: [] };
  layoutBlocks(doc, collapsed, out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Plugin: the closed sections, the triangles and the "Expand all" pill
// ---------------------------------------------------------------------------------------------------------------

/** The state of the plugin: the positions of the closed sections. */
interface CollapseState {
  collapsed: ReadonlySet<number>;
}

/** A change of the closed sections, sent as transaction meta. */
type CollapseMeta = { toggle: number } | { all: "open" | "close" };

export const collapseKey = new PluginKey<CollapseState>("emmaCollapse");

/** Returns the positions of every collapsible heading. */
function allToggles(doc: ProseNode): number[] {
  return layoutDocument(doc, new Set()).toggles.map((t) => t.pos);
}

/** Applies a transaction to the closed sections. A section opens when the cursor moves into its hidden blocks. */
export function applyCollapse(value: CollapseState, tr: Transaction): CollapseState {
  const meta = tr.getMeta(collapseKey) as CollapseMeta | undefined;
  let collapsed = new Set<number>();
  for (const pos of value.collapsed) {
    const mapped = tr.mapping.mapResult(pos, 1);
    if (!mapped.deleted) collapsed.add(mapped.pos);
  }
  const toggles = new Set(allToggles(tr.doc));
  collapsed = new Set([...collapsed].filter((pos) => toggles.has(pos)));
  if (meta && "toggle" in meta) {
    if (collapsed.has(meta.toggle)) collapsed.delete(meta.toggle);
    else if (toggles.has(meta.toggle)) collapsed.add(meta.toggle);
  } else if (meta && "all" in meta) {
    collapsed = meta.all === "close" ? toggles : new Set();
  }
  if (collapsed.size && (tr.selectionSet || tr.docChanged)) {
    const { from } = tr.selection;
    for (const range of layoutDocument(tr.doc, collapsed).hidden) {
      if (from > range.from && from < range.to) collapsed.delete(range.owner);
    }
  }
  return { collapsed };
}

/** The triangle icon of the open or close button. */
const TRIANGLE = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 4.5h9L8 11.5z" fill="currentColor"/></svg>`;

/** The pill above a triangle that opens or closes every section. */
class AllPill {
  private readonly el: HTMLButtonElement;
  private hideTimer = 0;
  private action: (() => void) | null = null;

  /** Creates the pill and adds it to the page. */
  constructor() {
    this.el = document.createElement("button");
    this.el.type = "button";
    this.el.className = "emma-toggle-all";
    this.el.hidden = true;
    this.el.addEventListener("mousedown", (e) => e.preventDefault());
    this.el.addEventListener("click", () => {
      this.action?.();
      this.hide(0);
    });
    this.el.addEventListener("pointerenter", () => window.clearTimeout(this.hideTimer));
    this.el.addEventListener("pointerleave", () => this.hide());
    document.body.append(this.el);
  }

  /** Shows the pill above `anchor`. A click on the pill runs `action`. */
  show(anchor: HTMLElement | DOMRect, label: string, action: () => void): void {
    window.clearTimeout(this.hideTimer);
    this.action = action;
    this.el.textContent = label;
    this.el.hidden = false;
    const rect = anchor instanceof DOMRect ? anchor : anchor.getBoundingClientRect();
    const width = this.el.offsetWidth;
    this.el.style.left = `${Math.max(4, rect.left + rect.width / 2 - width / 2)}px`;
    this.el.style.top = `${rect.top - this.el.offsetHeight - 6}px`;
  }

  /** Hides the pill after `delay` milliseconds, so the pointer can move from the triangle to the pill. */
  hide(delay = 150): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.el.hidden = true;
      this.action = null;
    }, delay);
  }

  /** Removes the pill from the page. */
  destroy(): void {
    window.clearTimeout(this.hideTimer);
    this.el.remove();
  }
}

/** Body class that hides the formatting toolbar while the selected text is inside a closed section. */
const TOOLBAR_HIDDEN = "emma-toolbar-hidden";

/** Returns true when the selected text is not visible, because a closed section hides it. */
function selectionHidden(view: EditorView): boolean {
  const { node } = view.domAtPos(view.state.selection.from);
  const el = node instanceof Element ? node : node.parentElement;
  return !!el && el.getClientRects().length === 0;
}

/**
 * Opens or closes sections. The formatting toolbar of selected text moves with the text, because the editor
 * places the toolbar again only when the selection changes. When a closed section hides the text, the toolbar hides too.
 */
function dispatchCollapse(view: EditorView, meta: CollapseMeta, anchor: number): void {
  const toolbar = document.querySelector<HTMLElement>('.milkdown-toolbar[data-show="true"]');
  const anchorTop = (): number | null => {
    const dom = view.nodeDOM(anchor);
    return dom instanceof HTMLElement ? dom.getBoundingClientRect().top : null;
  };
  const anchorBefore = anchorTop();
  const selectionBefore = toolbar ? view.coordsAtPos(view.state.selection.from).top : 0;
  const scrollBefore = window.scrollY;
  view.dispatch(view.state.tr.setMeta(collapseKey, meta));
  // The heading whose triangle was clicked stays at the same place on the screen, also when sections above it open or close.
  const anchorAfter = anchorTop();
  if (anchorBefore !== null && anchorAfter !== null && anchorAfter !== anchorBefore) window.scrollBy(0, anchorAfter - anchorBefore);
  if (!toolbar) return;
  const hidden = selectionHidden(view);
  document.body.classList.toggle(TOOLBAR_HIDDEN, hidden);
  if (hidden) return;
  // A toolbar that scrolls with the page moves by the change of the text in the page, not on the screen.
  const scrolled = getComputedStyle(toolbar).position === "fixed" ? 0 : window.scrollY - scrollBefore;
  const shift = view.coordsAtPos(view.state.selection.from).top - selectionBefore + scrolled;
  if (shift) toolbar.style.top = `${(Number.parseFloat(toolbar.style.top) || 0) + shift}px`;
}

/** Builds the open or close button of a section. */
function toggleButton(view: EditorView, pos: number, collapsed: boolean, pill: AllPill): HTMLElement {
  const button = document.createElement("span");
  button.className = `emma-toggle${collapsed ? " closed" : ""}`;
  button.contentEditable = "false";
  button.setAttribute("role", "button");
  button.setAttribute("aria-label", collapsed ? "Expand section" : "Collapse section");
  button.setAttribute("aria-expanded", String(!collapsed));
  button.innerHTML = TRIANGLE;
  button.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  // The pill offers what a click on this triangle does: "Collapse all" on an open section, "Expand all" on a closed one.
  const showPill = (anchor: HTMLElement | DOMRect, closed: boolean): void => {
    const all: "open" | "close" = closed ? "open" : "close";
    pill.show(anchor, closed ? "Expand all" : "Collapse all", () => dispatchCollapse(view, { all }, pos));
  };
  button.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = button.getBoundingClientRect();
    dispatchCollapse(view, { toggle: pos }, pos);
    // The editor draws a new triangle for the new state, so the pill changes its text at once.
    showPill(rect, !collapsed);
  });
  button.addEventListener("pointerenter", () => showPill(button, collapsed));
  button.addEventListener("pointerleave", () => pill.hide());
  return button;
}

/** Returns the decorations of the document: the layout and a button in front of each collapsible block. */
function decorations(state: EditorState, pill: AllPill): DecorationSet {
  const { collapsed } = collapseKey.getState(state) ?? { collapsed: new Set<number>() };
  const layout = layoutDocument(state.doc, collapsed);
  const widgets = layout.toggles.map(({ pos }) => {
    const closed = collapsed.has(pos);
    // The button goes before the heading text.
    return Decoration.widget(pos + 1, (view) => toggleButton(view, pos, closed, pill), { side: -1, key: `emma-toggle-${pos}-${closed}`, ignoreSelection: true, stopEvent: () => true });
  });
  return DecorationSet.create(state.doc, [...layout.decorations, ...widgets]);
}

/** The plugin that keeps the closed sections and draws the sections. */
export const collapsePlugin = $prose(() => {
  let pill: AllPill | null = null;
  return new Plugin<CollapseState>({
    key: collapseKey,
    state: {
      init: () => ({ collapsed: new Set() }),
      apply: (tr, value) => applyCollapse(value, tr),
    },
    props: {
      decorations: (state) => {
        pill ??= new AllPill();
        return decorations(state, pill);
      },
      // "> " at the start of a heading makes the heading collapsible. It runs before the input rule that makes a quote.
      handleTextInput: (view, from, to, text) => {
        const tr = collapsibleInput(view.state, from, to, text);
        if (!tr) return false;
        view.dispatch(tr);
        return true;
      },
    },
    view: () => ({
      // A new selection shows the toolbar again at the place that the editor computes for it.
      update: (view, prev) => {
        if (!view.state.selection.eq(prev.selection)) document.body.classList.remove(TOOLBAR_HIDDEN);
      },
      destroy: () => {
        pill?.destroy();
        pill = null;
      },
    }),
  });
});

/** Backspace at the start of a collapsible heading makes it a normal heading again. */
export const collapsibleKeymap = $useKeymap("emmaCollapsibleBackspace", {
  CollapsibleBackspace: {
    shortcuts: "Backspace",
    priority: 110,
    command: (ctx: Ctx) => () => {
      const view = ctx.get(editorViewCtx);
      const tr = collapsibleBackspace(view.state);
      if (!tr) return false;
      view.dispatch(tr);
      return true;
    },
  },
});

/** Runs the toolbar command on the editor and returns focus to it. */
export function runToggleCollapsible(ctx: Ctx): void {
  const view = ctx.get(editorViewCtx);
  const tr = toggleCollapsible(view.state);
  if (tr) view.dispatch(tr);
  view.focus();
}

/** The Milkdown plugins of collapsible headings. */
export const collapsible = [collapsibleRemark, collapsePlugin, collapsibleKeymap].flat();

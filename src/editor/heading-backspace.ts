/**
 * Backspace at the start of a heading moves the section up and keeps the heading.
 * Without it, the editor lowers the heading level and then turns the heading into normal text.
 */
import { editorViewCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorState, Transaction } from "@milkdown/kit/prose/state";
import { $useKeymap } from "@milkdown/kit/utils";

/** Returns true for a paragraph without content. */
function isEmptyParagraph(node: ProseNode | null | undefined): boolean {
  return !!node && node.type.name === "paragraph" && node.content.size === 0;
}

/**
 * Builds the change for Backspace at the start of a heading, or returns null to use the default behavior.
 * - An empty paragraph or a divider above the heading is removed, so the heading and its section move up.
 * - An empty heading becomes a paragraph.
 * - In every other case the heading stays as it is ("keep").
 */
export function headingBackspace(state: EditorState): Transaction | "keep" | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name !== "heading" || $from.parentOffset !== 0) return null;
  if ($from.parent.content.size === 0) {
    const paragraph = state.schema.nodes.paragraph;
    return paragraph ? state.tr.setBlockType($from.pos, $from.pos, paragraph) : null;
  }
  const index = $from.index($from.depth - 1);
  if (index === 0) return "keep";
  const before = $from.node($from.depth - 1).child(index - 1);
  if (!isEmptyParagraph(before) && before.type.name !== "hr") return "keep";
  const start = $from.before();
  return state.tr.delete(start - before.nodeSize, start).scrollIntoView();
}

/** Keymap for Backspace in headings. It runs before the keymap that turns a heading into text. */
export const headingBackspaceKeymap = $useKeymap("emmaHeadingBackspace", {
  HeadingBackspace: {
    shortcuts: "Backspace",
    priority: 100,
    command: (ctx: Ctx) => () => {
      const view = ctx.get(editorViewCtx);
      const result = headingBackspace(view.state);
      if (result === null) return false;
      if (result !== "keep") view.dispatch(result);
      return true;
    },
  },
});

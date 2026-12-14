/**
 * Lists inside table cells.
 *
 * A GFM table cell holds only one line of text, so a list is written as lines that are
 * separated by `<br>` and start with `- ` or `1. `. Two spaces before the marker mean one
 * level of nesting. The cell shows these lines as a real list and writes them back in the same form.
 */
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import type { Ctx, MilkdownPlugin } from "@milkdown/kit/ctx";
import { exitTable, goToNextTableCellCommand, goToPrevTableCellCommand, tableCellSchema, tableKeymap } from "@milkdown/kit/preset/gfm";
import { liftListItemCommand, sinkListItemCommand } from "@milkdown/kit/preset/commonmark";
import { $useKeymap } from "@milkdown/kit/utils";

/** A node of the Markdown syntax tree, with only the fields that this module reads. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  [key: string]: unknown;
}

type Kind = "paragraph" | "bullet" | "ordered";

/** One line of a cell. A list line has the depth of its nesting. */
interface Line {
  kind: Kind;
  depth: number;
  nodes: MdNode[];
}

const MARKER = /^( *)([-*+]|\d+[.)]) /;

/** Returns true when the node is a line break written as `<br>`. */
const isBreak = (node: MdNode): boolean => node.type === "break" || (node.type === "html" && /^<br\s*\/?>$/i.test(node.value ?? ""));

/** Splits the content of a cell into lines at each `<br>`. */
function splitLines(children: MdNode[]): MdNode[][] {
  const lines: MdNode[][] = [[]];
  for (const child of children) {
    if (isBreak(child)) lines.push([]);
    else lines[lines.length - 1].push(child);
  }
  return lines;
}

/** Reads the kind, the depth, and the text of a line. */
function readLine(nodes: MdNode[]): Line {
  const first = nodes[0];
  const match = first?.type === "text" ? MARKER.exec(first.value ?? "") : null;
  if (!match || !first) return { kind: "paragraph", depth: 0, nodes };
  const text = (first.value ?? "").slice(match[0].length);
  return { kind: /^\d/.test(match[2]) ? "ordered" : "bullet", depth: Math.floor(match[1].length / 2), nodes: text ? [{ ...first, value: text }, ...nodes.slice(1)] : nodes.slice(1) };
}

/** Returns the plugin that sets a list in a cell on Tab. */
const cellTab = $useKeymap("emmaCellTab", {
  Indent: {
    shortcuts: "Tab",
    command: (ctx) => () => {
      if (!inListItem(ctx)) return ctx.get(commandsCtx).call(goToNextTableCellCommand.key);
      // The first item cannot be indented. The key does nothing then, so that the cursor stays in the cell.
      ctx.get(commandsCtx).call(sinkListItemCommand.key);
      return true;
    },
  },
  Outdent: {
    shortcuts: "Shift-Tab",
    command: (ctx) => () => {
      if (!inListItem(ctx)) return ctx.get(commandsCtx).call(goToPrevTableCellCommand.key);
      if (listDepth(ctx) > 1) ctx.get(commandsCtx).call(liftListItemCommand.key);
      return true;
    },
  },
});

/** Returns how many lists contain the selection. */
function listDepth(ctx: Ctx): number {
  const { $from } = ctx.get(editorViewCtx).state.selection;
  let count = 0;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === "list_item") count++;
  return count;
}

/** Returns true when the selection is inside a list item. */
function inListItem(ctx: Ctx): boolean {
  return listDepth(ctx) > 0;
}

/** Enter leaves the table, except in a list, where it starts the next item. */
const cellEnter = $useKeymap("emmaCellEnter", {
  CellEnter: {
    shortcuts: "Enter",
    command: (ctx) => () => (inListItem(ctx) ? false : ctx.get(commandsCtx).call(exitTable.key)),
  },
});

/** Makes Enter and Tab work in a list inside a cell. Run it with the editor configuration. */
export function configureCellEnter(ctx: Ctx): void {
  ctx.update(tableKeymap.key, (keys) => ({
    ...keys,
    ExitTable: { ...keys.ExitTable, shortcuts: ["Mod-Enter"] },
    NextCell: { ...keys.NextCell, shortcuts: ["Mod-]"] },
    PrevCell: { ...keys.PrevCell, shortcuts: ["Mod-["] },
  }));
}

/** Returns the plugins that let table cells hold lists. Add them to the editor after the GFM plugins. */
export function cellListsPlugin(): MilkdownPlugin[] {
  return [...cellEnter, ...cellTab, ...schemaWithLists()];
}

function schemaWithLists() {
  return tableCellSchema.extendSchema((prev) => (ctx) => ({
    ...prev(ctx),
    content: "(paragraph | bullet_list | ordered_list)+",
    parseMarkdown: {
      match: (node) => node.type === "tableCell" && !node.isHeader,
      runner: (state, node, type) => {
        const nodes = state.schema.nodes;
        /** The lists that are open now, from the outermost to the innermost. */
        const open: Kind[] = [];
        const closeItem = () => {
          state.closeNode();
        };
        const closeList = () => {
          closeItem();
          state.closeNode();
          open.pop();
        };
        const closeAll = () => {
          while (open.length) closeList();
        };
        state.openNode(type, { alignment: node.align });
        const counters: number[] = [];
        for (const raw of splitLines((node.children ?? []) as MdNode[])) {
          const line = readLine(raw);
          if (line.kind === "paragraph") {
            closeAll();
            state.openNode(nodes.paragraph).next(line.nodes as never).closeNode();
            continue;
          }
          // A line is at most one level deeper than the line before it.
          const depth = Math.min(line.depth, open.length);
          while (open.length > depth + 1) closeList();
          if (open.length === depth + 1) {
            closeItem();
            if (open[depth] !== line.kind) {
              state.closeNode();
              open.pop();
            }
          }
          if (open.length === depth) {
            const ordered = line.kind === "ordered";
            state.openNode(ordered ? nodes.ordered_list : nodes.bullet_list, ordered ? { order: 1 } : undefined);
            open.push(line.kind);
            counters[depth] = 0;
          }
          counters[depth] = (counters[depth] ?? 0) + 1;
          const ordered = line.kind === "ordered";
          state.openNode(nodes.list_item, { label: ordered ? `${counters[depth]}.` : "•", listType: ordered ? "ordered" : "bullet", spread: false });
          state.openNode(nodes.paragraph).next(line.nodes as never).closeNode();
        }
        closeAll();
        state.closeNode();
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === "table_cell",
      runner: (state, node) => {
        state.openNode("tableCell");
        let first = true;
        const lineBreak = () => {
          if (!first) state.addNode("html", undefined, "<br>");
          first = false;
        };
        const writeList = (list: typeof node, ordered: boolean, depth: number) => {
          const start = ordered ? Number(list.attrs.order ?? 1) : 0;
          const indent = "  ".repeat(depth);
          list.forEach((item, _offset, index) => {
            lineBreak();
            state.addNode("html", undefined, `${indent}${ordered ? `${start + index}. ` : "- "}`);
            if (item.firstChild) state.next(item.firstChild.content);
            item.forEach((child, _o, childIndex) => {
              if (childIndex > 0 && (child.type.name === "bullet_list" || child.type.name === "ordered_list")) writeList(child, child.type.name === "ordered_list", depth + 1);
            });
          });
        };
        node.forEach((block) => {
          const name = block.type.name;
          if (name === "bullet_list" || name === "ordered_list") writeList(block, name === "ordered_list", 0);
          else {
            lineBreak();
            state.next(block.content);
          }
        });
        state.closeNode();
      },
    },
  }));
}

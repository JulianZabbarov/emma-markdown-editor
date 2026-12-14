/**
 * Two drop-down buttons at the start of the selection toolbar, like in Linear:
 * one turns the selected block into text or a heading, the other into a list.
 */
import type { ToolbarItem } from "@milkdown/crepe/feature/toolbar";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import {
  blockquoteSchema,
  bulletListSchema,
  codeBlockSchema,
  headingSchema,
  liftListItemCommand,
  listItemSchema,
  orderedListSchema,
  paragraphSchema,
  setBlockTypeCommand,
  wrapInBlockTypeCommand,
} from "@milkdown/kit/preset/commonmark";
import { lift } from "@milkdown/kit/prose/commands";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { closeMenu, isMenuOpen, openMenu, type MenuEntry } from "./menu";
import { BLOCK_ICONS, LABELS as SLASH_LABELS, ORDER as SLASH_ORDER } from "./slash-menu";

/** The kinds of block that the two buttons switch between. */
type Kind = "text" | "h1" | "h2" | "h3" | "bullet-list" | "ordered-list" | "task-list" | "quote" | "code";

const chevron = `<svg class="emma-bt-chevron" viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>`;

const HEADING_KEY = "block-type";
const LIST_KEY = "list-type";

/** Returns the kind of the block that holds the start of the selection. */
export function blockKind(state: EditorState): Kind {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    const name = node.type.name;
    if (name === "heading") return `h${Math.min(Number(node.attrs.level), 3)}` as Kind;
    if (name === "code_block") return "code";
    if (name === "blockquote") return "quote";
    if (name === "list_item") {
      if (node.attrs.checked !== null && node.attrs.checked !== undefined) return "task-list";
      return $from.node(depth - 1).type.name === "ordered_list" ? "ordered-list" : "bullet-list";
    }
  }
  return "text";
}

/** Returns the label of the first button: the level of the heading, or `Aa` for other text. */
function headingLabel(kind: Kind): string {
  return /^h\d$/.test(kind) ? `H<sub>${kind.slice(1)}</sub>` : "Aa";
}

/** Returns true when the selection is inside a node with this name. */
function inside(state: EditorState, name: string): boolean {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === name) return true;
  return false;
}

/** Turns the selected blocks into `kind`. A list or a quote is left first, so that the new type replaces it. */
export function turnInto(ctx: Ctx, kind: Kind): void {
  const view = ctx.get(editorViewCtx);
  const commands = ctx.get(commandsCtx);
  for (let i = 0; i < 10 && inside(view.state, "list_item"); i++) commands.call(liftListItemCommand.key);
  for (let i = 0; i < 10 && inside(view.state, "blockquote"); i++) lift(view.state, view.dispatch);
  switch (kind) {
    case "text":
      commands.call(setBlockTypeCommand.key, { nodeType: paragraphSchema.type(ctx) });
      break;
    case "h1":
    case "h2":
    case "h3":
      commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: Number(kind.slice(1)) } });
      break;
    case "code":
      commands.call(setBlockTypeCommand.key, { nodeType: codeBlockSchema.type(ctx) });
      break;
    case "quote":
    case "bullet-list":
    case "ordered-list":
    case "task-list":
      // Lists and quotes hold paragraphs, so a heading becomes text first.
      commands.call(setBlockTypeCommand.key, { nodeType: paragraphSchema.type(ctx) });
      wrapInContainer(ctx, kind);
      break;
  }
  view.focus();
}

/** Wraps the selected blocks in a list or a quote. */
function wrapInContainer(ctx: Ctx, kind: Kind): void {
  const commands = ctx.get(commandsCtx);
  switch (kind) {
    case "quote":
      commands.call(wrapInBlockTypeCommand.key, { nodeType: blockquoteSchema.type(ctx) });
      break;
    case "bullet-list":
      commands.call(wrapInBlockTypeCommand.key, { nodeType: bulletListSchema.type(ctx) });
      break;
    case "ordered-list":
      commands.call(wrapInBlockTypeCommand.key, { nodeType: orderedListSchema.type(ctx) });
      break;
    case "task-list":
      commands.call(wrapInBlockTypeCommand.key, { nodeType: listItemSchema.type(ctx), attrs: { checked: false } });
      break;
  }
}

/** Builds the menu entries for some kinds. A choice that is already active shows a check mark. */
function entries(ctx: Ctx, current: Kind, choices: [Kind, string][]): MenuEntry[] {
  return choices.map(([kind, label]) => ({
    label,
    icon: BLOCK_ICONS[kind === "quote" ? "quote" : kind === "code" ? "code" : kind],
    checked: kind === current,
    // A second click on the active list or heading turns the block back into text.
    onSelect: () => turnInto(ctx, kind === current && kind !== "text" ? "text" : kind),
  }));
}

/** Finds the toolbar button with this key. */
const button = (key: string): HTMLElement | null => document.querySelector<HTMLElement>(`.milkdown-toolbar [data-toolbar-item="${key}"]`);

/** Shows the current heading level on the first button. Crepe draws a fixed icon, so the text is set here. */
function syncLabel(ctx: Ctx): void {
  const kind = blockKind(ctx.get(editorViewCtx).state);
  requestAnimationFrame(() => {
    const target = button(HEADING_KEY);
    const holder = target?.firstElementChild ?? target;
    if (!holder || holder.getAttribute("data-kind") === kind) return;
    holder.setAttribute("data-kind", kind);
    holder.innerHTML = `<span class="emma-bt-label">${headingLabel(kind)}</span>${chevron}`;
  });
}

/** The two drop-down items for the toolbar. */
export function blockToolbarItems(): Record<string, Omit<ToolbarItem, "keymap"> & { onRun: (ctx: Ctx) => void }> {
  return {
    [HEADING_KEY]: {
      icon: `<span class="emma-bt-label">Aa</span>${chevron}`,
      label: "Turn into",
      active: (ctx) => {
        syncLabel(ctx);
        return false;
      },
      onRun: (ctx) => {
        const current = blockKind(ctx.get(editorViewCtx).state);
        const target = button(HEADING_KEY);
        if (!target) return;
        openMenu(target, entries(ctx, current, [["text", "Text"], ["h1", "Heading 1"], ["h2", "Heading 2"], ["h3", "Heading 3"]]));
      },
    },
    [LIST_KEY]: {
      icon: `<span class="emma-bt-label">${BLOCK_ICONS["bullet-list"]}</span>${chevron}`,
      label: "Lists",
      active: () => false,
      onRun: (ctx) => {
        const current = blockKind(ctx.get(editorViewCtx).state);
        const target = button(LIST_KEY);
        if (!target) return;
        openMenu(target, entries(ctx, current, [["bullet-list", "Bulleted list"], ["ordered-list", "Numbered list"], ["task-list", "Checklist"], ["quote", "Blockquote"]]));
      },
    },
  };
}

/** An item of the slash menu, as Crepe builds it. */
interface SlashItem {
  key: string;
  label: string;
  icon: string;
  onRun?: (ctx: Ctx) => void;
}

/** The items of the slash menu. The plus button of the block handle offers the same items. */
const slashItems: SlashItem[] = [];

/** Block types of the slash menu that change the current block and keep its text. */
const IN_PLACE: Record<string, Kind> = {
  text: "text",
  h1: "h1",
  h2: "h2",
  h3: "h3",
  "bullet-list": "bullet-list",
  "ordered-list": "ordered-list",
  "task-list": "task-list",
  quote: "quote",
  code: "code",
};

/** Deletes the slash and the text typed after it, such as `/he`. The rest of the line stays. */
function removeSlashQuery(ctx: Ctx): void {
  const view = ctx.get(editorViewCtx);
  const { $from } = view.state.selection;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const slash = before.lastIndexOf("/");
  if (slash < 0) return;
  view.dispatch(view.state.tr.delete($from.start() + slash, $from.pos));
}

/** Makes the block types of the slash menu change the current line in place, so the text after the slash is kept. */
export function keepTextInSlashMenu(builder: { build: () => { items: SlashItem[] }[] }): void {
  slashItems.length = 0;
  for (const group of builder.build()) {
    for (const item of group.items) {
      slashItems.push(item);
      const kind = IN_PLACE[item.key];
      if (!kind) continue;
      item.onRun = (ctx) => {
        removeSlashQuery(ctx);
        turnInto(ctx, kind);
      };
    }
  }
}

/**
 * Typing `/` at the start of a line that already has text opens a menu of block types.
 * Crepe shows its own slash menu only on a line where nothing follows the cursor.
 * The text typed after the slash filters the menu. Choosing a type removes the slash and that
 * text, and changes the line in place.
 */
export const slashInPlace = $prose((ctx) => {
  const choices: [Kind, string][] = [
    ["text", "Text"],
    ["h1", "Heading 1"],
    ["h2", "Heading 2"],
    ["h3", "Heading 3"],
    ["bullet-list", "Bulleted list"],
    ["ordered-list", "Numbered list"],
    ["task-list", "Checklist"],
    ["quote", "Blockquote"],
    ["code", "Code block"],
  ];
  /** The position of the slash while the menu is in use. */
  let slashAt: number | undefined;
  let shownQuery: string | undefined;

  const end = () => {
    slashAt = undefined;
    shownQuery = undefined;
    closeMenu();
  };

  /** Shows the choices that match the text after the slash, or ends the menu when none match. */
  const refresh = (view: EditorView) => {
    if (slashAt === undefined) return;
    const { from, empty } = view.state.selection;
    const doc = view.state.doc;
    if (!empty || from <= slashAt || slashAt >= doc.content.size) return end();
    const typed = doc.textBetween(slashAt, from, undefined, "\ufffc");
    if (!typed.startsWith("/") || /\s/.test(typed)) return end();
    const query = typed.slice(1).toLowerCase();
    if (query === shownQuery && isMenuOpen()) return;
    const matches = choices.filter(([kind, label]) => label.toLowerCase().includes(query) || kind.includes(query));
    if (!matches.length) return end();
    shownQuery = query;
    const caret = view.coordsAtPos(slashAt + 1);
    const anchor = new DOMRect(caret.left, caret.top, 0, caret.bottom - caret.top);
    const current = blockKind(view.state);
    openMenu(
      anchor,
      matches.map(([kind, label]) => ({
        label,
        icon: BLOCK_ICONS[kind],
        checked: kind === current,
        onSelect: () => {
          const start = slashAt;
          slashAt = undefined;
          shownQuery = undefined;
          if (start !== undefined) view.dispatch(view.state.tr.delete(start, view.state.selection.from));
          turnInto(ctx, kind);
        },
      })),
    );
  };

  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const { $from } = view.state.selection;
        const name = $from.parent.type.name;
        const atStart = text === "/" && from === to && $from.parentOffset === 0 && $from.parent.content.size > 0;
        if (!atStart || (name !== "paragraph" && name !== "heading")) return false;
        // The slash is typed first. The menu opens when it is in the text.
        setTimeout(() => {
          if (view.state.doc.textBetween(from, Math.min(from + 1, view.state.doc.content.size), undefined, "\ufffc") !== "/") return;
          slashAt = from;
          shownQuery = undefined;
          refresh(view);
        }, 0);
        return false;
      },
    },
    view: () => ({
      update(view) {
        // A menu that was closed with Escape or a click ends the filtering.
        if (slashAt !== undefined && !isMenuOpen() && shownQuery !== undefined) slashAt = undefined;
        refresh(view);
      },
    }),
  });
});

/**
 * The plus button next to a block opens the menu of block types without adding anything yet.
 * Choosing an item adds an empty line below the block and turns it into that type.
 * Crepe adds the empty line first, which shows a line before the type is chosen.
 */
export function setupPlusMenu(root: HTMLElement, run: <T>(fn: (ctx: Ctx) => T) => T | undefined): void {
  document.addEventListener(
    "pointerup",
    (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>(".milkdown-block-handle .operation-item.add");
      if (!button || !root.isConnected || !slashItems.length) return;
      e.preventDefault();
      e.stopPropagation();
      button.classList.remove("active");
      const rect = button.getBoundingClientRect();
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        if (!view.editable) return;
        const content = view.dom.getBoundingClientRect();
        const hit = view.posAtCoords({ left: content.left + 12, top: (rect.top + rect.bottom) / 2 });
        if (!hit) return;
        const $pos = view.state.doc.resolve(hit.pos);
        const after = $pos.depth >= 1 ? $pos.after(1) : $pos.pos;
        const byKey = new Map(slashItems.map((item) => [item.key, item]));
        const entries: MenuEntry[] = [];
        for (const key of SLASH_ORDER) {
          if (key === null) {
            if (entries.length && entries[entries.length - 1] !== "separator") entries.push("separator");
            continue;
          }
          const item = byKey.get(key);
          if (!item) continue;
          entries.push({
            label: SLASH_LABELS[key] ?? item.label,
            icon: BLOCK_ICONS[key] ?? item.icon,
            onSelect: () => {
              run((inner) => {
                const v = inner.get(editorViewCtx);
                let tr = v.state.tr.insert(after, paragraphSchema.type(inner).create());
                tr = tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)));
                v.dispatch(tr.scrollIntoView());
                v.focus();
                item.onRun?.(inner);
              });
            },
          });
        }
        while (entries[entries.length - 1] === "separator") entries.pop();
        openMenu(button, entries);
      });
    },
    true,
  );
}

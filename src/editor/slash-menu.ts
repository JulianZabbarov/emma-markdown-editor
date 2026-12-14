/**
 * The slash menu in the style of Linear: one compact list with icons, labels,
 * Markdown shortcut hints on the right and separators between sections.
 */
import type { BlockEditFeatureConfig, SlashMenuRenderContext, SlashMenuRenderer, SlashMenuState } from "@milkdown/crepe/feature/block-edit";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { clearTextInCurrentBlockCommand, codeBlockSchema, setBlockTypeCommand } from "@milkdown/kit/preset/commonmark";

type MenuItem = SlashMenuState["groups"][number]["items"][number];

const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const BLOCK_ICONS: Record<string, string> = {
  h1: svg('<path d="M2.5 3.5v9M8 3.5v9M2.5 8H8M11 6.5l2-1.5v7.5"/>'),
  h2: svg('<path d="M2 3.5v9M7 3.5v9M2 8h5M10 6.5a1.8 1.8 0 0 1 3.5.5c0 1.5-3.5 3-3.5 5.5h3.5"/>'),
  h3: svg('<path d="M2 3.5v9M7 3.5v9M2 8h5M10 5.5h3.5L11.5 8a2 2 0 1 1-1.5 3.5"/>'),
  "bullet-list": svg('<circle cx="3" cy="4.5" r=".9" fill="currentColor"/><circle cx="3" cy="8" r=".9" fill="currentColor"/><circle cx="3" cy="11.5" r=".9" fill="currentColor"/><path d="M6 4.5h7.5M6 8h7.5M6 11.5h7.5"/>'),
  "ordered-list": svg('<path d="M2.5 3.5l1-.5v3M2.5 9.5h1.5l-1.5 2h1.5M6.5 4.5h7M6.5 8h7M6.5 11.5h7"/>'),
  "task-list": svg('<rect x="2" y="2.5" width="4.5" height="4.5" rx="1"/><path d="m2.8 11 1 1 1.8-2M8.5 4.8h5.5M8.5 11h5.5"/>'),
  quote: svg('<path d="M3 3v10M6 5h7.5M6 8h7.5M6 11h5"/>'),
  code: svg('<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>'),
  diagram: svg('<rect x="1.5" y="2.5" width="5" height="4" rx="1"/><rect x="9.5" y="9.5" width="5" height="4" rx="1"/><path d="M4 6.5v4.5h5.5"/>'),
  table: svg('<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M2 10h12M6.5 6.5v7"/>'),
  divider: svg('<path d="M2 8h12"/>'),
  text: svg('<path d="M3 4V3h10v1M8 3v10M6 13h4"/>'),
};

/** The Markdown shortcut for each item, shown on the right like in Linear. */
const HINTS: Record<string, string> = {
  h1: "#",
  h2: "##",
  h3: "###",
  "bullet-list": "-",
  "ordered-list": "1.",
  "task-list": "[]",
  quote: ">",
  code: "```",
  table: "|--",
  divider: "---",
};

/** The order of the items. A null entry marks a separator. */
export const ORDER: (string | null)[] = ["h1", "h2", "h3", null, "bullet-list", "ordered-list", "task-list", null, "quote", "code", "diagram", "table", "divider", null, "text"];

export const LABELS: Record<string, string> = {
  text: "Text",
  "bullet-list": "Bulleted list",
  "ordered-list": "Numbered list",
  "task-list": "Checklist",
  quote: "Blockquote",
  code: "Code block",
  table: "Table",
  divider: "Divider",
};

/** Renders the menu into the container that Crepe positions under the cursor. */
function renderMenu(context: SlashMenuRenderContext): SlashMenuRenderer {
  const root = document.createElement("div");
  root.className = "emma-slash";
  context.container.append(root);
  root.addEventListener("pointerdown", (e) => e.preventDefault());

  let items: MenuItem[] = [];
  let active = 0;
  let shown = false;

  const highlight = (index: number, scroll: boolean) => {
    active = Math.max(0, Math.min(items.length - 1, index));
    root.querySelectorAll<HTMLElement>(".emma-slash-item").forEach((el, i) => {
      el.classList.toggle("active", i === active);
      if (i === active && scroll) el.scrollIntoView({ block: "nearest" });
    });
  };

  const onKey = (e: KeyboardEvent) => {
    if (!shown) return;
    const keys: Record<string, () => void> = {
      ArrowDown: () => highlight(active + 1, true),
      ArrowUp: () => highlight(active - 1, true),
      Enter: () => items[active] && context.run(items[active]),
      Tab: () => items[active] && context.run(items[active]),
      Escape: () => context.hide(),
    };
    const action = keys[e.key];
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
  window.addEventListener("keydown", onKey, { capture: true });

  return {
    update(state: SlashMenuState) {
      shown = state.show;
      if (!shown) return;
      const byKey = new Map(state.groups.flatMap((g) => g.items).map((item) => [item.key, item]));
      const known = new Set(ORDER.filter(Boolean) as string[]);
      const extra = [...byKey.keys()].filter((k) => !known.has(k));
      const order = [...ORDER, ...(extra.length ? [null, ...extra] : [])];
      items = [];
      let html = "";
      let pendingSeparator = false;
      for (const key of order) {
        if (key === null) {
          pendingSeparator = html !== "";
          continue;
        }
        const item = byKey.get(key);
        if (!item) continue;
        if (pendingSeparator) html += `<div class="emma-slash-sep"></div>`;
        pendingSeparator = false;
        const hint = HINTS[key] ? `<span class="emma-slash-hint">${HINTS[key]}</span>` : "";
        html += `<div class="emma-slash-item" data-i="${items.length}"><span class="emma-slash-icon">${BLOCK_ICONS[key] ?? item.icon}</span><span class="emma-slash-label">${LABELS[key] ?? item.label}</span>${hint}</div>`;
        items.push(item);
      }
      root.innerHTML = html;
      root.querySelectorAll<HTMLElement>(".emma-slash-item").forEach((el) => {
        const index = Number(el.dataset.i);
        el.addEventListener("pointermove", () => highlight(index, false));
        el.addEventListener("click", () => context.run(items[index]));
      });
      highlight(0, true);
    },
    destroy() {
      window.removeEventListener("keydown", onKey, { capture: true });
      root.remove();
    },
  };
}

const SAMPLE_DIAGRAM = "flowchart LR\n    A[Start] --> B[Next step]";

/** Slash menu settings for Crepe: Linear's items, a Diagram item and the custom renderer. */
export const slashMenuConfig: BlockEditFeatureConfig = {
  textGroup: { h4: null, h5: null, h6: null, text: { label: "Text" } },
  advancedGroup: { image: null, math: null },
  buildMenu: (builder) => {
    builder.getGroup("advanced").addItem("diagram", {
      label: "Diagram",
      icon: BLOCK_ICONS.diagram,
      onRun: (ctx) => {
        const commands = ctx.get(commandsCtx);
        commands.call(clearTextInCurrentBlockCommand.key);
        commands.call(setBlockTypeCommand.key, { nodeType: codeBlockSchema.type(ctx), attrs: { language: "mermaid" } });
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.insertText(SAMPLE_DIAGRAM));
      },
    });
  },
  renderMenu,
};

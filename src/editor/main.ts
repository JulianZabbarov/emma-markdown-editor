/**
 * Webview entry point of the emma editor.
 *
 * The body of the Markdown file is edited in a WYSIWYG editor (Milkdown Crepe).
 * The YAML header is shown as a properties panel and can be edited as YAML.
 * Every change goes to the extension, which writes it to the file.
 */
import { arrowNav, selectedDiagramCode } from "./arrow-nav";
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { redo, undo } from "@milkdown/kit/prose/history";
import type { EditorView } from "@milkdown/kit/prose/view";
import { EditorView as CodeView } from "@codemirror/view";
import "@milkdown/crepe/theme/common/prosemirror.css";
import "@milkdown/crepe/theme/common/reset.css";
import "@milkdown/crepe/theme/common/block-edit.css";
import "@milkdown/crepe/theme/common/code-mirror.css";
import "@milkdown/crepe/theme/common/cursor.css";
import "@milkdown/crepe/theme/common/image-block.css";
import "@milkdown/crepe/theme/common/link-tooltip.css";
import "@milkdown/crepe/theme/common/list-item.css";
import "@milkdown/crepe/theme/common/placeholder.css";
import "@milkdown/crepe/theme/common/toolbar.css";
import "@milkdown/crepe/theme/common/table.css";
import "@milkdown/crepe/theme/frame-dark.css";
import "./editor.css";
import { STATUS_ICONS, parseHeader, rawScalar, renderHeaderHtml, setHeaderValue, tagList } from "../header";
import { headerBlock, headerYaml, keepTrailing, splitDocument } from "../sync";
import { type DiagramBlockActions, handleDiagramClick, renderDiagram, setDiagramCache, themeKey } from "./diagram";
import { setOutlineSectionOpener, setupOutline } from "./outline";
import { slashMenuConfig } from "./slash-menu";
import { blockToolbarItems, keepTextInSlashMenu, setupPlusMenu, slashInPlace } from "./block-menu";
import { cellListsPlugin, configureCellEnter } from "./cell-lists";
import { sectionDrag } from "./section-drag";
import { headingBackspaceKeymap } from "./heading-backspace";
import { handleOffset, handlePlacement, setupBlockHandle } from "./block-handle";
import { setupHeaderCaret } from "./header-caret";
import { revealAnchor, setupLinkPill } from "./link-pill";
import { setupTooltips } from "./tooltip";
import { findPlugin, setupFind } from "./find";
import { setupTableTools } from "./table-tools";
import { ICONS } from "./icons";
import { CHECKBOX_CHECKED, CHECKBOX_UNCHECKED } from "../shared";
import { collapsible, configureCollapsibleHeading, isCollapsibleActive, isInHeading, runToggleCollapsible } from "./collapsible";
import { toast } from "./toast";
import { vscode } from "./host";
import { setMascot } from "./mascot";
import { setupUndo } from "./undo";
import { setupChat } from "./chat";
import { type EditorSelection, selectionLines } from "../chat-selection";
import { reviewPlugin, setupReview } from "./review-view";

const app = document.getElementById("app") as HTMLElement;
const headerEl = document.getElementById("header") as HTMLElement;
setupHeaderCaret(headerEl);

/** The text that the editor and the file agree on. */
let head = "";
let body = "";
let crepe: Crepe | undefined;
let sendTimer: number | undefined;
let showYaml = false;
/**
 * True while a text from outside is set in the editor. A code block whose code changes scrolls its
 * selection into view a frame later, which made the page jump when an agent changed a file; the code blocks stay still meanwhile.
 */
let quietCodeScroll = false;

function currentText(): string {
  return head + body;
}

function postText(): void {
  vscode.postMessage({ type: "edit", text: currentText() });
}

// ---------- Header ----------

/** Draws the document header. A file without a YAML header block shows no header, only its Markdown. */
function renderHeader(): void {
  headerEl.hidden = !head;
  if (!head) {
    headerEl.innerHTML = "";
    return;
  }
  // The YAML button is the same element in both views, so that it stays at the same place.
  headerEl.innerHTML = renderHeaderHtml(head, showYaml);
  if (showYaml) headerEl.querySelector(".meta-yaml")?.append(yamlEditor());
}

/** Writes one header value to the file and shows the new header. */
function setValue(key: string, value: string | string[]): void {
  const next = headerBlock(setHeaderValue(headerYaml(head), key, value));
  if (next !== head) {
    head = next;
    postText();
  }
  renderHeader();
}

/** Replaces a pill with a text field. Enter or leaving the field saves the value. Escape cancels. */
function editInline(target: HTMLElement, initial: string, save: (value: string) => void): void {
  const input = document.createElement("input");
  input.className = "pill-input";
  input.value = initial;
  input.spellcheck = false;
  // The field starts as wide as the text it replaces, so that nothing moves when editing starts.
  const text = target.querySelector<HTMLElement>(".pill-text");
  const startWidth = Math.ceil((text ?? target).getBoundingClientRect().width);
  const fit = () => {
    input.style.width = "0";
    input.style.width = `${Math.max(startWidth, input.scrollWidth + 2)}px`;
  };
  input.style.width = `${startWidth}px`;
  if (text) text.replaceWith(input);
  else target.append(input);
  target.classList.add("editing");
  fit();
  let done = false;
  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    if (keep && input.value.trim() !== initial) save(input.value.trim());
    else renderHeader();
  };
  input.addEventListener("input", fit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
  input.focus();
  input.select();
}

/** Opens a small menu under `anchor` to choose the status. */
function openStatusMenu(anchor: HTMLElement): void {
  document.querySelector(".emma-menu")?.remove();
  const current = anchor.dataset.raw ?? "";
  const menu = document.createElement("div");
  menu.className = "emma-menu";
  const values = Object.keys(STATUS_ICONS);
  menu.innerHTML = values
    .map(
      (v) =>
        `<div class="emma-menu-item status-${v}${v === current ? " active" : ""}" data-value="${v}"><span class="pill-icon">${STATUS_ICONS[v]}</span>` +
        `<span class="emma-menu-label">${v.charAt(0).toUpperCase() + v.slice(1)}</span>${v === current ? '<span class="emma-menu-check">✓</span>' : ""}</div>`,
    )
    .join("");
  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${rect.left + window.scrollX}px`;
  menu.style.top = `${rect.bottom + window.scrollY + 6}px`;
  document.body.append(menu);
  let active = Math.max(values.indexOf(current), 0);
  const items = [...menu.querySelectorAll<HTMLElement>(".emma-menu-item")];
  const highlight = () => items.forEach((el, i) => el.classList.toggle("hover", i === active));
  highlight();
  const close = () => {
    menu.remove();
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("mousedown", onOutside, true);
  };
  const choose = (value: string) => {
    close();
    if (value !== current) setValue("status", value);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") active = (active + (e.key === "ArrowDown" ? 1 : values.length - 1)) % values.length;
    else if (e.key === "Enter") choose(values[active]);
    else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
    highlight();
  };
  const onOutside = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };
  menu.addEventListener("click", (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>(".emma-menu-item");
    if (item) choose(item.dataset.value ?? "");
  });
  menu.addEventListener("mousemove", (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>(".emma-menu-item");
    if (item) {
      active = items.indexOf(item);
      highlight();
    }
  });
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("mousedown", onOutside, true);
}

headerEl.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest(".yaml-toggle")) {
    showYaml = !showYaml;
    vscode.setState({ showYaml });
    renderHeader();
    return;
  }
  if (target.closest(".pill-input")) return;
  const el = target.closest<HTMLElement>(".pill.editable");
  if (!el) return;
  e.preventDefault();
  const key = el.dataset.key ?? "";
  const kind = el.dataset.kind;
  if (kind === "status") openStatusMenu(el);
  else editInline(el, el.dataset.raw ?? "", (value) => setValue(key, value));
});

headerEl.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  if (target.matches(".pill.editable") && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    target.click();
    return;
  }
  if (!target.matches("[contenteditable][data-key]")) return;
  if (e.key === "Enter") {
    e.preventDefault();
    target.blur();
  } else if (e.key === "Escape") {
    e.preventDefault();
    target.dataset.cancel = "1";
    target.blur();
  }
});

/** Where the pointer last went down in the header, so a field that is drawn again can get the cursor at that point. */
let headerPointer: { x: number; y: number } | null = null;
headerEl.addEventListener("pointerdown", (e) => (headerPointer = { x: e.clientX, y: e.clientY }), true);

/**
 * Gives the focus back to the header field `key` after the header was drawn again.
 * The cursor goes to the point of the last click in the field, or else to the end of its text.
 */
function refocusField(key: string): void {
  const field = headerEl.querySelector<HTMLElement>(`[contenteditable][data-key="${CSS.escape(key)}"]`);
  if (!field) return;
  field.focus();
  const range = headerPointer ? document.caretRangeFromPoint(headerPointer.x, headerPointer.y) : null;
  const selection = getSelection();
  if (!selection) return;
  if (range && field.contains(range.startContainer)) {
    selection.removeAllRanges();
    selection.addRange(range);
  } else {
    selection.selectAllChildren(field);
    selection.collapseToEnd();
  }
}

// The title and the description save when they lose focus.
// The header is then drawn again. A header field that gets the focus at the same time keeps it.
headerEl.addEventListener("focusout", (e) => {
  const target = e.target as HTMLElement;
  if (!target.matches("[contenteditable][data-key]")) return;
  const nextField = (e.relatedTarget as HTMLElement | null)?.closest<HTMLElement>("#header [contenteditable][data-key]");
  const nextKey = nextField && nextField !== target ? nextField.dataset.key : undefined;
  saveField(target);
  if (nextKey !== undefined) refocusField(nextKey);
});

/** Saves the value of a header field that lost the focus, and draws the header again. */
function saveField(target: HTMLElement): void {
  const key = target.dataset.key ?? "";
  const value = (target.textContent ?? "").replace(/\s+/g, " ").trim();
  const data = parseHeader(headerYaml(head)).data;
  // A list field such as the tags is written as text with commas.
  const list = target.dataset.list ? tagList(data?.[key]) : undefined;
  const old = list ? list.join(", ") : rawScalar(data?.[key]);
  const next = list ? (target.textContent ?? "").split(",").map((t) => t.trim()).filter(Boolean) : undefined;
  if (target.dataset.cancel || (next ? next.join(", ") : value) === (old ?? "")) {
    renderHeader();
    return;
  }
  setValue(key, next ?? value);
}

function yamlEditor(): HTMLElement {
  const area = document.createElement("textarea");
  area.className = "yaml-editor";
  area.spellcheck = false;
  area.value = headerYaml(head);
  const fit = () => {
    // Collapsing the field to measure it can change the scroll position, so the position is restored.
    const scrollY = window.scrollY;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + 2}px`;
    if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
  };
  requestAnimationFrame(fit);
  let timer: number | undefined;
  area.addEventListener("input", () => {
    fit();
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      head = headerBlock(area.value);
      postText();
      const error = parseHeader(area.value).error;
      area.classList.toggle("invalid", !!error);
      area.title = error ?? "";
    }, 300);
  });
  area.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      document.execCommand("insertText", false, "  ");
    }
  });
  return area;
}

// ---------- Body editor ----------

function scheduleSend(): void {
  clearTimeout(sendTimer);
  sendTimer = window.setTimeout(() => {
    // While changes wait for review, the editor is read-only and the text changes only through the review.
    if (!crepe || review.active) return;
    const next = keepTrailing(crepe.getMarkdown(), body);
    if (next === body) return;
    body = next;
    // An edit of the user's own: Cmd+Z now undoes the edit, not an earlier accept or reject.
    review.forget();
    postText();
    setupOutline(app);
  }, 200);
}

/** Shows the block handle (the plus and the six dots) only when the pointer is near the start of a line. */
function setupHandleVisibility(root: HTMLElement): void {
  const reach = 64;
  const update = (e: PointerEvent) => {
    const content = root.querySelector<HTMLElement>(".ProseMirror");
    if (!content) return;
    const left = content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft || "0");
    document.body.classList.toggle("emma-near-start", e.clientX <= left + reach);
  };
  document.addEventListener("pointermove", update);
  document.documentElement.addEventListener("pointerleave", () => document.body.classList.remove("emma-near-start"));
}

/** The toolbar button that makes a heading collapsible. It shows only while the selection is in a heading. */
const collapsibleToolbarItem = {
  icon: ICONS.collapsible,
  label: "Collapsible heading",
  active: (ctx: Parameters<typeof runToggleCollapsible>[0]) => {
    const state = ctx.get(editorViewCtx).state;
    document.body.classList.toggle("emma-selection-in-heading", isInHeading(state));
    return isCollapsibleActive(state);
  },
  onRun: runToggleCollapsible,
};

async function createEditor(markdown: string): Promise<void> {
  crepe = new Crepe({
    root: app,
    defaultValue: markdown,
    preserveSource: true,
    features: {
      [Crepe.Feature.Latex]: false,
      [Crepe.Feature.AI]: false,
      [Crepe.Feature.TopBar]: false,
      [Crepe.Feature.ImageBlock]: true,
    },
    featureConfigs: {
      // Checklist boxes with a thin outline, the same as in the static view.
      [Crepe.Feature.ListItem]: { checkBoxUncheckedIcon: CHECKBOX_UNCHECKED, checkBoxCheckedIcon: CHECKBOX_CHECKED },
      [Crepe.Feature.CodeMirror]: {
        extensions: [CodeView.scrollHandler.of(() => quietCodeScroll)],
        previewOnlyByDefault: true,
        previewLabel: "Diagram",
        previewLoading: "Rendering diagram…",
        previewToggleIcon: () => ICONS.code,
        previewToggleText: () => " ",
        copyText: " ",
        copyIcon: ICONS.copy,
        expandIcon: ICONS.chevronDown,
        onCopy: () => toast("Code copied to clipboard"),
        renderPreview: (language: string, content: string, apply: (value: null | string | HTMLElement) => void) => {
          if (language.toLowerCase() !== "mermaid") return null;
          void renderDiagram(content).then(apply);
          return undefined;
        },
      },
      [Crepe.Feature.Placeholder]: { text: "Type / for commands", mode: "block" },
      [Crepe.Feature.BlockEdit]: {
        ...slashMenuConfig,
        // The handle of a text block sits on the first line of text, also for list items.
        blockHandle: { getPlacement: handlePlacement, getOffset: handleOffset },
        buildMenu: (builder) => {
          slashMenuConfig.buildMenu?.(builder);
          keepTextInSlashMenu(builder);
        },
      },
      [Crepe.Feature.Toolbar]: {
        // The block type buttons come first, followed by the default groups.
        buildToolbar: (builder) => {
          const defaults = builder.build();
          builder.clear();
          const blocks = builder.addGroup("block", "Block");
          for (const [key, item] of Object.entries(blockToolbarItems())) blocks.addItem(key, item);
          for (const group of defaults) {
            const next = builder.addGroup(group.key, group.label);
            for (const { key, ...item } of group.items as (Record<string, unknown> & { key: string })[]) {
              next.addItem(key, item as never);
              // The button for collapsible sections comes right after the link button.
              if (key === "link") next.addItem("collapsible", collapsibleToolbarItem);
            }
          }
        },
      },
    },
  });
  crepe.editor.config(configureCellEnter).config(configureCollapsibleHeading).use(collapsible).use(cellListsPlugin()).use(slashInPlace).use(sectionDrag).use(headingBackspaceKeymap).use(arrowNav).use(findPlugin).use(reviewPlugin);
  crepe.on((listener) => listener.markdownUpdated(() => scheduleSend()));
  await crepe.create();
  // The editor replaces the static HTML that the page showed while the editor loaded.
  app.querySelector(":scope > .emma-static")?.remove();
  // The cursor moves into a heading in a closed section, and the section opens.
  setOutlineSectionOpener((heading) =>
    crepe?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const pos = view.posAtDOM(heading, 0);
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
    }),
  );
  setupOutline(app);
  setupHandleVisibility(app);
  setupPlusMenu(app, (fn) => (crepe ? crepe.editor.action(fn) : undefined));
  setupBlockHandle((fn) => (crepe ? crepe.editor.action(fn) : undefined));
  setupLinkPill((fn) => (crepe ? crepe.editor.action(fn) : undefined), app);
  setupTooltips();
  setupFind((fn) => (crepe ? crepe.editor.action((ctx) => fn(ctx.get(editorViewCtx))) : undefined));
}

/** Runs `fn` with the code block node whose element contains `element`. */
function withBlock(element: HTMLElement, fn: (view: EditorView, node: ProseNode, pos: number) => void): boolean {
  const block = element.closest(".milkdown-code-block");
  if (!crepe || !block || !block.isConnected) return false;
  let found = false;
  crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.state.doc.descendants((node, pos) => {
      if (found) return false;
      if (view.nodeDOM(pos) === block) {
        found = true;
        fn(view, node, pos);
        return false;
      }
      return true;
    });
  });
  return found;
}

const blockActions: DiagramBlockActions = {
  getCode(card) {
    let code: string | null = null;
    withBlock(card, (_view, node) => {
      code = node.textContent;
    });
    return code;
  },
  setCode(card, code) {
    withBlock(card, (view, node, pos) => {
      const from = pos + 1;
      const to = pos + node.nodeSize - 1;
      const tr = code ? view.state.tr.replaceWith(from, to, view.state.schema.text(code)) : view.state.tr.delete(from, to);
      view.dispatch(tr);
    });
  },
  remove(card) {
    const removed = withBlock(card, (view, node, pos) => view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize)));
    if (removed) toast(/Mac/.test(navigator.platform) ? "Diagram deleted. Press ⌘Z to undo." : "Diagram deleted. Press Ctrl+Z to undo.");
  },
};

/** Applies text from the file. The editor changes only when the file differs from what it shows. */
async function receive(text: string, baseline?: string | null): Promise<void> {
  // A new text from outside (an agent, another tool): an earlier accept or reject can no longer be undone on top of it.
  if (crepe && text !== currentText()) review.forget();
  const restoreScroll = keepScroll();
  await show(text, baseline !== undefined && baseline !== null);
  if (baseline !== undefined) review.set(baseline);
  else review.update();
  restoreScroll();
}

/**
 * Remembers where the blocks in view are, and returns a function that scrolls them back to the same place.
 * Setting a new text in the editor moves the scroll position, and marks of a review make the text above longer,
 * so without this the text under the reader jumps when an agent changes the file.
 */
function keepScroll(): () => void {
  const blocks = [...app.querySelectorAll<HTMLElement>(".ProseMirror > *")];
  const anchors = blocks
    .map((el) => ({ el, top: el.getBoundingClientRect().top }))
    .filter((a, i) => a.top + blocks[i].offsetHeight > 0)
    .slice(0, 8);
  const scrolled = window.scrollY > 0;
  return () => {
    if (!scrolled) return;
    const anchor = anchors.find((a) => a.el.isConnected);
    if (anchor) window.scrollBy(0, anchor.el.getBoundingClientRect().top - anchor.top);
  };
}

/**
 * Shows a text in the header and the editor. With `outsideHistory`, Cmd+Z in the editor does not undo the
 * change: changes that wait for review, and accepts and rejects, are undone by the review itself.
 */
async function show(text: string, outsideHistory = false): Promise<void> {
  if (crepe && text === currentText()) return;
  const parts = splitDocument(text);
  if (parts.head !== head || !crepe) {
    head = parts.head;
    renderHeader();
  }
  if (!crepe) {
    body = parts.body;
    await createEditor(parts.body);
    return;
  }
  if (parts.body !== body) {
    body = parts.body;
    quietCodeScroll = true;
    // The code blocks scroll in their measure step, in the next animation frame or the one after.
    requestAnimationFrame(() => requestAnimationFrame(() => (quietCodeScroll = false)));
    crepe.setMarkdown(parts.body, { addToHistory: !outsideHistory });
    setupOutline(app);
  }
}

// ---------- Diagram buttons ----------

for (const type of ["mousedown", "click", "dblclick"] as const) {
  app.addEventListener(
    type,
    (e) => {
      const onButton = (e.target as HTMLElement).closest(".emma-diagram button");
      if (type === "mousedown") {
        // Keep the editor selection when a diagram button is pressed.
        if (onButton) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      handleDiagramClick(e, blockActions);
    },
    true,
  );
}

// ---------- Table handles ----------

// Crepe shows a column handle and a row handle for the cell under the pointer. Only one shows:
// the column handle in the header row, the row handle in the other rows.
app.addEventListener("mousemove", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest(".cell-handle, .line-handle")) return;
  const block = target.closest<HTMLElement>(".milkdown-table-block");
  const cell = target.closest("th, td");
  if (block && cell) block.dataset.emmaAxis = cell.tagName === "TH" ? "col" : "row";
});

// Near the edge of a cell, Crepe hides the column and row handles and shows its own line tools, which this editor hides.
// The pointer crosses that edge on its way to a handle, so the handle often disappeared before the pointer reached it.
// A pointer move near a cell edge is passed on with its position moved just inside the cell, so the handles stay.
const CELL_EDGE = 9;
app.addEventListener(
  "pointermove",
  (e) => {
    if (!e.isTrusted) return;
    const target = e.target as HTMLElement;
    if (target.closest(".cell-handle, .line-handle")) return;
    const cell = target.closest<HTMLElement>(".milkdown-table-block th, .milkdown-table-block td");
    if (!cell) return;
    const r = cell.getBoundingClientRect();
    const clamp = (v: number, lo: number, hi: number): number => (hi < lo ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
    const x = clamp(e.clientX, r.left + CELL_EDGE, r.right - CELL_EDGE);
    const y = clamp(e.clientY, r.top + CELL_EDGE, r.bottom - CELL_EDGE);
    if (x === e.clientX && y === e.clientY) return;
    e.stopPropagation();
    target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: e.pointerId, pointerType: e.pointerType, buttons: e.buttons }));
  },
  true,
);

// The browser draws its own image of a dragged handle, and that image follows the pointer in every direction.
/** Distance in pixels that the pointer moves before a column or a row preview follows it. */
const TABLE_DRAG_DEAD_ZONE = 6;
/** A column or a row drag: where the pointer started, the axis, the table and the index of the dragged column or row. */
type TableDrag = { x: number; y: number; axis: "col" | "row"; table: HTMLTableElement | null; index: number };

/** The running column or row drag, or null when no such drag runs. */
let tableDragStart: TableDrag | null = null;

/** Returns the index of the column (or row) of `table` under the point, or -1. */
function tablePartAt(table: HTMLTableElement, axis: "col" | "row", x: number, y: number): number {
  const parts = axis === "col" ? Array.from(table.rows[0]?.cells ?? []) : Array.from(table.rows);
  return parts.findIndex((part) => {
    const r = part.getBoundingClientRect();
    return axis === "col" ? x >= r.left && x < r.right : y >= r.top && y < r.bottom;
  });
}

/** Puts the drag preview of column (or row) `index` where the table puts it for a pointer at (x, y): centered on the pointer along the axis of the drag. */
function placeTablePreview(preview: HTMLElement, table: HTMLTableElement, axis: "col" | "row", index: number, x: number, y: number): void {
  const root = table.tBodies[0] ?? table;
  const parent = root.offsetParent as HTMLElement | null;
  const part = axis === "col" ? table.rows[0]?.cells[index] : table.rows[index];
  if (!parent || !part) return;
  const box = root.getBoundingClientRect();
  const size = part.getBoundingClientRect();
  if (axis === "col") {
    preview.style.top = `${parent.offsetTop}px`;
    preview.style.left = `${x + parent.offsetLeft - box.left - size.width / 2}px`;
  } else {
    preview.style.left = `${parent.offsetLeft}px`;
    preview.style.top = `${y + parent.offsetTop - box.top - size.height / 2}px`;
  }
}

// The table already shows a preview that moves along one axis, so the browser image is hidden.
// The image is a transparent GIF that is loaded and placed in the page, because an image that is not ready makes the browser show a globe.
const emptyDragImage = new Image(2, 2);
emptyDragImage.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
Object.assign(emptyDragImage.style, { position: "fixed", top: "-10px", left: "-10px", opacity: "0", pointerEvents: "none" });
document.body.append(emptyDragImage);
app.addEventListener(
  "dragstart",
  (e) => {
    if (!(e.target as HTMLElement).closest?.('.cell-handle[data-role="col-drag-handle"], .cell-handle[data-role="row-drag-handle"]')) return;
    e.dataTransfer?.setDragImage(emptyDragImage, 0, 0);
    // The drop line of the editor stays hidden while a column or a row moves.
    document.body.classList.add("emma-table-drag");
    const handle = (e.target as HTMLElement).closest(".cell-handle") as HTMLElement;
    const block = handle.closest(".milkdown-table-block");
    const table = Array.from(block?.querySelectorAll("table") ?? []).find((t) => !t.closest(".drag-preview")) ?? null;
    const axis = handle.dataset.role === "col-drag-handle" ? "col" : "row";
    const index = table ? tablePartAt(table, axis, e.clientX, e.clientY) : -1;
    tableDragStart = { x: e.clientX, y: e.clientY, axis, table, index };
    // The preview starts where the first move puts it, so it does not jump when the pointer moves.
    const preview = block?.querySelector<HTMLElement>(".drag-preview");
    if (preview && table) placeTablePreview(preview, table, axis, index, e.clientX, e.clientY);
  },
  true,
);
for (const type of ["dragend", "drop"]) {
  document.addEventListener(
    type,
    () => {
      document.body.classList.remove("emma-table-drag", "emma-table-drag-home");
      tableDragStart = null;
    },
    true,
  );
}

// The table moves its preview on every dragover event of the window. Two kinds of events make the preview jump:
// events at (0, 0), which the browser sends at times, and small moves near the start, which switch the drop line
// between the two sides of the column. This listener runs first and keeps those events from the table.
window.addEventListener(
  "dragover",
  (e) => {
    const start = tableDragStart;
    if (!start) return;
    // Over the dragged column or row itself, a drop changes nothing, so the drop line stays hidden there.
    // Without this, the line jumps from one side of the column to the other when the pointer crosses the start point.
    const over = start.table && e.clientX !== 0 ? tablePartAt(start.table, start.axis, e.clientX, e.clientY) : -2;
    if (over !== -2) document.body.classList.toggle("emma-table-drag-home", over === start.index);
    const atOrigin = e.clientX === 0 && e.clientY === 0;
    const nearStart = Math.abs(e.clientX - start.x) < TABLE_DRAG_DEAD_ZONE && Math.abs(e.clientY - start.y) < TABLE_DRAG_DEAD_ZONE;
    if (!atOrigin && !nearStart) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);

// ---------- Table tools ----------

setupTableTools(app, () => crepe);

// ---------- Undo ----------

// Cmd+Z undoes and Cmd+Shift+Z (or Cmd+Y) redoes in the editor, also on German keyboards.
// After an accept or a reject, Cmd+Z undoes that decision. While changes wait for review, the editor is read-only and has nothing of its own to undo.
setupUndo((action) => {
  if (review.undo(action)) return true;
  if (review.active) return true;
  return (
    crepe?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const done = (action === "undo" ? undo : redo)(view.state, view.dispatch);
      if (done) view.focus();
      return done;
    }) ?? false
  );
});

// ---------- Add to chat ----------

/** The selection in the editor as blocks and text. In a code block, the selection of the code block counts. */
function editorSelection(target: EventTarget | null): EditorSelection | null {
  return (
    crepe?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { doc, selection } = view.state;
      // The editor keeps an empty paragraph at the end, which is not in the file.
      let count = doc.childCount;
      while (count > 1 && doc.child(count - 1).type.name === "paragraph" && doc.child(count - 1).content.size === 0) count--;
      const block = (pos: number) => Math.min(count - 1, doc.resolve(Math.max(0, Math.min(pos, doc.content.size))).index(0));
      const code = target instanceof HTMLElement ? (target.closest(".cm-editor") as HTMLElement | null) : null;
      const cm = code ? CodeView.findFromDOM(code) : null;
      if (code && cm) {
        const index = block(view.posAtDOM(code, 0));
        const { from, to } = cm.state.selection.main;
        const text = from === to ? cm.state.doc.lineAt(from).text : cm.state.sliceDoc(from, to);
        return { fromBlock: index, toBlock: index, blockCount: count, text };
      }
      // Nothing selected: the paragraph or the heading of the cursor.
      const text = selection.empty ? selection.$from.parent.textContent : doc.textBetween(selection.from, selection.to, "\n", "\n");
      return { fromBlock: block(selection.from), toBlock: block(selection.empty ? selection.to : selection.to - 1), blockCount: count, text };
    }) ?? null
  );
}

/** Sends the selected lines to the extension, which adds them to the agent chat. */
function addSelectionToChat(target: EventTarget | null): void {
  const inHeader = target instanceof Node && headerEl.contains(target);
  const sel = inHeader ? null : editorSelection(target);
  const lines = sel && selectionLines(body, sel);
  if (!lines) {
    toast(inHeader ? "Select text in the document to add it to the chat" : "The selected text was not found in the file");
    return;
  }
  // The body starts after the lines of the YAML header.
  const offset = (head.match(/\n/g) ?? []).length;
  vscode.postMessage({ type: "addToChat", start: lines.start + offset, end: lines.end + offset });
}

// Cmd+L (Ctrl+L) adds the selected lines to the agent chat, as in the text editor of Cursor.
setupChat(addSelectionToChat);

// Cmd+C (Ctrl+C) on a selected diagram copies its mermaid code.
app.addEventListener(
  "copy",
  (e) => {
    const code = crepe?.editor.action((ctx) => selectedDiagramCode(ctx.get(editorViewCtx).state)) ?? null;
    if (code === null || !e.clipboardData) return;
    e.clipboardData.setData("text/plain", code);
    e.preventDefault();
    e.stopImmediatePropagation();
    toast("Diagram copied to clipboard");
  },
  true,
);

// ---------- Links ----------

// Links in the text: see link-pill.ts. Links in the header open with a plain click.
headerEl.addEventListener("click", (e) => {
  const link = (e.target as HTMLElement).closest("a[data-href]") as HTMLElement | null;
  if (!link) return;
  e.preventDefault();
  vscode.postMessage({ type: "openLink", href: link.dataset.href ?? "" });
});

/** Texts from the extension are handled one after the other, so the editor is created only once. */
let receiving: Promise<void> = Promise.resolve();
function enqueue(text: string, baseline?: string | null): void {
  receiving = receiving.then(() => receive(text, baseline)).catch((err: unknown) => console.error(err));
}

// ---------- Review of agent changes ----------

const review = setupReview({
  app,
  headerEl,
  withView: (fn) => crepe?.editor.action((ctx) => fn(ctx.get(editorViewCtx))),
  text: () => ({ head, body }),
  show: (text) => void show(text, true),
  setReadonly: (readonly) => crepe?.setReadonly(readonly),
  keepScroll,
});

window.addEventListener("message", (event: MessageEvent) => {
  const msg = event.data as { type: string; text?: string; enabled?: boolean; baseline?: string | null; anchor?: string };
  if ((msg.type === "init" || msg.type === "update") && typeof msg.text === "string") enqueue(msg.text, msg.baseline);
  if (msg.type === "mascot") showMascot(msg.enabled === true);
  // A link from another document points to a heading here. It scrolls into view once the text is in the editor.
  if (msg.type === "reveal" && typeof msg.anchor === "string") {
    const anchor = msg.anchor;
    receiving = receiving.then(() => revealAnchor((fn) => (crepe ? crepe.editor.action(fn) : undefined), anchor));
  }
  // The command "emma: Add Selection to Chat" asks for the selection.
  if (msg.type === "addToChat") addSelectionToChat(document.activeElement);
});

/** Shows or hides emma. Turning it off from its menu changes the setting for all editors. */
function showMascot(enabled: boolean): void {
  setMascot(enabled, () => vscode.postMessage({ type: "mascot", enabled: false }));
}

showYaml = Boolean((vscode.getState() as { showYaml?: boolean } | undefined)?.showYaml);

// The page holds the document text and the saved diagrams, so the editor starts without waiting for the extension.
interface InitialData {
  text: string;
  theme: string;
  diagrams: Record<string, string>;
  mascot?: boolean;
}
const initial = (() => {
  try {
    return JSON.parse(document.getElementById("emma-initial")?.textContent ?? "null") as InitialData | null;
  } catch {
    return null;
  }
})();
setDiagramCache(initial?.theme ?? "", initial?.diagrams ?? {}, (theme, source, svg) => vscode.postMessage({ type: "diagram", theme, source, svg }));
if (initial && typeof initial.text === "string") enqueue(initial.text);
showMascot(initial?.mascot === true);
vscode.postMessage({ type: "ready", theme: themeKey() });

/**
 * Links in the editor:
 * - A small pill above a link that the pointer rests on. It shows a short form of the target and has
 *   buttons to open, edit, copy and remove the link. A click on the target text edits the link too.
 * - The field for adding or changing a link. It opens at the place of the toolbar or of the pill, so
 *   the pop-up does not jump. It accepts any link that Milkdown accepts, relative paths included.
 * - Cmd+click (Ctrl+click) opens a link: headings in the same document scroll into view, other
 *   documents open in VS Code, web links open in the browser.
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import { linkTooltipAPI } from "@milkdown/kit/component/link-tooltip";
import type { Mark, Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { linkSchema, sanitizeLinkHref } from "@milkdown/kit/preset/commonmark";
import { findHeading, linkKind, shortLink, splitLink } from "../links";
import { vscode } from "./host";
import { ICONS } from "./icons";
import { toast } from "./toast";

type Run = <T>(fn: (ctx: Ctx) => T) => T | undefined;

/** The smallest width of the link field, in pixels. The field is wider than the pill when the pill is small. */
const FIELD_MIN_WIDTH = 320;

/** The height of the pill and the field, in pixels. */
const PILL_HEIGHT = 34;

/** Space between the link and the pill above it, in pixels. */
const PILL_GAP = 6;

/** Time in ms that the pointer rests on a link before the pill appears. */
const SHOW_DELAY = 250;

/** Time in ms that the pointer can be away from the link and the pill before the pill goes. */
const HIDE_DELAY = 250;

const isMac = /Mac/.test(navigator.platform);

/** The key that opens a link with a click, as the tooltips show it. */
const MOD_CLICK = isMac ? "⌘ Click" : "Ctrl Click";

/** Returns the visible toolbar, the element that the link field replaces when a new link is added. */
function toolbarRect(): DOMRect | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".milkdown-toolbar"))) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && getComputedStyle(el).display !== "none" && el.dataset.show !== "false") return rect;
  }
  return null;
}

/** Applies `href` as a link to the range, or inserts it as linked text when the range is empty. */
export function applyLink(ctx: Ctx, from: number, to: number, href: string): boolean {
  const link = sanitizeLinkHref(href);
  if (!link) return false;
  const view = ctx.get(editorViewCtx);
  const type = linkSchema.type(ctx);
  let tr = view.state.tr;
  if (from === to) {
    tr = tr.insertText(link, from).addMark(from, from + link.length, type.create({ href: link }));
    to = from + link.length;
  } else {
    tr = tr.removeMark(from, to, type).addMark(from, to, type.create({ href: link }));
  }
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to)).scrollIntoView());
  return true;
}

/** Returns the link mark at a position and the range of text that it covers, or null. */
function linkAt(ctx: Ctx, view: EditorView, pos: number): { mark: Mark; from: number; to: number } | null {
  const type = linkSchema.type(ctx);
  const $pos = view.state.doc.resolve(pos);
  const parent = $pos.parent;
  const index = $pos.index();
  const child = parent.maybeChild(index);
  const mark = child?.marks.find((m) => m.type === type);
  if (!child || !mark) return null;
  // Grow the range over the neighbours that carry the same link.
  let start = index;
  let end = index + 1;
  while (start > 0 && mark.isInSet(parent.child(start - 1).marks)) start--;
  while (end < parent.childCount && mark.isInSet(parent.child(end).marks)) end++;
  let from = $pos.start();
  for (let i = 0; i < start; i++) from += parent.child(i).nodeSize;
  let to = from;
  for (let i = start; i < end; i++) to += parent.child(i).nodeSize;
  return { mark, from, to };
}

/** Returns the link under a link element of the editor, or null. */
function linkOfElement(ctx: Ctx, el: HTMLElement): { mark: Mark; from: number; to: number } | null {
  const view = ctx.get(editorViewCtx);
  if (!view.dom.contains(el)) return null;
  try {
    return linkAt(ctx, view, view.posAtDOM(el, 0));
  } catch {
    return null;
  }
}

/** Scrolls to the heading that an anchor names and puts the cursor at its end. Returns false when there is no such heading. */
export function revealHeading(ctx: Ctx, anchor: string): boolean {
  const view = ctx.get(editorViewCtx);
  const headings: { node: ProseNode; pos: number }[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") headings.push({ node, pos });
    return node.isBlock && node.type.name !== "heading";
  });
  const index = findHeading(
    headings.map((h) => h.node.textContent),
    anchor,
  );
  if (index < 0) return false;
  const { node, pos } = headings[index];
  const end = pos + node.nodeSize - 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  view.focus();
  (view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: "start", behavior: "smooth" });
  return true;
}

/** Opens a link: a heading in this document scrolls into view, anything else goes to the extension. */
function openHref(run: Run, href: string): void {
  if (linkKind(href) === "anchor") {
    const { anchor } = splitLink(href);
    if (!run((ctx) => revealHeading(ctx, anchor))) toast(`There is no heading “${anchor}” in this document`);
    return;
  }
  vscode.postMessage({ type: "openLink", href });
}

/** Sets up the link pill, the link field and Cmd+click on links. */
export function setupLinkPill(run: Run, app: HTMLElement): void {
  // ---------- Link field ----------

  let closeField: ((refocus: boolean) => void) | null = null;

  const openField = (from: number, to: number, mark: Mark | null, at?: DOMRect): void => {
    closeField?.(false);
    hidePill(true);
    const anchor =
      at ??
      toolbarRect() ??
      run((ctx) => {
        const c = ctx.get(editorViewCtx).coordsAtPos(from);
        return new DOMRect(c.left, c.top - PILL_HEIGHT - PILL_GAP, FIELD_MIN_WIDTH, PILL_HEIGHT);
      });
    if (!anchor) return;
    const width = Math.min(Math.max(anchor.width, FIELD_MIN_WIDTH), window.innerWidth - 8);
    const left = Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4));

    const field = document.createElement("div");
    field.className = "emma-link-field";
    field.innerHTML =
      `<input type="text" spellcheck="false" placeholder="Paste or type a link…" aria-label="Link">` +
      `<button class="emma-link-confirm" title="Save link (Enter)" aria-label="Save link">${ICONS.confirm}</button>` +
      `<button class="emma-link-close" title="Close (Esc)" aria-label="Close">${ICONS.close}</button>`;
    field.style.left = `${left}px`;
    field.style.top = `${anchor.top}px`;
    field.style.height = `${anchor.height}px`;
    field.style.width = `${width}px`;
    document.body.append(field);
    document.body.classList.add("emma-link-editing");

    const input = field.querySelector("input") as HTMLInputElement;
    const original = mark ? String(mark.attrs.href ?? "") : "";
    input.value = original;
    const sync = (): void => {
      const value = input.value.trim();
      field.classList.toggle("has-value", value !== "" && value !== original);
    };
    sync();
    input.addEventListener("input", sync);

    const onOutside = (e: PointerEvent): void => {
      if (!field.contains(e.target as Node)) closeField?.(false);
    };
    document.addEventListener("pointerdown", onOutside, true);

    /** Removes the field. */
    const dismiss = (): void => {
      closeField = null;
      document.removeEventListener("pointerdown", onOutside, true);
      field.remove();
      document.body.classList.remove("emma-link-editing");
    };
    // Closing without a change. With `refocus`, the text is selected again and the toolbar comes back.
    closeField = (refocus) => {
      dismiss();
      if (!refocus) return;
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.focus();
        if (to <= view.state.doc.content.size) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
      });
    };
    const confirm = (): void => {
      const href = input.value.trim();
      if (!href) return;
      if (href === original) {
        closeField?.(true);
        return;
      }
      dismiss();
      run((ctx) => {
        if (applyLink(ctx, from, to, href)) ctx.get(editorViewCtx).focus();
      });
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        confirm();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeField?.(true);
      }
    });
    field.querySelector(".emma-link-confirm")?.addEventListener("click", confirm);
    field.querySelector(".emma-link-close")?.addEventListener("click", () => closeField?.(true));
    // The field keeps the focus in its input when a button is pressed.
    field.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button")) e.preventDefault();
    });
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  };

  // ---------- Link pill ----------

  const pill = document.createElement("div");
  pill.className = "emma-link-pill";
  pill.hidden = true;
  pill.innerHTML =
    `<button class="emma-link-target" title="Edit link"><span class="emma-link-kind"></span><span class="emma-link-text"></span></button>` +
    `<button class="emma-link-open" title="Open (${MOD_CLICK})" aria-label="Open link">${ICONS.open}</button>` +
    `<button class="emma-link-edit" title="Edit link" aria-label="Edit link">${ICONS.pencil}</button>` +
    `<button class="emma-link-copy" title="Copy link" aria-label="Copy link">${ICONS.copy}</button>` +
    `<button class="emma-link-remove" title="Remove link" aria-label="Remove link">${ICONS.unlink}</button>`;
  document.body.append(pill);

  /** The link that the pill shows, with the element in the text that it belongs to. */
  let shown: { el: HTMLElement; href: string } | null = null;
  let showTimer = 0;
  let hideTimer = 0;

  function hidePill(now = false): void {
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    const hide = (): void => {
      pill.hidden = true;
      pill.classList.remove("visible");
      shown = null;
    };
    if (now) hide();
    else hideTimer = window.setTimeout(hide, HIDE_DELAY);
  }

  const showPill = (el: HTMLElement): void => {
    const href = el.getAttribute("href") ?? "";
    shown = { el, href };
    const kind = linkKind(href);
    (pill.querySelector(".emma-link-kind") as HTMLElement).innerHTML = kind === "web" ? ICONS.globe : kind === "anchor" ? ICONS.hash : ICONS.file;
    (pill.querySelector(".emma-link-text") as HTMLElement).textContent = shortLink(href) || "Empty link";
    pill.hidden = false;
    // The pill sits above the first line of the link, and below it when there is no room above.
    const rect = el.getClientRects()[0] ?? el.getBoundingClientRect();
    const width = pill.offsetWidth;
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - width - 4));
    const above = rect.top - PILL_GAP - PILL_HEIGHT;
    pill.style.left = `${left}px`;
    pill.style.top = `${above >= 4 ? above : rect.bottom + PILL_GAP}px`;
    requestAnimationFrame(() => pill.classList.add("visible"));
  };

  app.addEventListener("mouseover", (e) => {
    const el = (e.target as HTMLElement).closest?.(".ProseMirror a[href]") as HTMLElement | null;
    if (!el || closeField || document.body.classList.contains("emma-mod-down")) return;
    window.clearTimeout(hideTimer);
    if (shown?.el === el) return;
    window.clearTimeout(showTimer);
    // While a pill shows, the next link shows its pill at once.
    if (shown) showPill(el);
    else showTimer = window.setTimeout(() => el.isConnected && showPill(el), SHOW_DELAY);
  });
  app.addEventListener("mouseout", (e) => {
    const el = (e.target as HTMLElement).closest?.(".ProseMirror a[href]");
    if (!el || el.contains(e.relatedTarget as Node)) return;
    window.clearTimeout(showTimer);
    if (shown) hidePill();
  });
  pill.addEventListener("mouseenter", () => window.clearTimeout(hideTimer));
  pill.addEventListener("mouseleave", () => hidePill());
  // Typing or scrolling hides the pill, so it never covers the text that changes.
  document.addEventListener("keydown", () => hidePill(true), true);
  window.addEventListener("scroll", () => hidePill(true), true);
  // The pill keeps the focus in the editor when a button is pressed.
  pill.addEventListener("mousedown", (e) => e.preventDefault());

  /** Runs an action on the link that the pill shows. */
  const withLink = (fn: (ctx: Ctx, link: { mark: Mark; from: number; to: number }) => void): void => {
    const el = shown?.el;
    if (!el) return;
    run((ctx) => {
      const link = linkOfElement(ctx, el);
      if (link) fn(ctx, link);
    });
  };
  const edit = (): void => {
    const at = pill.getBoundingClientRect();
    withLink((_ctx, link) => openField(link.from, link.to, link.mark, at));
  };
  pill.querySelector(".emma-link-target")?.addEventListener("click", edit);
  pill.querySelector(".emma-link-edit")?.addEventListener("click", edit);
  pill.querySelector(".emma-link-open")?.addEventListener("click", () => {
    const href = shown?.href;
    hidePill(true);
    if (href) openHref(run, href);
  });
  pill.querySelector(".emma-link-copy")?.addEventListener("click", () => {
    if (!shown) return;
    vscode.postMessage({ type: "copy", text: shown.href });
    hidePill(true);
    toast("Link copied to clipboard");
  });
  pill.querySelector(".emma-link-remove")?.addEventListener("click", () => {
    withLink((ctx, link) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.removeMark(link.from, link.to, linkSchema.type(ctx)));
    });
    hidePill(true);
  });

  // ---------- Cmd+click ----------

  // While Cmd (Ctrl) is held, links look clickable and the pill stays away.
  const setMod = (down: boolean): void => {
    document.body.classList.toggle("emma-mod-down", down);
    if (down) hidePill(true);
  };
  window.addEventListener("keydown", (e) => setMod(isMac ? e.metaKey : e.ctrlKey), true);
  window.addEventListener("keyup", (e) => setMod(isMac ? e.metaKey : e.ctrlKey), true);
  window.addEventListener("blur", () => setMod(false));

  // The link opens on mousedown, before the editor moves the cursor and draws the line again.
  app.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0 || !(isMac ? e.metaKey : e.ctrlKey)) return;
      const el = (e.target as HTMLElement).closest("a[href]") as HTMLElement | null;
      if (!el || !app.contains(el)) return;
      e.preventDefault();
      e.stopPropagation();
      hidePill(true);
      openHref(run, el.getAttribute("href") ?? "");
    },
    true,
  );
  // A click on a link never navigates the webview. Without Cmd it only places the cursor.
  app.addEventListener(
    "click",
    (e) => {
      if ((e.target as HTMLElement).closest("a[href]")) e.preventDefault();
    },
    true,
  );

  run((ctx) =>
    ctx.update(linkTooltipAPI.key, (api) => ({
      ...api,
      addLink: (from: number, to: number) => openField(from, to, null),
      editLink: (mark: Mark, from: number, to: number) => openField(from, to, mark),
    })),
  );
}

/** Scrolls to a heading that the extension asks for, after a link to it was opened from another document. */
export function revealAnchor(run: Run, anchor: string): void {
  if (!run((ctx) => revealHeading(ctx, anchor))) toast(`There is no heading “${anchor}” in this document`);
}

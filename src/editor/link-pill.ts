/**
 * The field for adding or changing a link. It opens at the place and with the size of the toolbar
 * (or of the link preview), so the pill does not move or change its width. It accepts any link that Milkdown accepts, relative paths included.
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import { linkTooltipAPI } from "@milkdown/kit/component/link-tooltip";
import type { Mark } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { linkSchema, sanitizeLinkHref } from "@milkdown/kit/preset/commonmark";
import { ICONS } from "./icons";

type Run = <T>(fn: (ctx: Ctx) => T) => T | undefined;

/** The width of the link field when no toolbar or link preview is visible, in pixels. */
const FALLBACK_WIDTH = 340;

/** Returns the visible element that the link field replaces: the toolbar or the link preview. */
function anchorRect(): DOMRect | null {
  for (const selector of [".milkdown-toolbar", ".milkdown-link-preview"]) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && getComputedStyle(el).display !== "none" && el.dataset.show !== "false") return rect;
    }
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

/** Replaces the link field of the editor with the pill. */
export function setupLinkPill(run: Run): void {
  let close: ((refocus: boolean) => void) | null = null;

  const open = (from: number, to: number, mark: Mark | null): void => {
    close?.(false);
    const rect =
      anchorRect() ??
      run((ctx) => {
        const c = ctx.get(editorViewCtx).coordsAtPos(from);
        return new DOMRect(c.left, c.top - 46, FALLBACK_WIDTH, 40);
      });
    if (!rect) return;

    const pill = document.createElement("div");
    pill.className = "emma-link-pill";
    pill.innerHTML =
      `<input type="text" spellcheck="false" placeholder="Paste link…" aria-label="Link">` +
      `<button class="emma-link-confirm" title="Save link (Enter)" aria-label="Save link">${ICONS.confirm}</button>` +
      `<button class="emma-link-close" title="Close (Escape)" aria-label="Close">${ICONS.close}</button>`;
    pill.style.left = `${rect.left}px`;
    pill.style.top = `${rect.top}px`;
    pill.style.height = `${rect.height}px`;
    // The field has the width of the toolbar or the link preview that it replaces.
    pill.style.width = `${rect.width}px`;
    document.body.append(pill);
    document.body.classList.add("emma-link-editing");

    const input = pill.querySelector("input") as HTMLInputElement;
    input.value = mark ? String(mark.attrs.href ?? "") : "";
    const sync = (): void => {
      pill.classList.toggle("has-value", input.value.trim() !== "");
    };
    sync();
    input.addEventListener("input", sync);

    const onOutside = (e: PointerEvent): void => {
      if (!pill.contains(e.target as Node)) close?.(false);
    };
    document.addEventListener("pointerdown", onOutside, true);

    /** Removes the pill. */
    const dismiss = (): void => {
      close = null;
      document.removeEventListener("pointerdown", onOutside, true);
      pill.remove();
      document.body.classList.remove("emma-link-editing");
    };
    // Closing without a change. With `refocus`, the text is selected again and the toolbar comes back.
    close = (refocus) => {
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
        close?.(true);
      }
    });
    pill.querySelector(".emma-link-confirm")?.addEventListener("click", confirm);
    pill.querySelector(".emma-link-close")?.addEventListener("click", () => close?.(true));
    // The pill keeps the focus in its field when a button is pressed.
    pill.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button")) e.preventDefault();
    });
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  };

  run((ctx) =>
    ctx.update(linkTooltipAPI.key, (api) => ({
      ...api,
      addLink: (from: number, to: number) => open(from, to, null),
      editLink: (mark: Mark, from: number, to: number) => open(from, to, mark),
    })),
  );
}

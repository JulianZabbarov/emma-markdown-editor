/**
 * Review of changes from outside the editor, such as the edits of an AI agent in Cursor or VS Code.
 *
 * The extension keeps the text of the document before the changes (the baseline). While the text
 * differs from the baseline, the editor shows each changed block as a hunk: added words in green,
 * removed words struck through in red, a bar left of the block, and a tick and an X right of it.
 * A pill at the top right counts the changes and accepts or rejects all of them.
 * The user can keep editing while changes wait for review: each edit compares the text with the baseline again.
 */
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { type Hunk, type Review, acceptHunk, compare, lcs, rejectHunk, wordDiff } from "../review";
import { splitDocument } from "../sync";
import { vscode } from "./host";
import { ICONS } from "./icons";
const reviewKey = new PluginKey<DecorationSet>("emmaReview");

/** The plugin that draws the marks of the review into the document. */
export const reviewPlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: reviewKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          const next = tr.getMeta(reviewKey) as DecorationSet | undefined;
          return next ?? set.map(tr.mapping, tr.doc);
        },
      },
      props: { decorations: (state) => reviewKey.getState(state) },
    }),
);

/** A block of the editor that holds text or is a leaf, with its position. */
interface ViewBlock {
  node: ProseNode;
  pos: number;
}

/** Returns the blocks of the editor document in the same order as `blocks()` in review.ts lists them. */
function viewBlocks(doc: ProseNode): ViewBlock[] {
  const out: ViewBlock[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock || (node.isBlock && (node.isLeaf || node.isAtom))) {
      out.push({ node, pos });
      return false;
    }
    return true;
  });
  return out;
}

/** The text of a text block, with the document position of each character. Other inline nodes count as no text, as in review.ts. */
function textWithPositions(block: ViewBlock): { text: string; positions: number[] } {
  let text = "";
  const positions: number[] = [];
  block.node.forEach((child, offset) => {
    if (!child.isText) return;
    for (let i = 0; i < child.text!.length; i++) positions.push(block.pos + 1 + offset + i);
    text += child.text;
  });
  return { text, positions };
}

/** Text blocks whose words can be marked. Code blocks have their own view, so they are marked as a whole. */
const markable = (block: ViewBlock): boolean => block.node.isTextblock && !block.node.type.spec.code;

/**
 * Maps each block of the new Markdown to a block of the editor. Both lists usually have the same
 * length; when they do not, blocks with the same text are paired, and the blocks between two pairs by their order.
 */
function mapBlocks(review: Review, view: ViewBlock[]): (ViewBlock | undefined)[] {
  const blocks = review.newBlocks;
  if (blocks.length === view.length) return view;
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  const viewTexts = view.map((b) => norm(b.node.textContent));
  const pairs = lcs(
    blocks.map((b) => norm(b.text)),
    viewTexts,
    (x, y) => x === y,
  );
  const out: (ViewBlock | undefined)[] = new Array(blocks.length);
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [blocks.length, view.length] as [number, number]]) {
    if (pi - i === pj - j) for (let k = 0; k < pi - i; k++) out[i + k] = view[j + k];
    if (pi < blocks.length) out[pi] = view[pj];
    i = pi + 1;
    j = pj + 1;
  }
  return out;
}

/** What the review needs from the editor. */
export interface ReviewHost {
  app: HTMLElement;
  headerEl: HTMLElement;
  /** Runs `fn` with the editor view, if the editor exists. */
  withView<T>(fn: (view: EditorView) => T): T | undefined;
  /** The text of the document as the editor shows it, split into the YAML header and the body. */
  text(): { head: string; body: string };
  /** Shows a new text in the editor, after a change was rejected or a decision was undone. */
  show(text: string): void;
  /** Remembers where the text in view is, and returns a function that scrolls it back there. */
  keepScroll(): () => void;
}

/** Where the marks of a hunk are, to place its bar and its buttons. */
interface Placed {
  hunk: Hunk | "head";
  kind: "mod" | "add" | "del";
  /** The position of the block in the editor, or undefined for a removed block and the header. */
  pos?: number;
}

const HEAD = "head";

/** The baseline and the text at one moment of the review. */
interface Snapshot {
  baseline: string | null;
  text: string;
}

export function setupReview(host: ReviewHost) {
  let baseline: string | null = null;
  let review: Review | null = null;
  let placed: Placed[] = [];
  let active = false;
  // Cmd+Z (Ctrl+Z) undoes the last accept or reject, and Cmd+Shift+Z redoes it.
  // Each step keeps the baseline and the text before and after the decision.
  let undoStack: { before: Snapshot; after: Snapshot }[] = [];
  let redoStack: { before: Snapshot; after: Snapshot }[] = [];
  const snapshot = (): Snapshot => ({ baseline, text: host.text().head + host.text().body });
  /** Runs a decision and remembers it for undo. */
  const remember = (fn: () => void) => {
    const before = snapshot();
    const restoreScroll = host.keepScroll();
    fn();
    restoreScroll();
    undoStack.push({ before, after: snapshot() });
    redoStack = [];
  };
  /** Goes back to a snapshot: shows its text and tells the extension the text and the baseline. */
  const restore = (to: Snapshot) => {
    const text = host.text().head + host.text().body;
    baseline = to.baseline;
    focus(null);
    if (to.text !== text) {
      host.show(to.text);
      vscode.postMessage({ type: "review", baseline, text: to.text });
    } else vscode.postMessage({ type: "review", baseline });
    update();
  };

  const layer = document.createElement("div");
  layer.className = "emma-diff-layer";
  document.body.append(layer);

  const bar = document.createElement("div");
  bar.className = "emma-review";
  bar.hidden = true;
  bar.innerHTML =
    `<span class="emma-review-label"><span class="emma-review-count"></span><span class="emma-review-noun"></span></span>` +
    `<button class="tb next" title="Jump to the next change">Next</button><span class="sep"></span>` +
    `<button class="tb accept" title="Accept all changes">${ICONS.confirm}</button><span class="sep"></span>` +
    `<button class="tb reject" title="Reject all changes">${ICONS.close}</button>`;
  document.body.append(bar);

  // The parts of the hunks under the pointer light up through a style sheet, so the editor's DOM stays as the editor drew it.
  const focusStyle = document.createElement("style");
  document.head.append(focusStyle);

  const idOf = (p: Placed) => (p.hunk === HEAD ? HEAD : p.hunk.id);

  /** The element that shows a hunk: the header, the removed block, or the changed block of the editor. */
  const elementOf = (p: Placed, view: EditorView): HTMLElement | null => {
    let el: Node | null = null;
    if (p.hunk === HEAD) el = host.headerEl;
    else if (p.kind === "del") el = host.app.querySelector<HTMLElement>(`.emma-diff-removed[data-hunk="${CSS.escape(idOf(p))}"]`);
    else if (p.pos !== undefined) el = view.nodeDOM(p.pos);
    return el instanceof HTMLElement && el.isConnected ? el : null;
  };

  // Next jumps to the following change. Before the first jump the pill counts the changes, after it the pill says which change is in view.
  let navIndex = -1;
  let navTimer: number | undefined;
  function next(): void {
    if (!placed.length) return;
    navIndex = (navIndex + 1) % placed.length;
    const p = placed[navIndex];
    updateBar();
    host.withView((view) => elementOf(p, view)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    focus([idOf(p)]);
    clearTimeout(navTimer);
    navTimer = window.setTimeout(() => focus(null), 1400);
  }

  /**
   * Lights up the hunks in `ids` and fades the others. With a mode, only the text that stays after
   * the click lights up: "accept" lights the new text, "reject" the removed text.
   */
  function focus(ids: string[] | null, mode?: "accept" | "reject"): void {
    document.body.classList.toggle("emma-diff-focus", !!ids);
    if (!ids) {
      focusStyle.textContent = "";
      return;
    }
    const sel = (cls: string) => ids.map((id) => `.${cls}[data-hunk="${CSS.escape(id)}"]`).join(", ");
    const ins = mode === "reject" ? "" : sel("emma-diff-ins");
    const del = mode === "accept" ? "" : sel("emma-diff-del");
    const rest = [sel("emma-diff-gutter"), sel("emma-diff-actions"), sel("emma-diff-node")].join(", ");
    focusStyle.textContent =
      `body.emma-diff-focus :is(${[ins, del, rest].filter(Boolean).join(", ")}) { opacity: 1; }\n` +
      (ins ? `:is(${ins}) { background: color-mix(in srgb, var(--diff-ins) 30%, transparent); box-shadow: inset 0 -2px 0 var(--diff-ins); }\n` : "") +
      (del ? `:is(${del}) { background: color-mix(in srgb, var(--diff-del) 24%, transparent); color: var(--fg); }\n` : "") +
      `:is(${sel("emma-diff-gutter")}) { width: 4px; }`;
  }

  /** Builds the marks of all hunks in the editor document. */
  function decorate(view: EditorView, r: Review): DecorationSet {
    const decorations: Decoration[] = [];
    const blocks = mapBlocks(r, viewBlocks(view.state.doc));
    placed = [];
    for (const hunk of r.hunks) {
      const id = hunk.id;
      const attrs = { "data-hunk": id };
      if (hunk.kind === "del") {
        // Removed blocks show, struck through, where they were: before the next block that stayed.
        // Consecutive removed blocks are one hunk, so they share one widget and one pair of buttons.
        let at = view.state.doc.content.size;
        for (let k = (hunk.entryEnd ?? hunk.entry) + 1; k < r.entries.length; k++) {
          const n = r.entries[k].new;
          const b = n !== undefined ? blocks[n] : undefined;
          if (b) {
            at = b.pos;
            break;
          }
        }
        const removed = r.oldBlocks.slice(hunk.old!, (hunk.oldEnd ?? hunk.old!) + 1);
        decorations.push(
          Decoration.widget(
            at,
            () => {
              const el = document.createElement("div");
              el.className = "emma-diff-removed";
              el.dataset.hunk = id;
              for (const old of removed) {
                // A removed block keeps the look of its kind: a heading is a heading, a list item has its label, code is monospaced.
                const heading = /^heading([1-6])$/.exec(old.key);
                const line = document.createElement(heading ? `h${heading[1]}` : "div");
                if (old.key.startsWith("code") || old.key === "html") line.classList.add("emma-diff-removed-code");
                if (old.marker) line.classList.add("emma-diff-removed-item");
                const span = document.createElement("span");
                span.className = "emma-diff-del";
                span.dataset.hunk = id;
                span.textContent = old.text || (old.key === "thematicBreak" ? "———" : "(removed block)");
                if (old.marker) {
                  const label = document.createElement("span");
                  label.className = "emma-diff-removed-marker";
                  label.textContent = old.marker;
                  line.append(label);
                }
                line.append(span);
                el.append(line);
              }
              return el;
            },
            { side: -1, key: `del-${id}-${removed.map((b) => b.text.length).join(",")}`, ignoreSelection: true },
          ),
        );
        placed.push({ hunk, kind: "del" });
        continue;
      }
      const block = blocks[hunk.new!];
      if (!block) continue;
      placed.push({ hunk, kind: hunk.kind, pos: block.pos });
      const whole = () => decorations.push(Decoration.node(block.pos, block.pos + block.node.nodeSize, { class: `emma-diff-node ${hunk.kind}`, ...attrs }));
      if (!markable(block)) {
        whole();
        continue;
      }
      const { text, positions } = textWithPositions(block);
      if (hunk.kind === "add") {
        if (text) decorations.push(Decoration.inline(positions[0], positions[positions.length - 1] + 1, { class: "emma-diff-ins", ...attrs }));
        else whole();
        continue;
      }
      // A changed block: the removed words show struck through before the words that replace them.
      const pieces = wordDiff(r.oldBlocks[hunk.old!].text, text);
      if (!pieces.some((p) => p.type !== "eq")) {
        // Only the Markdown changed, such as a link or bold text: the block is marked as a whole.
        whole();
        continue;
      }
      let index = 0;
      const posAt = (i: number) => (i < positions.length ? positions[i] : (positions[positions.length - 1] ?? block.pos) + 1);
      pieces.forEach((piece, n) => {
        if (piece.type === "del") {
          const at = posAt(index);
          decorations.push(
            Decoration.widget(
              at,
              () => {
                const span = document.createElement("span");
                span.className = "emma-diff-del";
                span.dataset.hunk = id;
                span.textContent = piece.text;
                return span;
              },
              { side: -1, key: `del-${id}-${n}-${piece.text}`, ignoreSelection: true, marks: [] },
            ),
          );
          return;
        }
        const from = index;
        index += piece.text.length;
        if (piece.type === "ins" && index > from) {
          // A range of characters can cross inline nodes such as images, so it is marked per run of adjacent positions.
          let start = from;
          for (let i = from + 1; i <= index; i++) {
            if (i === index || positions[i] !== positions[i - 1] + 1) {
              decorations.push(Decoration.inline(positions[start], positions[i - 1] + 1, { class: "emma-diff-ins", ...attrs }));
              start = i;
            }
          }
        }
      });
    }
    return DecorationSet.create(view.state.doc, decorations);
  }

  /** Draws the bars left of the changed blocks, the buttons right of them, and the count at the top right. */
  function layout(): void {
    layer.replaceChildren();
    if (!active) return;
    const col = host.app.getBoundingClientRect();
    // The X of the pill at the top right sits right above the X of each change:
    // change X center = column edge + 12 + 1 + 1 + 20 + 7 + 10 = +51; pill X center = pill edge - 8 - 10 = -18.
    bar.style.right = `${Math.max(8, window.innerWidth - (col.right + 69))}px`;
    const x = window.scrollX;
    const y = window.scrollY;
    host.withView((view) => {
      for (const p of placed) {
        const id = idOf(p);
        const el = elementOf(p, view);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.height) continue;
        const gutter = document.createElement("div");
        gutter.className = `emma-diff-gutter ${p.kind}`;
        gutter.dataset.hunk = id;
        Object.assign(gutter.style, { left: `${col.left - 30 + x}px`, top: `${r.top + 2 + y}px`, height: `${Math.max(r.height - 4, 4)}px` });
        layer.append(gutter);

        // The tick and the X sit in the right margin, on the height of the block's first line.
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
        const first = rects.reduce<DOMRect | null>((a, rect) => (!a || rect.top < a.top - 1 ? rect : a), null);
        const lineMid = first ? first.top + first.height / 2 : r.top + Math.min(r.height, 24) / 2;
        const actions = document.createElement("div");
        actions.className = "emma-diff-actions";
        actions.dataset.hunk = id;
        actions.innerHTML =
          `<button class="tb accept" title="Accept change">${ICONS.confirm}</button><span class="sep"></span>` +
          `<button class="tb reject" title="Reject change">${ICONS.close}</button>`;
        layer.append(actions);
        Object.assign(actions.style, { left: `${col.right + 12 + x}px`, top: `${lineMid - actions.offsetHeight / 2 + y}px` });
        const accept = actions.querySelector<HTMLElement>(".accept")!;
        const reject = actions.querySelector<HTMLElement>(".reject")!;
        accept.addEventListener("mouseenter", () => focus([id], "accept"));
        reject.addEventListener("mouseenter", () => focus([id], "reject"));
        accept.addEventListener("mouseleave", () => focus([id]));
        reject.addEventListener("mouseleave", () => focus([id]));
        actions.addEventListener("mouseenter", () => focus([id]));
        actions.addEventListener("mouseleave", () => focus(null));
        accept.addEventListener("click", () => remember(() => decide(p, true)));
        reject.addEventListener("click", () => remember(() => decide(p, false)));
      }
    });
  }

  let layoutFrame = 0;
  const scheduleLayout = () => {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(layout);
  };

  /** The number of hunks that wait for review. */
  const count = () => placed.length;

  function updateBar(): void {
    const n = count();
    bar.hidden = n === 0;
    if (navIndex >= n) navIndex = n - 1;
    bar.querySelector(".emma-review-count")!.textContent = String(navIndex >= 0 ? navIndex + 1 : n);
    bar.querySelector(".emma-review-noun")!.textContent = navIndex >= 0 ? ` of ${n} changes` : n === 1 ? " agent change" : " agent changes";
  }

  /** Sends the new baseline (and, after a reject, the new text) to the extension. */
  function post(nextBaseline: string, text?: string): void {
    const current = text ?? host.text().head + host.text().body;
    baseline = nextBaseline === current ? null : nextBaseline;
    vscode.postMessage({ type: "review", baseline, ...(text !== undefined ? { text } : {}) });
  }

  /** Accepts or rejects one hunk. */
  function decide(p: Placed, accept: boolean): void {
    if (baseline === null || !review) return;
    // After a jump with Next, the next jump goes to the change after the decided one.
    if (navIndex >= 0) navIndex = placed.indexOf(p) - 1;
    const { head, body } = host.text();
    const base = splitDocument(baseline);
    focus(null);
    if (p.hunk === HEAD) {
      if (accept) post(head + base.body);
      else {
        const text = base.head + body;
        host.show(text);
        post(baseline, text);
      }
    } else if (accept) {
      post(base.head + acceptHunk(review, p.hunk, base.body, body));
    } else {
      const text = head + rejectHunk(review, p.hunk, base.body, body);
      host.show(text);
      post(baseline, text);
    }
    update();
  }

  /** Accepts or rejects every hunk. */
  function decideAll(accept: boolean): void {
    if (baseline === null) return;
    focus(null);
    if (accept) {
      baseline = null;
      vscode.postMessage({ type: "review", baseline: null });
    } else {
      const text = baseline;
      baseline = null;
      host.show(text);
      vscode.postMessage({ type: "review", baseline: null, text });
    }
    update();
  }

  bar.querySelector(".next")!.addEventListener("click", next);
  bar.querySelector(".accept")!.addEventListener("click", () => remember(() => decideAll(true)));
  bar.querySelector(".reject")!.addEventListener("click", () => remember(() => decideAll(false)));
  for (const button of bar.querySelectorAll<HTMLElement>(".accept, .reject")) {
    button.addEventListener("mouseenter", () => focus(placed.map(idOf), button.classList.contains("accept") ? "accept" : "reject"));
    button.addEventListener("mouseleave", () => focus(null));
  }

  // The pointer over a marked part of a change lights up the whole change.
  const hover = (e: Event) => {
    if (!active) return;
    const part = (e.target as HTMLElement).closest<HTMLElement>("[data-hunk]");
    focus(part ? [part.dataset.hunk!] : null);
  };
  host.app.addEventListener("mouseover", hover);
  host.app.addEventListener("mouseleave", () => active && focus(null));
  host.headerEl.addEventListener("mouseover", hover);
  host.headerEl.addEventListener("mouseleave", () => active && focus(null));

  window.addEventListener("resize", scheduleLayout);
  new ResizeObserver(scheduleLayout).observe(host.app);
  void document.fonts?.ready.then(scheduleLayout);

  /** Shows the difference between the baseline and the text of the editor again. */
  function update(): void {
    if (!host.withView(() => true)) return;
    const { head, body } = host.text();
    const base = baseline === null ? null : splitDocument(baseline);
    review = base && baseline !== head + body ? compare(base.body, body) : null;
    const headChanged = !!base && base.head !== head;
    let set = DecorationSet.empty;
    placed = [];
    if (review) host.withView((view) => (set = decorate(view, review!)));
    if (headChanged) placed.unshift({ hunk: HEAD, kind: base!.head ? (head ? "mod" : "del") : "add" });
    if (base && !placed.length) {
      // The texts differ only in ways the editor does not show, such as blank lines: nothing is left to review.
      baseline = null;
      review = null;
      vscode.postMessage({ type: "review", baseline: null });
    }
    host.withView((view) => view.dispatch(view.state.tr.setMeta(reviewKey, set).setMeta("addToHistory", false)));
    host.headerEl.classList.toggle("emma-diff-header", headChanged);
    if (headChanged) host.headerEl.dataset.hunk = HEAD;
    else delete host.headerEl.dataset.hunk;
    const now = placed.length > 0;
    if (now !== active) {
      active = now;
      document.body.classList.toggle("emma-reviewing", active);
      if (!active) {
        focus(null);
        navIndex = -1;
      }
    }
    updateBar();
    scheduleLayout();
  }

  return {
    /** Sets the baseline that came from the extension (null: nothing to review) and shows the difference. */
    set(next: string | null): void {
      baseline = next;
      update();
    },
    /** Draws the review again, after the editor showed a new text. */
    update,
    /**
     * Undoes or redoes the last accept or reject. Returns false when there is none, so the editor can undo its own edits.
     */
    undo(action: "undo" | "redo"): boolean {
      const step = (action === "undo" ? undoStack : redoStack).pop();
      if (!step) return false;
      (action === "undo" ? redoStack : undoStack).push(step);
      const restoreScroll = host.keepScroll();
      restore(action === "undo" ? step.before : step.after);
      restoreScroll();
      return true;
    },
    /** Forgets the decisions, after the user or an agent changed the text: undo then belongs to the editor again. */
    forget(): void {
      undoStack = [];
      redoStack = [];
    },
    /** True while changes wait for review. */
    get active(): boolean {
      return active;
    },
  };
}

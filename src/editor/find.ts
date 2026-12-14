/**
 * Find in the document: Cmd+F (Ctrl+F) opens a bar at the top of the page.
 * Every match is highlighted. The arrow buttons, Enter and Shift+Enter move through the matches.
 */
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { ICONS } from "./icons";

/** A match in the document, as a range of positions. */
export type Match = { from: number; to: number };

/** The state of the search: the text to find, the matches and the index of the current match (-1 without matches). */
export type FindState = { query: string; matches: Match[]; current: number };

export const findKey = new PluginKey<FindState>("emmaFind");

const EMPTY: FindState = { query: "", matches: [], current: -1 };

/** Returns every match of `query` in the text blocks of `doc`, without regard to case. */
export function findMatches(doc: ProseNode, query: string): Match[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The text of the block, with the document position of each character.
    let text = "";
    const positions: number[] = [];
    node.forEach((child, offset) => {
      if (!child.isText) return;
      for (let i = 0; i < child.text!.length; i++) positions.push(pos + 1 + offset + i);
      text += child.text;
    });
    const haystack = text.toLowerCase();
    for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) {
      matches.push({ from: positions[i], to: positions[i + needle.length - 1] + 1 });
    }
    return false;
  });
  return matches;
}

/** Returns the index of the first match at or after `pos`, or 0 when no match comes after it. */
export function firstMatchFrom(matches: Match[], pos: number): number {
  const index = matches.findIndex((m) => m.from >= pos);
  return index === -1 ? (matches.length ? 0 : -1) : index;
}

/** Returns the state of the search in `state`. */
export function findState(state: EditorState): FindState {
  return findKey.getState(state) ?? EMPTY;
}

/** The plugin that keeps the matches and highlights them. */
export const findPlugin = $prose(
  () =>
    new Plugin<FindState>({
      key: findKey,
      state: {
        init: () => EMPTY,
        apply(tr, value, _old, state) {
          const meta = tr.getMeta(findKey) as Partial<FindState> | undefined;
          let next = meta ? { ...value, ...meta } : value;
          if (meta?.query !== undefined || (tr.docChanged && next.query)) {
            const matches = findMatches(state.doc, next.query);
            const current = meta?.current ?? Math.min(next.current, matches.length - 1);
            next = { ...next, matches, current: matches.length ? Math.max(current, 0) : -1 };
          }
          return next;
        },
      },
      props: {
        decorations(state) {
          const { matches, current } = findState(state);
          if (!matches.length) return null;
          return DecorationSet.create(
            state.doc,
            matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? "emma-find-match current" : "emma-find-match" })),
          );
        },
      },
    }),
);

/** Scrolls the window so that the current match is in the middle, and opens a closed section that contains it. */
function revealCurrent(view: EditorView): void {
  const { matches, current } = findState(view.state);
  const match = matches[current];
  if (!match) return;
  // The cursor moves to the match, so a closed section with the match opens.
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, match.from)));
  requestAnimationFrame(() => {
    const el = view.dom.querySelector(".emma-find-match.current");
    if (!(el instanceof HTMLElement)) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 80 || rect.bottom > innerHeight - 40) window.scrollBy({ top: rect.top - innerHeight / 2 });
  });
}

/** Adds the find bar to the page. `run` runs a function with the editor view, or does nothing before the editor exists. */
export function setupFind(run: (fn: (view: EditorView) => void) => void): void {
  const bar = document.createElement("div");
  bar.className = "emma-find";
  bar.innerHTML =
    `<span class="emma-find-icon">${ICONS.search}</span>` +
    `<input type="text" placeholder="Find" spellcheck="false" />` +
    `<span class="emma-find-count"></span>` +
    `<button class="tb" data-find="prev" title="Previous match (Shift+Enter)">${ICONS.chevronUp}</button>` +
    `<button class="tb" data-find="next" title="Next match (Enter)">${ICONS.chevronDown}</button>` +
    `<button class="tb" data-find="close" title="Close (Esc)">${ICONS.close}</button>`;
  document.body.append(bar);
  const input = bar.querySelector("input") as HTMLInputElement;
  const count = bar.querySelector(".emma-find-count") as HTMLElement;

  const update = (view: EditorView): void => {
    const { matches, current } = findState(view.state);
    count.textContent = input.value ? (matches.length ? `${current + 1} of ${matches.length}` : "No results") : "";
    bar.classList.toggle("empty", !!input.value && !matches.length);
  };

  const search = (): void =>
    run((view) => {
      const matches = findMatches(view.state.doc, input.value);
      const current = firstMatchFrom(matches, view.state.selection.from);
      view.dispatch(view.state.tr.setMeta(findKey, { query: input.value, current }));
      revealCurrent(view);
      update(view);
    });

  const step = (dir: 1 | -1): void =>
    run((view) => {
      const { matches, current } = findState(view.state);
      if (!matches.length) return;
      view.dispatch(view.state.tr.setMeta(findKey, { current: (current + dir + matches.length) % matches.length }));
      revealCurrent(view);
      update(view);
    });

  const open = (): void => {
    bar.classList.add("open");
    // Selected text becomes the search text.
    run((view) => {
      const { from, to, empty } = view.state.selection;
      if (!empty && to - from < 200) input.value = view.state.doc.textBetween(from, to, " ");
    });
    input.focus();
    input.select();
    if (input.value) search();
  };

  const close = (): void => {
    bar.classList.remove("open");
    run((view) => {
      const match = findState(view.state).matches[findState(view.state).current];
      const tr = view.state.tr.setMeta(findKey, { query: "", matches: [], current: -1 });
      // The current match stays selected, so the user can go on from there.
      if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
      view.dispatch(tr);
      view.focus();
    });
  };

  input.addEventListener("input", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
  bar.addEventListener("mousedown", (e) => {
    // A click on a button keeps the focus in the search field.
    if ((e.target as HTMLElement).closest("button")) e.preventDefault();
  });
  bar.addEventListener("click", (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-find]")?.dataset.find;
    if (action === "next") step(1);
    else if (action === "prev") step(-1);
    else if (action === "close") close();
  });
  window.addEventListener(
    "keydown",
    (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        open();
      } else if (e.key === "Escape" && bar.classList.contains("open") && !bar.contains(e.target as Node)) {
        close();
      }
    },
    true,
  );
}

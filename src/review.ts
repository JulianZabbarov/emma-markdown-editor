/**
 * Pure functions for the review of changes that an agent made to a document.
 *
 * The extension keeps the text of the document before the change (the baseline). The editor shows
 * the difference between the baseline and the current text, one hunk per changed block, with the
 * changed words marked. Accepting a hunk copies it into the baseline, rejecting it copies the old
 * block back into the text. The module has no VS Code or DOM dependency, so the tests can use it.
 */
import type { Nodes, Parents } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** A block of the document that holds text: a paragraph, a heading, a code block, a table cell and so on. */
export interface Block {
  /** The kind of block, with the heading depth or the code language, e.g. "heading2" or "code:mermaid". */
  key: string;
  /** The text of the block as the reader sees it, without Markdown syntax. */
  text: string;
  /** The label of a list item, such as "•" or "2.", for the first block of the item. */
  marker?: string;
  /** The range of the block in the Markdown source. */
  start: number;
  end: number;
}

/** The kinds of mdast nodes that become one block in the editor. */
const LEAVES = new Set(["paragraph", "heading", "code", "html", "thematicBreak", "tableCell"]);

/** Returns the text of an mdast node as the editor shows it: without HTML comments and image text. */
function plainText(node: Nodes): string {
  if (node.type === "html" || node.type === "image" || node.type === "imageReference") return "";
  if (node.type === "break") return "";
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node) return (node.children as Nodes[]).map(plainText).join("");
  return "";
}

/** Returns the blocks of a Markdown document in the order the editor shows them. */
export function blocks(markdown: string): Block[] {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const out: Block[] = [];
  const walk = (node: Nodes, marker?: string) => {
    if (LEAVES.has(node.type) && node.position) {
      let key: string = node.type;
      if (node.type === "heading") key += node.depth;
      if (node.type === "code") key += ":" + (node.lang ?? "");
      out.push({ key, text: plainText(node), ...(marker ? { marker } : {}), start: node.position.start.offset ?? 0, end: node.position.end.offset ?? 0 });
      return;
    }
    if ("children" in node) {
      (node as Parents).children.forEach((child, index) => {
        let label: string | undefined;
        // The first block of a list item carries the label of the item.
        if (child.type === "listItem" && node.type === "list") {
          label = typeof child.checked === "boolean" ? (child.checked ? "☑" : "☐") : node.ordered ? `${(node.start ?? 1) + index}.` : "•";
        }
        const inherited = child.type === "listItem" ? undefined : index === 0 ? marker : undefined;
        walk(child as Nodes, label ?? inherited);
      });
    }
  };
  walk(tree);
  return out;
}

/** One step of an alignment: a block that stayed, changed, was added or was removed. */
export interface Entry {
  old?: number;
  new?: number;
}

/** Returns the pairs of equal items in two lists, as the longest common subsequence. */
export function lcs<T>(a: T[], b: T[], equal: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length;
  const m = b.length;
  // Equal items at the start and the end need no table.
  let start = 0;
  while (start < n && start < m && equal(a[start], b[start])) start++;
  let endA = n;
  let endB = m;
  while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  const rows = endA - start;
  const cols = endB - start;
  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  if (rows > 0 && cols > 0 && rows * cols <= 4_000_000) {
    const table = new Uint32Array((rows + 1) * (cols + 1));
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        table[i * (cols + 1) + j] = equal(a[start + i], b[start + j])
          ? table[(i + 1) * (cols + 1) + j + 1] + 1
          : Math.max(table[(i + 1) * (cols + 1) + j], table[i * (cols + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < rows && j < cols) {
      if (equal(a[start + i], b[start + j])) {
        pairs.push([start + i, start + j]);
        i++;
        j++;
      } else if (table[(i + 1) * (cols + 1) + j] >= table[i * (cols + 1) + j + 1]) i++;
      else j++;
    }
  }
  for (let k = 0; k < n - endA; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

/** Returns how much two texts have in common, from 0 to 1, by their words (Dice coefficient). */
export function similarity(a: string, b: string): number {
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const x = words(a);
  const y = words(b);
  if (!x.length && !y.length) return 1;
  const counts = new Map<string, number>();
  for (const w of x) counts.set(w, (counts.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of y) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      common++;
      counts.set(w, c - 1);
    }
  }
  return (2 * common) / (x.length + y.length);
}

/**
 * Aligns the blocks of the old and the new document. Equal blocks are matched first. Between two
 * matches, removed and added blocks of the same kind with enough words in common are paired: a pair is a changed block.
 */
export function align(oldBlocks: Block[], newBlocks: Block[]): Entry[] {
  const same = (x: Block, y: Block) => x.key === y.key && x.text === y.text;
  const pairs = lcs(oldBlocks, newBlocks, same);
  const entries: Entry[] = [];
  let i = 0;
  let j = 0;
  const gap = (toI: number, toJ: number) => {
    const olds: number[] = [];
    const news: number[] = [];
    while (i < toI) olds.push(i++);
    while (j < toJ) news.push(j++);
    // An old block pairs with the next new block of the same kind that shares enough words with it:
    // the pair is a changed block. The other blocks were removed or added.
    let b = 0;
    for (const o of olds) {
      let match = -1;
      for (let k = b; k < news.length; k++) {
        if (oldBlocks[o].key === newBlocks[news[k]].key && similarity(oldBlocks[o].text, newBlocks[news[k]].text) >= 0.3) {
          match = k;
          break;
        }
      }
      if (match === -1) {
        entries.push({ old: o });
        continue;
      }
      while (b < match) entries.push({ new: news[b++] });
      entries.push({ old: o, new: news[b++] });
    }
    while (b < news.length) entries.push({ new: news[b++] });
  };
  for (const [pi, pj] of pairs) {
    gap(pi, pj);
    entries.push({ old: pi, new: pj });
    i = pi + 1;
    j = pj + 1;
  }
  gap(oldBlocks.length, newBlocks.length);
  return entries;
}

/** A change that can be accepted or rejected on its own. */
export interface Hunk {
  id: string;
  kind: "mod" | "add" | "del";
  /** Index of the entry in the alignment. */
  entry: number;
  /** Index of the last entry of a removal that covers several consecutive blocks. */
  entryEnd?: number;
  old?: number;
  /** Index of the last old block of a removal that covers several consecutive blocks. */
  oldEnd?: number;
  new?: number;
}

/** The result of comparing the baseline with the current text. */
export interface Review {
  oldBlocks: Block[];
  newBlocks: Block[];
  entries: Entry[];
  hunks: Hunk[];
}

/** Compares two versions of a document body. */
export function compare(baseline: string, current: string): Review {
  const oldBlocks = blocks(baseline);
  const newBlocks = blocks(current);
  const entries = align(oldBlocks, newBlocks);
  const hunks: Hunk[] = [];
  entries.forEach((e, index) => {
    const kind = e.old === undefined ? "add" : e.new === undefined ? "del" : null;
    const changed = kind ?? (baseline.slice(oldBlocks[e.old!].start, oldBlocks[e.old!].end) !== current.slice(newBlocks[e.new!].start, newBlocks[e.new!].end) ? "mod" : null);
    if (!changed) return;
    // Consecutive removed blocks form one hunk, so a large deletion is one change to review.
    const last = hunks[hunks.length - 1];
    if (changed === "del" && last?.kind === "del" && (last.entryEnd ?? last.entry) === index - 1) {
      last.entryEnd = index;
      last.oldEnd = e.old;
      return;
    }
    hunks.push({ id: `h${index}`, kind: changed, entry: index, old: e.old, new: e.new });
  });
  return { oldBlocks, newBlocks, entries, hunks };
}

/** Replaces a range of a text. */
function splice(text: string, start: number, end: number, insert: string): string {
  return text.slice(0, start) + insert + text.slice(end);
}

/** Finds the nearest entry before (step -1) or after (step 1) `index` that has a block on the given side. */
function neighbour(entries: Entry[], index: number, side: "old" | "new", step: 1 | -1): number | undefined {
  for (let k = index + step; k >= 0 && k < entries.length; k += step) {
    const value = entries[k][side];
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Moves one block from one version to the other: from `from` (with blocks `fromBlocks`, the side
 * that has the block) into `to` (the side that does not). Returns the new text of `to`.
 * The block takes the text between it and the block before it along, such as a blank line or a list marker.
 */
function copyBlock(review: Review, hunk: Hunk, fromSide: "old" | "new", from: string, to: string): string {
  const toSide = fromSide === "old" ? "new" : "old";
  const fromBlocks = fromSide === "old" ? review.oldBlocks : review.newBlocks;
  const toBlocks = toSide === "old" ? review.oldBlocks : review.newBlocks;
  const first = fromBlocks[hunk[fromSide]!];
  const last = fromBlocks[(fromSide === "old" ? hunk.oldEnd : undefined) ?? hunk[fromSide]!];
  const prevFrom = neighbour(review.entries, hunk.entry, fromSide, -1);
  const prevTo = neighbour(review.entries, hunk.entry, toSide, -1);
  if (prevFrom !== undefined && prevTo !== undefined) {
    return splice(to, toBlocks[prevTo].end, toBlocks[prevTo].end, from.slice(fromBlocks[prevFrom].end, last.end));
  }
  // The blocks start the document: they take the text up to the next block along.
  const entryEnd = hunk.entryEnd ?? hunk.entry;
  const nextFrom = neighbour(review.entries, entryEnd, fromSide, 1);
  const nextTo = neighbour(review.entries, entryEnd, toSide, 1);
  const at = nextTo !== undefined ? toBlocks[nextTo].start : to.length;
  const piece = from.slice(first.start, nextFrom !== undefined ? fromBlocks[nextFrom].start : last.end);
  return splice(to, at, at, piece);
}

/** Removes the blocks of a hunk from a version, with the text between them and the block before them. */
function removeBlock(review: Review, hunk: Hunk, side: "old" | "new", text: string): string {
  const list = side === "old" ? review.oldBlocks : review.newBlocks;
  const first = list[hunk[side]!];
  const last = list[(side === "old" ? hunk.oldEnd : undefined) ?? hunk[side]!];
  const prev = neighbour(review.entries, hunk.entry, side, -1);
  if (prev !== undefined) return splice(text, list[prev].end, last.end, "");
  const next = neighbour(review.entries, hunk.entryEnd ?? hunk.entry, side, 1);
  return splice(text, first.start, next !== undefined ? list[next].start : last.end, "");
}

/** Accepts a hunk: returns the new baseline, which now has the change. */
export function acceptHunk(review: Review, hunk: Hunk, baseline: string, current: string): string {
  if (hunk.kind === "mod") {
    const o = review.oldBlocks[hunk.old!];
    const n = review.newBlocks[hunk.new!];
    return splice(baseline, o.start, o.end, current.slice(n.start, n.end));
  }
  if (hunk.kind === "add") return copyBlock(review, hunk, "new", current, baseline);
  return removeBlock(review, hunk, "old", baseline);
}

/** Rejects a hunk: returns the new current text, which has the old block back. */
export function rejectHunk(review: Review, hunk: Hunk, baseline: string, current: string): string {
  if (hunk.kind === "mod") {
    const o = review.oldBlocks[hunk.old!];
    const n = review.newBlocks[hunk.new!];
    return splice(current, n.start, n.end, baseline.slice(o.start, o.end));
  }
  if (hunk.kind === "del") return copyBlock(review, hunk, "old", baseline, current);
  return removeBlock(review, hunk, "new", current);
}

/** A piece of a word diff: text that stayed, was removed or was added. */
export interface Piece {
  type: "eq" | "del" | "ins";
  text: string;
}

/** Splits text into words, runs of white space and single other characters. */
function tokens(text: string): string[] {
  return text.match(/\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}_]/gu) ?? [];
}

/** Returns the word diff of two texts. Removed text comes before added text at each change. */
export function wordDiff(before: string, after: string): Piece[] {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length * b.length > 4_000_000) return [{ type: "del", text: before }, { type: "ins", text: after }].filter((p) => p.text) as Piece[];
  const pairs = lcs(a, b, (x, y) => x === y);
  const raw: Piece[] = [];
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (i < pi) raw.push({ type: "del", text: a.slice(i, pi).join("") });
    if (j < pj) raw.push({ type: "ins", text: b.slice(j, pj).join("") });
    if (pi < a.length) raw.push({ type: "eq", text: a[pi] });
    i = pi + 1;
    j = pj + 1;
  }
  // White space alone between two changes becomes part of both, so a change reads as one phrase.
  for (let k = 1; k < raw.length - 1; k++) {
    if (raw[k].type === "eq" && /^\s+$/.test(raw[k].text) && raw[k - 1].type !== "eq" && raw[k + 1].type !== "eq") {
      raw.splice(k, 1, { type: "del", text: raw[k].text }, { type: "ins", text: raw[k].text });
    }
  }
  // Join neighbours: in each run of changes, all removed text, then all added text.
  const out: Piece[] = [];
  let k = 0;
  while (k < raw.length) {
    if (raw[k].type === "eq") {
      const last = out[out.length - 1];
      if (last?.type === "eq") last.text += raw[k].text;
      else out.push({ ...raw[k] });
      k++;
      continue;
    }
    let del = "";
    let ins = "";
    while (k < raw.length && raw[k].type !== "eq") {
      if (raw[k].type === "del") del += raw[k].text;
      else ins += raw[k].text;
      k++;
    }
    if (del) out.push({ type: "del", text: del });
    if (ins) out.push({ type: "ins", text: ins });
  }
  return out;
}

/**
 * Pure functions that split a Markdown document into its YAML header and body,
 * and that find the smallest text change between two versions of a document.
 */

/** A document split into the raw header block (with its `---` lines) and the body. */
export interface SplitDocument {
  head: string;
  body: string;
}

/** One text replacement: the text from `start` to `end` in the old text becomes `text`. */
export interface TextChange {
  start: number;
  end: number;
  text: string;
}

const HEADER = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** Splits a document into the header block and the body. A document without a header has an empty head. */
export function splitDocument(text: string): SplitDocument {
  const match = HEADER.exec(text);
  if (!match) return { head: "", body: text };
  return { head: match[0], body: text.slice(match[0].length) };
}

/** Returns the YAML text between the `---` lines of a header block. */
export function headerYaml(head: string): string {
  return head.replace(/^---[ \t]*\r?\n/, "").replace(/\r?\n?---[ \t]*(?:\r?\n)?$/, "");
}

/** Builds a header block from YAML text. Empty YAML gives an empty head. */
export function headerBlock(yaml: string): string {
  const text = yaml.replace(/\s+$/, "");
  return text ? `---\n${text}\n---\n` : "";
}

/**
 * Gives the editor output the same trailing whitespace as the previous body,
 * so that an edit does not add or remove the final newline of the file.
 */
export function keepTrailing(markdown: string, previousBody: string): string {
  const trailing = /\s*$/.exec(previousBody)?.[0] ?? "";
  return markdown.replace(/\s+$/, "") + (trailing || "\n");
}

/** Returns the smallest single replacement that turns `before` into `after`, or null when they are equal. */
export function minimalChange(before: string, after: string): TextChange | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  return { start, end: endBefore, text: after.slice(start, endAfter) };
}

/** Helpers for links in a document, used by the editor and by the extension. */

/** What a link points to: a web page (or any other scheme), another file, or a heading in the same document. */
export type LinkKind = "web" | "file" | "anchor";

/** Returns what a link points to. */
export function linkKind(href: string): LinkKind {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return "web";
  if (href.startsWith("#")) return "anchor";
  return "file";
}

/** Splits a link into the file part and the heading part after `#`, both decoded. */
export function splitLink(href: string): { file: string; anchor: string } {
  const hash = href.indexOf("#");
  const file = hash < 0 ? href : href.slice(0, hash);
  const anchor = hash < 0 ? "" : href.slice(hash + 1);
  return { file: safeDecode(file), anchor: safeDecode(anchor) };
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Returns a short text for a link that fits a small pop-up:
 * `https://linear.app/acme/issue/ENG-1/fix` → `linear.app/…/fix`, `docs/notes/plan.md#goals` → `plan.md#goals`.
 */
export function shortLink(href: string): string {
  const kind = linkKind(href);
  if (kind === "anchor") return safeDecode(href);
  if (kind === "web") {
    const match = /^(?:https?:)?\/\/([^/?#]+)([^?#]*)/i.exec(href);
    if (!match) return href;
    const host = match[1].replace(/^www\./, "");
    const parts = match[2].split("/").filter(Boolean);
    if (parts.length === 0) return host;
    if (parts.length === 1) return `${host}/${safeDecode(parts[0])}`;
    return `${host}/…/${safeDecode(parts[parts.length - 1])}`;
  }
  const { file, anchor } = splitLink(href);
  const name = file.split("/").filter(Boolean).pop() ?? file;
  return anchor ? `${name}#${anchor}` : name;
}

/** Returns the anchor of a heading as GitHub makes it: lower case, punctuation removed, spaces as dashes. */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/**
 * Returns the index of the heading that an anchor points to, or -1.
 * Like on GitHub, the second heading with the same text has the anchor `text-1`, the third `text-2`.
 */
export function findHeading(headings: string[], anchor: string): number {
  const wanted = safeDecode(anchor).toLowerCase();
  const seen = new Map<string, number>();
  for (let i = 0; i < headings.length; i++) {
    const base = headingSlug(headings[i]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const slug = count === 0 ? base : `${base}-${count}`;
    if (slug === wanted) return i;
  }
  // A link written by hand may use the heading text itself.
  return headings.findIndex((heading) => heading.trim().toLowerCase() === wanted);
}

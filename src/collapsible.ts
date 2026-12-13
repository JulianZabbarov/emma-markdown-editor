/**
 * Collapsible headings in Markdown.
 *
 * A collapsible heading is a normal heading line with a marker at its end: `## Title <!-- collapsible -->`.
 * Its section is every block below it until the next heading of the same or a higher level.
 *
 * The editor and the static view both use this module. It has no editor or VS Code dependency.
 */
import type { Heading, Nodes, Root } from "mdast";

/** The marker at the end of a collapsible heading line. */
export const COLLAPSIBLE_MARK = "<!-- collapsible -->";

/** The width of one indentation step of a collapsible section, in pixels. */
export const SECTION_INDENT = 24;

/** Returns true when the heading of the Markdown tree carries the collapsible marker. */
export function isCollapsibleHeading(node: Heading): boolean {
  return (node.data as { collapsible?: boolean } | undefined)?.collapsible === true;
}

/** Removes the collapsible marker from the end of a heading and records it in the data of the heading. */
function readHeadingMark(heading: Heading): void {
  const last = heading.children[heading.children.length - 1];
  if (!last || last.type !== "html" || last.value.trim() !== COLLAPSIBLE_MARK) return;
  heading.children.pop();
  const before = heading.children[heading.children.length - 1];
  if (before && before.type === "text") {
    before.value = before.value.replace(/\s+$/, "");
    if (!before.value) heading.children.pop();
  }
  heading.data = { ...(heading.data ?? {}), collapsible: true } as Heading["data"];
}

/** Reads the collapsible markers of every heading in a node and in the nodes inside it. */
function visit(node: Nodes): void {
  if (node.type === "heading") readHeadingMark(node);
  else if ("children" in node) for (const child of node.children) visit(child);
}

/** Changes the Markdown tree in place: the marker of a collapsible heading becomes data of the heading. */
export function readCollapsibles(tree: Root): void {
  visit(tree);
}

/** What the indentation of a block depends on. */
export interface SectionBlock {
  /** The heading level, or 0 for a block that is not a heading. */
  level: number;
  /** True for a collapsible heading. */
  collapsible: boolean;
  /** True for a collapsible heading whose section is closed. */
  collapsed: boolean;
}

/** The place of a block among the collapsible headings above it. */
export interface SectionLayout {
  /** The number of indentation steps of the block. */
  indent: number;
  /** True when the block is inside a closed section. */
  hidden: boolean;
  /** The index of the closest collapsible heading whose section holds the block, or -1. */
  owner: number;
}

/**
 * Returns the indentation of each block of a list of sibling blocks.
 * A collapsible heading and the blocks of its section are indented one step more than the blocks around it.
 * The open or close button of the heading sits in that step, left of the heading text.
 */
export function sectionLayout(blocks: SectionBlock[]): SectionLayout[] {
  const stack: { level: number; collapsed: boolean; index: number }[] = [];
  return blocks.map((block, index) => {
    if (block.level) while (stack.length && stack[stack.length - 1].level >= block.level) stack.pop();
    const hidden = stack.some((s) => s.collapsed);
    const owner = stack.length ? stack[stack.length - 1].index : -1;
    if (block.level && block.collapsible) stack.push({ level: block.level, collapsed: block.collapsed, index });
    return { indent: stack.length, hidden, owner };
  });
}

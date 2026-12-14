/**
 * Renders a Markdown document as static HTML with the same structure as the editor.
 *
 * The extension puts this HTML into the page, so the document shows as soon as the page loads.
 * The editor replaces it when it is ready. The module has no VS Code dependency, so the tests can use it.
 */
import type { AlignType, Nodes, Parents, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { CHECKBOX_CHECKED as CHECKED, CHECKBOX_UNCHECKED as UNCHECKED, DIAGRAM_ID } from "./shared";
import { SECTION_INDENT, isCollapsibleHeading, readCollapsibles, sectionLayout } from "./collapsible";


/** Returns the cached SVG of a diagram, or undefined when there is none. */
export type DiagramLookup = (source: string) => string | undefined;

/** The icons of the list labels, the same as in the editor. */
const BULLET = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /></svg>`;

/** Escapes text for HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/** Renders the children of a node. */
function children(node: Parents, ctx: Context): string {
  return node.children.map((child) => render(child as Nodes, ctx)).join("");
}

/** State for one rendering: the diagram cache and a counter for diagram IDs. */
interface Context {
  diagrams: DiagramLookup;
  count: number;
}

/** Renders a code block with line numbers, like the CodeMirror block of the editor. */
function codeBlock(value: string): string {
  const lines = value.split("\n");
  const numbers = lines.map((_, i) => `<div class="cm-gutterElement">${i + 1}</div>`).join("");
  const text = lines.map((line) => `<div class="cm-line">${line ? escapeHtml(line) : "<br>"}</div>`).join("");
  return (
    `<div class="milkdown-code-block"><div class="codemirror-host"><div class="cm-editor"><div class="cm-scroller">` +
    `<div class="cm-gutters"><div class="cm-gutter cm-lineNumbers">${numbers}</div></div>` +
    `<div class="cm-content">${text}</div></div></div></div></div>`
  );
}

/** Renders a Mermaid block as a diagram card. Without a cached SVG, the card is an empty box of a usual size. */
function diagramBlock(source: string, ctx: Context): string {
  const svg = ctx.diagrams(source);
  const view = svg
    ? `<div class="emma-diagram-view">${svg.split(DIAGRAM_ID).join(`emma-static-${++ctx.count}`)}</div>`
    : `<div class="emma-diagram-view emma-static-pending"></div>`;
  return `<div class="milkdown-code-block"><div class="codemirror-host hidden"></div><div class="preview-panel"><div class="preview"><div class="emma-diagram">${view}</div></div></div></div>`;
}

/** Renders a list in the structure of the list items of the editor. */
function list(node: Extract<Nodes, { type: "list" }>, ctx: Context): string {
  const start = node.start ?? 1;
  const items = node.children
    .map((item, i) => {
      let label: string;
      if (item.checked === true) label = `<span class="milkdown-icon label checked">${CHECKED}</span>`;
      else if (item.checked === false) label = `<span class="milkdown-icon label unchecked">${UNCHECKED}</span>`;
      else if (node.ordered) label = `<span class="milkdown-icon label ordered">${start + i}.</span>`;
      else label = `<span class="milkdown-icon label bullet">${BULLET}</span>`;
      return (
        `<div class="milkdown-list-item-block"><li class="list-item"><div class="label-wrapper">${label}</div>` +
        `<div class="children"><div class="content-dom">${children(item, ctx)}</div></div></li></div>`
      );
    })
    .join("");
  return node.ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
}

/** Renders a table in the structure of the table block of the editor. */
function table(node: Extract<Nodes, { type: "table" }>, ctx: Context): string {
  const align = (i: number): string => {
    const a: AlignType | undefined = node.align?.[i];
    return a ? ` style="text-align: ${a}"` : "";
  };
  const rows = node.children
    .map((row, r) => {
      const tag = r === 0 ? "th" : "td";
      const cells = row.children.map((cell, i) => `<${tag}${align(i)}><p>${children(cell, ctx)}</p></${tag}>`).join("");
      return r === 0 ? `<tr data-is-header="true">${cells}</tr>` : `<tr>${cells}</tr>`;
    })
    .join("");
  return `<div class="milkdown-table-block"><div><div class="table-wrapper"><table class="children"><tbody class="content-dom">${rows}</tbody></table></div></div></div>`;
}

/** The triangle of an open section, the same as in the editor. */
const TOGGLE = `<span class="emma-toggle" contenteditable="false"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 4.5h9L8 11.5z" fill="currentColor"/></svg></span>`;

/** Renders sibling blocks with the indentation of collapsible sections. Every section shows open. */
function sectionBlocks(blocks: RootContent[], ctx: Context): string {
  const layout = sectionLayout(
    blocks.map((block) => {
      const heading = block.type === "heading";
      return { level: heading ? block.depth : 0, collapsible: heading && isCollapsibleHeading(block), collapsed: false };
    }),
  );
  return blocks
    .map((block, i) => {
      const html = render(block, ctx);
      const indent = layout[i].indent;
      return indent ? `<div class="emma-indented" style="--emma-indent: ${indent * SECTION_INDENT}px">${html}</div>` : html;
    })
    .join("");
}

/** Renders one Markdown node. */
function render(node: Nodes | RootContent, ctx: Context): string {
  switch (node.type) {
    case "root":
      return sectionBlocks(node.children, ctx);
    case "heading": {
      const toggle = isCollapsibleHeading(node) ? TOGGLE : "";
      const cls = toggle ? ' class="emma-toggle-block"' : "";
      return `<h${node.depth}${cls}>${toggle}${children(node, ctx)}</h${node.depth}>`;
    }
    case "paragraph":
      return `<p>${children(node, ctx)}</p>`;
    case "text":
      return escapeHtml(node.value);
    case "emphasis":
      return `<em>${children(node, ctx)}</em>`;
    case "strong":
      return `<strong>${children(node, ctx)}</strong>`;
    case "delete":
      return `<del>${children(node, ctx)}</del>`;
    case "inlineCode":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "break":
      return "<br>";
    case "link":
      return `<a href="${escapeHtml(node.url)}">${children(node, ctx)}</a>`;
    case "image":
      return `<img src="${escapeHtml(node.url)}" alt="${escapeHtml(node.alt ?? "")}">`;
    case "html":
      return escapeHtml(node.value);
    case "thematicBreak":
      return "<hr>";
    case "blockquote":
      return `<blockquote>${children(node, ctx)}</blockquote>`;
    case "list":
      return list(node, ctx);
    case "table":
      return table(node, ctx);
    case "code":
      return node.lang?.toLowerCase() === "mermaid" ? diagramBlock(node.value, ctx) : codeBlock(node.value);
    case "definition":
    case "footnoteDefinition":
    case "yaml":
      return "";
    default:
      return "children" in node ? children(node as Parents, ctx) : "value" in node ? escapeHtml(String(node.value)) : "";
  }
}

/** Returns the source of every Mermaid block in the Markdown text. */
export function mermaidSources(markdown: string): string[] {
  const sources: string[] = [];
  const visit = (node: Nodes): void => {
    if (node.type === "code" && node.lang?.toLowerCase() === "mermaid") sources.push(node.value);
    if ("children" in node) for (const child of node.children) visit(child as Nodes);
  };
  visit(parse(markdown));
  return sources;
}

/** Parses Markdown with the GitHub extensions, like the editor. */
function parse(markdown: string): Nodes {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  readCollapsibles(tree);
  return tree;
}

/** Renders the body of a document (the Markdown after the header) as static editor HTML. */
export function renderStaticBody(markdown: string, diagrams: DiagramLookup = () => undefined): string {
  let html: string;
  try {
    html = render(parse(markdown), { diagrams, count: 0 });
  } catch {
    html = "";
  }
  return `<div class="milkdown emma-static"><div class="ProseMirror editor">${html}</div></div>`;
}

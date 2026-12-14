import { test } from "node:test";
import assert from "node:assert/strict";
import { mermaidSources, renderStaticBody } from "../src/static-view";
import { buildPage, scriptJson } from "../src/page";
import { renderHeaderHtml } from "../src/header";
import { DIAGRAM_ID } from "../src/shared";

test("renderStaticBody wraps the document like the editor", () => {
  const html = renderStaticBody("# Title\n\nSome *text*.");
  assert.ok(html.startsWith('<div class="milkdown emma-static"><div class="ProseMirror editor">'));
  assert.ok(html.includes("<h1>Title</h1>"));
  assert.ok(html.includes("<p>Some <em>text</em>.</p>"));
});

test("renderStaticBody escapes text and raw HTML", () => {
  const html = renderStaticBody('a <b>x</b> & "y"\n\n<script>alert(1)</script>');
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;"));
});

test("renderStaticBody renders lists, tasks and ordered lists with editor labels", () => {
  const html = renderStaticBody("- a\n- [x] b\n\n3. c\n4. d");
  assert.ok(html.includes('class="milkdown-icon label bullet"'));
  assert.ok(html.includes('class="milkdown-icon label checked"'));
  assert.ok(html.includes('<span class="milkdown-icon label ordered">3.</span>'));
  assert.ok(html.includes('<span class="milkdown-icon label ordered">4.</span>'));
});

test("renderStaticBody renders code with line numbers and tables with a header row", () => {
  const html = renderStaticBody("```js\nconst a = 1;\n\nb();\n```\n\n| A | B |\n| :-- | --: |\n| 1 | 2 |");
  assert.equal((html.match(/cm-gutterElement/g) ?? []).length, 3);
  assert.ok(html.includes('<div class="cm-line"><br></div>'));
  assert.ok(html.includes('<tr data-is-header="true"><th style="text-align: left"><p>A</p></th>'));
  assert.ok(html.includes('<td style="text-align: right"><p>2</p></td>'));
});

test("renderStaticBody shows a cached diagram with its own ID, and an empty box without one", () => {
  const source = "flowchart LR\n  A --> B";
  const md = "```mermaid\n" + source + "\n```";
  const cached = renderStaticBody(md, (s) => (s === source ? `<svg id="${DIAGRAM_ID}"><style>#${DIAGRAM_ID}{}</style></svg>` : undefined));
  assert.ok(cached.includes('<svg id="emma-static-1"><style>#emma-static-1{}</style></svg>'));
  assert.ok(renderStaticBody(md).includes("emma-static-pending"));
  assert.deepEqual(mermaidSources("text\n\n" + md + "\n\n```js\nx\n```"), [source]);
});

test("scriptJson cannot end the script element", () => {
  const json = scriptJson({ text: "</script><script>alert(1)</script>" });
  assert.ok(!json.includes("</script>"));
  assert.deepEqual(JSON.parse(json), { text: "</script><script>alert(1)</script>" });
});

test("buildPage puts the static document, the data and the preloads into the page", () => {
  const page = buildPage(
    { css: "c.css", script: "e.js", preload: ["chunks/a.js"], cspSource: "src", nonce: "n" },
    { header: renderHeaderHtml("---\ntitle: T\n---\n"), body: "<div>B</div>", initial: { text: "x" } },
  );
  assert.ok(page.includes('<link rel="modulepreload" href="chunks/a.js">'));
  assert.ok(page.includes('<div id="header"><div class="header-toolbar'));
  assert.ok(page.includes('<div id="app"><div>B</div></div>'));
  assert.ok(page.includes('<script type="application/json" id="emma-initial">{"text":"x"}</script>'));
  assert.ok(buildPage({ css: "c", script: "e", cspSource: "s", nonce: "n" }).includes('<div id="header" hidden></div>'));
});

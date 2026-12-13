import { test } from "node:test";
import assert from "node:assert/strict";
import { headerBlock, headerYaml, keepTrailing, minimalChange, splitDocument } from "../src/sync";
import { parseHeader, renderProperties, trustTier } from "../src/header";

test("splitDocument separates the header block from the body", () => {
  const { head, body } = splitDocument("---\ntype: Plan\n---\n\n# Title\n");
  assert.equal(head, "---\ntype: Plan\n---\n");
  assert.equal(body, "\n# Title\n");
});

test("splitDocument keeps a document without a header as body", () => {
  assert.deepEqual(splitDocument("# Title\n---\nx"), { head: "", body: "# Title\n---\nx" });
});

test("splitDocument handles Windows line endings", () => {
  const { head, body } = splitDocument("---\r\ntype: Plan\r\n---\r\nbody");
  assert.equal(head, "---\r\ntype: Plan\r\n---\r\n");
  assert.equal(body, "body");
});

test("headerYaml and headerBlock convert between block and YAML", () => {
  assert.equal(headerYaml("---\na: 1\nb: 2\n---\n"), "a: 1\nb: 2");
  assert.equal(headerBlock("a: 1\n\n"), "---\na: 1\n---\n");
  assert.equal(headerBlock("  \n"), "");
});

test("keepTrailing keeps the final newlines of the previous body", () => {
  assert.equal(keepTrailing("# x", "# y\n"), "# x\n");
  assert.equal(keepTrailing("# x\n\n\n", "# y\n\n"), "# x\n\n");
  assert.equal(keepTrailing("# x", ""), "# x\n");
});

test("minimalChange replaces only the changed middle part", () => {
  assert.equal(minimalChange("same", "same"), null);
  assert.deepEqual(minimalChange("hello world", "hello brave world"), { start: 6, end: 6, text: "brave " });
  assert.deepEqual(minimalChange("abcabc", "abc"), { start: 3, end: 6, text: "" });
  assert.deepEqual(minimalChange("", "x"), { start: 0, end: 0, text: "x" });
});

test("minimalChange output rebuilds the new text", () => {
  const before = "---\ntype: Plan\n---\n# A\n\n| a | b |\n";
  const after = "---\ntype: Plan\nid: P-01\n---\n# A\n\n| a | c |\n";
  const c = minimalChange(before, after);
  assert.ok(c);
  assert.equal(before.slice(0, c.start) + c.text + before.slice(c.end), after);
});

test("parseHeader reports invalid YAML and empty headers", () => {
  assert.ok(parseHeader("title: [unclosed").error);
  assert.deepEqual(parseHeader(""), { data: undefined, error: undefined });
  assert.equal(parseHeader("type: Plan").data?.type, "Plan");
});

test("renderProperties shows the title and status as metadata", () => {
  const html = renderProperties(parseHeader("type: Plan\nid: P-01\ntitle: Roll out\nstatus: draft\nverified: { by: 'human:me', at: 2026-01-01 }"));
  assert.match(html, /<h1 class="meta-title"[^>]*>Roll out<\/h1>/);
  assert.match(html, /status-draft/);
  assert.match(html, /trust-human-reviewed/);
});

test("renderProperties shows a field for every key in the order of the YAML", () => {
  const html = renderProperties(parseHeader("title: T\ndescription: D\nid: C-nn\ntype: Capability\nlast-edited-by: Julian\nlast-edited-on: 2026/12/11"));
  const labels = [...html.matchAll(/field-label">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(labels, ["ID", "Type", "Last edited by", "Last edited on"]);
  for (const label of ["Status", "Owner", "Trust", "Tags", "Created", "Updated"]) assert.ok(!html.includes(`>${label}<`), label);
  assert.ok(!html.includes("pill"));
  assert.match(html, /<div class="field-text" contenteditable="plaintext-only"[^>]*data-key="last-edited-by"[^>]*>Julian<\/div>/);
});

test("renderProperties keeps the YAML order for mixed fields", () => {
  const html = renderProperties(parseHeader("owner: human:me\nstatus: draft\ntags: [a]\ncreated: 2026-01-02"));
  const labels = [...html.matchAll(/field-label">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(labels, ["Owner", "Status", "Tags", "Created"]);
  assert.match(html, /data-key="created"[^>]*>2026-01-02</);
});

test("renderProperties links sources to their resource", () => {
  const html = renderProperties(parseHeader("sources:\n  - id: aws\n    resource: https://aws.example/doc"));
  assert.match(html, /data-href="https:\/\/aws.example\/doc"/);
  assert.match(html, />aws</);
});

test("trustTier follows the OKF rules", () => {
  assert.equal(trustTier(undefined), "unverified");
  assert.equal(trustTier({ by: "process:ci" }), "machine-confirmed");
  assert.equal(trustTier([{ by: "agent/1" }, { by: "human:x" }]), "human-reviewed");
});

test("renderProperties shows dates without seconds", () => {
  const html = renderProperties(parseHeader("created: 2026-11-23\ngenerated: { by: agent/1, at: 2026-11-23T14:25:48Z }"));
  assert.match(html, />2026-11-23</);
  assert.match(html, /2026-11-23 14:25</);
});

import { setHeaderValue } from "../src/header";

test("setHeaderValue keeps comments, quotes and other lines", () => {
  const yaml = 'title: "{Name}"\nstatus: draft      # draft | stable\nowner: human:me\ntags: [a]';
  assert.equal(setHeaderValue(yaml, "status", "stable"), 'title: "{Name}"\nstatus: stable     # draft | stable\nowner: human:me\ntags: [a]');
  assert.equal(setHeaderValue(yaml, "title", "Roll out"), 'title: "Roll out"\nstatus: draft      # draft | stable\nowner: human:me\ntags: [a]');
  assert.equal(setHeaderValue(yaml, "tags", ["a", "b c", "{x}"]).split("\n")[3], 'tags: [a, b c, "{x}"]');
  assert.equal(setHeaderValue(yaml, "owner", ""), 'title: "{Name}"\nstatus: draft      # draft | stable\ntags: [a]');
  assert.equal(setHeaderValue(yaml, "created", "2026-01-02"), `${yaml}\ncreated: 2026-01-02`);
  assert.equal(setHeaderValue("tags:\n  - a\n  - b\nid: X", "tags", ["c"]), "tags: [c]\nid: X");
  assert.equal(setHeaderValue("id: X", "note", "a: b"), 'id: X\nnote: "a: b"');
});

test("renderProperties marks fields as editable and hides the type line", () => {
  const html = renderProperties(parseHeader("type: Plan\nid: P-01\ntitle: T\nstatus: draft\nowner: human:me\ntags: [a, b]\nincrement: 2"));
  assert.ok(!html.includes("type-badge"));
  assert.match(html, /data-key="title"/);
  assert.match(html, /data-key="status"[^>]*data-kind="status"/);
  assert.match(html, /data-key="owner"[^>]*>human:me</);
  assert.match(html, /data-key="tags" data-list="1"[^>]*>a, b</);
  assert.match(html, /data-key="increment"[^>]*>2</);
});

test("renderProperties shows only the given YAML editor in the YAML view", () => {
  const html = renderProperties(parseHeader("title: T\ndescription: D"), "<textarea></textarea>");
  assert.match(html, /<textarea><\/textarea>/);
  assert.ok(!html.includes("meta-title"));
  assert.ok(!html.includes("meta-desc"));
});

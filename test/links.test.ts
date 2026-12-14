import { test } from "node:test";
import assert from "node:assert/strict";
import { findHeading, headingSlug, linkKind, shortLink, splitLink } from "../src/links";

test("linkKind tells web links, files and headings apart", () => {
  assert.equal(linkKind("https://example.com"), "web");
  assert.equal(linkKind("mailto:a@b.c"), "web");
  assert.equal(linkKind("#goals"), "anchor");
  assert.equal(linkKind("docs/plan.md#goals"), "file");
  assert.equal(linkKind("../plan.md"), "file");
});

test("splitLink decodes the file and the heading", () => {
  assert.deepEqual(splitLink("My%20Doc.md#n%C3%A4chste-schritte"), { file: "My Doc.md", anchor: "nächste-schritte" });
  assert.deepEqual(splitLink("plan.md"), { file: "plan.md", anchor: "" });
});

test("shortLink keeps the host and the last part of a web link", () => {
  assert.equal(shortLink("https://linear.app/acme/issue/ENG-1423/sync-fix"), "linear.app/…/sync-fix");
  assert.equal(shortLink("https://www.example.com/"), "example.com");
  assert.equal(shortLink("https://example.com/page"), "example.com/page");
  assert.equal(shortLink("docs/notes/plan.md#goals"), "plan.md#goals");
  assert.equal(shortLink("#goals"), "#goals");
});

test("headingSlug makes anchors like GitHub", () => {
  assert.equal(headingSlug("Nächste Schritte!"), "nächste-schritte");
  assert.equal(headingSlug("API: v2 (beta)"), "api-v2-beta");
});

test("findHeading counts headings with the same text", () => {
  const headings = ["Intro", "Notes", "Notes", "Nächste Schritte"];
  assert.equal(findHeading(headings, "notes"), 1);
  assert.equal(findHeading(headings, "notes-1"), 2);
  assert.equal(findHeading(headings, "n%C3%A4chste-schritte"), 3);
  assert.equal(findHeading(headings, "Intro"), 0);
  assert.equal(findHeading(headings, "missing"), -1);
});

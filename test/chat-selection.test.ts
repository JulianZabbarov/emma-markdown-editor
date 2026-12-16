import { test } from "node:test";
import assert from "node:assert/strict";
import { chatCommands, cursorSelection, selectionLines, type ChatEnvironment } from "../src/chat-selection";
import { isChatShortcut } from "../src/editor/chat";

const doc = [
  "# Title", // 0
  "", // 1
  "A first paragraph with **bold** text", // 2
  "that wraps onto a second line.", // 3
  "", // 4
  "- one item", // 5
  "- two [link](https://example.com) item", // 6
  "- three", // 7
  "", // 8
  "```js", // 9
  "const a = 1;", // 10
  "const b = 2;", // 11
  "```", // 12
].join("\n");

test("A selection inside one paragraph gives its line, with Markdown syntax in the line", () => {
  assert.deepEqual(selectionLines(doc, { fromBlock: 1, toBlock: 1, blockCount: 4, text: "with bold text" }), { start: 2, end: 2 });
});

test("A selection across a wrapped paragraph gives both lines", () => {
  assert.deepEqual(selectionLines(doc, { fromBlock: 1, toBlock: 1, blockCount: 4, text: "bold text that wraps onto" }), { start: 2, end: 3 });
});

test("A selection from the heading into the list gives the lines from the heading to the selected item", () => {
  const text = "Title\nA first paragraph with bold text that wraps onto a second line.\none item\ntwo link";
  assert.deepEqual(selectionLines(doc, { fromBlock: 0, toBlock: 2, blockCount: 4, text }), { start: 0, end: 6 });
});

test("A selection in a code block gives the selected code lines", () => {
  assert.deepEqual(selectionLines(doc, { fromBlock: 3, toBlock: 3, blockCount: 4, text: "const b = 2;" }), { start: 11, end: 11 });
});

test("Without selected text, the lines of the blocks count", () => {
  assert.deepEqual(selectionLines(doc, { fromBlock: 2, toBlock: 2, blockCount: 4, text: "" }), { start: 5, end: 7 });
});

test("Link definitions are not blocks in the editor", () => {
  const md = "Intro\n\n[ref]: https://example.com\n\nOutro text";
  assert.deepEqual(selectionLines(md, { fromBlock: 1, toBlock: 1, blockCount: 2, text: "Outro" }), { start: 4, end: 4 });
});

test("When the blocks do not match, the text is searched in the whole document", () => {
  assert.deepEqual(selectionLines(doc, { fromBlock: 0, toBlock: 0, blockCount: 9, text: "three" }), { start: 7, end: 7 });
  assert.equal(selectionLines(doc, { fromBlock: 0, toBlock: 0, blockCount: 9, text: "not in the file" }), null);
});

const env = (parts: Partial<ChatEnvironment>): ChatEnvironment => ({
  appName: "Visual Studio Code",
  configured: "",
  claudeTabOpen: false,
  claudeInstalled: false,
  copilotInstalled: false,
  ...parts,
});

test("Cursor adds the selection to its own chat", () => {
  assert.equal(chatCommands(env({ appName: "Cursor" }))[0], "aichat.newchataction");
});

test("An open Claude Code tab comes first, in Cursor and in VS Code", () => {
  assert.equal(chatCommands(env({ appName: "Cursor", claudeTabOpen: true }))[0], "claude-vscode.insertAtMention");
  assert.equal(chatCommands(env({ claudeTabOpen: true, copilotInstalled: true }))[0], "claude-vscode.insertAtMention");
});

test("VS Code uses its own chat, and Claude Code when Copilot is not installed", () => {
  assert.equal(chatCommands(env({ copilotInstalled: true, claudeInstalled: true }))[0], "workbench.action.chat.attachSelection");
  assert.equal(chatCommands(env({ claudeInstalled: true }))[0], "claude-vscode.insertAtMention");
});

test("A command from the settings is the only one", () => {
  assert.deepEqual(chatCommands(env({ appName: "Cursor", configured: " my.command " })), ["my.command"]);
});

test("Cmd+L on a Mac and Ctrl+L elsewhere add to the chat", () => {
  const key = { key: "l", keyCode: 76, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  assert.equal(isChatShortcut({ ...key, metaKey: true }, true), true);
  assert.equal(isChatShortcut({ ...key, ctrlKey: true }, true), false);
  assert.equal(isChatShortcut({ ...key, ctrlKey: true }, false), true);
  assert.equal(isChatShortcut({ ...key, metaKey: true, shiftKey: true }, true), false);
});

test("cursorSelection counts lines and columns from 1 and wraps the text in a code block", () => {
  const selection = cursorSelection("file:///a.md", "markdown", 2, 3, 5, "one\ntwo");
  assert.deepEqual(selection.range, { selectionStartLineNumber: 3, selectionStartColumn: 1, positionLineNumber: 4, positionColumn: 6 });
  assert.equal(selection.text, "```markdown\none\ntwo\n```");
  assert.equal(selection.rawText, "one\ntwo");
});

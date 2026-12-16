/**
 * Finds the lines of the Markdown source that a selection in the editor covers, so that the selection
 * can be added to an agent chat (Cmd+L), and picks the command that adds it to the chat.
 *
 * The editor knows the selection as top-level blocks and as plain text. The blocks give the lines of the
 * source roughly: the top-level nodes of the editor are the top-level nodes of the Markdown tree. The
 * selected text then narrows the lines down to the first and the last line that hold selected text.
 */
import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** The selection in the editor, as it is sent to this module. */
export interface EditorSelection {
  /** The index of the top-level block where the selection starts, and of the block where it ends. */
  fromBlock: number;
  toBlock: number;
  /** The number of top-level blocks in the editor. */
  blockCount: number;
  /** The selected text, with a line break between blocks. Empty when nothing is selected. */
  text: string;
}

/** Lines of a text, counted from 0. `end` is the last line, not the line after it. */
export interface LineRange {
  start: number;
  end: number;
}

/** Keeps only letters and digits, in lower case, so that Markdown syntax does not get in the way of a comparison. */
export function plain(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The top-level nodes of a Markdown text. */
function blocks(markdown: string): RootContent[] {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  return tree.children;
}

/** The first and the last line of a node, counted from 0. */
function nodeLines(node: RootContent): LineRange | null {
  if (!node.position) return null;
  return { start: node.position.start.line - 1, end: node.position.end.line - 1 };
}

/**
 * The first line in `lines` from `start` to `end` that holds `needle`, searched from the end when `backward`.
 * Shorter parts of the needle are tried when the whole needle is not found, because a selection may cross a
 * line break that the editor does not show.
 */
function findLine(lines: string[], range: LineRange, needle: string, backward: boolean): number | null {
  const plainLines = lines.map(plain);
  for (const size of [needle.length, 40, 16, 6]) {
    const part = backward ? needle.slice(-size) : needle.slice(0, size);
    if (!part) return null;
    if (backward) {
      for (let i = range.end; i >= range.start; i--) if (plainLines[i].includes(part)) return i;
    } else {
      for (let i = range.start; i <= range.end; i++) if (plainLines[i].includes(part)) return i;
    }
  }
  return null;
}

/**
 * Returns the lines of `markdown` that a selection covers, counted from 0, or null when they cannot be found.
 * `markdown` is the body of the document, without the YAML header.
 */
export function selectionLines(markdown: string, selection: EditorSelection): LineRange | null {
  const lines = markdown.split(/\r?\n/);
  // Link definitions are not blocks in the editor: their links point to the address directly.
  const nodes = blocks(markdown).filter((n) => n.type !== "definition");

  // The lines of the selected blocks. When the blocks do not match, the whole text is searched.
  let range: LineRange = { start: 0, end: Math.max(0, lines.length - 1) };
  const matched = nodes.length === selection.blockCount;
  if (matched) {
    const first = nodes[selection.fromBlock] && nodeLines(nodes[selection.fromBlock]);
    const last = nodes[selection.toBlock] && nodeLines(nodes[selection.toBlock]);
    if (first && last) range = { start: first.start, end: last.end };
  }

  const selected = selection.text.split("\n").map(plain).filter(Boolean);
  if (!selected.length) return matched ? range : null;
  const start = findLine(lines, range, selected[0], false);
  const end = findLine(lines, { start: start ?? range.start, end: range.end }, selected[selected.length - 1], true);
  if (start === null || end === null) return matched ? range : null;
  return { start, end: Math.max(start, end) };
}

/** What the extension knows about the app and the chats in it. */
export interface ChatEnvironment {
  /** The name of the app, such as "Cursor" or "Visual Studio Code". */
  appName: string;
  /** A command that the user set in the settings, or an empty text. */
  configured: string;
  /** True when a Claude Code chat is open in an editor tab. */
  claudeTabOpen: boolean;
  /** True when the Claude Code extension is installed, and when GitHub Copilot Chat is installed. */
  claudeInstalled: boolean;
  copilotInstalled: boolean;
}

const CLAUDE = "claude-vscode.insertAtMention";
/**
 * The command of Cursor that adds code selections to the chat. Unlike the commands below, it takes the
 * file and the lines as an argument, so no text editor has to open. It takes `{ codeSelections: CursorCodeSelection[] }`.
 */
export const CURSOR_SELECTION_COMMAND = "composer.addsymbolstocomposer";

/** One selection as the Cursor command takes it. Line and column numbers start at 1. */
export interface CursorCodeSelection<Uri = unknown> {
  uri: Uri;
  range: { selectionStartLineNumber: number; selectionStartColumn: number; positionLineNumber: number; positionColumn: number };
  /** The selected text in a fenced code block, as Cursor shows it in the chat. */
  text: string;
  /** The selected text. */
  rawText: string;
}

/** Builds the selection for lines of a document, counted from 0. `text` is the text of those lines. */
export function cursorSelection<Uri>(uri: Uri, languageId: string, first: number, last: number, lastColumn: number, text: string): CursorCodeSelection<Uri> {
  return {
    uri,
    range: { selectionStartLineNumber: first + 1, selectionStartColumn: 1, positionLineNumber: last + 1, positionColumn: lastColumn + 1 },
    text: "```" + languageId + "\n" + text + "\n```",
    rawText: text,
  };
}

export const CURSOR_COMMANDS = ["aichat.newchataction", "aichat.insertselectionintochat"];
const VSCODE_CHAT = ["workbench.action.chat.attachSelection", "github.copilot.chat.attachSelection"];

/**
 * The commands that add the selection of the active text editor to a chat, best first.
 * The extension runs the first one that exists.
 */
export function chatCommands(env: ChatEnvironment): string[] {
  if (env.configured.trim()) return [env.configured.trim()];
  const order: string[] = [];
  // An open Claude Code tab is the chat the user works in.
  if (env.claudeTabOpen) order.push(CLAUDE);
  if (/cursor/i.test(env.appName)) order.push(...CURSOR_COMMANDS);
  // Claude Code without Copilot: the chat of VS Code itself would open empty.
  if (env.claudeInstalled && !env.copilotInstalled) order.push(CLAUDE);
  order.push(...VSCODE_CHAT, CLAUDE);
  return [...new Set(order)];
}

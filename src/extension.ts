/** VS Code entry point for the emma editor: a WYSIWYG editor for Markdown files. */
import * as path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { renderHeaderHtml } from "./header";
import { buildPage } from "./page";
import { mermaidSources, renderStaticBody } from "./static-view";
import { minimalChange, splitDocument } from "./sync";

const VIEW_TYPE = "emma.editor";

type WebviewMessage =
  | { type: "ready"; theme?: string }
  | { type: "diagram"; theme: string; source: string; svg: string }
  | { type: "edit"; text: string }
  | { type: "openLink"; href: string }
  | { type: "copy"; text: string }
  | { type: "mascot"; enabled: boolean }
  | { type: "review"; baseline: string | null; text?: string };

/** The setting that shows or hides emma, the mascot in the corner of the editor. */
const MASCOT_SETTING = "emma.mascot.enabled";
const mascotEnabled = (): boolean => vscode.workspace.getConfiguration().get<boolean>(MASCOT_SETTING, false);

/** The setting that turns the review of changes from outside the editor, such as an agent's edits, on or off. */
const REVIEW_SETTING = "emma.review.enabled";
const reviewEnabled = (): boolean => vscode.workspace.getConfiguration().get<boolean>(REVIEW_SETTING, true);

/**
 * The review state of one document, shared by all editors of the document.
 * When a change comes from outside the editor (an agent, another editor, a tool), the text before
 * the change becomes the baseline. The editor then shows the difference and lets the user accept
 * or reject each change. Accepting moves the baseline forward, rejecting writes the old text back.
 */
interface DocumentState {
  /** The text before the changes that wait for review, or undefined when nothing waits. */
  baseline?: string;
  /** The text of the document after the last change that this state saw. */
  lastText: string;
  /** The last text that an editor of the document wrote. A change to exactly this text came from emma. */
  fromEmma?: string;
  panels: Set<vscode.WebviewPanel>;
  dispose(): void;
}

/** The most diagrams that the cache keeps, and the largest SVG it keeps, in characters. */
const CACHE_ENTRIES = 60;
const CACHE_SVG_MAX = 400_000;

/** One drawn diagram in the cache. */
interface CachedDiagram {
  svg: string;
  /** When the diagram was last used, in milliseconds. */
  used: number;
}

/**
 * Keeps the SVG of drawn Mermaid diagrams for each theme, so a document shows its diagrams at once when it opens.
 * The cache is saved in the global state of the extension.
 */
class DiagramCache {
  private static readonly KEY = "emma.diagramCache";
  private static readonly THEME_KEY = "emma.diagramTheme";
  private entries: Record<string, CachedDiagram>;

  constructor(private readonly state: vscode.Memento) {
    this.entries = state.get<Record<string, CachedDiagram>>(DiagramCache.KEY) ?? {};
  }

  /** The theme of the webview that last reported one. Diagrams are drawn in its colors. */
  get theme(): string {
    return this.state.get<string>(DiagramCache.THEME_KEY) ?? "";
  }

  set theme(theme: string) {
    if (theme !== this.theme) void this.state.update(DiagramCache.THEME_KEY, theme);
  }

  private static key(theme: string, source: string): string {
    return createHash("sha1").update(`${theme}\n${source}`).digest("hex");
  }

  /** Returns the SVG of a diagram in the given theme, or undefined. */
  get(theme: string, source: string): string | undefined {
    const entry = this.entries[DiagramCache.key(theme, source)];
    if (entry) entry.used = Date.now();
    return entry?.svg;
  }

  /** Saves the SVG of a diagram. The oldest diagrams are removed when the cache is full. */
  set(theme: string, source: string, svg: string): void {
    if (svg.length > CACHE_SVG_MAX) return;
    const key = DiagramCache.key(theme, source);
    if (this.entries[key]?.svg === svg) return;
    this.entries[key] = { svg, used: Date.now() };
    const keys = Object.keys(this.entries).sort((a, b) => this.entries[b].used - this.entries[a].used);
    for (const old of keys.slice(CACHE_ENTRIES)) delete this.entries[old];
    void this.state.update(DiagramCache.KEY, this.entries);
  }
}

/** Connects one Markdown document to one editor webview. */
class EmmaEditorProvider implements vscode.CustomTextEditorProvider {
  private preload: string[] | undefined;
  private readonly documents = new Map<string, DocumentState>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly diagrams: DiagramCache,
  ) {}

  /** Returns the chunk files that editor.js imports at start, from the list that the build writes. */
  private preloadFiles(): string[] {
    if (!this.preload) {
      try {
        this.preload = JSON.parse(readFileSync(vscode.Uri.joinPath(this.extensionUri, "media", "preload.json").fsPath, "utf8")) as string[];
      } catch {
        this.preload = [];
      }
    }
    return this.preload;
  }

  /** Builds the page with the document already drawn as static HTML. */
  private page(panel: vscode.WebviewPanel, text: string): string {
    const media = vscode.Uri.joinPath(this.extensionUri, "media");
    const uri = (...parts: string[]) => panel.webview.asWebviewUri(vscode.Uri.joinPath(media, ...parts)).toString();
    const { head, body } = splitDocument(text);
    const theme = this.diagrams.theme;
    const cached: Record<string, string> = {};
    for (const source of mermaidSources(body)) {
      const svg = this.diagrams.get(theme, source);
      if (svg) cached[source] = svg;
    }
    return buildPage(
      {
        css: uri("editor.css"),
        script: uri("editor.js"),
        preload: this.preloadFiles().map((file) => uri(file)),
        cspSource: panel.webview.cspSource,
        nonce: randomBytes(16).toString("base64"),
      },
      {
        header: renderHeaderHtml(head),
        body: renderStaticBody(body, (source) => cached[source]),
        initial: { text, theme, diagrams: cached, mascot: mascotEnabled() },
      },
    );
  }

  /** Sets up the webview for a document and keeps both in sync. */
  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const media = vscode.Uri.joinPath(this.extensionUri, "media");
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
    panel.webview.html = this.page(panel, document.getText());

    const state = this.documentState(document);
    state.panels.add(panel);
    const send = (type: "init" | "update") =>
      void panel.webview.postMessage({ type, text: document.getText(), baseline: state.baseline ?? null });

    const configSub = vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(MASCOT_SETTING)) void panel.webview.postMessage({ type: "mascot", enabled: mascotEnabled() });
      if (e.affectsConfiguration(REVIEW_SETTING) && !reviewEnabled() && state.baseline !== undefined) this.setBaseline(document, undefined);
    });
    panel.onDidDispose(() => {
      configSub.dispose();
      state.panels.delete(panel);
      if (!state.panels.size) state.dispose();
    });

    panel.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
      switch (message.type) {
        case "ready":
          if (message.theme) this.diagrams.theme = message.theme;
          send("init");
          return;
        case "diagram":
          this.diagrams.set(message.theme, message.source, message.svg);
          return;
        case "edit":
          state.fromEmma = message.text;
          await this.applyText(document, message.text);
          return;
        case "review":
          // A rejected change writes the old text back first, then the review continues from the new baseline.
          if (typeof message.text === "string") {
            state.fromEmma = message.text;
            await this.applyText(document, message.text);
          }
          this.setBaseline(document, message.baseline ?? undefined);
          return;
        case "openLink":
          await this.openLink(document, message.href);
          return;
        case "copy":
          await vscode.env.clipboard.writeText(message.text);
          return;
        case "mascot":
          await setMascotEnabled(message.enabled);
          if (!message.enabled) {
            const choice = await vscode.window.showInformationMessage(
              "emma is turned off. You can turn it back on with the setting “emma: Mascot Enabled”.",
              "Undo",
            );
            if (choice === "Undo") await setMascotEnabled(true);
          }
          return;
      }
    });
  }

  /** Returns the review state of a document, and starts to follow its changes the first time. */
  private documentState(document: vscode.TextDocument): DocumentState {
    const key = document.uri.toString();
    const existing = this.documents.get(key);
    if (existing) return existing;
    const sub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== key || e.contentChanges.length === 0) return;
      const text = document.getText();
      if (text === state.fromEmma) {
        state.lastText = text;
      } else {
        // A change from outside the editor: the text before it is the baseline of the review.
        if (state.baseline === undefined && reviewEnabled()) state.baseline = state.lastText;
        state.lastText = text;
      }
      if (state.baseline === text) state.baseline = undefined;
      this.broadcast(state, text);
    });
    const state: DocumentState = {
      lastText: document.getText(),
      panels: new Set(),
      dispose: () => {
        sub.dispose();
        this.documents.delete(key);
      },
    };
    this.documents.set(key, state);
    return state;
  }

  /** Sends the text and the review baseline to every editor of a document. */
  private broadcast(state: DocumentState, text: string): void {
    for (const panel of state.panels) void panel.webview.postMessage({ type: "update", text, baseline: state.baseline ?? null });
  }

  /** Sets the baseline of a review, after the user accepted or rejected changes. */
  private setBaseline(document: vscode.TextDocument, baseline: string | undefined): void {
    const state = this.documentState(document);
    const text = document.getText();
    state.baseline = baseline === text ? undefined : baseline;
    this.broadcast(state, text);
  }

  /** Writes the new text to the document. Only the changed part is replaced. */
  private async applyText(document: vscode.TextDocument, text: string): Promise<void> {
    const change = minimalChange(document.getText(), text);
    if (!change) return;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)), change.text);
    const applied = await vscode.workspace.applyEdit(edit);
    if (!applied) void vscode.window.showWarningMessage("The emma editor could not write the change to the file.");
  }

  private async openLink(document: vscode.TextDocument, href: string): Promise<void> {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      await vscode.env.openExternal(vscode.Uri.parse(href));
      return;
    }
    if (href.startsWith("#") || href === "") return;
    const [file] = href.split("#");
    const decoded = decodeURIComponent(file);
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const target =
      decoded.startsWith("/") && folder ? path.join(folder.uri.fsPath, decoded) : path.resolve(path.dirname(document.uri.fsPath), decoded);
    try {
      await vscode.workspace.fs.stat(vscode.Uri.file(target));
      const viewType = target.endsWith(".md") ? VIEW_TYPE : "default";
      await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(target), viewType);
    } catch {
      void vscode.window.showInformationMessage(`This document does not exist yet: ${decoded}`);
    }
  }
}

/** Shows or hides emma in every editor. */
async function setMascotEnabled(enabled: boolean): Promise<void> {
  await vscode.workspace.getConfiguration().update(MASCOT_SETTING, enabled, vscode.ConfigurationTarget.Global);
}

/** Activates the extension: registers the custom editor and the commands that open it. */
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new EmmaEditorProvider(context.extensionUri, new DiagramCache(context.globalState)), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
  );
  const open = (column: vscode.ViewColumn) => () => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (!uri || !uri.fsPath.endsWith(".md")) {
      void vscode.window.showInformationMessage("Open a Markdown file first.");
      return;
    }
    void vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE, column);
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("emma.open", open(vscode.ViewColumn.Beside)),
    vscode.commands.registerCommand("emma.openHere", open(vscode.ViewColumn.Active)),
    vscode.commands.registerCommand("emma.toggleMascot", () => setMascotEnabled(!mascotEnabled())),
  );
}

/** Deactivates the extension. */
export function deactivate(): void {}

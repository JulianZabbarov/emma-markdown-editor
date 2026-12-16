# Emma Markdown Editor

A WYSIWYG editor for Markdown files in VS Code and Cursor. You edit the doc as it looks, like in Word, Notion or Linear. The editor writes plain Markdown back to the file.

The editor is built for the docs in `docs/`, which use the [Open Knowledge Format](https://github.com/GoogleCloudPlatform/knowledge-catalog/tree/main/okf). The look follows Linear's editor.

| Feature | What it does |
| --- | --- |
| WYSIWYG editing | Type directly in the rendered doc. Markdown shortcuts work: `#` for a heading, `-` for a list, `>` for a quote, ` ``` ` for code. |
| Slash menu | Type `/` on an empty line to insert headings, lists, quotes, tables, code blocks, diagrams and dividers. |
| Formatting bar | Select text to make it bold, italic, strikethrough, code or a link. In a heading, the bar also has a button that makes the heading collapsible. |
| Collapsible headings | Select a heading and click the collapsible button, or type `> ` at the start of a heading. Click the triangle to open or close the section below the heading. Point at the triangle and click the pill to open or close all sections. Opening and closing changes only the view. In the file, a collapsible heading ends with `<!-- collapsible -->`. Press Backspace at the start of the heading to make it a normal heading. |
| Arrow keys between blocks | ArrowUp and ArrowDown select a divider or a diagram as a whole block. The cursor moves into a table and through its cells. Between two blocks without text, such as a table and a divider, a temporary empty line appears. The line stays when you type in it. It disappears when you move away while it is empty. |
| Block handles | Hover a block. Click `+` to add a block, or drag the handle to move the block. A heading moves with its section. A heading or a divider lands only between top-level blocks, and a line shows where it lands. |
| Tables | Click a cell to edit it. Use the handles on a column or row to add, move, align or delete it. |
| Properties panel | Shows the YAML header as a title, a description and fields with status, owner, trust level, dates and tags. Click a field, the title or the description to edit it. The code button appears when you point at the header. It opens the header as YAML. |
| Mermaid diagrams | A `mermaid` code block shows the diagram. **Show code** opens the code, and the diagram updates while you type. Hover the diagram to copy it, open it in full screen or delete it. |
| Full-screen diagram | Shows the diagram next to its code. The diagram updates while you type, and the status line shows Mermaid errors. Zoom with the mouse wheel or the buttons. Drag to pan. Press `Esc` to close. |
| Find | `Cmd+F` (`Ctrl+F`) opens the find bar. Every match is highlighted. The arrow buttons, `Enter` and `Shift+Enter` move through the matches. `Esc` closes the bar and selects the current match. |
| Links | `Cmd+click` (`Ctrl+click`) opens a link. Links to other docs open in the editor. |
| Outline | Dashes on the left stand for the headings. Hover them to see the titles. Click a title to scroll to it. A long outline scrolls on its own while the pointer is over it, and the page stays in place. The field at the top of the open outline filters the headings. |

The editor changes only the part of the file that you edit. The rest of the file keeps its formatting, so Git diffs stay small. Undo, redo and save work as in any other editor.

## Install

Clone this repository and open a terminal in its folder. Then run this command:

```bash
git pull && npm install && npm run package && cursor --install-extension emma-markdown-editor.vsix --force
```

The command does these steps:

1. `git pull` gets the latest code.
2. `npm install` installs the dependencies.
3. `npm run package` builds the extension and writes `emma-markdown-editor.vsix`.
4. `cursor --install-extension` installs the file in Cursor. In VS Code, use `code` instead of `cursor`.

When the command finishes, run **Developer: Reload Window** in the command palette.

The same command works to update the extension later.

To install the file by hand, run `npm install` and `npm run package`. Then run **Extensions: Install from VSIX...** in the command palette. Select `emma-markdown-editor.vsix`. Then run **Developer: Reload Window**.

### Upgrade from the OKF editor

The extension used to be called OKF Markdown Editor (`okf-preview`). emma has a new extension ID, so VS Code installs it next to the old one. Uninstall **OKF Markdown Editor** in the Extensions view. If your settings contain `"*.md": "okf.editor"` under `workbench.editorAssociations`, change it to `"*.md": "emma.editor"`. The mascot setting `emmy.mascot.enabled` is now `emma.mascot.enabled`.

## Use

Open a Markdown file. Then use one of these:

- Click the edit icon in the editor title bar, or press `Cmd+K O` (`Ctrl+K O` on Windows and Linux). The editor opens to the side.
- Run **emma: Open Editor** to open it in place of the text editor.
- Right-click the file tab and select **Reopen Editor With... > emma**.

### Open all Markdown files with emma

The extension registers its editor as a default editor for `*.md` files. If Markdown files still open as text, for example because another extension also claims them or you once picked the text editor, set the default yourself. There are two ways.

**In the UI:** Open any Markdown file. Right-click the file tab and select **Reopen Editor With...**. Select **Configure default editor for '*.md'...** and then **emma**.

**In the settings:** Run **Preferences: Open User Settings (JSON)** and add this entry:

```json
"workbench.editorAssociations": {
  "*.md": "emma.editor"
}
```

From then on every `.md` file opens in the editor. To open a file as text once, right-click its tab and select **Reopen Editor With... > Text Editor**. To go back to the text editor for all files, remove the entry or set it to `"default"`. To apply the setting to one project only, put the same entry in `.vscode/settings.json` of that project.

### Review agent changes

When an AI agent in Cursor or VS Code (or any other tool) changes a file that is open in emma, emma shows the change like a suggestion: added words in green, removed words struck through in red, and a bar left of each changed block. Each change has a tick and an X in the right margin to accept or reject it. The pill at the top right counts the changes and accepts or rejects all of them. Rejecting a change writes the old text back to the file. You can keep editing while changes wait for review. emma compares with the text from before the change. It follows Markdown files that are open in the editor, so changes that an agent made before you opened the file in emma also show up. Changes to a file that was not open are not seen. Turn the review off with the setting **emma: Review Enabled** (`emma.review.enabled`).

### Add a selection to the agent chat

Select text in emma and press `Cmd+L` (`Ctrl+L` on Windows and Linux) to add the selected lines of the file to the agent chat, as in the text editor of Cursor. The command **emma: Add Selection to Chat** does the same. The chat commands of Cursor, VS Code and Claude Code read the selection of a text editor, so emma opens the file in a text editor for a moment with the lines selected, runs the chat command, and then shows emma again. emma picks the chat: Claude Code when its chat is open in a tab, the Cursor chat in Cursor, and otherwise the chat of VS Code (GitHub Copilot) or Claude Code. To pick another chat, set **emma: Chat Command** (`emma.chat.command`) to a command ID, such as `claude-vscode.insertAtMention` for Claude Code. When no chat is found, emma copies a reference such as `@notes.md#L4-9` to the clipboard.

### emma

emma is a small pixel em square that sleeps in the bottom right corner of the editor. Click it and it wakes up, reads its book for a few seconds and falls asleep again. It is white on dark themes and black on light themes. emma is off by default. Turn it on with the setting **emma: Mascot Enabled** (`emma.mascot.enabled`). To turn it off again, right-click it and select **Deactivate emma**. The command **emma: Show or Hide the Mascot** turns it on and off.

## Develop

| Command | What it does |
| --- | --- |
| `npm test` | Runs the unit tests for the header and the file sync. |
| `npm run build` | Bundles the extension into `dist/` and the editor into `media/`. |
| `npm run package` | Builds the extension and writes `emma-markdown-editor.vsix`. |

The code has these parts:

- `src/extension.ts` registers the custom editor. It sends the file text to the editor and writes the editor's changes back to the file.
- `src/sync.ts` splits a doc into header and body and finds the smallest text change. It has no VS Code dependency and is tested.
- `src/header.ts` parses the YAML header and renders the properties panel. It is tested.
- `src/editor/` runs inside the editor webview. It uses [Milkdown Crepe](https://milkdown.dev) for the WYSIWYG editing and Mermaid for the diagrams.

UI changes follow the design rules in [DESIGN.md](DESIGN.md), such as concentric corner radii.

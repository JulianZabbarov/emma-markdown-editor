/**
 * Undo and redo with the keyboard.
 *
 * VS Code listens for key presses on the window of the webview. It cancels Cmd+Z (Ctrl+Z) and Cmd+Y (Ctrl+Y)
 * there and runs its own undo on the file. That undo comes on top of the undo of the editor, and the editor then
 * gets the older file text from the extension and replaces its content with it. So the editor undoes its own
 * changes here and keeps the key press away from VS Code.
 */

/** The parts of a key press that decide whether it is undo or redo. */
export interface ShortcutKey {
  key: string;
  keyCode: number;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Returns the letter of a key press. On layouts with Latin letters, `key` is the letter on the key, so the key
 * labelled Z works on German (QWERTZ) and English (QWERTY) keyboards alike. On other layouts, such as Cyrillic,
 * the key code gives the Latin letter, as it does for VS Code.
 */
export function letter(e: ShortcutKey): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  if (e.keyCode >= 65 && e.keyCode <= 90) return String.fromCharCode(e.keyCode).toLowerCase();
  return "";
}

/**
 * Returns "undo" for Cmd+Z (Ctrl+Z on Windows and Linux), "redo" for Cmd+Shift+Z and Cmd+Y
 * (Ctrl+Shift+Z and Ctrl+Y), and null for any other key press.
 */
export function undoShortcut(e: ShortcutKey, mac: boolean): "undo" | "redo" | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) return null;
  const k = letter(e);
  if (k === "z") return e.shiftKey ? "redo" : "undo";
  if (k === "y" && !e.shiftKey) return "redo";
  return null;
}

/** True for a text field that has its own undo, such as a header value field or the find field. */
function isOwnTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(".cm-editor")) return true;
  if (target.isContentEditable) return !target.closest(".ProseMirror");
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

/**
 * Handles undo and redo keys in the page. `run` undoes or redoes in the editor.
 * Text fields and code blocks keep their own undo.
 */
export function setupUndo(run: (action: "undo" | "redo") => boolean): void {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  // This listener is on the document, so it runs after the editor and the code blocks and before VS Code.
  document.addEventListener("keydown", (e) => {
    const action = undoShortcut(e, mac);
    if (!action) return;
    e.stopPropagation();
    // The editor or a code block has handled the key already.
    if (e.defaultPrevented) return;
    // A text field undoes its own typing in the browser.
    if (isOwnTextField(e.target)) return;
    e.preventDefault();
    run(action);
  });
}

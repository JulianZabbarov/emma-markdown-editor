/**
 * Cmd+L (Ctrl+L on Windows and Linux) adds the selected text to the agent chat, as it does in the text editor
 * of Cursor. VS Code gets the key press from the window of the webview and runs its own command for it,
 * which knows nothing of the selection in this editor. So the editor keeps the key press away from VS Code
 * and sends the selected lines to the extension, which adds them to the chat.
 */
import { letter, type ShortcutKey } from "./undo";

/** True for Cmd+L on a Mac and Ctrl+L elsewhere, without other modifier keys. */
export function isChatShortcut(e: ShortcutKey, mac: boolean): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey && !e.shiftKey && letter(e) === "l";
}

/** Handles Cmd+L in the page. `send` adds the selection to the chat. */
export function setupChat(send: (target: EventTarget | null) => void): void {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  // On the document, so it runs after the editor and before VS Code, like the undo keys.
  document.addEventListener("keydown", (e) => {
    if (!isChatShortcut(e, mac)) return;
    e.stopPropagation();
    e.preventDefault();
    send(e.target);
  });
}

/** Small messages at the bottom right that confirm an action. */
import { vscode } from "./host";
import { ICONS } from "./icons";

/** Shows a message for three seconds. */
export function toast(text: string): void {
  let stack = document.querySelector(".toasts");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toasts";
    document.body.append(stack);
  }
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span class="toast-icon">${ICONS.info}</span><span class="toast-text"></span><button class="tb toast-close" title="Close">${ICONS.close}</button>`;
  (el.querySelector(".toast-text") as HTMLElement).textContent = text;
  const remove = () => {
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 160);
  };
  (el.querySelector(".toast-close") as HTMLElement).addEventListener("click", remove);
  stack.append(el);
  setTimeout(remove, 3000);
}

/** Copies text to the clipboard and confirms it with a toast. */
export async function copyText(text: string, message: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    vscode.postMessage({ type: "copy", text });
  }
  toast(message);
}

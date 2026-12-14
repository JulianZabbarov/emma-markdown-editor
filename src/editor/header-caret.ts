/**
 * A blinking text cursor for the editable fields of the document header.
 * It looks and blinks like the cursor of the editor body, so both parts of the page behave the same.
 */

/** The editable header fields that get the cursor. The YAML editor has its own cursor. */
const FIELD = "[contenteditable]:not(.cm-content)";

/** Returns the editable header field that has the focus, or null. */
function focusedField(header: HTMLElement): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  return active && header.contains(active) && active.matches(FIELD) ? active : null;
}

/** Returns the screen position of a collapsed selection in a field, or null when the selection is a range. */
function caretRect(field: HTMLElement): { left: number; top: number; height: number } | null {
  const selection = getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer)) return null;
  const rect = range.getClientRects()[0];
  if (rect && rect.height > 0) return { left: rect.left, top: rect.top, height: rect.height };
  // An empty field has no text to measure, so the cursor goes to the start of its first line.
  const box = field.getBoundingClientRect();
  const style = getComputedStyle(field);
  const fontSize = parseFloat(style.fontSize);
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.3;
  const height = fontSize * 1.2;
  return { left: box.left + parseFloat(style.paddingLeft), top: box.top + parseFloat(style.paddingTop) + (lineHeight - height) / 2, height };
}

/** Adds the blinking cursor to the editable fields in `header`. */
export function setupHeaderCaret(header: HTMLElement): void {
  const caret = document.createElement("div");
  caret.className = "emma-header-caret";
  caret.hidden = true;
  document.body.append(caret);

  let frame = 0;
  const update = (): void => {
    frame = 0;
    const field = focusedField(header);
    const rect = field ? caretRect(field) : null;
    if (!rect) {
      caret.hidden = true;
      return;
    }
    caret.hidden = false;
    caret.style.left = `${rect.left}px`;
    caret.style.top = `${rect.top}px`;
    caret.style.height = `${rect.height}px`;
    // The cursor stays visible while the user types or moves it, and then starts to blink again.
    caret.classList.remove("blink");
    void caret.offsetWidth;
    caret.classList.add("blink");
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  document.addEventListener("selectionchange", schedule);
  header.addEventListener("input", schedule);
  header.addEventListener("focusin", schedule);
  header.addEventListener("focusout", schedule);
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
}

/**
 * Shows a small label below a control when the pointer rests on it, like in Linear.
 * - The first label appears after a short delay.
 * - While a label shows, the label of the next control appears at once.
 * - When the pointer leaves the controls, the delay applies again.
 * A label like "Close (Esc)" shows "Close" with the key "Esc" next to it.
 */

/** Time in ms before the first label appears. */
const SHOW_DELAY = 750;

/** Time in ms that the pointer can be between two controls and keep the labels showing at once. */
const LEAVE_GRACE = 150;

/** Space in px between the control and the label. */
const GAP = 6;

/** Controls that get a label, with a function that returns the text, or null when the control has no label. */
const CONTROLS: [string, (el: HTMLElement) => string | null][] = [
  ["button[title], button[data-emma-tip]", (el) => el.dataset.emmaTip ?? null],
  [".milkdown-code-block .copy-button", () => "Copy code"],
  [
    ".milkdown-code-block .preview-toggle-button",
    (el) => (el.closest(".milkdown-code-block")?.querySelector(".codemirror-host.hidden") ? "Show code" : "Hide code"),
  ],
];

const SELECTOR = CONTROLS.map(([selector]) => selector).join(", ");

/** Returns the label text for a control. A native title moves into a data attribute, so the browser does not show its own tooltip. */
function labelOf(el: HTMLElement): string | null {
  if (el.title) {
    el.dataset.emmaTip = el.title;
    el.removeAttribute("title");
  }
  for (const [selector, text] of CONTROLS) if (el.matches(selector)) return text(el);
  return null;
}

/** Splits "Close (Esc)" into the text "Close" and the key "Esc". */
export function splitLabel(label: string): { text: string; key: string | null } {
  const match = /^(.*\S)\s*\(([^()]+)\)$/.exec(label);
  return match ? { text: match[1], key: match[2] } : { text: label, key: null };
}

/** Returns the left and top position of a label that is centered below the control and stays inside the window. */
export function labelPosition(control: DOMRect, label: { width: number; height: number }, viewport: { width: number; height: number }): { left: number; top: number } {
  const center = control.left + control.width / 2;
  const left = Math.min(Math.max(4, center - label.width / 2), viewport.width - label.width - 4);
  const below = control.bottom + GAP;
  const top = below + label.height > viewport.height - 4 ? control.top - GAP - label.height : below;
  return { left, top };
}

/** Adds the labels to all controls in the page. */
export function setupTooltips(): void {
  const tip = document.createElement("div");
  tip.className = "emma-tooltip";
  document.body.append(tip);
  let current: HTMLElement | null = null;
  let showTimer: number | undefined;
  let leaveTimer: number | undefined;
  let warm = false;

  const hide = (): void => {
    tip.classList.remove("visible");
    current = null;
  };

  const show = (el: HTMLElement): void => {
    const label = labelOf(el);
    if (!label || !el.isConnected) return hide();
    const { text, key } = splitLabel(label);
    tip.textContent = text;
    if (key) {
      const kbd = document.createElement("span");
      kbd.className = "key";
      kbd.textContent = key;
      tip.append(kbd);
    }
    tip.classList.add("visible");
    const { left, top } = labelPosition(el.getBoundingClientRect(), tip.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    warm = true;
  };

  document.addEventListener("pointerover", (e) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>(SELECTOR) ?? null;
    if (!el || el === current) return;
    labelOf(el);
    clearTimeout(leaveTimer);
    clearTimeout(showTimer);
    current = el;
    if (warm) show(el);
    else showTimer = window.setTimeout(() => current === el && show(el), SHOW_DELAY);
  });

  document.addEventListener("pointerout", (e) => {
    if (!current || !(e.target instanceof Node) || !current.contains(e.target)) return;
    const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (next && current.contains(next)) return;
    clearTimeout(showTimer);
    tip.classList.remove("visible");
    current = null;
    // A short pause lets the pointer move to the next control and keep the labels showing at once.
    clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => (warm = false), LEAVE_GRACE);
  });

  // A click or a scroll hides the label. The label of the same control appears again only after the pointer leaves it.
  const dismiss = (): void => {
    clearTimeout(showTimer);
    tip.classList.remove("visible");
  };
  document.addEventListener("pointerdown", dismiss, true);
  window.addEventListener("scroll", dismiss, true);
}

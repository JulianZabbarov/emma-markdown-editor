/**
 * A short dash for each heading on the left. Hover shows the titles, click scrolls to the heading.
 * A field at the top of the open outline filters the headings by their text.
 */
import { ICONS } from "./icons";

let observer: (() => void) | undefined;

/** Opens the closed section that contains a heading, so the heading shows. */
let openSection: ((heading: HTMLElement) => void) | undefined;

/** Sets the function that opens the closed section around a heading. */
export function setOutlineSectionOpener(fn: (heading: HTMLElement) => void): void {
  openSection = fn;
}

/** Returns the headings of the document as they are in the page now. The editor can replace a heading element at any time. */
function liveHeadings(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(".ProseMirror > h1, .ProseMirror > h2, .ProseMirror > h3"));
}

/** Space in px between the top of the window and a heading that the outline scrolls to. */
const HEADING_TOP_SPACE = 24;

/** Returns the lowest visible point of `el` and its children, or null when nothing of it shows. */
function visualBottom(el: Element): number | null {
  let bottom: number | null = null;
  for (const node of [el, ...Array.from(el.querySelectorAll("*"))]) {
    for (const rect of Array.from(node.getClientRects())) {
      if (rect.height > 0 && (bottom === null || rect.bottom > bottom)) bottom = rect.bottom;
    }
  }
  return bottom;
}

/**
 * Scrolls so that the heading is the first thing at the top of the window.
 * The space above the heading is smaller than the gap to the block above it, so no part of that block shows.
 */
function scrollToHeading(heading: HTMLElement): void {
  const top = heading.getBoundingClientRect().top;
  let prevBottom: number | null = null;
  for (let prev = heading.previousElementSibling; prev && prevBottom === null; prev = prev.previousElementSibling) {
    prevBottom = visualBottom(prev);
  }
  const gap = prevBottom === null ? HEADING_TOP_SPACE : top - prevBottom;
  const space = Math.max(0, Math.min(HEADING_TOP_SPACE, gap - 2));
  window.scrollTo({ top: window.scrollY + top - space, behavior: "smooth" });
}

/** Scrolls to the heading at `index`. A heading in a closed section first opens the section. */
function goToHeading(root: HTMLElement, index: number): void {
  const heading = liveHeadings(root)[index];
  if (!heading) return;
  if (heading.getClientRects().length === 0 && openSection) {
    openSection(heading);
    // The section opens with the next render. The heading element is looked up again after it.
    requestAnimationFrame(() => {
      const opened = liveHeadings(root)[index];
      if (opened) scrollToHeading(opened);
    });
    return;
  }
  scrollToHeading(heading);
}

/** Stores the visible height of the window, without a horizontal scroll bar, for the height of the outline. */
function storeViewportHeight(): void {
  document.documentElement.style.setProperty("--emma-viewport-height", `${document.documentElement.clientHeight}px`);
}
if (typeof window !== "undefined") {
  window.addEventListener("resize", storeViewportHeight);
  new ResizeObserver(storeViewportHeight).observe(document.documentElement);
}

/** Builds the outline from the headings in `root`. */
export function setupOutline(root: HTMLElement): void {
  storeViewportHeight();
  document.querySelector(".outline")?.remove();
  if (observer) window.removeEventListener("scroll", observer);
  const headings = liveHeadings(root);
  if (headings.length < 2) return;
  const outline = document.createElement("nav");
  outline.className = "outline";
  const list = document.createElement("div");
  list.className = "outline-list";
  const search = document.createElement("div");
  search.className = "outline-search";
  search.innerHTML =
    `<span class="outline-search-icon">${ICONS.search}</span><input type="text" aria-label="Filter headings" spellcheck="false" />` +
    `<button class="outline-search-clear" type="button" aria-label="Clear">${ICONS.close}</button>`;
  list.append(search);
  // The headings scroll in their own box below the filter field.
  const scroll = document.createElement("div");
  scroll.className = "outline-scroll";
  list.append(scroll);
  const empty = document.createElement("div");
  empty.className = "outline-empty";
  empty.textContent = "No headings found";
  // The shallowest heading level is a section. Each deeper level is a subsection with a shorter dash.
  const levels = [...new Set(headings.map((h) => Number(h.tagName[1])))].sort((a, b) => a - b);
  for (const [index, h] of headings.entries()) {
    const item = document.createElement("a");
    item.className = `outline-item depth-${Math.min(levels.indexOf(Number(h.tagName[1])), 2)}`;
    item.innerHTML = `<span class="dash-box"><span class="dash"></span></span><span class="outline-text"></span>`;
    (item.querySelector(".outline-text") as HTMLElement).textContent = h.textContent;
    item.addEventListener("click", (e) => {
      e.preventDefault();
      goToHeading(root, index);
    });
    scroll.append(item);
  }
  scroll.append(empty);
  outline.append(list);
  document.body.append(outline);
  setupFilter(outline, list, scroll, search, empty);
  // The wheel scrolls only the outline while the pointer is over it. The page stays where it is.
  outline.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const step = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroll.clientHeight : 1;
      scroll.scrollTop += e.deltaY * step;
    },
    { passive: false },
  );
  const items = Array.from(scroll.querySelectorAll<HTMLElement>(".outline-item"));
  observer = () => {
    let active = 0;
    liveHeadings(root).forEach((h, i) => {
      if (h.getClientRects().length && h.getBoundingClientRect().top < 120) active = i;
    });
    items.forEach((el, i) => el.classList.toggle("active", i === active));
    revealItem(scroll, items[active]);
  };
  // The open outline shows the title of the current section.
  outline.addEventListener("mouseenter", () => requestAnimationFrame(() => revealItem(scroll, scroll.querySelector<HTMLElement>(".active") ?? undefined)));
  observer();
  window.addEventListener("scroll", observer, { passive: true });
}

/** Scrolls the box with the headings so that `item` is in view. The page does not scroll. */
function revealItem(box: HTMLElement, item: HTMLElement | undefined): void {
  if (!item) return;
  const top = item.offsetTop - box.offsetTop;
  if (top < box.scrollTop) box.scrollTop = top - 8;
  else if (top + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + item.offsetHeight - box.clientHeight + 8;
}

/** How long the pointer must rest on the outline before it opens, in milliseconds. */
const OPEN_DELAY_MS = 100;

/**
 * Opens the outline while the pointer is over it or while its filter field has the focus.
 * The filter hides the headings whose text does not contain the typed text.
 */
function setupFilter(outline: HTMLElement, list: HTMLElement, scroll: HTMLElement, search: HTMLElement, empty: HTMLElement): void {
  const input = search.querySelector("input") as HTMLInputElement;
  const clear = search.querySelector(".outline-search-clear") as HTMLElement;
  const items = Array.from(scroll.querySelectorAll<HTMLElement>(".outline-item"));
  const setOpen = (open: boolean): void => {
    outline.classList.toggle("open", open);
    if (!open) list.style.minHeight = "";
  };
  // The titles show only after the pointer rests on the dashes for a moment, so they do not pop up when the pointer moves past.
  let openTimer: number | undefined;
  outline.addEventListener("mouseenter", () => {
    clearTimeout(openTimer);
    openTimer = window.setTimeout(() => setOpen(true), OPEN_DELAY_MS);
  });
  outline.addEventListener("mouseleave", () => {
    clearTimeout(openTimer);
    setOpen(document.activeElement === input);
  });
  input.addEventListener("blur", () => setOpen(outline.matches(":hover")));
  input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();
    // The list keeps its height while it is filtered, so the outline and its field stay in place.
    if (query && !list.style.minHeight) list.style.minHeight = `${list.offsetHeight}px`;
    if (!query) list.style.minHeight = "";
    let shown = 0;
    for (const item of items) {
      const hide = !!query && !(item.textContent ?? "").toLowerCase().includes(query);
      item.classList.toggle("filtered-out", hide);
      if (!hide) shown++;
    }
    empty.classList.toggle("visible", shown === 0);
    search.classList.toggle("has-text", !!input.value);
    scroll.scrollTop = 0;
  });
  // The x removes the text and keeps the focus in the field.
  clear.addEventListener("mousedown", (e) => e.preventDefault());
  clear.addEventListener("click", () => {
    input.value = "";
    input.dispatchEvent(new Event("input"));
    input.focus();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      // Enter goes to the first heading that matches.
      e.preventDefault();
      items.find((item) => !item.classList.contains("filtered-out"))?.click();
    } else if (e.key === "Escape") {
      e.preventDefault();
      input.value = "";
      input.dispatchEvent(new Event("input"));
      input.blur();
    }
  });
}

/**
 * A pop-up menu with icons, shortcuts, separators, and sub-menus.
 * The menu works with the mouse and with the keyboard (arrow keys, Enter, Escape).
 */
import { ICONS } from "./icons";

/** One choice in a menu. */
export interface MenuItem {
  label: string;
  /** SVG markup shown before the label. */
  icon?: string;
  /** Text shown at the end of the row, such as a key combination. */
  shortcut?: string;
  /** A disabled item is dimmed and cannot be chosen. */
  disabled?: boolean;
  /** Shows a check mark at the end of the row. */
  checked?: boolean;
  /** Runs after the menu closes. */
  onSelect?: () => void;
  /** Entries of a sub-menu. The item then opens the sub-menu instead of running `onSelect`. */
  submenu?: MenuEntry[];
}

/** A menu item or a line between two groups of items. */
export type MenuEntry = MenuItem | "separator";

interface Row {
  entry: MenuItem;
  el: HTMLElement;
}

interface Level {
  el: HTMLElement;
  rows: Row[];
  active: number;
}

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Closes the menu that is open now, if there is one. */
let closeOpenMenu: (() => void) | undefined;

function buildLevel(entries: MenuEntry[]): Level {
  const el = document.createElement("div");
  el.className = "emma-menu emma-menu-pop";
  const rows: Row[] = [];
  for (const entry of entries) {
    if (entry === "separator") {
      const line = document.createElement("div");
      line.className = "emma-menu-sep";
      el.append(line);
      continue;
    }
    const item = document.createElement("div");
    item.className = `emma-menu-item${entry.disabled ? " disabled" : ""}`;
    item.innerHTML =
      `<span class="emma-menu-icon">${entry.icon ?? ""}</span><span class="emma-menu-label">${escapeHtml(entry.label)}</span>` +
      (entry.shortcut ? `<span class="emma-menu-shortcut">${escapeHtml(entry.shortcut)}</span>` : "") +
      (entry.checked ? `<span class="emma-menu-check">${ICONS.check}</span>` : "") +
      (entry.submenu ? `<span class="emma-menu-arrow">${ICONS.chevron}</span>` : "");
    el.append(item);
    rows.push({ entry, el: item });
  }
  return { el, rows, active: -1 };
}

/** Puts a menu next to an anchor: below it (or above when there is no room), or beside it for a sub-menu. */
function place(menu: HTMLElement, anchor: DOMRect, mode: "below" | "side"): void {
  menu.style.position = "fixed";
  menu.style.visibility = "hidden";
  document.body.append(menu);
  const { offsetWidth: width, offsetHeight: height } = menu;
  const margin = 8;
  let left: number;
  let top: number;
  if (mode === "below") {
    left = Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin));
    top = anchor.bottom + 6;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, anchor.top - 6 - height);
  } else {
    left = anchor.right + 4;
    if (left + width > window.innerWidth - margin) left = Math.max(margin, anchor.left - 4 - width);
    top = Math.max(margin, Math.min(anchor.top - 5, window.innerHeight - height - margin));
  }
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = "";
}

/** Closes the menu that is open now, if there is one. */
export function closeMenu(): void {
  closeOpenMenu?.();
}

/** Returns true when a menu is open. */
export function isMenuOpen(): boolean {
  return closeOpenMenu !== undefined;
}

/** Opens a menu under `anchor`, an element or its position. The menu closes when an item is chosen, on Escape, or on a click outside. */
export function openMenu(anchor: HTMLElement | DOMRect, entries: MenuEntry[]): void {
  closeOpenMenu?.();
  const levels: Level[] = [];

  const setActive = (level: Level, index: number) => {
    level.active = index;
    level.rows.forEach((row, i) => row.el.classList.toggle("hover", i === index));
  };
  const closeAfter = (depth: number) => {
    while (levels.length > depth + 1) levels.pop()?.el.remove();
  };
  const close = () => {
    levels.forEach((l) => l.el.remove());
    levels.length = 0;
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("mousedown", onOutside, true);
    window.removeEventListener("blur", close);
    closeOpenMenu = undefined;
  };
  const openSub = (depth: number, index: number, fromKeyboard: boolean) => {
    closeAfter(depth);
    const row = levels[depth].rows[index];
    if (!row.entry.submenu) return;
    const sub = buildLevel(row.entry.submenu);
    levels.push(sub);
    bind(sub, levels.length - 1);
    place(sub.el, row.el.getBoundingClientRect(), "side");
    if (fromKeyboard) setActive(sub, sub.rows.findIndex((r) => !r.entry.disabled));
  };
  const choose = (depth: number, index: number, fromKeyboard: boolean) => {
    const row = levels[depth].rows[index];
    if (!row || row.entry.disabled) return;
    if (row.entry.submenu) {
      openSub(depth, index, fromKeyboard);
      return;
    }
    const run = row.entry.onSelect;
    close();
    run?.();
  };
  const move = (level: Level, step: number) => {
    const count = level.rows.length;
    let next = level.active;
    for (let i = 0; i < count; i++) {
      next = (next + step + count) % count;
      if (!level.rows[next].entry.disabled) break;
    }
    setActive(level, next);
  };
  const bind = (level: Level, depth: number) => {
    // Keep the focus in the editor, so that the table selection stays.
    level.el.addEventListener("mousedown", (e) => e.preventDefault());
    level.el.addEventListener("mousemove", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".emma-menu-item");
      const index = level.rows.findIndex((r) => r.el === el);
      if (index < 0 || index === level.active) return;
      setActive(level, level.rows[index].entry.disabled ? -1 : index);
      if (level.rows[index].entry.submenu && !level.rows[index].entry.disabled) openSub(depth, index, false);
      else closeAfter(depth);
    });
    level.el.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".emma-menu-item");
      const index = level.rows.findIndex((r) => r.el === el);
      if (index >= 0) choose(depth, index, false);
    });
  };
  const onKey = (e: KeyboardEvent) => {
    const depth = levels.length - 1;
    const level = levels[depth];
    if (e.key === "Escape") {
      if (depth > 0) closeAfter(depth - 1);
      else close();
    } else if (e.key === "ArrowDown") move(level, 1);
    else if (e.key === "ArrowUp") move(level, -1);
    else if (e.key === "ArrowRight") {
      if (level.rows[level.active]?.entry.submenu) choose(depth, level.active, true);
    } else if (e.key === "ArrowLeft") {
      if (depth > 0) closeAfter(depth - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      if (level.active >= 0) choose(depth, level.active, true);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onOutside = (e: MouseEvent) => {
    if (!levels.some((l) => l.el.contains(e.target as Node))) close();
  };

  const root = buildLevel(entries);
  levels.push(root);
  bind(root, 0);
  place(root.el, anchor instanceof DOMRect ? anchor : anchor.getBoundingClientRect(), "below");
  setActive(root, root.rows.findIndex((r) => !r.entry.disabled));
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("mousedown", onOutside, true);
  window.addEventListener("blur", close);
  closeOpenMenu = close;
}

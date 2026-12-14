/**
 * Table tools of the editor:
 * - A menu on the column and row handles (sort, copy, insert, move, format, delete).
 * - A bar below and beside a table that adds a row or a column at the end.
 * - Keyboard shortcuts that move the current column or row.
 */
import type { Crepe } from "@milkdown/crepe";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { addColAfterCommand, addColBeforeCommand, addRowAfterCommand, addRowBeforeCommand } from "@milkdown/kit/preset/gfm";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import { CellSelection, TableMap, cellAround, deleteColumn, deleteRow, moveTableColumn, moveTableRow } from "@milkdown/kit/prose/tables";
import type { EditorView } from "@milkdown/kit/prose/view";
import { ICONS } from "./icons";
import { type MenuEntry, openMenu } from "./menu";
import { copyText } from "./toast";

/** Where the cursor or the selection is in a table. */
interface Spot {
  table: ProseNode;
  /** Document position of the first row, inside the table node. */
  tableStart: number;
  map: TableMap;
  row: number;
  col: number;
}

type Axis = "row" | "col";
type Align = "left" | "center" | "right";

const isMac = (): boolean => /Mac/.test(navigator.platform);

/** Returns the shortcut text that moves a column or row, such as "⌘⌥⇧←". */
function moveHint(arrow: string): string {
  return isMac() ? `⌘⌥⇧${arrow}` : `Ctrl+Alt+Shift+${arrow}`;
}

/** Finds the table cell of the selection. Returns null when the selection is not in a table. */
function spotOf(view: EditorView): Spot | null {
  const selection = view.state.selection;
  const $cell = selection instanceof CellSelection ? selection.$anchorCell : cellAround(selection.$from);
  if (!$cell) return null;
  const tableStart = $cell.start(-1);
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const rect = map.findCell($cell.pos - tableStart);
  return { table, tableStart, map, row: rect.top, col: rect.left };
}

/** Returns the tables of the document inside `scope`. The hidden table of the drag preview is not one of them. */
function contentTables(scope: ParentNode): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(".milkdown-table-block table, table")].filter((table) => !table.closest(".drag-preview"));
}

/** The column or row that a handle belongs to. */
interface HandleTarget {
  axis: Axis;
  /** Position of the first row of the table, inside the table node. */
  tableStart: number;
  index: number;
  /** Where the handle was before the click. */
  rect: DOMRect;
}

/**
 * Finds the column or row that a handle belongs to, from the position of the handle.
 * The handle sits at the top of its column or at the left of its row.
 */
function locateHandle(view: EditorView, handle: HTMLElement, axis: Axis): HandleTarget | null {
  const tableEl = contentTables(handle.closest(".milkdown-table-block") ?? handle)[0];
  if (!tableEl) return null;
  const rect = handle.getBoundingClientRect();
  const rows = [...tableEl.querySelectorAll("tr")];
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const index =
    axis === "col"
      ? [...(rows[0]?.children ?? [])].findIndex((cell) => cell.getBoundingClientRect().left <= x && x <= cell.getBoundingClientRect().right)
      : rows.findIndex((row) => row.getBoundingClientRect().top <= y && y <= row.getBoundingClientRect().bottom);
  if (index < 0) return null;
  const inside = view.state.doc.resolve(view.posAtDOM(tableEl, 0));
  let depth = inside.depth;
  while (depth > 0 && inside.node(depth).type.name !== "table") depth--;
  if (inside.node(depth).type.name !== "table") return null;
  return { axis, tableStart: inside.start(depth), index, rect };
}

/** Selects the column or row of a handle and returns where it is in the table. */
function selectTarget(view: EditorView, target: HandleTarget): Spot | null {
  const { axis, tableStart, index } = target;
  selectLine(view, tableStart, axis, index);
  const found = tableAt(view, tableStart);
  if (!found) return null;
  return { ...found, tableStart, row: axis === "row" ? index : 0, col: axis === "col" ? index : 0 };
}

/** Reads the table at `tableStart` from the current document. */
function tableAt(view: EditorView, tableStart: number): { table: ProseNode; map: TableMap } | null {
  const table = view.state.doc.nodeAt(tableStart - 1);
  if (!table || table.type.name !== "table") return null;
  return { table, map: TableMap.get(table) };
}

/** Selects all cells of one column or row. */
function selectLine(view: EditorView, tableStart: number, axis: Axis, index: number): void {
  const found = tableAt(view, tableStart);
  if (!found) return;
  const { map } = found;
  const cell = (row: number, col: number) => view.state.doc.resolve(tableStart + map.map[row * map.width + col]);
  const selection =
    axis === "col"
      ? CellSelection.colSelection(cell(0, index), cell(map.height - 1, index))
      : CellSelection.rowSelection(cell(index, 0), cell(index, map.width - 1));
  view.dispatch(view.state.tr.setSelection(selection));
}

/** Returns the text of the cells of one column or row. */
function lineText(table: ProseNode, axis: Axis, index: number): string[] {
  const texts: string[] = [];
  if (axis === "row") table.child(index).forEach((cell) => texts.push(cell.textContent));
  else table.forEach((row) => texts.push(row.maybeChild(index)?.textContent ?? ""));
  return texts;
}

/** Sorts the rows below the header by the text of one column. Empty cells stay at the end. */
function sortColumn(view: EditorView, tableStart: number, col: number, direction: 1 | -1): void {
  const found = tableAt(view, tableStart);
  if (!found) return;
  const rows: ProseNode[] = [];
  found.table.forEach((row) => rows.push(row));
  const [header, ...body] = rows;
  const sorted = body
    .map((row, index) => ({ row, index, key: (row.maybeChild(col)?.textContent ?? "").trim() }))
    .sort((a, b) => {
      if (!a.key !== !b.key) return a.key ? -1 : 1;
      const order = a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: "base" });
      return order ? order * direction : a.index - b.index;
    });
  const content = Fragment.from([header, ...sorted.map((s) => s.row)]);
  view.dispatch(view.state.tr.replaceWith(tableStart, tableStart + found.table.content.size, content));
  selectLine(view, tableStart, "col", col);
}

/** Sets the text alignment of every cell in one column. */
function alignColumn(view: EditorView, tableStart: number, col: number, alignment: Align): void {
  const found = tableAt(view, tableStart);
  if (!found) return;
  const { table, map } = found;
  const tr = view.state.tr;
  for (let row = 0; row < map.height; row++) {
    const pos = tableStart + map.map[row * map.width + col];
    const cell = table.nodeAt(map.map[row * map.width + col]);
    if (cell) tr.setNodeMarkup(pos, undefined, { ...cell.attrs, alignment });
  }
  view.dispatch(tr);
  selectLine(view, tableStart, "col", col);
}

/** Returns the alignment of a column, which the header cell sets. */
function columnAlignment(table: ProseNode, col: number): Align {
  const value = table.child(0).maybeChild(col)?.attrs.alignment;
  return value === "center" || value === "right" ? value : "left";
}

/** Builds the menu entries of a column handle. */
function columnMenu(spot: Spot, run: (action: (view: EditorView, call: (key: never) => void) => void) => void): MenuEntry[] {
  const { tableStart, col, map, table } = spot;
  const current = columnAlignment(table, col);
  const align = (label: string, icon: string, value: Align): MenuEntry => ({
    label,
    icon,
    checked: current === value,
    onSelect: () => run((view) => alignColumn(view, tableStart, col, value)),
  });
  return [
    { label: "Sort ascending", icon: ICONS.sortAsc, onSelect: () => run((view) => sortColumn(view, tableStart, col, 1)) },
    { label: "Sort descending", icon: ICONS.sortDesc, onSelect: () => run((view) => sortColumn(view, tableStart, col, -1)) },
    "separator",
    { label: "Copy column", icon: ICONS.copy, onSelect: () => void copyText(lineText(table, "col", col).join("\n"), "Column copied to clipboard") },
    "separator",
    { label: "Insert column before", icon: ICONS.colBefore, onSelect: () => run((view, call) => (selectLine(view, tableStart, "col", col), call(addColBeforeCommand.key as never))) },
    { label: "Insert column after", icon: ICONS.colAfter, onSelect: () => run((view, call) => (selectLine(view, tableStart, "col", col), call(addColAfterCommand.key as never))) },
    "separator",
    { label: "Move left", icon: ICONS.arrowLeft, shortcut: moveHint("←"), disabled: col === 0, onSelect: () => run((view) => moveLine(view, tableStart, "col", col, col - 1)) },
    { label: "Move right", icon: ICONS.arrowRight, shortcut: moveHint("→"), disabled: col === map.width - 1, onSelect: () => run((view) => moveLine(view, tableStart, "col", col, col + 1)) },
    "separator",
    {
      label: "Format",
      icon: ICONS.format,
      submenu: [align("Align left", ICONS.alignLeft, "left"), align("Align center", ICONS.alignCenter, "center"), align("Align right", ICONS.alignRight, "right")],
    },
    "separator",
    { label: "Delete column", icon: ICONS.deleteColumn, disabled: map.width <= 1, onSelect: () => run((view) => (selectLine(view, tableStart, "col", col), deleteColumn(view.state, view.dispatch))) },
  ];
}

/** Builds the menu entries of a row handle. The first row is the header, so it cannot move or be deleted. */
function rowMenu(spot: Spot, run: (action: (view: EditorView, call: (key: never) => void) => void) => void): MenuEntry[] {
  const { tableStart, row, map, table } = spot;
  const isHeader = row === 0;
  return [
    { label: "Copy row", icon: ICONS.copy, onSelect: () => void copyText(lineText(table, "row", row).join("\t"), "Row copied to clipboard") },
    "separator",
    { label: "Insert row above", icon: ICONS.rowBefore, disabled: isHeader, onSelect: () => run((view, call) => (selectLine(view, tableStart, "row", row), call(addRowBeforeCommand.key as never))) },
    { label: "Insert row below", icon: ICONS.rowAfter, onSelect: () => run((view, call) => (selectLine(view, tableStart, "row", row), call(addRowAfterCommand.key as never))) },
    "separator",
    { label: "Move up", icon: ICONS.arrowUp, shortcut: moveHint("↑"), disabled: row <= 1, onSelect: () => run((view) => moveLine(view, tableStart, "row", row, row - 1)) },
    { label: "Move down", icon: ICONS.arrowDown, shortcut: moveHint("↓"), disabled: isHeader || row === map.height - 1, onSelect: () => run((view) => moveLine(view, tableStart, "row", row, row + 1)) },
    "separator",
    { label: "Delete row", icon: ICONS.deleteRow, disabled: isHeader, onSelect: () => run((view) => (selectLine(view, tableStart, "row", row), deleteRow(view.state, view.dispatch))) },
  ];
}

/** Moves a column or a row and keeps it selected. */
function moveLine(view: EditorView, tableStart: number, axis: Axis, from: number, to: number): void {
  const options = { from, to, pos: tableStart };
  if (axis === "col") moveTableColumn(options)(view.state, view.dispatch);
  else moveTableRow(options)(view.state, view.dispatch);
}

/**
 * Connects the table tools to the editor.
 * `root` is the element that holds the editor. `getCrepe` returns the editor when it exists.
 */
export function setupTableTools(root: HTMLElement, getCrepe: () => Crepe | undefined): void {
  /** Runs `fn` with the editor view and a function that calls an editor command. */
  const withEditor = (fn: (view: EditorView, call: (key: never) => void) => void): void => {
    getCrepe()?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const commands = ctx.get(commandsCtx);
      fn(view, (key) => commands.call(key as never));
      view.focus();
    });
  };

  // ----- Menu on the column and row handles -----
  // The editor replaces the handle and moves it when the handle is clicked. So the first listener runs before the
  // editor and finds the column or row. The second listener runs after the editor, selects it, and opens the menu.
  const handleSelector = '.cell-handle[data-role="col-drag-handle"], .cell-handle[data-role="row-drag-handle"]';
  let pending: HandleTarget | null = null;
  root.addEventListener(
    "click",
    (e) => {
      pending = null;
      const handle = (e.target as HTMLElement).closest<HTMLElement>(handleSelector);
      if (!handle || (e.target as HTMLElement).closest(".button-group")) return;
      const axis: Axis = handle.dataset.role === "col-drag-handle" ? "col" : "row";
      getCrepe()?.editor.action((ctx) => {
        pending = locateHandle(ctx.get(editorViewCtx), handle, axis);
      });
    },
    true,
  );
  root.addEventListener("click", () => {
    const target = pending;
    pending = null;
    if (!target) return;
    getCrepe()?.editor.action((ctx) => {
      const spot = selectTarget(ctx.get(editorViewCtx), target);
      if (!spot) return;
      openMenu(target.rect, target.axis === "col" ? columnMenu(spot, withEditor) : rowMenu(spot, withEditor));
    });
  });

  // ----- Keyboard shortcuts that move the current column or row -----
  root.addEventListener(
    "keydown",
    (e) => {
      if (!(e.metaKey || e.ctrlKey) || !e.altKey || !e.shiftKey) return;
      const moves: Record<string, [Axis, number]> = { ArrowLeft: ["col", -1], ArrowRight: ["col", 1], ArrowUp: ["row", -1], ArrowDown: ["row", 1] };
      const move = moves[e.key];
      if (!move) return;
      withEditor((view) => {
        const spot = spotOf(view);
        if (!spot) return;
        const [axis, step] = move;
        const from = axis === "col" ? spot.col : spot.row;
        const to = from + step;
        const limit = axis === "col" ? spot.map.width : spot.map.height;
        // The first row is the header and stays where it is.
        if (to < (axis === "row" ? 1 : 0) || to >= limit || (axis === "row" && from === 0)) return;
        e.preventDefault();
        e.stopPropagation();
        moveLine(view, spot.tableStart, axis, from, to);
      });
    },
    true,
  );

  // ----- Bars that add a row or a column at the end of a table -----
  /** Floating controls that a bar must not cover. */
  const FLOATING_CONTROLS = ".milkdown-toolbar, .milkdown-link-preview, .emma-link-pill, .emma-menu, .emma-toggle-all";
  const makeBar = (axis: Axis, label: string): HTMLElement => {
    const bar = document.createElement("div");
    bar.className = `emma-add-bar emma-add-${axis}`;
    bar.hidden = true;
    bar.innerHTML = `<span class="emma-add-plus">${ICONS.plus}</span>`;
    bar.setAttribute("aria-label", label);
    bar.addEventListener("mousedown", (e) => e.preventDefault());
    document.body.append(bar);
    return bar;
  };
  const bars: Record<Axis, HTMLElement> = { row: makeBar("row", "Add row"), col: makeBar("col", "Add column") };
  let hovered: { table: HTMLElement; axis: Axis } | undefined;
  const reach = 30;

  const hideBars = () => {
    bars.row.hidden = true;
    bars.col.hidden = true;
    hovered = undefined;
    document.body.classList.remove("emma-add-bar-on");
  };

  document.addEventListener("mousemove", (e) => {
    // No bar shows while the pointer is over a toolbar, a menu or another floating control.
    if (document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest(FLOATING_CONTROLS))) {
      hideBars();
      return;
    }
    let found: { table: HTMLElement; axis: Axis; rect: DOMRect } | undefined;
    for (const table of contentTables(root)) {
      const rect = table.getBoundingClientRect();
      const insideX = e.clientX >= rect.left && e.clientX <= rect.right;
      const insideY = e.clientY >= rect.top && e.clientY <= rect.bottom;
      // A bar shows only once the pointer has left the table, so it never shows together with a row or column handle.
      if (insideX && e.clientY > rect.bottom && e.clientY <= rect.bottom + reach) found = { table, axis: "row", rect };
      else if (insideY && e.clientX > rect.right && e.clientX <= rect.right + reach) found = { table, axis: "col", rect };
      if (found) break;
    }
    if (!found) {
      hideBars();
      return;
    }
    const { table, axis, rect } = found;
    hovered = { table, axis };
    const other = bars[axis === "row" ? "col" : "row"];
    other.hidden = true;
    const bar = bars[axis];
    bar.hidden = false;
    // While a bar shows, the other controls of the editor stay hidden.
    document.body.classList.add("emma-add-bar-on");
    if (axis === "row") {
      Object.assign(bar.style, { left: `${rect.left}px`, top: `${rect.bottom + 4}px`, width: `${rect.width}px`, height: "18px" });
    } else {
      Object.assign(bar.style, { left: `${rect.right + 4}px`, top: `${rect.top}px`, width: "18px", height: `${rect.height}px` });
      // The tooltip moves to the left side when there is no room on the right.
      bar.classList.toggle("flip", rect.right + 150 > window.innerWidth);
    }
  });
  window.addEventListener("scroll", hideBars, true);
  document.addEventListener("mouseleave", hideBars);

  for (const axis of ["row", "col"] as const) {
    bars[axis].addEventListener("click", () => {
      const target = hovered;
      hideBars();
      if (!target) return;
      withEditor((view, call) => {
        const inside = view.state.doc.resolve(view.posAtDOM(target.table, 0));
        let depth = inside.depth;
        while (depth > 0 && inside.node(depth).type.name !== "table") depth--;
        if (inside.node(depth).type.name !== "table") return;
        const tableStart = inside.start(depth);
        const found = tableAt(view, tableStart);
        if (!found) return;
        // Put the cursor in the last row or the last column, then add after it.
        const { map } = found;
        const offset = axis === "row" ? map.map[(map.height - 1) * map.width] : map.map[map.width - 1];
        const cursor = TextSelection.near(view.state.doc.resolve(tableStart + offset + 1), 1);
        view.dispatch(view.state.tr.setSelection(cursor));
        call((axis === "row" ? addRowAfterCommand : addColAfterCommand).key as never);
      });
    });
  }

  setupSelectionOutline(root);
}

/**
 * Draws one outline around the selected cells of a table, like Linear, instead of a lighter background on each cell.
 * The outline is a fixed element that follows the selected cells when the page scrolls or the selection changes.
 */
function setupSelectionOutline(root: HTMLElement): void {
  const outline = document.createElement("div");
  outline.className = "emma-cell-outline";
  outline.hidden = true;
  document.body.append(outline);

  const update = (): void => {
    const cells = Array.from(root.querySelectorAll<HTMLElement>(".milkdown-table-block .selectedCell"));
    if (cells.length < 2) {
      outline.hidden = true;
      return;
    }
    const rects = cells.map((c) => c.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    const right = Math.max(...rects.map((r) => r.right));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    const tableEl = cells[0].closest("table");
    const table = tableEl?.getBoundingClientRect();
    // The outline lies inside the table border, so its round corner is the table radius minus that border (concentric corners, see DESIGN.md).
    const style = tableEl ? getComputedStyle(tableEl) : null;
    const radius = style ? Math.max(0, parseFloat(style.borderTopLeftRadius) - parseFloat(style.borderTopWidth)) : 0;
    // A corner of the outline is round where it meets a round corner of the table.
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 2;
    const corner = (x: number, tx: number, y: number, ty: number): string => (table && near(x, tx) && near(y, ty) ? `${radius}px` : "0");
    Object.assign(outline.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
      borderRadius: table
        ? [
            corner(left, table.left, top, table.top),
            corner(right, table.right, top, table.top),
            corner(right, table.right, bottom, table.bottom),
            corner(left, table.left, bottom, table.bottom),
          ].join(" ")
        : "0",
    });
    outline.hidden = false;
  };

  let frame = 0;
  const schedule = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };
  new MutationObserver(schedule).observe(root, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
}


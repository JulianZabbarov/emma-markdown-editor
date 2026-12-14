/**
 * Mermaid diagrams: the card that the editor shows for a `mermaid` code block,
 * and the full-screen view with an editable code panel.
 */
import { ICONS } from "./icons";
import { DIAGRAM_ID } from "../shared";
import { copyText, toast } from "./toast";

type MermaidApi = typeof import("mermaid").default;

/** Mermaid is large, so it loads the first time that a document shows a diagram. */
let mermaidLoad: Promise<MermaidApi> | undefined;
function loadMermaid(): Promise<MermaidApi> {
  mermaidLoad ??= import("mermaid").then((m) => m.default);
  return mermaidLoad;
}

let count = 0;
let initialized = false;

function isDark(): boolean {
  return !/vscode-light|vscode-high-contrast-light/.test(document.body.className);
}

/**
 * Resolves a CSS color expression (such as a theme variable or color-mix) to a hex color.
 * Mermaid does not read the color() format that browsers return for color-mix, so a canvas converts it.
 */
function resolveColor(expression: string): string {
  const probe = document.createElement("span");
  probe.style.color = expression;
  probe.style.display = "none";
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return computed;
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Colors for the series of a chart, light enough for a dark theme and deep enough for a light theme. */
const PALETTE_DARK = ["#8c94e8", "#6fd39a", "#f0c577", "#ef9a9a", "#8ec0ff", "#c9a3e8", "#7fd6d6", "#e8a98c", "#a9d17f", "#e88fc0", "#aab0bd", "#d9c97f"];
const PALETTE_LIGHT = ["#4f58c7", "#2f9e6a", "#c98a1f", "#cc5555", "#2f7fe0", "#8a5bb8", "#2b9c9c", "#c4673f", "#6a9a2f", "#c0407f", "#6b7280", "#9a8a1f"];

/** Builds the Mermaid theme variables for diagrams that color their parts from a series: pie, mind map, timeline, git graph, XY chart. */
function seriesColors(fg: string, bg: string, border: string): Record<string, unknown> {
  const dark = isDark();
  const palette = dark ? PALETTE_DARK : PALETTE_LIGHT;
  const onColor = dark ? "#101114" : "#ffffff";
  const vars: Record<string, unknown> = {
    pieOpacity: "1",
    pieStrokeColor: bg,
    pieOuterStrokeColor: border,
    pieTitleTextColor: fg,
    pieLegendTextColor: fg,
    pieSectionTextColor: onColor,
    commitLabelColor: fg,
    commitLabelBackground: bg,
    tagLabelColor: onColor,
    tagLabelBackground: palette[2],
    tagLabelBorder: border,
    xyChart: {
      backgroundColor: "transparent",
      titleColor: fg,
      xAxisTitleColor: fg,
      xAxisLabelColor: fg,
      xAxisTickColor: border,
      xAxisLineColor: border,
      yAxisTitleColor: fg,
      yAxisLabelColor: fg,
      yAxisTickColor: border,
      yAxisLineColor: border,
      plotColorPalette: palette.join(","),
    },
    taskBkgColor: palette[0],
    taskTextColor: onColor,
    taskTextLightColor: onColor,
    taskTextDarkColor: onColor,
    taskTextOutsideColor: fg,
    taskBorderColor: border,
    activeTaskBkgColor: palette[1],
    activeTaskBorderColor: border,
    doneTaskBkgColor: border,
    doneTaskBorderColor: border,
    critBkgColor: palette[3],
    critBorderColor: border,
    gridColor: border,
    sectionBkgColor: border,
    altSectionBkgColor: bg,
    sectionBkgColor2: border,
    todayLineColor: palette[3],
  };
  palette.forEach((color, i) => {
    vars[`pie${i + 1}`] = color;
    vars[`cScale${i}`] = color;
    vars[`cScaleLabel${i}`] = onColor;
    vars[`cScalePeer${i}`] = color;
    if (i < 8) {
      vars[`git${i}`] = color;
      vars[`gitBranchLabel${i}`] = onColor;
      vars[`gitInv${i}`] = onColor;
    }
  });
  return vars;
}

/** Mermaid settings with colors from the current editor theme. */
function mermaidConfig(): unknown {
  const fg = resolveColor("var(--fg)");
  const bg = resolveColor("var(--bg)");
  const line = resolveColor("var(--muted)");
  const node = resolveColor("color-mix(in srgb, var(--fg) 1.5%, var(--bg))");
  const border = resolveColor("color-mix(in srgb, var(--fg) 25%, var(--bg))");
  const soft = resolveColor("color-mix(in srgb, var(--fg) 3%, var(--bg))");
  return {
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    themeVariables: {
      darkMode: isDark(),
      background: "transparent",
      fontSize: "13px",
      primaryColor: node,
      primaryTextColor: fg,
      primaryBorderColor: border,
      secondaryColor: node,
      tertiaryColor: node,
      lineColor: line,
      textColor: fg,
      mainBkg: node,
      nodeBorder: border,
      clusterBkg: soft,
      clusterBorder: border,
      edgeLabelBackground: bg,
      actorBkg: node,
      actorBorder: border,
      actorTextColor: fg,
      actorLineColor: line,
      signalColor: line,
      signalTextColor: fg,
      labelBoxBkgColor: node,
      labelBoxBorderColor: border,
      labelTextColor: fg,
      loopTextColor: fg,
      noteBkgColor: soft,
      noteBorderColor: border,
      noteTextColor: fg,
      activationBkgColor: node,
      activationBorderColor: border,
      sequenceNumberColor: bg,
      ...seriesColors(fg, bg, border),
    },
    flowchart: { curve: "basis", padding: 14, nodeSpacing: 40, rankSpacing: 48, htmlLabels: false },
    sequence: { mirrorActors: true, actorMargin: 60, boxMargin: 8, messageMargin: 34, noteMargin: 10 },
  };
}

/** Returns a key for the current VS Code theme: its kind from the body class and its ID. */
export function themeKey(): string {
  const kind = (document.body.className.match(/vscode-[a-z-]+/g) ?? []).join(" ");
  return `${kind}|${document.body.dataset.vscodeThemeId ?? ""}`;
}

/** The Mermaid text of each drawn SVG, by SVG ID. The editor copies the diagram card as HTML, so the card cannot keep the text. */
const sources = new Map<string, string>();

/** Draws every diagram on the page again, so it uses the colors of the current theme. */
async function redrawDiagrams(): Promise<void> {
  for (const view of Array.from(document.querySelectorAll<HTMLElement>(".emma-diagram-view"))) {
    const id = view.querySelector(":scope > svg")?.id;
    const text = id ? sources.get(id) : undefined;
    if (!id || text === undefined) continue;
    try {
      view.innerHTML = await renderSvg(text);
      sources.delete(id);
    } catch {
      // A diagram that could not be drawn keeps its old picture.
    }
  }
}

// A theme change in VS Code changes the body class or the theme ID. The diagrams are then drawn again with the new colors.
// The editor also sets its own classes on the body, so only a change of the theme itself counts.
let lastTheme = themeKey();
new MutationObserver(() => {
  const key = themeKey();
  if (key === lastTheme) return;
  lastTheme = key;
  initialized = false;
  void redrawDiagrams();
}).observe(document.body, { attributes: true, attributeFilter: ["class", "data-vscode-theme-id"] });

/** Drawn diagrams that the extension saved, by Mermaid text, and the theme they were drawn in. */
let cache: { theme: string; diagrams: Record<string, string> } = { theme: "", diagrams: {} };
/** Receives each newly drawn diagram, so the extension can save it. */
let report: ((theme: string, source: string, svg: string) => void) | null = null;

/** Sets the saved diagrams, and the function that receives newly drawn diagrams. */
export function setDiagramCache(theme: string, diagrams: Record<string, string>, onDrawn: (theme: string, source: string, svg: string) => void): void {
  cache = { theme, diagrams };
  report = onDrawn;
}

/** Renders Mermaid text to SVG markup. Throws the Mermaid error when the text is not valid. */
async function renderSvg(text: string): Promise<string> {
  // A saved diagram in the current theme shows at once, without loading Mermaid.
  const theme = themeKey();
  const saved = cache.theme === theme ? cache.diagrams[text] : undefined;
  if (saved !== undefined) {
    const id = `mmd-${++count}`;
    sources.set(id, text);
    return saved.split(DIAGRAM_ID).join(id);
  }
  return drawSvg(text);
}

/** Draws Mermaid text with Mermaid and reports the result to the extension. */
async function drawSvg(text: string): Promise<string> {
  const theme = themeKey();
  const mermaid = await loadMermaid();
  if (!initialized) {
    mermaid.initialize(mermaidConfig() as Parameters<MermaidApi["initialize"]>[0]);
    initialized = true;
  }
  const id = `mmd-${++count}`;
  const { svg } = await mermaid.render(id, text);
  sources.set(id, text);
  if (theme === themeKey()) report?.(theme, text, svg.split(id).join(DIAGRAM_ID));
  return svg;
}

/** Returns a short, readable Mermaid error: the location and the reason. */
function errorText(err: unknown): string {
  const text = String((err as Error)?.message ?? err).replace(/^Error:\s*/, "");
  const lines = text.split("\n").filter((l) => l.trim() && !/^[-.^\s]*$/.test(l));
  return lines.length > 2 ? `${lines[0]} ${lines[lines.length - 1]}` : lines.join(" ");
}

/**
 * Builds the diagram card: the SVG and a toolbar with copy, full screen and delete.
 * The editor copies the card as HTML, so the buttons work through `handleDiagramClick`.
 */
export async function renderDiagram(text: string): Promise<HTMLElement> {
  const card = document.createElement("div");
  card.className = "emma-diagram";
  card.dataset.source = text;
  const bar = document.createElement("div");
  bar.className = "card-toolbar";
  bar.innerHTML =
    `<button class="tb" data-action="copy" title="Copy diagram">${ICONS.copy}</button>` +
    `<button class="tb" data-action="code" title="Show code">${ICONS.code}</button>` +
    `<button class="tb" data-action="full" title="Full screen">${ICONS.expand}</button>` +
    `<span class="sep"></span>` +
    `<button class="tb" data-action="delete" title="Delete diagram">${ICONS.trash}</button>`;
  const view = document.createElement("div");
  view.className = "emma-diagram-view";
  try {
    view.innerHTML = await renderSvg(text);
  } catch (err) {
    const error = document.createElement("div");
    error.className = "mermaid-error";
    error.textContent = errorText(err);
    view.append(error);
  }
  card.append(bar, view);
  return card;
}

/** Changes to the code block of a diagram card, done by the editor. */
export interface DiagramBlockActions {
  /** Returns the code of the block that contains `element`, or null when there is no such block. */
  getCode(element: HTMLElement): string | null;
  /** Replaces the code of the block that contains `element`. */
  setCode(element: HTMLElement, code: string): void;
  /** Deletes the block that contains `element`. */
  remove(element: HTMLElement): void;
}

/** Handles clicks on diagram cards. Returns true when the event belonged to a card. */
export function handleDiagramClick(event: MouseEvent, actions: DiagramBlockActions): boolean {
  const target = event.target as HTMLElement;
  const card = target.closest(".emma-diagram") as HTMLElement | null;
  if (!card) return false;
  const btn = target.closest("button[data-action]") as HTMLElement | null;
  const action = btn?.dataset.action ?? (event.type === "dblclick" ? "full" : "");
  if (!action) return false;
  event.preventDefault();
  event.stopPropagation();
  if (action === "copy") void copyText(actions.getCode(card) ?? card.dataset.source ?? "", "Diagram copied to clipboard");
  if (action === "full") openFullscreen(card, actions);
  if (action === "code") (card.closest(".milkdown-code-block")?.querySelector(".preview-toggle-button") as HTMLElement | null)?.click();
  if (action === "delete") actions.remove(card);
  return true;
}

/** Opens the diagram in full screen: the diagram on the left and its code on the right. */
export function openFullscreen(card: HTMLElement, actions: DiagramBlockActions): void {
  // The card is replaced on every change, but the code block element stays.
  const anchor = (card.closest(".milkdown-code-block") as HTMLElement | null) ?? card;
  const current = actions.getCode(anchor);
  const editable = current !== null;
  const original = current ?? card.dataset.source ?? "";
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML =
    `<div class="stage"><div class="canvas"></div>` +
    `<div class="overlay-toolbar card-toolbar visible">` +
    `<button class="tb" data-z="out" title="Zoom out">${ICONS.minus}</button>` +
    `<button class="tb" data-z="fit" title="Fit to screen">${ICONS.fit}</button>` +
    `<button class="tb" data-z="in" title="Zoom in">${ICONS.plus}</button></div></div>` +
    `<aside class="code-panel collapsed">` +
    `<div class="code-editor"><div class="gutter"></div><textarea spellcheck="false" wrap="off"></textarea></div>` +
    `<div class="code-status"><span class="status-dot"></span><span class="status-text">No errors found</span></div></aside>` +
    `<div class="overlay-bar card-toolbar visible">` +
    `<button class="tb" data-p="copy" title="Copy code">${ICONS.copy}</button>` +
    `<button class="tb" data-p="code" title="Show code">${ICONS.code}</button>` +
    `<button class="tb" data-p="close" title="Close (Esc)">${ICONS.close}</button></div>`;
  document.body.append(overlay);

  const q = <T extends HTMLElement>(sel: string) => overlay.querySelector(sel) as T;
  const stage = q<HTMLElement>(".stage");
  const canvas = q<HTMLElement>(".canvas");
  const panel = q<HTMLElement>(".code-panel");
  const textarea = q<HTMLTextAreaElement>("textarea");
  const gutter = q<HTMLElement>(".gutter");
  const status = q<HTMLElement>(".code-status");
  const statusText = q<HTMLElement>(".status-text");
  textarea.value = original;
  textarea.readOnly = !editable;

  let scale = 1;
  let x = 0;
  let y = 0;
  let size = { w: 1, h: 1 };
  const apply = () => {
    canvas.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const fit = () => {
    scale = Math.min((stage.clientWidth * 0.85) / size.w, (stage.clientHeight * 0.85) / size.h, 2.5);
    x = (stage.clientWidth - size.w * scale) / 2;
    y = (stage.clientHeight - size.h * scale) / 2;
    apply();
  };
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const next = Math.min(8, Math.max(0.2, scale * factor));
    x = cx - ((cx - x) * next) / scale;
    y = cy - ((cy - y) * next) / scale;
    scale = next;
    apply();
  };
  const show = (svgText: string, refit: boolean) => {
    canvas.innerHTML = svgText;
    const svg = canvas.querySelector("svg") as SVGSVGElement;
    const vb = svg.viewBox.baseVal;
    svg.removeAttribute("style");
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    size = { w: vb && vb.width ? vb.width : 600, h: vb && vb.height ? vb.height : 400 };
    svg.style.width = `${size.w}px`;
    svg.style.height = `${size.h}px`;
    if (refit) fit();
  };

  const updateGutter = () => {
    const lines = textarea.value.split("\n").length;
    gutter.innerHTML = Array.from({ length: lines }, (_v, i) => `<span>${i + 1}</span>`).join("");
    gutter.scrollTop = textarea.scrollTop;
  };
  let first = true;
  const rerender = async () => {
    try {
      show(await renderSvg(textarea.value), first);
      first = false;
      status.classList.remove("error");
      statusText.textContent = "No errors found";
    } catch (err) {
      status.classList.add("error");
      statusText.textContent = errorText(err);
    }
  };
  updateGutter();
  void rerender();

  // Code changes go into the code block, so the document changes while you type.
  let timer: number | undefined;
  textarea.addEventListener("input", () => {
    updateGutter();
    if (editable) actions.setCode(anchor, textarea.value);
    clearTimeout(timer);
    timer = window.setTimeout(rerender, 250);
  });
  textarea.addEventListener("scroll", () => {
    gutter.scrollTop = textarea.scrollTop;
  });
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      document.execCommand("insertText", false, "  ");
    }
  });

  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false },
  );
  let drag: { sx: number; sy: number; x: number; y: number } | null = null;
  stage.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".card-toolbar")) return;
    drag = { sx: e.clientX, sy: e.clientY, x, y };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    x = drag.x + e.clientX - drag.sx;
    y = drag.y + e.clientY - drag.sy;
    apply();
  });
  stage.addEventListener("pointerup", () => {
    drag = null;
    stage.classList.remove("dragging");
  });

  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener("keydown", onKey, true);

  q<HTMLElement>(".overlay-toolbar").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) return;
    const cx = stage.clientWidth / 2;
    const cy = stage.clientHeight / 2;
    if (btn.dataset.z === "in") zoomAt(1.25, cx, cy);
    if (btn.dataset.z === "out") zoomAt(0.8, cx, cy);
    if (btn.dataset.z === "fit") fit();
  });
  q<HTMLElement>(".overlay-bar").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) return;
    if (btn.dataset.p === "copy") void copyText(textarea.value, "Code copied to clipboard");
    if (btn.dataset.p === "close") close();
    if (btn.dataset.p === "code") {
      const hide = !panel.classList.contains("collapsed");
      panel.classList.toggle("collapsed", hide);
      btn.classList.toggle("on", !hide);
      btn.title = hide ? "Show code" : "Hide code";
      // The stage changes width, so the diagram moves to the middle of the new stage.
      requestAnimationFrame(fit);
      if (!hide) textarea.focus();
    }
  });
  if (!editable) toast("The code of this diagram cannot be edited here.");
}

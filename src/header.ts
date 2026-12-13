/**
 * Parses the OKF YAML header and renders it as a properties panel.
 *
 * The module has no VS Code dependency, so the webview and the tests can use it.
 */
import yaml from "js-yaml";
import { ICONS } from "./editor/icons";
import { headerYaml } from "./sync";

/** The parsed YAML header of a document. */
export interface Header {
  /** Parsed header values, or undefined when the document has no header. */
  data: Record<string, unknown> | undefined;
  /** Error text when the header is not valid YAML. */
  error: string | undefined;
}

/** Parses the YAML text of a header. Empty text means that the document has no header. */
export function parseHeader(text: string): Header {
  if (!text.trim()) return { data: undefined, error: undefined };
  try {
    const parsed = yaml.load(text);
    const data = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    return { data, error: undefined };
  } catch (e) {
    return { data: undefined, error: e instanceof Error ? e.message : String(e) };
  }
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICON = {
  stable: svg('<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.7 1.7 3.3-3.4"/>'),
  draft: svg('<circle cx="8" cy="8" r="6" stroke-dasharray="2.2 2"/>'),
  deprecated: svg('<circle cx="8" cy="8" r="6"/><path d="M5.5 5.5l5 5"/>'),
  human: svg('<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.7 1.7 3.3-3.4"/>'),
  machine: svg('<rect x="3.5" y="4.5" width="9" height="8" rx="2"/><path d="M8 2.5v2M6 8h.01M10 8h.01"/>'),
  unverified: svg('<circle cx="8" cy="8" r="6"/><path d="M8 5v3.5M8 11h.01"/>'),
  person: svg('<circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5a4.5 4.5 0 0 1 9 0"/>'),
  agent: svg('<rect x="3.5" y="4.5" width="9" height="8" rx="2"/><path d="M8 2.5v2M6 8h.01M10 8h.01"/>'),
  calendar: svg('<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>'),
  tag: svg('<path d="M2.5 8.5v-6h6l5 5-6 6z"/><circle cx="5.5" cy="5.5" r=".8" fill="currentColor"/>'),
  link: svg('<path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.7.7M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.7-.7"/>'),
  source: svg('<path d="M4 2.5h6l2.5 2.5v8.5H4z"/><path d="M6 7.5h4.5M6 10h4.5"/>'),
  list: svg('<rect x="2" y="2.5" width="4.5" height="4.5" rx="1"/><path d="m2.8 11 1 1 1.8-2M8.5 4.8h5.5M8.5 11h5.5"/>'),
  plus: svg('<path d="M8 3.5v9M3.5 8h9"/>'),
  doc: svg('<path d="M4 2.5h5.5L12.5 5.5v8H4z"/><path d="M9.5 2.5v3h3"/>'),
};

/** Icons for the status values, in the order that the status menu shows them. */
export const STATUS_ICONS: Record<string, string> = { draft: ICON.draft, stable: ICON.stable, deprecated: ICON.deprecated };

/** Formats a date as `YYYY-MM-DD`, or a date-time as `YYYY-MM-DD HH:MM` (UTC). */
function formatDate(value: unknown): string {
  if (!(value instanceof Date)) return String(value);
  const iso = value.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** Returns the icon for an OKF actor: `human:<id>` is a person, anything else is an agent or a process. */
function actorIcon(actor: string): string {
  return actor.startsWith("human:") ? ICON.person : ICON.agent;
}

/** Removes the `human:` prefix for display. */
function actorName(actor: string): string {
  return actor.replace(/^human:/, "");
}

/** Marks a pill as editable: `key` is the header key, `raw` the text to edit. */
interface Edit {
  key: string;
  raw: string;
  kind?: "text" | "status";
}

function editAttrs(edit: Edit | undefined): string {
  if (!edit) return "";
  return ` data-key="${escapeHtml(edit.key)}" data-raw="${escapeHtml(edit.raw)}" data-kind="${edit.kind ?? "text"}" tabindex="0"`;
}

function pill(content: string, opts: { icon?: string; cls?: string; title?: string; href?: string; edit?: Edit } = {}): string {
  const cls = `pill${opts.edit ? " editable" : ""}${opts.cls ? ` ${opts.cls}` : ""}`;
  const attrs = `class="${cls}"${opts.title ? ` title="${escapeHtml(opts.title)}"` : ""}${editAttrs(opts.edit)}`;
  const inner = `${opts.icon ? `<span class="pill-icon">${opts.icon}</span>` : ""}<span class="pill-text">${content}</span>`;
  return opts.href ? `<a href="#" data-href="${escapeHtml(opts.href)}" ${attrs}>${inner}</a>` : `<span ${attrs}>${inner}</span>`;
}

function field(label: string, value: string, plain = false): string {
  return `<div class="field"><div class="field-label">${escapeHtml(label)}</div><div class="field-value${plain ? " plain" : ""}">${value}</div></div>`;
}

/** Renders a scalar value as plain text that the user edits in place. */
function textValue(key: string, text: string, list = false): string {
  return `<div class="field-text" contenteditable="plaintext-only" spellcheck="false" data-key="${escapeHtml(key)}"${list ? ' data-list="1"' : ""} data-placeholder="Empty">${escapeHtml(text)}</div>`;
}

/** Turns a key such as `stale_after` into a label such as "Stale after". */
function labelFor(key: string): string {
  const text = key.replace(/[_-]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Returns the text to edit for a scalar value, or undefined when the value is not a scalar. */
export function rawScalar(value: unknown): string | undefined {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return formatDate(value);
  if (["string", "number", "boolean"].includes(typeof value)) return String(value);
  return undefined;
}

/** Renders any header value as one or more pills. Scalar values of `key` can be edited. */
function valuePills(value: unknown, key?: string): string {
  const raw = rawScalar(value);
  const edit = key !== undefined && raw !== undefined ? { key, raw } : undefined;
  if (value === null || value === undefined || value === "") return pill("—", { cls: "muted", edit });
  if (value instanceof Date) return pill(escapeHtml(formatDate(value)), { icon: ICON.calendar, edit });
  if (Array.isArray(value)) {
    // A list of records, such as Cursor plan todos, shows as a count. The full list is in the YAML.
    if (value.some((v) => v && typeof v === "object" && !(v instanceof Date) && (v as Record<string, unknown>).by === undefined)) {
      const text = `${value.length} ${value.length === 1 ? "item" : "items"}`;
      return pill(text, { icon: ICON.list, title: "Open the YAML to see the list." });
    }
    return value.map((v) => valuePills(v)).join("");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.by !== undefined) {
      const actor = String(record.by);
      const at = record.at !== undefined ? ` <span class="muted">· ${escapeHtml(formatDate(record.at))}</span>` : "";
      return pill(`${escapeHtml(actorName(actor))}${at}`, { icon: actorIcon(actor), title: actor });
    }
    const text = Object.entries(record)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(", ");
    return pill(escapeHtml(text.length > 60 ? `${text.slice(0, 57)}…` : text), { title: text });
  }
  const text = String(value);
  if (/^https?:\/\//.test(text)) {
    const short = text.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    return pill(escapeHtml(short.length > 40 ? `${short.slice(0, 37)}…` : short), { icon: ICON.link, href: text, title: text });
  }
  if (/\.md(#.*)?$/.test(text)) return pill(escapeHtml(text.split("/").pop() ?? text), { icon: ICON.doc, href: text, title: text });
  return pill(escapeHtml(text), { edit });
}

/** Renders the `sources` list as one pill per source, linked to its resource. */
function sourcePills(value: unknown): string {
  if (!Array.isArray(value)) return valuePills(value);
  return value
    .map((s) => {
      const src = (s ?? {}) as Record<string, unknown>;
      const name = String(src.id ?? src.title ?? "source");
      const resource = src.resource !== undefined ? String(src.resource) : undefined;
      const title = [src.title, resource].filter(Boolean).map(String).join(" · ");
      return pill(escapeHtml(name), { icon: ICON.source, href: resource, title });
    })
    .join("");
}

/** Derives the OKF trust tier from the `verified` field. */
export function trustTier(verified: unknown): "unverified" | "machine-confirmed" | "human-reviewed" {
  if (verified === undefined || verified === null) return "unverified";
  const list = Array.isArray(verified) ? verified : [verified];
  const actors = list.map((v) => String((v as Record<string, unknown>)?.by ?? ""));
  if (actors.some((a) => a.startsWith("human:"))) return "human-reviewed";
  return actors.length ? "machine-confirmed" : "unverified";
}

/** Returns the tags of a header value as a list. */
export function tagList(value: unknown): string[] {
  if (value === undefined || value === null || value === "") return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

/** Turns a key into a label. Some keys get a clearer name. */
const LABELS: Record<string, string> = { id: "ID", todos: "Todos", stale_after: "Stale after", superseded_by: "Superseded by", linear: "Linear" };

/**
 * Renders the header like the metadata of a Linear issue: a large title, a line with
 * the type and the ID, the description, and a row of labeled fields with pills.
 * Only the keys that the header has show as fields. `fieldsHtml` replaces the whole panel, for example with a YAML editor.
 */
export function renderProperties(header: Header, fieldsHtml?: string): string {
  if (header.error && fieldsHtml === undefined) {
    return `<div class="meta"><div class="meta-error"><strong>The header is not valid YAML.</strong><pre>${escapeHtml(header.error)}</pre></div></div>`;
  }
  const data = header.data ?? {};
  const has = (k: string) => data[k] !== undefined && data[k] !== null && data[k] !== "";
  const title = has("title") ? String(data.title) : "";
  const descKey = has("description") || !has("overview") ? "description" : "overview";
  const desc = has(descKey) ? String(data[descKey]) : "";

  const status = has("status") ? String(data.status) : "";
  const statusIcon = status === "draft" ? ICON.draft : status === "deprecated" ? ICON.deprecated : ICON.stable;
  const tier = trustTier(data.verified);
  const tierIcon = tier === "human-reviewed" ? ICON.human : tier === "machine-confirmed" ? ICON.machine : ICON.unverified;
  const tierLabel = tier.charAt(0).toUpperCase() + tier.slice(1).replace("-", " ");
  const verifiedBy = has("verified") ? (Array.isArray(data.verified) ? data.verified : [data.verified]).map((v) => String((v as Record<string, unknown>)?.by ?? "")).join(", ") : "";

  // Every key of the header shows as a field, in the order of the YAML text. The title and the description are shown above.
  const fieldFor = (key: string, value: unknown): string => {
    const label = LABELS[key] ?? labelFor(key);
    if (key === "status" && has("status")) {
      return field(label, pill(escapeHtml(status.charAt(0).toUpperCase() + status.slice(1)), { icon: statusIcon, cls: `status-${status}`, edit: { key, raw: status, kind: "status" } }));
    }
    if (key === "verified" && has("verified")) return field("Trust", pill(escapeHtml(tierLabel), { icon: tierIcon, cls: `trust-${tier}`, title: `Verified by ${verifiedBy}` }));
    if (key === "tags") return field(label, textValue(key, tagList(value).join(", "), true), true);
    if (key === "sources" && has("sources")) return field(label, sourcePills(value));
    const text = rawScalar(value);
    if (text !== undefined) return field(label, textValue(key, text), true);
    return field(label, valuePills(value));
  };
  const fields = Object.entries(data)
    .filter(([k]) => k !== "title" && k !== descKey)
    // Cursor plans repeat the title in `name`.
    .filter(([k, v]) => !(k === "name" && String(v) === title))
    .map(([k, v]) => fieldFor(k, v))
    .join("");

  // The YAML view shows only the YAML editor. The title and the description are part of the YAML.
  if (fieldsHtml !== undefined) return `<div class="meta"><div class="meta-yaml">${fieldsHtml}</div></div>`;

  return (
    `<div class="meta">` +
    `<h1 class="meta-title" contenteditable="plaintext-only" spellcheck="false" data-key="title" data-placeholder="Untitled">${escapeHtml(title)}</h1>` +
    `<div class="meta-desc" contenteditable="plaintext-only" data-key="${descKey}" data-placeholder="Add a description…">${escapeHtml(desc)}</div>` +
    (fields ? `<div class="meta-fields">${fields}</div>` : "") +
    `</div>`
  );
}

/** Finds where a YAML comment starts in a line, ignoring `#` inside quotes. Returns -1 when there is none. */
function commentStart(line: string): number {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return i;
  }
  return -1;
}

/** Returns true when YAML reads `text` back as the same value, so it needs no quotes. */
function plainIsSafe(text: string): boolean {
  if (!text || text !== text.trim() || /[\n"]/.test(text)) return false;
  try {
    const value = (yaml.load(`k: ${text}`) as Record<string, unknown> | null)?.k;
    return rawScalar(value) === text;
  } catch {
    return false;
  }
}

/** Writes one scalar as YAML. `quoted` keeps the double quotes of the old value. */
function yamlScalar(text: string, quoted: boolean): string {
  return !quoted && plainIsSafe(text) ? text : JSON.stringify(text);
}

/**
 * Sets one top-level key in the YAML text of a header and keeps all other lines.
 * A trailing comment on the line stays in its column. An empty value removes the key.
 * A list becomes a flow list such as `[a, b]`.
 */
export function setHeaderValue(yamlText: string, key: string, value: string | string[]): string {
  const lines = yamlText ? yamlText.split("\n") : [];
  const keyPattern = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\s|$)`);
  const at = lines.findIndex((l) => keyPattern.test(l));
  // A value can continue on the next lines when they are indented or are list items.
  let end = at + 1;
  if (at >= 0) while (end < lines.length && /^(\s+\S|-\s)/.test(lines[end])) end++;

  const empty = Array.isArray(value) ? false : value.trim() === "";
  if (empty) {
    if (at >= 0) lines.splice(at, end - at);
    return lines.join("\n");
  }
  const old = at >= 0 ? lines[at] : "";
  const hash = at >= 0 ? commentStart(old) : -1;
  const oldValue = (hash >= 0 ? old.slice(0, hash) : old).slice(key.length + 1).trim();
  const quoted = oldValue.startsWith('"');
  const text = Array.isArray(value) ? `[${value.map((v) => yamlScalar(v, false)).join(", ")}]` : yamlScalar(value, quoted);
  let line = `${key}: ${text}`;
  if (hash >= 0) line = line.padEnd(hash - 1) + " " + old.slice(hash);
  if (at >= 0) lines.splice(at, end - at, line);
  else lines.push(line);
  return lines.join("\n");
}

/** Renders the document header, the same as the editor does. An empty head gives no header. */
export function renderHeaderHtml(head: string, showYaml = false): string {
  if (!head) return "";
  const header = parseHeader(headerYaml(head));
  const title = showYaml ? "Show the header as fields" : "Edit the header as YAML";
  const toolbar =
    `<div class="header-toolbar card-toolbar${showYaml ? " visible" : ""}">` +
    `<button class="tb yaml-toggle${showYaml ? " on" : ""}" title="${title}">${ICONS.code}</button></div>`;
  return toolbar + (showYaml ? renderProperties(header, "") : renderProperties(header));
}

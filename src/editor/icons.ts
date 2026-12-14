/**
 * SVG icons for the editor toolbars. Every icon uses the same 16 px grid, fills the
 * area from 2.5 to 13.5, and uses the same stroke, so all icons look the same size.
 */
const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  copy: svg('<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 3.6A1.5 1.5 0 0 0 9 2.5H4.5a2 2 0 0 0-2 2V9a1.5 1.5 0 0 0 1.1 1.45"/>'),
  expand: svg('<path d="M9.5 2.5h4v4M13.5 2.5 9.3 6.7M6.5 13.5h-4v-4M2.5 13.5l4.2-4.2"/>'),
  close: svg('<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>'),
  plus: svg('<path d="M8 2.5v11M2.5 8h11"/>'),
  minus: svg('<path d="M2.5 8h11"/>'),
  fit: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="3"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/>'),
  code: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="3"/><path d="M6.7 6 5 8l1.7 2M9.3 6 11 8l-1.7 2"/>'),
  trash: svg('<path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 8.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8l.7-8.2"/>'),
  check: svg('<path d="m3.5 8.5 3 3 6-6"/>'),
  /** A check mark with the same visual size as the close icon, for buttons that sit next to it. */
  confirm: svg('<path d="M2.3 8.3 6.2 12.2 13.7 4.3"/>'),
  collapsible: svg('<path d="M4.5 3 8 6.5 11.5 3M4.5 13 8 9.5l3.5 3.5"/>'),
  chevron: svg('<path d="m6 3.5 4.5 4.5L6 12.5"/>'),
  chevronDown: svg('<path d="m4 6 4 4 4-4"/>'),
  chevronUp: svg('<path d="m4 10 4-4 4 4"/>'),
  search: svg('<circle cx="7" cy="7" r="4.5"/><path d="m10.4 10.4 3.1 3.1"/>'),
  sortAsc: svg('<path d="M4.5 2.5v11M2.5 11.5l2 2 2-2M8.5 4h5M8.5 7h3.5M8.5 10h2"/>'),
  sortDesc: svg('<path d="M4.5 13.5v-11M2.5 4.5l2-2 2 2M8.5 12h5M8.5 9h3.5M8.5 6h2"/>'),
  colBefore: svg('<rect x="7.5" y="2.5" width="6" height="11" rx="1.5"/><path d="M2.5 8h3.5M4.25 6.25v3.5"/>'),
  colAfter: svg('<rect x="2.5" y="2.5" width="6" height="11" rx="1.5"/><path d="M10 8h3.5M11.75 6.25v3.5"/>'),
  rowBefore: svg('<rect x="2.5" y="7.5" width="11" height="6" rx="1.5"/><path d="M8 2.5v3.5M6.25 4.25h3.5"/>'),
  rowAfter: svg('<rect x="2.5" y="2.5" width="11" height="6" rx="1.5"/><path d="M8 10v3.5M6.25 11.75h3.5"/>'),
  arrowLeft: svg('<path d="M13 8H3M7 4 3 8l4 4"/>'),
  arrowRight: svg('<path d="M3 8h10M9 4l4 4-4 4"/>'),
  arrowUp: svg('<path d="M8 13V3M4 7l4-4 4 4"/>'),
  arrowDown: svg('<path d="M8 3v10M4 9l4 4 4-4"/>'),
  format: svg('<path d="M3.5 3.5h9M8 3.5v9M6.5 12.5h3"/>'),
  deleteColumn: svg('<rect x="4.5" y="2.5" width="7" height="11" rx="1.5"/><path d="m6.8 6.5 2.4 3M9.2 6.5l-2.4 3"/>'),
  deleteRow: svg('<rect x="2.5" y="4.5" width="11" height="7" rx="1.5"/><path d="m6.5 6.8 3 2.4M9.5 6.8l-3 2.4"/>'),
  alignLeft: svg('<path d="M3 4h10M3 7h6M3 10h10M3 13h6"/>'),
  alignCenter: svg('<path d="M3 4h10M5 7h6M3 10h10M5 13h6"/>'),
  alignRight: svg('<path d="M3 4h10M7 7h6M3 10h10M7 13h6"/>'),
  open: svg('<path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v2a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h2"/>'),
  pencil: svg('<path d="M10.2 3.3a1.6 1.6 0 0 1 2.3 0l.2.2a1.6 1.6 0 0 1 0 2.3L6 12.5l-3.3.8.8-3.3z"/><path d="m9.2 4.3 2.5 2.5"/>'),
  unlink: svg('<path d="M6.8 4.2 7.9 3.1a2.9 2.9 0 0 1 4.1 4.1l-1.1 1.1M9.2 11.8l-1.1 1.1A2.9 2.9 0 0 1 4 8.8l1.1-1.1M3 3l10 10"/>'),
  globe: svg('<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.6 1.6 2.3 3.4 2.3 5.5S9.6 11.9 8 13.5C6.4 11.9 5.7 10.1 5.7 8S6.4 4.1 8 2.5z"/>'),
  file: svg('<path d="M9 2.5H5a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 5 13.5h6a1.5 1.5 0 0 0 1.5-1.5V6z"/><path d="M9 2.5V6h3.5M6 9h4M6 11h2.5"/>'),
  hash: svg('<path d="M6.3 2.5 5.2 13.5M10.8 2.5 9.7 13.5M3 6h10.5M2.5 10H13"/>'),
  info: svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 7.3v3.2"/><circle cx="8" cy="5.2" r=".6" fill="currentColor"/>'),
};

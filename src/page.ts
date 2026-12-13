/** Builds the HTML page that hosts the editor. */

export interface PageAssets {
  /** URI of editor.css. */
  css: string;
  /** URI of editor.js. */
  script: string;
  /** URIs of the script chunks that editor.js imports at start. The page loads them at the same time as editor.js. */
  preload?: string[];
  /** Content-Security-Policy source for local resources. */
  cspSource: string;
  /** Random value that allows the editor scripts to run. */
  nonce: string;
}

/** The document content that the page shows before the editor script runs. */
export interface PageContent {
  /** Static HTML of the document header. Empty when the document has no header. */
  header: string;
  /** Static HTML of the document body. */
  body: string;
  /** Data for the editor: the document text and the cached diagrams. */
  initial: unknown;
}

/** Converts a value to JSON that is safe inside a script element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/**
 * Returns the complete HTML page. It shows the document as static HTML at once.
 * The editor script then reads the document text from the page and replaces the static HTML with the editor.
 */
export function buildPage(assets: PageAssets, content: PageContent = { header: "", body: "", initial: null }): string {
  const csp = [
    "default-src 'none'",
    `img-src ${assets.cspSource} https: data: blob:`,
    `style-src ${assets.cspSource} 'unsafe-inline'`,
    `font-src ${assets.cspSource} data:`,
    // The editor is an ES module. Its chunks load from the extension folder.
    `script-src 'nonce-${assets.nonce}' ${assets.cspSource}`,
  ].join("; ");
  const preload = (assets.preload ?? []).map((href) => `<link rel="modulepreload" href="${href}">`).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${assets.css}">
<script type="module" nonce="${assets.nonce}" src="${assets.script}"></script>
${preload}
<title>OKF Editor</title>
</head>
<body>
<div id="page"><div id="header"${content.header ? "" : " hidden"}>${content.header}</div><div id="app">${content.body}</div></div>
<script type="application/json" id="okf-initial">${scriptJson(content.initial)}</script>
</body>
</html>`;
}

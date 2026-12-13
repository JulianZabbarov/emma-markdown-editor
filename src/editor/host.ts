/** Access to the VS Code webview API, with a no-op fallback for tests in a plain browser. */

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

function createApi(): VsCodeApi {
  if (typeof acquireVsCodeApi === "function") return acquireVsCodeApi();
  return { postMessage: () => undefined, getState: () => undefined, setState: () => undefined };
}

export const vscode: VsCodeApi = createApi();

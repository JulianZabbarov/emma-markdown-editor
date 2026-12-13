// Bundles the extension and the editor webview with esbuild, and copies Mermaid into media/.
// With --test, it also bundles the tests into dist-test/.
import { build } from "esbuild";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Remove old webview files. The editor build writes new ones.
rmSync(join(root, "media"), { recursive: true, force: true });
mkdirSync(join(root, "media"), { recursive: true });

// Extension host code, which runs in Node.js.
await build({
  entryPoints: [join(root, "src/extension.ts")],
  outfile: join(root, "dist/extension.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  external: ["vscode"],
  minify: true,
  sourcemap: true,
  logLevel: "warning",
});

// Editor code, which runs in the webview. It writes media/editor.js, media/editor.css and
// media/chunks/. Code that only some documents need, such as Mermaid and the CodeMirror
// languages, goes into chunks that load when a document needs them.
const editor = await build({
  entryPoints: { editor: join(root, "src/editor/main.ts") },
  metafile: true,
  outdir: join(root, "media"),
  bundle: true,
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  platform: "browser",
  format: "esm",
  target: "es2020",
  minify: true,
  charset: "utf8",
  loader: { ".woff": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl", ".svg": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', __VUE_OPTIONS_API__: "false", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" },
  logLevel: "warning",
});

// The chunks that editor.js imports at start. The page asks for them together with editor.js, so they load in parallel.
const entry = Object.entries(editor.metafile.outputs).find(([, output]) => output.entryPoint?.endsWith("src/editor/main.ts"));
const eager = (entry?.[1].imports ?? []).filter((i) => i.kind === "import-statement").map((i) => i.path.replace(/^.*?media\//, ""));
writeFileSync(join(root, "media", "preload.json"), JSON.stringify(eager));

if (process.argv.includes("--test")) {
  rmSync(join(root, "dist-test"), { recursive: true, force: true });
  mkdirSync(join(root, "dist-test"), { recursive: true });
  const tests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts"));
  await build({
    entryPoints: tests.map((f) => join(root, "test", f)),
    outdir: join(root, "dist-test"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node18",
    outExtension: { ".js": ".mjs" },
    logLevel: "warning",
  });
}

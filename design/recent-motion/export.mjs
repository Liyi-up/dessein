import { build } from "vite";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
const output = await build({
  root: path("../../"), configFile: false, publicDir: false,
  build: { write: false, target: "es2022", lib: { entry: path("preview.tsx"), formats: ["es"] } },
  define: { "process.env.NODE_ENV": '"production"' },
});
const files = (Array.isArray(output) ? output : [output]).flatMap(bundle => bundle.output);
const script = files.find(file => file.type === "chunk").code.replace(/<\/script/gi, "<\\/script");
const css = files.filter(file => file.type === "asset" && file.fileName.endsWith(".css")).map(file => file.source).join("\n");
if (!css || files.some(file => file.type === "asset" && !file.fileName.endsWith(".css"))) throw Error("预览仍依赖外部资源。");
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Dessein · 整窗运行态</title><style>${css}</style></head><body><div id="studio"></div><script type="module">${script}</script></body></html>`;
await writeFile(path("../Motion.html"), page);
console.log(path("../Motion.html"));

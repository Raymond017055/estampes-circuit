// Builds the ui/ files of the circuit module from an unmodified CircuitJS1 build (pfalstad/circuitjs1, ts/dist).
// Usage: node build.mjs <circuitjs1 ts/dist folder> <out folder>
// Output: <out>/ui/{index.html, glue.js, circuitjs.js, circuitjs.css}. The CircuitJS1 code is copied as is (GPL-2.0);
// only its CSS is changed: the icon font and the menu image are put inline as data: URLs, because the frame loads nothing from a URL.
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [dist, out] = process.argv.slice(2);
if (!dist || !out) { console.error("usage: node build.mjs <circuitjs1 ts/dist folder> <out folder>"); process.exit(2); }
const cj = join(dist, "circuitjs");
const names = await readdir(cj);
const jsName = names.find((n) => /^circuitjs-.*\.js$/.test(n));
const cssName = names.find((n) => /^circuitjs-.*\.css$/.test(n));
if (!jsName || !cssName) throw new Error("no circuitjs-*.js / circuitjs-*.css in " + cj);

const dataUrl = async (path, mime) => "data:" + mime + ";base64," + (await readFile(path)).toString("base64");
const woff2 = await dataUrl(join(cj, "font", "fontello.woff2"), "font/woff2");
let fontCss = (await readFile(join(cj, "font", "fontello.css"), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
// Keep one source, the woff2 font, inline.
fontCss = fontCss.replace(/@font-face\s*\{[^}]*\}/, "@font-face{font-family:'fontello';src:url(" + woff2 + ") format('woff2');font-weight:normal;font-style:normal}");
let appCss = await readFile(join(cj, cssName), "utf8");
for (const m of new Set([...appCss.matchAll(/url\((images\/[A-Za-z0-9_.-]+\.png)\)/g)].map((x) => x[1]))) {
  appCss = appCss.split("url(" + m + ")").join("url(" + (await dataUrl(join(cj, m), "image/png")) + ")");
}
if (/url\((?!data:)/.test(fontCss + appCss)) throw new Error("a CSS url() that is not inline is left");

await mkdir(join(out, "ui"), { recursive: true });
const files = {
  "ui/index.html": await readFile(join(here, "ui-src", "index.html")),
  "ui/glue.js": await readFile(join(here, "ui-src", "glue.js")),
  "ui/circuitjs.js": await readFile(join(cj, jsName)),
  "ui/circuitjs.css": Buffer.from(fontCss + "\n" + appCss),
};
let total = 0;
for (const [name, bytes] of Object.entries(files)) { await writeFile(join(out, name), bytes); total += bytes.length; console.log(name.padEnd(18), bytes.length); }
console.log("total".padEnd(18), total, total > 1_500_000 ? "(OVER the 1,500,000-byte limit)" : "(limit 1,500,000)");

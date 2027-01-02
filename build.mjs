// Builds the ui/ files of the circuit module from a CircuitJS1 build made with module.config.mjs (pfalstad/circuitjs1, ts/dist).
// Usage: node build.mjs <circuitjs1 ts/dist folder> <out folder>
// Output: <out>/ui/index.html, one file with everything in it: Estampes fetches every file of a view in separate calls, one after another, so fewer
// files open faster. The CircuitJS1 code is copied as built (GPL-2.0);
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

// Puts the scripts and the style sheet into the page. A "</script" inside a script would end it early, so it is refused rather than changed.
const parts = {
  "offline.js": await readFile(join(here, "ui-src", "offline.js"), "utf8"),
  "glue.js": await readFile(join(here, "ui-src", "glue.js"), "utf8"),
  "circuitjs.js": await readFile(join(cj, jsName), "utf8"),
  "circuitjs.css": fontCss + "\n" + appCss,
};
for (const [name, text] of Object.entries(parts)) if (/<\/(script|style)|<!--/i.test(text)) throw new Error(name + " has text that cannot be put inside an HTML page");
let page = await readFile(join(here, "ui-src", "index.html"), "utf8");
const inline = (tag, text) => { if (page.split(tag).length !== 2) throw new Error("not found once in index.html: " + tag); page = page.replace(tag, () => text); };
inline('<link rel="stylesheet" href="circuitjs.css">', "<style>\n" + parts["circuitjs.css"] + "\n</style>");
inline('<script src="offline.js"></script>', "<script>\n" + parts["offline.js"] + "</script>");
inline('<script src="glue.js"></script>', "<script>\n" + parts["glue.js"] + "</script>");
inline('<script type="module" src="circuitjs.js"></script>', '<script type="module">\n' + parts["circuitjs.js"] + "</script>");

await mkdir(join(out, "ui"), { recursive: true });
await writeFile(join(out, "ui", "index.html"), page);
for (const [name, text] of Object.entries(parts)) console.log(name.padEnd(18), Buffer.byteLength(text));
const total = Buffer.byteLength(page);
console.log("ui/index.html".padEnd(18), total, total > 1_500_000 ? "(OVER the 1,500,000-byte limit)" : "(limit 1,500,000)");

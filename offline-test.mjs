// Checks offline.js: what CircuitJS1 asks for at startup is answered in the frame, and nothing is sent (test only).
// Usage: node offline-test.mjs [path to offline.js, default ui-src/offline.js]
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = readFileSync(process.argv[2] ?? new URL("./ui-src/offline.js", import.meta.url), "utf8");
function setup() {
  const sent = [], logs = [], infos = [], made = [];
  const document = { createElement(name) { const el = { name, style: {} }; made.push(name); return el; } };
  const window = { fetch: (u) => { sent.push(u); } };
  const console = { log: (...a) => logs.push(a.join(" ")), info: (...a) => infos.push(a.join(" ")) };
  vm.runInNewContext(src, { window, document, console, Response, Promise, TypeError, Object, String });
  return { window, document, console, sent, logs, infos, made };
}
const tests = {
  async "a locale file: English, said once in the console, nothing sent"() {
    const h = setup(), r = await h.window.fetch("locale/locale_zh-tw.txt");
    assert.equal(r.ok, true); assert.equal(await r.text(), ""); assert.deepEqual(h.sent, []);
    assert.equal(h.infos.length, 1); assert.match(h.infos[0], /"zh-tw".*using English/);
  },
  async "the example list: empty, nothing sent"() {
    const h = setup(), r = await h.window.fetch("setuplist.txt");
    assert.equal(await r.text(), ""); assert.deepEqual(h.sent, []);
  },
  async "any other request: refused with a reason, nothing sent"() {
    const h = setup();
    for (const u of ["circuits/lrc.txt", "https://example.org/x?locale/locale_de.txt", "https://example.org/locale/locale_de.txt.exe"])
      await assert.rejects(h.window.fetch(u), /no network here/);
    assert.deepEqual(h.sent, []);
  },
  "the side panel frame: a hidden box, no iframe made"() {
    const h = setup(), el = h.document.createElement("iframe");
    el.src = "iframe.html";
    assert.deepEqual(h.made, ["div"]); assert.equal(el.style.display, "none"); assert.equal(el.src, "iframe.html");
  },
  "the About frame: a visible text with the licence and source"() {
    const h = setup(), el = h.document.createElement("IFRAME");
    el.src = "about.html";
    assert.deepEqual(h.made, ["div"]); assert.equal(el.style.display, "block"); assert.match(el.textContent, /General Public License.*pfalstad\/circuitjs1/);
  },
  "other elements are made as before"() {
    const h = setup(); h.document.createElement("canvas"); assert.deepEqual(h.made, ["canvas"]);
  },
  "the startup VCCS message is explained once; a second one is shown unchanged"() {
    const h = setup(), m = "failed to create VCCSElm in CompositeElm";
    h.console.log("other"); h.console.log("failed to create DiodeElm in CompositeElm"); h.console.log(m);
    assert.deepEqual(h.logs, ["other", "failed to create DiodeElm in CompositeElm"]); assert.match(h.infos[0], /Harmless/);
    h.console.log(m); assert.equal(h.logs.at(-1), m); assert.equal(h.infos.length, 1);
  },
};
let bad = 0;
for (const [name, fn] of Object.entries(tests)) { try { await fn(); console.log("ok  ", name); } catch (e) { bad++; console.log("FAIL", name + ": " + e.message); } }
process.exit(bad ? 1 : 0);

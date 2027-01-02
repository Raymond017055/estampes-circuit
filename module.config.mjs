// Builds CircuitJS1 as one JS file for this module, without its KiCad, SPICE and ZIP export: with them the panel is over the 1,500,000 bytes
// Estampes allows for a view file. By izbrad. Copy it into CircuitJS1's ts/ folder and run there: npx vite build --config module.config.mjs
import base from "./vite.config.ts";

const skip = ["KicadExporter", "SpiceExporter", "ZipWriter"];
const stub = `const no = () => { throw new Error("export is not included in this build"); };
export const exportKicadProject = no, exportSpiceNetlist = no, makeZip = no;`;
// The two commands are taken out of the File menu and the command palette as well.
const menuFiles = ["Menus.ts", "CommandPaletteRegistry.ts"], command = /^.*"exportas(?:kicad|spice)"\);\r?\n/gm;

// CircuitJS1 writes an element it cannot read to the console and its stop message on the canvas. These read-only additions to its JS API
// let the panel report both, so the assistant can correct the circuit.
const KEEP = (what) => `(this.app.unreadParts ??= []).push(${what}); `;
// CircuitJS1 marks only a lone end that lies on another element. Two ends that meet on the middle of a wire are not joined to that wire either,
// and it says nothing, so those places are added here.
const BAD_PLACES = `() => {
  const at = new Map(), wires = [], bad = new Set(that.app.badConnectionList.map((p) => p.x + ", " + p.y));
  for (const ce of that.app.elmList) {
    const posts = Array.from({ length: ce.getPostCount() }, (_, i) => ce.getPost(i));
    if (ce.getDumpType() === 119 && posts.length === 2) wires.push(posts);
    for (const p of posts) at.set(p.x + ", " + p.y, p);
  }
  for (const [key, p] of at) for (const [a, b] of wires) {
    const dx = b.x - a.x, dy = b.y - a.y, along = (p.x - a.x) * dx + (p.y - a.y) * dy;
    if ((p.x - a.x) * dy === (p.y - a.y) * dx && along > 0 && along < dx * dx + dy * dy) bad.add(key);
  }
  return [...bad];
}`;
const additions = {
  "JSInterface.ts": [["exportCircuit:  () => that.dumpCircuit(),", "$& getStopMessage: () => that.app.stopMessage, getUnreadParts: () => [...(that.app.unreadParts ?? [])], getBadConnections: " + BAD_PLACES + ","]],
  "CircuitLoader.ts": [
    ["this.app.elmList.length = 0;", "$& this.app.unreadParts = [];"],
    ['CirSim.console("unrecognized dump type: " + type);', KEEP("line") + "$&"],
    ['CirSim.console("exception while undumping " + ee);', KEEP("line") + "$&"],
  ],
  "CircuitXMLDeserializer.ts": [['console.log("unrecognized xml element: " + tagName);', KEEP('"<" + tagName + ">"') + "$&"]],
};

base.plugins = [{
  name: "report-problems",
  enforce: "pre",
  transform(code, id) {
    const list = additions[id.split("/").pop()];
    if (!list) return;
    for (const [at, to] of list) {
      if (code.split(at).length !== 2) this.error(id + ": expected once: " + at);
      code = code.replace(at, () => to.replace("$&", () => at));
    }
    return { code, map: null };
  },
}, {
  name: "skip-exporters",
  enforce: "pre",
  resolveId(id) { const n = id.split("/").pop(); if (skip.includes(n)) return "\0skip:" + n; },
  load(id) { if (id.startsWith("\0skip:")) return stub; },
  transform(code, id) {
    const name = id.split("/").pop();
    if (!menuFiles.includes(name)) return;
    if (code.match(command)?.length !== 2) this.error(name + ": expected one KiCad and one SPICE command");
    return { code: code.replace(command, ""), map: null };
  },
}, ...base.plugins];

const old = base.build.rolldownOptions ?? {};
const output = Array.isArray(old.output) ? old.output[0] : old.output;
base.build.rolldownOptions = { ...old, input: "circuitjs.html", output: { ...output, codeSplitting: false } };
export default base;

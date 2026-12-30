// Builds CircuitJS1 as one JS file for this module, without its KiCad, SPICE and ZIP export: with them the panel is over the 1,500,000 bytes
// Estampes allows for a view file. By izbrad. Copy it into CircuitJS1's ts/ folder and run there: npx vite build --config module.config.mjs
import base from "./vite.config.ts";

const skip = ["KicadExporter", "SpiceExporter", "ZipWriter"];
const stub = `const no = () => { throw new Error("export is not included in this build"); };
export const exportKicadProject = no, exportSpiceNetlist = no, makeZip = no;`;
// The two commands are taken out of the File menu and the command palette as well.
const menuFiles = ["Menus.ts", "CommandPaletteRegistry.ts"], command = /^.*"exportas(?:kicad|spice)"\);\r?\n/gm;

base.plugins = [{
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

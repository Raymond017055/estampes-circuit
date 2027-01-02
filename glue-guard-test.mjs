// Checks glue.js's `own` guard, its stale-voltage rule and its report rate without a host: a fake estampes channel and a fake CircuitJS1 API (test only).
// Usage: node glue-guard-test.mjs [path to glue.js, default ui-src/glue.js]
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = readFileSync(process.argv[2] ?? new URL("./ui-src/glue.js", import.meta.url), "utf8");

function setup() {
  let now = 1_000_000, tick = null;
  const timers = [];
  const handlers = {}, reports = [], imports = [];
  const sim = { text: "", running: true,
    exportCircuit() { return this.text; }, isRunning() { return this.running; }, getTime() { return 0.1; }, getElements() { return [{ getType: () => "LabeledNodeElm", getLabelName: () => "OUT", getVoltage: () => this.volts }]; }, volts: 5, error: false,
    setSimRunning(on) { if (on && this.error) return; this.running = on; },
    importCircuit(t) { imports.push(t); this.text = t; } };
  const estampes = { on(n, f) { handlers[n] = f; }, ready() {}, report(d) { reports.push(d); } };
  const window = {};
  const ctx = { window, estampes, document: { getElementById: () => null }, Date: class extends Date { static now() { return now; } },
    setInterval: (f) => { tick = f; }, setTimeout: (f, ms) => timers.push(f), Math, Number, String, isFinite };
  vm.runInNewContext(src, ctx);
  window.oncircuitjsloaded(sim);
  const flush = () => { while (timers.length) timers.shift()(); };
  const check = (advanceMs = 3000) => { now += advanceMs; tick(); };
  // What the simulator does in one display update (UIManager.updateCircuit): while running it analyzes an edited circuit and steps; stopped, it only draws.
  const frame = (edited = false, volts = sim.volts) => { if (sim.running) { if (edited) sim.onanalyze?.(sim); sim.volts = volts; sim.ontimestep?.(sim); } sim.onupdate?.(sim); };
  return { handlers, reports, imports, sim, flush, check, frame };
}
const rec = (text) => ({ title: "T", format: "circuitjs-xml", text, report: { basedOnRevision: 1, running: true, time: 0, nodes: [] } });

const results = [];
const test = (name, fn) => { try { fn(); results.push(["ok  ", name]); } catch (e) { results.push(["FAIL", name + ": " + e.message]); } };

test("own change carrying the frame's own report: not reloaded", () => {
  const h = setup();
  h.handlers.init({ revision: 1, data: rec("A") }); h.flush();
  h.sim.text = "B"; h.frame(true); h.check();                     // the person edits -> report B
  assert.equal(h.reports.at(-1).text, "B");
  h.handlers.changed({ revision: 2, own: true, data: rec("B") });
  assert.deepEqual(h.imports, ["A"]);              // only the initial load
});

test("own change carrying someone else's text (the #220 race): reloaded", () => {
  const h = setup();
  h.handlers.init({ revision: 1, data: rec("A") }); h.flush();
  h.sim.text = "B"; h.frame(true); h.check();                     // report B (refused as stale on the server)
  h.handlers.changed({ revision: 2, own: true, data: rec("ASSISTANT") }); h.flush();
  assert.deepEqual(h.imports, ["A", "ASSISTANT"]);
  h.check(31000);                                  // next report must carry the assistant's text and the new revision
  const last = h.reports.at(-1);
  assert.equal(last.text, "ASSISTANT"); assert.equal(last.report.basedOnRevision, 2);
});

test("two reports before the first is confirmed: the older own text is not reloaded", () => {
  const h = setup();
  h.handlers.init({ revision: 1, data: rec("A") }); h.flush();
  h.sim.text = "B"; h.frame(true); h.check();
  h.sim.text = "C"; h.frame(true); h.check();
  h.handlers.changed({ revision: 2, own: true, data: rec("B") });
  assert.deepEqual(h.imports, ["A"]);
  assert.equal(h.sim.text, "C");                   // the newer edit stays in the simulator
});

test("outside change (own false): reloaded, as before", () => {
  const h = setup();
  h.handlers.init({ revision: 1, data: rec("A") }); h.flush();
  h.handlers.changed({ revision: 2, own: false, data: rec("X") });
  assert.deepEqual(h.imports, ["A", "X"]);
});

test("own change before the frame ever reported: handled as outside", () => {
  const h = setup();
  h.handlers.init({ revision: 1, data: rec("A") }); h.flush();
  h.handlers.changed({ revision: 2, own: true, data: rec("X") });
  assert.deepEqual(h.imports, ["A", "X"]);
});

const started = () => { const h = setup(); h.handlers.init({ revision: 1, data: rec("10k") }); h.frame(true, 5); h.flush(); return h; };
const volts = (h) => Array.from(h.reports.at(-1).report.nodes, (n) => n.volts); // copied: the array comes from the vm context

test("running: voltages are reported, also after an edit", () => {
  const h = started();
  h.check(31000); assert.deepEqual(volts(h), [5]);
  h.sim.text = "30k"; h.frame(true, 7.5); h.check();
  assert.equal(h.reports.at(-1).text, "30k"); assert.deepEqual(volts(h), [7.5]);
});

test("stopped without an edit: the voltages stay in the report", () => {
  const h = started();
  h.sim.running = false; h.frame(); h.check();
  assert.equal(h.reports.at(-1).report.running, false); assert.deepEqual(volts(h), [5]);
});

test("edited while stopped: the new circuit is stored without the old voltages, which return after RUN", () => {
  const h = started();
  h.sim.running = false; h.frame(); h.check();
  h.sim.text = "30k"; h.frame(); h.check();
  assert.equal(h.reports.at(-1).text, "30k"); assert.deepEqual(volts(h), []);
  h.sim.running = true; h.frame(true, 7.5); h.check();
  assert.deepEqual(volts(h), [7.5]);
});

test("edited while stopped and changed back: the voltages fit again", () => {
  const h = started();
  h.sim.running = false; h.frame(); h.check();
  h.sim.text = "30k"; h.frame(); h.check(); assert.deepEqual(volts(h), []);
  h.sim.text = "10k"; h.frame(); h.check(); assert.deepEqual(volts(h), [5]);
});

test("RUN seen before the first step: no voltages, then a prompt report with them", () => {
  const h = started();
  h.sim.running = false; h.frame(); h.check();
  h.sim.text = "30k"; h.frame(); h.check();
  h.sim.running = true; h.sim.onanalyze?.(h.sim); h.check(); assert.deepEqual(volts(h), []);
  const n = h.reports.length;
  h.frame(false, 7.5); h.check();
  assert.equal(h.reports.length, n + 1); assert.deepEqual(volts(h), [7.5]);
});

test("stopped and edited: nothing is reported again while nothing changes", () => {
  const h = started();
  h.sim.running = false; h.frame(); h.check();
  h.sim.text = "30k"; h.frame(); h.check();
  const n = h.reports.length;
  for (let i = 0; i < 20; i++) { h.frame(); h.check(); }
  assert.equal(h.reports.length, n);
});

// A running circuit with a capacitor: its state is in the export, so the text differs at every check.
const drift = (h, checks) => { for (let i = 0; i < checks; i++) { h.sim.text = h.sim.text.split("#")[0] + "#" + h.sim.volts; h.frame(false, h.sim.volts + 0.01); h.check(); } };

test("running with changing simulation state: one report per 30 s, not one per check", () => {
  const h = started(); h.reports.length = 0;
  drift(h, 30); // 90 s
  assert.equal(h.reports.length, 3);
  assert.equal(h.reports.at(-1).report.nodes.length, 1);
});

test("running with changing simulation state: an edit is still reported at the next check", () => {
  const h = started(); drift(h, 2); h.reports.length = 0;
  h.sim.text = "30k#x"; h.frame(true, 7.5); h.check();
  assert.equal(h.reports.length, 1); assert.equal(h.reports[0].text, "30k#x"); assert.deepEqual(volts(h), [7.5]);
  drift(h, 5); assert.equal(h.reports.length, 1);
});

test("running with changing simulation state: Stop is reported at the next check, with voltages", () => {
  const h = started(); drift(h, 2); h.reports.length = 0;
  h.sim.running = false; h.frame(); h.check();
  assert.equal(h.reports.length, 1); assert.equal(h.reports[0].report.running, false); assert.equal(volts(h).length, 1);
});

test("a change that needs no analysis while running: stored with the next 30 s report", () => {
  const h = started(); h.reports.length = 0;
  h.sim.text = "10k option"; h.frame(); h.check(); assert.equal(h.reports.length, 0);
  h.frame(); h.check(28000); assert.equal(h.reports.at(-1).text, "10k option");
});

test("an edit made while running that cannot be solved: stored without voltages, and they return once it runs", () => {
  const h = started(); h.check(31000); h.reports.length = 0;
  h.sim.text = "loop"; h.sim.error = true; h.sim.running = false; h.frame(); h.check(); // it stops by itself, without an analysis
  assert.equal(h.reports.at(-1).text, "loop"); assert.equal(h.reports.at(-1).report.running, false); assert.deepEqual(volts(h), []);
  const n = h.reports.length;
  for (let i = 0; i < 5; i++) { h.frame(); h.check(); }
  assert.equal(h.reports.length, n); assert.equal(h.sim.running, false);
  h.sim.text = "fixed"; h.sim.error = false; h.frame(); h.check(); assert.deepEqual(volts(h), []);
  h.sim.running = true; h.frame(true, 6); h.check(); assert.deepEqual(volts(h), [6]);
});

test("Stop by the person: the simulator stays stopped", () => {
  const h = started();
  h.sim.running = false; h.frame(); assert.equal(h.sim.running, false);
  h.check(); h.frame(); assert.equal(h.sim.running, false); assert.deepEqual(volts(h), [5]);
});

// `stop`: what happened to the simulator between loading and the baseline half a second later.
const loadedAnd = (stop, report) => { const h = setup(); const d = rec("A"); if (!report) delete d.report; h.handlers.init({ revision: 1, data: d }); h.frame(true, 5); stop(h.sim); h.sim.onupdate?.(h.sim); h.flush(); for (let i = 0; i < 5; i++) { h.frame(); h.check(); } return h; };

test("an error right after loading: reported once, without voltages", () => {
  const h = loadedAnd((sim) => { sim.error = true; sim.running = false; }, false);
  assert.equal(h.reports.length, 1); assert.equal(h.reports[0].text, "A"); assert.equal(h.reports[0].report.running, false); assert.deepEqual(volts(h), []);
});

test("an error right after loading a circuit that already has a report: nothing is stored again", () => {
  assert.equal(loadedAnd((sim) => { sim.error = true; sim.running = false; }, true).reports.length, 0);
});

test("loaded while the person has it stopped: loading alone is still not reported, and it stays stopped", () => {
  const h = loadedAnd((sim) => { sim.running = false; }, false);
  assert.equal(h.reports.length, 0); assert.equal(h.sim.running, false);
});

const without = (text) => { const d = rec(text); delete d.report; return d; };
const newCircuit = () => { const h = setup(); h.handlers.init({ revision: 1, data: without("A") }); h.frame(true, 5); h.flush(); return h; };

test("a new circuit: first report with voltages after about 5 s, then every 30 s", () => {
  const h = newCircuit();
  h.check(); assert.equal(h.reports.length, 0);
  h.check(); assert.equal(h.reports.length, 1); assert.deepEqual(volts(h), [5]);
  h.handlers.changed({ revision: 2, own: true, data: h.reports[0] });
  drift(h, 9); assert.equal(h.reports.length, 1);
  drift(h, 1); assert.equal(h.reports.length, 2);
});

test("a circuit that already has a report: opening it does not store a report early", () => {
  const h = started();
  drift(h, 9); assert.equal(h.reports.length, 0);
  drift(h, 1); assert.equal(h.reports.length, 1);
});

test("a new circuit that has not been calculated after 5 s: the first report waits for the voltages", () => {
  const h = setup(); h.handlers.init({ revision: 1, data: without("A") }); h.flush();
  h.check(); h.check(); h.check(); assert.equal(h.reports.length, 0);
  h.frame(true, 5); h.check(); assert.equal(h.reports.length, 1); assert.deepEqual(volts(h), [5]);
});

test("the assistant replaces the circuit (which clears the report): the new one is reported early too", () => {
  const h = started(); h.reports.length = 0;
  h.handlers.changed({ revision: 2, own: false, data: without("B") }); h.frame(true, 7); h.flush();
  h.check(); h.check(); assert.equal(h.reports.length, 1); assert.equal(h.reports[0].text, "B"); assert.equal(h.reports[0].report.basedOnRevision, 2); assert.deepEqual(volts(h), [7]);
});

// A circuit in the older text format: the export is another text, and an element the simulator cannot read is missing from it.
const oldFormat = () => { const h = setup(), text = "$ 1\nr 1\nled 2"; h.sim.importCircuit = (t) => { h.imports.push(t); h.sim.text = t.startsWith("$") ? '<cir f="1">\n  <r x="1"/>\n  <c x="2" vd="0"/>\n</cir>' : t; };
  h.handlers.init({ revision: 1, data: { title: "T", format: "circuitjs-text", text } }); h.frame(true, 5); h.flush(); return { h, text }; };
const charge = (h, v) => { h.sim.text = h.sim.text.replace(/vd="[^"]*"/, `vd="${v}"`); h.frame(); };

test("not edited: every report carries the stored text, also with changing state and at Stop", () => {
  const { h, text } = oldFormat();
  charge(h, 1); h.check(6000); charge(h, 2); h.check(31000); h.sim.running = false; h.frame(); h.check();
  assert.equal(h.reports.length, 3);
  for (const r of h.reports) { assert.equal(r.text, text); assert.equal(r.format, "circuitjs-text"); assert.equal(r.report.nodes.length, 1); }
});

test("not edited: Reset (which analyzes again) still keeps the stored text", () => {
  const { h, text } = oldFormat();
  charge(h, 1); h.frame(true); h.check(); assert.equal(h.reports.at(-1).text, text);
});

test("edited while running: the export is stored, from then on", () => {
  const { h } = oldFormat();
  h.check(6000); h.handlers.changed({ revision: 2, own: true, data: h.reports[0] });
  h.sim.text = h.sim.text.replace('x="1"', 'x="9"'); h.frame(true); h.check();
  assert.equal(h.reports.at(-1).text, h.sim.text); assert.equal(h.reports.at(-1).format, "circuitjs-xml");
  charge(h, 3); h.check(31000); assert.equal(h.reports.at(-1).text, h.sim.text);
});

test("edited while stopped, and an option changed while running: the export is stored", () => {
  const a = oldFormat().h; a.sim.running = false; a.frame(); a.check(); a.sim.text = a.sim.text.replace('x="1"', 'x="9"'); a.frame(); a.check();
  assert.equal(a.reports.at(-1).text, a.sim.text);
  const b = oldFormat().h; b.sim.text = b.sim.text.replace('f="1"', 'f="3"'); b.frame(); b.check(31000); assert.equal(b.reports.at(-1).text, b.sim.text);
});

test("an unknown state or value that changes counts as an edit", () => {
  const { h } = oldFormat(); h.sim.text = h.sim.text.replace('<c x="2"', '<c x="2" iv="1"'); h.frame(); h.check(31000);
  assert.equal(h.reports.at(-1).text, h.sim.text);
});

test("the assistant's new circuit is the stored text again after an edit", () => {
  const { h, text } = oldFormat();
  h.sim.text = h.sim.text.replace('x="1"', 'x="9"'); h.frame(true); h.check();
  h.handlers.changed({ revision: 3, own: false, data: { title: "T", format: "circuitjs-text", text: text + "\nr 3" } }); h.frame(true); h.flush(); h.check(6000);
  assert.equal(h.reports.at(-1).text, text + "\nr 3");
});

test("only a report stored by another window: not reloaded; the same text without a report: reloaded", () => {
  const { h, text } = oldFormat(), d = { title: "T", format: "circuitjs-text", text };
  h.handlers.changed({ revision: 2, own: false, data: { ...d, report: { basedOnRevision: 1, running: true, time: 1, nodes: [] } } }); assert.equal(h.imports.length, 1);
  h.handlers.changed({ revision: 3, own: false, data: d }); assert.equal(h.imports.length, 2);
});

test("a circuit an importCircuit promise refuses: said in the panel, no unhandled rejection", () => {
  const h = setup(); let refused = null; h.sim.importCircuit = () => ({ then(ok, bad) { refused = bad; } });
  h.handlers.init({ revision: 1, data: without("A") }); assert.equal(typeof refused, "function"); refused(new Error("x"));
  h.frame(true, 5); h.flush(); h.check(6000); h.check(31000); assert.equal(h.reports.length, 0); // no voltages of another circuit
  h.sim.text = "drawn"; h.frame(true); h.check(); assert.equal(h.reports.at(-1).text, "drawn");
});

// The three calls module.config.mjs adds to CircuitJS1. `halt` stops as the simulator does on an error: it then refuses to run until it has drawn another circuit.
const withProblems = (data, parts = [], bad = 0) => { const h = setup(); let message = null;
  Object.assign(h.sim, { getStopMessage: () => message, getUnreadParts: () => parts, getBadConnections: () => Array.from({ length: bad }, (_, i) => i + ", 9"), setSimRunning(on) { if (on && message) return; this.running = on; } });
  h.halt = (text) => { message = text; h.sim.running = false; h.sim.onupdate(h.sim); }; h.drawn = () => { message = null; h.sim.onupdate(h.sim); };
  h.handlers.init({ revision: 1, data }); h.frame(true, 5); h.flush(); return h; };
const text = (lines) => ({ title: "T", format: "circuitjs-text", text: lines });
const last = (h) => JSON.parse(JSON.stringify(h.reports.at(-1).report));

test("a sound circuit: the report has none of the problem fields", () => {
  const h = withProblems(text("$ 1\nv 0 0 0 9 0 0 40 5 0 0 0.5\nt 1 1 2 1 0 -1 0 0 100 default")); h.check(6000);
  assert.deepEqual(Object.keys(last(h)), ["basedOnRevision", "running", "time", "nodes", "asOf"]);
});

test("lines left out, a source and a transistor with an unknown type, and bad connections are reported", () => {
  const v = "v 0 0 0 9 0 60 12 0 0 0.5", q = "t 1 1 2 1 0 0 0 0 100 default";
  const h = withProblems(text(["$ 1", v, q, "10 1 1 2 2 0"].join("\r\n")), ["10 1 1 2 2 0"], 3); h.check(6000);
  assert.deepEqual(last(h).problemLines, ["10 1 1 2 2 0", v, q]); assert.equal(last(h).badConnections, 3); assert.deepEqual(last(h).badConnectionsAt, ["0, 9", "1, 9", "2, 9"]);
});

test("the problem fields stay inside the model's limits", () => {
  const h = withProblems(text("x"), Array.from({ length: 30 }, (_, i) => i + "y".repeat(500)), 99999); h.check(6000);
  assert.equal(last(h).problemLines.length, 8); assert.equal(last(h).problemLines[0].length, 120); assert.equal(last(h).badConnections, 1000); assert.equal(last(h).badConnectionsAt.length, 8);
});

test("after the person's edit the left-out lines are gone from the stored text, and from the report", () => {
  const h = withProblems(text("10 1"), ["10 1"]); h.sim.text = "<cir/>"; h.frame(true); h.check(); assert.equal(last(h).problemLines, undefined);
});

test("an error: the report says why it stopped, and Stop by the person gives no reason", () => {
  const h = withProblems(text("A")); h.halt("max current exceeded"); h.check(); assert.equal(last(h).stopReason, "max current exceeded"); assert.deepEqual(last(h).nodes, []);
  const p = withProblems(text("A")); p.sim.running = false; p.frame(); p.check(); assert.equal(last(p).running, false); assert.equal(last(p).stopReason, undefined);
});

test("stopped by an error, then the assistant saves another circuit: it runs and is reported", () => {
  const h = withProblems(text("A")); h.halt("x"); h.check(); h.reports.length = 0;
  h.handlers.changed({ revision: 3, own: false, data: text("B") }); h.flush(); assert.equal(h.sim.running, false); // not drawn yet: refused
  h.drawn(); h.check(); assert.equal(h.sim.running, true); h.frame(true, 7); h.check(6000); assert.deepEqual(volts(h), [7]); assert.equal(last(h).basedOnRevision, 3);
});

test("the next circuit fails as well: stopped once more, not restarted over and over", () => {
  const h = withProblems(text("A")); h.halt("x"); h.handlers.changed({ revision: 3, own: false, data: text("B") }); h.drawn(); h.flush(); assert.equal(h.sim.running, true);
  h.halt("y"); let starts = 0; const run = h.sim.setSimRunning; h.sim.setSimRunning = function (on) { run.call(this, on); if (on && this.running) starts++; };
  for (let i = 0; i < 5; i++) h.check(); assert.equal(starts, 0); assert.equal(last(h).stopReason, "y");
});

test("stopped by the person, then another circuit: it stays stopped", () => {
  const h = withProblems(text("A")); h.sim.running = false; h.frame(); h.check();
  h.handlers.changed({ revision: 3, own: false, data: text("B") }); h.drawn(); h.flush(); h.check(); assert.equal(h.sim.running, false);
});

test("lines read differently than written: a current source without exactly one value, and a + sign outside the first line", () => {
  const bad = ["i 0 0 0 9 0 0 40 0.005 0 0 0.5", "i 0 0 0 9 0", "i 0 0 0 9 0 0", "207 1 1 2 1 4 IN+", "r 0 0 9 0 0 1e+3", "v 0 0 0 9 0 2 HZ 5 0 0 0.5", "r 0 0 9 0 0 1k", "c 0 0 9 0 0 10uF 0 0"];
  const h = withProblems(text(["$ 1 1e+0", "i 0 0 0 9 0 0.005", "207 1 1 2 1 4 IN", "r 0 0 9 0 0 1e-3", "162 1 1 2 2 2 default-led 1 0 0 0.01", ...bad].join("\n"))); h.check(6000);
  assert.deepEqual(last(h).problemLines, bad);
});

test("XML keeps a + sign: not reported", () => {
  const h = withProblems({ ...text("x"), format: "circuitjs-xml", text: '<cir><ln x="1 1 2 1" te="IN+"/></cir>' }); h.check(6000); assert.equal(last(h).problemLines, undefined);
});

test("every report says when it was made, and only a running one says it is renewed", () => {
  const h = withProblems(text("A")); h.check(6000); const a = last(h).asOf; h.check(31000); const b = last(h).asOf;
  assert.match(a, /^1970-01-01T00:16:\d\dZ, last report, not live; an open panel/); assert.notEqual(a, b); assert.ok(a.length <= 120);
  h.sim.running = false; h.frame(); h.check(); assert.match(last(h).asOf, /^1970-01-01T00:17:\d\dZ, last report, not live$/);
});

// One time step per value, 1 ms apart, starting after `from` seconds.
const steps = (h, values, from = 0) => values.forEach((v, i) => { h.sim.getTime = () => from + (i + 1) / 1000; h.frame(false, v); });
const node = (h) => ({ ...last(h).nodes[0] });
const sine = (n, peak) => Array.from({ length: n }, (_, i) => peak * Math.sin(i / 3));
const begun = () => { const h = setup(); h.handlers.init({ revision: 1, data: text("A") }); h.flush(); return h; };

test("lowest and highest voltage: the start counts for min and max, not for recentMin and recentMax", () => {
  const h = begun(); steps(h, [0, 11.6, 8, ...Array(997).fill(10)]); h.check(6000);
  assert.deepEqual(node(h), { name: "OUT", volts: 10, min: 0, max: 11.6, recentMin: 10, recentMax: 10 });
});

test("the recent range covers the last half to three quarters of the steps, whatever their number", () => {
  for (let n = 129; n < 1200; n += 1) {
    const h = begun(); steps(h, Array.from({ length: n }, (_, i) => i)); h.check(6000); const r = node(h), part = (n - r.recentMin) / n;
    assert.ok(part >= 0.5 && part <= 0.76, n + ": " + part); assert.equal(r.recentMax, n - 1); assert.equal(r.min, 0);
  }
});

test("too few steps to leave out the start: no recent range", () => {
  const h = begun(); steps(h, sine(100, 5)); h.check(6000); assert.deepEqual(Object.keys(node(h)), ["name", "volts", "min", "max"]);
});

test("an edit, a reset and another circuit each start the ranges over", () => {
  const h = begun(); steps(h, sine(500, 50));
  h.sim.text = "B"; h.frame(true, 1); steps(h, sine(500, 2), 1); h.check(); assert.ok(node(h).max <= 2 && node(h).min >= -2);
  steps(h, sine(500, 40), 2); steps(h, sine(500, 3)); h.check(31000); assert.ok(node(h).max <= 3 && node(h).recentMax <= 3); // the time went back
  steps(h, sine(500, 40), 1); h.handlers.changed({ revision: 9, own: false, data: text("C") }); h.flush(); h.frame(true, 1); steps(h, sine(500, 4)); h.check(6000);
  assert.ok(node(h).max <= 4 && node(h).max > 3.9);
});

test("stopped by the person: the ranges stay; edited while stopped: no voltages and no ranges of the old circuit", () => {
  const h = begun(); steps(h, sine(500, 5)); h.sim.running = false; h.frame(); h.check(); assert.ok(node(h).max > 4.9);
  h.sim.text = "B"; h.frame(); h.check(); assert.deepEqual(last(h).nodes, []);
});

test("values that are not finite or out of the model's limits", () => {
  const h = begun(); steps(h, [1, NaN, 1e9, Infinity, -1e9, 2]); h.check(6000); assert.deepEqual(node(h), { name: "OUT", volts: 2, min: -1000000, max: 1000000 });
});

test("a failure while tracking does not stop the simulation or the report", () => {
  const h = begun(); steps(h, [1, 2]); h.sim.getTime = () => { throw new Error("x"); }; h.frame(false, 3); h.check(6000); assert.deepEqual(node(h), { name: "OUT", volts: 3 });
});

for (const [s, n] of results) console.log(s, n);
process.exit(results.some(([s]) => s === "FAIL") ? 1 : 0);

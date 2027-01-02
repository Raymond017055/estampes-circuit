// Glue between CircuitJS1 and Estampes (estampes.ui/1, window.estampes, provided by the host).
// Runs inside the sandboxed frame before CircuitJS1 starts. It only uses the documented channel:
//   init / changed  -> load the stored circuit into the simulator
//   report          -> keep the circuit (when the person edited it) and a small simulator report
// Nothing here reaches the network or the widget; the frame's CSP would block it anyway.
(function () {
  "use strict";
  var MAX_TEXT = 20000;        // the model's limit for `text`
  var MAX_NODES = 16;          // the model's limit for `report.nodes`
  var MAX_LINES = 8;           // the model's limits for `report.problemLines`
  var MAX_LINE = 120;
  var CHECK_MS = 3000;         // how often the frame looks for an edit
  var RUNNING_REPORT_MS = 30000; // while running and unedited, refresh the report at most this often
  var FIRST_REPORT_MS = 5000;  // a circuit without a report gets its first one after this long, because an assistant is likely waiting for it

  var sim = null;              // the CircuitJS1 API, once it has started
  var hasInit = false;
  var revision = null;         // revision of the stored instance the frame last heard about
  var record = null;           // the stored value the frame last heard about
  var lastKey = null;          // export + running at the last load or report
  var lastRunning = null;      // whether it ran at the last load or report
  var lastReportAt = 0;
  var firstReport = false;     // the loaded circuit has no report yet
  var loading = false;
  // Until the person changes the circuit, reports carry the stored text itself and not the simulator's export of it: the export
  // leaves out every element the simulator could not read, and the assistant would lose the line it has to correct.
  var loadedText = null;       // the stored text the simulator was loaded with
  var baseline = null;         // withoutState() of the export right after that load
  var changedHere = false;     // the circuit was changed in this frame since that load
  var reported = [];           // texts of the last few reports, newest last (see the `own` check in "changed")
  var REPORTED_KEEP = 4;
  // Node voltages are only those of the circuit the simulator last calculated. After an edit while it is stopped it still holds
  // the old ones (#220), so they are left out of the report until it has calculated the new circuit.
  var stepped = false;         // a time step has finished since the circuit was last analyzed
  var solvedText = null;       // while stopped: the export the held voltages belong to; null while running
  var voltagesLeftOut = false; // the last report had no voltages for that reason
  // The export also holds simulation state (a capacitor's voltage, a gate's output), so while running its text changes without an
  // edit. CircuitJS1 analyzes the circuit again after an edit and not for such a change, which tells the two apart.
  var analyzed = false;        // analyzed since the last load or report

  // Lowest and highest voltage of each labelled node since the circuit was loaded, changed or reset, one sample per time step.
  // `cur` starts over each time the number of steps has doubled and `prev` keeps the part before it, so the two together leave out
  // the start: they cover between the last half and the last three quarters of that time.
  var range = null;            // { time, steps, turn, nodes: [{ name, el, all, cur, prev }] }
  var RANGE_FIRST = 64;        // steps before `cur` starts over for the first time

  // After an error CircuitJS1 stays stopped, also when another circuit is loaded: without a restart the corrected circuit would never run.
  var errorStop = false;       // stopped by an error, not by the person
  var resume = false;          // start the circuit just loaded, because an error had stopped the one before

  function note(text, kind) {
    var el = document.getElementById("est-note");
    if (!el) return;
    el.textContent = text || "";
    el.setAttribute("data-kind", kind || "");
    el.style.display = text ? "block" : "none";
  }

  function keyOf() {
    return sim.exportCircuit() + "|" + (sim.isRunning() ? "1" : "0");
  }

  // What the simulation itself changes in an export (CircuitXMLSerializer's dumpXmlState): capacitor, inductor, transformer, transistor,
  // MOSFET, JFET, op-amp and gate state, by XML element name. Anything else that differs counts as a change by the person. State of other
  // elements (chips, relays, scopes) is not listed, so once it changes such a circuit is stored as the simulator holds it, as after an edit.
  var STATE = { c: /^vd$/, pc: /^vd$/, l: /^i$/, T: /^c[01]$/, t: /^vB[EC]$/, f: /^v[GSD]$/, j: /^v[GSD]$/, a: /^vd$/,
    And: /^o$/, Nand: /^o$/, Or: /^o$/, Nor: /^o$/, Xor: /^o$/, Xnor: /^o$/ };
  function withoutState(text) {
    return text.replace(/<([A-Za-z0-9]+)((?: [^\s=<>]+="[^"]*")+)/g, function (all, tag, attrs) {
      var state = Object.prototype.hasOwnProperty.call(STATE, tag) ? STATE[tag] : null;
      return state ? "<" + tag + attrs.replace(/ ([^\s=]+)="[^"]*"/g, function (one, name) { return state.test(name) ? "" : one; }) : all;
    });
  }

  function load(data) {
    if (!sim) return; // loaded once the simulator starts
    if (!data || typeof data.text !== "string") {
      note("No circuit is bound to this view yet. Ask the assistant to create one (create_circuit), then reload the view.", "error");
      return;
    }
    loading = true;
    resume = !sim.isRunning() && (errorStop || !!stopMessage());
    errorStop = false;
    firstReport = !data.report;
    loadedText = data.text;
    baseline = null;
    changedHere = false;
    // The simulator then holds another circuit: its voltages are not reported for the stored one, and only an edit is stored.
    var failed = function (e) {
      loadedText = null;
      try { baseline = withoutState(sim.exportCircuit()); } catch (x) { /* counts as edited */ }
      note("Could not load the stored circuit: " + (e && e.message ? e.message : e), "error");
    };
    note("");
    try {
      var done = sim.importCircuit(data.text, false); // a promise since CircuitJS1 5.1
      if (done && typeof done.then === "function") done.then(null, failed);
    } catch (e) {
      loading = false;
      failed(e);
      return;
    }
    // What the simulator holds right after loading is the baseline, so loading alone is not reported as an edit
    // (an old-format circuit comes back from exportCircuit as XML).
    setTimeout(function () {
      loading = false;
      restart();
      try { lastKey = keyOf(); baseline = withoutState(sim.exportCircuit()); } catch (e) { lastKey = null; }
      lastRunning = !!sim.isRunning();
      // An error may stop the simulator before this baseline is taken (a reversed polarized capacitor does). It would then look
      // unchanged for good, and a circuit without a report would never get one.
      if (!lastRunning && !(record && record.report) && stoppedOnError()) lastKey = null;
      analyzed = false;
      lastReportAt = Date.now();
    }, 500);
  }

  // The three calls below are added to CircuitJS1 by module.config.mjs; a build without them reports nothing here.
  function stopMessage() {
    try { return sim.getStopMessage ? sim.getStopMessage() : null; } catch (e) { return null; }
  }

  // CircuitJS1 clears the message when it draws the new circuit, and runs only after that; tried again at every check until then.
  function restart() {
    if (!resume) return;
    sim.setSimRunning(true);
    if (sim.isRunning()) resume = false;
  }

  // Lines of the stored text the simulator left out, and lines it reads differently than written: a source's waveform it does not know
  // (it then gives 0 V), a transistor's type, a current source without exactly one value (it takes the first, and 0 as 10 mA), and a
  // + sign, which separates words in this format ("IN+" becomes "IN"). The first line has no names and is left alone. After an edit the stored text is the simulator's own export, which has none.
  function problemLines() {
    var out = [];
    if (changedHere) return out;
    try { out = Array.from(sim.getUnreadParts ? sim.getUnreadParts() : []); } catch (e) { out = []; }
    if (record.format === "circuitjs-text" && loadedText) {
      loadedText.split(/\r?\n|\r/).forEach(function (line) {
        var p = line.trim().split(/[ +\t]+/);
        // These elements have only numbers after the first word; a word there (a unit, or "HZ" copied from a description) silently gives a default value.
        var word = /^[vRrcliw]$/.test(p[0]) && p.slice(1).some(function (x) { return !isFinite(Number(x)); });
        if (word || ((p[0] === "v" || p[0] === "R") && !/^[0-7]$/.test(p[6])) || (p[0] === "t" && !/^-?1$/.test(p[6])) ||
            (p[0] === "i" && (p.length !== 7 || !Number(p[6]))) || (p[0] !== "$" && line.trim().indexOf("+") !== -1)) {
          if (out.indexOf(line) === -1) out.push(line);
        }
      });
    }
    return out.slice(0, MAX_LINES).map(function (line) { return String(line).slice(0, MAX_LINE); }).filter(Boolean);
  }

  // The stored report stays as it is when the panel is closed. An assistant took "running: true" in it for the present, so it says itself how old it is.
  function asOf(running) {
    return new Date(Date.now()).toISOString().slice(0, 19) + "Z, last report, not live" + (running ? "; an open panel renews it every 30 s, a closed one never" : "");
  }

  function reportOf(running, time, current) {
    var out = { basedOnRevision: revision, running: running, time: time, nodes: current ? nodes() : [], asOf: asOf(running) };
    var message = running ? null : stopMessage(), lines = problemLines(), bad = [];
    try { bad = Array.from(sim.getBadConnections ? sim.getBadConnections() : []); } catch (e) { bad = []; }
    if (message) out.stopReason = String(message).slice(0, MAX_LINE);
    if (lines.length) out.problemLines = lines;
    if (bad.length) {
      out.badConnections = Math.min(bad.length, 1000);
      out.badConnectionsAt = bad.slice(0, MAX_LINES).map(function (place) { return String(place).slice(0, 24); });
    }
    return out;
  }

  function round(v) { return Math.round(v * 10000) / 10000; }

  function volts(v) { return Math.max(-1000000, Math.min(1000000, round(v))); }

  // The labelled nodes, each name once.
  function labelled() {
    var out = [], seen = Object.create(null), els = [];
    try { els = sim.getElements() || []; } catch (e) { return out; }
    for (var i = 0; i < els.length && out.length < MAX_NODES; i++) {
      var el = els[i];
      try {
        if (el.getType() !== "LabeledNodeElm") continue;
        var name = String(el.getLabelName() || "").slice(0, 24), v = el.getVoltage(0);
        if (!name || seen[name] || typeof v !== "number" || !isFinite(v)) continue;
        seen[name] = true;
        out.push({ name: name, el: el, v: v });
      } catch (e) { /* an element without those methods is skipped */ }
    }
    return out;
  }

  function nodes() {
    return labelled().map(function (n) {
      var out = { name: n.name, volts: volts(n.v) };
      var r = range && range.nodes.filter(function (x) { return x.name === n.name; })[0];
      if (!r || r.all.min > r.all.max) return out;
      out.min = volts(r.all.min);
      out.max = volts(r.all.max);
      if (range.turn > 2 * RANGE_FIRST) { // `prev` no longer holds the start
        out.recentMin = volts(Math.min(r.prev.min, r.cur.min));
        out.recentMax = volts(Math.max(r.prev.max, r.cur.max));
      }
      return out;
    });
  }

  function none() { return { min: Infinity, max: -Infinity }; }

  function widen(part, v) {
    if (v < part.min) part.min = v;
    if (v > part.max) part.max = v;
  }

  function track() {
    var time = sim.getTime();
    if (!range || time < range.time) { // the time goes back at Reset
      range = { time: time, steps: 0, turn: RANGE_FIRST, nodes: labelled().map(function (n) {
        return { name: n.name, el: n.el, all: none(), cur: none(), prev: none() };
      }) };
    }
    range.time = time;
    var turn = range.steps === range.turn;
    if (turn) range.turn *= 2;
    range.steps++;
    for (var i = 0; i < range.nodes.length; i++) {
      var n = range.nodes[i], v = n.el.getVoltage(0);
      if (turn) { n.prev = n.cur; n.cur = none(); }
      if (typeof v !== "number" || !isFinite(v)) continue;
      widen(n.all, v);
      widen(n.cur, v);
    }
  }

  // CircuitJS1 stops by itself on an error, for example a circuit it cannot solve, and then refuses to run. The voltages it
  // holds then may be those of the circuit before the edit. Called while stopped; leaves the simulator stopped.
  function stoppedOnError() {
    sim.setSimRunning(true);
    if (!sim.isRunning()) return true;
    sim.setSimRunning(false);
    return false;
  }

  // CircuitJS1 hooks (documented in its js-interface.html). It analyzes a circuit only while running, so an edit made
  // while stopped calls none of these except onupdate.
  function watchSteps() {
    sim.onanalyze = function () { stepped = false; analyzed = true; range = null; };
    sim.ontimestep = function () {
      stepped = true;
      solvedText = null;
      try { track(); } catch (e) { range = null; } // never stop the simulation for this
    };
    sim.onupdate = function () {
      if (sim.isRunning()) errorStop = false;
      else if (stopMessage()) errorStop = true;
      if (!stepped || solvedText !== null || sim.isRunning()) return;
      if (stoppedOnError()) { stepped = false; return; }
      try { solvedText = sim.exportCircuit(); } catch (e) { /* tried again at the next update */ }
    };
  }

  function voltagesCurrent(text, running) {
    return running ? stepped : solvedText !== null && solvedText === text;
  }

  function check() {
    if (!sim || !hasInit || !record || loading || revision === null) return;
    restart();
    var text, running, key;
    try { text = sim.exportCircuit(); running = !!sim.isRunning(); } catch (e) { return; }
    key = text + "|" + (running ? "1" : "0");
    var now = Date.now();
    // A change that needs no analysis (a display option) made while running is stored with the next 30 s report, or at Stop.
    var edited = key !== lastKey && (!running || analyzed || running !== lastRunning);
    var current = voltagesCurrent(text, running);
    var refresh = (running && now - lastReportAt >= (firstReport && current ? FIRST_REPORT_MS : RUNNING_REPORT_MS)) || (voltagesLeftOut && current);
    if (!edited && !refresh) return;
    if (baseline === null || withoutState(text) !== baseline) changedHere = true;
    if (!changedHere && loadedText === null) return;
    var kept = changedHere ? text : loadedText;
    if (kept.length > MAX_TEXT) {
      note("This circuit is " + text.length + " characters; Estampes keeps at most " + MAX_TEXT + ", so this change is not saved.", "error");
      lastKey = key;
      lastRunning = running;
      analyzed = false;
      return;
    }
    var time = 0;
    try { time = Math.max(0, Math.min(1000000, Number(sim.getTime()) || 0)); } catch (e) { time = 0; }
    estampes.report({
      title: record.title,
      format: changedHere ? "circuitjs-xml" : record.format,
      text: kept,
      report: reportOf(running, time, current)
    });
    voltagesLeftOut = !current;
    firstReport = false;
    if (reported[reported.length - 1] !== kept) {
      reported.push(kept);
      if (reported.length > REPORTED_KEEP) reported.shift();
    }
    lastKey = key;
    lastRunning = running;
    analyzed = false;
    lastReportAt = now;
  }

  estampes.on("init", function (m) {
    hasInit = true;
    revision = m.revision;
    record = m.data;
    load(record);
  });

  estampes.on("changed", function (m) {
    revision = m.revision;
    record = m.data;
    // This frame's own report: the simulator already holds it. A second line of defence besides the host's own
    // check (#220, fixed in Estampes #303): `own` is trusted only when the stored text is one this frame reported
    // recently; any other text is handled as an outside change, so the frame never keeps an old circuit while
    // believing it is current (its next report would overwrite the outside change).
    if (m.own && record && reported.indexOf(record.text) !== -1) return;
    // Changed elsewhere (the assistant saved a new circuit): load it unless the simulator already shows the same text.
    if (!sim) return;
    // Only a report was stored elsewhere (a second window showing the same circuit): the simulator already holds this text.
    if (record && record.report && !changedHere && record.text === loadedText) return;
    var current = null;
    try { current = sim.exportCircuit(); } catch (e) { current = null; }
    if (!record || record.text !== current) load(record);
    else { try { lastKey = keyOf(); } catch (e) { lastKey = null; } }
  });

  window.oncircuitjsloaded = function (api) {
    sim = api;
    watchSteps();
    if (hasInit) load(record);
  };

  setInterval(check, CHECK_MS);
  estampes.ready();
})();

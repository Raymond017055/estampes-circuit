// What CircuitJS1 asks for at startup and cannot get in an Estampes panel. The frame has no network and no frames of its own (its CSP), and that stays so:
// these requests are answered here instead of being sent and blocked. CircuitJS1 itself is not changed. Runs before CircuitJS1 starts.
(function () {
  "use strict";
  // Its text files. An empty locale file means English, the language built into CircuitJS1; an empty list of examples means no Circuits menu.
  window.fetch = function (input) {
    var path = String(input && input.url ? input.url : input).split(/[?#]/)[0];
    var locale = /(?:^|\/)locale\/locale_([A-Za-z0-9-]+)\.txt$/.exec(path);
    if (locale) {
      console.info("Circuit panel: the \"" + locale[1] + "\" texts of CircuitJS1 are not part of this module; using English.");
      return Promise.resolve(new Response(""));
    }
    if (/(?:^|\/)setuplist\.txt$/.test(path)) return Promise.resolve(new Response(""));
    return Promise.reject(new TypeError("Circuit panel: no network here, not requested: " + path));
  };

  // Its two iframes: the empty side panel under "Current Circuit" (hidden) and the About page (a short text instead).
  var create = document.createElement;
  document.createElement = function (name) {
    if (String(name).toLowerCase() !== "iframe") return create.apply(document, arguments);
    var box = create.call(document, "div"), src = "";
    box.style.display = "none";
    Object.defineProperty(box, "src", {
      get: function () { return src; },
      set: function (v) {
        src = String(v);
        if (!/(?:^|\/)about\.html$/.test(src)) return;
        box.style.display = "block";
        box.textContent = "CircuitJS1, circuit simulator by Paul Falstad, with Iain Sharp and others. GNU General Public License, version 2 or later. " +
          "Source: github.com/pfalstad/circuitjs1. Shown in Estampes by github.com/Raymond017055/estampes-circuit.";
      }
    });
    return box;
  };

  // While CircuitJS1 registers its element types it builds one of each. Its sample unijunction transistor comes before the VCCS type it contains is
  // registered, so that one sample, which is thrown away, has no VCCS and CircuitJS1 logs an error. Every transistor of a circuit is made later and is
  // complete (tools/composite-test.js). Only that first message is replaced; a later one would be a real fault and is left as it is.
  var log = console.log;
  console.log = function (message) {
    if (message !== "failed to create VCCSElm in CompositeElm") return log.apply(console, arguments);
    console.log = log;
    console.info("Circuit panel: CircuitJS1 built its sample unijunction transistor before the VCCS type was registered. Harmless: circuits are not affected.");
  };
})();

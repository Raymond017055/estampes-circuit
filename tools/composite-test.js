// Regression check for the composites that contain a VCCS (issue 2). Load it in a page that has the CircuitJS1 API, then: await compositeTest().
// Expected: ujt.period about 0.72 ms, lm324Follower.last about 2 V. Without the VCCS the unijunction transistor does not oscillate (period null).
window.compositeTest = async function (api) {
  const s = api || window.CircuitJS1;
  const run = async (text, until) => {
    const log = [];
    s.setSimRunning(false); await s.importCircuit(text, false);
    const old = s.ontimestep;
    s.ontimestep = () => { if (old) old(); const e = s.getElements().find((x) => x.getType() === "LabeledNodeElm"); if (e && s.getTime() <= until) log.push([s.getTime(), e.getVoltage(0)]); };
    s.setSimRunning(true);
    for (let i = 0; i < 80 && s.getTime() < until && s.isRunning(); i++) await new Promise((r) => setTimeout(r, 250));
    const ok = s.isRunning(); s.setSimRunning(false); s.ontimestep = old;
    return { log, ok };
  };
  // CircuitJS1's own "ujtosc" sample (relaxation oscillator) with a label on the capacitor.
  const u = await run("$ 1 0.000005 100 62 5 50 5e-11\nr 496 176 496 48 0 470\nr 352 48 352 176 0 100000\nc 352 176 352 304 0 1e-8 0 0.001\nr 496 208 496 384 0 47\ng 496 384 496 400 0 0\ng 352 368 352 400 0 0\nR 352 48 272 48 0 0 40 10 0 0 0.5\nw 352 48 496 48 0\nr 352 304 352 368 0 1\n417 416 176 496 176 1\nr 352 176 416 176 0 10\n207 352 176 300 176 4 E", 0.008);
  let high = false; const falls = [];
  for (const [t, v] of u.log) { if (v > 5) high = true; else if (v < 2.5 && high) { high = false; falls.push(t); } }
  // LM324 v2 model as a follower: + input 2 V, 10 V supply, 10 kOhm load.
  const a = await run("$ 1 0.000005 100 50 5 50 5e-11\n409 208 208 336 208 0 0.6 0 0.0231 2\nw 336 208 336 128 0\nw 336 128 208 128 0\nw 208 128 208 192 0\nR 208 224 144 224 0 0 40 2 0 0 0.5\nR 272 176 272 80 0 0 40 10 0 0 0.5\ng 272 240 272 304 0 0\nr 336 208 336 304 0 10000\ng 336 304 336 336 0 0\n207 336 208 400 208 4 OUT", 0.001);
  const last = (x) => x.log.length ? x.log[x.log.length - 1].map((n) => +n.toPrecision(6)) : null;
  return { ujt: { ran: u.ok, last: last(u), max: +Math.max(...u.log.map((x) => x[1])).toFixed(4), falls: falls.length, period: falls.length > 1 ? +((falls[falls.length - 1] - falls[0]) / (falls.length - 1)).toPrecision(5) : null }, lm324Follower: { ran: a.ok, last: last(a) } };
};

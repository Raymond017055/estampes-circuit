# Circuit simulator — an Estampes module

電路模擬器：給 [Estampes](https://github.com/Curium-3391/Estampes) 用的第三方 MOD，在對話裡的面板中執行 [CircuitJS1](https://github.com/pfalstad/circuitjs1)。

A third-party [Estampes](https://github.com/Curium-3391/Estampes) module that keeps circuits as module data and shows them in an unmodified build of [CircuitJS1](https://github.com/pfalstad/circuitjs1) inside a sandboxed panel. The person draws, edits and runs the circuit in the panel; the assistant reads the circuit and the last simulator report, and can create or change circuits.

> **Status: not released.** This is the source only. There is no signed package or release yet. The module is going through MVP qualification on [Curium-3391/Estampes#220](https://github.com/Curium-3391/Estampes/issues/220), and the module UI API of Estampes is not final.

| | |
| --- | --- |
| Module id | `io.github.raymond017055.circuit` |
| Version | 0.1.5 |
| Schema | `estampes.module/2`, one `sandboxed-web` view |
| Permissions | `module.storage.write`, `ui.sandboxed-frame` |
| Network | none (the frame loads nothing from a URL) |
| Works with | Estampes `>=0.20.1 <1.0.0` |

## How it works

- A model `circuit` stores `title`, the circuit `text` (CircuitJS1 XML or the older text format, up to 20,000 characters) and a small `report` from the simulator (running, time, labelled node voltages).
- Capabilities: `create_circuit`, `save_circuit` (store a new version) and a view `view-circuit-panel`.
- `ui-src/glue.js` connects CircuitJS1 to the Estampes view channel (`estampes.ui/1`). It loads the stored circuit into the simulator, stores the person's edits, and refreshes the report about every 30 s while running.
- An empty `nodes` list in the report means there are no labelled nodes, the circuit was edited and not simulated since, or the simulator stopped on an error. It never carries voltages of an older circuit.

## Build

The CircuitJS1 code is not in this repository. Build it from its own source at the commit below (the one the tests used), then copy it in with `build.mjs`. These commands were not re-run from a clean clone.

```sh
git clone https://github.com/pfalstad/circuitjs1.git
cd circuitjs1 && git checkout 8ac55f22a03606579b822b3dccd4dc10de1ddc5b
cd ts && npm install && npm run build     # makes ts/dist
cd ../..
node estampes-circuit/build.mjs circuitjs1/ts/dist build/circuit
cp estampes-circuit/module.json build/circuit/
```

`build/circuit` then has `module.json` and `ui/` (`index.html`, `glue.js`, `circuitjs.js`, `circuitjs.css`), about 1.2 MB, under the 1,500,000-byte limit. Only the CSS is changed: the icon font and the menu image are put inline as `data:` URLs.

To install it, pack and sign that folder with the Estampes author tool (`node scripts/estampes-module.js pack ...`) and add it through the Store. See the Estampes module documentation.

## Tests

- `node glue-guard-test.mjs` — 17 unit cases for `glue.js` with a fake channel and a fake simulator (no Estampes, no browser).
- `node scripts/estampes-module.js test <path>/module.json` — the Estampes author tool; the 3 examples pass.
- `tools/glue-real-sim.mjs` — serves a build as a plain page with a fake channel, to try the real simulator by hand. Test only.
- `tools/local-host.mjs`, `tools/live-host.mjs` — start a real Estampes server with the module installed and signed with a throwaway local key, for a local page or a real chat host behind a tunnel. Copy them into an Estampes checkout and run them from there (they use its `node_modules`). Test only. `live-host.mjs` requires an access key and never prints it.
- `examples/` — circuits used in the tests (an RC step: 10 kΩ, 100 µF, 5 V; a voltage divider).

## Tested

Module 0.1.5 on Estampes `d23a798`, RC circuit above (2026-12-12):

| Host | Result |
|---|---|
| Claude web | pass |
| Claude desktop (Windows) | pass; the panel appeared only after a full restart of the app |
| Claude iOS | pass |
| ChatGPT web | pass |
| ChatGPT iOS | pass |
| Android, Mac, Firefox | not tested |

On every host the voltages stayed within 0.0001 V of 5·(1 − e^(−t/RC)) at the reported time, and an edit made while stopped stored no voltages. Details are on [#220](https://github.com/Curium-3391/Estampes/issues/220).

## Known limitations

- After the panel is reloaded, the simulated time starts again at 0, but a capacitor keeps its stored voltage. `report.time` is the time since the circuit was last loaded or reset.
- A display option changed while the simulation runs is stored with the next report (about 30 s) or at Stop.
- Circuits over 20,000 characters are not stored; the panel shows a note.

## License

[GPL-2.0](LICENSE), because the module is meant to be packaged with CircuitJS1 (GPL-2.0, © Paul Falstad and contributors). Estampes itself is MPL-2.0 and does not include CircuitJS1; this module is distributed separately.

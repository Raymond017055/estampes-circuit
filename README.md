# Circuit simulator — an Estampes module

電路模擬器：給 [Estampes](https://github.com/Curium-3391/Estampes) 用的第三方 MOD，在對話裡的面板中執行 [CircuitJS1](https://github.com/pfalstad/circuitjs1)。

A third-party [Estampes](https://github.com/Curium-3391/Estampes) module that keeps circuits as module data and shows them in [CircuitJS1](https://github.com/pfalstad/circuitjs1), built without its KiCad and SPICE export, inside a sandboxed panel. The person draws, edits and runs the circuit in the panel; the assistant reads the circuit and the last simulator report, and can create or change circuits.

> **Status: pre-release.** The module is going through MVP qualification on [Curium-3391/Estampes#220](https://github.com/Curium-3391/Estampes/issues/220), and the module UI API of Estampes is not final.

| | |
| --- | --- |
| Module id | `io.github.raymond017055.circuit` |
| Version | 0.1.9 |
| Schema | `estampes.module/2`, one `sandboxed-web` view |
| Permissions | `module.storage.write`, `ui.sandboxed-frame` |
| Network | none (the frame loads nothing from a URL) |
| Works with | Estampes `>=0.21.0 <1.0.0` |

## How it works

- A model `circuit` stores `title`, the circuit `text` (CircuitJS1 XML or the older text format, up to 20,000 characters) and a small `report` from the simulator (running, time, labelled node voltages with their lowest and highest values, when it was made, and problems the simulator found). Up to 64 circuits are kept, the most Estampes allows.
- Capabilities: `create_circuit`, `create_rc_lowpass` (an RC low-pass from a resistance and a capacitance), `save_circuit` (store a new version) and a view `view-circuit-panel`.
- `ui-src/glue.js` connects CircuitJS1 to the Estampes view channel (`estampes.ui/1`). It loads the stored circuit into the simulator, stores the circuit again once the person has edited it (until then the stored text stays as it was written, also a line the simulator cannot read), sends the first report of a new circuit after about 5 s of running, and then refreshes it about every 30 s.
- `ui-src/offline.js` answers what CircuitJS1 asks for at startup and cannot get in a panel without network: its translated texts (the panel is in English), its list of examples and its side panel and About frames. Nothing is sent, and the sandbox is unchanged. "Import From Dropbox" and "Export As Link" are hidden because they cannot work there.
- `module.config.mjs` (by izbrad) builds CircuitJS1 as one script and leaves out its KiCad, SPICE and ZIP export, with their menu commands: with them the panel is over the size Estampes allows. Nothing else in CircuitJS1 is changed.
- An empty `nodes` list in the report means there are no labelled nodes, the circuit was edited and not simulated since, or the simulator stopped on an error. It never carries voltages of an older circuit.
- For each labelled node, `volts` is the voltage at `time` only. `min` and `max` are the lowest and highest since the circuit was loaded, changed or reset, so an overshoot at the start shows there. `recentMin` and `recentMax` leave the start out and cover about the last half of that time, for a settled amplitude or ripple; they are missing until 129 time steps have run. One sample is taken per time step, so a peak shorter than that is not seen.
- The report is the last one, not live: closing the panel does not change it, so `running: true` can be old. `asOf` says when it was made.

### In a flow

`create_rc_lowpass` can be a step of an [Estampes Flow](https://github.com/Curium-3391/Estampes/blob/main/docs/FLOW.md): earlier steps, for example the calculator, can feed `ohms` and `farads`, and its result (`format`, `text`) can feed `create_circuit`. Running the step again with other values stores a new circuit. The voltages come from the panel, so a flow cannot use them.

## Install

No build needed. Your Estampes must be running.

1. Download these two files from the [0.1.9 release](https://github.com/Raymond017055/estampes-circuit/releases/tag/v0.1.9):
   - `io.github.raymond017055.circuit-0.1.9.estpkg.json` (the module)
   - `raymond017055.public.pem` (the key to check it with)
2. Open a terminal in the folder with the two files and run the commands below.
3. Open the Estampes Store and install the circuit simulator. The Store shows an `approve` command; run it, then press Confirm. Enable the module the same way.
4. Ask the assistant to create a circuit and open the panel `view-circuit-panel`.

### Docker (Windows, macOS, Linux)

The same commands work in PowerShell and in a macOS or Linux terminal:

```sh
docker cp io.github.raymond017055.circuit-0.1.9.estpkg.json estampes:/data/modules/inbox/
docker cp raymond017055.public.pem estampes:/data/
docker exec estampes node scripts/estampes-module.js trust raymond017055 /data/raymond017055.public.pem Raymond017055 io.github.raymond017055
```

`estampes` is the container name that Estampes' `compose.yaml` sets. If yours is different, `docker ps` shows it. To check the result, run `docker exec estampes node scripts/estampes-module.js inbox`; it should say `ok   io.github.raymond017055.circuit 0.1.9 signed by Raymond017055`.

### Without Docker (Linux, WSL)

In the Estampes folder, with the two files in it and `ESTAMPES_STORAGE_DIR` set to the server's storage folder:

```sh
node scripts/estampes-module.js trust raymond017055 raymond017055.public.pem Raymond017055 io.github.raymond017055
node scripts/estampes-module.js copy io.github.raymond017055.circuit-0.1.9.estpkg.json
```

**Checked (2026-12-16, version 0.1.6):** in new containers of the official images `0.20.1` and `edge` (85bd075), and on a new server without Docker: install, enable, create and read a circuit, and open the panel. The Docker runs were on Linux (WSL2), not yet from Windows PowerShell or on a Mac. The Store steps were done with the same calls the Store makes, not by pressing its buttons.

Versions 0.1.7 to 0.1.9 need Estampes 0.21.0 or newer. On 0.20.1, use module version 0.1.6 (there the toolbar icons of the panel are blank).

## Build from source

Only needed to change the module or to check the package.

The CircuitJS1 code is not in this repository. Build it from its own source at the commit the tests used, then copy it in with `build.mjs`. You need git and Node.js 22.

```sh
git clone https://github.com/Raymond017055/estampes-circuit.git
git clone https://github.com/pfalstad/circuitjs1.git
cd circuitjs1 && git checkout 3e80ff794acaaddbbf728dd38086cbb526b46f57
cd ts && npm ci && cp ../../estampes-circuit/module.config.mjs .
npx vite build --config module.config.mjs   # makes ts/dist
cd ../..
node estampes-circuit/build.mjs circuitjs1/ts/dist build/circuit
cp estampes-circuit/module.json build/circuit/
```

`build/circuit` then has `module.json` and `ui/index.html`, one page of about 1.45 MB with the scripts and styles inside it, under the 1,500,000-byte limit. It is one file because Estampes fetches the files of a view one part at a time. `build.mjs` copies the CircuitJS1 script as it was built; in its CSS the icon font and the menu image are put inline as `data:` URLs.

### Sign your own build

Only if you changed the module. Run this in the same folder, with an Estampes checkout next to it (`git clone`, then `npm ci` inside it).

```sh
E=Estampes/scripts/estampes-module.js
export ESTAMPES_STORAGE_DIR=/path/to/your/estampes/storage
node $E keygen mykey keys                 # keys/mykey.private.pem: keep it private, never commit it
node $E pack build/circuit/module.json --out circuit.estpkg.json --key keys/mykey.private.pem --key-id mykey \
  --file ui/index.html=build/circuit/ui/index.html
node $E trust mykey keys/mykey.public.pem "My local build" io.github.raymond017055
node $E copy circuit.estpkg.json          # into the server's inbox
node $E inbox                             # should list: ok io.github.raymond017055.circuit 0.1.9 signed by My local build
```

**Checked from a clean start (2026-12-15, version 0.1.5, which had four `ui/` files):** in a new empty folder, with Node 22 and a fresh clone of Estampes `d23a798`, the build commands gave files byte-for-byte equal to the tested 0.1.5; the install commands put it in the inbox, install and enable passed, and `create_circuit` and `models.get` worked. The Store steps were done with the same calls the Store makes, not by pressing its buttons, and the panel was not opened in that run (it was checked on the five hosts below).

## Tests

- `node glue-guard-test.mjs` — 43 unit cases for `glue.js` with a fake channel and a fake simulator (no Estampes, no browser).
- `node offline-test.mjs` — 7 unit cases for `offline.js`.
- `tools/composite-test.js` — load it in a page with the real simulator (`tools/glue-real-sim.mjs`) and run `await compositeTest()`. A unijunction oscillator must give a period of about 0.72 ms; without its internal VCCS it does not oscillate. CircuitJS1 before 5.1 logged `failed to create VCCSElm in CompositeElm` once at startup for a sample it threw away; that was harmless, and the panel said so instead.
- `node scripts/estampes-module.js test <path>/module.json` — the Estampes author tool; the 9 examples pass.
- `tools/glue-real-sim.mjs` — serves a build as a plain page with a fake channel, to try the real simulator by hand. Test only.
- `tools/local-host.mjs`, `tools/live-host.mjs` — start a real Estampes server with the module installed and signed with a throwaway local key, for a local page or a real chat host behind a tunnel. Copy them into an Estampes checkout and run them from there (they use its `node_modules`). Test only. `live-host.mjs` requires an access key and never prints it.
- `examples/` — circuits used in the tests (an RC step: 10 kΩ, 100 µF, 5 V; a voltage divider). The RC step uses a 0.1 ms time step: with the CircuitJS1 default of 5 µs, a circuit that takes about a second to settle runs at a few percent of real time in the panel, and the current dots move in jumps.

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

Version 0.1.6 was not run through this full test on these hosts. On ChatGPT web it loaded and sent reports, with an experimental Estampes build. In an unchanged local Estampes: no blocked requests on open and reload, icons shown, and an RC edit kept after a reload.

Version 0.1.7 (2026-12-25) was checked locally, in RiskChat with a scripted agent, on Estampes 0.22.0 in headless Chromium on Linux: 17 circuits (resistors, RC, RL, LC, AC, diode, zener, NPN, NMOS, CMOS, op amp, logic gates, transformer) gave voltages within 0.01 V or 0.5 % of the calculated values (the 60 Hz transformer was 0.018 V off, the change within one time step); two circuits that stop the simulator with an error were reported without voltages; an update from 0.1.6 kept all 32 stored circuits unchanged; `create_rc_lowpass` worked as a step of a flow, between a small test module that supplied the numbers and `create_circuit` (not tried by hand in the Flow view). It was also tried on ChatGPT (free plan, in a Chromium browser) with the official Estampes 0.22.0 image, through a temporary public address. In ten requests (RC, inverting and non-inverting amplifier, LED, a flow from the calculator to `create_rc_lowpass`, and changes to stored circuits) every circuit was wired correctly, the panel was opened without being asked, and every voltage it gave was right. It read the voltage in its first answer five times; the other five times it did not wait long enough, said there was no reading yet, and gave the right value when asked again. Not tried with 0.1.7: Claude, phones.

Version 0.1.8 (2026-12-30) uses CircuitJS1 5.1.0ts (`3e80ff7`; 0.1.5 to 0.1.7 used `8ac55f2`), in which an op amp with its inputs swapped goes to a supply rail instead of giving the voltage of the correct circuit. It was checked locally, in RiskChat with a scripted agent, on Estampes 0.22.0 in headless Chromium on Linux: 40 circuits gave voltages within 0.01 V or 0.5 % of the calculated values, or were stopped by the simulator with an error and reported without voltages (a 60 Hz transformer was 0.018 V off, the change within one time step); every one of them, and two more without a valid solution, kept its stored text. With clicks in the panel: Reset, Stop and more than 30 s of running kept the text, and an edit while stopped or running was stored. An update from 0.1.7 kept the stored circuit. It was also tried on ChatGPT (free plan, in a Chromium browser) with the official Estampes 0.22.0 image, through a temporary public address: seven requests (RC, non-inverting amplifier and a change of its gain, AC low-pass twice, AC RL, and a change from RL to RC). Both source forms were right the first time. In the first AC low-pass it left the last numbers of the capacitor line out, so the simulator dropped the capacitor; `create_circuit` now gives the capacitor and inductor lines, and the next three circuits with one were right. Every voltage read fits the circuit that was simulated. The voltage was in the first answer once; otherwise it said there was no usable reading yet.

Added to 0.1.8 on 2027-01-02: the report now says why the simulator stopped (`stopReason`), which lines it could not use (`problemLines`) and how many connections are bad (`badConnections`); a circuit saved after such a stop runs by itself, which it did not before; and the `create_circuit` text says how to write a diode, a zener, a transistor and logic gates. Checked locally with 20 circuits in the real simulator, and in RiskChat with a scripted agent on Estampes 0.22.0, also after an update from 0.1.7 (signed with a throwaway key), which kept the one stored circuit unchanged.

Also added on 2027-01-02, after a trial with RiskChat, Sirius 0.5.0.1 and the model `meta/muse-ember-1.1`: the time of the report (`asOf`); warnings for a current source without exactly one value, for a word where a number belongs, for a `+` sign in the text format, and for ends that meet on the middle of a wire without being joined to it, with their places (`badConnectionsAt`); how to choose the time step; and how to write a current source, MOSFET, transformer, D flip-flop and 555 timer. The examples now use a 0.1 ms step and speed 50, so they run about 100 times as fast. Checked locally in the real simulator, and with an update from 0.1.7 (throwaway key), which kept 42 circuits unchanged. Six questions that had failed in that trial were asked again on Estampes 0.22.0, mostly with the older model `meta/muse-ember`, two to five times each, partly on a build from before the last two changes: the transformer, 555, current source and voltage doubler were right in the last two runs of each, the D flip-flop in two of three, and after the panel was closed the model no longer said that the simulation was still running. All 27 questions of the trial were then asked once more, with the older `meta/muse-ember`, just before the warning for a word in place of a number was added: 20 were answered completely, 4 ran into Sirius's limit of 20 calls and said so, and 3 failed outside this module (the panel kept showing another circuit, which is fixed in Estampes after 0.22.0; an Estampes backup does not contain circuits; one question was only calculated). A later build, whose text also asks the assistant to name the circuit when it opens the panel, was then asked the same 27 questions once with `meta/muse-ember-1.1` on Estampes 0.22.0: 20 were answered completely, 3 ran into the limit of 20 calls and said so, and 4 failed: the panel kept showing another circuit; the panel did not appear beside a picture (both are fixed in Estampes after 0.22.0); the model wired a Schmitt trigger as an amplifier and did not notice; one question was only calculated. On 0.22.0 the model never named the circuit, because the tool has no such parameter there. On unreleased Estampes `8f1b513` it did so 9 times out of 9, and the five questions asked there were right. After those questions, how to open an oscilloscope and search words for it (`oscilloscope`, `示波器`, `波形`) were added to the `create_circuit` text; both formats were checked in the real simulator. `meta/muse-ember-1.1` was asked for a scope three times on Estampes 0.22.0 and all four scopes showed the node that was asked for. The time scale was then changed from 2 to 8 steps per pixel, because RiskChat's narrow panel showed less than one period; that last change was checked only in the simulator. This build was tested in RiskChat.

Version 0.1.9 (2027-01-02) adds the lowest and highest voltage of each labelled node to the report. Checked locally in the real simulator against calculated values: a divider, a 50 Hz sine, the overshoot of a series RLC step (11.6303 V), a 1 kHz RC low-pass (4.2335 V, calculated 4.2337 V) and the ripple of a rectifier; also Reset, Stop and loading another circuit, which start the values over or keep them as described. An update from 0.1.8 (throwaway key) kept 42 circuits unchanged, and 41 of the 43 test circuits matched; the other two have no valid solution. In RiskChat with Sirius 0.5.0.1 and `meta/muse-ember-1.1` on Estampes 0.22.0, three questions about a peak (RLC overshoot, transformer, RC low-pass) were asked once each: all three were right and used the new values. The RLC question had run into the limit of 20 calls before; now it took 10.

## Known limitations

- When the panel is opened without naming a circuit, it shows the one changed last, and a report also counts as a change (in RiskChat `5c904ad` also on Estampes after 0.22.0, because it drops the mark that tells them apart). So it can show an older circuit, or another person's when several share one Estampes. The module's text asks the assistant to name the circuit (`models`), which Estampes 0.22.0 and older ignore.
- After 64 circuits no new one can be stored, and Estampes has no way yet to delete one; `save_circuit` can replace an old one.
- On ChatGPT, reading the report with `execute_module` / `models.get` can replace the open panel with an empty card, which ends the simulation. `read_module_data` shows no card.
- The first voltages of a new circuit are stored about 5 to 10 s after the panel shows it, then about every 30 s, or when the simulation is stopped. `time` in the report is simulated time, which can be much shorter than the real time, so a slow circuit may still be settling. Right after Stop the `nodes` list can be empty for about 3 s; the voltages follow by themselves.
- An element the simulator cannot read stays in the stored text but is not simulated; the report lists it in `problemLines`. Once the person edits the circuit in the panel, the stored circuit is the simulator's, without that element.
- On ChatGPT web, while the panel was scrolled out of view, the simulation almost stood still (0.0013 s of simulated time in 30 s) and went on when it was back in view. Probably the browser slows a frame that is not visible; not reproduced locally.
- A wrong circuit can still give voltages. CircuitJS1 shows no warning for, for example, a 5 V and a 10 V source in parallel (it gives 7.5 V), and the report does not warn about it either.
- Opening the panel takes about 25 calls to the server, one after another, so it depends on the connection. Estampes allows 120 requests a minute by default; several reloads within a minute can exceed that and fail with "Too many requests".
- After the panel is reloaded, the simulated time starts again at 0. A circuit nobody edited starts from the beginning; in one edited in the panel, a capacitor keeps its stored voltage. `report.time` is the time since the circuit was last loaded or reset.
- A display option changed while the simulation runs is stored with the next report (about 30 s) or at Stop.
- Circuits over 20,000 characters are not stored; the panel shows a note.

## License

[GPL-2.0](LICENSE), because the module is meant to be packaged with CircuitJS1 (GPL-2.0, © Paul Falstad and contributors). Estampes itself is MPL-2.0 and does not include CircuitJS1; this module is distributed separately.

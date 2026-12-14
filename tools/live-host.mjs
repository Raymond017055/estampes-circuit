// Real-host test setup for the circuit module (not part of Estampes).
// Starts a real Estampes server.js that requires an access key, on a fresh storage folder, installs the signed circuit
// package through the Store, and creates one sample circuit. Expose it with a tunnel and connect claude.ai to
// https://<tunnel>/mcp; the sign-in page asks for the access key, which is in <storage>/access-key (printed as a path only).
// Run from the Estampes checkout: node <this file> <package dir with module.json and ui/> <circuit .txt>
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, mkdir, copyFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [pkgDir, circuitPath] = process.argv.slice(2);
const root = process.cwd();
const M = "io.github.raymond017055.circuit";
const storage = await mkdtemp(join(tmpdir(), "circ-live-")), work = await mkdtemp(join(tmpdir(), "circ-live-work-"));
const cli = (...a) => {
  const r = spawnSync(process.execPath, [join(root, "scripts/estampes-module.js"), ...a], { cwd: work, env: { ...process.env, ESTAMPES_STORAGE_DIR: storage }, encoding: "utf8" });
  return { ok: r.status === 0, text: (r.stdout + r.stderr).trim() };
};
const log = (k, v) => console.log(k.padEnd(34) + " " + v);
const must = (r, what) => { if (!r.ok) { console.error(what + " failed:\n" + r.text); process.exit(1); } return r; };

const uiFiles = (await readdir(join(pkgDir, "ui"))).map((n) => "ui/" + n);
must(cli("keygen", "local"), "keygen");
must(cli("pack", join(pkgDir, "module.json"), "--out", "circuit.estpkg.json", "--key", "local.private.pem", "--key-id", "local", ...uiFiles.flatMap((f) => ["--file", f + "=" + join(pkgDir, f)])), "pack");
must(cli("trust", "local", "local.public.pem", "Local test", "io.github.raymond017055"), "trust");
await mkdir(join(storage, "modules", "inbox"), { recursive: true });
await copyFile(join(work, "circuit.estpkg.json"), join(storage, "modules", "inbox", "circuit.estpkg.json"));

const port = 19500;
// A key is required: no ESTAMPES_ALLOW_OPEN. The server generates <storage>/access-key on first start.
// The server's own log is not shown, because it may print the connector URL with the key.
const env = { ...process.env, PORT: String(port), ESTAMPES_STORAGE_DIR: storage, ESTAMPES_REQUIRE_KEY: "1", ESTAMPES_TRUST_PROXY: "1" };
delete env.ESTAMPES_ALLOW_OPEN; delete env.ESTAMPES_ACCESS_KEY;
const srv = spawn(process.execPath, ["server.js"], { cwd: root, env, stdio: ["ignore", "ignore", "ignore"] });
srv.on("exit", (code) => { console.log("server exited", code); process.exit(1); });
process.on("SIGINT", () => { srv.kill(); process.exit(0); });
process.on("SIGTERM", () => { srv.kill(); process.exit(0); });
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break; } catch {} await sleep(100); }
const key = (await readFile(join(storage, "access-key"), "utf8")).trim();
const unauth = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST" });
log("/mcp without a key", String(unauth.status) + (unauth.status === 401 ? " (key required, good)" : " (NOT protected)"));
if (unauth.status !== 401) { srv.kill(); process.exit(1); }

const c = new Client({ name: "circuit-live-setup", version: "0" }, { versionNegotiation: { mode: "auto" } });
await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { authorization: "Bearer " + key } } }));
const call = async (name, args) => { const r = await c.callTool({ name, arguments: args }); if (r.isError) throw new Error(name + ": " + r.content?.[0]?.text); return r; };
const plan = async (action, module) => {
  const p = await call("store_get_plan", { action, module });
  if (p.structuredContent.plan.requiresAdmin) must(cli("approve", p.structuredContent.plan.planId), "approve " + action);
  return (await call("store_commit_plan", { planId: p.structuredContent.plan.planId, consent: p._meta["estampes/consent"].consent })).structuredContent.result.state;
};
log("install circuit module", await plan("install", M));
log("enable circuit module", await plan("enable", M));
log("enable graph module (for a canvas)", await plan("enable", "org.estampes.graph"));
const made = await call("execute_module", { module: M, capability: "create_circuit", params: { title: "Voltage divider", format: "circuitjs-text", text: await readFile(circuitPath, "utf8") } });
log("create_circuit", JSON.stringify(made.structuredContent).match(/md:[0-9a-f]{12}/)?.[0] ?? "?");
await c.close();
log("storage", storage);
log("access key file", join(storage, "access-key"));
log("ready", `http://127.0.0.1:${port}/mcp  (tunnel this port)`);
await new Promise(() => {});

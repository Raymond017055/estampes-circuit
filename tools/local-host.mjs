// Local test host for the circuit module (not part of Estampes, not a real chat host).
// Starts a real Estampes server.js with a fresh storage folder, installs the signed circuit package through the Store,
// creates a circuit, and serves a page that loads the real widget the way an MCP Apps host would (ui/initialize,
// tools/call relayed to the server). Open http://localhost:8795/ in a browser.
// Run from the Estampes checkout: node <this file> <package dir with module.json and ui/> <circuit .txt>
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, mkdir, copyFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [pkgDir, circuitPath] = process.argv.slice(2);
const root = process.cwd();
const M = "io.github.raymond017055.circuit";
const storage = await mkdtemp(join(tmpdir(), "circ-store-")), work = await mkdtemp(join(tmpdir(), "circ-work-"));
const cli = (...a) => {
  const r = spawnSync(process.execPath, [join(root, "scripts/estampes-module.js"), ...a], { cwd: work, env: { ...process.env, ESTAMPES_STORAGE_DIR: storage }, encoding: "utf8" });
  return { ok: r.status === 0, text: (r.stdout + r.stderr).trim() };
};
const log = (k, v) => console.log(k.padEnd(34) + " " + v);
const must = (r, what) => { if (!r.ok) { console.error(what + " failed:\n" + r.text); process.exit(1); } return r; };

// Package: the manifest and every ui/ file.
const uiFiles = (await readdir(join(pkgDir, "ui"))).map((n) => "ui/" + n);
log("CLI test (author tool)", cli("test", join(pkgDir, "module.json")).text.split("\n")[0]);
must(cli("keygen", "local"), "keygen");
must(cli("pack", join(pkgDir, "module.json"), "--out", "circuit.estpkg.json", "--key", "local.private.pem", "--key-id", "local", ...uiFiles.flatMap((f) => ["--file", f + "=" + join(pkgDir, f)])), "pack");
must(cli("trust", "local", "local.public.pem", "Local test", "io.github.raymond017055"), "trust");
log("CLI verify", cli("verify", "circuit.estpkg.json").text.split("\n")[0]);
await mkdir(join(storage, "modules", "inbox"), { recursive: true });
await copyFile(join(work, "circuit.estpkg.json"), join(storage, "modules", "inbox", "circuit.estpkg.json"));

const port = 19400;
const srv = spawn(process.execPath, ["server.js"], { cwd: root, env: { ...process.env, PORT: String(port), ESTAMPES_STORAGE_DIR: storage, ESTAMPES_ALLOW_OPEN: "1", ESTAMPES_REQUIRE_KEY: "0" }, stdio: ["ignore", "ignore", "inherit"] });
process.on("SIGINT", () => { srv.kill(); process.exit(0); });
process.on("SIGTERM", () => { srv.kill(); process.exit(0); });
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break; } catch {} await sleep(100); }
const c = new Client({ name: "circuit-local-host", version: "0" }, { versionNegotiation: { mode: "auto" } });
await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
const call = async (name, args) => { const r = await c.callTool({ name, arguments: args }); if (r.isError) throw new Error(name + ": " + r.content?.[0]?.text); return r; };
const plan = async (action, module) => {
  const p = await call("store_get_plan", { action, module });
  if (p.structuredContent.plan.requiresAdmin) must(cli("approve", p.structuredContent.plan.planId), "approve " + action);
  return (await call("store_commit_plan", { planId: p.structuredContent.plan.planId, consent: p._meta["estampes/consent"].consent })).structuredContent.result.state;
};
log("install circuit module", await plan("install", M));
log("enable circuit module", await plan("enable", M));
log("enable graph module (for a canvas)", await plan("enable", "org.estampes.graph"));
const text = await readFile(circuitPath, "utf8");
const made = await call("execute_module", { module: M, capability: "create_circuit", params: { title: "Test circuit", format: "circuitjs-text", text } });
log("create_circuit", JSON.stringify(made.structuredContent).match(/md:[0-9a-f]{12}/)?.[0] ?? "?");
const canvas = await call("execute_module", { module: "org.estampes.graph", capability: "plot_function", params: { expression: "x" }, newCanvas: { kind: "graph" } });
const imageId = (JSON.stringify(canvas.structuredContent).match(/gph:[0-9a-f]{16}/) ?? [])[0];
const uri = (await c.listResources()).resources.find((r) => /visual-surface-/.test(r.uri)).uri;
const widget = (await c.readResource({ uri })).contents[0].text;
log("canvas", imageId);

const HOST = `<!doctype html><meta charset="utf-8"><title>Circuit local host</title><body style="margin:0"><iframe id="w" style="width:100vw;height:100vh;border:0"></iframe><script>
const f=document.getElementById("w");let initialized=false;
addEventListener("message",async e=>{
 if(e.source!==f.contentWindow)return;const m=e.data;if(m?.jsonrpc!=="2.0"||m.id==null)return;
 if(m.method==="ui/notifications/initialized")initialized=true;
 const reply=o=>f.contentWindow.postMessage({jsonrpc:"2.0",id:m.id,...o},"*");
 try{
  if(m.method==="ui/initialize")reply({result:{protocolVersion:"2026-01-26",hostInfo:{name:"circuit-local-host",version:"0"},hostCapabilities:{},hostContext:{locale:"zh-TW",displayMode:"inline"}}});
  else if(m.method==="tools/call"){const r=await fetch("/call",{method:"POST",body:JSON.stringify(m.params)}).then(r=>r.json());r.error?reply({error:{message:r.error}}):reply({result:r});}
  else reply({result:{}});
 }catch(err){reply({error:{message:String(err.message||err)}})}
});
addEventListener("message",e=>{if(e.source===f.contentWindow&&e.data?.method==="ui/notifications/initialized")initialized=true;});
(async()=>{const [html,res]=await Promise.all([fetch("/widget").then(r=>r.text()),fetch("/result").then(r=>r.json())]);
 f.onload=()=>setTimeout(()=>f.contentWindow.postMessage({jsonrpc:"2.0",method:"ui/notifications/tool-result",params:res},"*"),150);f.srcdoc=html;})();
</script></body>`;
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (d) => { s += d; }); req.on("end", () => r(s)); });
createServer(async (req, res) => {
  try {
    if (req.url === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(HOST); }
    if (req.url === "/widget") { res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); return res.end(widget); }
    if (req.url === "/result") { const r = await c.callTool({ name: "present_visual", arguments: { imageId } }); res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ structuredContent: r.structuredContent, _meta: r._meta, content: r.content })); }
    if (req.url === "/call" && req.method === "POST") {
      const p = JSON.parse(await body(req));
      const r = await c.callTool(p);
      if (p.name === "execute_module" && p.arguments?.capability === "report_state") console.log(new Date().toISOString(), "report_state", r.isError ? "REFUSED " + String(r.content?.[0]?.text).slice(0, 160) : "ok");
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ content: r.content, structuredContent: r.structuredContent, _meta: r._meta, isError: r.isError }));
    }
    res.writeHead(404); res.end();
  } catch (err) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ error: String(err.message || err) })); }
}).listen(8795, "127.0.0.1", () => log("local host page", "http://localhost:8795/  (Estampes MCP on " + port + ")"));

// Serves a built ui/ folder (real CircuitJS1 + glue.js) as a top-level page with a fake estampes channel, to drive the simulator by hand
// or from a browser tool. Test only: no sandbox, no CSP, no Estampes. Reports are collected in window.__reports.
// Usage: node glue-real-sim.mjs <build folder with ui/> <circuit .txt> [port=8796]
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const [dir, circuit, port = "8796"] = process.argv.slice(2);
const data = { title: "T", format: "circuitjs-text", text: readFileSync(circuit, "utf8") };
const fake = `<script>window.__reports=[];window.__h={};window.estampes={on:(n,f)=>{__h[n]=f},ready:()=>setTimeout(()=>__h.init({revision:1,data:${JSON.stringify(data).replaceAll("<", "\\u003c")}}),0),
report:(d)=>__reports.push({at:Date.now(),text:d.text,R:[...d.text.matchAll(/<r [^>]*\\br="([^"]+)"/g)].map(m=>m[1]).join("/"),running:d.report.running,time:d.report.time,nodes:d.report.nodes,stopReason:d.report.stopReason,problemLines:d.report.problemLines,badConnections:d.report.badConnections})};</script>`;
const type = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" };
createServer((req, res) => {
  const name = { "/": "index.html", "/glue.js": "glue.js", "/circuitjs.js": "circuitjs.js", "/circuitjs.css": "circuitjs.css", "/ui/glue.js": "glue.js", "/ui/circuitjs.js": "circuitjs.js", "/ui/circuitjs.css": "circuitjs.css" }[req.url.split("?")[0]];
  if (!name) { res.writeHead(404); return res.end(); }
  let b = readFileSync(join(dir, "ui", name));
  if (name === "index.html") b = Buffer.from(b.toString().replace(/<head>|^/i, (m) => m + fake));
  res.writeHead(200, { "content-type": type[name.split(".").pop()] }); res.end(b);
}).listen(Number(port), "127.0.0.1", () => console.log("http://localhost:" + port + "/"));

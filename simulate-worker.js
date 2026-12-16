// Runs one circuit through ngspice in its own thread, with no access to your files or the internet. Started by simulate.js.
"use strict";
const { parentPort, workerData } = require("worker_threads");
const fs = require("fs");
const path = require("path");
const factory = require("./vendor/ngspice/ngspice.js");

const engine = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, "vendor", "ngspice", "spice.wasm")));

/** ngspice's results file: a short text heading, then numbers, once for each kind of analysis. */
function readRaw(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const plots = [];
  for (let p = 0; p < buf.length;) {
    const mark = buf.indexOf("Binary:\n", p);
    if (mark < 0) break;
    const head = buf.toString("latin1", p, mark);
    const get = (key) => (new RegExp(`^${key}:\\s*(.*)$`, "m").exec(head) || [])[1] || "";
    const complex = /complex/.test(get("Flags"));
    const count = Number(get("No. Variables"));
    const points = Number(get("No. Points"));
    const vars = [...head.matchAll(/^\t\d+\t(\S+)\t(\S+)/gm)].map((m) => ({ name: m[1].toLowerCase(), type: m[2], data: new Float64Array(points), imag: complex ? new Float64Array(points) : null }));
    let at = mark + 8;
    for (let i = 0; i < points; i++) {
      for (let v = 0; v < count; v++) {
        vars[v].data[i] = buf.readDoubleLE(at);
        at += 8;
        if (complex) { vars[v].imag[i] = buf.readDoubleLE(at); at += 8; }
      }
    }
    plots.push({ name: get("Plotname"), points, vars });
    p = at;
  }
  return plots;
}

(async () => {
  const log = [];
  const spice = await factory({
    noInitialRun: true,
    instantiateWasm: (imports, done) => { done(new WebAssembly.Instance(engine, imports)); return {}; },
    print: (s) => log.push(s),
    printErr: (s) => log.push(s),
  });
  spice.FS.writeFile("/.spiceinit", "set ngbehavior=ps\n");
  spice.FS.writeFile("/circuit.cir", workerData.netlist);
  try { await spice.callMain(["-b", "-r", "/results.raw", "/circuit.cir"]); } catch { /* ngspice always leaves by "exiting" */ }
  let plots = [];
  try { plots = readRaw(spice.FS.readFile("/results.raw")); } catch { /* it stopped before it had results */ }
  const errors = log.filter((l) => /error|singular|no convergence|timestep too small|can't find|unknown|undefined/i.test(l) && !/meminfo|statm|spinit|resource usage/i.test(l)).map((l) => l.trim());
  parentPort.postMessage({ plots, errors: [...new Set(errors)].slice(0, 8) });
})().catch((err) => parentPort.postMessage({ plots: [], errors: [err.message] }));

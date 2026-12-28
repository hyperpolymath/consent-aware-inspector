// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// Schema agreement experiment: is a manifest schema-valid according to
// src/core/manifest.affine exactly when Ajv (JSON Schema 2020-12) says it is?
// See README.adoc for how to run it and the recorded result.
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import * as M from "../../../build/core/manifest.bun.js";
const schema = JSON.parse(readFileSync(process.argv[2] ?? "aibdp-schema-v0.2.json", "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false }); addFormats(ajv);
const validate = ajv.compile(schema);
const seedDocs = [readFileSync(new URL("../fixtures/caw-dogfood.json", import.meta.url),"utf8"), readFileSync(new URL("../fixtures/caw-example.json", import.meta.url),"utf8")].map(JSON.parse);
let seed = 7; const r = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(r() * a.length)];
const junk = () => pick([null, true, 3, "x", "all", [], {}, ["a"], [1], "allowed", "maybe", "mailto:a", "1.0", "2027-02-08T23:59:59Z", "2027-02-30"]);
const paths = (o, p = []) => (o && typeof o === "object") ? [[p], ...Object.keys(o).flatMap(k => paths(o[k], [...p, k]))].flat(0) : [[p]];
const allPaths = (o, p=[]) => { const out=[p]; if (o && typeof o==="object") for (const k of Object.keys(o)) out.push(...allPaths(o[k],[...p,k])); return out; };
const mutate = (doc) => {
  const d = structuredClone(doc); const ps = allPaths(d).filter(p => p.length);
  for (let n = 0; n < 1 + Math.floor(r() * 2); n++) {
    const p = pick(ps); let o = d; for (const k of p.slice(0, -1)) { o = o?.[k]; if (o == null || typeof o !== "object") break; }
    if (o == null || typeof o !== "object") continue;
    const k = p[p.length - 1]; const op = r();
    if (op < 0.4) o[k] = junk(); else if (op < 0.7) { if (Array.isArray(o)) o.splice(k,1); else delete o[k]; } else if (!Array.isArray(o)) o["zz" + Math.floor(r()*3)] = junk();
  }
  return d;
};
const tally = { agree: 0, ajvOnly: 0, oursOnly: 0 }; const ex = { ajvOnly: [], oursOnly: [] };
for (let i = 0; i < 20000; i++) {
  const d = mutate(pick(seedDocs));
  const ajvOk = validate(d);
  const res = M.load_manifest(JSON.stringify(d), { tag: "None" });
  const fs = res.tag === "Loaded" ? res.values[1] : res.value;
  const schemaErr = fs.filter(f => M.severity_name(f.severity) === "error" && f.code.startsWith("schema."));
  const oursOk = schemaErr.length === 0;
  if (ajvOk === oursOk) tally.agree++;
  else if (!ajvOk) { tally.ajvOnly++; if (ex.ajvOnly.length < 6) ex.ajvOnly.push(validate.errors.slice(0,2).map(e=>e.instancePath+" "+e.message)); }
  else { tally.oursOnly++; if (ex.oursOnly.length < 6) ex.oursOnly.push(schemaErr.slice(0,2).map(f=>f.pointer+" "+f.code)); }
}
console.log(tally); console.log(JSON.stringify(ex, null, 1));

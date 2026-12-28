// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// src/core/decide.affine: worked cases from the draft, then a differential test
// against an independent JavaScript reading of the precedence rules.
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as M from "../../build/core/manifest.bun.js";
import * as D from "../../build/core/decide.bun.js";

// load_manifest takes the time as an Option (None: not known).
const None = { tag: "None" };

const load = (doc) => {
  const r = M.load_manifest(typeof doc === "string" ? doc : JSON.stringify(doc), None);
  if (r.tag !== "Loaded") throw new Error("fixture did not load");
  return r.values[0];
};
const view = (d) => d.tag === "Decided"
  ? { status: d.values[0].tag.toLowerCase(), via: d.values[2], clamped: d.values[3] }
  : d.tag;
const man = (policies) => load({ aibdp_version: "0.2", contact: "mailto:a@b.c", policies });

test("undeclared category", () => {
  expect(view(D.decide(man({ training: { status: "refused", scope: "all" } }), "indexing", "/"))).toBe("Undeclared");
});

test("scope all and scope paths", () => {
  const m = man({ training: { status: "refused", scope: ["/articles/**", "/docs/*.pdf"] } });
  expect(view(D.decide(m, "training", "/articles/x/y"))).toEqual({ status: "refused", via: "policy", clamped: false });
  expect(view(D.decide(m, "training", "/docs/a.pdf"))).toMatchObject({ status: "refused" });
  expect(view(D.decide(m, "training", "/docs/x/a.pdf"))).toBe("OutOfScope");
  expect(view(D.decide(m, "training", "/about"))).toBe("OutOfScope");
});

test("the path is normalised before matching", () => {
  const m = man({ training: { status: "refused", scope: ["/private/**"] } });
  expect(view(D.decide(m, "training", "/public/../private/a?x=1"))).toMatchObject({ status: "refused" });
  expect(view(D.decide(m, "training", "/%70rivate/a"))).toMatchObject({ status: "refused" });
});

test("longest literal prefix wins; ties go to document order", () => {
  const m = man({ training: { status: "allowed", scope: "all", exceptions: [
    { path: "/a/**", status: "conditional", conditions: ["c1"] },
    { path: "/a/b/**", status: "refused" },
    { path: "/a/b/**", status: "conditional", conditions: ["later tie"] },
  ] } });
  expect(view(D.decide(m, "training", "/a/x"))).toEqual({ status: "conditional", via: "exception /a/**", clamped: false });
  expect(view(D.decide(m, "training", "/a/b/x"))).toEqual({ status: "refused", via: "exception /a/b/**", clamped: false });
  expect(view(D.decide(m, "training", "/z"))).toEqual({ status: "allowed", via: "policy", clamped: false });
});

test("an exception that widens is clamped to its policy", () => {
  const m = load(readFileSync(new URL("./fixtures/caw-example.json", import.meta.url), "utf8"));
  // The example scopes training to /article, /protected and /docs/**; its
  // /public exception (allowed) lies outside that scope.
  expect(view(D.decide(m, "training", "/public"))).toBe("OutOfScope");
  const w = man({ training: { status: "conditional", conditions: ["attr"], scope: "all",
    exceptions: [{ path: "/public", status: "allowed" }] } });
  expect(view(D.decide(w, "training", "/public"))).toEqual({ status: "conditional", via: "exception /public", clamped: true });
});

test("AIPREF preference and combination", () => {
  const m = man({ training: { status: "conditional", conditions: ["x"], scope: "all" },
                  indexing: { status: "encouraged", scope: "all" } });
  expect(D.preference(D.decide(m, "training", "/"), false)).toBe("n");
  expect(D.preference(D.decide(m, "training", "/"), true)).toBe("y");
  expect(D.preference(D.decide(m, "indexing", "/"), false)).toBe("y");
  expect(D.preference(D.decide(m, "embedding", "/"), false)).toBe("");
  const vals = ["y", "n", ""];
  for (const a of vals) for (const b of vals)
    expect([a, b, D.combine(a, b)]).toEqual([a, b, a === "n" || b === "n" ? "n" : (a === "y" || b === "y") ? "y" : ""]);
});

// ---- differential test --------------------------------------------------
const globRe = (pat) => new RegExp("^" + pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
  .replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "$", "s");
const lit = (p) => (p.indexOf("*") < 0 ? p.length : p.indexOf("*"));
const rank = { refused: 0, conditional: 1, allowed: 2, encouraged: 2 };
const reference = (policies, cat, path) => {
  const p = policies[cat];
  if (!p) return "Undeclared";
  const scope = p.scope ?? "all";
  if (scope !== "all" && !scope.some((s) => globRe(s).test(path))) return "OutOfScope";
  let best = null;
  for (const e of p.exceptions ?? []) if (globRe(e.path).test(path) && (best === null || lit(e.path) > lit(best.path))) best = e;
  if (!best) return { status: p.status, via: "policy", clamped: false };
  if (rank[best.status] <= rank[p.status]) return { status: best.status, via: "exception " + best.path, clamped: false };
  return { status: p.status, via: "exception " + best.path, clamped: true };
};

test("2000 random manifests agree with the reference reading", () => {
  let seed = 9110;
  const r = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(r() * a.length)];
  const statuses = ["allowed", "refused", "conditional", "encouraged"];
  const pats = ["/a", "/a/*", "/a/**", "/a/b", "/a/b/**", "/*.pdf", "/**", "/b/*/c", "/a/b/*.pdf"];
  const paths = ["/", "/a", "/a/b", "/a/b/c.pdf", "/b/x/c", "/x.pdf", "/a/x.pdf", "/c"];
  for (let i = 0; i < 2000; i++) {
    const policies = {};
    for (const cat of ["training", "indexing"]) {
      if (r() < 0.2) continue;
      const p = { status: pick(statuses), conditions: ["c"] };
      p.scope = r() < 0.4 ? "all" : Array.from({ length: 1 + Math.floor(r() * 2) }, () => pick(pats));
      p.exceptions = Array.from({ length: Math.floor(r() * 3) }, () => ({ path: pick(pats), status: pick(statuses) }));
      policies[cat] = p;
    }
    if (Object.keys(policies).length === 0) continue;
    const m = man(policies);
    for (const path of paths) for (const cat of ["training", "indexing"])
      expect([i, cat, path, view(D.decide(m, cat, path))]).toEqual([i, cat, path, reference(policies, cat, path)]);
  }
});

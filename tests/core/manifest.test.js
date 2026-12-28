// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// src/core/manifest.affine: the specification repository's own manifests, then
// one case per rule. Each rule's case names the finding code it expects.
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as M from "../../build/core/manifest.bun.js";

// load_manifest takes the time as an Option.
const NOW = { tag: "Some", value: "2026-12-01T00:00:00Z" };
const fixture = (f) => readFileSync(new URL("./fixtures/" + f, import.meta.url), "utf8");

const run = (text) => {
  const r = M.load_manifest(typeof text === "string" ? text : JSON.stringify(text), NOW);
  const findings = r.tag === "Loaded" ? r.values[1] : r.value;
  return {
    tag: r.tag,
    manifest: r.tag === "Loaded" ? r.values[0] : null,
    codes: findings.map((f) => [M.severity_name(f.severity), f.code, f.pointer]),
  };
};
const has = (res, sev, code, ptr) =>
  expect(res.codes).toContainEqual([sev, code, ptr]);
const base = (extra = {}) => ({
  aibdp_version: "0.2",
  contact: "mailto:policy@example.org",
  expires: "2027-03-01T00:00:00Z",
  policies: { training: { status: "refused", scope: "all" } },
  ...extra,
});

test("the specification's own manifest loads with no error or warning", () => {
  const r = run(fixture("caw-dogfood.json"));
  expect(r.tag).toBe("Loaded");
  expect(r.codes.filter(([s]) => s !== "info")).toEqual([]);
  expect(r.manifest.policies.length).toBe(8);
});

test("the specification's example manifest has an exception that widens its policy", () => {
  const r = run(fixture("caw-example.json"));
  expect(r.tag).toBe("Loaded");
  expect(r.codes.filter(([s]) => s === "error")).toEqual([
    ["error", "draft.precedence.exception-widens", "/policies/training/exceptions/0/status"],
  ]);
  has(r, "warning", "draft.expires.past", "/expires");
  has(r, "warning", "draft.scope.exception-outside", "/policies/training/exceptions/0/path");
});

test("an exception outside its scope is reported only when its path is literal", () => {
  const ex = (path) => run(base({ policies: { training: { status: "refused", scope: ["/a/**"],
    exceptions: [{ path, status: "refused" }] } } })).codes.filter(([, c]) => c === "draft.scope.exception-outside").length;
  expect(ex("/b")).toBe(1);
  expect(ex("/a/b")).toBe(0);
  expect(ex("/b/**")).toBe(0);
});

test("a clean manifest has no findings", () => {
  expect(run(base()).codes).toEqual([]);
});

test("not JSON", () => {
  const r = run("{");
  expect(r.tag).toBe("Rejected");
  expect(r.codes[0][1]).toBe("json.syntax");
});

test("root must be an object", () => {
  expect(run("[]")).toMatchObject({ tag: "Rejected", codes: [["error", "schema.root.type", ""]] });
});

test("required members", () => {
  const r = run({});
  expect(r.tag).toBe("Rejected");
  has(r, "error", "schema.aibdp_version.required", "");
  has(r, "error", "schema.contact.required", "");
  has(r, "error", "schema.policies.required", "");
});

test("aibdp_version pattern and type", () => {
  has(run(base({ aibdp_version: "v1" })), "error", "schema.aibdp_version.pattern", "/aibdp_version");
  has(run(base({ aibdp_version: "1." })), "error", "schema.aibdp_version.pattern", "/aibdp_version");
  has(run(base({ aibdp_version: 0.2 })), "error", "schema.aibdp_version.type", "/aibdp_version");
  expect(run(base({ aibdp_version: "10.12" })).codes).toEqual([]);
});

test("contact", () => {
  has(run(base({ contact: "policy@example.org" })), "error", "schema.contact.pattern", "/contact");
  has(run(base({ contact: "mailto:" })), "error", "schema.contact.pattern", "/contact");
  has(run(base({ contact: "http://example.org/c" })), "warning", "estate.contact.http", "/contact");
});

test("policies must be a non-empty object", () => {
  has(run(base({ policies: {} })), "error", "schema.policies.min", "/policies");
  has(run(base({ policies: [] })), "error", "schema.policies.type", "/policies");
});

test("policy status", () => {
  has(run(base({ policies: { training: {} } })), "error", "schema.policy.status.required", "/policies/training");
  has(run(base({ policies: { training: { status: "maybe" } } })), "error", "schema.policy.status.enum", "/policies/training/status");
  has(run(base({ policies: { training: { status: 1 } } })), "error", "schema.policy.status.type", "/policies/training/status");
});

test("additional policy members are errors", () => {
  has(run(base({ policies: { training: { status: "allowed", scope: "all", colour: "red" } } })),
    "error", "schema.policy.additional", "/policies/training/colour");
});

test("scope", () => {
  has(run(base({ policies: { training: { status: "allowed", scope: "/docs/**" } } })),
    "error", "schema.policy.scope.const", "/policies/training/scope");
  has(run(base({ policies: { training: { status: "allowed", scope: ["docs/**"] } } })),
    "warning", "draft.scope.pattern-relative", "/policies/training/scope/0");
  has(run(base({ policies: { training: { status: "allowed", scope: [1] } } })),
    "error", "schema.policy.scope.items", "/policies/training/scope/0");
  has(run(base({ policies: { training: { status: "allowed" } } })), "info", "draft.scope.absent", "/policies/training");
});

test("conditions", () => {
  has(run(base({ policies: { training: { status: "conditional", scope: "all" } } })),
    "warning", "schema.policy.conditions.missing", "/policies/training");
  has(run(base({ policies: { training: { status: "allowed", scope: "all", conditions: ["x"] } } })),
    "info", "schema.policy.conditions.unused", "/policies/training/conditions");
});

test("an exception must not widen its policy", () => {
  const p = (outer, inner) => ({ policies: { training: { status: outer, scope: "all", conditions: ["c"],
    exceptions: [{ path: "/x", status: inner }] } } });
  const widens = (o, i) => run(base(p(o, i))).codes.some(([, c]) => c === "draft.precedence.exception-widens");
  const st = ["refused", "conditional", "allowed", "encouraged"];
  const rank = { refused: 0, conditional: 1, allowed: 2, encouraged: 2 };
  for (const o of st) for (const i of st) expect([o, i, widens(o, i)]).toEqual([o, i, rank[i] > rank[o]]);
});

test("exception shape", () => {
  const ex = (e) => base({ policies: { training: { status: "refused", scope: "all", exceptions: e } } });
  has(run(ex({})), "error", "schema.policy.exceptions.type", "/policies/training/exceptions");
  has(run(ex([{ status: "refused" }])), "error", "schema.exception.path.required", "/policies/training/exceptions/0");
  has(run(ex([5])), "error", "schema.exception.type", "/policies/training/exceptions/0");
});

test("unknown categories", () => {
  has(run(base({ policies: { training: { status: "refused", scope: "all" }, translation: { status: "allowed", scope: "all" } } })),
    "warning", "draft.category.unprefixed", "/policies/translation");
  has(run(base({ policies: { "org.example.translation": { status: "allowed", scope: "all" } } })),
    "info", "draft.category.extension", "/policies/org.example.translation");
});

test("JSON Pointer escaping", () => {
  expect(M.pointer_token("a/b~c")).toBe("a~1b~0c");
  has(run(base({ policies: { "a/b": { status: "nope" } } })), "error", "schema.policy.status.enum", "/policies/a~1b/status");
});

test("expires", () => {
  has(run(base({ expires: "2027-02-30" })), "error", "schema.expires.format", "/expires");
  has(run(base({ expires: "2026-01-01T00:00:00Z" })), "warning", "draft.expires.past", "/expires");
  has(run(base({ expires: undefined })), "info", "draft.expires.absent", "");
  for (const ok of ["2027-02-08T23:59:59Z", "2027-02-08t23:59:59.5z", "2027-02-08T23:59:59+01:00"])
    expect([ok, M.is_date_time(ok)]).toEqual([ok, true]);
  for (const bad of ["2027-13-08T00:00:00Z", "2027-02-08 23:59:59Z", "2027-02-08T23:59:59", "2027-02-08T24:00:00Z"])
    expect([bad, M.is_date_time(bad)]).toEqual([bad, false]);
});

test("enforcement and signature", () => {
  has(run(base({ enforcement: { mechanism: "lawsuit" } })), "error", "schema.enforcement.mechanism.enum", "/enforcement/mechanism");
  has(run(base({ enforcement: "430" })), "error", "schema.enforcement.type", "/enforcement");
  has(run(base({ signature: { algorithm: "EdDSA", value: "x" } })), "warning", "draft.signature.removed", "/signature");
  expect(run(base({ enforcement: { mechanism: "http_430" } })).manifest.mechanism).toEqual({ tag: "Some", value: "http_430" });
});

test("unknown top-level members are ignored (forward compatibility)", () => {
  expect(run(base({ "com.example.custom": { a: 1 } })).codes).toEqual([]);
});

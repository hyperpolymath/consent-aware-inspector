// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// src/core/inspector.affine, the boundary every shell calls. Its contract:
// every function returns JSON text carrying "abi" and "result", and never
// throws, whatever it is given.
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as I from "../../build/core/inspector.bun.js";

const dogfood = readFileSync(new URL("./fixtures/caw-dogfood.json", import.meta.url), "utf8");

test("abi version", () => {
  expect(I.abi_version()).toBe("1");
});

test("inspect_manifest on the specification's manifest", () => {
  const r = JSON.parse(I.inspect_manifest(dogfood, "2026-12-01T00:00:00Z"));
  expect(r).toMatchObject({ abi: "1", result: "loaded", summary: { errors: 0, warnings: 0, infos: 2 } });
  expect(r.manifest.policies.map((p) => p.category).sort()).toEqual(
    ["commercial_training", "embedding", "fine_tuning", "generation", "indexing", "question_answering", "summarization", "training"]);
});

test("decide_usage", () => {
  expect(JSON.parse(I.decide_usage(dogfood, "indexing", "/README.adoc")).decision)
    .toEqual({ outcome: "declared", status: "allowed", conditions: [], via: "policy", clamped: false, preference: "y" });
  expect(JSON.parse(I.decide_usage(dogfood, "org.example.x", "/")).decision)
    .toEqual({ outcome: "undeclared", preference: "" });
  expect(JSON.parse(I.decide_usage("[", "training", "/")).result).toBe("rejected");
});

test("check_430 rejects malformed header input without throwing", () => {
  for (const h of ["", "{}", "[1]", '[["a"]]', '[["a",1]]', '[["a","b","c"]]'])
    expect(JSON.parse(I.check_430(430, h, "", "", "/", "")).result).toBe("bad-input");
  expect(JSON.parse(I.check_430(430, "[]", "", "", "/", "")).result).toBe("checked");
});

test("a lone surrogate in any argument is bad-input naming it, never a throw", () => {
  // A JS caller can pass text that is not Unicode scalar text; the boundary
  // checks every string argument (scalar_text) before the core sees it.
  const lone = ["a\ud800b", "\udc00", "x\ud83d", "\ude00\ud83d"];
  const cases = [
    ["text", (s) => I.inspect_manifest(s, "")],
    ["now", (s) => I.inspect_manifest(dogfood, s)],
    ["text", (s) => I.decide_usage(s, "training", "/")],
    ["category", (s) => I.decide_usage(dogfood, s, "/")],
    ["path", (s) => I.decide_usage(dogfood, "training", s)],
    ["headers", (s) => I.check_430(430, s, "", "", "/", "")],
    ["body", (s) => I.check_430(430, "[]", s, "", "/", "")],
    ["category", (s) => I.check_430(430, "[]", "", s, "/", "")],
    ["path", (s) => I.check_430(430, "[]", "", "", s, "")],
    ["manifest_text", (s) => I.check_430(430, "[]", "", "", "/", s)],
  ];
  for (const [argument, call] of cases)
    for (const s of lone)
      expect(JSON.parse(call(s))).toMatchObject({ abi: "1", result: "bad-input", argument });
  // A well-formed astral scalar is text, not bad input.
  expect(JSON.parse(I.decide_usage(dogfood, "training", "/\u{1F600}")).result).toBe("decided");
});

test("check_430 reports an unreadable manifest beside the response findings", () => {
  const r = JSON.parse(I.check_430(430, "[]", "", "training", "/", "{}"));
  expect(r.result).toBe("checked");
  expect(r.manifest_findings.map((f) => f.code)).toContain("schema.policies.required");
});

test("never throws, always returns the envelope (3000 hostile inputs)", () => {
  let seed = 8288;
  const r = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const alphabet = '{}[]":,\\ntrufalsenl0123456789.-eE \t\n/*?#%ab\u0000\ud800é';
  const noise = () => Array.from({ length: Math.floor(r() * 80) }, () => alphabet[Math.floor(r() * alphabet.length)]).join("");
  const mutate = (s) => { const i = Math.floor(r() * s.length); return s.slice(0, i) + noise().slice(0, 3) + s.slice(i + Math.floor(r() * 4)); };
  for (let i = 0; i < 3000; i++) {
    const text = i % 2 ? noise() : mutate(dogfood);
    const path = noise();
    for (const out of [I.inspect_manifest(text, "2026-12-01T00:00:00Z"), I.decide_usage(text, "training", path),
                       I.check_430(430, i % 3 ? "[]" : noise(), noise(), "training", path, i % 4 ? text : "")]) {
      const j = JSON.parse(out);
      expect(j.abi).toBe("1");
      expect(typeof j.result).toBe("string");
    }
  }
});

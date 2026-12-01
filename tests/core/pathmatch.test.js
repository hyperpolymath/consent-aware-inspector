// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// src/core/pathmatch.affine: the draft's examples, a differential test of the
// glob matcher against an independent regular-expression translation, and
// RFC 3986 dot-segment removal against the WHATWG URL parser.
import { test, expect } from "bun:test";
import * as P from "../../build/core/pathmatch.bun.js";

test("draft examples", () => {
  expect(P.glob_match("/docs/*.pdf", "/docs/a.pdf")).toBe(true);
  expect(P.glob_match("/docs/*.pdf", "/docs/x/a.pdf")).toBe(false);
  for (const p of ["/blog/", "/blog/a", "/blog/x/y"]) expect(P.glob_match("/blog/**", p)).toBe(true);
  // Whole-path only: no implicit prefix match.
  expect(P.glob_match("/blog", "/blog/a")).toBe(false);
  expect(P.glob_match("/articles/**", "/articles")).toBe(false);
  // Case-sensitive.
  expect(P.glob_match("/Docs/*", "/docs/a")).toBe(false);
});

// Independent oracle: ** -> .*, * -> [^/]*, everything else literal.
const oracle = (pat, path) => {
  let re = "";
  for (let i = 0; i < pat.length; i++) {
    if (pat[i] === "*" && pat[i + 1] === "*") { re += ".*"; i++; }
    else if (pat[i] === "*") re += "[^/]*";
    else re += pat[i].replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$", "s").test(path);
};

const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test("glob_match agrees with the regex oracle on 5000 random cases", () => {
  const r = rng(430);
  const pick = (alpha, n) => Array.from({ length: n }, () => alpha[Math.floor(r() * alpha.length)]).join("");
  for (let i = 0; i < 5000; i++) {
    const pat = pick(["a", "b", "/", "*", "**", ".", "*"], Math.floor(r() * 8));
    const path = pick(["a", "b", "/", "."], Math.floor(r() * 10));
    expect([pat, path, P.glob_match(pat, path)]).toEqual([pat, path, oracle(pat, path)]);
  }
});

test("a hostile pattern stays linear", () => {
  const pat = "/" + "**a".repeat(40) + "b";
  const path = "/" + "a".repeat(2000);
  const t = performance.now();
  expect(P.glob_match(pat, path)).toBe(false);
  expect(performance.now() - t).toBeLessThan(2000);
});

test("literal_prefix_len", () => {
  expect(P.literal_prefix_len("/docs/*.pdf")).toBe(6);
  expect(P.literal_prefix_len("/a/b")).toBe(4);
  expect(P.literal_prefix_len("**")).toBe(0);
});

test("remove_dot_segments: RFC 3986 §5.2.4 examples", () => {
  expect(P.remove_dot_segments("/a/b/c/./../../g")).toBe("/a/g");
  expect(P.remove_dot_segments("mid/content=5/../6")).toBe("mid/6");
});

test("remove_dot_segments agrees with the WHATWG URL parser", () => {
  const r = rng(3986);
  for (let i = 0; i < 2000; i++) {
    const segs = Array.from({ length: Math.floor(r() * 6) }, () => ["a", "b", ".", "..", ""][Math.floor(r() * 5)]);
    const path = "/" + segs.join("/");
    expect([path, P.remove_dot_segments(path)]).toEqual([path, new URL("https://h" + path).pathname]);
  }
});

test("normalise_path", () => {
  expect(P.normalise_path("")).toBe("/");
  expect(P.normalise_path("/a/../b?x=1#f")).toBe("/b");
  expect(P.normalise_path("/%7euser/%2f%41")).toBe("/~user/%2FA");
  expect(P.normalise_path("/a%2e%2e/b")).toBe("/a../b");
  expect(P.normalise_path("/%zz")).toBe("/%zz");
});

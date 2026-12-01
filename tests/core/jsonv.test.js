// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// Differential test of src/core/jsonv.affine against the host JSON.parse.
// Agreement is checked on a fixed table and on seeded random documents.
// Where jsonv is stricter than JSON.parse by design (duplicate member names,
// unpaired surrogates, nesting beyond 64), the table states it explicitly.
import { test, expect } from "bun:test";
import * as J from "../../build/core/jsonv.bun.js";

// jsonv value -> plain JS value, for comparison with JSON.parse.
const plain = (v) => {
  switch (v.tag) {
    case "JNull": return null;
    case "JBool": case "JNum": case "JStr": return v.value;
    case "JArr": return v.value.map(plain);
    case "JObj": return Object.fromEntries(v.value.map(([k, x]) => [k, plain(x)]));
  }
  throw new Error("unknown tag " + v.tag);
};

const parse = (s) => {
  const r = J.parse_json(s);
  return r.tag === "JsonOk" ? { ok: plain(r.value) } : { err: r.values[0], at: r.values[1] };
};

const agrees = [
  "null", "true", "false", "0", "-0", "1.5", "-12e3", "1E+2", "3.25e-2",
  '""', '"abc"', '"a\\"b\\\\c\\/d"', '"\\b\\f\\n\\r\\t"', '"\\u00e9\\u4e2d"',
  '"\\ud83d\\ude00"', "[]", "[1,2,3]", " [ 1 , [ 2 , [ ] ] ] ", "{}",
  '{"a":1,"b":[true,null],"c":{"d":"e"}}', '\n\t{ "k" : "v" }\r\n',
  '"é中😀"', '{"":0}',
];

for (const s of agrees) {
  test(`agrees with JSON.parse: ${JSON.stringify(s)}`, () => {
    expect(parse(s)).toEqual({ ok: JSON.parse(s) });
  });
}

const rejects = [
  // [input, message, offset]
  ["", "unexpected end of input", 0],
  ["nul", "unexpected token", 0],
  ["01", "trailing characters", 1],
  ["1.", "bad number", 2],
  ["-", "bad number", 1],
  ["1e", "bad number", 2],
  ["+1", "unexpected token", 0],
  ['"abc', "unterminated string", 4],
  ['"a\nb"', "control character in string", 2],
  ['"\\x"', "bad escape", 1],
  ['"\\u12"', "bad \\u escape", 1],
  ["[1,]", "unexpected token", 3],
  ["[1 2]", "expected , or ]", 3],
  ['{"a" 1}', "expected :", 5],
  ["{a:1}", "expected member name", 1],
  ['{"a":1,}', "expected member name", 7],
  ["[1] x", "trailing characters", 4],
  ["'a'", "unexpected token", 0],
  // Stricter than JSON.parse, by design (I-JSON, RFC 7493):
  ['{"a":1,"a":2}', "duplicate member name", 7],
  ['"\\ud800"', "unpaired surrogate", 1],
  ['"\\udc00"', "unpaired surrogate", 1],
  ['"\\ud800\\u0041"', "unpaired surrogate", 1],
];

for (const [s, msg, at] of rejects) {
  test(`rejects ${JSON.stringify(s)} with "${msg}" at ${at}`, () => {
    expect(parse(s)).toEqual({ err: msg, at });
  });
}

test("nesting is capped at 64", () => {
  expect(parse("[".repeat(64) + "]".repeat(64)).ok).toBeDefined();
  expect(parse("[".repeat(65) + "]".repeat(65))).toEqual({ err: "nesting too deep", at: 64 });
});

test("member keeps the last lookup semantics on a unique-key object", () => {
  const r = J.parse_json('{"x":{"y":2}}');
  const x = J.member(r.value, "x");
  expect(x.tag).toBe("Some");
  expect(plain(J.member(x.value, "y").value)).toBe(2);
  expect(J.member(r.value, "z").tag).toBe("None");
});

test("to_text matches JSON.stringify", () => {
  for (const s of agrees) {
    const r = J.parse_json(s);
    expect(J.to_text(r.value)).toBe(JSON.stringify(JSON.parse(s)));
  }
});

// Seeded random documents (mulberry32), compared with JSON.parse after
// JSON.stringify, so every input is valid JSON with unique keys.
const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gen = (r, depth) => {
  const k = Math.floor(r() * (depth > 4 ? 4 : 7));
  switch (k) {
    case 0: return null;
    case 1: return r() < 0.5;
    case 2: return Math.round((r() - 0.5) * 1e6) / (r() < 0.5 ? 1 : 1000);
    case 3: return Array.from({ length: Math.floor(r() * 6) }, () =>
      String.fromCodePoint(Math.floor(r() * 0x2fff) + 1)).join("");
    case 4: case 5: return Array.from({ length: Math.floor(r() * 5) }, () => gen(r, depth + 1));
    default: {
      const o = {};
      for (let i = 0; i < Math.floor(r() * 5); i++) o["k" + i + String.fromCharCode(97 + i)] = gen(r, depth + 1);
      return o;
    }
  }
};

test("500 random documents agree with JSON.parse", () => {
  const r = rng(20261201);
  for (let i = 0; i < 500; i++) {
    const text = JSON.stringify(gen(r, 0), null, i % 3 === 0 ? 2 : undefined);
    expect(parse(text)).toEqual({ ok: JSON.parse(text) });
  }
});

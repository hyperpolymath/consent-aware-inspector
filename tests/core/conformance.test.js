// SPDX-License-Identifier: MPL-2.0
// Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
//
// src/core/conformance.affine and src/core/headers.affine. The first case is the
// worked example of draft-jewell-http-430-consent-required-00 §3.
import { test, expect } from "bun:test";
import * as M from "../../build/core/manifest.bun.js";
import * as C from "../../build/core/conformance.bun.js";
import * as H from "../../build/core/headers.bun.js";

const None = { tag: "None" };
const Some = (value) => ({ tag: "Some", value });
const man = (policies) => {
  const r = M.load_manifest(JSON.stringify({ aibdp_version: "0.2", contact: "mailto:a@b.c", policies }), None);
  return r.values[0];
};
const codes = (fs) => fs.map((f) => [M.severity_name(f.severity), f.code]);

const draftExample = {
  status: 430,
  headers: [
    ["Content-Type", "application/json"],
    ["Link", '<https://example.org/.well-known/aibdp.json>; rel="usage-preferences"'],
    ["Content-Usage", "train-ai=n"],
  ],
  body: '{\n  "refused-category": "train-ai",\n  "preferences": "https://example.org/.well-known/aibdp.json"\n}',
};
const check = (r, category = "", path = "/article", m = None) =>
  codes(C.check_response(r.status, r.headers, r.body, category, path, m));

test("the draft's worked example has only the cache note", () => {
  expect(check(draftExample, "training")).toEqual([["info", "430.cache.implicit"]]);
});

test("the draft's example against a manifest that refuses training", () => {
  const m = man({ training: { status: "refused", scope: "all" } });
  expect(check(draftExample, "training", "/article", Some(m))).toEqual([["info", "430.cache.implicit"]]);
});

test("a non-430 response is not judged", () => {
  expect(check({ ...draftExample, status: 403 })).toEqual([["info", "430.not-430"]]);
});

test("a bare 430 misses each SHOULD", () => {
  expect(check({ status: 430, headers: [], body: "" }, "training")).toEqual([
    ["warning", "430.link.missing"], ["warning", "430.body.missing"], ["info", "430.cache.implicit"],
  ]);
});

test("explicit cache directives and a credential challenge", () => {
  const r = { ...draftExample, headers: [...draftExample.headers, ["Cache-Control", "max-age=300"], ["WWW-Authenticate", "Basic"]] };
  expect(check(r, "training")).toEqual([["warning", "430.auth.challenge"]]);
});

test("a body labelled JSON that is not", () => {
  expect(check({ ...draftExample, body: "{oops" }, "training")).toContainEqual(["warning", "430.body.invalid-json"]);
});

test("a body that does not name the category", () => {
  expect(check({ ...draftExample, body: '{"error":"no"}' }, "training")).toContainEqual(["info", "430.body.no-category"]);
});

test("the response's own Content-Usage permitting the usage", () => {
  const r = { ...draftExample, headers: [["Link", draftExample.headers[1][1]], ["Content-Usage", "train-ai=y, bogus"]] };
  const c = check(r, "training");
  expect(c).toContainEqual(["error", "430.content-usage.permits"]);
  expect(c).toContainEqual(["warning", "430.content-usage.invalid"]);
});

test("a 430 the manifest does not support", () => {
  expect(check(draftExample, "training", "/a", Some(man({ training: { status: "allowed", scope: "all" } }))))
    .toContainEqual(["error", "430.manifest.permits"]);
  expect(check(draftExample, "training", "/a", Some(man({ training: { status: "encouraged", scope: "all" } }))))
    .toContainEqual(["error", "430.manifest.permits"]);
  // Silent manifest, but the response's Content-Usage says n: that is a preference.
  expect(check(draftExample, "summarization", "/a", Some(man({ training: { status: "refused", scope: "all" } }))))
    .toContainEqual(["warning", "430.manifest.silent"]);
  expect(check(draftExample, "training", "/b", Some(man({ training: { status: "refused", scope: ["/a"] } }))))
    .not.toContainEqual(["warning", "430.manifest.silent"]);
});

test("a conditional usage should state its unmet conditions", () => {
  const m = Some(man({ training: { status: "conditional", conditions: ["Attribution required"], scope: "all" } }));
  expect(check(draftExample, "training", "/a", m)).toContainEqual(["warning", "430.conditions.unstated"]);
  const told = { ...draftExample, body: '{"refused-category":"train-ai","unmet":["Attribution required"]}' };
  expect(check(told, "training", "/a", m)).not.toContainEqual(["warning", "430.conditions.unstated"]);
});

test("Link parsing (RFC 8288)", () => {
  const v = '<https://a/p.json>; rel="Usage-Preferences next", <https://b>; rel=next; rel=usage-preferences, <https://c;x>; title="a,b"; rel=usage-preferences';
  expect(H.link_targets(v, "usage-preferences")).toEqual(["https://a/p.json", "https://c;x"]);
  expect(H.link_targets("https://no-brackets; rel=usage-preferences", "usage-preferences")).toEqual([]);
});

test("Content-Usage parsing (RFC 9651 dictionary)", () => {
  expect(H.content_usage("train-ai=n, search=y;q=1")).toEqual([[["train-ai", "n"], ["search", "y"]], []]);
  expect(H.content_usage("train-ai=n, train-ai=y")).toEqual([[["train-ai", "y"]], []]);
  expect(H.content_usage("Train-AI=n, search, x=maybe")).toEqual([[], ["Train-AI=n", "search", "x=maybe"]]);
  expect(H.is_sf_key("*ok.k-1_")).toBe(true);
  expect(H.is_sf_key("1x")).toBe(false);
});

test("field lookup joins repeated fields case-insensitively", () => {
  expect(H.field([["Link", "<a>"], ["LINK", "<b>"]], "link")).toEqual(Some("<a>, <b>"));
  expect(H.field([], "link")).toEqual(None);
});

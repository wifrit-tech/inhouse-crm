import assert from "node:assert/strict";
import test from "node:test";
import { nextFreeSlug, slugify } from "./application-slug.js";

test("slugs are lowercase words joined by hyphens", () => {
  assert.equal(slugify("Gagan Yadav Tokyo High"), "gagan-yadav-tokyo-high");
  assert.equal(slugify("  José  O'Neil / St. Mary's "), "jose-o-neil-st-mary-s");
  assert.equal(slugify("東京"), "application");
  assert.ok(slugify("a".repeat(300)).length <= 80);
});

test("a taken slug gets the next free number", () => {
  assert.equal(nextFreeSlug("asha-tokyo", new Set()), "asha-tokyo");
  assert.equal(nextFreeSlug("asha-tokyo", new Set(["asha-tokyo", "asha-tokyo-2"])), "asha-tokyo-3");
});

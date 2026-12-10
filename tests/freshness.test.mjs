import {test} from "node:test";
import assert from "node:assert/strict";
import {catalogFreshness} from "../web/freshness.js";

test("freshness has the same eight-hour boundary across clients", () => {
  const cutoff="2025-01-01T01:00:00Z";
  assert.equal(catalogFreshness(cutoff, Date.parse("2025-01-01T08:59:59Z")).state,"fresh");
  assert.equal(catalogFreshness(cutoff, Date.parse("2025-01-01T09:00:00Z")).state,"stale");
  assert.equal(catalogFreshness(null).state,"unavailable");
});

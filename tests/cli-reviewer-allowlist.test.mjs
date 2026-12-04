import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedReviewers, parseLoginList } from "../src/shared/headless.ts";

test("no list keeps the contributor ranking", () => {
  assert.deepEqual(allowedReviewers(["wnstck", "ryangoggin"], undefined), ["wnstck", "ryangoggin"]);
  assert.deepEqual(allowedReviewers(["wnstck", "ryangoggin"], []), ["wnstck", "ryangoggin"]);
});

test("a list drops people outside it and keeps ranked list members first", () => {
  const ranked = ["wnstck", "RyanGoggin", "someone"];
  assert.deepEqual(allowedReviewers(ranked, ["wildebeast", "pmonco", "ryangoggin"]).slice(0, 2), ["ryangoggin", "wildebeast"]);
  assert.ok(!allowedReviewers(ranked, ["wildebeast", "pmonco", "ryangoggin"]).includes("wnstck"));
});

test("a list member who is the PR author or the owner is excluded", () => {
  assert.deepEqual(allowedReviewers([], ["wildebeast", "pmonco", "ryangoggin"], ["PMonco"]), ["wildebeast", "ryangoggin"]);
});

test("login lists parse commas, spaces and @", () => {
  assert.deepEqual(parseLoginList("wildebeast,  pmonco, @ryangoggin"), ["wildebeast", "pmonco", "ryangoggin"]);
  assert.deepEqual(parseLoginList(""), []);
});

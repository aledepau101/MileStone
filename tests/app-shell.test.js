const test = require("node:test");
const assert = require("node:assert/strict");
const { getInitial } = require("../js/app-shell.js");

test("gets the uppercase initial from a normal name", () => {
  assert.equal(getInitial({ name: "Alex Morgan", email: "alex@example.com" }), "A");
});

test("uppercases a lowercase name initial", () => {
  assert.equal(getInitial({ name: "jordan" }), "J");
});

test("ignores leading spaces in a name", () => {
  assert.equal(getInitial({ name: "   Morgan" }), "M");
});

test("returns the fallback for an empty name", () => {
  assert.equal(getInitial({ name: "" }), "?");
});

test("returns the fallback for a missing user", () => {
  assert.equal(getInitial(), "?");
});

test("falls back to the email initial when the name is empty", () => {
  assert.equal(getInitial({ name: "", email: "student@example.com" }), "S");
});

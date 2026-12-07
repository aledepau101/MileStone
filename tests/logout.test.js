"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { shouldCompleteLogout } = require("../js/logout.js");

test("completes logout after a successful 204 response", () => {
  assert.equal(shouldCompleteLogout({ ok: true, status: 204 }), true);
});

test("treats a 401 response as already logged out", () => {
  assert.equal(shouldCompleteLogout({ ok: false, status: 401 }), true);
});

test("does not complete logout after a 500 response", () => {
  assert.equal(shouldCompleteLogout({ ok: false, status: 500 }), false);
});

test("does not complete logout when a network failure leaves no response", () => {
  assert.equal(shouldCompleteLogout(undefined), false);
});

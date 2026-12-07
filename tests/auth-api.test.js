"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const app = require("../server");
const prisma = require("../src/db");
const {
  SESSION_COOKIE,
  createSession,
  destroySession,
  getUserId,
  parseCookies,
} = require("../src/sessions");

const runStamp = `${Date.now()}-${process.pid}`;
const createdEmails = [];
const sessionIds = new Set();
let server;
let base;
let loginFixture;

function trackSession(response) {
  const sessionId = parseCookies(response.headers.get("set-cookie"))[SESSION_COOKIE];
  if (sessionId) {
    sessionIds.add(sessionId);
  }
}

test.before(async () => {
  const email = `auth-login-${runStamp}@test.local`;
  createdEmails.push(email);
  loginFixture = {
    email,
    password: "AuthTestPassword9",
  };
  const passwordHash = await bcrypt.hash(loginFixture.password, 10);
  await prisma.user.create({
    data: {
      name: "Auth Test Login",
      email,
      passwordHash,
      role: "student",
    },
  });

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("listening", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  sessionIds.forEach((sessionId) => destroySession(sessionId));
  try {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
        if (typeof server.closeAllConnections === "function") {
          server.closeAllConnections();
        }
      });
    }
    await prisma.$disconnect();
  }
});

test("signup always stores student regardless of the supplied role", async () => {
  const roleCases = [
    ["advisor", "advisor"],
    ["missing", undefined],
    ["non-string", { role: "advisor" }],
    ["admin", "admin"],
    ["garbage", "garbage"],
  ];

  for (const [label, role] of roleCases) {
    const email = `auth-signup-${runStamp}-${label}@test.local`;
    createdEmails.push(email);
    const body = {
      name: "Auth Test Signup",
      email,
      password: "AuthTestPassword9",
    };
    if (role !== undefined) {
      body.role = role;
    }

    const response = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    trackSession(response);

    assert.equal(response.status, 201);
    const responseBody = await response.json();
    assert.equal(responseBody.role, "student");
    assert.equal(Object.hasOwn(responseBody, "password"), false);
    assert.equal(Object.hasOwn(responseBody, "passwordHash"), false);

    const storedUser = await prisma.user.findUnique({ where: { email } });
    assert.ok(storedUser);
    assert.equal(storedUser.role, "student");
  }
});

test("login still checks a role when the request includes one", async () => {
  const accepted = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: loginFixture.email,
      password: loginFixture.password,
      role: "student",
    }),
  });
  trackSession(accepted);
  assert.equal(accepted.status, 200);

  const rejected = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: loginFixture.email,
      password: loginFixture.password,
      role: "advisor",
    }),
  });
  assert.equal(rejected.status, 401);
});

test("logout destroys the session and expires its cookie", async () => {
  const sessionId = createSession(`logout-test-${runStamp}`);
  sessionIds.add(sessionId);

  const response = await fetch(`${base}/api/auth/logout`, {
    method: "POST",
    headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
  });

  assert.equal(response.status, 204);
  assert.equal(getUserId(sessionId), null);
  const clearedCookie = response.headers.get("set-cookie");
  assert.ok(clearedCookie);
  assert.equal(parseCookies(clearedCookie)[SESSION_COOKIE], "");
  assert.match(clearedCookie, /Expires=Thu, 01 Jan 1970/i);
});

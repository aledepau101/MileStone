"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const sessionToUser = require("../src/middleware/sessionToUser");
const {
  SESSION_COOKIE,
  createSession,
  destroySession,
} = require("../src/sessions");
const milestonesRouter = require("../src/routes/milestones");

const createMilestonesRouter = milestonesRouter.createMilestonesRouter;

let server;
let base;
let fakeDatabase;
let sessionIds;

function createFakeDatabase() {
  const projects = [
    { id: "project-a", userId: "user-a", finalDeadline: "2026-12-30" },
    { id: "project-b", userId: "user-b", finalDeadline: "2026-12-30" },
  ];
  const milestones = [
    {
      id: "milestone-a",
      thesisProjectId: "project-a",
      name: "Research Proposal",
      targetDate: "2026-12-20",
    },
    {
      id: "milestone-b",
      thesisProjectId: "project-b",
      name: "Literature Review",
      targetDate: "2026-12-20",
    },
  ];
  const tasks = [
    {
      id: "task-a",
      milestoneId: "milestone-a",
      name: "Draft proposal",
      dueDate: "2026-12-19",
      completed: false,
    },
    {
      id: "task-b",
      milestoneId: "milestone-a",
      name: "Finalize outline",
      dueDate: "2026-12-20",
      completed: true,
    },
  ];
  const calls = [];

  const prisma = {
    thesisProject: {
      findUnique: async (args) => {
        calls.push({ operation: "thesisProject.findUnique", args });
        const project = projects.find((item) => item.userId === args.where.userId);
        return project
          ? { id: project.id, finalDeadline: project.finalDeadline }
          : null;
      },
    },
    milestone: {
      findFirst: async (args) => {
        calls.push({ operation: "milestone.findFirst", args });
        const milestone = milestones.find(
          (item) =>
            item.id === args.where.id &&
            item.thesisProjectId === args.where.thesisProjectId
        );
        return milestone ? { ...milestone } : null;
      },
      updateMany: async (args) => {
        calls.push({ operation: "milestone.updateMany", args });
        const milestone = milestones.find(
          (item) =>
            item.id === args.where.id &&
            item.thesisProjectId === args.where.thesisProjectId
        );
        if (!milestone) {
          return { count: 0 };
        }
        Object.assign(milestone, args.data);
        return { count: 1 };
      },
    },
  };

  prisma.$transaction = async (callback) => {
    calls.push({ operation: "$transaction" });
    return callback(prisma);
  };
  prisma.$queryRawUnsafe = async (query, ...values) => {
    calls.push({ operation: "$queryRawUnsafe", query, values });
    if (query.includes("FROM `Milestone`")) {
      const milestone = milestones.find(
        (item) =>
          item.id === values[0] &&
          item.thesisProjectId === values[1]
      );
      return milestone
        ? [{
          id: milestone.id,
          targetDate: milestone.targetDate,
          thesisProjectId: milestone.thesisProjectId,
        }]
        : [];
    }
    if (query.includes("FROM `Task`")) {
      return tasks
        .filter((task) =>
          task.milestoneId === values[0] && task.dueDate > values[1]
        )
        .sort((first, second) =>
          first.dueDate.localeCompare(second.dueDate) ||
          first.name.localeCompare(second.name)
        )
        .map(({ name, dueDate }) => ({ name, dueDate }));
    }
    return [];
  };

  return { calls, milestones, prisma, tasks };
}

function userHeaders(userId) {
  const headers = { "Content-Type": "application/json" };
  if (userId) {
    const sessionId = createSession(userId);
    sessionIds.add(sessionId);
    headers.Cookie = `${SESSION_COOKIE}=${sessionId}`;
  }
  return headers;
}

function send(path, userId, body) {
  return fetch(base + path, {
    method: "PUT",
    headers: userHeaders(userId),
    body: JSON.stringify(body),
  });
}

test.beforeEach(async () => {
  fakeDatabase = createFakeDatabase();
  sessionIds = new Set();

  const app = express();
  app.use(express.json());
  app.use(sessionToUser);
  app.use("/api/milestones", createMilestonesRouter(fakeDatabase.prisma));

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("listening", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterEach(async () => {
  sessionIds.forEach((sessionId) => destroySession(sessionId));
  if (!server) {
    return;
  }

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
  server = null;
});

test("rejects an earlier milestone date and reports incomplete and completed task conflicts", async () => {
  const response = await send("/api/milestones/milestone-a", "user-a", {
    name: "Research Proposal",
    targetDate: "2026-12-18",
  });

  assert.equal(response.status, 400);
  const data = await response.json();
  assert.match(data.error, /task due date/i);
  assert.deepEqual(data.conflicts, [
    { name: "Draft proposal", dueDate: "2026-12-19" },
    { name: "Finalize outline", dueDate: "2026-12-20" },
  ]);
  assert.equal(fakeDatabase.milestones[0].targetDate, "2026-12-20");

  const lock = fakeDatabase.calls.find(
    (call) => call.operation === "$queryRawUnsafe"
  );
  assert.match(
    lock.query,
    /SELECT id, targetDate, thesisProjectId FROM `Milestone` WHERE id = \? AND thesisProjectId = \? FOR UPDATE/
  );
  assert.deepEqual(lock.values, ["milestone-a", "project-a"]);
  const taskRead = fakeDatabase.calls.find(
    (call) =>
      call.operation === "$queryRawUnsafe" &&
      call.query.includes("FROM `Task`")
  );
  assert.match(taskRead.query, /dueDate > \? .* FOR UPDATE/);
  assert.deepEqual(taskRead.values, ["milestone-a", "2026-12-18"]);
});

test("allows a milestone date on or after every associated task due date", async () => {
  const response = await send("/api/milestones/milestone-a", "user-a", {
    name: "Updated Proposal",
    targetDate: "2026-12-21",
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    id: "milestone-a",
    name: "Updated Proposal",
    targetDate: "2026-12-21",
  });
  assert.equal(fakeDatabase.milestones[0].targetDate, "2026-12-21");
});

test("does not allow another user to update the milestone", async () => {
  const response = await send("/api/milestones/milestone-a", "user-b", {
    name: "Unauthorized update",
    targetDate: "2026-12-21",
  });

  assert.equal(response.status, 404);
  assert.equal(fakeDatabase.milestones[0].name, "Research Proposal");
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "$transaction"),
    false
  );
});

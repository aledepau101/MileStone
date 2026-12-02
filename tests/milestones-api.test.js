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
      id: "milestone-c",
      thesisProjectId: "project-a",
      name: "Analysis",
      targetDate: "2026-12-22",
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
    {
      id: "task-c",
      milestoneId: "milestone-c",
      name: "Analyze findings",
      dueDate: "2026-12-21",
      completed: false,
    },
  ];
  const calls = [];
  let failNextTaskRead = false;

  function matchesTaskWhere(task, where) {
    if (where.milestoneId && task.milestoneId !== where.milestoneId) {
      return false;
    }

    const userId = where.milestone &&
      where.milestone.is &&
      where.milestone.is.thesisProject &&
      where.milestone.is.thesisProject.is &&
      where.milestone.is.thesisProject.is.userId;
    if (!userId) {
      return true;
    }

    const taskMilestone = milestones.find(
      (item) => item.id === task.milestoneId
    );
    const project = projects.find(
      (item) => item.id === taskMilestone?.thesisProjectId
    );
    return project?.userId === userId;
  }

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
    task: {
      updateMany: async (args) => {
        calls.push({ operation: "task.updateMany", args });
        const matchingTasks = tasks.filter((task) =>
          matchesTaskWhere(task, args.where)
        );
        matchingTasks.forEach((task) => {
          Object.assign(task, args.data);
        });
        return { count: matchingTasks.length };
      },
      findMany: async (args) => {
        calls.push({ operation: "task.findMany", args });
        if (failNextTaskRead) {
          failNextTaskRead = false;
          throw new Error("Simulated task read failure.");
        }
        return tasks
          .filter((task) => matchesTaskWhere(task, args.where))
          .sort((first, second) =>
            first.dueDate.localeCompare(second.dueDate) ||
            first.id.localeCompare(second.id)
          )
          .map(({ id, name, dueDate, completed, milestoneId }) => ({
            id,
            name,
            dueDate,
            completed,
            milestoneId,
          }));
      },
    },
  };

  prisma.$transaction = async (callback) => {
    calls.push({ operation: "$transaction" });
    const milestonesBefore = milestones.map((item) => ({ ...item }));
    const tasksBefore = tasks.map((item) => ({ ...item }));
    try {
      return await callback(prisma);
    } catch (error) {
      milestones.splice(0, milestones.length, ...milestonesBefore);
      tasks.splice(0, tasks.length, ...tasksBefore);
      throw error;
    }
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

  return {
    calls,
    failTaskRead: () => {
      failNextTaskRead = true;
    },
    milestones,
    prisma,
    tasks,
  };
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

function send(path, userId, body, method = "PUT") {
  return fetch(base + path, {
    method,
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

test("completes and un-completes all owned tasks for a milestone", async () => {
  const path = "/api/milestones/milestone-a/tasks/completion";

  const completeResponse = await send(
    path,
    "user-a",
    { completed: true },
    "PATCH"
  );
  assert.equal(completeResponse.status, 200);
  const completedTasks = await completeResponse.json();
  assert.deepEqual(completedTasks.map((task) => task.id), ["task-a", "task-b"]);
  assert.ok(completedTasks.every((task) => task.completed));
  assert.equal(
    fakeDatabase.tasks.find((task) => task.id === "task-c").completed,
    false
  );

  const incompleteResponse = await send(
    path,
    "user-a",
    { completed: false },
    "PATCH"
  );
  assert.equal(incompleteResponse.status, 200);
  const incompleteTasks = await incompleteResponse.json();
  assert.deepEqual(incompleteTasks.map((task) => task.id), ["task-a", "task-b"]);
  assert.ok(incompleteTasks.every((task) => !task.completed));
  assert.equal(
    fakeDatabase.tasks.find((task) => task.id === "task-c").completed,
    false
  );

  const update = fakeDatabase.calls.find(
    (call) => call.operation === "task.updateMany"
  );
  assert.deepEqual(update.args.where, {
    milestoneId: "milestone-a",
    milestone: {
      is: { thesisProject: { is: { userId: "user-a" } } },
    },
  });
  const milestoneLock = fakeDatabase.calls.find(
    (call) =>
      call.operation === "$queryRawUnsafe" &&
      call.query.includes("FROM `Milestone`")
  );
  assert.match(milestoneLock.query, /WHERE id = \? AND thesisProjectId = \? FOR UPDATE/);
  assert.deepEqual(milestoneLock.values, ["milestone-a", "project-a"]);
  assert.equal(
    fakeDatabase.calls.filter((call) => call.operation === "$transaction").length,
    2
  );
});

test("allows a zero-task milestone bulk update without marking other tasks", async () => {
  const response = await send(
    "/api/milestones/milestone-b/tasks/completion",
    "user-b",
    { completed: true },
    "PATCH"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  assert.deepEqual(
    fakeDatabase.tasks.map((task) => [task.id, task.completed]),
    [["task-a", false], ["task-b", true], ["task-c", false]]
  );
});

test("rejects invalid and unauthenticated bulk completion requests before task updates", async () => {
  const path = "/api/milestones/milestone-a/tasks/completion";
  for (const body of [{ completed: "true" }, {}]) {
    const response = await send(path, "user-a", body, "PATCH");
    assert.equal(response.status, 400);
    assert.ok((await response.json()).errors.completed);
  }
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.updateMany"),
    false
  );

  const unauthenticated = await send(path, null, { completed: true }, "PATCH");
  assert.equal(unauthenticated.status, 401);
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.updateMany"),
    false
  );
});

test("does not update a milestone owned by another user", async () => {
  const response = await send(
    "/api/milestones/milestone-a/tasks/completion",
    "user-b",
    { completed: true },
    "PATCH"
  );

  assert.equal(response.status, 404);
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.updateMany"),
    false
  );
  assert.deepEqual(
    fakeDatabase.tasks.map((task) => [task.id, task.completed]),
    [["task-a", false], ["task-b", true], ["task-c", false]]
  );
});

test("rolls back every task update when the bulk transaction fails", async () => {
  fakeDatabase.failTaskRead();
  const originalError = console.error;
  console.error = () => {};

  let response;
  try {
    response = await send(
      "/api/milestones/milestone-a/tasks/completion",
      "user-a",
      { completed: true },
      "PATCH"
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 500);
  assert.deepEqual(
    fakeDatabase.tasks.map((task) => [task.id, task.completed]),
    [["task-a", false], ["task-b", true], ["task-c", false]]
  );
});

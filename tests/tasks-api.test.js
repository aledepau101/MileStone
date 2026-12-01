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
const tasksRouter = require("../src/routes/tasks");

const createTasksRouter = tasksRouter.createTasksRouter;

let server;
let base;
let fakeDatabase;
let sessionIds;

function createFakeDatabase() {
  const milestones = [
    {
      id: "milestone-a",
      name: "Research Proposal",
      targetDate: "2026-12-15",
      ownerId: "user-a",
      thesisProjectId: "project-a",
    },
    {
      id: "milestone-b",
      name: "Literature Review",
      targetDate: "2026-12-20",
      ownerId: "user-b",
      thesisProjectId: "project-b",
    },
  ];
  const tasks = [
    {
      id: "task-a",
      name: "Draft proposal",
      dueDate: "2026-12-10",
      completed: false,
      milestoneId: "milestone-a",
    },
    {
      id: "task-b",
      name: "Read articles",
      dueDate: "2026-12-12",
      completed: false,
      milestoneId: "milestone-b",
    },
  ];
  const calls = [];
  let nextTaskId = 1;

  function getMilestoneOwner(milestoneId) {
    const milestone = milestones.find((item) => item.id === milestoneId);
    return milestone ? milestone.ownerId : null;
  }

  function getRequestedUserId(where) {
    return where &&
      where.milestone &&
      where.milestone.is &&
      where.milestone.is.thesisProject &&
      where.milestone.is.thesisProject.is &&
      where.milestone.is.thesisProject.is.userId;
  }

  function matchesTaskWhere(task, where) {
    if (where.id && task.id !== where.id) {
      return false;
    }
    if (where.milestoneId && task.milestoneId !== where.milestoneId) {
      return false;
    }

    if (where.dueDate && where.dueDate.gt && task.dueDate <= where.dueDate.gt) {
      return false;
    }

    const requestedUserId = getRequestedUserId(where);
    return !requestedUserId ||
      getMilestoneOwner(task.milestoneId) === requestedUserId;
  }

  function includeMilestone(task) {
    const milestone = milestones.find((item) => item.id === task.milestoneId);
    if (!milestone) {
      return null;
    }
    return {
      ...task,
      milestone: {
        id: milestone.id,
        name: milestone.name,
        targetDate: milestone.targetDate,
      },
    };
  }

  const prisma = {
    milestone: {
      findFirst: async (args) => {
        calls.push({ operation: "milestone.findFirst", args });
        const userId = args.where.thesisProject.is.userId;
        const milestone = milestones.find(
          (item) => item.id === args.where.id && item.ownerId === userId
        );
        return milestone
          ? {
            id: milestone.id,
            targetDate: milestone.targetDate,
            thesisProjectId: milestone.thesisProjectId,
          }
          : null;
      },
    },
    task: {
      findMany: async (args) => {
        calls.push({ operation: "task.findMany", args });
        return tasks
          .filter((task) => matchesTaskWhere(task, args.where))
          .sort((first, second) =>
            first.dueDate.localeCompare(second.dueDate) ||
            first.id.localeCompare(second.id)
          )
          .map((task) => args.select
            ? {
              name: task.name,
              dueDate: task.dueDate,
            }
            : includeMilestone(task));
      },
      create: async (args) => {
        calls.push({ operation: "task.create", args });
        const task = {
          id: `task-new-${nextTaskId}`,
          ...args.data,
          completed: false,
        };
        nextTaskId += 1;
        tasks.push(task);
        return includeMilestone(task);
      },
      updateMany: async (args) => {
        calls.push({ operation: "task.updateMany", args });
        const task = tasks.find((item) => matchesTaskWhere(item, args.where));
        if (!task) {
          return { count: 0 };
        }
        task.completed = args.data.completed;
        return { count: 1 };
      },
      findFirst: async (args) => {
        calls.push({ operation: "task.findFirst", args });
        const task = tasks.find((item) => matchesTaskWhere(item, args.where));
        return task ? includeMilestone(task) : null;
      },
      deleteMany: async (args) => {
        calls.push({ operation: "task.deleteMany", args });
        const index = tasks.findIndex((task) => matchesTaskWhere(task, args.where));
        if (index < 0) {
          return { count: 0 };
        }
        tasks.splice(index, 1);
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

function send(path, userId, method = "GET", body) {
  const options = {
    method,
    headers: userHeaders(userId),
  };
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  return fetch(base + path, options);
}

test.beforeEach(async () => {
  fakeDatabase = createFakeDatabase();
  sessionIds = new Set();

  const app = express();
  app.use(express.json());
  app.use(sessionToUser);
  app.use("/api/tasks", createTasksRouter(fakeDatabase.prisma));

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

test("creates a task and associates it with the requested milestone", async () => {
  const response = await send("/api/tasks", "user-a", "POST", {
    name: "  Draft presentation  ",
    dueDate: "2026-12-10",
    milestoneId: "milestone-a",
  });

  assert.equal(response.status, 201);
  const task = await response.json();
  assert.equal(task.name, "Draft presentation");
  assert.equal(task.dueDate, "2026-12-10");
  assert.equal(task.milestoneId, "milestone-a");
  assert.equal(task.milestone.name, "Research Proposal");

  const milestoneLookup = fakeDatabase.calls.find(
    (call) => call.operation === "milestone.findFirst"
  );
  assert.deepEqual(milestoneLookup.args.where, {
    id: "milestone-a",
    thesisProject: { is: { userId: "user-a" } },
  });
  const taskCreation = fakeDatabase.calls.find(
    (call) => call.operation === "task.create"
  );
  assert.deepEqual(taskCreation.args.data, {
    name: "Draft presentation",
    dueDate: "2026-12-10",
    milestoneId: "milestone-a",
  });
});

test("rejects empty and whitespace-only task names before database access", async () => {
  for (const name of ["", "   "]) {
    const response = await send("/api/tasks", "user-a", "POST", {
      name,
      dueDate: "2026-12-10",
      milestoneId: "milestone-a",
    });

    assert.equal(response.status, 400);
    assert.ok((await response.json()).errors.name);
  }
  assert.equal(fakeDatabase.calls.length, 0);
});

test("rejects malformed, impossible, and missing due dates before database access", async () => {
  for (const dueDate of ["2026-02-30", "12/10/2026", undefined]) {
    const body = { name: "Valid task", milestoneId: "milestone-a" };
    if (dueDate !== undefined) {
      body.dueDate = dueDate;
    }

    const response = await send("/api/tasks", "user-a", "POST", body);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).errors.dueDate);
  }
  assert.equal(fakeDatabase.calls.length, 0);
});

test("updates completion and allows a completed task to be marked incomplete", async () => {
  for (const completed of [true, false]) {
    const response = await send(
      "/api/tasks/task-a",
      "user-a",
      "PATCH",
      { completed }
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).completed, completed);
    assert.equal(
      fakeDatabase.tasks.find((task) => task.id === "task-a").completed,
      completed
    );
  }

  const updates = fakeDatabase.calls.filter(
    (call) => call.operation === "task.updateMany"
  );
  assert.equal(updates.length, 2);
  updates.forEach((call) => {
    assert.deepEqual(call.args.where, {
      id: "task-a",
      milestone: {
        is: { thesisProject: { is: { userId: "user-a" } } },
      },
    });
  });
});

test("rejects invalid completion values before database access", async () => {
  for (const body of [
    { completed: "true" },
    { completed: 1 },
    { completed: null },
    undefined,
  ]) {
    const response = await send("/api/tasks/task-a", "user-a", "PATCH", body);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).errors.completed);
  }
  assert.equal(fakeDatabase.calls.length, 0);
});

test("rejects unauthenticated task requests before database access", async () => {
  const requests = [
    ["/api/tasks", "GET"],
    ["/api/tasks", "POST", {
      name: "Task",
      dueDate: "2026-12-10",
      milestoneId: "milestone-a",
    }],
    ["/api/tasks/task-a", "PATCH", { completed: true }],
  ];

  for (const [path, method, body] of requests) {
    const response = await send(path, null, method, body);
    assert.equal(response.status, 401, `${method} ${path}`);
  }
  assert.equal(fakeDatabase.calls.length, 0);
});

test("scopes task reads and updates to the authenticated user's milestones", async () => {
  const listResponse = await send("/api/tasks", "user-a");
  assert.equal(listResponse.status, 200);
  const tasks = await listResponse.json();
  assert.deepEqual(tasks.map((task) => task.id), ["task-a"]);

  const listQuery = fakeDatabase.calls.find(
    (call) => call.operation === "task.findMany"
  );
  assert.deepEqual(listQuery.args.where, {
    milestone: {
      is: { thesisProject: { is: { userId: "user-a" } } },
    },
  });

  const foreignTaskUpdate = await send(
    "/api/tasks/task-b",
    "user-a",
    "PATCH",
    { completed: true }
  );
  assert.equal(foreignTaskUpdate.status, 404);
  assert.equal(
    fakeDatabase.tasks.find((task) => task.id === "task-b").completed,
    false
  );

  const updateQuery = fakeDatabase.calls.find(
    (call) => call.operation === "task.updateMany"
  );
  assert.deepEqual(updateQuery.args.where, {
    id: "task-b",
    milestone: {
      is: { thesisProject: { is: { userId: "user-a" } } },
    },
  });

  const foreignMilestoneTask = await send("/api/tasks", "user-a", "POST", {
    name: "Unauthorized association",
    dueDate: "2026-12-11",
    milestoneId: "milestone-b",
  });
  assert.equal(foreignMilestoneTask.status, 404);
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.create"),
    false
  );
});

test("rejects a task due after its milestone target date", async () => {
  const response = await send("/api/tasks", "user-a", "POST", {
    name: "Late task",
    dueDate: "2026-12-16",
    milestoneId: "milestone-a",
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).errors.dueDate, /on or before/i);
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.create"),
    false
  );
});

test("accepts a task due on its milestone target date", async () => {
  const response = await send("/api/tasks", "user-a", "POST", {
    name: "Due on target",
    dueDate: "2026-12-15",
    milestoneId: "milestone-a",
  });

  assert.equal(response.status, 201);
  assert.equal((await response.json()).dueDate, "2026-12-15");
  const lock = fakeDatabase.calls.find(
    (call) => call.operation === "$queryRawUnsafe"
  );
  assert.match(lock.query, /WHERE id = \? AND thesisProjectId = \? FOR UPDATE/);
  assert.deepEqual(lock.values, ["milestone-a", "project-a"]);
});

test("accepts a task due before its milestone target date", async () => {
  const response = await send("/api/tasks", "user-a", "POST", {
    name: "Due before target",
    dueDate: "2026-12-14",
    milestoneId: "milestone-a",
  });

  assert.equal(response.status, 201);
  assert.equal((await response.json()).dueDate, "2026-12-14");
});

test("rechecks the milestone date after acquiring its transaction lock", async () => {
  const originalTransaction = fakeDatabase.prisma.$transaction;
  fakeDatabase.prisma.$transaction = async (callback) => {
    fakeDatabase.milestones[0].targetDate = "2026-12-12";
    return originalTransaction(callback);
  };

  const response = await send("/api/tasks", "user-a", "POST", {
    name: "Date changed concurrently",
    dueDate: "2026-12-13",
    milestoneId: "milestone-a",
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).errors.dueDate, /on or before/i);
  assert.equal(
    fakeDatabase.calls.some((call) => call.operation === "task.create"),
    false
  );
});

test("deletes an owned task using the ownership-scoped query", async () => {
  const response = await send("/api/tasks/task-a", "user-a", "DELETE");

  assert.equal(response.status, 204);
  assert.equal(fakeDatabase.tasks.some((task) => task.id === "task-a"), false);
  const deletion = fakeDatabase.calls.find(
    (call) => call.operation === "task.deleteMany"
  );
  assert.deepEqual(deletion.args.where, {
    id: "task-a",
    milestone: {
      is: { thesisProject: { is: { userId: "user-a" } } },
    },
  });
});

test("returns 404 when deleting a nonexistent task", async () => {
  const response = await send("/api/tasks/missing-task", "user-a", "DELETE");

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Task not found." });
});

test("prevents deleting another user's task", async () => {
  const response = await send("/api/tasks/task-b", "user-a", "DELETE");

  assert.equal(response.status, 404);
  assert.ok(fakeDatabase.tasks.some((task) => task.id === "task-b"));
});

test("rejects unauthenticated task deletion before database access", async () => {
  const response = await send("/api/tasks/task-a", null, "DELETE");

  assert.equal(response.status, 401);
  assert.equal(fakeDatabase.calls.length, 0);
});

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateProgress,
  getMilestoneStatuses,
  getNextDeadline,
  getTaskCompletionState,
} = require("../js/progress-logic.js");

const today = "2026-11-30";

function milestone(id, targetDate = "2026-12-10") {
  return { id, name: `Milestone ${id}`, targetDate };
}

function task(id, milestoneId, dueDate, completed = false) {
  return { id, milestoneId, name: `Task ${id}`, dueDate, completed };
}

test("derives checked, unchecked, indeterminate, and disabled task completion states", () => {
  assert.deepEqual(getTaskCompletionState([]), {
    checked: false,
    indeterminate: false,
    disabled: true,
  });
  assert.deepEqual(getTaskCompletionState([
    task("a", "m1", "2026-12-01"),
    task("b", "m1", "2026-12-02"),
  ]), {
    checked: false,
    indeterminate: false,
    disabled: false,
  });
  assert.deepEqual(getTaskCompletionState([
    task("a", "m1", "2026-12-01", true),
    task("b", "m1", "2026-12-02"),
  ]), {
    checked: false,
    indeterminate: true,
    disabled: false,
  });
  assert.deepEqual(getTaskCompletionState([
    task("a", "m1", "2026-12-01", true),
    task("b", "m1", "2026-12-02", true),
  ]), {
    checked: true,
    indeterminate: false,
    disabled: false,
  });
});

test("returns zero progress and keeps milestones without tasks in progress", () => {
  const result = calculateProgress(
    [milestone("empty")],
    [],
    today
  );

  assert.equal(result.percentage, 0);
  assert.equal(result.completedTasks, 0);
  assert.equal(result.totalTasks, 0);
  assert.deepEqual(result.timeline.map((item) => item.status), ["In progress"]);
  assert.equal(result.completedMilestones, 0);
  assert.equal(result.status, "On track");
  assert.equal(result.nextDeadline, null);
});

test("rounds completed-task percentages to the nearest whole number", () => {
  const items = [
    task("a", "m1", "2026-12-01", true),
    task("b", "m1", "2026-12-02"),
    task("c", "m1", "2026-12-03"),
  ];

  assert.equal(calculateProgress([milestone("m1")], items, today).percentage, 33);
  assert.equal(
    calculateProgress([milestone("m1")], items.map((item, index) => (
      index < 2 ? { ...item, completed: true } : item
    )), today).percentage,
    67
  );
});

test("calculates progress for partially completed and fully completed tasks", () => {
  const items = [
    task("a", "m1", "2026-12-01", true),
    task("b", "m1", "2026-12-02"),
  ];

  const partial = calculateProgress([milestone("m1")], items, today);
  assert.equal(partial.percentage, 50);
  assert.equal(partial.completedTasks, 1);
  assert.equal(partial.totalTasks, 2);

  const complete = calculateProgress(
    [milestone("m1")],
    items.map((item) => ({ ...item, completed: true })),
    today
  );
  assert.equal(complete.percentage, 100);
  assert.equal(complete.completedTasks, 2);
});

test("recalculates when a task is completed and un-completed", () => {
  const items = [task("a", "m1", "2026-12-01")];
  const completed = items.map((item) => ({ ...item, completed: true }));

  assert.equal(calculateProgress([milestone("m1")], completed, today).percentage, 100);
  assert.equal(calculateProgress([milestone("m1")], items, today).percentage, 0);
  assert.equal(items[0].completed, false);
});

test("derives completed milestone count from the timeline statuses", () => {
  const milestones = [
    milestone("done"),
    milestone("partial"),
    milestone("empty"),
  ];
  const items = [
    task("a", "done", "2026-12-01", true),
    task("b", "done", "2026-12-02", true),
    task("c", "partial", "2026-12-03", true),
    task("d", "partial", "2026-12-04"),
  ];

  const result = calculateProgress(milestones, items, today);
  assert.deepEqual(result.timeline.map((item) => item.status), [
    "Done",
    "In progress",
    "In progress",
  ]);
  assert.equal(
    result.completedMilestones,
    result.timeline.filter((item) => item.status === "Done").length
  );
  assert.equal(result.completedMilestones, 1);
  assert.equal(result.totalMilestones, 3);
});

test("reports Behind for an overdue incomplete task", () => {
  const result = calculateProgress(
    [milestone("m1")],
    [task("late", "m1", "2026-11-29")],
    today
  );

  assert.equal(result.status, "Behind");
});

test("reports Behind for an overdue unfinished milestone with no tasks", () => {
  const result = calculateProgress(
    [milestone("late", "2026-11-29")],
    [],
    today
  );

  assert.equal(result.timeline[0].status, "In progress");
  assert.equal(result.status, "Behind");
});

test("does not report completed overdue tasks or milestones as Behind", () => {
  const result = calculateProgress(
    [milestone("done", "2026-11-29")],
    [task("completed-late", "done", "2026-11-28", true)],
    today
  );

  assert.equal(result.timeline[0].status, "Done");
  assert.equal(result.status, "On track");
});

test("treats items due today as not overdue and as upcoming", () => {
  const result = calculateProgress(
    [milestone("m1", today)],
    [task("today", "m1", today)],
    today
  );

  assert.equal(result.status, "On track");
  assert.equal(result.nextDeadline, today);
});

test("selects the nearest upcoming incomplete task deadline", () => {
  const items = [
    task("later", "m1", "2026-12-12"),
    task("completed", "m1", "2026-12-01", true),
    task("overdue", "m1", "2026-11-29"),
    task("nearest", "m1", "2026-12-02"),
  ];

  assert.equal(getNextDeadline(items, today), "2026-12-02");
});

test("returns null when no upcoming incomplete task deadline exists", () => {
  const items = [
    task("completed", "m1", "2026-12-01", true),
    task("overdue", "m1", "2026-11-29"),
  ];

  assert.equal(getNextDeadline(items, today), null);
});

test("does not mutate supplied milestones or tasks", () => {
  const milestones = [milestone("m1")];
  const items = [
    task("b", "m1", "2026-12-02"),
    task("a", "m1", "2026-12-01", true),
  ];
  const milestonesBefore = milestones.map((item) => ({ ...item }));
  const tasksBefore = items.map((item) => ({ ...item }));

  calculateProgress(milestones, items, today);
  getMilestoneStatuses(milestones, items);
  getNextDeadline(items, today);

  assert.deepEqual(milestones, milestonesBefore);
  assert.deepEqual(items, tasksBefore);
});

test("rejects an invalid explicit today date key", () => {
  assert.throws(
    () => calculateProgress([], [], "2026-02-30"),
    { name: "TypeError", message: "Today must be a valid YYYY-MM-DD date." }
  );
});

const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/progress-logic.js");
const {
  findCurrentIndex,
  getDashboardState,
  getDaysUntil,
  getProgress,
  getTimelineWindow,
  describeDeadline,
  describeMilestone,
  getCurrentHeading,
  formatDateKey,
  getTodayKey,
  moveIndex,
  sortMilestones,
} = require("../js/dashboard-logic.js");

const milestones = [
  { id: "a", name: "Proposal", targetDate: "2026-09-15" },
  { id: "b", name: "Literature review", targetDate: "2026-10-30" },
  { id: "c", name: "Revise for advisor notes", targetDate: "2026-12-04" },
  { id: "d", name: "Research more sources", targetDate: "2027-01-15" },
];

test("builds a local date key", () => {
  assert.equal(getTodayKey(new Date(2026, 11, 4)), "2026-12-04");
});

test("sorts by date and drops milestones without a usable date", () => {
  const messy = [
    milestones[2],
    { id: "x", name: "No date" },
    milestones[0],
    { id: "y", name: "Bad date", targetDate: "12/04/2026" },
    null,
  ];
  assert.deepEqual(sortMilestones(messy).map((m) => m.id), ["a", "c"]);
  assert.deepEqual(sortMilestones(undefined), []);
});

test("current milestone is the first one due today or later", () => {
  assert.equal(findCurrentIndex(milestones, "2026-11-30"), 2);
  assert.equal(findCurrentIndex(milestones, "2026-12-04"), 2);
  assert.equal(findCurrentIndex(milestones, "2026-09-01"), 0);
});

test("when every milestone is past, the last one is current", () => {
  assert.equal(findCurrentIndex(milestones, "2027-06-01"), 3);
});

test("no milestones means no current index", () => {
  assert.equal(findCurrentIndex([], "2026-11-30"), -1);
});

test("timeline shows previous, current, and next in the middle", () => {
  const view = getTimelineWindow(milestones, 2);
  assert.equal(view.previous.id, "b");
  assert.equal(view.current.id, "c");
  assert.equal(view.next.id, "d");
  assert.equal(view.canGoPrevious, true);
  assert.equal(view.canGoNext, true);
});

test("left arrow is disabled at the first milestone", () => {
  const view = getTimelineWindow(milestones, 0);
  assert.equal(view.previous, null);
  assert.equal(view.canGoPrevious, false);
  assert.equal(view.canGoNext, true);
});

test("right arrow is disabled at the last milestone", () => {
  const view = getTimelineWindow(milestones, 3);
  assert.equal(view.next, null);
  assert.equal(view.canGoNext, false);
  assert.equal(view.canGoPrevious, true);
});

test("a single milestone disables both arrows", () => {
  const view = getTimelineWindow([milestones[0]], 0);
  assert.equal(view.canGoPrevious, false);
  assert.equal(view.canGoNext, false);
});

test("arrows move one step and stop at the ends", () => {
  assert.equal(moveIndex(2, 1, 4), 3);
  assert.equal(moveIndex(3, 1, 4), 3);
  assert.equal(moveIndex(1, -1, 4), 0);
  assert.equal(moveIndex(0, -1, 4), 0);
  assert.equal(moveIndex(0, 1, 0), -1);
});

test("empty state when there are no milestones", () => {
  assert.equal(getDashboardState([]), "empty");
  assert.equal(getDashboardState(undefined), "empty");
  assert.equal(getDashboardState([{ id: "x", name: "No date" }]), "empty");
  assert.equal(getDashboardState(milestones), "ready");

  const view = getTimelineWindow([], -1);
  assert.equal(view.current, null);
  assert.equal(view.canGoPrevious, false);
  assert.equal(view.canGoNext, false);
});

test("counts days between dates", () => {
  assert.equal(getDaysUntil("2026-12-04", "2026-11-30"), 4);
  assert.equal(getDaysUntil("2026-11-30", "2026-11-30"), 0);
  assert.equal(getDaysUntil("2026-11-29", "2026-11-30"), -1);
  assert.equal(getDaysUntil("2027-01-01", "2026-12-31"), 1);
});

test("formats a date key", () => {
  assert.equal(formatDateKey("2026-12-04"), "Dec 4, 2026");
});

test("describes a milestone with its description when there is one", () => {
  const withText = { ...milestones[2], description: "  Revise the draft with advisor feedback.  " };
  assert.equal(describeMilestone(withText, "2026-11-30"), "Revise the draft with advisor feedback.");
});

test("describes a milestone by its due date when there is no description", () => {
  assert.equal(describeMilestone(milestones[2], "2026-11-30"), "Due Dec 4, 2026, in 4 days.");
  assert.equal(describeMilestone(milestones[2], "2026-12-04"), "Due today (Dec 4, 2026).");
  assert.equal(describeMilestone(milestones[2], "2026-12-03"), "Due tomorrow (Dec 4, 2026).");
  assert.equal(describeMilestone(milestones[2], "2026-12-05"), "Was due yesterday (Dec 4, 2026).");
  assert.equal(describeMilestone(milestones[2], "2026-12-10"), "Was due Dec 4, 2026, 6 days ago.");
});

test("task progress is zero when there are no tasks", () => {
  const progress = getProgress([milestones[0]], [], "2026-11-30");

  assert.equal(progress.percentage, 0);
  assert.equal(progress.completedTasks, 0);
  assert.equal(progress.totalTasks, 0);
  assert.equal(progress.completedMilestones, 0);
  assert.equal(progress.totalMilestones, 1);
});

test("task progress rounds partial completion and derives completed milestones from tasks", () => {
  const taskList = [
    { id: "a", milestoneId: "a", dueDate: "2026-12-01", completed: true },
    { id: "b", milestoneId: "b", dueDate: "2026-12-02", completed: false },
    { id: "c", milestoneId: "b", dueDate: "2026-12-03", completed: false },
  ];
  const progress = getProgress(milestones.slice(0, 2), taskList, "2026-11-30");

  assert.equal(progress.percentage, 33);
  assert.equal(progress.completedTasks, 1);
  assert.equal(progress.totalTasks, 3);
  assert.equal(progress.completedMilestones, 1);
  assert.equal(progress.totalMilestones, 2);
});

test("task progress is full when all tasks are complete", () => {
  const taskList = [
    { id: "a", milestoneId: "a", dueDate: "2026-12-01", completed: true },
    { id: "b", milestoneId: "b", dueDate: "2026-12-02", completed: true },
  ];
  const progress = getProgress(milestones.slice(0, 2), taskList, "2026-11-30");

  assert.equal(progress.percentage, 100);
  assert.equal(progress.completedTasks, 2);
  assert.equal(progress.totalTasks, 2);
  assert.equal(progress.completedMilestones, 2);
  assert.equal(progress.totalMilestones, 2);
});

test("describes the final deadline with days left", () => {
  assert.deepEqual(describeDeadline("2027-03-15", "2026-12-01"), {
    date: "Mar 15, 2027",
    detail: "104 days left",
    overdue: false,
  });
  assert.equal(describeDeadline("2026-12-02", "2026-12-01").detail, "1 day left");
  assert.equal(describeDeadline("2026-12-01", "2026-12-01").detail, "Due today");
});

test("flags a final deadline that has passed", () => {
  assert.deepEqual(describeDeadline("2026-11-30", "2026-12-01"), {
    date: "Nov 30, 2026",
    detail: "Passed 1 day ago",
    overdue: true,
  });
  assert.equal(describeDeadline("2026-11-20", "2026-12-01").detail, "Passed 11 days ago");
});

test("no final deadline when it is missing or invalid", () => {
  assert.equal(describeDeadline(null, "2026-12-01"), null);
  assert.equal(describeDeadline(undefined, "2026-12-01"), null);
  assert.equal(describeDeadline("soon", "2026-12-01"), null);
});

test("current heading includes the milestone name", () => {
  assert.equal(getCurrentHeading(milestones[2], 2, 2), "Current: Revise for advisor notes");
});

test("heading says Earlier or Upcoming while browsing away from the current milestone", () => {
  assert.equal(getCurrentHeading(milestones[1], 1, 2), "Earlier: Literature review");
  assert.equal(getCurrentHeading(milestones[3], 3, 2), "Upcoming: Research more sources");
});

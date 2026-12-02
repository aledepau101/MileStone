"use strict";

// Dashboard timeline logic. No DOM access here so it can be tested with node:test.
(function (root) {
  const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  function getTodayKey(now = new Date()) {
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${now.getFullYear()}-${month}-${day}`;
  }

  function isDateKey(value) {
    return typeof value === "string" && DATE_KEY_PATTERN.test(value);
  }

  // Keeps only milestones with a usable date and puts them in date order.
  function sortMilestones(milestones) {
    if (!Array.isArray(milestones)) {
      return [];
    }

    return milestones
      .filter((milestone) => milestone && isDateKey(milestone.targetDate))
      .slice()
      .sort((a, b) => {
        if (a.targetDate !== b.targetDate) {
          return a.targetDate < b.targetDate ? -1 : 1;
        }
        return String(a.id).localeCompare(String(b.id));
      });
  }

  // The current milestone is the first one due today or later.
  // If every milestone is in the past, the last one is current.
  function findCurrentIndex(milestones, todayKey) {
    if (!milestones.length) {
      return -1;
    }

    const index = milestones.findIndex((milestone) => milestone.targetDate >= todayKey);
    return index === -1 ? milestones.length - 1 : index;
  }

  function getTimelineWindow(milestones, index) {
    const inRange = Number.isInteger(index) && index >= 0 && index < milestones.length;
    if (!inRange) {
      return { previous: null, current: null, next: null, canGoPrevious: false, canGoNext: false };
    }

    return {
      previous: milestones[index - 1] ?? null,
      current: milestones[index],
      next: milestones[index + 1] ?? null,
      canGoPrevious: index > 0,
      canGoNext: index < milestones.length - 1,
    };
  }

  // Moves along the list and stops at the first and last milestone.
  function moveIndex(index, delta, length) {
    if (length <= 0) {
      return -1;
    }
    return Math.min(Math.max(index + delta, 0), length - 1);
  }

  function getDashboardState(milestones) {
    return sortMilestones(milestones).length ? "ready" : "empty";
  }

  function getDaysUntil(targetKey, todayKey) {
    const [targetYear, targetMonth, targetDay] = targetKey.split("-").map(Number);
    const [year, month, day] = todayKey.split("-").map(Number);
    return Math.round(
      (Date.UTC(targetYear, targetMonth - 1, targetDay) - Date.UTC(year, month - 1, day)) / 86400000,
    );
  }

  function formatDateKey(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  // Uses the milestone's description when the API sends one. Milestones don't have
  // a description field yet, so this falls back to a plain sentence about the due date.
  function describeMilestone(milestone, todayKey) {
    const description = typeof milestone.description === "string" ? milestone.description.trim() : "";
    if (description) {
      return description;
    }

    const days = getDaysUntil(milestone.targetDate, todayKey);
    const date = formatDateKey(milestone.targetDate);
    if (days === 0) return `Due today (${date}).`;
    if (days === 1) return `Due tomorrow (${date}).`;
    if (days > 1) return `Due ${date}, in ${days} days.`;
    if (days === -1) return `Was due yesterday (${date}).`;
    return `Was due ${date}, ${-days} days ago.`;
  }

  // "Current: <name>" for the real current milestone. While browsing with the arrows
  // it says "Earlier" or "Upcoming" instead so the label stays accurate.
  function getCurrentHeading(milestone, viewIndex, currentIndex) {
    let label = "Current";
    if (viewIndex < currentIndex) label = "Earlier";
    else if (viewIndex > currentIndex) label = "Upcoming";
    return `${label}: ${milestone.name}`;
  }

  // Date and "days left" text for the final thesis deadline, or null if it isn't set.
  function describeDeadline(finalDeadline, todayKey) {
    if (!isDateKey(finalDeadline)) {
      return null;
    }

    const days = getDaysUntil(finalDeadline, todayKey);
    let detail;
    if (days === 0) detail = "Due today";
    else if (days === 1) detail = "1 day left";
    else if (days > 1) detail = `${days} days left`;
    else if (days === -1) detail = "Passed 1 day ago";
    else detail = `Passed ${-days} days ago`;

    return { date: formatDateKey(finalDeadline), detail, overdue: days < 0 };
  }

  // PLACEHOLDER: progress is milestones whose date has passed out of all milestones.
  // Swap this for completed tasks out of total tasks once the Tasks feature (#7) is on main.
  function getProgress(milestones, todayKey) {
    const total = milestones.length;
    const done = milestones.filter((milestone) => milestone.targetDate < todayKey).length;
    const percent = total ? Math.round((done / total) * 100) : 0;
    return { done, total, percent };
  }

  const api = {
    getTodayKey,
    sortMilestones,
    findCurrentIndex,
    getTimelineWindow,
    moveIndex,
    getDashboardState,
    getDaysUntil,
    formatDateKey,
    describeMilestone,
    describeDeadline,
    getCurrentHeading,
    getProgress,
  };

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.dashboardLogic = api;
})(globalThis);

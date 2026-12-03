"use strict";

function isValidDateKey(dateKey) {
    if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        return false;
    }

    const [year, month, day] = dateKey.split("-").map(Number);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);

    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

function assertArray(value, name) {
    if (!Array.isArray(value)) {
        throw new TypeError(`${name} must be an array.`);
    }
}

function assertDateKey(value, name) {
    if (!isValidDateKey(value)) {
        throw new TypeError(`${name} must be a valid YYYY-MM-DD date.`);
    }
}

function getTaskCompletionState(tasks) {
    assertArray(tasks, "Tasks");

    const completedTasks = tasks.filter((task) => task.completed === true).length;
    return {
        checked: tasks.length > 0 && completedTasks === tasks.length,
        indeterminate: completedTasks > 0 && completedTasks < tasks.length,
        disabled: tasks.length === 0,
    };
}

function getMilestoneStatuses(milestones, tasks) {
    assertArray(milestones, "Milestones");
    assertArray(tasks, "Tasks");

    const tasksByMilestoneId = new Map();
    tasks.forEach((task) => {
        if (!tasksByMilestoneId.has(task.milestoneId)) {
            tasksByMilestoneId.set(task.milestoneId, []);
        }
        tasksByMilestoneId.get(task.milestoneId).push(task);
    });

    return milestones.map((milestone) => {
        const milestoneTasks = tasksByMilestoneId.get(milestone.id) || [];
        const isDone = milestoneTasks.length > 0 &&
            milestoneTasks.every((task) => task.completed === true);

        return {
            id: milestone.id,
            name: milestone.name,
            targetDate: milestone.targetDate,
            status: isDone ? "Done" : "In progress",
        };
    });
}

function getNextDeadline(tasks, today) {
    assertArray(tasks, "Tasks");
    assertDateKey(today, "Today");

    let nextDeadline = null;
    tasks.forEach((task) => {
        if (task.completed === true) {
            return;
        }

        assertDateKey(task.dueDate, "Task due date");
        if (task.dueDate >= today &&
            (nextDeadline === null || task.dueDate < nextDeadline)) {
            nextDeadline = task.dueDate;
        }
    });

    return nextDeadline;
}

function calculateProgress(milestones, tasks, today) {
    assertArray(milestones, "Milestones");
    assertArray(tasks, "Tasks");
    assertDateKey(today, "Today");

    const completedTasks = tasks.filter((task) => task.completed === true).length;
    const totalTasks = tasks.length;
    const percentage = totalTasks === 0
        ? 0
        : Math.round((completedTasks / totalTasks) * 100);
    const timeline = getMilestoneStatuses(milestones, tasks);
    const completedMilestones = timeline.filter(
        (milestone) => milestone.status === "Done"
    ).length;

    const hasOverdueTask = tasks.some((task) => {
        if (task.completed === true) {
            return false;
        }
        assertDateKey(task.dueDate, "Task due date");
        return task.dueDate < today;
    });
    const hasOverdueMilestone = timeline.some((milestone) => {
        if (milestone.status === "Done") {
            return false;
        }
        assertDateKey(milestone.targetDate, "Milestone target date");
        return milestone.targetDate < today;
    });

    return {
        percentage,
        completedTasks,
        totalTasks,
        completedMilestones,
        totalMilestones: timeline.length,
        status: hasOverdueTask || hasOverdueMilestone ? "Behind" : "On track",
        nextDeadline: getNextDeadline(tasks, today),
        timeline,
    };
}

const progressLogicExports = {
    calculateProgress,
    getMilestoneStatuses,
    getNextDeadline,
    getTaskCompletionState,
    isValidDateKey,
};

if (typeof module === "object" && module.exports) {
    module.exports = progressLogicExports;
}

if (typeof globalThis === "object") {
    globalThis.progressLogic = progressLogicExports;
}

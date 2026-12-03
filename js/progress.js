"use strict";

const progressMain = document.getElementById("progress-main");
const progressLoading = document.getElementById("progress-loading");
const progressEmpty = document.getElementById("progress-empty");
const progressError = document.getElementById("progress-error");
const progressRing = document.getElementById("progress-ring");
const progressPercentage = document.getElementById("progress-percentage");
const progressStatusBadge = document.getElementById("progress-status-badge");
const progressSummary = document.getElementById("progress-summary");
const milestonesDone = document.getElementById("milestones-done");
const milestonesTotal = document.getElementById("milestones-total");
const nextDeadline = document.getElementById("next-deadline");
const milestoneTimeline = document.getElementById("milestone-timeline");
const milestoneTimelineEmpty = document.getElementById("milestone-timeline-empty");
const milestoneTemplate = document.getElementById("progress-milestone-template");
const taskTemplate = document.getElementById("progress-task-template");

const progressLogic = globalThis.progressLogic;
if (
    !progressLogic ||
    typeof progressLogic.calculateProgress !== "function" ||
    typeof progressLogic.getTaskCompletionState !== "function" ||
    typeof progressLogic.isValidDateKey !== "function"
) {
    throw new Error("Progress Tracking requires progress-logic.js to load first.");
}

let milestones = [];
let tasks = [];
const pendingTaskIds = new Set();
const pendingMilestoneIds = new Set();
const staleMilestoneIds = new Set();
const taskErrors = new Map();
const milestoneErrors = new Map();
const expandedMilestoneIds = new Set();

function getLocalDateKey(date = new Date()) {
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function replaceWithDate(element, dateKey) {
    const time = document.createElement("time");
    time.className = element.className;
    time.dateTime = dateKey;
    time.textContent = formatDate(dateKey);
    element.replaceWith(time);
}

function isMilestone(value) {
    return Boolean(
        value &&
        typeof value.id === "string" &&
        typeof value.name === "string" &&
        value.name.trim() &&
        progressLogic.isValidDateKey(value.targetDate)
    );
}

function isTask(value) {
    return Boolean(
        value &&
        typeof value.id === "string" &&
        typeof value.name === "string" &&
        value.name.trim() &&
        typeof value.milestoneId === "string" &&
        progressLogic.isValidDateKey(value.dueDate) &&
        typeof value.completed === "boolean"
    );
}

function validateProgressData(thesis, taskList) {
    if (
        !thesis ||
        typeof thesis !== "object" ||
        !Array.isArray(thesis.milestones) ||
        !thesis.milestones.every(isMilestone) ||
        !Array.isArray(taskList) ||
        !taskList.every(isTask)
    ) {
        throw new Error("The server returned invalid progress data.");
    }

    const milestoneIds = new Set(thesis.milestones.map((milestone) => milestone.id));
    if (taskList.some((task) => !milestoneIds.has(task.milestoneId))) {
        throw new Error("The server returned a task without a matching milestone.");
    }
}

async function progressApi(path, options = {}, serverErrorMessage = "") {
    const response = await fetch(path, {
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        ...options,
    });

    if (response.status === 401) {
        window.location.assign("login.html");
        throw new Error("Please log in.");
    }

    const data = response.status === 204
        ? null
        : await response.json().catch(() => ({}));
    if (!response.ok) {
        const validationMessage = data && data.errors &&
            typeof data.errors === "object"
            ? Object.values(data.errors)
                .filter((message) => typeof message === "string")
                .join(" ")
            : "";
        const apiMessage = data && typeof data.error === "string"
            ? data.error
            : "";
        const message = response.status >= 500 && serverErrorMessage
            ? serverErrorMessage
            : validationMessage || apiMessage || "Request failed.";
        throw new Error(message);
    }

    return data;
}

function setLoadingState() {
    progressMain.setAttribute("aria-busy", "true");
    progressLoading.hidden = false;
    progressEmpty.hidden = true;
    progressError.hidden = true;
    progressError.textContent = "";
    milestoneTimelineEmpty.hidden = true;
    milestoneTimeline.replaceChildren();
}

function showLoadError(error) {
    progressLoading.hidden = true;
    progressEmpty.hidden = true;
    milestoneTimelineEmpty.hidden = true;
    milestoneTimeline.replaceChildren();
    progressStatusBadge.textContent = "Unavailable";
    progressStatusBadge.dataset.status = "unavailable";
    progressError.textContent = error instanceof Error
        ? error.message
        : "Unable to load progress.";
    progressError.hidden = false;
}

function rememberExpandedMilestones() {
    milestoneTimeline.querySelectorAll(".progress-timeline-item").forEach((item) => {
        const milestoneId = item.dataset.milestoneId;
        const details = item.querySelector(".progress-task-details");
        if (!milestoneId || !details) {
            return;
        }

        if (details.open) {
            expandedMilestoneIds.add(milestoneId);
        } else {
            expandedMilestoneIds.delete(milestoneId);
        }
    });
}

function getTasksForMilestone(milestoneId) {
    return tasks
        .filter((task) => task.milestoneId === milestoneId)
        .sort((first, second) =>
            first.dueDate.localeCompare(second.dueDate) ||
            first.id.localeCompare(second.id)
        );
}

function createTaskError(message) {
    const error = document.createElement("p");
    error.className = "progress-task-error";
    error.setAttribute("role", "alert");
    error.textContent = message;
    return error;
}

function renderTask(task) {
    const item = taskTemplate.content.firstElementChild.cloneNode(true);
    const checkbox = item.querySelector("[data-task-completion]");
    const name = item.querySelector("[data-task-name]");
    const dueDate = item.querySelector("[data-task-due-date]");

    checkbox.checked = task.completed;
    checkbox.disabled = pendingTaskIds.has(task.id) ||
        pendingMilestoneIds.has(task.milestoneId) ||
        staleMilestoneIds.has(task.milestoneId);
    checkbox.setAttribute(
        "aria-label",
        task.completed
            ? `Mark ${task.name} incomplete`
            : `Mark ${task.name} complete`
    );
    name.textContent = task.name;
    replaceWithDate(dueDate, task.dueDate);

    const errorMessage = taskErrors.get(task.id);
    if (errorMessage) {
        item.appendChild(createTaskError(errorMessage));
    }

    checkbox.addEventListener("change", () => {
        void updateTaskCompletion(task.id, checkbox.checked);
    });

    return item;
}

function renderMilestone(milestone) {
    const item = milestoneTemplate.content.firstElementChild.cloneNode(true);
    item.dataset.milestoneId = milestone.id;

    const name = item.querySelector("[data-milestone-name]");
    const date = item.querySelector("[data-milestone-date]");
    const status = item.querySelector("[data-milestone-status]");
    const completionCheckbox = item.querySelector("[data-milestone-completion]");
    const completionHelp = item.querySelector("[data-milestone-completion-help]");
    const milestoneError = item.querySelector("[data-milestone-error]");
    const details = item.querySelector(".progress-task-details");
    const taskCount = item.querySelector("[data-task-count]");
    const emptyTasks = item.querySelector("[data-task-empty]");
    const taskList = item.querySelector("[data-task-list]");

    name.textContent = milestone.name;
    replaceWithDate(date, milestone.targetDate);

    status.textContent = milestone.status;
    status.dataset.status = milestone.status === "Done" ? "done" : "in-progress";

    details.open = expandedMilestoneIds.has(milestone.id);
    details.addEventListener("toggle", () => {
        if (details.open) {
            expandedMilestoneIds.add(milestone.id);
        } else {
            expandedMilestoneIds.delete(milestone.id);
        }
    });

    const milestoneTasks = getTasksForMilestone(milestone.id);
    const completionState = progressLogic.getTaskCompletionState(milestoneTasks);
    const hasPendingTaskUpdate = milestoneTasks.some((task) =>
        pendingTaskIds.has(task.id)
    );
    const hasPendingCompletionRequest = pendingMilestoneIds.has(milestone.id) ||
        hasPendingTaskUpdate;
    const completionUnavailable = hasPendingCompletionRequest ||
        staleMilestoneIds.has(milestone.id);
    completionCheckbox.checked = completionState.checked;
    completionCheckbox.indeterminate = completionState.indeterminate;
    completionCheckbox.disabled = completionState.disabled ||
        completionUnavailable;
    completionHelp.hidden = !completionState.disabled || completionUnavailable;
    if (completionHelp.hidden) {
        completionCheckbox.removeAttribute("aria-describedby");
    } else {
        completionHelp.id = `milestone-completion-help-${encodeURIComponent(milestone.id)}`;
        completionCheckbox.setAttribute("aria-describedby", completionHelp.id);
    }
    completionCheckbox.setAttribute(
        "aria-label",
        `${completionState.checked
            ? "Mark all tasks incomplete for"
            : "Mark all tasks complete for"} ${milestone.name}`
    );
    completionCheckbox.addEventListener("change", () => {
        void updateMilestoneTaskCompletion(milestone.id, completionCheckbox.checked);
    });

    const errorMessage = milestoneErrors.get(milestone.id);
    milestoneError.textContent = errorMessage || "";
    milestoneError.hidden = !errorMessage;

    taskCount.textContent = `${milestoneTasks.length} ${
        milestoneTasks.length === 1 ? "task" : "tasks"
    }`;
    emptyTasks.hidden = milestoneTasks.length > 0;
    taskList.hidden = milestoneTasks.length === 0;
    milestoneTasks.forEach((task) => taskList.appendChild(renderTask(task)));

    return item;
}

function renderTimeline(summary) {
    rememberExpandedMilestones();
    milestoneTimeline.replaceChildren();

    summary.timeline.forEach((milestone) => {
        milestoneTimeline.appendChild(renderMilestone(milestone));
    });

    milestoneTimelineEmpty.hidden = summary.timeline.length > 0;
}

function renderProgress() {
    const summary = progressLogic.calculateProgress(
        milestones,
        tasks,
        getLocalDateKey()
    );

    progressRing.style.setProperty(
        "--progress-angle",
        `${summary.percentage * 3.6}deg`
    );
    progressRing.setAttribute(
        "aria-label",
        `Overall progress: ${summary.percentage}%`
    );
    progressPercentage.textContent = String(summary.percentage);

    progressStatusBadge.textContent = summary.status;
    progressStatusBadge.dataset.status = summary.status === "Behind"
        ? "behind"
        : "on-track";
    progressSummary.textContent =
        `You're ${summary.percentage}% through your current term goals.`;
    milestonesDone.textContent = String(summary.completedMilestones);
    milestonesTotal.textContent = String(summary.totalMilestones);
    nextDeadline.textContent = summary.nextDeadline
        ? formatDate(summary.nextDeadline)
        : "No upcoming deadlines";

    renderTimeline(summary);

    const hasNoMilestonesOrTasks = milestones.length === 0 && tasks.length === 0;
    progressEmpty.hidden = !hasNoMilestonesOrTasks;
    progressLoading.hidden = true;
    progressError.hidden = true;
    progressMain.setAttribute("aria-busy", "false");
}

async function updateTaskCompletion(taskId, completed) {
    const currentTask = tasks.find((task) => task.id === taskId);
    if (!currentTask) {
        return;
    }
    if (
        pendingTaskIds.has(taskId) ||
        pendingMilestoneIds.has(currentTask.milestoneId) ||
        staleMilestoneIds.has(currentTask.milestoneId)
    ) {
        return;
    }

    const previousCompleted = currentTask.completed;
    pendingTaskIds.add(taskId);
    taskErrors.delete(taskId);
    milestoneErrors.delete(currentTask.milestoneId);
    tasks = tasks.map((task) =>
        task.id === taskId ? { ...task, completed } : task
    );
    renderProgress();

    try {
        const updatedTask = await progressApi(
            `/api/tasks/${encodeURIComponent(taskId)}`,
            {
                method: "PATCH",
                body: JSON.stringify({ completed }),
            },
            "Unable to update task completion."
        );
        if (
            !isTask(updatedTask) ||
            updatedTask.id !== taskId ||
            updatedTask.milestoneId !== currentTask.milestoneId
        ) {
            throw new Error("The server returned invalid task data.");
        }

        tasks = tasks.map((task) =>
            task.id === taskId ? updatedTask : task
        );
    } catch (error) {
        tasks = tasks.map((task) =>
            task.id === taskId
                ? { ...task, completed: previousCompleted }
                : task
        );
        taskErrors.set(
            taskId,
            error instanceof Error
                ? error.message
                : "Unable to update task completion."
        );
    } finally {
        pendingTaskIds.delete(taskId);
        renderProgress();
    }
}

async function updateMilestoneTaskCompletion(milestoneId, completed) {
    const milestone = milestones.find((item) => item.id === milestoneId);
    if (
        !milestone ||
        pendingMilestoneIds.has(milestoneId) ||
        staleMilestoneIds.has(milestoneId)
    ) {
        return;
    }

    const milestoneTasks = getTasksForMilestone(milestoneId);
    if (
        milestoneTasks.length === 0 ||
        milestoneTasks.some((task) => pendingTaskIds.has(task.id))
    ) {
        return;
    }

    const previousCompletion = new Map(
        milestoneTasks.map((task) => [task.id, task.completed])
    );
    pendingMilestoneIds.add(milestoneId);
    milestoneErrors.delete(milestoneId);
    milestoneTasks.forEach((task) => taskErrors.delete(task.id));
    tasks = tasks.map((task) =>
        task.milestoneId === milestoneId ? { ...task, completed } : task
    );
    renderProgress();

    try {
        const updatedTasks = await progressApi(
            `/api/milestones/${encodeURIComponent(milestoneId)}/tasks/completion`,
            {
                method: "PATCH",
                body: JSON.stringify({ completed }),
            },
            "Unable to update milestone task completion."
        );
        if (
            !Array.isArray(updatedTasks) ||
            !updatedTasks.every(isTask) ||
            updatedTasks.some((task) =>
                task.milestoneId !== milestoneId || task.completed !== completed
            ) ||
            new Set(updatedTasks.map((task) => task.id)).size !== updatedTasks.length
        ) {
            throw new Error("The server returned invalid milestone task data.");
        }

        tasks = [
            ...tasks.filter((task) => task.milestoneId !== milestoneId),
            ...updatedTasks,
        ];
    } catch (error) {
        tasks = tasks.map((task) => previousCompletion.has(task.id)
            ? { ...task, completed: previousCompletion.get(task.id) }
            : task
        );

        try {
            const taskList = await progressApi(
                "/api/tasks",
                {},
                "Unable to reconcile task completion."
            );
            validateProgressData({ milestones }, taskList);
            tasks = [
                ...tasks.filter((task) => task.milestoneId !== milestoneId),
                ...taskList.filter((task) => task.milestoneId === milestoneId),
            ];

            const reconciledTasks = getTasksForMilestone(milestoneId);
            const requestedStateWasReached = reconciledTasks.length > 0 &&
                reconciledTasks.every((task) => task.completed === completed);
            if (!requestedStateWasReached) {
                milestoneErrors.set(
                    milestoneId,
                    error instanceof Error
                        ? error.message
                        : "Unable to update milestone task completion."
                );
            }
        } catch (reconciliationError) {
            staleMilestoneIds.add(milestoneId);
            const originalMessage = error instanceof Error
                ? error.message
                : "Unable to update milestone task completion.";
            const reconciliationMessage = reconciliationError instanceof Error
                ? reconciliationError.message
                : "Unable to reload task completion.";
            milestoneErrors.set(
                milestoneId,
                `${originalMessage} Task state could not be confirmed. Refresh the page before changing these tasks. (${reconciliationMessage})`
            );
        }
    } finally {
        pendingMilestoneIds.delete(milestoneId);
        renderProgress();
    }
}

async function loadProgress() {
    setLoadingState();

    try {
        const [thesis, taskList] = await Promise.all([
            progressApi("/api/thesis", {}, "Unable to load thesis progress."),
            progressApi("/api/tasks", {}, "Unable to load milestone tasks."),
        ]);
        validateProgressData(thesis, taskList);
        milestones = thesis.milestones;
        tasks = taskList;
        staleMilestoneIds.clear();
        renderProgress();
    } catch (error) {
        showLoadError(error);
    } finally {
        progressMain.setAttribute("aria-busy", "false");
    }
}

void loadProgress();

"use strict";

(function initializeQuickTasks() {
    const mount = document.querySelector("[data-quick-tasks]");
    if (!mount) {
        return;
    }

    const heading = document.createElement("h2");
    heading.id = "quick-tasks-heading";
    heading.className = "quick-tasks-heading";
    heading.textContent = "Quick Tasks";

    const status = document.createElement("p");
    status.className = "quick-tasks-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    const list = document.createElement("ul");
    list.className = "quick-tasks-list";
    list.hidden = true;

    mount.replaceChildren(heading, status, list);

    let tasks = [];
    const pendingTaskIds = new Set();
    const taskErrors = new Map();

    function showStatus(message, isError = false) {
        status.textContent = message;
        status.hidden = !message;
        status.classList.toggle("is-error", isError);
    }

    function isDateKey(value) {
        return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    }

    function isTask(value) {
        return Boolean(
            value &&
            typeof value.id === "string" &&
            typeof value.name === "string" &&
            value.name.trim() &&
            isDateKey(value.dueDate) &&
            typeof value.completed === "boolean" &&
            value.milestone &&
            typeof value.milestone.name === "string"
        );
    }

    async function taskApi(path, options = {}, serverErrorMessage = "") {
        const response = await fetch(path, {
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            ...options,
        });

        if (response.status === 401) {
            try {
                localStorage.removeItem("currentUser");
            } catch {
                // localStorage unavailable; nothing to clear.
            }
            window.location.assign("login.html");
            throw new Error("Please log in.");
        }

        const data = response.status === 204
            ? null
            : await response.json().catch(() => ({}));
        if (!response.ok) {
            const message = response.status >= 500 && serverErrorMessage
                ? serverErrorMessage
                : data && data.errors
                    ? Object.values(data.errors).join(" ")
                    : data && data.error || "Request failed.";
            throw new Error(message);
        }
        return data;
    }

    function setCheckboxLabel(checkbox, task, completed) {
        checkbox.setAttribute(
            "aria-label",
            completed
                ? `Mark ${task.name} incomplete`
                : `Mark ${task.name} complete`
        );
    }

    function renderTask(task) {
        const row = document.createElement("li");
        row.className = "quick-task-row";
        if (task.completed) {
            row.classList.add("is-completed");
        }

        const label = document.createElement("label");
        label.className = "quick-task-label";

        const checkbox = document.createElement("input");
        checkbox.className = "quick-task-checkbox";
        checkbox.type = "checkbox";
        checkbox.checked = task.completed;
        checkbox.disabled = pendingTaskIds.has(task.id);
        setCheckboxLabel(checkbox, task, task.completed);

        const name = document.createElement("span");
        name.className = "quick-task-name";
        name.textContent = task.name;
        label.append(checkbox, name);
        row.appendChild(label);

        const details = document.createElement("div");
        details.className = "quick-task-details";

        const milestone = document.createElement("span");
        milestone.className = "quick-task-milestone";
        milestone.textContent = task.milestone.name;

        const dueDate = document.createElement("time");
        dueDate.className = "quick-task-due-date";
        dueDate.dateTime = task.dueDate;
        dueDate.textContent = task.dueDate;

        const milestoneDetail = document.createElement("span");
        milestoneDetail.className = "quick-task-detail";
        milestoneDetail.append("Milestone: ", milestone);

        const dateDetail = document.createElement("span");
        dateDetail.className = "quick-task-detail";
        dateDetail.append("Due ", dueDate);

        details.append(milestoneDetail, dateDetail);
        row.appendChild(details);

        const errorMessage = taskErrors.get(task.id);
        if (errorMessage) {
            const error = document.createElement("p");
            error.className = "quick-task-error";
            error.setAttribute("role", "alert");
            error.textContent = errorMessage;
            row.appendChild(error);
        }

        checkbox.addEventListener("change", async () => {
            const currentTask = tasks.find((currentTask) => currentTask.id === task.id);
            if (!currentTask) {
                return;
            }
            if (pendingTaskIds.has(task.id)) {
                checkbox.checked = currentTask.completed;
                return;
            }

            const previousCompleted = currentTask.completed;
            const completed = checkbox.checked;
            pendingTaskIds.add(task.id);
            taskErrors.delete(task.id);
            const previousError = row.querySelector(".quick-task-error");
            if (previousError) {
                previousError.remove();
            }
            checkbox.disabled = true;
            tasks = tasks.map((currentTask) =>
                currentTask.id === task.id
                    ? { ...currentTask, completed }
                    : currentTask
            );
            row.classList.toggle("is-completed", completed);
            setCheckboxLabel(checkbox, task, completed);

            try {
                const updatedTask = await taskApi(
                    `/api/tasks/${encodeURIComponent(task.id)}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({ completed }),
                    }
                );
                if (!isTask(updatedTask)) {
                    throw new Error("The server returned invalid task data.");
                }
                tasks = tasks.map((currentTask) =>
                    currentTask.id === task.id ? updatedTask : currentTask
                );
                document.dispatchEvent(new Event("tasks:changed"));
            } catch (error) {
                tasks = tasks.map((currentTask) =>
                    currentTask.id === task.id
                        ? { ...currentTask, completed: previousCompleted }
                        : currentTask
                );
                checkbox.checked = previousCompleted;
                row.classList.toggle("is-completed", previousCompleted);
                setCheckboxLabel(checkbox, task, previousCompleted);
                const message = error instanceof Error
                    ? error.message
                    : "Unable to update task completion.";
                taskErrors.set(task.id, message);

                const errorElement = document.createElement("p");
                errorElement.className = "quick-task-error";
                errorElement.setAttribute("role", "alert");
                errorElement.textContent = message;
                row.appendChild(errorElement);
            } finally {
                pendingTaskIds.delete(task.id);
                checkbox.disabled = false;
            }
        });

        return row;
    }

    function renderTasks() {
        list.replaceChildren();
        if (!tasks.length) {
            list.hidden = true;
            showStatus("No tasks yet.");
            return;
        }

        showStatus("");
        list.hidden = false;
        tasks.forEach((task) => list.appendChild(renderTask(task)));
    }

    async function loadTasks() {
        showStatus("Loading tasks...");
        list.hidden = true;

        try {
            const result = await taskApi(
                "/api/tasks",
                {},
                "Unable to load milestone tasks."
            );
            if (!Array.isArray(result) || !result.every(isTask)) {
                throw new Error("The server returned invalid task data.");
            }

            tasks = result.slice().sort((first, second) =>
                first.dueDate.localeCompare(second.dueDate) ||
                first.id.localeCompare(second.id)
            );
            renderTasks();
        } catch (error) {
            showStatus(
                error instanceof Error ? error.message : "Unable to load milestone tasks.",
                true
            );
        }
    }

    void loadTasks();
})();

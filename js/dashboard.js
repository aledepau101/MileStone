"use strict";

(() => {
  const logic = globalThis.dashboardLogic;
  if (!logic) {
    throw new Error("The dashboard requires dashboard-logic.js to load first.");
  }

  const MILESTONES_PAGE = "thesis-milestones.html";

  const byId = (id) => {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`Dashboard is missing the #${id} element.`);
    }
    return element;
  };

  const els = {
    status: byId("dash-status"),
    ready: byId("dash-ready"),
    empty: byId("dash-empty"),
    deadline: byId("dash-deadline"),
    deadlineDate: byId("dash-deadline-date"),
    deadlineDetail: byId("dash-deadline-detail"),
    deadlineLink: byId("dash-deadline-link"),
    prevCard: byId("dash-prev-card"),
    prevName: byId("dash-prev-name"),
    prevDate: byId("dash-prev-date"),
    prevButton: byId("dash-prev-btn"),
    nextCard: byId("dash-next-card"),
    nextName: byId("dash-next-name"),
    nextDate: byId("dash-next-date"),
    nextButton: byId("dash-next-btn"),
    diamondText: byId("dash-diamond-text"),
    currentHeading: byId("dash-current-heading"),
    currentText: byId("dash-current-text"),
    currentLink: byId("dash-current-link"),
    progressPercent: byId("dash-progress-percent"),
    progressTrack: byId("dash-progress-track"),
    progressFill: byId("dash-progress-fill"),
    progressDetail: byId("dash-progress-detail"),
  };

  const todayKey = logic.getTodayKey();
  let milestones = [];
  let currentIndex = -1;
  let viewIndex = -1;
  let dashboardReady = false;
  let progressRefreshRequested = false;
  let progressRefreshVersion = 0;

  function setSideCard(card, nameElement, dateElement, milestone) {
    // The card keeps its space when empty so the timeline doesn't jump around.
    card.style.visibility = milestone ? "visible" : "hidden";
    card.setAttribute("aria-hidden", String(!milestone));
    nameElement.textContent = milestone ? milestone.name : "";
    nameElement.title = milestone ? milestone.name : "";
    dateElement.textContent = milestone ? logic.formatDateKey(milestone.targetDate) : "";
  }

  function render() {
    const view = logic.getTimelineWindow(milestones, viewIndex);

    setSideCard(els.prevCard, els.prevName, els.prevDate, view.previous);
    setSideCard(els.nextCard, els.nextName, els.nextDate, view.next);
    els.prevButton.disabled = !view.canGoPrevious;
    els.nextButton.disabled = !view.canGoNext;

    els.diamondText.textContent = view.current.name;
    els.diamondText.title = view.current.name;

    els.currentHeading.textContent = logic.getCurrentHeading(view.current, viewIndex, currentIndex);
    els.currentText.textContent = logic.describeMilestone(view.current, todayKey);
    els.currentLink.href = `${MILESTONES_PAGE}?milestone=${encodeURIComponent(view.current.id)}`;
  }

  function renderProgress(tasks) {
    const progress = logic.getProgress(milestones, tasks, todayKey);
    els.progressPercent.textContent = `${progress.percentage}%`;
    els.progressFill.style.width = `${progress.percentage}%`;
    els.progressTrack.setAttribute("aria-valuenow", String(progress.percentage));
    els.progressDetail.textContent =
      `${progress.completedTasks} of ${progress.totalTasks} tasks completed | ` +
      `${progress.completedMilestones} of ${progress.totalMilestones} milestones done`;
  }

  function renderDeadline(finalDeadline) {
    const info = logic.describeDeadline(finalDeadline, todayKey);
    els.deadline.hidden = false;
    els.deadline.classList.toggle("is-overdue", Boolean(info && info.overdue));
    els.deadlineDate.textContent = info ? info.date : "Not set yet";
    els.deadlineDetail.textContent = info
      ? info.detail
      : "Set a final deadline to see how long you have.";
    els.deadlineLink.hidden = Boolean(info);
  }

  function showStatus(message) {
    els.status.textContent = message;
    els.status.hidden = !message;
  }

  function redirectToLogin() {
    try {
      localStorage.removeItem("currentUser");
    } catch {
      //Nothing to clear.
    }
    window.location.assign("login.html");
  }

  async function loadThesis() {
    const response = await fetch("/api/thesis", { credentials: "same-origin" });

    if (response.status === 401) {
      redirectToLogin();
      return null;
    }
    if (!response.ok) {
      throw new Error("Request failed.");
    }

    const data = await response.json().catch(() => ({}));
    return {
      milestones: logic.sortMilestones(data.milestones),
      finalDeadline: data.finalDeadline,
    };
  }

  async function loadTasks(redirectOnUnauthorized = true) {
    const response = await fetch("/api/tasks", { credentials: "same-origin" });

    if (response.status === 401) {
      if (redirectOnUnauthorized) {
        redirectToLogin();
        return null;
      }
      throw new Error("Request failed.");
    }
    if (!response.ok) {
      throw new Error("Request failed.");
    }

    const data = await response.json().catch(() => ({}));
    if (!Array.isArray(data)) {
      throw new Error("The server returned invalid task data.");
    }
    return data;
  }

  async function refreshProgress() {
    const refreshVersion = ++progressRefreshVersion;

    try {
      const tasks = await loadTasks(false);
      if (refreshVersion === progressRefreshVersion) {
        renderProgress(tasks);
      }
    } catch (error) {
      if (refreshVersion === progressRefreshVersion) {
        console.error("Unable to refresh dashboard progress.", error);
      }
    }
  }

  document.addEventListener("tasks:changed", () => {
    if (!dashboardReady) {
      progressRefreshRequested = true;
      return;
    }
    void refreshProgress();
  });

  function move(delta) {
    viewIndex = logic.moveIndex(viewIndex, delta, milestones.length);
    render();
  }

  els.prevButton.addEventListener("click", () => move(-1));
  els.nextButton.addEventListener("click", () => move(1));

  (async () => {
    try {
      const [thesis, tasks] = await Promise.all([loadThesis(), loadTasks()]);
      if (thesis === null || tasks === null) {
        showStatus("Redirecting to log in...");
        return;
      }

      milestones = thesis.milestones;
      showStatus("");
      renderDeadline(thesis.finalDeadline);
      dashboardReady = true;
      if (progressRefreshRequested) {
        progressRefreshRequested = false;
        void refreshProgress();
      }

      if (logic.getDashboardState(milestones) === "empty") {
        els.empty.hidden = false;
        return;
      }

      currentIndex = logic.findCurrentIndex(milestones, todayKey);
      viewIndex = currentIndex;
      els.ready.hidden = false;
      render();
      renderProgress(tasks);
    } catch {
      showStatus("Unable to load your milestones. Refresh the page to try again.");
    }
  })();
})();

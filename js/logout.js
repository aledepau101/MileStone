"use strict";

function shouldCompleteLogout(response) {
  return Boolean(response && (response.ok === true || response.status === 401));
}

const logoutLogicExports = { shouldCompleteLogout };

if (typeof module !== "undefined" && module.exports) {
  module.exports = logoutLogicExports;
}

if (typeof globalThis === "object") {
  globalThis.logoutLogic = logoutLogicExports;
}

if (typeof document !== "undefined") {
  const triggers = document.querySelectorAll("[data-logout]");
  const errorMessage = "Could not log out. You are still signed in. Please try again.";

  function showLogoutError(trigger) {
    const menu = trigger.closest(".app-user-menu");
    if (!menu) {
      throw new Error("The logout control is missing its user menu.");
    }

    let error = menu.querySelector(".app-logout-error");
    if (!error) {
      error = document.createElement("p");
      error.className = "app-logout-error";
      error.setAttribute("role", "alert");
      menu.insertBefore(error, trigger);
    }

    error.textContent = errorMessage;
    error.hidden = false;
    menu.classList.add("has-error");
  }

  async function logOut(trigger) {
    trigger.disabled = true;

    let response;
    try {
      response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      showLogoutError(trigger);
      trigger.disabled = false;
      trigger.focus();
      return;
    }

    if (!shouldCompleteLogout(response)) {
      showLogoutError(trigger);
      trigger.disabled = false;
      trigger.focus();
      return;
    }

    try {
      localStorage.removeItem("currentUser");
    } catch {
      // The server session ended; continue to the login page.
    }
    window.location.assign("login.html");
  }

  triggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      void logOut(trigger);
    });
  });
}

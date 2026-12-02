"use strict";

// Log out: ends the server session, clears the saved user, and returns to the login page.
// Works on any element with data-logout, and on the planner's .planner-profile icon.
(() => {
  const triggers = document.querySelectorAll("[data-logout], .planner-profile");
  if (!triggers.length) return;

  async function logOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // Still sign out on this device even if the server can't be reached.
    }
    try {
      localStorage.removeItem("currentUser");
    } catch {
      //Nothing to clear.
    }
    window.location.assign("login.html");
  }

  triggers.forEach((trigger) => {
    trigger.addEventListener("click", logOut);

    // Real buttons already handle Enter and Space; other elements need this.
    if (trigger.tagName !== "BUTTON") {
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          logOut();
        }
      });
    }
  });
})();

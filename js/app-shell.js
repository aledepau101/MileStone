"use strict";

function getInitial(user) {
    if (user && typeof user.name === "string" && user.name.trim()) {
        return user.name.trim()[0].toUpperCase();
    }

    if (user && typeof user.email === "string" && user.email.trim()) {
        return user.email.trim()[0].toUpperCase();
    }

    return "?";
}

const appShellExports = {
    getInitial,
};

if (typeof module === "object" && module.exports) {
    module.exports = appShellExports;
}

if (typeof globalThis === "object") {
    globalThis.appShell = appShellExports;
}

if (typeof document !== "undefined") {
    const sidebarToggle = document.querySelector(".app-sidebar-toggle");
    const userButton = document.querySelector(".app-user-button");
    const userMenu = document.querySelector(".app-user-menu");
    const logoutItem = document.querySelector(".app-user-menu-item");
    const userInitial = document.querySelector(".app-user-initial");

    let currentUser = null;
    try {
        const storedUser = window.localStorage.getItem("currentUser");
        currentUser = storedUser ? JSON.parse(storedUser) : null;
    } catch {
        // Continue with the fallback initial when saved user data is unavailable.
    }

    if (userInitial) {
        userInitial.textContent = getInitial(currentUser);
    }

    if (sidebarToggle) {
        const storedSidebarState = (() => {
            try {
                return window.localStorage.getItem("appSidebarCollapsed");
            } catch {
                // Use the responsive default when saved sidebar state is unavailable.
                return null;
            }
        })();
        const isCollapsed = storedSidebarState === null
            ? window.matchMedia("(max-width: 760px)").matches
            : storedSidebarState === "true";

        function setSidebarCollapsed(collapsed, persist) {
            document.body.classList.toggle("app-sidebar-collapsed", collapsed);
            const layout = document.querySelector(".app-layout");
            if (layout) {
                layout.classList.toggle("app-sidebar-expanded", !collapsed);
            }
            sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
            const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
            sidebarToggle.setAttribute("aria-label", label);
            sidebarToggle.title = label;

            if (persist) {
                try {
                    window.localStorage.setItem("appSidebarCollapsed", String(collapsed));
                } catch {
                    // Keep the current choice for this page when storage is unavailable.
                }
            }
        }

        setSidebarCollapsed(isCollapsed, false);
        sidebarToggle.addEventListener("click", () => {
            const collapsed = document.body.classList.contains("app-sidebar-collapsed");
            setSidebarCollapsed(!collapsed, true);
        });
    }

    if (userButton && userMenu) {
        function closeUserMenu(restoreFocus) {
            userMenu.hidden = true;
            userButton.setAttribute("aria-expanded", "false");
            if (restoreFocus) {
                userButton.focus();
            }
        }

        userButton.addEventListener("click", () => {
            const shouldOpen = userMenu.hidden;
            userMenu.hidden = !shouldOpen;
            userButton.setAttribute("aria-expanded", String(shouldOpen));
            if (shouldOpen && logoutItem) {
                logoutItem.focus();
            }
        });

        document.addEventListener("click", (event) => {
            if (
                !userMenu.hidden &&
                !userMenu.contains(event.target) &&
                !userButton.contains(event.target)
            ) {
                closeUserMenu(false);
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !userMenu.hidden) {
                closeUserMenu(true);
            }
        });
    }
}

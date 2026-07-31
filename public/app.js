(() => {
  const root = document.documentElement;
  const storedTheme = localStorage.getItem("devsphere-theme");
  if (storedTheme === "dark" || storedTheme === "light") root.dataset.theme = storedTheme;

  document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    localStorage.setItem("devsphere-theme", next);
  });

  const searchBar = document.querySelector("[data-search-bar]");
  document.querySelector("[data-search-toggle]")?.addEventListener("click", () => {
    if (!searchBar) return;
    searchBar.hidden = !searchBar.hidden;
    if (!searchBar.hidden) searchBar.querySelector("input")?.focus();
  });

  document.querySelectorAll("[data-share-url]").forEach((button) => {
    button.addEventListener("click", async () => {
      const url = button.dataset.shareUrl || location.href;
      try {
        if (navigator.share) await navigator.share({ title: document.title, url });
        else {
          await navigator.clipboard.writeText(url);
          const old = button.textContent;
          button.textContent = "Copied";
          setTimeout(() => (button.textContent = old), 1400);
        }
      } catch {
        // User cancelled or clipboard was unavailable.
      }
    });
  });

  document.querySelectorAll("[data-like-post]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.dataset.liked === "true") return;
      button.disabled = true;
      try {
        const response = await fetch(`/api/posts/${button.dataset.likePost}/like`, { method: "POST" });
        const data = await response.json();
        button.querySelector("[data-like-count]").textContent = String(data.count ?? 0);
        if (data.liked) button.dataset.liked = "true";
      } finally {
        button.disabled = false;
      }
    });
  });
})();

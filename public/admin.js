(() => {
  const tokenKey = "devsphere-admin-token";
  let token = sessionStorage.getItem(tokenKey) || "";
  const loginPanel = document.querySelector("[data-login-panel]");
  const dashboard = document.querySelector("[data-dashboard]");
  const loginStatus = document.querySelector("[data-login-status]");
  const generationStatus = document.querySelector("[data-generation-status]");

  const escapeHtml = (value = "") => value.replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" }[char]));

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(options.headers || {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  function showDashboard() {
    loginPanel.classList.add("hidden");
    dashboard.classList.remove("hidden");
  }

  function showLogin(message = "") {
    dashboard.classList.add("hidden");
    loginPanel.classList.remove("hidden");
    if (message) {
      loginStatus.textContent = message;
      loginStatus.classList.remove("hidden");
    }
  }

  function renderPosts(posts) {
    const target = document.querySelector("[data-posts]");
    target.innerHTML = posts.length ? posts.map((post) => `
      <article class="admin-item">
        <div class="admin-item__top"><div><h3>${escapeHtml(post.title)}</h3><p>${escapeHtml(post.content_type)} · score ${post.editor_score} · ${post.reading_minutes} min</p></div><span class="status-pill" data-status="${escapeHtml(post.status)}">${escapeHtml(post.status)}</span></div>
        <p>${escapeHtml(post.excerpt)}</p>
        <div class="admin-item__actions">
          <a href="/post/${encodeURIComponent(post.slug)}" target="_blank">Preview</a>
          ${post.status !== "published" ? `<button data-post-action="publish" data-post-id="${post.id}">Publish</button>` : ""}
          ${post.status !== "draft" ? `<button data-post-action="draft" data-post-id="${post.id}">Draft</button>` : ""}
          ${post.status !== "rejected" ? `<button data-post-action="reject" data-post-id="${post.id}">Reject</button>` : ""}
        </div>
      </article>`).join("") : "<p>No posts yet.</p>";
  }

  function renderRuns(runs) {
    const target = document.querySelector("[data-runs]");
    target.innerHTML = runs.length ? runs.map((run) => `
      <article class="admin-item">
        <div class="admin-item__top"><div><h3>${escapeHtml(run.topic || "Automatic topic selection")}</h3><p>${escapeHtml(run.trigger_source)} · ${escapeHtml(run.started_at)}${run.editor_score == null ? "" : ` · score ${run.editor_score}`}</p></div><span class="status-pill" data-status="${escapeHtml(run.status)}">${escapeHtml(run.status)}</span></div>
        ${run.error ? `<p>${escapeHtml(run.error)}</p>` : ""}
      </article>`).join("") : "<p>No generation runs yet.</p>";
  }

  function fillSettings(settings) {
    for (const key of ["generation_enabled", "auto_publish", "post_interval_hours", "daily_post_limit", "editorial_focus"]) {
      const element = document.getElementById(key);
      if (element && settings[key] != null) element.value = settings[key];
    }
  }

  async function load() {
    const data = await api("/api/admin/status");
    renderPosts(data.posts || []);
    renderRuns(data.runs || []);
    fillSettings(data.settings || {});
    showDashboard();
  }

  document.querySelector("[data-login]").addEventListener("click", async () => {
    token = document.getElementById("token").value.trim();
    if (!token) return;
    loginStatus.classList.add("hidden");
    try {
      await load();
      sessionStorage.setItem(tokenKey, token);
    } catch (error) {
      showLogin(error.message);
    }
  });

  document.querySelector("[data-logout]").addEventListener("click", () => {
    token = "";
    sessionStorage.removeItem(tokenKey);
    showLogin();
  });

  document.querySelector("[data-generate]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    generationStatus.textContent = "Researching sources, writing, moderating, reviewing, and generating the cover…";
    try {
      const topic = document.getElementById("topic").value.trim();
      const result = await api("/api/admin/generate", { method: "POST", body: JSON.stringify({ topic: topic || undefined }) });
      generationStatus.textContent = `Completed: ${result.status}${result.score == null ? "" : ` · editorial score ${result.score}`}`;
      await load();
    } catch (error) {
      generationStatus.textContent = `Failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector("[data-save-settings]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const payload = {};
    for (const key of ["generation_enabled", "auto_publish", "post_interval_hours", "daily_post_limit", "editorial_focus"]) payload[key] = document.getElementById(key).value;
    try {
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify(payload) });
      button.textContent = "Saved";
      setTimeout(() => (button.textContent = "Save settings"), 1200);
    } catch (error) {
      generationStatus.textContent = `Settings failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector("[data-posts]").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-post-action]");
    if (!button) return;
    button.disabled = true;
    try {
      await api(`/api/admin/posts/${button.dataset.postId}/${button.dataset.postAction}`, { method: "POST", body: "{}" });
      await load();
    } catch (error) {
      generationStatus.textContent = error.message;
    }
  });

  document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((item) => item.classList.toggle("active", item === button));
    document.querySelector("[data-posts]").classList.toggle("hidden", button.dataset.tab !== "posts");
    document.querySelector("[data-runs]").classList.toggle("hidden", button.dataset.tab !== "runs");
  }));

  if (token) load().catch(() => showLogin("The saved session is no longer valid."));
})();

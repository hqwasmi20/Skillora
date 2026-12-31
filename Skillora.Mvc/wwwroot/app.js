/* ============================================================
   Skillora — frontend (bold direction)
   Landing + student app, wired to the ASP.NET API
============================================================ */
(() => {
  "use strict";

  const API = {
    me: "/api/auth/me",
    login: "/api/auth/login",
    register: "/api/auth/register",
    google: "/api/auth/google",
    logout: "/api/auth/logout",
    users: "/api/users",
    userMe: "/api/users/me",
    requests: "/api/requests",
    reviews: "/api/reviews",
    skills: "/api/skills",
    mySkills: "/api/user-skills/me",
    userSkills: "/api/user-skills",
    messages: "/api/messages",
    notifications: "/api/notifications",
    adminStats: "/api/admin/stats",
    adminActivity: "/api/admin/activity",
    adminUsers: "/api/users/admin"
  };



  const CATEGORIES = [
    "البرمجة",
    "التصميم",
    "اللغات",
    "الموسيقى",
    "الذكاء الاصطناعي",
    "البيانات",
    "التصوير",
    "الأمن السيبراني",
    "عام"
  ];

  const TINTS = ["var(--lime)", "var(--coral)", "var(--violet-pale)"];

  const state = {
    user: null,
    directory: [],
    mySkills: [],
    requests: [],
    catalog: [],
    reviewsReceived: [],
    reviewsWritten: [],
    route: "",
    params: new URLSearchParams(),
    requestsTab: "in",
    authMode: "login",
    skillType: "Teach",
    reviewTarget: null,
    reviewRating: 0,
    pendingRoute: null,
    dataLoading: false,
    explore: {
      index: 0,
      filter: "all",
      filtersOpen: false,
      sent: new Set(),
      animating: false
    },
    notifications: [],
    unreadCount: 0,
    chatRequestId: null,
    chatTimer: null,
    admin: { tab: "users", stats: null, users: [], skills: [], requests: [], activity: [], error: "" }
  };

  function isAdmin() {
    return state.user?.role === "Admin";
  }

  /* ------------------------------------------------------------
     Small helpers
  ------------------------------------------------------------ */
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Short alias used by the notifications and chat templates.
  const esc = escapeHtml;

  function timeAgo(value) {
    // The server stores UTC; some providers return it without a zone suffix.
    const text = String(value ?? "");
    const zoned = /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`;
    const time = new Date(zoned).getTime();
    if (!Number.isFinite(time)) return "";
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 60) return "الآن";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `قبل ${minutes} د`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `قبل ${hours} س`;
    const days = Math.round(hours / 24);
    if (days < 30) return `قبل ${days} يوم`;
    return new Date(time).toLocaleDateString("ar");
  }

  function initialOf(name) {
    const trimmed = String(name ?? "").trim();
    return trimmed ? Array.from(trimmed)[0] : "ط";
  }

  function tintFor(id) {
    return TINTS[Math.abs(Number(id) || 0) % TINTS.length];
  }

  function sameSkill(a, b) {
    return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  }

  function relativeTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const diff = Date.now() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "الآن";
    if (minutes === 1) return "قبل دقيقة";
    if (minutes === 2) return "قبل دقيقتين";
    if (minutes < 60) return `قبل ${minutes} دقيقة`;
    const hours = Math.floor(minutes / 60);
    if (hours === 1) return "قبل ساعة";
    if (hours === 2) return "قبل ساعتين";
    if (hours < 24) return `قبل ${hours} ساعات`;
    const days = Math.floor(hours / 24);
    if (days === 1) return "أمس";
    if (days === 2) return "قبل يومين";
    if (days < 30) return `قبل ${days} أيام`;
    return new Intl.DateTimeFormat("ar", { day: "numeric", month: "short" }).format(date);
  }

  function formatStars(rating) {
    return "★".repeat(Math.round(rating || 0)) + "☆".repeat(5 - Math.round(rating || 0));
  }

  function firstName(name) {
    return String(name ?? "").trim().split(/\s+/)[0] || "طالب";
  }

  function greeting() {
    const hour = new Date().getHours();
    if (hour < 12) return "صباح الخير";
    if (hour < 17) return "مساء النور";
    return "مساء الخير";
  }

  function byId(id) {
    return state.directory.find((user) => user.id === Number(id)) || null;
  }

  function showError(element, message) {
    if (!element) return;
    element.textContent = message;
    element.hidden = !message;
  }

  function toast(message, type = "success") {
    const stack = $("#toastStack");
    if (!stack) return;
    const item = document.createElement("div");
    item.className = `toast ${type}`;
    item.setAttribute("role", "status");
    item.textContent = message;
    stack.appendChild(item);
    while (stack.children.length > 3) {
      stack.firstElementChild.remove();
    }
    setTimeout(() => {
      item.style.opacity = "0";
      item.style.transform = "translateY(6px)";
      item.style.transition = "opacity .2s ease, transform .2s ease";
      setTimeout(() => item.remove(), 220);
    }, 3400);
  }

  /* ------------------------------------------------------------
     API
  ------------------------------------------------------------ */
  async function api(path, options = {}) {
    const config = { credentials: "include", ...options };
    if (config.body && typeof config.body !== "string") {
      config.body = JSON.stringify(config.body);
    }
    if (config.body) {
      config.headers = { "Content-Type": "application/json", ...(config.headers || {}) };
    }

    const response = await fetch(path, config);
    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (!response.ok) {
      const message =
        (payload && typeof payload === "object" && (payload.message || payload.title)) ||
        (response.status === 401 ? "سجّل دخولك أولاً" : "صار خطأ غير متوقع، جرّب مرة ثانية.");
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }

    return payload;
  }

  async function loadData() {
    if (!state.user || isAdmin()) return;
    state.dataLoading = true;
    const userId = state.user.id;

    const [directory, mySkills, requests, catalog, received, written] = await Promise.all([
      api(API.users).catch(() => []),
      api(API.mySkills).catch(() => []),
      api(`${API.requests}?userId=${userId}`).catch(() => []),
      api(API.skills).catch(() => []),
      api(`${API.reviews}?userId=${userId}`).catch(() => []),
      api(`${API.reviews}?reviewerId=${userId}`).catch(() => [])
    ]);

    state.directory = Array.isArray(directory) ? directory : [];
    state.mySkills = Array.isArray(mySkills) ? mySkills : [];
    state.requests = (Array.isArray(requests) ? requests : []).filter(
      (request) => request.senderId === userId || request.receiverId === userId
    );
    state.catalog = Array.isArray(catalog) ? catalog : [];
    state.reviewsReceived = Array.isArray(received) ? received : [];
    state.reviewsWritten = Array.isArray(written) ? written : [];
    state.dataLoading = false;
    loadNotifications();
  }

  /* ------------------------------------------------------------
     Matching
  ------------------------------------------------------------ */
  function buildMatch(candidate) {
    const mySkills = state.mySkills;
    const myTeach = mySkills.filter((skill) => skill.skillType === "Teach");
    const myLearn = mySkills.filter((skill) => skill.skillType === "Learn");
    const theirTeach = (candidate.skills || []).filter((skill) => skill.skillType === "Teach");
    const theirLearn = (candidate.skills || []).filter((skill) => skill.skillType === "Learn");

    const gives = theirTeach.filter((skill) =>
      myLearn.some((mine) => sameSkill(mine.skillName, skill.skillName))
    );
    const wants = theirLearn.filter((skill) =>
      myTeach.some((mine) => sameSkill(mine.skillName, skill.skillName))
    );

    if (!gives.length && !wants.length) return null;

    const rating = Number(candidate.averageRating) || 0;
    const score = Math.min(
      99,
      Math.round(
        46 +
          (gives.length ? 12 : 0) +
          (wants.length ? 10 : 0) +
          rating * 4.5 +
          Math.min(5, Number(candidate.reviewCount) || 0)
      )
    );

    const takeSkill =
      gives[0] ||
      theirTeach[0] ||
      null;
    const giveSkill =
      myTeach.find((mine) => wants.some((want) => sameSkill(want.skillName, mine.skillName))) ||
      myTeach[0] ||
      null;

    if (!takeSkill || !giveSkill) return null;

    return {
      user: candidate,
      score,
      give: giveSkill.skillName,
      take: takeSkill.skillName,
      full: Boolean(gives.length && wants.length)
    };
  }

  function matchesForMe({ full = true } = {}) {
    return state.directory
      .filter((candidate) => candidate.id !== state.user?.id)
      .map(buildMatch)
      .filter((match) => match && (!full || match.full));
  }

  function scoreForUser(userId) {
    const candidate = byId(userId);
    if (!candidate) return 80;
    const match = buildMatch(candidate);
    return match ? match.score : 80;
  }

  function completedCount() {
    return state.requests.filter((request) => request.status === "Completed").length;
  }

  function averageRating() {
    if (!state.reviewsReceived.length) return null;
    const total = state.reviewsReceived.reduce((sum, review) => sum + review.rating, 0);
    return Math.round((total / state.reviewsReceived.length) * 10) / 10;
  }

  /* ------------------------------------------------------------
     Auth UI
  ------------------------------------------------------------ */
  function updateAuthUi() {
    const loggedIn = Boolean(state.user);
    $$("[data-guest-actions]").forEach((element) => (element.hidden = loggedIn));
    $$("[data-user-actions]").forEach((element) => (element.hidden = !loggedIn));
    $$("[data-user-initial]").forEach((element) => {
      element.textContent = loggedIn ? initialOf(state.user.name) : "ط";
    });
    const admin = isAdmin();
    $$("[data-admin-only]").forEach((element) => (element.hidden = !admin));
    $$("[data-student-only]").forEach((element) => (element.hidden = admin));

    const badge = $("#navReqBadge");
    if (badge) {
      const pending = state.requests.filter(
        (request) => request.receiverId === state.user?.id && request.status === "Pending"
      ).length;
      badge.textContent = String(pending);
      badge.hidden = pending === 0;
    }
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const isRegister = mode === "register";
    $$("[data-auth-mode]").forEach((button) => {
      button.setAttribute("aria-selected", String(button.dataset.authMode === mode));
    });
    $$("[data-register-only]").forEach((field) => (field.hidden = !isRegister));
    const title = $("#authTitle");
    const sub = $("#authSub");
    const submit = $("#authSubmit");
    if (title) title.textContent = isRegister ? "أنشئ حسابك" : "أهلاً فيك من جديد";
    if (sub) {
      sub.textContent = isRegister
        ? "سجّل لتضيف مهاراتك وتتعرّف على زملائك."
        : "سجّل دخولك وكمّل تبادلاتك.";
    }
    if (submit) submit.textContent = isRegister ? "إنشاء الحساب" : "دخول";
    showError($("#authError"), "");
  }


  /* ===================== Notifications ===================== */
  async function loadNotifications() {
    if (!state.user) return;
    try {
      const data = await api(API.notifications);
      state.notifications = data.items || [];
      state.unreadCount = data.unread || 0;
      renderNotifications();
    } catch {}
  }

  function renderNotifications() {
    const badge = $("#notifBadge");
    if (badge) {
      badge.hidden = state.unreadCount <= 0;
      badge.textContent = state.unreadCount > 9 ? "9+" : String(state.unreadCount);
    }
    const list = $("#notifList");
    if (!list) return;
    if (!state.notifications.length) {
      list.innerHTML = '<div class="notif-empty">ما في إشعارات حالياً.</div>';
      return;
    }
    list.innerHTML = state.notifications.map(n => `
      <button type="button" class="notif-item ${n.isRead ? "" : "unread"}" data-notif-id="${n.id}" data-notif-link="${esc(n.link || "#/dashboard")}">
        <p>${esc(n.message || "")}</p>
        <small>${timeAgo(n.createdAt)}</small>
      </button>
    `).join("");
  }

  function toggleNotifPanel(force) {
    const panel = $("#notifPanel");
    const btn = $("#notifBtn");
    if (!panel) return;
    const open = typeof force === "boolean" ? force : panel.hidden;
    panel.hidden = !open;
    btn?.setAttribute("aria-expanded", String(open));
    if (open) loadNotifications();
  }

  async function markAllNotificationsRead() {
    if (!state.user) return;
    try { await api(API.notifications + "/read-all", { method: "POST" }); } catch {}
    state.notifications.forEach(n => n.isRead = true);
    state.unreadCount = 0;
    renderNotifications();
  }

  async function markNotificationRead(id, link) {
    try { await api(API.notifications + "/" + id + "/read", { method: "PATCH" }); } catch {}
    const n = state.notifications.find(x => x.id === id);
    if (n && !n.isRead) { n.isRead = true; state.unreadCount = Math.max(0, state.unreadCount - 1); }
    renderNotifications();
    toggleNotifPanel(false);
    if (link) { location.hash = link; }
  }

  /* ===================== Chat ===================== */
  function openChat(requestId, title) {
    state.chatRequestId = requestId;
    $("#chatTitle").textContent = title || "المحادثة";
    $("#chatSub").textContent = "نسّقوا تفاصيل الجلسة هنا.";
    $("#chatMessages").innerHTML = '<div class="chat-empty">جارٍ تحميل الرسائل...</div>';
    $("#chatInput").value = "";
    openModal($("#chatModal"));
    loadChatMessages();
    clearInterval(state.chatTimer);
    state.chatTimer = setInterval(() => {
      if (!$("#chatModal")?.hidden && state.chatRequestId === requestId) loadChatMessages(true);
    }, 4000);
  }

  function closeChat() {
    state.chatRequestId = null;
    clearInterval(state.chatTimer);
    state.chatTimer = null;
  }

  async function loadChatMessages(silent) {
    const requestId = state.chatRequestId;
    if (!requestId || !state.user) return;
    const box = $("#chatMessages");
    try {
      const msgs = await api(API.messages + "?requestId=" + encodeURIComponent(requestId));
      if (state.chatRequestId !== requestId) return;
      if (!msgs.length) {
        box.innerHTML = '<div class="chat-empty">لا توجد رسائل بعد. ابدأ المحادثة 👋</div>';
        return;
      }
      const wasNearBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
      box.innerHTML = msgs.map(m => {
        const mine = m.senderId === state.user.id;
        return `
          <div class="chat-msg ${mine ? "mine" : ""}">
            <div class="chat-meta"><span>${esc(m.senderName || "")}</span><span>${timeAgo(m.createdAt)}</span></div>
            <p>${esc(m.text || "")}</p>
          </div>`;
      }).join("");
      if (!silent || wasNearBottom) box.scrollTop = box.scrollHeight;
    } catch (e) {
      if (!silent) box.innerHTML = '<div class="chat-empty">تعذر تحميل الرسائل.</div>';
    }
  }

  async function sendChatMessage(event) {
    event.preventDefault();
    const input = $("#chatInput");
    const text = (input?.value || "").trim();
    if (!text || !state.chatRequestId || !state.user) return;
    const btn = $("#chatSend");
    if (btn) btn.disabled = true;
    try {
      await api(API.messages, { method: "POST", body: { requestId: state.chatRequestId, text } });
      input.value = "";
      await loadChatMessages();
    } catch (e) {
      toast("تعذر الإرسال", e.message || "حاول مرة ثانية.");
    } finally {
      if (btn) btn.disabled = false;
      input?.focus();
    }
  }
  function openModal(modal) {
    if (!modal) return;
    closeOtherModals(modal);
    modal.hidden = false;
    document.body.classList.add("modal-open");
    const focusTarget = modal.querySelector("input, textarea, select, button:not(.modal-close)");
    if (focusTarget) setTimeout(() => focusTarget.focus(), 40);
  }

  function closeOtherModals(except) {
    $$(".modal-layer").forEach((layer) => {
      if (layer !== except) layer.hidden = true;
    });
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.hidden = true;
    if (!$$(".modal-layer").some((layer) => !layer.hidden)) {
      document.body.classList.remove("modal-open");
    }
  }

  function openAuth(mode = "login") {
    setAuthMode(mode === "signup" ? "register" : mode);
    const submit = $("#authSubmit");
    if (submit) {
      submit.disabled = false;
      submit.textContent = state.authMode === "register" ? "إنشاء الحساب" : "دخول";
    }
    openModal($("#authModal"));
  }

  async function afterAuth() {
    try {
      const me = await api(API.me);
      if (me && me.id) state.user = me;
    } catch {
      /* keep the login payload if the profile lookup fails */
    }
    updateAuthUi();
    try {
      await loadData();
    } catch {
      toast("تم الدخول، لكن تعذّر تحميل بياناتك.", "error");
    }
    closeModal($("#authModal"));
    const target = state.pendingRoute;
    state.pendingRoute = null;
    if (target) {
      if (location.hash === target) handleRoute();
      else location.hash = target;
    } else if (location.hash === "#/dashboard") {
      handleRoute();
    } else {
      location.hash = "#/dashboard";
    }
  }

  function renderMarquee() {
    const track = $("#marqueeTrack");
    if (!track) return;
    const items = [
      "Python", "تصميم الواجهات", "العود", "الإنجليزي", "Excel", "التصوير",
      "React", "الفرنسي", "الأمن السيبراني", "الجيتار", "Figma", "الكتابة الإبداعية",
      "Python", "تصميم الواجهات", "العود", "الإنجليزي", "Excel", "التصوير",
      "React", "الفرنسي", "الأمن السيبراني", "الجيتار", "Figma", "الكتابة الإبداعية"
    ];
    track.innerHTML = items
      .map(
        (item) =>
          `<span class="marquee-item">${escapeHtml(item)}<span class="marquee-dot"></span></span>`
      )
      .join("");
  }

  /* ------------------------------------------------------------
     Router & shell
  ------------------------------------------------------------ */
  function updateNav(path) {
    $$("[data-nav]").forEach((link) => {
      const active = link.dataset.nav === path;
      link.classList.toggle("active", active);
      if (active && link.closest(".app-nav")) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function showLanding() {
    const home = $("#homePage");
    const app = $("#appPage");
    if (home) home.hidden = false;
    if (app) app.hidden = true;
    document.body.classList.remove("app-mode");
    const content = $("#appContent");
    if (content) content.classList.remove("explore-mode");
    state.route = "landing";
    document.title = "Skillora — تبادل المهارات بين طلاب الجامعات";
  }

  function showApp(path, params) {
    const home = $("#homePage");
    const app = $("#appPage");
    if (home) home.hidden = true;
    if (app) app.hidden = false;
    document.body.classList.add("app-mode");
    state.route = path;
    state.params = params;
    updateNav(path);
    const titles = {
      dashboard: "لوحتي",
      explore: "تطابق",
      requests: "الطلبات",
      exchanges: "تبادلاتي",
      profile: "ملفي",
      admin: "لوحة الإدارة"
    };
    document.title = `Skillora — ${titles[path] || "لوحتي"}`;
    window.scrollTo(0, 0);
  }

  let routeSeq = 0;

  function exploreStateSignature() {
    const wallet = state.mySkills
      .map((skill) => `${skill.skillType}:${skill.skillName}`)
      .sort();
    const matches = matchesForMe()
      .map((match) => `${match.user.id}:${match.give}>${match.take}:${match.score}:${match.full}`)
      .sort();
    return `${wallet.join(",")}|${matches.join(",")}`;
  }

  function handleRoute() {
    const hash = location.hash || "";
    if (hash.startsWith("#/")) {
      const raw = hash.slice(2);
      const [pathPart, queryPart] = raw.split("?");
      const path = pathPart || "dashboard";
      const params = new URLSearchParams(queryPart || "");

      if (!state.user) {
        state.pendingRoute = hash;
        showLanding();
        openAuth("login");
        return;
      }

      // Role-based routing: administrators only use the admin page, students never see it.
      if (isAdmin() && path !== "admin") {
        location.hash = "#/admin";
        return;
      }
      if (!isAdmin() && path === "admin") {
        toast("هذه الصفحة للإدارة فقط.", "error");
        location.hash = "#/dashboard";
        return;
      }

      if (path === "explore") {
        const category = params.get("category");
        if (category && CATEGORIES.includes(category)) {
          state.explore.filter = category;
          state.explore.index = 0;
        } else if (!category) {
          state.explore.filter = "all";
          state.explore.index = 0;
        }
        state.explore.filtersOpen = false;
      }

      showApp(path, params);
      const seq = ++routeSeq;

      if (path === "explore") {
        renderCurrent();
        const before = exploreStateSignature();
        loadData()
          .then(() => {
            if (seq !== routeSeq || state.route !== "explore" || !state.user) return;
            updateAuthUi();
            if (!state.explore.animating && exploreStateSignature() !== before) renderExplore();
          })
          .catch(() => {});
        return;
      }

      const content = $("#appContent");
      if (content) {
        content.innerHTML = `<div class="loading-state"><span class="spinner"></span> جارٍ التحميل…</div>`;
      }
      if (path === "admin") {
        loadAdminData().then(() => {
          if (seq !== routeSeq || state.route !== "admin" || !state.user) return;
          updateAuthUi();
          renderCurrent();
        });
        return;
      }
      loadData()
        .catch(() => {})
        .then(() => {
          if (seq !== routeSeq || state.route !== path || !state.user) return;
          updateAuthUi();
          renderCurrent();
        });
      return;
    }

    routeSeq += 1;
    showLanding();
  }

  function renderCurrent() {
    if (!state.user) return;
    const content = $("#appContent");
    if (!content) return;

    if (state.route === "explore") {
      content.classList.add("explore-mode");
      renderExplore();
      return;
    }

    content.classList.remove("explore-mode");
    content.innerHTML = `<div class="loading-state"><span class="spinner"></span> جارٍ التحميل…</div>`;
    updateAuthUi();

    switch (state.route) {
      case "requests":
        renderRequests();
        break;
      case "exchanges":
        renderExchanges();
        break;
      case "profile":
        renderProfile();
        break;
      case "admin":
        renderAdmin();
        break;
      default:
        renderDashboard();
        break;
    }
  }

  /* ------------------------------------------------------------
     Administration (Admin role only — the server enforces this too)
  ------------------------------------------------------------ */
  async function loadAdminData() {
    const admin = state.admin;
    admin.error = "";
    try {
      const [stats, users, skills, requests, activity, reviews] = await Promise.all([
        api(API.adminStats),
        api(API.adminUsers),
        api(`${API.skills}?includeInactive=true`),
        api(API.requests),
        api(`${API.adminActivity}?take=100`), api("/api/admin/reviews")
      ]);
      admin.stats = stats;
      admin.reviews = reviews;
      admin.users = users || [];
      admin.skills = skills || [];
      admin.requests = requests || [];
      admin.activity = activity || [];
    } catch (error) {
      admin.error = error.message || "تعذّر تحميل بيانات الإدارة.";
    }
  }

  const STATUS_LABELS = {
    Pending: "معلّق",
    Accepted: "مقبول",
    Rejected: "مرفوض",
    Cancelled: "ملغى",
    Completed: "مكتمل"
  };

  function adminDate(value) {
    if (!value) return "";
    try {
      return new Date(value).toLocaleDateString("ar", { year: "numeric", month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function manageButton(action, id, title) {
    return `<button type="button" class="btn btn-sm btn-outline-dark" data-manage="${action}" data-id="${id}">${title}</button>`;
  }

  function renderReviews() {
    if (!state.admin.reviews?.length) return '<div class="empty-state">لا توجد تقييمات بعد.</div>';
    return `<div class="admin-table-wrap"><table class="admin-table">
      <thead><tr><th>الطلب</th><th>الكاتب</th><th>المستلم</th><th>التقييم</th><th>التعليق</th><th>إجراء</th></tr></thead>
      <tbody>${state.admin.reviews.map(r => `<tr>
        <td data-label="الطلب">#${r.requestId}</td>
        <td data-label="الكاتب">${esc(r.author)}</td><td data-label="المستلم">${esc(r.recipient)}</td>
        <td data-label="التقييم">${r.rating} / 5</td><td data-label="التعليق">${esc(r.comment || "—")}</td>
        <td data-label="إجراء">${r.comment ? manageButton("comment",r.id,"إزالة التعليق") : "—"}</td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  function editRecord(kind, id) {
    const person = kind === "users";
    const item = state.admin[kind].find(row => row.id === id);
    const dialog = document.createElement("dialog");
    dialog.className = "manage-dialog";
    dialog.dir = "rtl";
    dialog.innerHTML = `<form>
      <h2>${person ? "تعديل بيانات الطالب" : "تعديل المهارة"}</h2>
      <label>${person ? "الاسم" : "المهارة"}<input name="title" required maxlength="${person ? 80 : 100}" value="${esc(person ? item.name : item.skillName)}"></label>
      <label>${person ? "الجامعة أو التخصص" : "التصنيف"}<input name="extra" maxlength="${person ? 120 : 50}" ${person ? "" : "required"} value="${esc(person ? item.university : item.category)}"></label>
      <div><button class="btn btn-violet">حفظ التعديلات</button> <button class="btn btn-outline-dark" type="button">إلغاء</button></div>
      <p role="alert"></p></form>`;
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.querySelector('[type="button"]').onclick = () => dialog.close();
    dialog.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      const data = new FormData(e.target);
      const submit = e.target.querySelector("button");
      submit.disabled = true;
      try {
        await api(`/api/admin/${kind}/${id}`, { method:"PATCH", body:{name:data.get("title"),extra:data.get("extra")} });
        dialog.close();
        toast("تم حفظ التعديلات.");
        await loadAdminData();
        if (state.route === "admin") renderAdmin();
      } catch (err) {
        dialog.querySelector("p").textContent = err.message;
        submit.disabled = false;
      }
    };
    dialog.showModal();
  }

  function renderAdminUsers() {
    const users = state.admin.users;
    if (!users.length) return `<div class="empty-state"><strong>ما في مستخدمين</strong></div>`;
    return `
      <div class="admin-table-wrap">
        <table class="admin-table">
          <caption class="sr-only">قائمة المستخدمين</caption>
          <thead><tr><th scope="col">#</th><th scope="col">الاسم</th><th scope="col">البريد</th><th scope="col">الدور</th><th scope="col">الطلبات</th><th scope="col">الحالة</th><th scope="col">إجراء</th></tr></thead>
          <tbody>
            ${users.map((user) => {
              const self = user.id === state.user.id;
              return `<tr>
                <td data-label="#">${user.id}</td>
                <td data-label="الاسم">${escapeHtml(user.name)}</td>
                <td data-label="البريد" dir="ltr">${escapeHtml(user.email)}</td>
                <td data-label="الدور">${user.role === "Admin" ? "مشرف" : "طالب"}</td>
                <td data-label="الطلبات">${user.sentRequests} مرسل / ${user.receivedRequests} وارد</td>
                <td data-label="الحالة"><span class="status-pill ${user.isActive ? "status-accepted" : "status-cancelled"}">${user.isActive ? "نشط" : "معطّل"}</span></td>
                <td data-label="إجراء"><div class="manage-actions">${self ? "حسابك" : `
                  ${user.role === "Student" ? manageButton("users",user.id,"تعديل") +
                    `<button class="btn btn-sm btn-outline-dark" data-admin-user="${user.id}" data-active="${!user.isActive}">${user.isActive ? "تعطيل" : "تفعيل"}</button>` : ""}
                  ${state.admin.stats.owner && user.isActive ? manageButton("access",user.id,user.role === "Admin" ? "إزالة الإشراف" : "منح الإشراف") : ""}
                `}</div></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderAdminSkills() {
    const skills = state.admin.skills;
    return `
      <form class="admin-skill-form" id="adminSkillForm" novalidate>
        <label class="field">
          <span>اسم المهارة</span>
          <input name="skillName" required minlength="2" maxlength="100" autocomplete="off">
        </label>
        <label class="field">
          <span>التصنيف</span>
          <select name="category" required>
            ${CATEGORIES.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("")}
          </select>
        </label>
        <button type="submit" class="btn btn-violet">إضافة مهارة</button>
        <p class="form-error" id="adminSkillError" role="alert" hidden></p>
      </form>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <caption class="sr-only">كتالوج المهارات</caption>
          <thead><tr><th scope="col">#</th><th scope="col">المهارة</th><th scope="col">التصنيف</th><th scope="col">الحالة</th><th scope="col">إجراء</th></tr></thead>
          <tbody>
            ${skills.map((skill) => `<tr>
              <td data-label="#">${skill.id}</td>
              <td data-label="المهارة">${escapeHtml(skill.skillName)}</td>
              <td data-label="التصنيف">${escapeHtml(skill.category)}</td>
              <td data-label="الحالة"><span class="status-pill ${skill.isActive ? "status-accepted" : "status-cancelled"}">${skill.isActive ? "مفعّلة" : "موقوفة"}</span></td>
              <td data-label="إجراء"><div class="manage-actions">${manageButton("skills",skill.id,"تعديل")}<button type="button" class="btn btn-sm ${skill.isActive ? "btn-outline-dark" : "btn-violet"}" data-admin-skill="${skill.id}" data-active="${!skill.isActive}">${skill.isActive ? "إيقاف" : "تفعيل"}</button>${manageButton("deleteSkill",skill.id,"حذف")}</div></td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderAdminRequests() {
    const requests = state.admin.requests;
    if (!requests.length) return `<div class="empty-state"><strong>ما في طلبات تبادل بعد</strong></div>`;
    return `
      <div class="admin-table-wrap">
        <table class="admin-table">
          <caption class="sr-only">طلبات التبادل</caption>
          <thead><tr><th scope="col">#</th><th scope="col">المرسل</th><th scope="col">المستلم</th><th scope="col">التبادل</th><th scope="col">الحالة</th><th scope="col">آخر تحديث</th><th scope="col">إجراء</th></tr></thead>
          <tbody>
            ${requests.map((request) => {
              const open = request.status === "Pending" || request.status === "Accepted";
              return `<tr>
                <td data-label="#">${request.id}</td>
                <td data-label="المرسل">${escapeHtml(request.senderName)}</td>
                <td data-label="المستلم">${escapeHtml(request.receiverName)}</td>
                <td data-label="التبادل">${escapeHtml(request.offeredSkill)} ⇄ ${escapeHtml(request.requestedSkill)}</td>
                <td data-label="الحالة"><span class="status-pill status-${String(request.status).toLowerCase()}">${STATUS_LABELS[request.status] || escapeHtml(request.status)}</span></td>
                <td data-label="آخر تحديث">${adminDate(request.updatedAt)}</td>
                <td data-label="إجراء">${open ? `<button type="button" class="btn btn-sm btn-outline-dark" data-admin-cancel="${request.id}">إلغاء</button>` : `<span class="admin-muted">—</span>`}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderAdminActivity() {
    const logs = state.admin.activity;
    if (!logs.length) return `<div class="empty-state"><strong>ما في نشاط مسجّل</strong></div>`;
    return `<ol class="admin-activity">
      ${logs.map((log) => `<li>
        <strong>${escapeHtml(log.userName || "النظام")}</strong>
        <span>${escapeHtml(log.details || log.action)}</span>
        <time datetime="${escapeHtml(log.createdAt)}">${adminDate(log.createdAt)}</time>
      </li>`).join("")}
    </ol>`;
  }

  function renderAdmin() {
    const content = $("#appContent");
    if (!content) return;
    const admin = state.admin;
    if (admin.error) {
      content.innerHTML = `<div class="page"><div class="empty-state"><strong>تعذّر التحميل</strong><span>${escapeHtml(admin.error)}</span>
        <button type="button" class="btn btn-violet btn-sm" data-admin-reload>إعادة المحاولة</button></div></div>`;
      return;
    }
    const stats = admin.stats || { requests: {} };
    const requestsCount = Object.values(stats.requests || {}).reduce((sum, count) => sum + count, 0);
    const tabs = [
      ["users", "المستخدمون"],
      ["skills", "المهارات"],
      ["requests", "الطلبات"],
      ["reviews", "التقييمات"], ["activity", "سجل النشاط"]
    ];
    const body = {
      users: renderAdminUsers,
      skills: renderAdminSkills,
      requests: renderAdminRequests,
      reviews: renderReviews, activity: renderAdminActivity
    }[admin.tab] || renderAdminUsers;

    content.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">لوحة الإدارة</h1>
            <p class="page-sub">إدارة الحسابات والمهارات ومتابعة التبادلات والتقييمات.</p>
          </div>
        </div>

        <div class="admin-stats">
          <div class="admin-stat"><span>كل الحسابات</span><strong>${stats.users ?? 0}</strong></div>
          <div class="admin-stat"><span>جلسات مكتملة</span><strong>${stats.requests?.Completed ?? 0}</strong></div>
          <div class="admin-stat"><span>الطلاب النشطون</span><strong>${stats.activeStudents ?? 0} / ${stats.students ?? 0}</strong></div>
          <div class="admin-stat"><span>المهارات المفعّلة</span><strong>${stats.activeSkills ?? 0} / ${stats.skills ?? 0}</strong></div>
          <div class="admin-stat"><span>طلبات معلّقة</span><strong>${stats.requests?.Pending ?? 0}</strong></div>
          <div class="admin-stat"><span>كل الطلبات</span><strong>${requestsCount}</strong></div>
          <div class="admin-stat"><span>التقييمات</span><strong>${stats.reviews ?? 0}</strong></div>
        </div>

        <div class="tabs" role="tablist" aria-label="أقسام الإدارة">
          ${tabs.map(([key, label]) => `<button type="button" role="tab" class="${admin.tab === key ? "active" : ""}" aria-selected="${admin.tab === key}" data-admin-tab="${key}">${label}</button>`).join("")}
        </div>

        <div class="manage-tools"><input type="search" placeholder="ابحث في هذا القسم" aria-label="ابحث في هذا القسم" id="adminSearch"><button class="btn btn-sm btn-violet" data-admin-reload>تحديث</button></div>
        <section class="admin-panel" aria-live="polite">${body()}<p id="adminEmpty" hidden>لا توجد نتائج مطابقة.</p></section>
      </div>`;
  }

  async function adminAction(run, successMessage) {
    try {
      await run();
      toast(successMessage);
    } catch (error) {
      toast(error.message, "error");
    }
    await loadAdminData();
    if (state.route === "admin") renderAdmin();
  }

  async function handleAdminSkillSubmit(form) {
    const errorBox = $("#adminSkillError");
    const skillName = form.skillName.value.trim();
    const category = form.category.value;
    if (skillName.length < 2) {
      showError(errorBox, "اكتب اسم المهارة (حرفين على الأقل).");
      form.skillName.focus();
      return;
    }
    showError(errorBox, "");
    try {
      await api(API.skills, { method: "POST", body: { skillName, category } });
      toast("تمت إضافة المهارة.");
      await loadAdminData();
      renderAdmin();
    } catch (error) {
      showError(errorBox, error.message);
    }
  }

  function bindAdminEvents() {
    document.addEventListener("input", e => {
      if (e.target.id !== "adminSearch") return;
      const q = e.target.value.toLowerCase().trim();
      const rows = document.querySelectorAll(".admin-panel tbody tr, .admin-activity li");
      let count = 0;
      rows.forEach(row => {
        const match = row.textContent.toLowerCase().includes(q);
        row.style.display = match ? "" : "none";
        if (match) count++;
      });
      $("#adminEmpty").hidden = !rows.length || count > 0;
    });
    document.addEventListener("click", (event) => {
      if (state.route !== "admin") return;
      const target = event.target;
      const control = target.closest("[data-manage]");
      if (control) {
        const action = control.dataset.manage;
        const id = Number(control.dataset.id);
        if (action === "users" || action === "skills") return editRecord(action, id);
        if (action === "access") {
          const user = state.admin.users.find(u => u.id === id);
          const admin = user.role !== "Admin";
          if (confirm(`${admin ? "منح صلاحيات الإدارة عبر Google" : "إزالة صلاحيات الإدارة"} لحساب ${user.email}؟`))
            adminAction(() => api(`/api/admin/users/${id}/access`, {method:"PATCH",body:{admin}}), "تم تحديث الصلاحيات.");
          return;
        }
        const skill = action === "deleteSkill";
        if (confirm(skill ? "حذف هذه المهارة نهائيًا؟" : "إزالة التعليق نهائيًا مع الاحتفاظ بعدد النجوم؟")) {
          const path = skill ? `skills/${id}` : `reviews/${id}/comment`;
          adminAction(() => api("/api/admin/" + path, {method:"DELETE"}), skill ? "تم حذف المهارة." : "تمت إزالة التعليق.");
        }
        return;
      }
      const tab = target.closest("[data-admin-tab]");
      if (tab) {
        state.admin.tab = tab.dataset.adminTab;
        renderAdmin();
        return;
      }
      if (target.closest("[data-admin-reload]")) {
        loadAdminData().then(renderAdmin);
        return;
      }
      const userBtn = target.closest("[data-admin-user]");
      if (userBtn) {
        const isActive = userBtn.dataset.active === "true";
        if (!isActive && !confirm("هل تريد تعطيل الحساب؟ لن يتمكّن المستخدم من تسجيل الدخول.")) return;
        adminAction(
          () => api(`${API.users}/${userBtn.dataset.adminUser}/status`, { method: "PATCH", body: { isActive } }),
          isActive ? "تم تفعيل الحساب." : "تم تعطيل الحساب."
        );
        return;
      }
      const skillBtn = target.closest("[data-admin-skill]");
      if (skillBtn) {
        const isActive = skillBtn.dataset.active === "true";
        adminAction(
          () => api(`${API.skills}/${skillBtn.dataset.adminSkill}/status`, { method: "PATCH", body: { isActive } }),
          isActive ? "تم تفعيل المهارة." : "تم إيقاف المهارة."
        );
        return;
      }
      const cancelBtn = target.closest("[data-admin-cancel]");
      if (cancelBtn) {
        if (!confirm("إلغاء طلب التبادل هذا؟ بيوصل إشعار للطرفين.")) return;
        adminAction(
          () => api(`${API.requests}/${cancelBtn.dataset.adminCancel}/cancel`, { method: "PATCH" }),
          "تم إلغاء الطلب."
        );
      }
    });
    document.addEventListener("submit", (event) => {
      if (event.target?.id !== "adminSkillForm") return;
      event.preventDefault();
      handleAdminSkillSubmit(event.target);
    });
  }

  function pendingIncoming() {
    return state.requests.filter(
      (request) => request.receiverId === state.user?.id && request.status === "Pending"
    );
  }

  function nextAccepted() {
    const accepted = state.requests.filter((request) => request.status === "Accepted");
    accepted.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    return accepted[0] || null;
  }

  function otherName(request) {
    return request.senderId === state.user.id ? request.receiverName : request.senderName;
  }

  function otherId(request) {
    return request.senderId === state.user.id ? request.receiverId : request.senderId;
  }

  function hasReviewed(requestId) {
    return state.reviewsWritten.some(
      (review) => review.requestId === requestId && review.reviewerId === state.user.id
    );
  }

  /* ------------------------------------------------------------
     Dashboard
  ------------------------------------------------------------ */
  function renderDashboard() {
    const content = $("#appContent");
    if (!content) return;

    const user = state.user;
    const incoming = pendingIncoming();
    const session = nextAccepted();
    const done = completedCount();
    const goal = 8;
    const ratio = Math.min(1, done / goal);
    const rating = averageRating();
    const latestReview = state.reviewsReceived[0];
    const matches = matchesForMe().slice(0, 3);

    const teachSkills = state.mySkills.filter((skill) => skill.skillType === "Teach");
    const learnSkills = state.mySkills.filter((skill) => skill.skillType === "Learn");

    let subtitle;
    if (session && incoming.length) {
      subtitle = `عندك جلسة قيد التنفيذ، و${incoming.length === 1 ? "طلب واحد ينتظرك" : incoming.length === 2 ? "طلبان ينتظرانك" : `${incoming.length} طلبات تنتظرك`}.`;
    } else if (session) {
      subtitle = "عندك جلسة قيد التنفيذ، كمّلها وقيّموها.";
    } else if (incoming.length) {
      subtitle = incoming.length === 1
        ? "عندك طلب واحد ينتظر ردّك."
        : incoming.length === 2
          ? "عندك طلبان ينتظران ردّك."
          : `عندك ${incoming.length} طلبات تنتظر ردّك.`;
    } else {
      subtitle = "جاهز لأول تبادل؟ اختر مهارة وابدأ.";
    }

    const nextCard = session
      ? `
        <section class="dash-card card-next">
          <div class="card-next-head">
            <p class="card-kicker">جلستك القادمة</p>
            <span class="pill-lime">قيد التنفيذ</span>
          </div>
          <div>
            <h2>${escapeHtml(session.offeredSkill)} ⇄ ${escapeHtml(session.requestedSkill)}</h2>
            <p>مع ${escapeHtml(otherName(session))} · الطلب #${session.id} · اتّفقوا على الموعد المناسب لكم</p>
          </div>
          <div class="card-next-actions">
            <button type="button" class="btn btn-white" data-session-join="${session.id}">انضم للجلسة</button>
            <button type="button" class="btn btn-soft-violet" data-request-action="complete" data-request-id="${session.id}">أنهِ التبادل</button>
          </div>
        </section>`
      : `
        <section class="dash-card card-next">
          <div class="card-next-head">
            <p class="card-kicker">جلستك القادمة</p>
            <span class="pill-lime">ابدأ الآن</span>
          </div>
          <div>
            <h2>ما عندك جلسة قيد التنفيذ</h2>
            <p>تصفّح ملفات زملائك وأرسل طلب تبادل لمن يناسبك.</p>
          </div>
          <div class="card-next-actions">
            <a class="btn btn-white" href="#/explore">شوف التطابقات</a>
          </div>
        </section>`;

    const ringDash = Math.round(ratio * 314);

    const requestsHtml = incoming.length
      ? incoming
          .slice(0, 3)
          .map((request) => {
            const score = scoreForUser(request.senderId);
            return `
            <div class="req-item">
              <div class="req-person">
                <span class="req-avatar" style="background:${tintFor(request.senderId)}">${escapeHtml(initialOf(request.senderName))}</span>
                <div class="req-info">
                  <p class="req-name">${escapeHtml(request.senderName)}</p>
                  <p class="req-when">${escapeHtml(relativeTime(request.createdAt))}</p>
                </div>
                <p class="req-score">${score}%</p>
              </div>
              <div class="req-chips">
                <span class="chip-dark">يعلّمك ${escapeHtml(request.offeredSkill)}</span>
                <span class="chip-swap" aria-hidden="true">⇄</span>
                <span class="chip-outline">مقابل ${escapeHtml(request.requestedSkill)}</span>
              </div>
              <div class="req-actions">
                <button type="button" class="btn btn-violet" data-request-action="accept" data-request-id="${request.id}">قبول</button>
                <button type="button" class="btn btn-outline" data-request-action="reject" data-request-id="${request.id}">اعتذار</button>
              </div>
            </div>`;
          })
          .join("")
      : `
        <div class="empty-state">
          <strong>ما في طلبات تنتظرك حالياً</strong>
          <span>لمّا يرسل لك زميل طلب تبادل بيطلع هنا مباشرة.</span>
          <a class="btn btn-outline btn-sm" href="#/explore">استكشف الطلاب</a>
        </div>`;

    const walletHtml = `
      <div class="wallet-grid">
        <div class="wallet-col">
          <p class="wallet-label">أعلّم</p>
          ${
            teachSkills.length
              ? teachSkills
                  .map(
                    (skill) => `
                <span class="skill-chip">
                  <span>${escapeHtml(skill.skillName)}</span>
                  <button type="button" class="skill-chip-x" data-remove-skill="${skill.id}" aria-label="حذف ${escapeHtml(skill.skillName)}">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-x"></use></svg>
                  </button>
                </span>`
                  )
                  .join("")
              : `<div class="wallet-empty">أضف مهارة بتقدر تشرحها لزملائك.</div>`
          }
        </div>
        <div class="wallet-col">
          <p class="wallet-label">أتعلّم</p>
          ${
            learnSkills.length
              ? learnSkills
                  .map(
                    (skill) => `
                <span class="skill-chip skill-chip-learn">
                  <span>${escapeHtml(skill.skillName)}</span>
                  <button type="button" class="skill-chip-x" data-remove-skill="${skill.id}" aria-label="حذف ${escapeHtml(skill.skillName)}">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-x"></use></svg>
                  </button>
                </span>`
                  )
                  .join("")
              : `<div class="wallet-empty">شو حاب تتعلّم؟ أضف المهارة هون.</div>`
          }
        </div>
      </div>`;

    const suggestHtml = matches.length
      ? `<div class="suggest-grid">
          ${matches
            .map(
              (match) => `
            <a class="suggest-card" href="#/explore">
              <span class="suggest-avatar" style="background:${tintFor(match.user.id)}">${escapeHtml(initialOf(match.user.name))}</span>
              <span class="suggest-name">${escapeHtml(match.user.name)}</span>
              <span class="suggest-skill">يعلّم ${escapeHtml(match.take)}</span>
              <span class="suggest-score">${match.score}%</span>
            </a>`
            )
            .join("")}
        </div>`
      : `<div class="empty-state">
          <strong>لسّا ما لقينا تطابق مناسب</strong>
          <span>أضف مهاراتك واهتماماتك لنقترح زملاء يناسبونك.</span>
          <button type="button" class="btn btn-violet btn-sm" data-open-skill>أضف مهارة</button>
        </div>`;

    content.innerHTML = `
      <div class="dash">
        <div class="dash-head">
          <h1 class="dash-hi">${escapeHtml(greeting())} يا ${escapeHtml(firstName(user.name))}.<br><span>${escapeHtml(subtitle)}</span></h1>
          <a class="btn btn-violet btn-lg" href="#/explore">+ تبادل جديد</a>
        </div>

        <div class="dash-grid">
          ${nextCard}

          <section class="dash-card card-progress">
            <p class="card-kicker-muted">تقدّمك هالفصل</p>
            <div class="ring-row">
              <svg class="ring-svg" viewBox="0 0 120 120" role="img" aria-label="${done} تبادلات مكتملة من هدف ${goal}">
                <circle class="ring-track" cx="60" cy="60" r="50"></circle>
                <circle class="ring-value" cx="60" cy="60" r="50" stroke-dasharray="${ringDash} 314" transform="rotate(-90 60 60)"></circle>
              </svg>
              <div>
                <p class="ring-number">${done}<span>/${goal}</span></p>
                <p class="ring-caption">تبادلات مكتملة</p>
              </div>
            </div>
          </section>

          <section class="dash-card card-rep">
            <p class="card-kicker">سمعتك</p>
            <div>
              <p class="rep-number">${rating === null ? "—" : rating}</p>
              <p class="rep-caption">${
                rating === null
                  ? "لسا ما وصلتك تقييمات · أكمل أول تبادل"
                  : `${state.reviewsReceived.length} ${state.reviewsReceived.length === 1 ? "تقييم" : "تقييمات"}${
                      latestReview?.comment
                        ? ` · آخر تقييم: «${escapeHtml(latestReview.comment.slice(0, 28))}${latestReview.comment.length > 28 ? "…" : ""}»`
                        : " · من ٥ نجوم"
                    }`
              }</p>
            </div>
          </section>

          <section class="dash-card card-requests">
            <div class="card-head">
              <h2>طلبات تنتظرك</h2>
              <a class="card-link" href="#/requests">الكل ←</a>
            </div>
            ${requestsHtml}
          </section>

          <section class="dash-card card-wallet">
            <div class="card-head">
              <h2>محفظة مهاراتي</h2>
              <button type="button" class="btn btn-outline-dark" data-open-skill>+ إضافة</button>
            </div>
            ${walletHtml}
          </section>

          <section class="dash-card card-suggest">
            <div class="card-head">
              <h2>يكمّلونك</h2>
              ${matches.length ? `<a class="card-link" href="#/explore">عرض الكل ←</a>` : ""}
            </div>
            ${suggestHtml}
          </section>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------
     Explore — match deck
  ------------------------------------------------------------ */
  function explorePool() {
    const matches = matchesForMe();
    const filter = state.explore.filter;
    if (filter === "all") return matches;
    return matches.filter((match) =>
      (match.user.skills || []).some(
        (skill) => skill.skillType === "Teach" && skill.category === filter
      )
    );
  }

  function exploreCategories() {
    const categories = new Set();
    matchesForMe().forEach((match) => {
      (match.user.skills || []).forEach((skill) => {
        if (skill.skillType === "Teach" && CATEGORIES.includes(skill.category)) {
          categories.add(skill.category);
        }
      });
    });
    return Array.from(categories);
  }

  function renderExplore() {
    const content = $("#appContent");
    if (!content) return;
    content.classList.add("explore-mode");
    updateNav("explore");

    const teachSkills = state.mySkills.filter((skill) => skill.skillType === "Teach");
    const learnSkills = state.mySkills.filter((skill) => skill.skillType === "Learn");

    if (!teachSkills.length || !learnSkills.length) {
      content.innerHTML = `
        <div class="explore-page">
          <div class="explore-empty">
            <span class="explore-empty-icon">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-swap"></use></svg>
            </span>
            <h2>كمّل محفظتك أول</h2>
            <p>أضف مهارة واحدة على الأقل بتقدر تعلّمها، ومهارة حاب تتعلّمها.</p>
            <button type="button" class="btn btn-lime btn-lg" data-open-skill>أضف مهارة</button>
            <a class="btn btn-ghost-dark" href="#/dashboard">رجوع للوحة</a>
          </div>
        </div>`;
      return;
    }

    const pool = explorePool();
    if (!pool.length) {
      content.innerHTML = `
        <div class="explore-page">
          <div class="explore-empty">
            <span class="explore-empty-icon">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-swap"></use></svg>
            </span>
            <h2>ما في تطابق حالياً</h2>
            <p>جرّب تضيف مهارة جديدة أو توسّع اللي تعلّمها. كل ما زادت مهاراتك، زادت فرص التطابق.</p>
            <button type="button" class="btn btn-lime btn-lg" data-open-skill>أضف مهارة</button>
            <a class="btn btn-ghost-dark" href="#/dashboard">رجوع للوحة</a>
          </div>
        </div>`;
      return;
    }

    const total = pool.length;
    const index = state.explore.index % total;
    const match = pool[index];
    const sent = state.explore.sent.has(match.user.id);
    const cardBg = TINTS[index % TINTS.length];
    const nextBg = TINTS[(index + 1) % TINTS.length];
    const categories = exploreCategories();
    const rating = match.user.averageRating;
    const note = match.user.bio || match.user.university || "طالب في Skillora، جاهز للتبادل.";
    const meta = [match.user.university, rating ? `★ ${rating}` : "طالب جديد"].filter(Boolean).join(" · ");

    const filtersHtml = state.explore.filtersOpen
      ? `<div class="explore-filters">
          <button type="button" class="filter-chip ${state.explore.filter === "all" ? "active" : ""}" data-explore-filter="all">الكل</button>
          ${categories
            .map(
              (category) =>
                `<button type="button" class="filter-chip ${state.explore.filter === category ? "active" : ""}" data-explore-filter="${escapeHtml(category)}">${escapeHtml(category)}</button>`
            )
            .join("")}
        </div>`
      : "";

    content.innerHTML = `
      <div class="explore-page">
        <div class="explore-head">
          <div>
            <p class="explore-kicker">تطابقات اليوم</p>
            <h1 class="explore-count">${index + 1} من ${total}</h1>
          </div>
          <button type="button" class="explore-filter-btn" id="exploreFiltersBtn" aria-label="الفلاتر" aria-expanded="${state.explore.filtersOpen}">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-filter"></use></svg>
          </button>
        </div>
        ${filtersHtml}

        <div class="deck-wrap">
          <div class="deck-back deck-back-1"></div>
          <div class="deck-back deck-back-2" style="background:${nextBg}"></div>
          <article class="deck-card" id="deckCard" style="background:${cardBg}">
            <div class="deck-card-top">
              <span class="deck-avatar" style="color:${cardBg}">${escapeHtml(initialOf(match.user.name))}</span>
              <div class="deck-score">
                <p class="deck-score-value">${match.score}%</p>
                <p class="deck-score-label">تطابق</p>
              </div>
            </div>
            <div>
              <h2 class="deck-name">${escapeHtml(match.user.name)}</h2>
              <p class="deck-meta">${escapeHtml(meta)}</p>
            </div>
            <div class="deck-exchange">
              <p class="deck-label">يعلّمك</p>
              <p class="deck-skill">${escapeHtml(match.take)}</p>
              <div class="deck-divider"></div>
              <p class="deck-label">مقابل</p>
              <p class="deck-skill-sm">${escapeHtml(match.give)}</p>
            </div>
            <p class="deck-note">«${escapeHtml(note)}»</p>
          </article>
        </div>

        <div class="deck-actions">
          <button type="button" class="deck-skip" id="deckSkip" aria-label="تخطّي">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-x"></use></svg>
          </button>
          <button type="button" class="deck-send ${sent ? "sent" : ""}" id="deckSend">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-swap"></use></svg>
            ${sent ? "تم الإرسال · التالي" : "أرسل طلب تبادل"}
          </button>
        </div>
        <p class="deck-hint">التطابق مبني على مهاراتك وتقييمات الطلاب. تقدر تتخطى أي بطاقة.</p>
      </div>`;
  }

  function advanceDeck() {
    const card = $("#deckCard");
    if (!card || state.explore.animating) return;
    state.explore.animating = true;
    card.classList.add("leaving");
    setTimeout(() => {
      state.explore.index += 1;
      state.explore.animating = false;
      renderExplore();
    }, 230);
  }

  async function sendExchangeRequest(match) {
    if (state.explore.sent.has(match.user.id)) {
      advanceDeck();
      return;
    }
    const button = $("#deckSend");
    if (button) button.disabled = true;
    try {
      await api(API.requests, {
        method: "POST",
        body: {
          receiverName: match.user.name,
          offeredSkillName: match.give,
          requestedSkillName: match.take
        }
      });
      state.explore.sent.add(match.user.id);
      toast(`تم إرسال طلبك إلى ${match.user.name}.`);
      await loadData();
      updateAuthUi();
      renderExplore();
    } catch (error) {
      if (error.status === 409) {
        state.explore.sent.add(match.user.id);
        toast(error.message, "error");
        renderExplore();
      } else {
        toast(error.message, "error");
        if (button) button.disabled = false;
      }
    }
  }

  /* ------------------------------------------------------------
     Requests
  ------------------------------------------------------------ */
  const STATUS_META = {
    Pending: { label: "بانتظار الرد", className: "status-pending" },
    Accepted: { label: "قيد التنفيذ", className: "status-accepted" },
    Rejected: { label: "معتذر عنه", className: "status-rejected" },
    Cancelled: { label: "ملغي", className: "status-cancelled" },
    Completed: { label: "مكتمل", className: "status-completed" }
  };

  function requestActions(request) {
    const me = state.user.id;
    const isIncoming = request.receiverId === me;
    const isParticipant = request.senderId === me || request.receiverId === me;
    const buttons = [];

    if (request.status === "Pending") {
      if (isIncoming) {
        buttons.push(
          `<button type="button" class="btn btn-violet" data-request-action="accept" data-request-id="${request.id}">قبول</button>`,
          `<button type="button" class="btn btn-outline" data-request-action="reject" data-request-id="${request.id}">اعتذار</button>`
        );
      } else {
        buttons.push(
          `<button type="button" class="btn btn-outline" data-request-action="cancel" data-request-id="${request.id}">إلغاء الطلب</button>`
        );
      }
    } else if (request.status === "Accepted") {
      buttons.push(
        `<button type="button" class="btn btn-violet" data-request-action="complete" data-request-id="${request.id}">أنهِ التبادل</button>`,
        `<button type="button" class="btn btn-outline" data-request-action="cancel" data-request-id="${request.id}">إلغاء</button>`
      );
    } else if (request.status === "Completed" && !hasReviewed(request.id)) {
      buttons.push(
        `<button type="button" class="btn btn-violet" data-review-request="${request.id}">قيّم التجربة</button>`
      );
    }

    if (isParticipant && (request.status === "Pending" || request.status === "Accepted" || request.status === "Completed")) {
      buttons.push(`<button type="button" class="btn btn-outline btn-chat" data-chat-request="${request.id}" data-chat-name="${escapeHtml(otherName(request))}">محادثة</button>`);
    }
    return buttons.join("");
  }

  function renderRequestCard(request) {
    const meta = STATUS_META[request.status] || { label: request.status, className: "status-cancelled" };
    const me = state.user.id;
    const isIncoming = request.receiverId === me;
    const personId = otherId(request);
    const personName = otherName(request);
    const score = scoreForUser(personId);

    let context;
    if (request.status === "Pending") {
      context = isIncoming
        ? `أرسل لك طلباً ${relativeTime(request.createdAt)}`
        : `بانتظار رد ${personName}`;
    } else if (request.status === "Accepted") {
      context = `قيد التنفيذ مع ${personName}`;
    } else if (request.status === "Completed") {
      context = `اكتمل ${relativeTime(request.updatedAt)}`;
    } else {
      context = `${meta.label} · ${relativeTime(request.updatedAt)}`;
    }

    const chips = isIncoming
      ? `<span class="chip-dark">يعلّمك ${escapeHtml(request.offeredSkill)}</span>
         <span class="chip-swap" aria-hidden="true">⇄</span>
         <span class="chip-outline">مقابل ${escapeHtml(request.requestedSkill)}</span>`
      : `<span class="chip-dark">تعلّمهم ${escapeHtml(request.offeredSkill)}</span>
         <span class="chip-swap" aria-hidden="true">⇄</span>
         <span class="chip-outline">مقابل ${escapeHtml(request.requestedSkill)}</span>`;

    return `
      <article class="request-card">
        <div class="request-top">
          <div class="request-person">
            <span class="req-avatar" style="background:${tintFor(personId)}">${escapeHtml(initialOf(personName))}</span>
            <div>
              <p class="request-name">${escapeHtml(personName)}</p>
              <p class="request-meta">${escapeHtml(context)} · تطابق ${score}%</p>
            </div>
          </div>
          <span class="status-pill ${meta.className}">${meta.label}</span>
        </div>
        <div class="request-chips">${chips}</div>
        <div class="request-actions">
          ${requestActions(request)}
          ${request.status === "Completed" && hasReviewed(request.id)
            ? `<span class="reviewed-note"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-check"></use></svg> قيّمت هذا التبادل</span>`
            : ""}
        </div>
      </article>`;
  }

  function renderRequests() {
    const content = $("#appContent");
    if (!content) return;

    const me = state.user.id;
    const incoming = state.requests
      .filter((request) => request.receiverId === me)
      .filter((request) => request.status === "Pending");
    const outgoing = state.requests
      .filter((request) => request.senderId === me)
      .filter((request) => request.status === "Pending");
    const history = state.requests
      .filter((request) => request.status !== "Pending")
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    let list = [];
    if (state.requestsTab === "in") list = incoming;
    else if (state.requestsTab === "out") list = outgoing;
    else list = history;

    const emptyCopy = {
      in: "ما في طلبات واردة حالياً. لمّا يرسل لك زميل طلباً بيظهر هنا.",
      out: "ما أرسلت طلبات معلّقة. استكشف الطلاب وأرسل أول طلب.",
      history: "سجلك فاضي. أول تبادل مكتمل بيظهر هنا مع تقييماته."
    };

    content.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">الطلبات</h1>
            <p class="page-sub">كل تبادل يبدأ بطلب، وينتهي بتقييم يبني سمعتك.</p>
          </div>
          <div class="page-actions">
            <a class="btn btn-violet" href="#/explore">+ تبادل جديد</a>
          </div>
        </div>

        <div class="tabs" role="tablist" aria-label="تصنيف الطلبات">
          <button type="button" role="tab" class="${state.requestsTab === "in" ? "active" : ""}" data-req-tab="in" aria-selected="${state.requestsTab === "in"}">الواردة ${incoming.length ? `(${incoming.length})` : ""}</button>
          <button type="button" role="tab" class="${state.requestsTab === "out" ? "active" : ""}" data-req-tab="out" aria-selected="${state.requestsTab === "out"}">الصادرة</button>
          <button type="button" role="tab" class="${state.requestsTab === "history" ? "active" : ""}" data-req-tab="history" aria-selected="${state.requestsTab === "history"}">السجل</button>
        </div>

        <div class="request-list">
          ${
            list.length
              ? list.map(renderRequestCard).join("")
              : `<div class="empty-state">
                  <strong>ما في شيء هنا بعد</strong>
                  <span>${emptyCopy[state.requestsTab]}</span>
                  <a class="btn btn-violet btn-sm" href="#/explore">استكشف الطلاب</a>
                </div>`
          }
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------
     Exchanges
  ------------------------------------------------------------ */
  function renderExchanges() {
    const content = $("#appContent");
    if (!content) return;

    const accepted = state.requests
      .filter((request) => request.status === "Accepted")
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    const completed = state.requests
      .filter((request) => request.status === "Completed")
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

    content.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">تبادلاتي</h1>
            <p class="page-sub">تابع جلساتك الحالية وراجع تقييمات الجلسات السابقة.</p>
          </div>
          <div class="page-actions">
            <a class="btn btn-violet" href="#/explore">+ تبادل جديد</a>
          </div>
        </div>

        <section class="exchange-section">
          <h2>قيد التنفيذ</h2>
          <div class="request-list">
            ${
              accepted.length
                ? accepted.map(renderRequestCard).join("")
                : `<div class="empty-state">
                    <strong>ما في تبادل قيد التنفيذ</strong>
                    <span>لمّا تقبل طلباً أو يقبل طلبك، بتطلع الجلسة هنا مع خيار الإنهاء.</span>
                  </div>`
            }
          </div>
        </section>

        <section class="exchange-section">
          <h2>مكتملة</h2>
          <div class="request-list">
            ${
              completed.length
                ? completed.map(renderRequestCard).join("")
                : `<div class="empty-state">
                    <strong>ما في تبادلات مكتملة بعد</strong>
                    <span>بعد الجلسة، اضغط «أنهِ التبادل» وقيّم تجربتك.</span>
                  </div>`
            }
          </div>
        </section>
      </div>`;
  }

  /* ------------------------------------------------------------
     Profile
  ------------------------------------------------------------ */
  function walletChipsHtml() {
    const teachSkills = state.mySkills.filter((skill) => skill.skillType === "Teach");
    const learnSkills = state.mySkills.filter((skill) => skill.skillType === "Learn");

    const chip = (skill, learn) => `
      <span class="skill-chip ${learn ? "skill-chip-learn" : ""}">
        <span>${escapeHtml(skill.skillName)}</span>
        <button type="button" class="skill-chip-x" data-remove-skill="${skill.id}" aria-label="حذف ${escapeHtml(skill.skillName)}">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-x"></use></svg>
        </button>
      </span>`;

    return `
      <div class="wallet-grid">
        <div class="wallet-col">
          <p class="wallet-label">أعلّم</p>
          ${
            teachSkills.length
              ? teachSkills.map((skill) => chip(skill, false)).join("")
              : `<div class="wallet-empty">أضف مهارة بتقدر تشرحها لزملائك.</div>`
          }
        </div>
        <div class="wallet-col">
          <p class="wallet-label">أتعلّم</p>
          ${
            learnSkills.length
              ? learnSkills.map((skill) => chip(skill, true)).join("")
              : `<div class="wallet-empty">شو حاب تتعلّم؟ أضف المهارة هون.</div>`
          }
        </div>
      </div>`;
  }

  function renderProfile() {
    const content = $("#appContent");
    if (!content) return;

    const user = state.user;
    const rating = averageRating();
    const done = completedCount();
    const reviews = state.reviewsReceived;

    const reviewsHtml = reviews.length
      ? reviews
          .map(
            (review) => `
          <div class="review-item">
            <div class="review-head">
              <span class="review-author">${escapeHtml(review.reviewerName || "طالب")}</span>
              <span class="review-stars" aria-label="${review.rating} من 5">${formatStars(review.rating)}</span>
            </div>
            ${review.comment ? `<p class="review-text">${escapeHtml(review.comment)}</p>` : `<p class="review-text">تقييم بدون تعليق.</p>`}
            <span class="review-date">${escapeHtml(relativeTime(review.createdAt))}</span>
          </div>`
          )
          .join("")
      : `<div class="empty-state">
          <strong>ما وصلتك تقييمات بعد</strong>
          <span>أكمل أول تبادل، واطلب من زميلك يقيّم التجربة.</span>
        </div>`;

    content.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">ملفي</h1>
            <p class="page-sub">بياناتك ومهاراتك وسمعتك بين الطلاب.</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn btn-violet" data-open-profile>عدّل الملف</button>
            <button type="button" class="btn btn-outline" data-open-skill>أضف مهارة</button>
          </div>
        </div>

        <div class="profile-grid">
          <section class="profile-card">
            <div class="profile-top">
              <span class="profile-avatar" style="background:${tintFor(user.id)}">${escapeHtml(initialOf(user.name))}</span>
              <div>
                <h2 class="profile-name">${escapeHtml(user.name)}</h2>
                <p class="profile-meta">${escapeHtml(user.email)}${user.university ? ` · ${escapeHtml(user.university)}` : ""}</p>
              </div>
            </div>
            <p class="profile-bio">${user.bio ? escapeHtml(user.bio) : "ما أضفت نبذة بعد. عرّف الطلاب بنفسك وبمهاراتك في سطرين."}</p>
            <div class="profile-stats">
              <div class="profile-stat"><strong>${done}</strong><span>تبادل مكتمل</span></div>
              <div class="profile-stat"><strong>${rating === null ? "—" : rating}</strong><span>تقييم</span></div>
              <div class="profile-stat"><strong>${reviews.length}</strong><span>تقييم مستلم</span></div>
              <div class="profile-stat"><strong>${state.mySkills.length}</strong><span>مهارة بالمحفظة</span></div>
            </div>
          </section>

          <section class="wallet-card">
            <div class="card-head">
              <h2>محفظة مهاراتي</h2>
              <button type="button" class="btn btn-outline-dark" data-open-skill>+ إضافة</button>
            </div>
            ${walletChipsHtml()}
            <a class="btn btn-lime" href="#/explore">شوف تطابقاتك</a>
          </section>

          <section class="reviews-card">
            <h2>آراء الطلاب فيك</h2>
            ${reviewsHtml}
          </section>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------
     Skill modal
  ------------------------------------------------------------ */
  function setSkillType(type) {
    state.skillType = type;
    $$("[data-skill-type]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.skillType === type));
    });
  }

  function openSkillModal(type = "Teach") {
    const form = $("#skillForm");
    if (form) form.reset();
    setSkillType(type);
    showError($("#skillError"), "");
    const submit = $("#skillSubmit");
    if (submit) submit.disabled = false;
    const options = $("#skillOptions");
    if (options) {
      options.innerHTML = state.catalog
        .map((skill) => `<option value="${escapeHtml(skill.skillName)}"></option>`)
        .join("");
    }
    openModal($("#skillModal"));
  }

  async function handleSkillSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = $("#skillSubmit");
    const data = new FormData(form);
    const skillName = String(data.get("skillName") || "").trim();
    const category = String(data.get("category") || "عام");

    if (skillName.length < 2) {
      showError($("#skillError"), "اكتب اسم المهارة (حرفين على الأقل).");
      return;
    }

    showError($("#skillError"), "");
    if (submit) submit.disabled = true;
    try {
      await api(API.userSkills, {
        method: "POST",
        body: { skillName, skillType: state.skillType, category }
      });
      await loadData();
      updateAuthUi();
      closeModal($("#skillModal"));
      toast(`أضفنا «${skillName}» لمحفظتك.`);
      renderCurrent();
    } catch (error) {
      showError($("#skillError"), error.message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async function removeSkill(id) {
    try {
      await api(`${API.userSkills}/${id}`, { method: "DELETE" });
      await loadData();
      updateAuthUi();
      toast("تم حذف المهارة من محفظتك.");
      renderCurrent();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  /* ------------------------------------------------------------
     Review modal
  ------------------------------------------------------------ */
  function paintStars(value) {
    $$("#reviewForm [data-star]").forEach((button) => {
      button.classList.toggle("on", Number(button.dataset.star) <= value);
    });
  }

  function openReview(requestId) {
    const request = state.requests.find((item) => item.id === Number(requestId));
    if (!request) return;
    if (request.status !== "Completed") {
      toast("التقييم متاح بعد إكمال التبادل فقط.", "error");
      return;
    }
    if (hasReviewed(request.id)) {
      toast("قيّمت هذا التبادل من قبل.", "error");
      return;
    }

    state.reviewTarget = {
      requestId: request.id,
      reviewedUserId: otherId(request),
      name: otherName(request)
    };
    state.reviewRating = 0;
    const form = $("#reviewForm");
    if (form) form.reset();
    const submit = $("#reviewSubmit");
    if (submit) submit.disabled = false;
    paintStars(0);
    showError($("#reviewError"), "");
    const sub = $("#reviewSub");
    if (sub) sub.textContent = `كيف كانت تجربتك مع ${otherName(request)}؟ تقييمك يظهر في ملفه.`;
    openModal($("#reviewModal"));
  }

  async function handleReviewSubmit(event) {
    event.preventDefault();
    if (!state.reviewTarget) return;
    if (state.reviewRating < 1) {
      showError($("#reviewError"), "اختر عدد النجوم أولاً.");
      return;
    }

    const submit = $("#reviewSubmit");
    const comment = String(new FormData(event.currentTarget).get("comment") || "").trim();
    showError($("#reviewError"), "");
    if (submit) submit.disabled = true;

    try {
      await api(API.reviews, {
        method: "POST",
        body: {
          requestId: state.reviewTarget.requestId,
          reviewedUserId: state.reviewTarget.reviewedUserId,
          rating: state.reviewRating,
          comment: comment || null
        }
      });
      await loadData();
      updateAuthUi();
      closeModal($("#reviewModal"));
      state.reviewTarget = null;
      toast("شكراً، تم حفظ تقييمك.");
      renderCurrent();
    } catch (error) {
      showError($("#reviewError"), error.message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  /* ------------------------------------------------------------
     Profile modal
  ------------------------------------------------------------ */
  function openProfileModal() {
    const form = $("#profileForm");
    if (!form) return;
    form.elements.name.value = state.user.name || "";
    form.elements.university.value = state.user.university || "";
    form.elements.bio.value = state.user.bio || "";
    showError($("#profileError"), "");
    const submit = $("#profileSubmit");
    if (submit) submit.disabled = false;
    openModal($("#profileModal"));
  }

  async function handleProfileSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = $("#profileSubmit");
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    const university = String(data.get("university") || "").trim();
    const bio = String(data.get("bio") || "").trim();

    if (name.length < 2) {
      showError($("#profileError"), "الاسم قصير جداً.");
      return;
    }

    showError($("#profileError"), "");
    if (submit) submit.disabled = true;
    try {
      const updated = await api(API.userMe, {
        method: "PATCH",
        body: { name, university, bio }
      });
      state.user = { ...state.user, ...updated };
      await loadData();
      updateAuthUi();
      closeModal($("#profileModal"));
      toast("تم تحديث ملفك.");
      renderCurrent();
    } catch (error) {
      showError($("#profileError"), error.message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  /* ------------------------------------------------------------
     Request actions
  ------------------------------------------------------------ */
  const ACTION_LABELS = {
    accept: "تم قبول الطلب، وبدأ التبادل.",
    reject: "تم الاعتذار عن الطلب.",
    cancel: "تم إلغاء التبادل.",
    complete: "تم إنهاء التبادل. قيّم تجربتك الآن."
  };

  async function handleRequestAction(button) {
    const id = Number(button.dataset.requestId);
    const action = button.dataset.requestAction;
    if (!id || !ACTION_LABELS[action]) return;
    button.disabled = true;
    try {
      await api(`${API.requests}/${id}/${action}`, { method: "PATCH" });
      await loadData();
      updateAuthUi();
      toast(ACTION_LABELS[action]);
      renderCurrent();
      if (action === "complete") openReview(id);
    } catch (error) {
      toast(error.message, "error");
      button.disabled = false;
    }
  }

  /* ------------------------------------------------------------
     Info modal
  ------------------------------------------------------------ */
  const INFO_CONTENT = {
    privacy: {
      title: "الخصوصية",
      body: `
        <p>خصوصيتك تهمّنا. نجمع فقط بيانات الحساب والمهارات والطلبات اللازمة لتشغيل التبادل.</p>
        <h3>ما الذي يظهر للطلاب؟</h3>
        <p>اسمك، جامعتك أو تخصصك، نبذتك، مهاراتك، وتقييماتك. بريدك الإلكتروني ما يظهر للطلاب الآخرين.</p>
        <h3>أين تُحفظ بياناتك؟</h3>
        <p>تُحفظ بياناتك على خادم Skillora. يمكنك التواصل معنا لطلب حذف حسابك.</p>
        <h3>ملفات الدخول</h3>
        <p>نستخدم ملف تعريف ارتباط آمن للجلسة، وتسجيل Google يتم عبر Firebase بدون تخزين كلمة مرور Google عندنا.</p>`
    },
    terms: {
      title: "الشروط",
      body: `
        <p>Skillora منصة تبادل مهارات بين الطلاب، وهدفها التنظيم والربط فقط.</p>
        <h3>التبادل</h3>
        <p>كل تبادل يقوم على الوقت والمهارة. ما في مقابل مادي، ولا نضمن جودة التعليم أو التزام الطرف الآخر.</p>
        <h3>السلوك</h3>
        <p>الاحترام أساسي. أي إساءة أو محتوى غير مناسب يؤدي إلى تعطيل الحساب.</p>
        <h3>التقييمات</h3>
        <p>التقييم يكون بعد إكمال التبادل فقط، ويظهر في ملف الطرف الآخر لبناء سمعته.</p>`
    }
  };

  function openInfo(kind) {
    const content = INFO_CONTENT[kind] || INFO_CONTENT.privacy;
    const title = $("#infoTitle");
    const body = $("#infoBody");
    if (title) title.textContent = content.title;
    if (body) body.innerHTML = content.body;
    openModal($("#infoModal"));
  }

  /* ------------------------------------------------------------
     Auth actions
  ------------------------------------------------------------ */
  async function handleAuthSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = $("#authSubmit");
    const data = new FormData(form);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const name = String(data.get("name") || "").trim();
    const isRegister = state.authMode === "register";

    if (!email || !password) {
      showError($("#authError"), "البريد وكلمة المرور مطلوبة.");
      return;
    }
    if (isRegister && name.length < 2) {
      showError($("#authError"), "اكتب اسمك الكامل أولاً.");
      return;
    }
    if (password.length < 6) {
      showError($("#authError"), "كلمة المرور من 6 أحرف على الأقل.");
      return;
    }

    showError($("#authError"), "");
    if (submit) {
      submit.disabled = true;
      submit.textContent = "لحظة…";
    }

    try {
      state.user = await api(isRegister ? API.register : API.login, {
        method: "POST",
        body: isRegister ? { name, email, password } : { email, password }
      });
      form.reset();
      await afterAuth();
      toast(`أهلاً فيك ${firstName(state.user.name)}.`);
    } catch (error) {
      showError($("#authError"), error.message);
      if (submit) {
        submit.disabled = false;
        submit.textContent = isRegister ? "إنشاء الحساب" : "دخول";
      }
    }
  }

  async function handleGoogleLogin() {
    const button = $("#googleBtn");
    showError($("#authError"), "");

    if (!window.firebase || typeof window.firebase.auth !== "function") {
      showError($("#authError"), "دخول Google غير متاح حالياً. استخدم بريدك وكلمة المرور.");
      return;
    }

    if (button) button.disabled = true;
    try {
      if (!firebase.apps.length) {
        const config = await api("/api/auth/firebase-config");
        if (!config.projectId || !config.apiKey || !config.authDomain)
          throw new Error("دخول Google غير مفعّل حاليًا. استخدم بريدك وكلمة المرور.");
        firebase.initializeApp(config);
      }
      const provider = new firebase.auth.GoogleAuthProvider();
      const result = await firebase.auth().signInWithPopup(provider);
      const idToken = await result.user.getIdToken();
      state.user = await api(API.google, { method: "POST", body: { idToken } });
      await afterAuth();
      toast(`أهلاً فيك ${firstName(state.user.name)}.`);
    } catch (error) {
      const message =
        error?.code === "auth/popup-closed-by-user"
          ? "أغلقت نافذة Google قبل إكمال الدخول."
          : error?.message || "تعذّر الدخول عبر Google.";
      showError($("#authError"), message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function logout() {
    try {
      await api(API.logout, { method: "POST" });
    } catch {
      /* ignore */
    }
    state.user = null;
    state.directory = [];
    state.mySkills = [];
    state.requests = [];
    state.catalog = [];
    state.reviewsReceived = [];
    state.reviewsWritten = [];
    state.explore.sent.clear();
    state.explore.index = 0;
    state.requestsTab = "in";
    closeOtherModals(null);
    document.body.classList.remove("modal-open");
    updateAuthUi();
    history.replaceState(null, "", location.pathname + location.search);
    handleRoute();
    toast("تم تسجيل الخروج.");
  }

  /* ------------------------------------------------------------
     Global events
  ------------------------------------------------------------ */
  function bindGlobalEvents() {
    const menuBtn = $("#menuBtn");
    const mobileNav = $("#mobileNav");

    const closeMenu = () => {
      if (mobileNav) {
        mobileNav.hidden = true;
        mobileNav.classList.remove("open");
      }
      if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
    };

    menuBtn?.addEventListener("click", () => {
      if (!mobileNav) return;
      const willOpen = mobileNav.hidden;
      mobileNav.hidden = !willOpen;
      mobileNav.classList.toggle("open", willOpen);
      menuBtn.setAttribute("aria-expanded", String(willOpen));
    });

    $$("#mobileNav a").forEach((link) => link.addEventListener("click", closeMenu));

    document.addEventListener("click", (event) => {
      const target = event.target;

      if (target.classList.contains("modal-backdrop")) {
        closeModal(target.closest(".modal-layer"));
        return;
      }

      const authTrigger = target.closest("[data-open-auth]");
      if (authTrigger) {
        closeMenu();
        openAuth(authTrigger.dataset.openAuth || "login");
        return;
      }

      const closeTrigger = target.closest("[data-close-modal]");
      if (closeTrigger) {
        closeModal(closeTrigger.closest(".modal-layer"));
        return;
      }

      const infoTrigger = target.closest("[data-info]");
      if (infoTrigger) {
        openInfo(infoTrigger.dataset.info);
        return;
      }

      if (target.closest("#logoutBtn")) {
        logout();
        return;
      }

      const start = target.closest("[data-start-exchange]");
      if (start) {
        closeMenu();
        if (state.user) {
          location.hash = "#/explore";
        } else {
          state.pendingRoute = "#/explore";
          openAuth("register");
        }
        return;
      }

      if (target.closest("#notifBtn")) {
        toggleNotifPanel();
        return;
      }

      const notifItem = target.closest("[data-notif-id]");
      if (notifItem) {
        markNotificationRead(Number(notifItem.dataset.notifId), notifItem.dataset.notifLink || "#/dashboard");
        return;
      }

      if (target.closest("#notifReadAll")) {
        markAllNotificationsRead();
        return;
      }

      const chatBtn = target.closest("[data-chat-request]");
      if (chatBtn) {
        openChat(Number(chatBtn.dataset.chatRequest), "محادثة مع " + (chatBtn.dataset.chatName || ""));
        return;
      }

      if (target.closest("[data-open-skill]")) {
        openSkillModal("Teach");
        return;
      }

      if (target.closest("[data-open-profile]")) {
        openProfileModal();
        return;
      }


      const skillType = target.closest("[data-skill-type]");
      if (skillType) {
        setSkillType(skillType.dataset.skillType);
        return;
      }

      const star = target.closest("[data-star]");
      if (star) {
        state.reviewRating = Number(star.dataset.star);
        paintStars(state.reviewRating);
        return;
      }

      const tab = target.closest("[data-req-tab]");
      if (tab) {
        state.requestsTab = tab.dataset.reqTab;
        renderRequests();
        return;
      }

      const filter = target.closest("[data-explore-filter]");
      if (filter) {
        state.explore.filter = filter.dataset.exploreFilter;
        state.explore.index = 0;
        renderExplore();
        return;
      }

      if (target.closest("#exploreFiltersBtn")) {
        state.explore.filtersOpen = !state.explore.filtersOpen;
        renderExplore();
        return;
      }

      if (target.closest("#deckSkip")) {
        advanceDeck();
        return;
      }

      if (target.closest("#deckSend")) {
        const pool = explorePool();
        if (pool.length) sendExchangeRequest(pool[state.explore.index % pool.length]);
        return;
      }

      const remove = target.closest("[data-remove-skill]");
      if (remove) {
        removeSkill(Number(remove.dataset.removeSkill));
        return;
      }

      const requestAction = target.closest("[data-request-action]");
      if (requestAction) {
        handleRequestAction(requestAction);
        return;
      }

      const reviewRequest = target.closest("[data-review-request]");
      if (reviewRequest) {
        openReview(Number(reviewRequest.dataset.reviewRequest));
        return;
      }

      if (target.closest("[data-session-join]")) {
        toast("رابط الجلسة يرسله لك الطرف الثاني. نسّقوا الموعد من صفحة التبادلات.");
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const open = $$(".modal-layer").find((layer) => !layer.hidden);
      if (open) closeModal(open);
    });

    $("#authForm")?.addEventListener("submit", handleAuthSubmit);
    $("#googleBtn")?.addEventListener("click", handleGoogleLogin);
  $("#chatForm")?.addEventListener("submit", sendChatMessage);
  document.addEventListener("click", (e) => {
    const wrap = e.target.closest(".notif-wrap");
    const panel = $("#notifPanel");
    if (!wrap && panel && !panel.hidden) toggleNotifPanel(false);
  });
  const chatModal = $("#chatModal");
  if (chatModal) {
    new MutationObserver(() => { if (chatModal.hidden) closeChat(); }).observe(chatModal, { attributes: true, attributeFilter: ["hidden"] });
  }
    $("#skillForm")?.addEventListener("submit", handleSkillSubmit);
    $("#reviewForm")?.addEventListener("submit", handleReviewSubmit);
    $("#profileForm")?.addEventListener("submit", handleProfileSubmit);
  }

  /* ------------------------------------------------------------
     Boot
  ------------------------------------------------------------ */
  async function init() {
    renderMarquee();
    setAuthMode("login");
    bindGlobalEvents();
    bindAdminEvents();

    try {
      state.user = await api(API.me);
    } catch {
      state.user = null;
    }
    updateAuthUi();

    if (state.user) {
      try {
        await loadData();
      } catch {
        toast("تعذّر تحميل بياناتك، حدّث الصفحة.", "error");
      }
      updateAuthUi();
    }

    window.addEventListener("hashchange", handleRoute);
    handleRoute();
  }

  init();
})();

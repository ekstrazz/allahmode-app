/* AllahMode Mini App — логика: Telegram WebApp + Supabase REST + 3 вкладки. */
(function () {
  "use strict";

  const cfg = window.ALLAH_CONFIG || {};
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  const T = cfg.KEYS_TABLE || "keys";

  let user = { id: 0, first_name: "Гость", last_name: "", username: "", photo_url: "" };
  let myKey = null;
  let reveal = false;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ---------------------------------------------------------------- Telegram */
  function initTelegram() {
    if (tg) {
      tg.ready();
      tg.expand();
      try { tg.setHeaderColor("#0B0B10"); tg.setBackgroundColor("#0B0B10"); } catch (e) {}
    }
    const u = tg && tg.initDataUnsafe ? tg.initDataUnsafe.user : null;
    if (u) {
      user = {
        id: u.id || 0,
        first_name: u.first_name || "",
        last_name: u.last_name || "",
        username: u.username || "",
        photo_url: u.photo_url || "",
      };
    }
  }

  const fullName = () => [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || "Пользователь";
  const initials = () => (user.first_name || user.username || "A").slice(0, 1).toUpperCase();
  const isAdmin = () => Number(user.id) === Number(cfg.ADMIN_ID);

  function paintAvatar(el) {
    if (user.photo_url) {
      el.style.backgroundImage = 'url("' + user.photo_url + '")';
      el.textContent = "";
    } else {
      el.style.backgroundImage = "";
      el.textContent = initials();
    }
  }

  // Тактильный отклик Telegram (безопасен вне Telegram).
  function haptic(style) {
    try {
      if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred(style || "light");
    } catch (e) {}
  }

  /* ---------------------------------------------------------------- Supabase */
  async function rest(path, opts) {
    opts = opts || {};
    const headers = Object.assign(
      {
        apikey: cfg.SUPABASE_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_KEY,
        "Content-Type": "application/json",
      },
      opts.headers || {}
    );
    const res = await fetch(cfg.SUPABASE_URL + "/rest/v1/" + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error("Supabase " + res.status + ": " + text.slice(0, 180));
    }
    const raw = await res.text();
    return raw ? JSON.parse(raw) : null;
  }

  // Чтение с запасным запросом (на случай отсутствия колонки created_at).
  async function getKeys(query, fallback) {
    try {
      return (await rest(T + "?" + query)) || [];
    } catch (e) {
      if (fallback) return (await rest(T + "?" + fallback)) || [];
      throw e;
    }
  }

  /* ---------------------------------------------------------------- helpers */
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function genKey() {
    const g = () => Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join("");
    return (cfg.KEY_PREFIX || "ALLAH") + "-" + g() + "-" + g() + "-" + g();
  }

  function normalizeKey(raw) {
    let s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!s) return "";
    const prefix = cfg.KEY_PREFIX || "ALLAH";
    if (!s.startsWith(prefix)) s = prefix + s;
    s = s.slice(0, 17);
    return [s.slice(0, 5), s.slice(5, 9), s.slice(9, 13), s.slice(13, 17)].filter(Boolean).join("-");
  }

  function fmtExp(v) {
    if (!v) return "бессрочно";
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return d.toLocaleDateString("ru-RU") + " " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function isExpired(v) {
    if (!v) return false;
    const d = new Date(v);
    return !isNaN(d.getTime()) && d.getTime() <= Date.now();
  }

  const shortHwid = (h) => (h ? h.slice(0, 8) + "…" + h.slice(-6) : "—");

  let toastTimer;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1900);
  }

  /* ---------------------------------------------------------------- tabs */
  function setIndicator(idx) {
    const ind = $("tabIndicator");
    if (ind) ind.style.transform = "translateX(" + Math.max(0, idx) * 100 + "%)";
  }

  function switchTab(name, quiet) {
    if (!quiet) haptic("light");
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("is-active", v.id === "view-" + name));
    const tabs = Array.prototype.slice.call(document.querySelectorAll(".tab"));
    tabs.forEach((t) => t.classList.toggle("is-active", t.dataset.tab === name));
    setIndicator(tabs.findIndex((t) => t.dataset.tab === name));
  }

  /* ---------------------------------------------------------------- data */
  async function loadMyKey() {
    myKey = null;
    if (!user.id) return;
    try {
      const rows = await getKeys(
        "owner_tg_id=eq." + user.id + "&select=*&order=created_at.desc&limit=1",
        "owner_tg_id=eq." + user.id + "&select=*&limit=1"
      );
      myKey = rows && rows.length ? rows[0] : null;
    } catch (e) {
      toast("Ошибка базы: проверьте права Supabase");
      myKey = null;
    }
  }

  function keyState() {
    if (!myKey) return { text: "Нет ключа", cls: "" };
    if (myKey.is_banned) return { text: "Заблокирован", cls: "no" };
    if (isExpired(myKey.expires_at)) return { text: "Истёк", cls: "no" };
    return { text: "Активен", cls: "ok" };
  }

  /* ---------------------------------------------------------------- render */
  function setEyeIcon() {
    const use = $("eyeIcon") && $("eyeIcon").querySelector("use");
    if (use) use.setAttribute("href", reveal ? "#i-eye-off" : "#i-eye");
  }

  function renderHome() {
    paintAvatar($("homeAvatar"));
    $("homeName").textContent = fullName();
    $("homeId").textContent = "ID: " + (user.id || "—");

    const st = keyState();
    const badge = $("homeBadge");
    badge.textContent = st.text;
    badge.className = "badge " + st.cls;

    const dev = $("homeDevBadge");
    if (myKey && myKey.hwid) {
      dev.textContent = "Привязано к ПК";
      dev.className = "badge ok";
    } else {
      dev.textContent = "Ожидает активации";
      dev.className = "badge";
    }
    $("homeVer").textContent = cfg.APP_VERSION || "v7.6.0";

    if (myKey) {
      const code = myKey.key_code || "—";
      $("keyValue").textContent = reveal ? code : (cfg.KEY_PREFIX || "ALLAH") + "-••••-••••-••••";
      $("keyExp").textContent = myKey.is_banned
        ? "Ключ заблокирован"
        : "Активен до: " + fmtExp(myKey.expires_at);
    } else {
      $("keyValue").textContent = "— нет ключа —";
      $("keyExp").textContent = "Активируйте ключ, чтобы начать";
    }
    setEyeIcon();
  }

  function renderDevices() {
    const hwid = myKey ? myKey.hwid : null;
    $("hwidValue").textContent = shortHwid(hwid);
    const line = $("bindStatus");
    if (hwid) {
      line.textContent = "Привязано к ПК";
      line.className = "badge ok";
    } else {
      line.textContent = "Ожидает активации";
      line.className = "badge";
    }
    $("resetHwidBtn").disabled = !myKey || !hwid;
  }

  function renderProfile() {
    paintAvatar($("profAvatar"));
    $("profName").textContent = fullName();
    $("profId").textContent = "ID: " + (user.id || "—");
    $("infoName").textContent = fullName();
    $("infoId").textContent = user.id || "—";
    $("infoExp").textContent = myKey ? (myKey.is_banned ? "заблокирован" : fmtExp(myKey.expires_at)) : "нет ключа";
    $("infoRole").textContent = isAdmin() ? "Администратор" : "Пользователь";
    $("adminPanel").classList.toggle("hidden", !isAdmin());
  }

  async function renderAdmin() {
    if (!isAdmin()) return;
    let rows = [];
    try {
      rows = await getKeys("select=*&order=created_at.desc&limit=10", "select=*&limit=10");
    } catch (e) {
      $("adminKeyList").innerHTML = '<div class="empty">Нет доступа к базе</div>';
      return;
    }
    if (!rows.length) {
      $("adminKeyList").innerHTML = '<div class="empty">Ключей пока нет</div>';
      return;
    }
    $("adminKeyList").innerHTML = rows
      .map((r) => {
        const status = r.is_banned ? "Заблокирован" : isExpired(r.expires_at) ? "Истёк" : "Активен";
        const bound = r.hwid ? "Привязан к ПК" : "Без привязки";
        return (
          '<div class="key-item">' +
          '<div class="row1"><code>' + esc(r.key_code) + "</code><span>" + status + "</span></div>" +
          '<div class="meta">до ' + esc(fmtExp(r.expires_at)) + " · " + bound +
          (r.owner_tg_id ? " · Telegram " + esc(r.owner_tg_id) : "") + "</div>" +
          '<div class="row2">' +
          '<button class="mini" data-act="reset" data-key="' + esc(r.key_code) + '"><svg class="ic"><use href="#i-reset"></use></svg>Сбросить HWID</button>' +
          '<button class="mini ban" data-act="ban" data-key="' + esc(r.key_code) + '"><svg class="ic"><use href="#i-ban"></use></svg>Заблокировать</button>' +
          "</div></div>"
        );
      })
      .join("");
  }

  async function loadAll() {
    await loadMyKey();
    renderHome();
    renderDevices();
    renderProfile();
    await renderAdmin();
  }

  /* ---------------------------------------------------------------- actions */
  async function copyKey() {
    if (!myKey) return toast("У вас ещё нет ключа");
    try {
      await navigator.clipboard.writeText(myKey.key_code);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = myKey.key_code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    toast("Скопировано!");
  }

  async function activateKey() {
    const input = $("activateInput");
    const key = normalizeKey(input.value);
    if (!key) return toast("Введите ключ ALLAH-XXXX-XXXX-XXXX");
    try {
      const rows = await getKeys("key_code=eq." + key + "&select=*&limit=1");
      if (!rows.length) return toast("Ключ не найден");
      const row = rows[0];
      if (row.is_banned) return toast("Ключ заблокирован");
      if (isExpired(row.expires_at)) return toast("Срок действия ключа истёк");
      const owner = row.owner_tg_id;
      if (owner && Number(owner) !== Number(user.id)) return toast("Ключ привязан к другому Telegram");
      await rest(T + "?key_code=eq." + key, { method: "PATCH", body: { owner_tg_id: user.id }, headers: { Prefer: "return=minimal" } });
      input.value = "";
      $("activateBox").classList.remove("open");
      toast("Ключ активирован!");
      await loadAll();
    } catch (e) {
      toast("Ошибка: " + e.message);
    }
  }

  async function resetHwid() {
    if (!myKey) return toast("Нет активного ключа");
    if (!confirm("Сбросить привязку HWID? Ключ можно будет активировать на другом ПК.")) return;
    try {
      await rest(T + "?key_code=eq." + myKey.key_code, { method: "PATCH", body: { hwid: null }, headers: { Prefer: "return=minimal" } });
      toast("HWID сброшен");
      await loadAll();
    } catch (e) {
      toast("Ошибка: " + e.message);
    }
  }

  async function adminGenerate(days) {
    const key = genKey();
    const body = { key_code: key, is_banned: false, hwid: null, expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null };
    try {
      await rest(T, { method: "POST", body: body, headers: { Prefer: "return=minimal" } });
      const out = $("genOutput");
      out.classList.remove("hidden");
      out.innerHTML = "Создан ключ: <b>" + esc(key) + "</b><br>" + (days > 0 ? days + " дн." : "бессрочный");
      toast("Ключ создан");
      await renderAdmin();
    } catch (e) {
      toast("Ошибка: " + e.message);
    }
  }

  async function adminPatch(keyCode, body, okMsg) {
    try {
      await rest(T + "?key_code=eq." + keyCode, { method: "PATCH", body: body, headers: { Prefer: "return=minimal" } });
      toast(okMsg);
      await loadAll();
    } catch (e) {
      toast("Ошибка: " + e.message);
    }
  }

  function downloadApp() {
    if (cfg.DOWNLOAD_URL) {
      if (tg) tg.openLink(cfg.DOWNLOAD_URL);
      else window.open(cfg.DOWNLOAD_URL, "_blank");
    } else {
      toast("Приложение: AllahPlayer " + cfg.APP_VERSION + " — попросите администратора");
    }
  }

  /* ---------------------------------------------------------------- wiring */
  function wire() {
    document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));

    $("refreshBtn").addEventListener("click", () => {
      haptic("light");
      toast("Обновлено");
      loadAll();
    });
    $("eyeBtn").addEventListener("click", () => {
      haptic("light");
      reveal = !reveal;
      renderHome();
    });
    $("copyBtn").addEventListener("click", () => { haptic("medium"); copyKey(); });
    $("activateBtn").addEventListener("click", () => {
      haptic("light");
      $("activateBox").classList.toggle("open");
    });
    $("activateConfirm").addEventListener("click", () => { haptic("medium"); activateKey(); });
    $("proCtaBtn").addEventListener("click", () => {
      haptic("medium");
      $("activateBox").classList.add("open");
      $("activateInput").focus();
    });
    $("activateInput").addEventListener("input", (e) => {
      e.target.value = e.target.value.toUpperCase();
    });
    $("activateInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") activateKey();
    });
    $("resetHwidBtn").addEventListener("click", () => { haptic("medium"); resetHwid(); });
    $("downloadBtn").addEventListener("click", () => { haptic("light"); downloadApp(); });

    $("adminPanel").addEventListener("click", (e) => {
      const gen = e.target.closest("[data-gen]");
      if (gen) {
        haptic("medium");
        return adminGenerate(parseInt(gen.dataset.gen, 10));
      }
      const act = e.target.closest("[data-act]");
      if (!act) return;
      haptic("light");
      if (act.dataset.act === "reset") {
        if (confirm("Сбросить HWID для " + act.dataset.key + "?")) adminPatch(act.dataset.key, { hwid: null }, "HWID сброшен");
      } else if (act.dataset.act === "ban") {
        if (confirm("Заблокировать ключ " + act.dataset.key + "?")) adminPatch(act.dataset.key, { is_banned: true }, "Ключ заблокирован");
      }
    });
  }

  /* ---------------------------------------------------------------- boot */
  function boot() {
    initTelegram();
    wire();
    switchTab("home", true);
    loadAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

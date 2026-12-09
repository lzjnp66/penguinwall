(function () {
  "use strict";

  var host = window.penguinWidget || null;
  var rootStyle = document.documentElement.style;
  var body = document.body;
  var motionMql = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  var els = {
    statusBadge: document.getElementById("statusBadge"),
    bookName: document.getElementById("bookName"),
    progressText: document.getElementById("progressText"),
    chapterTitle: document.getElementById("chapterTitle"),
    excerptBox: document.getElementById("excerptBox"),
    excerptText: document.getElementById("excerptText"),
    btnPrevPage: document.getElementById("btnPrevPage"),
    btnNextPage: document.getElementById("btnNextPage"),
    btnNextCh: document.getElementById("btnNextCh"),
    btnOpenReader: document.getElementById("btnOpenReader")
  };

  var state = {
    visible: true,
    suspended: false,
    motion: true,
    locked: false
  };

  function hexToRgbString(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return "92, 225, 230";
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255);
  }

  function applyTheme(d) {
    if (!d) return;
    if (d.accent) {
      rootStyle.setProperty("--accent", d.accent);
      rootStyle.setProperty("--accent-rgb", hexToRgbString(d.accent));
    }
    if (typeof d.opacity === "number") {
      var alpha = Math.max(0.25, Math.min(0.95, d.opacity / 100));
      rootStyle.setProperty("--glass-alpha", alpha.toFixed(2));
    }
    if (typeof d.motion === "boolean") state.motion = d.motion;
    if (typeof d.locked === "boolean") state.locked = d.locked;
    var reduced = !!(motionMql && motionMql.matches);
    body.classList.toggle("motion-off", !(state.motion && !reduced));
    body.classList.toggle("is-locked", !!state.locked);
    body.classList.toggle("is-visible", !!state.visible && !state.suspended);
  }

  function applyReader(d) {
    if (!d || !d.active) {
      if (els.statusBadge) els.statusBadge.textContent = "待同步";
      if (els.bookName) els.bookName.textContent = "桌面微读";
      if (els.progressText) els.progressText.textContent = "未打开书籍";
      if (els.chapterTitle) els.chapterTitle.textContent = "在「阅读」栏打开任意小说即可同步";
      if (els.excerptText) els.excerptText.textContent = "支持 TXT / EPUB / MD 与在线网文，滚轮或点击按钮即可悄悄翻页。";
      return;
    }
    if (els.statusBadge) els.statusBadge.textContent = d.ttsPlaying ? "朗读中" : "微读中";
    if (els.bookName) els.bookName.textContent = d.bookName || "正在阅读";
    if (els.progressText) els.progressText.textContent = d.progressText || "";
    if (els.chapterTitle) els.chapterTitle.textContent = d.chapterTitle || "";
    if (els.excerptText) els.excerptText.textContent = d.excerpt || "（本章暂无正文内容）";
  }

  if (host) {
    host.on("widgetInit", function (d) {
      if (typeof d.visible === "boolean") state.visible = d.visible;
      applyTheme(d);
    });
    host.on("widgetTheme", applyTheme);
    host.on("widgetReader", applyReader);
    host.on("widgetVisibility", function (d) {
      if (!d) return;
      state.visible = !!d.visible;
      state.suspended = !!d.suspended;
      body.classList.toggle("is-visible", state.visible && !state.suspended);
    });

    var cached = host.getState ? host.getState() : null;
    if (cached) {
      if (cached.theme) applyTheme(cached.theme);
      if (cached.reader) applyReader(cached.reader);
    }
  }

  if (els.btnPrevPage) els.btnPrevPage.addEventListener("click", function () { if (host && host.reader) host.reader.prevPage(); });
  if (els.btnNextPage) els.btnNextPage.addEventListener("click", function () { if (host && host.reader) host.reader.nextPage(); });
  if (els.btnNextCh) els.btnNextCh.addEventListener("click", function () { if (host && host.reader) host.reader.nextChapter(); });
  if (els.btnOpenReader) els.btnOpenReader.addEventListener("click", function () { if (host && host.reader) host.reader.openReader(); });
  if (els.excerptBox) {
    els.excerptBox.addEventListener("wheel", function (e) {
      if (!host || !host.reader) return;
      e.preventDefault();
      if (e.deltaY > 0) host.reader.nextPage();
      else if (e.deltaY < 0) host.reader.prevPage();
    }, { passive: false });
  }
})();

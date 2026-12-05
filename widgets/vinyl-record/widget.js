(function () {
  "use strict";

  var host = window.penguinWidget || null;
  var rootStyle = document.documentElement.style;
  var body = document.body;
  var motionMql = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  var els = {
    statusBadge: document.getElementById("statusBadge"),
    trackTitle: document.getElementById("trackTitle"),
    trackArtist: document.getElementById("trackArtist"),
    coverImg: document.getElementById("coverImg"),
    coverFallback: document.getElementById("coverFallback"),
    progressBar: document.getElementById("progressBar"),
    progressFill: document.getElementById("progressFill"),
    timeCur: document.getElementById("timeCur"),
    timeDur: document.getElementById("timeDur"),
    btnPrev: document.getElementById("btnPrev"),
    btnToggle: document.getElementById("btnToggle"),
    btnNext: document.getElementById("btnNext"),
    iconPlay: document.getElementById("iconPlay"),
    iconPause: document.getElementById("iconPause"),
    eq: [
      document.getElementById("eq0"),
      document.getElementById("eq1"),
      document.getElementById("eq2")
    ]
  };

  var state = {
    visible: true,
    suspended: false,
    motion: true,
    locked: false,
    playing: false,
    hasTrack: false,
    positionMs: 0,
    durationMs: 0,
    coverPrimary: "",
    coverFallback: "",
    triedFallback: false
  };

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function hexToRgbString(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return "92, 225, 230";
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255);
  }

  function formatTime(ms) {
    var sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  function syncBodyClasses() {
    var reduced = !!(motionMql && motionMql.matches);
    var allowMotion = state.motion && !reduced;
    body.classList.toggle("is-playing", !!state.playing);
    body.classList.toggle("is-visible", !!state.visible && !state.suspended);
    body.classList.toggle("motion-off", !allowMotion);
    body.classList.toggle("is-locked", !!state.locked);

    if (els.iconPlay && els.iconPause) {
      els.iconPlay.hidden = !!state.playing;
      els.iconPause.hidden = !state.playing;
    }
    if (els.statusBadge) {
      if (state.playing) els.statusBadge.textContent = "正在播放";
      else if (state.hasTrack) els.statusBadge.textContent = "已暂停";
      else els.statusBadge.textContent = "待播放";
    }
    if (!state.playing || !state.visible || state.suspended || !allowMotion) {
      resetBars();
    }
  }

  function resetBars() {
    rootStyle.setProperty("--beat-glow", state.playing ? "0.26" : "0.18");
    for (var i = 0; i < els.eq.length; i++) {
      if (els.eq[i]) els.eq[i].style.transform = "scaleY(0.22)";
    }
  }

  function applyBars(bars) {
    var reduced = !!(motionMql && motionMql.matches);
    if (!state.playing || !state.visible || state.suspended || !state.motion || reduced) {
      resetBars();
      return;
    }
    if (!Array.isArray(bars) || !bars.length) return;
    var sum = 0;
    for (var i = 0; i < els.eq.length; i++) {
      var val = clamp01(Number(bars[i] !== undefined ? bars[i] : bars[0]) || 0.22);
      sum += val;
      var sy = 0.22 + val * 0.78;
      if (els.eq[i]) els.eq[i].style.transform = "scaleY(" + sy.toFixed(3) + ")";
    }
    var glow = 0.20 + clamp01(sum / els.eq.length) * 0.24;
    rootStyle.setProperty("--beat-glow", glow.toFixed(3));
  }

  function updateProgress() {
    var dur = Math.max(0, Number(state.durationMs) || 0);
    var pos = Math.max(0, Number(state.positionMs) || 0);
    var ratio = dur > 0 ? clamp01(pos / dur) : 0;
    if (els.progressFill) els.progressFill.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
    if (els.progressBar) els.progressBar.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    if (els.timeCur) els.timeCur.textContent = formatTime(pos);
    if (els.timeDur) els.timeDur.textContent = formatTime(dur);
  }

  function showFallbackCover() {
    if (els.coverImg) els.coverImg.hidden = true;
    if (els.coverFallback) els.coverFallback.hidden = false;
  }

  function applyCover(primary, fallback) {
    var nextPrimary = String(primary || "").trim();
    var nextFallback = String(fallback || "").trim();
    if (nextPrimary === state.coverPrimary && nextFallback === state.coverFallback) return;

    state.coverPrimary = nextPrimary;
    state.coverFallback = nextFallback;
    state.triedFallback = false;

    var chosen = nextPrimary || nextFallback;
    if (!chosen) {
      showFallbackCover();
      return;
    }
    if (els.coverImg) {
      els.coverImg.src = chosen;
      els.coverImg.hidden = false;
    }
    if (els.coverFallback) els.coverFallback.hidden = true;
  }

  if (els.coverImg) {
    els.coverImg.addEventListener("error", function () {
      if (!state.triedFallback && state.coverFallback && els.coverImg.src !== state.coverFallback) {
        state.triedFallback = true;
        els.coverImg.src = state.coverFallback;
        return;
      }
      showFallbackCover();
    });
  }

  function applyTheme(msg) {
    if (!msg) return;
    if (msg.accent) {
      rootStyle.setProperty("--accent", msg.accent);
      rootStyle.setProperty("--accent-rgb", hexToRgbString(msg.accent));
    }
    if (typeof msg.opacity === "number") {
      var clamped = Math.max(25, Math.min(95, msg.opacity));
      var alpha = 0.24 + ((clamped - 25) / 70) * 0.62;
      rootStyle.setProperty("--glass-alpha", alpha.toFixed(3));
    }
    if (typeof msg.motion === "boolean") state.motion = msg.motion;
    if (typeof msg.locked === "boolean") state.locked = msg.locked;
    syncBodyClasses();
  }

  function applyMusic(msg) {
    if (!msg) return;
    state.hasTrack = !!msg.hasTrack;
    state.playing = !!msg.playing;
    if (typeof msg.positionMs === "number") state.positionMs = msg.positionMs;
    if (typeof msg.durationMs === "number") state.durationMs = msg.durationMs;

    if (els.trackTitle) {
      els.trackTitle.textContent = msg.title ? msg.title : (state.hasTrack ? "本地音频" : "等待播放音乐");
    }
    if (els.trackArtist) {
      els.trackArtist.textContent = msg.subtitle
        ? msg.subtitle
        : (state.hasTrack ? "黑胶唱片同步播放中" : "播放歌曲即可联动黑胶封面与律动");
    }
    applyCover(msg.coverUrl, msg.fallbackCoverDataUri);
    updateProgress();
    syncBodyClasses();
  }

  function applyTick(msg) {
    if (!msg) return;
    if (typeof msg.playing === "boolean") state.playing = msg.playing;
    if (typeof msg.positionMs === "number") state.positionMs = msg.positionMs;
    if (typeof msg.durationMs === "number") state.durationMs = msg.durationMs;
    updateProgress();
    syncBodyClasses();
    applyBars(msg.bars);
  }

  function applyVisibility(msg) {
    if (!msg) return;
    state.visible = msg.visible !== false;
    state.suspended = !!msg.suspended;
    syncBodyClasses();
  }

  function seekFromPointer(clientX) {
    if (!els.progressBar || state.durationMs <= 0) return;
    var rect = els.progressBar.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    var ratio = clamp01((clientX - rect.left) / rect.width);
    var targetMs = Math.round(ratio * state.durationMs);
    state.positionMs = targetMs;
    updateProgress();
    if (host && host.music) host.music.seek(targetMs);
  }

  if (els.progressBar) {
    els.progressBar.addEventListener("click", function (e) {
      seekFromPointer(e.clientX);
    });
    els.progressBar.addEventListener("keydown", function (e) {
      if (state.durationMs <= 0) return;
      var step = e.key === "ArrowRight" ? 5000 : (e.key === "ArrowLeft" ? -5000 : 0);
      if (!step) return;
      e.preventDefault();
      var next = Math.max(0, Math.min(state.durationMs, state.positionMs + step));
      state.positionMs = next;
      updateProgress();
      if (host && host.music) host.music.seek(next);
    });
  }

  if (els.btnPrev) {
    els.btnPrev.addEventListener("click", function () {
      if (host && host.music) host.music.prev();
    });
  }
  if (els.btnToggle) {
    els.btnToggle.addEventListener("click", function () {
      if (host && host.music) host.music.toggle();
      else {
        state.playing = !state.playing;
        syncBodyClasses();
      }
    });
  }
  if (els.btnNext) {
    els.btnNext.addEventListener("click", function () {
      if (host && host.music) host.music.next();
    });
  }

  if (motionMql && motionMql.addEventListener) {
    motionMql.addEventListener("change", syncBodyClasses);
  }

  if (host) {
    host.on("widgetInit", function (msg) {
      applyTheme(msg);
      applyVisibility({ visible: msg.visible !== false, suspended: false });
    });
    host.on("widgetTheme", applyTheme);
    host.on("widgetMusic", applyMusic);
    host.on("widgetTick", applyTick);
    host.on("widgetVisibility", applyVisibility);
  } else {
    // Standalone browser preview fallback
    applyTheme({ accent: "#5ce1e6", opacity: 78, motion: true, locked: false });
    applyMusic({
      hasTrack: true,
      playing: false,
      title: "Midnight Vinyl Demo",
      subtitle: "点击中间按钮预览黑胶旋转与唱针动画",
      positionMs: 42000,
      durationMs: 218000
    });
  }
})();

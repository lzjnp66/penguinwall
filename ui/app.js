/* 企鹅壁纸 控制面板
   Talks to the C# engine over WebView2 postMessage. Everything is plain DOM:
   no framework, no build step, no network. */
(function () {
  "use strict";

  // ------------------------------------------------------------------ bridge

  var host = window.chrome && window.chrome.webview ? window.chrome.webview : null;
  var mock = !host;

  function send(message) {
    if (host) host.postMessage(JSON.stringify(message));
  }

  function log(text) {
    send({ cmd: "log", text: String(text) });
  }

  window.addEventListener("error", function (event) {
    log("js error: " + event.message + " @ " + event.filename + ":" + event.lineno);
  });
  window.addEventListener("unhandledrejection", function (event) {
    log("js rejection: " + (event.reason && event.reason.message ? event.reason.message : event.reason));
  });

  // ------------------------------------------------------------------ state

  var S = {
    items: [],
    current: null,
    paused: false,
    playlist: { enabled: false, shuffle: false, interval: 600, ids: [] },
    settings: { fps: 30, clockHz: 30, musicTickMs: 250, pauseFullscreen: true, pauseMaximized: false, autostart: false, mediaKeys: true, lyrics: true, lyricTopmost: false, uiMotion: true,
                uiWallAccent: true,
                taskbarMode: "off", taskbarDynamic: true, taskbarMaxMode: "acrylic", taskbarTint: "off",
                desktopDblClick: false, desktopIconsHotkey: "off", desktopIconsVisible: true, desktopIconsAvailable: false,
                iconLayoutAutoRestore: false, iconSnapshots: [],
                lyric: { layer: "", custom: false, exists: true, commandLine: null, template: false,
                         ai: { base: "", model: "", keySet: false, hint: "", busy: false, status: "" } } },
    status: { attached: false, surfaces: 0, render: "未知", error: "", title: null },
    folders: [],
    properties: { id: null, items: [], values: {} },
    lx: { folder: "", parked: "", scripts: [], core: false },
    music: { playing: false, paused: false, open: false, positionMs: 0, durationMs: 0,
             volume: 80, track: null, queue: [], index: -1, core: false, queueLabel: "" }
  };

  var view = "library";
  var filter = "all";
  var query = "";
  var selectedId = null;
  var lyricSelected = "";      // 动画库页选中的条目 id
  var lyricRename = null;      // 正在改的名字（null = 没在改）
  var lyricMoodEdit = null;    // M29：正在手改画像的条目 id（null = 没在改）
  var lyricThumbs = {};        // M20：内核推来的预览缩略图（id -> {state, sha256, thumb, error}）
  var iconSnapName = "";       // M40：待保存快照名草稿
  var iconSnapSelected = "";   // M40：已选快照 id
  var desktopHotkeyDraft = null; // M40：快捷键输入框草稿（null = 跟 settings）
  var lxUrlDraft = "";         // 在线音源链接输入框草稿
  var lastStageId = null;
  var toastTimer = null;

  // ------------------------------------------------------------------ motion (M34)
  // 动效无障碍两条轴，任何一条说停就停（motion 指南 + WCAG 2.2.2）：
  //   ① 系统 prefers-reduced-motion（matchMedia，实时读）；
  //   ② 用户「暂停动画」按钮（ini ui_motion，内核随 state 推 uiMotion）。
  // 停的是装饰动效（状态点脉冲、卡片悬浮位移、按钮按压缩放、toast 上浮、播放条 60fps
  // 插值、桌面歌词层的粒子柱/呼吸/beat）；色彩/背景过渡保留，播放条位置退到 tick 级
  // 更新（位置是必要信息，不是装饰），焦点与选中指示不受影响。
  var motionMql = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  function uiMotionOn() { return S.settings.uiMotion !== false; }   // 老内核没这字段 = 默认开
  function motionAllowed() { return uiMotionOn() && !(motionMql && motionMql.matches); }

  /** 把两条轴的合成结果落到 DOM：根类名给 CSS 用，按钮文案给用户看。
      按钮文案在「暂停动画/播放动画」之间变——按 motion 指南，文案变的按钮不再加
      aria-pressed（否则读屏会念出「已按下 的 播放按钮」这种怪话）。 */
  function applyMotion() {
    document.documentElement.classList.toggle("motion-off", !motionAllowed());
    var btn = $("btnMotion");
    if (btn) {
      var on = uiMotionOn();
      var label = on ? "暂停动画" : "播放动画";
      btn.textContent = label;
      btn.setAttribute("aria-label", label);
      btn.title = on
        ? "暂停装饰动效（桌面歌词动画与面板动画；音乐播放不受影响）"
        : "恢复装饰动效（系统「减弱动态效果」开着时仍然保持静止）";
    }
    if (!motionAllowed() && rafId) {
      // 暂停时停在终态：把当前位置画一次再收掉 rAF，不留半截动画。
      cancelAnimationFrame(rafId);
      rafId = 0;
      if (!musicDragging) paintPosition(interpPos());
    } else if (motionAllowed()) {
      ensureProgressLoop();
    }
  }

  // ------------------------------------------------------------------ mood accent (M35/M38)
  // 当前歌曲画像 palette[1] 作为 --accent；对 --ink-1 (#14181d) 对比度不足 4.5 时
  // 用 color-mix(in oklab, raw, white N%) 逐级提亮（严禁 in oklch 与直接改 oklch L）。
  var ACCENT_INK1 = { r: 20, g: 24, b: 29 };
  var ACCENT_DARK = { r: 13, g: 16, b: 20 };
  var ACCENT_LIGHT = { r: 240, g: 244, b: 247 };

  function parseHexColor(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function luminanceOf(rgb) {
    var chan = function (v) {
      var s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
  }

  function contrastOf(a, b) {
    var la = luminanceOf(a);
    var lb = luminanceOf(b);
    var hi = Math.max(la, lb);
    var lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function mixWhiteApprox(rgb, pct) {
    var t = pct / 100;
    return {
      r: Math.round(rgb.r + (255 - rgb.r) * t),
      g: Math.round(rgb.g + (255 - rgb.g) * t),
      b: Math.round(rgb.b + (255 - rgb.b) * t)
    };
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function rgbToHsl(rgb) {
    var r = rgb.r / 255;
    var g = rgb.g / 255;
    var b = rgb.b / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var l = (max + min) / 2;
    var d = max - min;
    var h = 0;
    var s = 0;
    if (d > 1e-6) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: (h % 360 + 360) % 360, s: s, l: l };
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(h, s, l) {
    var hn = ((h % 360) + 360) % 360 / 360;
    var sn = clamp01(s);
    var ln = clamp01(l);
    if (sn <= 1e-6) {
      var v = Math.round(ln * 255);
      return { r: v, g: v, b: v };
    }
    var q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
    var p = 2 * ln - q;
    return {
      r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
      g: Math.round(hue2rgb(p, q, hn) * 255),
      b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255)
    };
  }

  function hslToHex(h, s, l) {
    var c = hslToRgb(h, s, l);
    var hex = function (n) { return ("0" + Math.max(0, Math.min(255, n)).toString(16)).slice(-2); };
    return "#" + hex(c.r) + hex(c.g) + hex(c.b);
  }

  function fitNeonHex(h, s, baseL, inkRgb) {
    var l = clamp01(baseL);
    for (var step = 0; step < 12; step++) {
      var cand = hslToRgb(h, s, l);
      if (contrastOf(cand, inkRgb) >= 4.5 || l >= 0.88) {
        return hslToHex(h, s, l);
      }
      l = Math.min(0.88, l + 0.04);
    }
    return hslToHex(h, s, l);
  }

  function accentEntry() {
    var library = lyricLibrary();
    return lyricEntry(library.currentId) || aiEntryNow();
  }

  var wallSampleCache = {};
  var wallSamplingUrl = "";
  var lastAccentLog = "";

  function analyzeSamplePixels(data) {
    var px = data ? Math.floor(data.length / 4) : 0;
    if (px <= 0) return { lum: 0.25, hex: "" };
    var lumSum = 0;
    var bins = [];
    for (var b = 0; b < 12; b++) bins.push({ w: 0, r: 0, g: 0, b: 0 });
    for (var i = 0; i < px * 4; i += 4) {
      var r = data[i], g = data[i + 1], bch = data[i + 2];
      lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * bch) / 255;
      var hsl = rgbToHsl({ r: r, g: g, b: bch });
      if (hsl.l < 0.08 || hsl.l > 0.94 || hsl.s < 0.14) continue;
      var w = hsl.s * hsl.s * (0.35 + 0.65 * Math.max(0, 1 - Math.abs(hsl.l - 0.5) * 1.6));
      var idx = Math.floor(hsl.h / 30) % 12;
      bins[idx].w += w;
      bins[idx].r += r * w;
      bins[idx].g += g * w;
      bins[idx].b += bch * w;
    }
    var best = null;
    for (var k = 0; k < 12; k++) {
      if (!best || bins[k].w > best.w) best = bins[k];
    }
    var hex = "";
    if (best && best.w >= 0.8) {
      var toHex = function (n) {
        return ("0" + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
      };
      hex = "#" + toHex(best.r / best.w) + toHex(best.g / best.w) + toHex(best.b / best.w);
    }
    return { lum: lumSum / px, hex: hex };
  }

  function sampleWallpaperThumb(url) {
    if (!url || wallSampleCache[url] || wallSamplingUrl === url || typeof Image !== "function") return;
    wallSamplingUrl = url;
    try {
      var img = new Image();
      img.onload = function () {
        wallSamplingUrl = "";
        try {
          var canvas = document.createElement("canvas");
          if (!canvas || !canvas.getContext) return;
          canvas.width = 16;
          canvas.height = 16;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, 16, 16);
          wallSampleCache[url] = analyzeSamplePixels(ctx.getImageData(0, 0, 16, 16).data);
          applyMoodAccent();
          if (document.documentElement.classList.contains("win-transparent")) applyPanelTextShadow();
        } catch (e) { }
      };
      img.onerror = function () { wallSamplingUrl = ""; };
      img.src = url;
    } catch (e) { wallSamplingUrl = ""; }
  }

  function applyMoodAccent() {
    var root = document.documentElement;
    var entry = accentEntry();
    var songRaw = (entry && entry.mood && entry.mood.palette && entry.mood.palette[1])
      ? String(entry.mood.palette[1]).trim().toLowerCase() : "";
    var songRgb = parseHexColor(songRaw);
    var musicPlaying = !!(S.music && S.music.playing);
    var preferSongMood = musicPlaying || view === "lyrics" || view === "player";
    var wallAccentOn = !S.settings || S.settings.uiWallAccent !== false;

    var source = "fallback";
    var raw = "";
    var rgb = null;
    var arousal = 0.45;

    if (preferSongMood && songRgb) {
      source = "mood";
      raw = songRaw;
      rgb = songRgb;
      arousal = (entry.mood && isFinite(Number(entry.mood.arousal)))
        ? clamp01(Number(entry.mood.arousal)) : 0.55;
    } else if (wallAccentOn) {
      var cur = itemById(S.current);
      var url = cur && cur.thumb ? String(cur.thumb) : "";
      if (url) {
        var sample = wallSampleCache[url];
        if (sample) {
          if (sample.hex) {
            var wallRgb = parseHexColor(sample.hex);
            if (wallRgb) {
              source = "wallpaper";
              raw = sample.hex;
              rgb = wallRgb;
            }
          }
        } else {
          sampleWallpaperThumb(url);
        }
      }
    } else if (songRgb) {
      source = "mood";
      raw = songRaw;
      rgb = songRgb;
      arousal = (entry.mood && isFinite(Number(entry.mood.arousal)))
        ? clamp01(Number(entry.mood.arousal)) : 0.55;
    }

    if (!rgb) {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-raw");
      root.style.removeProperty("--accent-ink");
      root.style.removeProperty("--neon-a");
      root.style.removeProperty("--neon-b");
      root.style.removeProperty("--neon-c");
      if (source + "|" !== lastAccentLog) {
        lastAccentLog = source + "|";
        log("ui: accent source=" + source);
      }
      if (root.classList.contains("win-transparent")) applyPanelTextShadow();
      return;
    }
    var effectiveCss = raw;
    var effectiveRgb = rgb;
    if (contrastOf(rgb, ACCENT_INK1) < 4.5) {
      for (var pct = 10; pct <= 80; pct += 10) {
        var mixed = mixWhiteApprox(rgb, pct);
        effectiveRgb = mixed;
        effectiveCss = "color-mix(in oklab, " + raw + ", white " + pct + "%)";
        if (contrastOf(mixed, ACCENT_INK1) >= 4.5) break;
      }
    }
    var ink = contrastOf(effectiveRgb, ACCENT_DARK) >= contrastOf(effectiveRgb, ACCENT_LIGHT)
      ? "#0d1014" : "#f0f4f7";

    var hsl = rgbToHsl(rgb);
    var baseH = hsl.s < 0.08 ? 206 : hsl.h;
    var satA = Math.max(0.84, Math.min(0.98, Math.max(hsl.s, 0.84 + arousal * 0.14)));
    var satB = Math.max(0.80, Math.min(0.96, satA - 0.04));
    var baseL = Math.max(0.58, Math.min(0.68, hsl.l || 0.62));
    var hB = (baseH + 36) % 360;
    var hC = (baseH + 324) % 360;
    var neonA = fitNeonHex(baseH, satA, baseL, ACCENT_INK1);
    var neonB = fitNeonHex(hB, satB, Math.max(0.58, baseL - 0.02), ACCENT_INK1);
    var neonC = fitNeonHex(hC, satB, Math.min(0.70, baseL + 0.02), ACCENT_INK1);

    root.style.setProperty("--accent-raw", raw);
    root.style.setProperty("--accent", effectiveCss);
    root.style.setProperty("--accent-ink", ink);
    root.style.setProperty("--neon-a", neonA);
    root.style.setProperty("--neon-b", neonB);
    root.style.setProperty("--neon-c", neonC);
    var accentKey = source + "|" + raw + "|" + neonA;
    if (accentKey !== lastAccentLog) {
      lastAccentLog = accentKey;
      log("ui: accent source=" + source + " hex=" + raw + " neon=" + neonA);
    }
    if (root.classList.contains("win-transparent")) applyPanelTextShadow();
  }

  function updateAmbientBackdrop() {
    var wall = $("ambientWall");
    if (!wall) return;
    var pic = (view === "music" || view === "player" || view === "lyrics") &&
      S.music && S.music.track && S.music.track.pic ? String(S.music.track.pic) : "";
    var cur = itemById(S.current);
    var url = pic || (cur && cur.thumb ? String(cur.thumb) : "");
    if (url) {
      wall.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
      wall.classList.add("has-wall");
    } else {
      wall.style.backgroundImage = "none";
      wall.classList.remove("has-wall");
    }
  }

  function fallbackBgLum() {
    var entry = accentEntry();
    var p0 = entry && entry.mood && entry.mood.palette && entry.mood.palette[0];
    var rgb = parseHexColor(p0);
    if (rgb) return (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
    return 0.25;
  }

  function paintShadowLum(bgLum) {
    var root = document.documentElement;
    var brightBg = bgLum > 0.55;
    root.classList.toggle("win-bg-bright", brightBg);
    root.style.setProperty("--txt-shadow", brightBg
      ? "0 1px 6px rgba(0, 0, 0, 0.92), 0 0 14px rgba(0, 0, 0, 0.72)"
      : "0 1px 4px rgba(0, 0, 0, 0.78), 0 0 8px rgba(0, 0, 0, 0.48)");
    var inkVal = root.style.getPropertyValue("--accent-ink") || "#0d1014";
    var inkRgb = parseHexColor(inkVal);
    var inkLum = inkRgb ? (0.2126 * inkRgb.r + 0.7152 * inkRgb.g + 0.0722 * inkRgb.b) / 255 : 0.05;
    // 复用 shadow.js:53 按文字亮度切黑白影（亮字配深影，暗字配浅影）
    root.style.setProperty("--txt-shadow-ink", inkLum > 0.55
      ? "0 1px 3px rgba(0, 0, 0, 0.72)"
      : "0 1px 2px rgba(255, 255, 255, 0.35)");
  }

  function applyPanelTextShadow() {
    var root = document.documentElement;
    if (!root.classList.contains("win-transparent")) {
      root.classList.remove("win-bg-bright");
      root.style.removeProperty("--txt-shadow");
      root.style.removeProperty("--txt-shadow-ink");
      return;
    }
    var cur = itemById(S.current);
    var url = cur && cur.thumb ? String(cur.thumb) : "";
    if (!url) {
      paintShadowLum(fallbackBgLum());
      return;
    }
    var sample = wallSampleCache[url];
    if (sample && typeof sample.lum === "number") {
      paintShadowLum(sample.lum);
      return;
    }
    paintShadowLum(fallbackBgLum());
    sampleWallpaperThumb(url);
  }

  function applyWindowTransparency() {
    var root = document.documentElement;
    var trans = !!(S.settings && S.settings.windowTransparent);
    var acrylic = trans ? String((S.settings && S.settings.windowAcrylic) || "acrylic") : "off";
    var round = !!(S.settings && S.settings.windowRound);
    var inset = !!(S.settings && S.settings.windowInset);
    var layered = !!(S.settings && S.settings.windowLayered);
    root.classList.toggle("win-transparent", trans);
    root.classList.toggle("win-acrylic", trans && acrylic !== "off");
    root.classList.toggle("win-round", round);
    root.classList.toggle("win-inset", inset);
    root.classList.toggle("win-layered", layered);
    applyPanelTextShadow();
  }

  var miniGeomLogged = false;
  function reportMiniGeometry() {
    if (!host || miniGeomLogged) return;
    miniGeomLogged = true;
    var m = $("miniPlayer");
    if (!m) return;
    var r = m.getBoundingClientRect();
    var innerH = typeof window.innerHeight === "number" ? window.innerHeight : 0;
    var inView = !m.hidden && r.height >= 60 && r.bottom <= innerH + 1 && r.top >= 0;
    log("ui: mini rect t=" + Math.round(r.top) + " b=" + Math.round(r.bottom) +
      " w=" + Math.round(r.width) + " h=" + Math.round(r.height) +
      " innerH=" + innerH + " inView=" + inView);
  }

  // ------------------------------------------------------------------ helpers

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /** 长路径中间省略（CSS 只会尾省略），完整值留在 title 里。 */
  function midEllipsis(text, max) {
    var value = String(text == null ? "" : text);
    if (value.length <= max) return value;
    var keep = Math.floor((max - 1) / 2);
    return value.slice(0, max - 1 - keep) + "…" + value.slice(value.length - keep);
  }

  function itemById(id) {
    for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) return S.items[i];
    return null;
  }

  function selectedItem() {
    return itemById(selectedId) || itemById(S.current);
  }

  function hue(text) {
    var h = 0;
    for (var i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
    return h;
  }

  function placeholderStyle(text) {
    var h = hue(text || "penguin");
    return "--ph-h:" + h + ";background:radial-gradient(circle at 78% 24%,hsla(" + h + ",38%,42%,0.18),transparent 58%),linear-gradient(155deg,#171c22 0%,#0d1014 100%)";
  }

  function placeholderGlyph(kind) {
    if (kind === "video") {
      return '<polygon points="10,7 18,12 10,17" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    }
    if (kind === "web") {
      return '<circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
        '<path d="M6.5 12h11M12 6a8 8 0 010 12M12 6a8 8 0 000 12" fill="none" stroke="currentColor" stroke-width="1.2"/>';
    }
    return '<rect x="5.5" y="7" width="13" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<path d="M7.5 15l3-3 2.5 2.5 2-2 1.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3"/>';
  }

  function placeholder(text, kind) {
    return '<div class="placeholder ph-vec" style="' + placeholderStyle(text) + '">' +
      '<svg class="ph-bg" viewBox="0 0 160 90" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M0 72Q40 52 80 68T160 60" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.2"/>' +
        '<path d="M0 82Q50 62 100 76T160 70" fill="none" stroke="currentColor" stroke-opacity="0.10" stroke-width="1"/>' +
        '<circle cx="126" cy="24" r="22" fill="none" stroke="currentColor" stroke-opacity="0.11" stroke-width="1"/>' +
        '<circle cx="126" cy="24" r="12" fill="none" stroke="currentColor" stroke-opacity="0.14" stroke-width="1"/>' +
      "</svg>" +
      '<svg class="ph-ic" viewBox="0 0 24 24" aria-hidden="true">' + placeholderGlyph(kind) + "</svg>" +
      "</div>";
  }

  function sizeLabel(mb) {
    if (!mb) return "—";
    if (mb < 1) return Math.max(1, Math.round(mb * 1024)) + " KB";
    return mb >= 1024 ? (mb / 1024).toFixed(2) + " GB" : mb.toFixed(1) + " MB";
  }

  function renderWindowState(maximized) {
    document.documentElement.classList.toggle("win-maximized", !!maximized);
    var button = $("winMax");
    if (!button) return;
    button.innerHTML = maximized
      ? '<svg viewBox="0 0 12 12"><rect x="2.4" y="4.2" width="5.4" height="5.4" rx="1"/><path d="M4.6 4.2V2.4h5v5H7.9"/></svg>'
      : '<svg viewBox="0 0 12 12"><rect x="2.4" y="2.4" width="7.2" height="7.2" rx="1.2"/></svg>';
    button.title = maximized ? "还原" : "最大化";
  }

  function resLabel(item) {
    var probe = probeOf(item);
    var meta = item && videoMeta[item.id];
    var w = (probe && probe.w) || item.w || (meta && meta.w);
    var h = (probe && probe.h) || item.h || (meta && meta.h);
    if (!w || !h) return "—";
    return w + " × " + h;
  }

  function kindsOf(items) {
    var map = { all: 0, video: 0, web: 0, image: 0 };
    items.forEach(function (item) { map.all++; map[item.kind] = (map[item.kind] || 0) + 1; });
    return map;
  }

  function visibleItems() {
    return S.items.filter(function (item) {
      if (filter !== "all" && item.kind !== filter) return false;
      if (query && item.title.toLowerCase().indexOf(query) < 0) return false;
      return true;
    });
  }

  function toast(text, level) {
    var el = $("toast");
    el.textContent = text;
    el.className = "toast show" + (level === "warn" ? " warn" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast"; }, 3200);
  }

  // ------------------------------------------------------------------ header

  // 页头只留标题：那几行说明占地方、也不解决任何操作问题，讲清楚它们在 docs/使用说明.md 里。
  var VIEW_META = {
    library: ["库", ""],
    playlist: ["播放列表", ""],
    music: ["音乐", ""],
    lyrics: ["动画库", ""],
    player: ["正在播放", ""],
    desktop: ["桌面美化与整理", ""],
    ai: ["AI 工作台", ""],
    settings: ["设置", ""]
  };

  function wallpaperSubTabsHtml(active) {
    var listCnt = (S.playlist && Array.isArray(S.playlist.ids)) ? S.playlist.ids.length : 0;
    return '<div class="sub-tabs" role="tablist" aria-label="壁纸分区">' +
      '<button class="sub-tab' + (active === "library" ? " active" : "") + '" data-view="library">壁纸库 <span class="sub-cnt">' + S.items.length + "</span></button>" +
      '<button class="sub-tab' + (active === "playlist" ? " active" : "") + '" data-view="playlist">播放列表 <span class="sub-cnt">' + listCnt + "</span></button>" +
      "</div>";
  }

  function musicSubTabsHtml(active) {
    var entryCnt = lyricEntries().length;
    return '<div class="sub-tabs" role="tablist" aria-label="音乐分区">' +
      '<button class="sub-tab' + (active === "music" ? " active" : "") + '" data-view="music">音乐库</button>' +
      '<button class="sub-tab' + (active === "player" ? " active" : "") + '" data-view="player">正在播放</button>' +
      '<button class="sub-tab' + (active === "lyrics" ? " active" : "") + '" data-view="lyrics">歌词动画库 <span class="sub-cnt">' + entryCnt + "</span></button>" +
      "</div>";
  }

  function renderHeader() {
    var meta = VIEW_META[view] || VIEW_META.library;
    $("viewTitle").textContent = meta[0];
    // 没有副标题就不占那一行（空 <p> 仍会撑出行高）。
    var sub = $("viewSub");
    sub.textContent = meta[1] || "";
    sub.style.display = meta[1] ? "" : "none";
    var searchBox = document.querySelector(".search");
    if (searchBox) searchBox.style.display = (view === "library" || view === "lyrics") ? "" : "none";
    // 同一个搜索框两个视图共用，提示语得跟着换，不然动画库页写着「搜索壁纸」。
    var searchInput = $("search");
    if (searchInput) searchInput.placeholder = view === "lyrics" ? "搜索动画（文件名/歌名/绑定）…" : "搜索壁纸…";
    // 只在「库」与「播放列表」显示右栏壁纸预览；其余视图全宽展示。
    var app = $("app");
    if (app) app.classList.toggle("no-side", view !== "library" && view !== "playlist");

    // 壁纸暂停与下一张仅留在「壁纸」组，避免在音乐/桌面/AI/设置误关桌面渲染。
    var wallCtl = (view === "library" || view === "playlist");
    var btnPause = $("btnPause");
    var btnNext = $("btnNext");
    if (btnPause) btnPause.hidden = !wallCtl;
    if (btnNext) btnNext.hidden = !wallCtl;

    var icon = $("pauseIcon");
    if (icon) icon.innerHTML = S.paused ? '<path d="M8 5l11 7-11 7z"/>' : '<path d="M9 5v14M15 5v14"/>';
    if (btnPause) {
      btnPause.title = S.paused ? "继续渲染" : "暂停渲染";
      btnPause.classList.toggle("primary", S.paused);
    }
  }

  function renderRail() {
    // 4 个一级导航：壁纸(library/playlist)、音乐(music/player/lyrics)、桌面(desktop)、AI 工作台(ai)；设置缩在左下角。
    var navView = (view === "playlist") ? "library"
      : (view === "player" || view === "lyrics") ? "music"
      : view;
    document.querySelectorAll(".nav").forEach(function (button) {
      button.classList.toggle("active", button.dataset.view === navView);
    });
    var setBtn = document.querySelector(".rail-settings");
    if (setBtn) setBtn.classList.toggle("active", view === "settings");

    var dot = $("statusDot");
    var text = $("statusText");
    var status = S.status || {};
    if (status.attached) {
      dot.className = "dot on";
      text.textContent = S.paused ? "已暂停" : "桌面运行中";
    } else {
      dot.className = "dot warn";
      text.textContent = "未挂载";
    }
    $("railStatus").title = status.attached
      ? "已挂到桌面 · " + (status.surfaces || 0) + " 块屏幕 · " + (status.render || "")
      : (status.error || "还没有挂到桌面");
  }

  // ------------------------------------------------------------------ library view

  function cardHtml(item) {
    var isCurrent = item.id === S.current;
    var thumb = item.thumb
      ? '<img src="' + item.thumb + '" alt="">'
      : placeholder(item.title, item.kind);

    return '<article class="card' + (item.id === selectedId ? " selected" : "") + '" data-card="' + esc(item.id) + '">' +
      '<div class="thumb">' + thumb +
        '<span class="tag">' + esc(item.kindLabel) + "</span>" +
        (isCurrent ? '<span class="using">正在使用</span>' : "") +
        '<div class="hover"><span class="hover-pill">' + (isCurrent ? "当前桌面壁纸" : "双击应用到桌面") + "</span></div>" +
      "</div>" +
      '<div class="meta">' +
        '<div class="t" title="' + esc(item.title) + '">' + esc(item.title) + "</div>" +
        '<div class="s"><span>' + esc(item.origin) + '</span><span class="dotsep">' + esc(item.ext) + "</span></div>" +
      "</div>" +
      "</article>";
  }

  function renderLibrary() {
    var counts = kindsOf(S.items);
    var chips = [["all", "全部", counts.all], ["video", "视频", counts.video || 0],
                 ["web", "网页", counts.web || 0], ["image", "图片", counts.image || 0]];
    var list = visibleItems();

    var html = wallpaperSubTabsHtml("library") + '<div class="filters">';
    chips.forEach(function (chip) {
      html += '<button class="chipf' + (filter === chip[0] ? " active" : "") + '" data-filter="' + chip[0] + '">' +
        chip[1] + " " + chip[2] + "</button>";
    });
    html += '<span class="count">' + list.length + " 张" + (query ? "匹配" : "") + "</span></div>";

    if (!S.items.length) {
      html += '<div class="empty-state"><b>库还是空的</b>' +
        "把图片、视频或 HTML 放进 wallpapers 文件夹，或者点「添加壁纸文件夹」。<br>" +
        "装了 Wallpaper Engine 的话，它的工程和创意工坊内容会自动出现在这里。<br><br>" +
        '<button class="btn" data-cmd="openWallpapers">打开壁纸文件夹</button></div>';
    } else if (!list.length) {
      html += '<div class="empty-state"><b>没有匹配的壁纸</b>换个关键词或筛选条件试试。</div>';
    } else {
      html += '<div class="grid">';
      list.forEach(function (item) { html += cardHtml(item); });
      html += "</div>";
    }

    $("content").innerHTML = html;
  }

  // ------------------------------------------------------------------ playlist view

  function playlistRows() {
    return S.playlist.ids.map(itemById).filter(Boolean);
  }

  function renderPlaylist() {
    var rows = playlistRows();
    var pool = S.items.filter(function (item) { return S.playlist.ids.indexOf(item.id) < 0; });

    var html = wallpaperSubTabsHtml("playlist") + '<div class="pl-lead">' +
      '<div class="grow"><h3>自动轮换</h3><p>' +
        (S.playlist.enabled
          ? "每 " + Math.round(S.playlist.interval / 60 * 10) / 10 + " 分钟换一张" + (S.playlist.shuffle ? "，随机顺序" : "，按列表顺序")
          : "关着的时候只有你点「下一张」才会换") +
      "</p></div>" +
      '<div class="ctl"><span class="pl-ctl-label">启用</span>' +
      '<label class="switch"><input type="checkbox" id="plEnabled"' + (S.playlist.enabled ? " checked" : "") + "><span></span></label></div>" +
      '<div class="ctl"><span class="pl-ctl-label">随机</span>' +
      '<label class="switch"><input type="checkbox" id="plShuffle"' + (S.playlist.shuffle ? " checked" : "") + "><span></span></label></div>" +
      '<select id="plInterval">' +
        [60, 300, 600, 1800, 3600].map(function (seconds) {
          return '<option value="' + seconds + '"' + (S.playlist.interval === seconds ? " selected" : "") + ">" +
            (seconds / 60) + " 分钟</option>";
        }).join("") +
      "</select></div>";

    if (!rows.length) {
      html += '<div class="empty-state"><b>播放列表是空的</b>从下面挑几张加进来（列表空着的时候，「下一张」会在整个库里走）。</div>';
    } else {
      html += '<div class="pl-list">';
      rows.forEach(function (item, index) {
        html += '<div class="pl-row' + (item.id === S.current ? " playing" : "") + '">' +
          '<span class="n">' + (index + 1) + "</span>" +
          '<div class="th">' + (item.thumb ? '<img src="' + item.thumb + '" alt="">' : "") + "</div>" +
          '<div class="txt"><div class="t">' + esc(item.title) + "</div>" +
            '<div class="s">' + esc(item.kindLabel) + " · " + esc(item.origin) +
            (item.id === S.current ? " · 正在显示" : "") + "</div></div>" +
          '<div class="ops">' +
            '<button class="btn ghost" data-pl-up="' + index + '" title="上移"><svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg></button>' +
            '<button class="btn ghost" data-pl-down="' + index + '" title="下移"><svg viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg></button>' +
            '<button class="btn ghost" data-pl-apply="' + esc(item.id) + '" title="立即显示"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg></button>' +
            '<button class="btn ghost danger" data-pl-remove="' + esc(item.id) + '" title="移出列表"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
          "</div></div>";
      });
      html += "</div>";
    }

    if (rows.length && pool.length) {
      html += '<h3 class="pl-add-head">可以加入的</h3><div class="add-grid">';
      pool.slice(0, 40).forEach(function (item) {
        html += '<div class="add-item" data-pl-add="' + esc(item.id) + '">' +
          '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>' +
          '<span class="t">' + esc(item.title) + "</span>" +
          '<span class="add-kind">' + esc(item.kindLabel) + "</span></div>";
      });
      html += "</div>";
    }

    $("content").innerHTML = html;

    var enabled = $("plEnabled");
    var shuffle = $("plShuffle");
    var interval = $("plInterval");
    if (enabled) enabled.onchange = function () { pushPlaylist({ enabled: enabled.checked }); };
    if (shuffle) shuffle.onchange = function () { pushPlaylist({ shuffle: shuffle.checked }); };
    if (interval) interval.onchange = function () { pushPlaylist({ interval: parseInt(interval.value, 10) }); };
  }

  function pushPlaylist(patch) {
    var next = {
      enabled: patch.enabled !== undefined ? patch.enabled : S.playlist.enabled,
      shuffle: patch.shuffle !== undefined ? patch.shuffle : S.playlist.shuffle,
      interval: patch.interval !== undefined ? patch.interval : S.playlist.interval,
      ids: patch.ids !== undefined ? patch.ids : S.playlist.ids
    };
    S.playlist.enabled = next.enabled;
    S.playlist.shuffle = next.shuffle;
    S.playlist.interval = next.interval;
    S.playlist.ids = next.ids;
    send({ cmd: "playlist", enabled: next.enabled, shuffle: next.shuffle, interval: next.interval, ids: next.ids });
    renderContent();
  }

  // ------------------------------------------------------------------ settings view

  function switchHtml(id, checked, asSwitch, extraAttrs) {
    return '<label class="switch"><input type="checkbox" id="' + id + '"' +
      (asSwitch ? ' role="switch"' : "") +
      (extraAttrs ? " " + extraAttrs : "") +
      (checked ? " checked" : "") + "><span></span></label>";
  }

  // 音源脚本：文件层面的东西（装了哪些、开没开）+ 边车报的（真跑起来了吗、能取哪些平台）。
  // 边车的回答是异步来的，所以按名字合并，不另存一份列表。
  var lxLoaded = [];      // [{name, version, alive, sources:{wy:{...}}}] from the sidecar
  var lxNote = "";        // the sidecar's complaint when it has not answered yet
  var lxPollTimer = null;
  var lxPollTries = 0;

  /**
   * 边车重载要几秒：只要还有启用的脚本没报「运行中」，就每隔 2.5 秒问一次，
   * 最多问 40 秒（脚本自己起不来时不要一直问下去）。
   */
  function lxPoll() {
    clearTimeout(lxPollTimer);
    if (view !== "settings") return;
    var scripts = (S.lx && S.lx.scripts) || [];
    var pending = scripts.some(function (item) { return item.enabled && !lxRuntime(item.name, item.version); });
    if (!pending) { lxPollTries = 0; return; }
    if (lxPollTries++ > 16) return;
    lxPollTimer = setTimeout(function () {
      send({ cmd: "lx", action: "list" });
      lxPoll();
    }, 2500);
  }

  /**
   * 边车报的某个脚本的运行状态。LX 库里那份和我们装的可能是同一个音源、同一个名字
   * （甚至同一个版本），所以先按版本号认：版本对得上才算它；边车不报版本（我们自己丢进去的
   * 散装 .js 就报不出）时退一步算候选，版本明显不同的不认。
   */
  function lxRuntime(name, version) {
    var loose = null;
    for (var i = 0; i < lxLoaded.length; i++) {
      var item = lxLoaded[i];
      if (!item || item.name !== name) continue;
      var platforms = item.sources ? Object.keys(item.sources) : [];
      var runtime = {
        alive: !!item.alive,
        platforms: platforms,
        text: item.alive
          ? (platforms.length ? "运行中 · " + platforms.join("/") : "运行中 · 没报平台")
          : "没在跑"
      };
      if (!version) return runtime;                   // 文件自己没有版本：认第一个同名的
      if (item.version === version) return runtime;   // 版本对上：就是它
      if (!item.version && !loose) loose = runtime;   // 边车报不出：留作候选
    }
    return loose;
  }

  /** 一个音源脚本 = 两行卡片：名字/版本/状态点/平台在上，开关与移除在下。 */
  function lxRowHtml(script) {
    var runtime = lxRuntime(script.name, script.version);
    var state, stateText;
    if (runtime && runtime.alive) { state = "on"; stateText = "运行中"; }
    else if (runtime) { state = "warn"; stateText = "没在跑"; }
    else if (script.enabled) { state = "warn"; stateText = S.lx.core ? "等着边车重载" : "边车没在跑"; }
    else { state = "off"; stateText = "已停用"; }
    var platforms = (runtime && runtime.platforms) || [];

    return '<div class="lx-row lx-card' + (script.enabled ? "" : " off") + '">' +
      '<div class="lx-card-head">' +
        '<b class="lx-name" title="' + esc(script.name) + '">' + esc(script.name) + "</b>" +
        (script.version ? '<span class="lx-ver">' + esc(script.version) + "</span>" : "") +
        '<span class="lx-state ' + state + '"><i></i>' + stateText + "</span>" +
        (platforms.length ? '<span class="lx-chips">' + platforms.map(function (platform) {
          return '<i title="这个脚本负责 ' + esc(platform) + " 平台\">" + esc(platform) + "</i>";
        }).join("") + "</span>" : "") +
      "</div>" +
      '<div class="lx-card-foot">' +
        '<label class="switch small" title="' + (script.enabled ? "停用：只把 .js 改成 .js.off" : "启用") + '">' +
          '<input type="checkbox" data-lx-toggle="' + esc(script.file) + '"' + (script.enabled ? " checked" : "") + "><span></span></label>" +
        '<span class="lx-note">' + (script.enabled ? "开着" : "停用中") +
          (script.note ? " · " + esc(script.note) : "") + "</span>" +
        '<button class="btn tiny danger" data-lx-remove="' + esc(script.file) + '" title="只是移到 lx\\removed，不删文件">移除</button>' +
      "</div>" +
      "</div>";
  }

  /**
   * The 音源脚本 card inside the 音乐 section: head (title + one line + 「?」展开的细节),
   * one summary line (enabled count + folder), one toolbar, then the list.
   */
  function lyricSourceBlock() {
    var lx = S.lx || { scripts: [] };
    var scripts = lx.scripts || [];
    var enabled = scripts.filter(function (item) { return item.enabled; }).length;
    var folder = lx.folder || "";

    return '<div class="block" id="lxBlock">' +
      '<div class="block-head">' +
        '<b>音源脚本</b>' +
        '' +
        moreHtml("加进来、停用、移除，边车都会重启重载；停用只是把 .js 改成 .js.off，" +
          "移除是把它挪进 lx\\removed，都不会删你的文件（有的脚本里带着卡密）。") +
      "</div>" +
      '<div class="lx-sum">' +
        '<span class="lx-sum-count"><b>' + enabled + "</b> 个启用 / " + scripts.length + " 个已装</span>" +
        '<span class="lx-sum-sep">·</span>' +
        '<span class="lx-sum-folder mono" data-lx-folder title="' + esc(folder) + '">' +
          esc(folder ? midEllipsis(folder, 42) : "（还不知道文件夹在哪儿）") + "</span>" +
        (lxNote ? '<span class="lx-sum-core">' + esc(lxNote) + "</span>" : "") +
      "</div>" +
      '<div class="lx-tools">' +
        '<button class="btn tiny primary" data-lx="add">添加脚本…</button>' +
        '<button class="btn tiny ghost" data-lx="openFolder">打开文件夹</button>' +
        '<button class="btn tiny ghost" data-lx="list">刷新状态</button>' +
      "</div>" +
      (lx.urlImportEnabled !== false
        ? '<div class="lx-url-row">' +
            '<input type="url" id="lxUrlInput" class="lx-url-input" placeholder="粘贴在线音源 .js 链接（https://…）" value="' +
              esc(lxUrlDraft) + '"' + (lx.importingUrl ? " disabled" : "") + ' autocomplete="off">' +
            '<button class="btn tiny primary" data-lx="addUrl"' + (lx.importingUrl ? " disabled" : "") + ">" +
              (lx.importingUrl ? "导入中…" : "在线导入") + "</button>" +
          "</div>"
        : "") +
      '<div class="lx-list">' +
        (scripts.length ? scripts.map(lxRowHtml).join("")
          : '<div class="lx-empty">还没有音源脚本。点「添加脚本…」选一个 .js。</div>') +
      "</div></div>";
  }

  // ---- AI 写动画 -----------------------------------------------------------
  // 让模型照这首歌写一版渲染器。接口、模型名、密钥各存各的：每格离开时发一条命令落盘，
  // 草稿只是为了让状态推送重渲染整页时不打断打字。密钥存下就清空，页面上只留 placeholder。
  var llmDraft = null;
  var llmEpoch = -1;      // 内核报过的 modelEpoch：变了说明它自己换过模型（重试），草稿要跟上

  var LLM_FIELDS = ["provider", "base", "model", "moodModel", "key", "hint"];
  var LLM_COMMANDS = { base: "llmBase", model: "llmModel", moodModel: "llmMoodModel", key: "llmKey", hint: "llmHint" };

  function llmAi() {
    var ai = (S.settings.lyric && S.settings.lyric.ai) || {};
    if (!llmDraft) {
      var provider = ai.provider || {};
      llmDraft = {
        provider: ai.active || provider.id || "",
        base: provider.base || "",
        model: provider.model || "",
        moodModel: provider.moodModel || "",
        key: "",
        hint: ai.hint || ""
      };
    }
    // 内核自己换过模型（聚合中转换模型重试）：模型格跟着换，否则格子里写的和真用的是两个名字。
    if (typeof ai.modelEpoch === "number" && ai.modelEpoch !== llmEpoch) {
      llmEpoch = ai.modelEpoch;
      if (llmDraft) llmDraft.model = (ai.provider && ai.provider.model) || "";
    }
    return ai;
  }

  /** 现在这份配置能不能直接生成：本地接口（keyRequired=false）不需要密钥。 */
  function llmKeyReady(ai) {
    var provider = (ai && ai.provider) || {};
    return !!provider.keySet || provider.keyRequired === false;
  }

  /** 这首歌自己的动画（M19）：库说「当前匹配到的那一条」就是它；只有 AI 写的才有「重写」按钮。 */
  function aiEntryNow() {
    var library = (S.settings.lyric && S.settings.lyric.library) || null;
    var list = (library && library.entries) || [];
    for (var i = 0; i < list.length; i++)
      if (list[i].current) return list[i];
    return null;
  }

  /** 模型格下面那行小字：一共多少个模型（M34 起原生 select 永远列全部，没有「匹配 N / M」）。 */
  function llmModelNote() {
    var ai = llmAi();
    var all = (ai.provider && ai.provider.models) || [];
    return all.length ? "共 " + all.length + " 个模型" : "";
  }

  /** M34：运行时特性检测——WebView2 Chromium 157 支持 base-select；被降级时退系统下拉不报错。
      在每次渲染时读（不是加载时缓存），运行时降级/测试注入 stub 都能立刻生效。 */
  function baseSelectSupported() {
    return !!(window.CSS && CSS.supports && CSS.supports("appearance", "base-select"));
  }

  /** 模型格（M34）：原生 <select> + appearance:base-select（branded-select-styling 指南）。
      不手写 combobox/ARIA——role/键盘/焦点/top-layer/表单集成都是浏览器自带的。
      选项永远来自完整模型列表、与当前值无关（m33 Bug1「选中后只剩 1 条」从结构上不可能再发生）；
      当前值不在列表里时补一条（内核 ModelChoices 本就会合并手打名字，这里是防御）。
      不做文本搜索：当前网关 6 个模型，原生 typeahead 够用（涨到几十个再另立模块）。 */
  function llmModelSelectHtml() {
    var ai = llmAi();
    var all = (ai.provider && ai.provider.models) || [];
    var value = (llmDraft && llmDraft.model) || "";
    var options = all.slice();
    if (value && options.indexOf(value) < 0) options.unshift(value);
    var html = '<label class="llm-field llm-model-field" for="llmModelSelect"><em>模型</em>' +
      '<select id="llmModelSelect" name="llmModel" class="llm-select llm-model-select" data-llm="model">';
    // 触发器只在支持 base-select 时内嵌；不支持的解析器会忽略 button/selectedcontent，
    // 但干脆不放，退化成纯 <select> 系统下拉最干净（指南的优雅退化路）。
    if (baseSelectSupported()) html += "<button><selectedcontent></selectedcontent></button>";
    if (!options.length) {
      html += '<option value="" selected>（先刷新模型列表）</option>';
    } else {
      if (!value) html += '<option value="" selected disabled>（选择模型）</option>';
      for (var i = 0; i < options.length; i++) {
        html += '<option value="' + esc(options[i]) + '"' +
          (options[i] === value ? " selected" : "") + ">" + esc(options[i]) + "</option>";
      }
    }
    return html + "</select></label>";
  }

  function llmMoodModelSelectHtml() {
    var ai = llmAi();
    var all = (ai.provider && ai.provider.models) || [];
    var value = (llmDraft && llmDraft.moodModel) || "";
    var options = all.slice();
    if (value && options.indexOf(value) < 0) options.unshift(value);
    var html = '<label class="llm-field llm-model-field" for="llmMoodModelSelect">' +
      '<em>情绪模型</em><select id="llmMoodModelSelect" name="llmMoodModel" class="llm-select llm-model-select" data-llm="moodModel">';
    if (baseSelectSupported()) html += "<button><selectedcontent></selectedcontent></button>";
    html += '<option value=""' + (!value ? " selected" : "") + ">跟随主模型</option>";
    for (var i = 0; i < options.length; i++) {
      html += '<option value="' + esc(options[i]) + '"' +
        (options[i] === value ? " selected" : "") + ">" + esc(options[i]) + "</option>";
    }
    return html + "</select></label>";
  }

  function llmCostEstimateHtml(ai) {
    var est = ai && ai.estimate;
    if (!est) return "";
    var notes = [];
    if (est.hasCachedMood) notes.push("Pass 1 画像已缓存");
    else if (est.pass1Tiered) notes.push("Pass 1 轻量档：" + est.moodModel);
    if (est.compactSavedTokens > 0) notes.push("精简参考省 ~" + est.compactSavedTokens + " tokens");
    var last = ai.lastUsage;
    var lastText = "";
    if (last && (last.total_tokens || last.prompt_tokens || last.completion_tokens)) {
      var tot = last.total_tokens || ((last.prompt_tokens || 0) + (last.completion_tokens || 0));
      lastText = " · 上次实耗 " + tot + " tokens";
    }
    return '<span class="llm-cost-note" id="llmCostEstimate">' +
      "单次 AI 预估：~" + (est.totalIn || 0) + " 输入 + ~" + (est.totalOutTypical || 0) + " 输出 tokens" +
      (notes.length ? "（" + esc(notes.join(" · ")) + "）" : "") +
      " · 情绪模板：0 token" + esc(lastText) + "</span>";
  }

  function llmFieldHtml(field, label, placeholder, type) {
    var value = llmDraft[field] || "";
    return '<label class="llm-field"><em>' + label + "</em>" +
      '<input type="' + (type || "text") + '" data-llm="' + field + '"' +
        ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"' +
        ' spellcheck="false" autocomplete="off"></label>';
  }

  function llmProviderHtml(ai) {
    var rows = ai.providers || [];
    var active = (llmDraft && llmDraft.provider) || ai.active || "";
    return '<select class="llm-select" data-llm="provider">' + rows.map(function (row) {
      return '<option value="' + esc(row.id) + '"' + (row.id === active ? " selected" : "") + ">" +
        esc(row.name || row.id) + (row.note ? " · " + esc(row.note) : "") +
        (row.keySet ? "（有密钥）" : "") + "</option>";
    }).join("") + "</select>";
  }

  /** 这首歌现在用的那份动画是谁写的（M19 / §13.10）：保留历史版本，再生成产出编号新版。 */
  function ownAnimationHtml(busy) {
    var own = aiEntryNow();
    if (!own) return "";
    var by = own.source === "ai" ? "AI 写的" : (own.source === "import" ? "导入的" : "自己的文件");
    var text = "这首歌现在用的是 <b>" + esc(own.file) + "</b>（" + by +
      (own.model && own.source === "ai" ? " · " + esc(own.model) : "") + "）" +
      (own.missing ? " —— 文件不在了，重新生成一份就回来" : "");
    text = '<span class="llm-own-text">' + text + "</span>";
    if (own.source !== "ai") return '<span class="llm-note llm-own" id="llmOwn">' + text + "</span>";
    var keep = !S.settings.lyric || !S.settings.lyric.ai || S.settings.lyric.ai.keepVersions !== false;
    var btnTitle = keep
      ? "照这首歌的歌词再生成一版（保留旧版在动画库，自动编号并切过去）"
      : "让模型照这首歌的歌词重写这一份（写回同一个文件，不另起一份）";
    return '<span class="llm-note llm-own" id="llmOwn">' + text +
      '<button class="btn ghost tiny" data-regenerate="' + esc(own.id) + '"' + (busy ? " disabled" : "") +
        ' title="' + esc(btnTitle) + '">' + (keep ? "生成新版" : "重写这一份") + "</button></span>";
  }

  /** 设置页「歌词阴影」那一行：开关 + 强度滑块（写 ini lyric_shadow / lyric_shadow_strength）。 */
  function lyricShadowRow() {
    var on = S.settings.lyricShadow !== false;
    var strength = Number(S.settings.lyricShadowStrength);
    if (!isFinite(strength)) strength = 70;
    return '<div class="row"><div class="info"><b>歌词阴影</b></div>' +
      '<div class="ctl shd">' +
        '<input type="range" id="setShadowStrength" min="0" max="100" step="5" value="' + strength + '"' +
          (on ? "" : " disabled") + ' title="阴影强度">' +
        '<span class="shd-v" id="setShadowValue">' + strength + '</span>' +
        switchHtml("setShadowOn", on) +
      "</div></div>";
  }

  /** 设置页「默认歌词源」那一行（auto/lrc/qs，写 ini lyric_source）。 */
  function lyricSourceRow() {
    var mode = ((S.settings && S.settings.lyricSource) || "auto");
    var opt = function (value, label) {
      return '<option value="' + value + '"' + (mode === value ? " selected" : "") + ">" + label + "</option>";
    };
    return '<div class="row"><div class="info"><b>默认歌词源</b></div>' +
      '<div class="ctl"><select id="setLyricSource">' +
        opt("auto", "自动") + opt("lrc", "只平台") + opt("qs", "总是试汽水") +
      "</select></div></div>";
  }

  function lyricAiBlock() {
    var ai = llmAi();
    var provider = ai.provider || {};
    var keySet = !!provider.keySet;
    var keyRequired = provider.keyRequired !== false;
    var magpie = provider.id === "magpie";
    // 自建中转没有统一地址（Magpie 就是这种）：留空，格子里给个样子照着填。
    // M31：示例端口改成本机实测的 3425（原来写 8080，照抄即连不上），并注明以实际端口为准。
    var baseHint = magpie ? "http://127.0.0.1:3425/v1（示例，以你网关实际端口为准）" : "https://api.deepseek.com/v1";
    var keyHint = keySet
      ? ("已保存 " + (provider.keyMasked || "") + "，留空不改")
      : (magpie ? "Magpie 的 token（网关免 key 时可留空）"
        : (keyRequired ? "sk-…（DPAPI 加密存在 data\\llm-keys.dat）" : "本地接口可以留空"));

    return '<div class="row"><div class="info"><b>AI 写动画</b></div>' +
      '<div class="llm-provider">' +
        '<label class="llm-field"><em>服务商</em>' + llmProviderHtml(ai) + "</label>" +
        '<button class="btn ghost tiny" data-cmd="llmModels">刷新模型列表</button>' +
        '<button class="btn ghost tiny" data-cmd="llmTest">测试连接</button>' +
      "</div>" +
      '<div class="llm-fields">' +
        llmModelSelectHtml() +
        llmMoodModelSelectHtml() +
        llmFieldHtml("base", "接口", baseHint) +
        '<div class="llm-key-row">' +
          llmFieldHtml("key", "密钥", keyHint, "password") +
          (keySet ? '<button class="btn ghost tiny" data-cmd="llmKeyClear" title="从密钥库里删掉这份密钥">清除</button>' : "") +
        "</div>" +
        llmFieldHtml("hint", "额外要求", "例：满屏大字 + 霓虹扫光，安静的段落静止") +
      "</div>" +
      '<span class="llm-model-note" id="llmModelNote">' + esc(llmModelNote()) + "</span>" +
      llmCostEstimateHtml(ai) +
      ownAnimationHtml(ai.busy) +
      (ai.status ? '<span class="warn-line">' + esc(ai.status) + "</span>" : "") +
      (ai.note ? '<span class="llm-note">' + esc(ai.note) + "</span>" : "") +
      (ai.keyReentry ? '<span class="warn-line">密钥解不开了（换了 Windows 账户或机器）：重新填一次就好</span>' : "") +
      // m33：ini→密钥库迁移因写失败而暂停时，内核把原因推过来——ini 里的密钥还在，别静默。
      (ai.migrationError ? '<span class="warn-line">' + esc(ai.migrationError) + "</span>" : "") +
      "</div>" +
      '<div class="ctl col">' +
        (ai.moodTemplateEnabled !== false
          ? '<button class="btn primary" data-cmd="lyricMoodTemplate"' + (ai.busy ? " disabled" : "") +
              ' title="用本地情绪画像与参数化模板直接生成，不消耗大模型 token">情绪模板生成（0 Token）</button>'
          : "") +
        '<button class="btn ' + (ai.moodTemplateEnabled !== false ? "ghost" : "primary") + '" data-cmd="lyricAi"' + (ai.busy ? " disabled" : "") + ">" +
          (ai.busy ? "正在生成…" : "生成并应用") + "</button>" +
      "</div></div>";
  }

  /** 输入时只动草稿：状态推送会把整页重渲染，靠草稿把用户刚打的值还原回去。
      模型格是原生 select（M34）：选中即 input+change，change 走 onLlmCommit 落盘，
      选项列表与当前值无关，不需要也不该在 input 时重画（重画会打断展开的 picker）。 */
  function onLlmInput(event) {
    var field = event.target.dataset.llm;
    if (llmDraft && LLM_FIELDS.indexOf(field) >= 0) llmDraft[field] = event.target.value;
  }

  /** 离开一格：把这一格发给内核落盘（空着表示"不改"；密钥存下之后不再留在页面上）。 */
  function onLlmCommit(event) {
    var field = event.target.dataset.llm;
    var cmd = LLM_COMMANDS[field];
    if (!cmd) return;
    var value = (event.target.value || "").trim();
    if (field === "key" && value.length === 0) return;
    var message = { cmd: cmd };
    message[field] = value;
    send(message);
    log("ui: " + cmd + (field === "key" ? " (given)" : " " + value));
    if (field === "key") {
      llmDraft.key = "";
      event.target.value = "";     // placeholder 里已经写着「已保存」
    }
  }

  /** 换服务商：接口和模型由内核推回来的那一份算，草稿作废。 */
  function onLlmProvider(event) {
    var id = event.target.value;
    llmDraft = null;
    send({ cmd: "llmProvider", provider: id });
    log("ui: llmProvider " + id);
  }

  /** 说明太长的部分收进一个「?」，点开才看得到。 */
  function moreHtml(text) {
    return '<details class="more"><summary title="更多说明">?</summary><p>' + text + "</p></details>";
  }

  /** 分区头：一行标题 + 一句说明 + 想深究才点开的「?」。 */
  function sectionHead(title, sub, more) {
    return '<div class="section-head"><h3>' + title + "</h3>" +
      (sub ? '<span class="section-sub">' + sub + "</span>" : "") +
      (more ? moreHtml(more) : "") +
      "</div>";
  }

  function readLlmPayload() {
    var src = llmDraft || {};
    var out = {
      provider: src.provider || "",
      base: src.base || "",
      model: src.model || "",
      moodModel: src.moodModel || "",
      key: src.key || "",
      hint: src.hint || ""
    };
    var nodes = document.querySelectorAll("[data-llm]");
    for (var i = 0; i < nodes.length; i++) {
      var field = nodes[i].dataset.llm;
      if (LLM_FIELDS.indexOf(field) >= 0) out[field] = nodes[i].value || "";
    }
    return out;
  }

  function bindLlmControls() {
    var aiNodes = document.querySelectorAll("[data-llm]");
    for (var a = 0; a < aiNodes.length; a++) {
      if (aiNodes[a].dataset.llm === "provider") {
        aiNodes[a].addEventListener("change", onLlmProvider);
        continue;
      }
      aiNodes[a].addEventListener("input", onLlmInput);
      aiNodes[a].addEventListener("change", onLlmCommit);
    }
  }

  function desktopSectionHtml(opts) {
    var s = S.settings;
    var snaps = Array.isArray(s.iconSnapshots) ? s.iconSnapshots : [];
    if (snaps.length && (!iconSnapSelected || !snaps.some(function (one) { return one.id === iconSnapSelected; }))) {
      iconSnapSelected = snaps[0].id;
    }
    if (!snaps.length) iconSnapSelected = "";
    var hotkeyVal = desktopHotkeyDraft !== null ? desktopHotkeyDraft : (s.desktopIconsHotkey || "off");
    var optSel = function (cur, val, label) {
      return '<option value="' + val + '"' + (cur === val ? " selected" : "") + ">" + label + "</option>";
    };
    var extraHead = opts && opts.fromSettings
      ? '<button class="btn ghost tiny" data-view="desktop">独立桌面页 ›</button>' : "";

    return '<div class="section">' +
      '<div class="section-head"><h3>桌面与任务栏</h3>' + extraHead + "</div>" +
      '<div class="row"><div class="info"><b>' +
        (S.status.attached ? "已经贴在图标下面" : "还没有挂上桌面") + "</b><span>" +
        (S.status.attached
          ? (S.status.surfaces + " 块屏幕正在渲染 · 当前：" + esc(S.status.title || "内置渐变"))
          : esc(S.status.error || "正在重试…")) +
      "</span></div>" +
      '<div class="ctl"><button class="btn" data-cmd="retryAttach">重试挂载</button></div></div>' +
      '<div class="row"><div class="info"><label for="setTaskbarMode"><b>任务栏样式</b><span>非注入方式调整任务栏透明、模糊或亚克力效果；退出即自动还原</span></label></div>' +
      '<div class="ctl"><select id="setTaskbarMode">' +
        optSel(s.taskbarMode || "off", "off", "系统默认") +
        optSel(s.taskbarMode || "off", "clear", "全透明") +
        optSel(s.taskbarMode || "off", "blur", "毛玻璃") +
        optSel(s.taskbarMode || "off", "acrylic", "亚克力") +
      "</select></div></div>" +
      '<div class="row"><div class="info"><label for="setTaskbarDynamic"><b>最大化/开始菜单自动回退</b><span>前台最大化窗口或打开开始菜单时切换回退样式</span></label></div>' +
      '<div class="ctl">' + switchHtml("setTaskbarDynamic", s.taskbarDynamic !== false, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setTaskbarMaxMode"><b>遮挡回退样式</b><span>窗口最大化或开始菜单打开时使用的样式</span></label></div>' +
      '<div class="ctl"><select id="setTaskbarMaxMode">' +
        optSel(s.taskbarMaxMode || "acrylic", "acrylic", "亚克力磨砂") +
        optSel(s.taskbarMaxMode || "acrylic", "default", "还原系统默认") +
        optSel(s.taskbarMaxMode || "acrylic", "keep", "保持当前透明") +
      "</select></div></div>" +
      '<div class="row"><div class="info"><label for="setTaskbarTint"><b>随色微染</b><span>按歌曲情绪色或壁纸主色轻微染色（需开启非默认任务栏样式）</span></label></div>' +
      '<div class="ctl"><select id="setTaskbarTint">' +
        optSel(s.taskbarTint || "off", "off", "不染色") +
        optSel(s.taskbarTint || "off", "mood", "跟随歌曲情绪") +
        optSel(s.taskbarTint || "off", "wallpaper", "跟随壁纸主色") +
      "</select></div></div>" +
      '<div class="row"><div class="info"><b>桌面图标</b><span>' +
        (s.desktopIconsAvailable === false
          ? "当前隔离会话未挂 Explorer 桌面图标"
          : (s.desktopIconsVisible === false ? "当前已隐藏，双击桌面空白或点右侧恢复" : "当前正在显示，可一键隐藏图标")) +
      "</span></div>" +
      '<div class="ctl"><button class="btn" id="btnDesktopIconsToggle" data-cmd="desktopIconsToggle">' +
        (s.desktopIconsVisible === false ? "显示桌面图标" : "隐藏桌面图标") + "</button></div></div>" +
      '<div class="row"><div class="info"><label for="setDesktopDblClick"><b>双击桌面空白显隐图标</b><span>双击无图标区域快速切换显隐，不注入 Explorer 进程</span></label></div>' +
      '<div class="ctl">' + switchHtml("setDesktopDblClick", !!s.desktopDblClick, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setDesktopIconsHotkey"><b>全局图标显隐快捷键</b><span>例：Ctrl+Alt+H；留空或 off 表示关闭</span></label></div>' +
      '<div class="ctl"><span class="llm-field" style="width:148px"><input type="text" id="setDesktopIconsHotkey" value="' +
        esc(hotkeyVal) + '" placeholder="off 或 Ctrl+Alt+H" autocomplete="off"></span></div></div>' +
      '<div class="row"><div class="info"><label for="setIconAutoRestore"><b>屏幕变化自动恢复布局</b><span>分辨率或显示器拓扑变化时按最后匹配的快照归位</span></label></div>' +
      '<div class="ctl">' + switchHtml("setIconAutoRestore", !!s.iconLayoutAutoRestore, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="iconSnapshotName"><b>保存图标布局快照</b><span>记录当前各屏幕图标坐标，存进 data\\icon-layouts.json</span></label></div>' +
      '<div class="ctl"><span class="llm-field" style="width:136px"><input type="text" id="iconSnapshotName" value="' +
        esc(iconSnapName) + '" placeholder="快照名称（可空）" autocomplete="off"></span>' +
        '<button class="btn" id="btnIconSnapSave" data-cmd="iconSnapshotSave">保存当前快照</button></div></div>' +
      '<div class="row"><div class="info"><label for="iconSnapshotSelect"><b>已存布局快照</b><span>恢复前需在桌面右键「查看」取消勾选「自动排列图标」</span></label>' +
        '<div class="llm-provider"><select id="iconSnapshotSelect" class="llm-select"' + (snaps.length ? "" : " disabled") + ">" +
          (snaps.length
            ? snaps.map(function (snap) {
                var label = (snap.name || snap.id) + " (" + snap.count + " 个" + (snap.matchesCurrent ? " · 当前拓扑" : "") + ")";
                return '<option value="' + esc(snap.id) + '"' + (snap.id === iconSnapSelected ? " selected" : "") + ">" + esc(label) + "</option>";
              }).join("")
            : '<option value="">（还没有快照）</option>') +
        "</select></div></div>" +
      '<div class="ctl"><button class="btn" id="btnIconSnapRestore" data-cmd="iconSnapshotRestore"' + (snaps.length ? "" : " disabled") +
        '>恢复选中快照</button><button class="btn danger" id="btnIconSnapDelete" data-cmd="iconSnapshotDelete"' + (snaps.length ? "" : " disabled") +
        ">删除选中快照</button></div></div>" +
      "</div>";
  }

  function bindDesktopControls() {
    var tbMode = $("setTaskbarMode");
    if (tbMode) tbMode.onchange = function () { send({ cmd: "setting", key: "taskbarMode", value: tbMode.value }); };
    var tbDyn = $("setTaskbarDynamic");
    if (tbDyn) tbDyn.onchange = function () { send({ cmd: "setting", key: "taskbarDynamic", value: tbDyn.checked }); };
    var tbMax = $("setTaskbarMaxMode");
    if (tbMax) tbMax.onchange = function () { send({ cmd: "setting", key: "taskbarMaxMode", value: tbMax.value }); };
    var tbTint = $("setTaskbarTint");
    if (tbTint) tbTint.onchange = function () { send({ cmd: "setting", key: "taskbarTint", value: tbTint.value }); };
    var dblClick = $("setDesktopDblClick");
    if (dblClick) dblClick.onchange = function () { send({ cmd: "setting", key: "desktopDblClick", value: dblClick.checked }); };
    var hkInput = $("setDesktopIconsHotkey");
    if (hkInput) {
      hkInput.oninput = function () { desktopHotkeyDraft = hkInput.value; };
      hkInput.onchange = function () {
        desktopHotkeyDraft = null;
        send({ cmd: "setting", key: "desktopIconsHotkey", value: hkInput.value });
      };
    }
    var autoRestore = $("setIconAutoRestore");
    if (autoRestore) autoRestore.onchange = function () { send({ cmd: "setting", key: "iconLayoutAutoRestore", value: autoRestore.checked }); };
    var snapNameInput = $("iconSnapshotName");
    if (snapNameInput) snapNameInput.oninput = function () { iconSnapName = snapNameInput.value; };
    var snapSelect = $("iconSnapshotSelect");
    if (snapSelect) snapSelect.onchange = function () { iconSnapSelected = snapSelect.value; };
  }

  function renderDesktop() {
    var s = S.settings || {};
    var focused = document.activeElement;
    var focusId = focused && (focused.id === "setDesktopIconsHotkey" || focused.id === "iconSnapshotName" || focused.id === "lxUrlInput")
      ? focused.id : null;
    var caret = 0;
    if (focusId) { try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; } }

    var curMode = s.taskbarMode || "off";
    var modes = [
      ["off", "系统默认", "不改动 Windows 任务栏外观"],
      ["clear", "全透明", "轻量通透，完整露出壁纸细节"],
      ["blur", "毛玻璃", "柔和实时虚化，兼顾底部对比度"],
      ["acrylic", "亚克力", "细腻噪点磨砂，层次感更强"]
    ];

    var html = '<div class="desk-hero">' +
      '<div class="desk-hero-main">' +
        '<b>' + (S.status.attached ? "已贴合到桌面图标层下" : "桌面图层未挂载") + "</b>" +
        '<span>' + (S.status.attached
          ? ((S.status.surfaces || 0) + " 块屏幕渲染中 · 当前：" + esc(S.status.title || "内置渐变"))
          : esc(S.status.error || "请点右侧「重试挂载」重新贴合桌面")) + "</span>" +
      "</div>" +
      '<div class="desk-hero-ops">' +
        '<button class="btn" data-cmd="retryAttach">重试挂载</button>' +
        '<button class="btn ghost" data-view="library">去挑壁纸 ›</button>' +
      "</div>" +
    "</div>";

    html += '<div class="desk-mode-grid">' +
      modes.map(function (m) {
        return '<button class="desk-mode-card' + (curMode === m[0] ? " active" : "") + '" data-desk-mode="' + m[0] + '">' +
          "<b>" + m[1] + "</b><span>" + m[2] + "</span></button>";
      }).join("") +
    "</div>";

    html += desktopSectionHtml({ fromSettings: false });
    $("content").innerHTML = html;
    bindDesktopControls();

    if (focusId) {
      var againById = $(focusId);
      if (againById && document.activeElement !== againById) {
        againById.focus();
        try { againById.setSelectionRange(caret, caret); } catch (error) { }
      }
    }
  }

  var AI_PROMPT_PRESETS = [
    ["赛博霓虹扫光", "赛博霓虹扫光，高潮段能量脉冲，副歌大字发光，安静段落克制悬浮"],
    ["电影胶片字幕", "电影宽屏质感，底部克制字距与柔和淡入，低饱和暖光"],
    ["脉冲律动舞台", "紧贴节拍与频谱低音律动，高能段有光束切屏，间奏平滑过渡"],
    ["极简呼吸留白", "极简无衬线大字，呼吸感柔和缩放，大量留白不抢壁纸"],
    ["粒子星尘漂浮", "背景轻盈星尘粒子随节奏流动，逐字高亮如微光点亮"]
  ];

  function renderAiWorkbench() {
    var ai = llmAi();
    var lyric = (S.settings && S.settings.lyric) || {};
    var focused = document.activeElement;
    var focusField = focused && focused.dataset ? focused.dataset.llm : null;
    var caret = 0;
    if (focusField) { try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; } }

    var track = S.music && S.music.track;
    var entry = accentEntry();
    var mood = entry && entry.mood;
    var palette = mood && Array.isArray(mood.palette) ? mood.palette : [];
    var ready = llmKeyReady(ai);

    var swatches = palette.slice(0, 3).map(function (c) {
      return '<i class="ms-swatch" style="background:' + esc(c) + '"></i>';
    }).join("");

    var html = '<div class="ai-hero">' +
      '<div class="ai-hero-main">' +
        '<div class="ai-hero-badges">' +
          '<span class="tagf ' + (ready ? "on" : "") + '">' + (ready ? "模型配置就绪" : "待填接口密钥") + "</span>" +
          (mood && mood.label ? '<span class="tagf">' + swatches + " " + esc(mood.label) + "</span>" : "") +
        "</div>" +
        "<b>" + esc(track ? (track.name + (track.singer ? " · " + track.singer : "")) : "未选当前歌曲") + "</b>" +
        "<span>" + esc(track
          ? (ai.busy ? "模型正在根据歌曲节奏与情绪编写渲染脚本…" : "点击右侧生成并立即应用到桌面歌词层，自动入库并分析情绪色")
          : "先到「音乐」页播放一首歌，就能针对它的歌词和情绪生成专属动画") + "</span>" +
      "</div>" +
      '<div class="ai-hero-ops">' +
        (ai.moodTemplateEnabled !== false
          ? '<button class="btn primary" data-cmd="lyricMoodTemplate"' + (ai.busy ? " disabled" : "") +
              ' title="用本地情绪画像与参数化模板直接生成，0 token">情绪模板生成（0 Token）</button>'
          : "") +
        '<button class="btn ' + (ai.moodTemplateEnabled !== false ? "ghost" : "primary") + '" data-cmd="lyricAi"' + (ai.busy ? " disabled" : "") + ">" +
          (ai.busy ? "正在生成…" : "AI 定制生成") + "</button>" +
        '<button class="btn ghost" data-view="lyrics">打开动画库 ›</button>' +
        '<button class="btn ghost" data-cmd="lyricTemplate"' + (lyric.template ? "" : " disabled") + ">用模板做一份</button>" +
        '<button class="btn ghost" data-cmd="lyricPick">导入本地脚本…</button>' +
      "</div>" +
    "</div>";

    html += '<div class="ai-presets">' +
      '<span class="ai-presets-label">快速填词风</span>' +
      AI_PROMPT_PRESETS.map(function (p) {
        return '<button class="ai-preset" data-ai-preset="' + esc(p[1]) + '">' + esc(p[0]) + "</button>";
      }).join("") +
    "</div>";

    html += '<div class="section">' +
      sectionHead("模型与提示词配置", "支持网关聚合与自定义提示词，密钥走 Windows DPAPI 本机加密") +
      lyricAiBlock() +
    "</div>";

    var entries = lyricEntries().filter(function (e) { return e.source === "ai"; });
    if (!entries.length) entries = lyricEntries();
    html += '<div class="section">' +
      sectionHead("AI 生成与库内作品", entries.length ? "点任意卡片跳转到「音乐 → 歌词动画库」查看色板与绑定" : "还没有入库的动画") +
      (entries.length
        ? '<div class="ai-gallery">' + entries.slice(0, 6).map(function (e) {
            var ep = e.mood && Array.isArray(e.mood.palette) ? e.mood.palette : [];
            var dots = ep.slice(0, 3).map(function (c) {
              return '<i class="lyb-dot" style="background:' + esc(c) + '"></i>';
            }).join("");
            return '<button class="ai-work-card" data-ai-open-lyric="' + esc(e.id) + '">' +
              '<div class="ai-work-top"><span class="lyb-dots">' + dots + '</span><span class="ai-work-src">' + esc(lyricSourceLabel(e)) + "</span></div>" +
              "<b>" + esc(e.file) + "</b>" +
              "<span>" + esc(e.songTitle ? e.songTitle + (e.songArtist ? " - " + e.songArtist : "") : (e.model || "自定义")) + "</span>" +
            "</button>";
          }).join("") + "</div>"
        : '<div class="empty-state"><b>还没有作品</b>播一首歌后点上方「生成并应用」，成品会自动收藏在这里。</div>') +
    "</div>";

    $("content").innerHTML = html;
    bindLlmControls();

    if (focusField) {
      var again = document.querySelector('[data-llm="' + focusField + '"]');
      if (again && document.activeElement !== again) {
        again.focus();
        try { again.setSelectionRange(caret, caret); } catch (error) { }
      }
    }
  }

  function renderSettings() {
    var s = S.settings;
    var lyric = s.lyric || { custom: false, template: false, commandLine: null, builtIn: "", folder: "" };
    // 这一页现在有输入框了，而状态推送会重渲染整页：先记住焦点和光标，插完 HTML 再放回去。
    var focused = document.activeElement;
    var focusField = focused && focused.dataset ? focused.dataset.llm : null;
    var focusId = focused && (focused.id === "setDesktopIconsHotkey" || focused.id === "iconSnapshotName" || focused.id === "lxUrlInput")
      ? focused.id : null;
    var caret = 0;
    if (focusField || focusId) { try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; } }
    var html = "";

    html += '<div class="section">' + sectionHead("渲染") +
      '<div class="row"><div class="info"><b>帧率上限</b></div>' +
      '<div class="ctl"><select id="setFps">' +
        [24, 30, 60].map(function (fps) {
          return '<option value="' + fps + '"' + (s.fps === fps ? " selected" : "") + ">" + fps + " 帧</option>";
        }).join("") + "</select></div></div>" +
      "</div>";

    html += '<div class="section">' + sectionHead("什么时候不画") +
      '<div class="row"><div class="info"><b>全屏程序在跑时暂停</b></div>' +
      '<div class="ctl">' + switchHtml("setFullscreen", s.pauseFullscreen) + "</div></div>" +
      '<div class="row"><div class="info"><b>窗口最大化时暂停</b></div>' +
      '<div class="ctl">' + switchHtml("setMaximized", s.pauseMaximized) + "</div></div>" +
      "</div>";

    html += '<div class="section">' + sectionHead("壁纸库") +
      '<div class="row"><div class="info"><b>添加文件夹</b></div>' +
      '<div class="ctl"><button class="btn" data-cmd="addFolder">选择文件夹…</button></div></div>' +
      '<div class="row"><div class="info"><b>重新扫描</b></div>' +
      '<div class="ctl"><button class="btn" data-cmd="rescan">重新扫描</button></div></div>' +
      '<div class="row"><div class="info"><b>正在扫描的位置</b><div class="folder-list">' +
        (S.folders.length ? S.folders.map(function (folder) {
          return '<div><em>' + esc(folder.origin) + "</em><span title=\"" + esc(folder.path) + "\">" + esc(folder.path) + "</span></div>";
        }).join("") : "<div>（没有可用的壁纸文件夹）</div>") +
      "</div></div></div>" +
      "</div>";

    html += '<div class="section">' + sectionHead("音乐") +
      '<div class="row"><div class="info"><b>媒体键控制音乐</b>' +
        moreHtml("这几个键是独占的：打开时网易云、Spotify 之类就拿不到它们了，冲突的话关掉这一项。") +
        "</div>" +
      '<div class="ctl">' + switchHtml("setMediaKeys", s.mediaKeys) + "</div></div>" +
      '<div class="row"><div class="info"><b>正在播放</b><span>' +
        (S.music.track ? esc(S.music.track.name + (S.music.track.singer ? " - " + S.music.track.singer : "")) : "还没有在放") +
        " · 队列 " + S.music.queue.length + " 首</span></div>" +
      '<div class="ctl"><button class="btn" data-view="music">去音乐页</button></div></div>' +
      lyricSourceBlock() +
      "</div>";

    html += '<div class="section">' + sectionHead("歌词") +
      lyricSourceRow() +
      lyricShadowRow() +
      '<div class="row"><div class="info"><b>歌词置顶</b>' +
        moreHtml("悬浮在所有窗口之上、背景透明、不跟随壁纸切换。面板在前台时不显示，切到别的窗口才看得到；" +
          "全屏程序或锁屏时自动让路。开着时桌面壁纸层不再画词，关掉立刻交还。") +
        "</div>" +
      '<div class="ctl">' + switchHtml("setLyricTopmost", S.settings.lyricTopmost) + "</div></div>" +
      '<div class="row"><div class="info"><b>歌词渲染器</b>' +
        moreHtml("内置的那份是淡入淡出的标准做法；想换效果就选一个自己的文件。" +
          "换完立刻重建表面重新注入，不用重启壁纸。") +
        (lyric.commandLine ? '<span class="warn-line">这次是命令行 --lyric-layer ' + esc(lyric.commandLine) +
          " 指定的，面板里改了也要等下次启动才生效。</span>" : "") +
        '<div class="folder-list">' +
          '<div><em>当前</em><span title="' + esc(lyric.custom ? lyric.path : lyric.builtIn) + '">' +
            (lyric.custom ? esc(lyric.name || lyric.path) : "内置（lyric-layer.js）") + "</span></div>" +
          (lyric.custom && !lyric.exists ? '<div><em>注意</em></div>' : "") +
        "</div></div>" +
      '<div class="ctl"><select id="setLyricRenderer">' +
        '<option value="builtin"' + (lyric.custom ? "" : " selected") + ">内置</option>" +
        '<option value="custom"' + (lyric.custom ? " selected" : "") + ">自定义文件</option>" +
        "</select></div></div>" +
      '<div class="row"><div class="info"><b>自己的动画</b>' +
        moreHtml("「用模板做一份」把带注释的模板复制到程序自己的 lyric 文件夹并设为当前，改完存盘页面会自己重读。" +
          "不想写代码就按「AI 写一版」——下面那份配置会让模型照这首歌现写一份，写完自动换上。") +
        "</div>" +
      '<div class="ctl">' +
        '<button class="btn" data-cmd="lyricPick">选择文件…</button>' +
        '<button class="btn ghost"' + (lyric.template ? ' data-cmd="lyricTemplate"' : " disabled") + ">用模板做一份</button>" +
        '<button class="btn ghost" data-cmd="lyricAi"' + (llmAi().busy ? " disabled" : "") +
          ' title="用下面那份配置，让大模型照这首歌写一版动画并换上">AI 写一版</button>' +
        '<button class="btn ghost tiny" data-view="ai">AI 工作台 ›</button>' +
        (lyric.folder ? '<button class="btn ghost icon" data-open="' + esc(lyric.folder) + '" title="打开放渲染器的文件夹">' +
          '<svg viewBox="0 0 24 24"><path d="M3 7.5h6l2 2.5h10v9.5H3z"/></svg></button>' : "") +
      "</div></div>" +
      lyricAiBlock() +
      "</div>";

    html += '<div class="section">' + sectionHead("系统") +
      '<div class="row"><div class="info"><b>开机自动启动</b></div>' +
      '<div class="ctl">' + switchHtml("setAutostart", s.autostart) + "</div></div>" +
      '<div class="row"><div class="info"><b>日志</b></div>' +
      '<div class="ctl"><button class="btn" data-cmd="openLog">打开日志</button></div></div>' +
      '<div class="row"><div class="info"><b>退出企鹅壁纸</b></div>' +
      '<div class="ctl"><button class="btn danger" data-cmd="quit">退出</button></div></div>' +
      "</div>";

    html += desktopSectionHtml({ fromSettings: true });

    $("content").innerHTML = html;

    var fps = $("setFps");
    if (fps) fps.onchange = function () { send({ cmd: "setting", key: "fps", value: parseInt(fps.value, 10) }); };
    var fullscreen = $("setFullscreen");
    if (fullscreen) fullscreen.onchange = function () { send({ cmd: "setting", key: "pauseFullscreen", value: fullscreen.checked }); };
    var maximized = $("setMaximized");
    if (maximized) maximized.onchange = function () { send({ cmd: "setting", key: "pauseMaximized", value: maximized.checked }); };
    var shadowRange = $("setShadowStrength");
    var shadowValue = $("setShadowValue");
    if (shadowRange) {
      shadowRange.oninput = function () {
        if (shadowValue) shadowValue.textContent = shadowRange.value;
      };
      shadowRange.onchange = function () {
        send({ cmd: "lyricShadow", on: S.settings.lyricShadow !== false, strength: parseInt(shadowRange.value, 10) });
      };
    }
    var shadowOn = $("setShadowOn");
    if (shadowOn) shadowOn.onchange = function () {
      send({ cmd: "lyricShadow", on: shadowOn.checked, strength: shadowRange ? parseInt(shadowRange.value, 10) : 70 });
    };
    var lyricSrc = $("setLyricSource");
    if (lyricSrc) lyricSrc.onchange = function () { send({ cmd: "lyricSourceDefault", value: lyricSrc.value }); };
    var autostart = $("setAutostart");
    if (autostart) autostart.onchange = function () { send({ cmd: "setting", key: "autostart", value: autostart.checked }); };
    var mediaKeys = $("setMediaKeys");
    if (mediaKeys) mediaKeys.onchange = function () { send({ cmd: "setting", key: "mediaKeys", value: mediaKeys.checked }); };
    var lyricTopmost = $("setLyricTopmost");
    if (lyricTopmost) lyricTopmost.onchange = function () { send({ cmd: "setting", key: "lyricTopmost", value: lyricTopmost.checked }); };
    var lyricRenderer = $("setLyricRenderer");
    if (lyricRenderer) {
      lyricRenderer.onchange = function () {
        if (lyricRenderer.value === "builtin") send({ cmd: "setting", key: "lyricRenderer", value: "builtin" });
        else send({ cmd: "lyricPick" });     // 自定义必须挑一个文件
      };
    }
    bindDesktopControls();
    lxPoll();
    var lxUrlInput = $("lxUrlInput");
    if (lxUrlInput) {
      lxUrlInput.oninput = function () { lxUrlDraft = lxUrlInput.value; };
      lxUrlInput.onkeydown = function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          submitLxUrlImport();
        }
      };
    }
    bindLlmControls();
    if (focusField) {
      var again = document.querySelector('[data-llm="' + focusField + '"]');
      if (again && document.activeElement !== again) {
        again.focus();
        try { again.setSelectionRange(caret, caret); } catch (error) { }
      }
    } else if (focusId) {
      var againById = $(focusId);
      if (againById && document.activeElement !== againById) {
        againById.focus();
        try { againById.setSelectionRange(caret, caret); } catch (error) { }
      }
    }
  }

  // ------------------------------------------------------------------ side panel

  // 内核给的是 file:/// 绝对 URI（非 ASCII 已百分号编码）；万一拿到裸路径，补上编码。
  function urlOf(src) {
    return /^[a-z][a-z0-9+.-]*:/i.test(src) ? src : encodeURI(src);
  }

  // 视频预览失败时给出原因，而不是一块黑（M28）。这里只说面板这一路，桌面那一路由内核
  // 先用网页引擎再试一次，两次都不行就换成原因卡——日志里是 video: failed 那一行。
  function watchVideoPreview(video, item, stage) {
    var note = stage.querySelector(".media-note");
    function bad(text) {
      var box = stage.querySelector(".media");
      if (box) {
        box.innerHTML = item.thumb
          ? '<img src="' + item.thumb + '" alt="">'
          : '<div class="empty" style="' + placeholderStyle(item.title) + '">' +
            esc(item.kindLabel) + " · 预览不了</div>";
      }
      if (note) {
        note.hidden = false;
        note.className = "media-note bad";
        note.textContent = text;
      }
      log("ui: video preview failed for " + item.title + ": " + text);
    }
    video.addEventListener("loadedmetadata", function () {
      var vw = video.videoWidth || 0;
      var vh = video.videoHeight || 0;
      var dur = isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 1000) : 0;
      if (vw > 0 || dur > 0) {
        videoMeta[item.id] = { w: vw, h: vh, durationMs: dur };
        if (!item.w && !item.h && vw > 0 && vh > 0) {
          item.w = vw;
          item.h = vh;
        }
        if (item.id === selectedId) renderSide();
      }
    });
    video.addEventListener("loadeddata", function () {
      if (note) note.hidden = true;
    });
    video.addEventListener("error", function () {
      var code = video.error ? video.error.code : 0;
      var why = code === 1 ? "预览被中止"
        : code === 2 ? "读取文件出错"
          : code === 3 ? "解码失败（编码不支持或文件损坏）"
            : code === 4 ? "这个格式面板打不开" : "未知错误";
      bad("面板预览不了：" + why + "（MEDIA_ERR " + code + "）。桌面会先用网页引擎再试一次，"
        + "两次都不行就显示原因卡，日志里是 video: failed 那一行。");
    });
  }

  function updateStage(item) {
    var stage = $("stage");
    if (!item) { stage.innerHTML = ""; lastStageId = null; return; }
    if (lastStageId === item.id) return;
    lastStageId = item.id;

    var media = '<div class="media">';
    var note = "";
    var tag = "";
    if (item.kind === "video" && item.src) {
      media += '<video src="' + esc(urlOf(item.src)) + '" preload="metadata" muted loop autoplay playsinline></video>';
      // 提示条是 .media 的兄弟：预览出错时整块内容会被换成缩略图，理由得留下来。
      note = '<div class="media-note" hidden>加载中…</div>';
      tag = "视频预览";
    } else if (item.kind === "web" && item.src) {
      media += '<iframe src="' + esc(item.src) + '" style="pointer-events:none"></iframe>';
      tag = "网页预览";
    } else if (item.kind === "image" && item.src) {
      media += '<img src="' + esc(item.src) + '" alt="">';
    } else if (item.thumb) {
      media += '<img src="' + item.thumb + '" alt="">';
    } else {
      media += '<div class="empty" style="' + placeholderStyle(item.title) + '">' +
        esc(item.kindLabel) + " · 暂无预览图</div>";
    }
    media += "</div>";
    stage.innerHTML = media + note + (tag ? '<span class="tag">' + tag + "</span>" : "");

    var preview = stage.querySelector("video");
    if (preview) watchVideoPreview(preview, item, stage);
  }

  var probes = {};      // id -> 内核回来的探测结果（编码/时长/损坏原因）
  var probeAsked = {};  // id -> 已经问过，别每秒重发
  var videoMeta = {};   // id -> 前端 <video> loadedmetadata 读出的分辨率/时长兜底

  function probeOf(item) {
    return item ? probes[item.id] || null : null;
  }

  function durationLabel(ms) {
    var total = Math.round(ms / 1000);
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    if (!minutes) return seconds + " 秒";
    return minutes + ":" + (seconds < 10 ? "0" : "") + seconds;
  }

  function ensureProbe(item) {
    if (!item || item.kind !== "video") return;
    if (probes[item.id] || probeAsked[item.id]) return;
    probeAsked[item.id] = true;
    send({ cmd: "probe", id: item.id });
  }

  function renderSide() {
    var item = selectedItem();
    ensureProbe(item);
    if (!item) {
      $("side").querySelector(".side-empty").hidden = false;
      $("sideBody").hidden = true;
      updateStage(null);
      return;
    }
    $("side").querySelector(".side-empty").hidden = true;
    $("sideBody").hidden = false;

    updateStage(item);

    $("pvTitle").textContent = item.title;

    var chips = [
      '<b>' + esc(item.kindLabel) + "</b>",
      '<b>' + esc(item.origin) + "</b>",
      '<b>' + esc(item.ext) + "</b>"
    ];
    if (item.id === S.current) chips.unshift('<b class="chip-using">正在使用</b>');
    $("pvChips").innerHTML = chips.join("");

    var apply = $("btnApply");
    var badge = $("pvState");
    var applied = item.id === S.current;
    // 已经贴在桌面上的那张不再给一个灰掉的按钮，改成一枚状态徽标。
    if (badge) badge.hidden = !applied;
    if (apply) {
      apply.hidden = applied;
      apply.disabled = applied;
      apply.textContent = "应用到桌面";
      if (!applied) apply.onclick = function () { send({ cmd: "apply", id: item.id }); };
    }
    $("btnOpenFolder").onclick = function () { send({ cmd: "openFolder", path: item.folder }); };

    // 两列对齐：左边键、右边值。值是空的时候不是留一个「—」，而是说清为什么没有。
    function fact(label, value, empty) {
      var missing = !value || value === "—";
      return "<dt>" + esc(label) + "</dt><dd" + (missing ? ' class="dim"' : "") + ">" +
        esc(missing ? (empty || "—") : value) + "</dd>";
    }
    var probe = item.kind === "video" ? probeOf(item) : null;
    var meta = item.kind === "video" ? (videoMeta[item.id] || null) : null;
    var resEmpty = (item.kind === "video" && probe && !probe.known && !probe.damage)
      ? "随预览读取（不影响播放）"
      : "还没读到（视频要等解码器探测完）";
    var rows = [
      fact("类型", item.kindLabel),
      fact("来源", item.origin),
      fact("分辨率", resLabel(item), resEmpty),
      fact("大小", sizeLabel(item.size), "读不到文件大小")
    ];
    if (item.kind === "video") {
      if (probe) {
        rows.push(fact("编码", probe.codecLabel, "解码器没报编码"));
        var durMs = probe.durationMs || (meta && meta.durationMs) || 0;
        if (durMs) rows.push(fact("时长", durationLabel(durMs)));
        if (probe.container) rows.push(fact("容器", probe.container));
      } else {
        rows.push(fact("编码", "读取中…"));
      }
    }
    rows.push('<dt>位置</dt><dd class="loc"><span class="mono" title="' + esc(item.folder) + '">' +
      esc(midEllipsis(item.folder, 40)) + "</span>" +
      '<button class="btn tiny ghost" data-open="' + esc(item.folder) + '" title="在文件夹中显示">在文件夹中显示</button></dd>');
    $("pvFacts").innerHTML = rows.join("");

    renderMediaControls(item);
    renderProperties(item);

    var stageVid = $("stage") ? $("stage").querySelector("video") : null;
    if (stageVid) {
      var targetRate = Number(item.speed) || 1;
      try { stageVid.playbackRate = targetRate; } catch (e) { }
    }

    $("pvHint").textContent = item.kind === "web"
      ? "网页壁纸会整页渲染在图标下面，CSS 动画、Canvas、WebGL 都能跑；系统会转发鼠标位置与三键（键盘、滚轮和触控暂不送入页面）。"
      : item.kind === "video"
        ? "默认静音循环播放，可在上方调节倍速与受控音量（仅主屏出声，播音乐或锁屏/全屏挂起时自动静音）。"
        : "图片会加一层很慢的推拉，桌面不会像死图一样钉住。";
  }

  // ------------------------------------------------------------------ §3.1 倍速与受控音量

  var SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];

  function wallpaperAudioNoteText(item) {
    if (!S.settings || S.settings.wallpaperAudioEnabled === false)
      return "壁纸声音已在配置中关闭（wallpaper_audio_enabled=0）";
    if (!item || !item.audioOn)
      return "保护规则：默认静音 · 仅主屏出声 · 播音乐/锁屏/全屏自动静音";
    var reason = (S.settings && S.settings.wallpaperAudioMuteReason) || "off";
    if (item.id !== S.current)
      return "已为该壁纸开启声音，应用到桌面后仅主屏出声";
    if (reason === "music") return "正在播音乐：壁纸已自动静音（音乐暂停或停止后恢复）";
    if (reason === "suspended") return "桌面已挂起（暂停/锁屏/全屏/遮挡）：壁纸已同步静音";
    if (reason === "active") return "主屏正在出声（仅主屏，播音乐或挂起时自动静音）";
    return "仅主屏出声 · 播音乐或挂起时自动静音";
  }

  function renderMediaControls(item) {
    var box = $("pvMediaCtrl");
    if (!box) return;
    if (!item || (item.kind !== "video" && item.kind !== "web")) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    var audioPolicyOn = !S.settings || S.settings.wallpaperAudioEnabled !== false;
    if (item.kind === "web" && !audioPolicyOn) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    var speed = Number(item.speed) || 1;
    var audioOn = !!item.audioOn;
    var vol = typeof item.volume === "number" ? item.volume : 50;

    var html = '<h3 class="props-title">播放控制</h3>';
    if (item.kind === "video") {
      html += '<div class="media-speed-row"><span class="props-label" id="pvSpeedLabel">倍速</span><div class="speed-pills" role="group" aria-labelledby="pvSpeedLabel">' +
        SPEED_PRESETS.map(function (r) {
          var active = Math.abs(speed - r) < 0.01;
          return '<button type="button" class="speed-pill' + (active ? " active" : "") + '" data-wp-speed="' + r + '" aria-pressed="' + (active ? "true" : "false") + '">' + r + "x</button>";
        }).join("") +
      "</div></div>";
    }
    if (audioPolicyOn) {
      html += '<div class="media-audio-row">' +
        '<span class="props-label" id="pvAudioLabel">壁纸声音</span>' +
        '<div class="ctl">' +
          '<input type="range" id="pvAudioVol" min="0" max="100" step="5" value="' + vol + '"' + (audioOn ? "" : " disabled") +
            ' aria-label="壁纸音量" aria-valuetext="' + vol + '%" aria-describedby="pvAudioNote">' +
          '<span class="shd-v" id="pvAudioVolVal">' + vol + '%</span>' +
          switchHtml("pvAudioOn", audioOn, true, 'aria-labelledby="pvAudioLabel" aria-describedby="pvAudioNote"') +
        "</div>" +
      "</div>" +
      '<p class="media-audio-note" id="pvAudioNote" aria-live="polite">' + esc(wallpaperAudioNoteText(item)) + "</p>";
    }
    box.innerHTML = html;

    box.querySelectorAll("[data-wp-speed]").forEach(function (btn) {
      btn.onclick = function () {
        var nextSpeed = parseFloat(btn.dataset.wpSpeed);
        item.speed = nextSpeed;
        send({ cmd: "setWallpaperPlayback", id: item.id, speed: nextSpeed });
        renderMediaControls(item);
        var stVid = $("stage") ? $("stage").querySelector("video") : null;
        if (stVid) { try { stVid.playbackRate = nextSpeed; } catch (e) { } }
      };
    });

    var sw = $("pvAudioOn");
    if (sw) {
      sw.onchange = function () {
        item.audioOn = sw.checked;
        send({ cmd: "setWallpaperPlayback", id: item.id, audioOn: sw.checked });
        renderMediaControls(item);
      };
    }
    var slider = $("pvAudioVol");
    var valEl = $("pvAudioVolVal");
    if (slider) {
      slider.oninput = function () {
        var v = parseInt(slider.value, 10);
        if (valEl) valEl.textContent = v + "%";
        slider.setAttribute("aria-valuetext", v + "%");
      };
      slider.onchange = function () {
        var v = parseInt(slider.value, 10);
        item.volume = v;
        send({ cmd: "setWallpaperPlayback", id: item.id, volume: v });
      };
    }
  }

  // ------------------------------------------------------------------ properties
  // wallpaper.json 里声明的旋钮：拖一下就发出去，页面立即变，值被内核写进 ini。

  var propTimer = null;

  function propsOf(item) {
    return S.properties && (!S.properties.id || S.properties.id === item.id) ? S.properties : null;
  }

  function renderProperties(item) {
    var box = $("pvProps");
    var set = propsOf(item);
    var items = (set && set.items) || [];
    if (!items.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    box.innerHTML = '<h3 class="props-title">参数</h3>' + items.map(function (property) {
      var value = (set.values || {})[property.key];
      if (typeof value === "undefined") value = property.default;
      var label = '<span class="props-label">' + esc(property.label) + "</span>";
      if (property.type === "toggle") {
        return '<label class="props-row">' + label +
          '<input type="checkbox" data-prop="' + esc(property.key) + '"' + (value ? " checked" : "") + "></label>";
      }
      if (property.type === "select") {
        return '<label class="props-row">' + label + '<select data-prop="' + esc(property.key) + '">' +
          (property.options || []).map(function (option) {
            return '<option value="' + esc(option) + '"' + (String(option) === String(value) ? " selected" : "") + ">" +
              esc(option) + "</option>";
          }).join("") + "</select></label>";
      }
      if (property.type === "slider") {
        return '<label class="props-row">' + label +
          '<input type="range" data-prop="' + esc(property.key) + '" min="' + property.min + '" max="' + property.max +
          '" step="' + property.step + '" value="' + value + '">' +
          '<b class="props-value" data-prop-value="' + esc(property.key) + '">' + value + "</b></label>";
      }
      return '<label class="props-row">' + label +
        '<input type="text" data-prop="' + esc(property.key) + '" value="' + esc(value) + '"></label>';
    }).join("");

    box.querySelectorAll("[data-prop]").forEach(function (input) {
      var key = input.dataset.prop;
      var property = null;
      for (var i = 0; i < items.length; i++) if (items[i].key === key) property = items[i];
      if (!property) return;

      var commit = function () {
        var value;
        if (property.type === "toggle") value = input.checked;
        else if (property.type === "slider") value = parseFloat(input.value);
        else value = input.value;
        S.properties.values[key] = value;
        var shown = box.querySelector('[data-prop-value="' + key + '"]');
        if (shown) shown.textContent = value;
        log("ui: property " + key + " = " + value);
        send({ cmd: "setProperty", key: key, value: value });
      };

      // 拖动时别每帧都发，停下来再发一次（页面本来就跟手）。
      var debounced = function () {
        clearTimeout(propTimer);
        propTimer = setTimeout(commit, 90);
      };
      input.oninput = property.type === "slider" || property.type === "text" ? debounced : commit;
      input.onchange = property.type === "toggle" || property.type === "select" || property.type === "text" ? commit : null;
    });
  }

  /** 值被内核接受（或别的入口改的）：只更新数字与滑块，不重画整页。 */
  function applyPropertyState(message) {
    if (!S.properties || typeof message.values !== "object" || !message.values) return;
    S.properties.values = message.values;
    if (view !== "library") return;
    var key = message.key;
    var input = document.querySelector('[data-prop="' + key + '"]');
    if (input && document.activeElement !== input) {
      if (input.type === "checkbox") input.checked = !!message.values[key];
      else input.value = message.values[key];
    }
    var shown = document.querySelector('[data-prop-value="' + key + '"]');
    if (shown) shown.textContent = message.values[key];
  }

  // ------------------------------------------------------------------ music view

  var musicQuery = "";
  var musicResults = [];
  var musicSearching = false;
  var musicNote = "";
  var musicDragging = false;
  // M25 §5.1：tick 只给基准，帧率交给 rAF 插值（和桌面歌词层同一套算法）。
  var tickBase = { pos: 0, at: 0, playing: false, seen: false };
  var seekHold = null;         // seek 后在途的旧位置 tick 不许重定基准（§5.4 不回跳）
  var rafId = 0;               // 播放条 rAF 循环；0 = 没在跑（离开视图/隐藏时自停）
  var barWidth = 0;            // 条宽在 render/resize 时缓存，rAF 每帧不 gBCR
  var lastTimeBucket = -1;     // 时间文字 ≤10 Hz：floor(pos/100) 变了才写
  var volumeTimer = null;
  var musicSource = "wy";      // which platform the next search asks
  var musicPlatforms = [];     // [{source,label}] as the sidecar lists them; empty until it answers
  var platformsAsked = false;
  var musicDiscoverTab = "charts"; // "charts" | "playlists" | "import"
  var musicListTab = "";           // "" (auto) | "results" | "queue" | "favs"

  // 歌单 / 我的喜欢（都存在边车的 sqlite 里，页面只管显示）
  var playlistUrl = "";        // 链接输入框的草稿：状态推送会重渲染整页，值得留在这儿
  var playlistNote = "";       // 「正在解析…」/ 失败原因
  var playlistBusy = false;
  var openPlaylist = null;     // 现在摊开在左栏的歌单 {id,name,tracks,count}
  var savedPlaylists = [];     // [{id,name,source,count}]
  var favorites = [];          // 播放形状的曲子（source + id），直接能当队列
  var listsAsked = false;

  // 排行榜：点一下就整份换掉当前队列
  var charts = [];             // [{source,id,name}]
  var chartsAsked = false;
  var chartBusy = null;        // 正在取的那份榜单 id（按钮变亮）
  var chartNote = "";          // 「正在取…」/ 失败原因

  // 正在播放页：歌词文档由内核推过来（和桌面那层同一个 LyraDoc），这里按位置挑当前行
  var lyricDoc = null;
  var lyricShown = -2;         // 现在高亮的是第几行（-2 = 还没画过）
  var lyricFollow = true;      // 自动跟着唱：用户自己滚了一下就暂停，换歌再恢复
  var lyricTrackKey = "";      // 上一次「跟着唱」是为哪首歌开的

  // 歌单改名：点 ✎ 之后这一行变成输入框
  var renamingId = null;
  var renamingText = "";

  function askLists() {
    listsAsked = true;
    send({ cmd: "music", action: "playlists" });
    send({ cmd: "music", action: "favorites" });
    if (!chartsAsked) { chartsAsked = true; send({ cmd: "music", action: "charts" }); }
  }

  function platformLabel(source) {
    if (source === "file") return "本地";
    for (var i = 0; i < musicPlatforms.length; i++)
      if (musicPlatforms[i].source === source) return musicPlatforms[i].label;
    return source;
  }

  function askPlatforms() {
    platformsAsked = true;
    send({ cmd: "music", action: "platforms" });
  }

  function timeText(ms) {
    if (!ms || ms < 0) return "0:00";
    var total = Math.floor(ms / 1000);
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + ":" + (seconds < 10 ? "0" : "") + seconds;
  }

  function trackKey(track) {
    return track ? (track.source || "") + ":" + (track.id || "") : "";
  }

  function musicDuration() {
    var music = S.music;
    if (music.durationMs > 0) return music.durationMs;
    if (music.track && music.track.durationMs) return music.track.durationMs;
    return 0;
  }

  function currentIs(track) {
    return !!S.music.track && trackKey(S.music.track) === trackKey(track);
  }

  /** 页面上的四个列表：点一行就要把整份列表当队列送回去，所以按名字取。 */
  function listOf(name) {
    if (name === "queue") return S.music.queue || [];
    if (name === "playlist") return (openPlaylist && openPlaylist.tracks) || [];
    if (name === "favs") return favorites;
    return musicResults;
  }

  function isFavorite(track) {
    var key = trackKey(track);
    for (var i = 0; i < favorites.length; i++) if (trackKey(favorites[i]) === key) return true;
    return false;
  }

  function heartIcon() {
    return '<svg viewBox="0 0 24 24"><path d="M12 20.2s-7.2-4.5-7.2-9.3a4.1 4.1 0 017.2-2.6 4.1 4.1 0 017.2 2.6c0 4.8-7.2 9.3-7.2 9.3z"/></svg>';
  }

  var dlQuality = "320k";
  var downloadState = {
    active: false, trackKey: "", name: "", quality: "320k",
    bytes: 0, total: 0, percent: -1, status: "", lastPath: "", lastName: ""
  };

  function musicRow(track, index, list) {
    var active = currentIs(track);
    var marker = active && S.music.playing ? "▶" : String(index + 1);
    var fav = isFavorite(track);
    var dlOn = !(S.settings && S.settings.downloadEnabled === false) && track && track.source !== "file";
    return '<div class="mrow' + (active ? " on" : "") + '" data-music-play="' + index +
      '" data-music-list="' + list + '">' +
      '<span class="idx">' + marker + "</span>" +
      '<div class="txt"><div class="t">' + esc(track.name || track.id) + "</div>" +
      '<div class="s">' + esc(track.singer || "未知歌手") +
        (track.album ? " · " + esc(track.album) : "") + "</div></div>" +
      (dlOn
        ? '<button class="btn tiny ghost" data-dl-index="' + index + '" data-dl-list="' + list +
          '" title="下载这首单曲（' + esc(dlQuality) + '）">↓</button>'
        : "") +
      '<button class="fav' + (fav ? " on" : "") + '" data-fav-index="' + index +
        '" data-fav-list="' + list + '" title="' + (fav ? "从「我的喜欢」里去掉" : "加进「我的喜欢」") + '">' +
        heartIcon() + "</button>" +
      '<span class="dur">' + (track.durationMs ? timeText(track.durationMs) : "—") + "</span>" +
      "</div>";
  }

  function toggleIcon() {
    return S.music.playing
      ? '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>';
  }

  // ------------------------------------------------------------------ 正在播放页

  function lyricsOf() {
    return (lyricDoc && lyricDoc.lines) || [];
  }

  /** 当前行：最后一个 start 不晚于播放位置的行（和桌面那层同一个算法，秒为单位）。 */
  function activeLyricIndex(lines, positionMs) {
    var offset = (lyricDoc && Number(lyricDoc.offsetMs)) || 0;
    var t = (positionMs || 0) / 1000 + offset / 1000;
    for (var i = lines.length - 1; i >= 0; i--) if (t >= (Number(lines[i].start) || 0)) return i;
    return -1;
  }

  function lyricListHtml(lines, index) {
    return lines.map(function (line, i) {
      var text = line.text || "";
      var translation = line.translation || "";
      return '<div class="lline' + (i === index ? " on" : "") + '" data-line="' + i +
          '" title="点一下跳到这一句">' +
        '<div class="lt">' + esc(text || "♪") + "</div>" +
        (translation ? '<div class="lx">' + esc(translation) + "</div>" : "") +
        "</div>";
    }).join("");
  }

  function heroTags(track) {
    var music = S.music;
    var position = (music.queue && music.queue.length)
      ? (music.index + 1) + " / " + music.queue.length : "";
    var tags = "";
    var srcLabel = (track && track.source) ? platformLabel(track.source) : "";
    if (srcLabel) tags += '<span class="tagf">' + esc(srcLabel) + "</span>";
    if (music.queueLabel) {
      tags += '<span class="tagf">按「' + esc(music.queueLabel) + "」播放" +
        (position ? " · " + position : "") + "</span>";
    }
    if (track && isFavorite(track)) tags += '<span class="tagf on">已在「我的喜欢」</span>';
    return tags;
  }

  /** 歌词源：现在生效的是哪一路，以及手动换（只平台 / 要求走汽水 / 指定汽水某一首）。 */
  var lyricSrcPick = null;      // 刚点的那个选择，等内核推状态后清掉

  function lyricSourceBar() {
    var src = (lyricDoc && lyricDoc.source) || {};
    var kind = src.wordSync || "";
    var localFmt = src.localFormat ? " · " + String(src.localFormat).toUpperCase() : "";
    var label = kind === "manual" ? ("手工逐字" + (src.manualFormat ? " · " + String(src.manualFormat).toUpperCase() : ""))
      : (kind === "local" || src.providerId === "local-file")
        ? ((src.wordByWord !== false ? "本地逐字" : "本地行级") + localFmt)
      : kind === "yrc" ? "网易云逐字"
      : kind === "krc" ? "酷狗逐字"
      : kind === "qs" ? ("汽水逐字" + (src.qsMatched ? " · " + src.qsMatched + " 行" : "") + (src.qsForced ? " · 指定" : ""))
      : ((lyricDoc && lyricDoc.lines && lyricDoc.lines.length) ? "平台行级" : "—");
    // 点了先自己高亮：内核换了之后还会推一次状态，但等那一下会有"点了没反应"的错觉。
    var qs = lyricSrcPick !== null ? lyricSrcPick : ((S.settings && S.settings.lyricQs) || "");
    var mode = qs === "" ? "auto" : (qs === "off" ? "off" : (qs === "auto" ? "qs" : "forced"));
    var on = function (want) { return mode === want ? " active" : ""; };
    return '<div class="lsrc">' +
      '<span class="ls-label">歌词源</span>' +
      '<span class="ls-cur" title="' + (src.qsTrackId ? "汽水 track " + esc(src.qsTrackId) : "") + '">' +
        esc(label) + "</span>" +
      '<button class="chipf' + on("auto") + '" data-lsrc="" title="有平台原版逐字（网易云/酷狗）就用；没有才试汽水，再不行就平台行级">自动</button>' +
      '<button class="chipf' + on("off") + '" data-lsrc="off" title="不用汽水，只画平台给的那份">只平台</button>' +
      '<button class="chipf' + (mode === "qs" || mode === "forced" ? " active" : "") + '" data-lsrc="auto" title="按歌名去汽水找一份逐字">汽水</button>' +
      // 占位语里直接给一个真实例子（自动匹配上的那首），比空着「ID」两个字好懂。
      '<input class="ls-input" id="lsQs" spellcheck="false" autocomplete="off"' +
        ' placeholder="' + (src.qsTrackId ? "例如 " + esc(src.qsTrackId) : "汽水分享链接 / 歌曲 ID") + '"' +
        ' title="' + (src.qsTrackId ? "现在这份逐字来自汽水 track " + esc(src.qsTrackId) : "不知道是哪个就先把自动/汽水点一遍，成功后会在这里显示例子") + '"' +
        ' value="' + esc(mode === "forced" ? qs : "") + '">' +
      '<button class="btn tiny" data-lsrc-apply="1">换</button>' +
      "</div>";
  }

  /** 播放平台：这首歌现在从哪个平台取地址，以及手动换到别的平台放（同名同歌手才切）。 */
  function playSourceBar() {
    var track = S.music && S.music.track;
    var cur = (track && track.source) || "";
    var chips = (musicPlatforms || []).map(function (p) {
      return '<button class="chipf' + (p.source === cur ? " active" : "") + '" data-psrc="' +
        esc(p.source) + '"' + (p.source === cur ? ' title="正在用这个平台"' : "") + ">" + esc(p.label) + "</button>";
    }).join("");
    return '<div class="lsrc">' +
      '<span class="ls-label">播放平台</span>' +
      '<span class="ls-cur">' + esc(cur ? platformLabel(cur) : "—") + "</span>" + chips +
      "</div>";
  }

  /** 歌词导出与手工导入（P1，受 ini lyric_manual_io 控制）。 */
  function lyricIoBar() {
    if (S.settings && S.settings.lyricManualIo === false) return "";
    var track = S.music && S.music.track;
    var hasLines = !!(lyricDoc && lyricDoc.lines && lyricDoc.lines.length);
    var src = (lyricDoc && lyricDoc.source) || {};
    var isManual = src.wordSync === "manual";
    var expDis = hasLines ? "" : " disabled";
    var impDis = track ? "" : " disabled";
    return '<div class="lsrc">' +
      '<span class="ls-label">歌词文件</span>' +
      '<button class="btn tiny ghost" data-lyric-export="lrc"' + expDis + ' title="导出标准行级 .lrc（含标题/歌手与翻译）">导出 LRC</button>' +
      '<button class="btn tiny ghost" data-lyric-export="elrc"' + expDis + ' title="导出带逐字时间标签的增强 .lrc">增强 LRC</button>' +
      '<button class="btn tiny ghost" data-lyric-export="yrc"' + expDis + ' title="导出网易云逐字 .yrc">导出 YRC</button>' +
      '<button class="btn tiny ghost" data-lyric-export="json"' + expDis + ' title="导出完整结构 .json（供无损再导入）">导出 JSON</button>' +
      '<button class="btn tiny" data-lyric-import="1"' + impDis + ' title="从本地导入外部做好的 .yrc / .lrc / .krc / .vtt / .json 歌词并独立保存">导入歌词…</button>' +
      (isManual ? '<button class="btn tiny ghost" data-lyric-reset="1" title="移除当前这首歌的手工歌词，恢复平台自动获取">恢复自动</button>' : "") +
      "</div>";
  }

  /** 单曲音频下载与本地播放入口（P2，受 ini download_enabled 控制下载部分）。 */
  function audioDownloadBar() {
    var dlEnabled = !(S.settings && S.settings.downloadEnabled === false);
    var track = S.music && S.music.track;
    var isRemote = !!(track && track.source && track.source !== "file");
    var html = '<div class="lsrc"><span class="ls-label">音频文件</span>';
    if (dlEnabled) {
      var qualities = [
        { key: "128k", label: "128k" },
        { key: "320k", label: "320k" },
        { key: "flac", label: "FLAC" },
        { key: "flac24bit", label: "Hi-Res" }
      ];
      html += qualities.map(function (q) {
        return '<button class="chipf' + (dlQuality === q.key ? " active" : "") + '" data-dl-quality="' +
          q.key + '" title="单曲下载音质">' + q.label + "</button>";
      }).join("");
      if (downloadState.active) {
        html += '<span class="ls-cur" id="dlStatus">' + esc(downloadState.status || "下载中…") + "</span>" +
          '<button class="btn tiny ghost" data-audio-download-cancel="1" title="取消当前单曲下载">取消</button>';
      } else {
        html += '<button class="btn tiny" data-audio-download="1"' + (isRemote ? "" : " disabled") +
          ' title="' + (isRemote ? "只下载当前这一首在线歌曲（自动探测真实格式）" : "先播一首在线歌曲再下载") +
          '">下载音频…</button>';
      }
      if (!downloadState.active && downloadState.lastPath) {
        html += '<button class="btn tiny ghost" data-local-audio-path="' + esc(downloadState.lastPath) +
          '" title="播放刚下载的音频：' + esc(downloadState.lastName || downloadState.lastPath) + '">播放刚下载</button>';
      }
    }
    html += '<button class="btn tiny ghost" data-local-audio-open="1" title="选择本机音频文件播放（自动加载同目录同名 .yrc / .lrc）">打开本地音频…</button>';
    html += "</div>";
    return html;
  }

  function renderPlayer() {
    var music = S.music;
    var track = music.track;
    var duration = musicDuration();
    var lines = lyricsOf();
    var key = trackKey(track);
    if (key !== lyricTrackKey) { lyricTrackKey = key; lyricFollow = true; }   // 换歌：重新开始跟着唱
    var index = activeLyricIndex(lines, music.positionMs);
    lyricShown = index;
    var ai = llmAi();

    var html = musicSubTabsHtml("player") + '<div class="player"><div class="player-grid">' +
      '<div class="player-left">' +
        '<div class="hero">' +
          '<div class="art xl' + (track ? "" : " empty") + '">' + (track ? "♪" : "") + "</div>" +
          '<div class="hero-main">' +
            '<div class="hero-title">' + esc(track ? (track.name || track.id) : "还没在放") + "</div>" +
            '<div class="hero-sub">' + esc(track
              ? (track.singer || "未知歌手") + (track.album ? " · " + track.album : "")
              : "回歌单点一首，或者搜一首") + "</div>" +
            '<div class="hero-tags">' + heroTags(track) + "</div>" +
            '<div class="bar" id="mBar"><div class="bar-fill" id="mFill"></div><div class="bar-knob" id="mKnob"></div></div>' +
            '<div class="times"><span id="mNow">0:00</span><span id="mDur">' + timeText(duration) + "</span></div>" +
            '<div class="transport">' +
              '<button class="btn ghost icon" data-music="prev" title="上一首"><svg viewBox="0 0 24 24"><path d="M19 5l-9 7 9 7z"/><path d="M5 5v14"/></svg></button>' +
              '<button class="btn primary round" data-music="toggle" id="mToggle" title="播放 / 暂停">' + toggleIcon() + "</button>" +
              '<button class="btn ghost icon" data-music="next" title="下一首"><svg viewBox="0 0 24 24"><path d="M5 5l9 7-9 7z"/><path d="M19 5v14"/></svg></button>' +
              '<label class="vol" title="音量"><svg viewBox="0 0 24 24"><path d="M4 10v4h3l5 4V6l-5 4H4z"/><path d="M16 9.5a4 4 0 010 5"/></svg>' +
              '<input type="range" id="mVol" min="0" max="100" value="' + (music.volume || 0) + '"></label>' +
              '<button class="fav big' + (track && isFavorite(track) ? " on" : "") + '" data-fav-now="1" title="' +
                (track && isFavorite(track) ? "从「我的喜欢」里去掉" : "加进「我的喜欢」") + '">' + heartIcon() + "</button>" +
              '<button class="btn ghost tiny" data-cmd="lyricAi"' + (ai.busy ? " disabled" : "") +
                ' title="' + esc(ai.status || "用设置里那份配置，给这首歌现写一版动画") + '">' +
                (ai.busy ? "生成中…" : "AI 写动画") + "</button>" +
              '<button class="btn ghost tiny" data-view="music">‹ 歌单与队列</button>' +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="player-tools">' +
          playSourceBar() +
          lyricSourceBar() +
          lyricIoBar() +
          audioDownloadBar() +
          lyricOwnBar() +
        "</div>" +
      "</div>" +
      '<div class="player-right">' +
        '<div class="lyrics" id="mLyrics">' +
          (lines.length ? lyricListHtml(lines, index)
            : '<div class="lyrics-empty">' + (track
                ? "这首歌还没有歌词（或者还在路上）" : "还没在放歌") + "</div>") +
          (lines.length && !lyricFollow
            ? '<button class="lyrics-back" data-lyric-follow="1">回到正在唱的那句</button>' : "") +
        "</div>" +
      "</div>" +
      "</div></div>";
    $("content").innerHTML = html;
    var box = $("mLyrics");
    if (box) {
      // 自己用滚轮/拖滚动条看了一眼别处的词：先别把它拽回来（点击歌词或换歌会恢复）。
      box.onwheel = function () {
        if (lyricFollow) { lyricFollow = false; showFollowBack(); }
      };
    }
    bindBar();
    bindVolume();
    updateProgress();
    updateLyrics(true);
  }

  /** 用户手动滚过歌词之后，右下角给一个「回到正在唱的那句」。 */
  function showFollowBack() {
    var box = $("mLyrics");
    if (!box) return;
    if (box.querySelector(".lyrics-back")) return;
    if (!box.querySelector(".lline")) return;
    var button = document.createElement("button");
    button.className = "lyrics-back";
    button.dataset.lyricFollow = "1";
    button.textContent = "回到正在唱的那句";
    box.appendChild(button);
  }

  /** 播放位置变了就换高亮行，并把那一行滚到中间（用户自己滚过就不动他的位置）。 */
  function updateLyrics(force) {
    if (view !== "player") return;
    var box = $("mLyrics");
    if (!box) return;
    var lines = lyricsOf();
    if (!lines.length) return;
    var index = activeLyricIndex(lines, interpPos());   // 和播放条吃同一条插值位置（§5.1）
    if (!force && index === lyricShown) return;
    lyricShown = index;
    var nodes = box.querySelectorAll(".lline");
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle("on", i === index);
    if (!lyricFollow) return;
    var node = nodes[index];
    if (node) {
      var top = node.offsetTop - box.clientHeight / 2 + node.offsetHeight / 2;
      box.scrollTop = Math.max(0, top);
    }
  }

  /** 点了歌就去看它：先把页面上的「正在放」改成点的那一首，再等内核的 musicState 校正。 */
  function openPlayer(list, index) {
    if (list && list.length && index >= 0 && index < list.length) {
      S.music.track = list[index];
      S.music.queue = list;
      S.music.index = index;
      S.music.positionMs = 0;
      S.music.durationMs = list[index].durationMs || 0;
      seekHold = null;
      setTickBase(0, false);
    }
    view = "player";
    renderAll();
  }

  function seekMs(ms) {
    if (!isFinite(ms) || ms < 0) return;
    S.music.positionMs = ms;
    snapTo(ms);   // 发 seek 的同时基准吸附到目标（§5.4：等内核期间不回跳）
    send({ cmd: "music", action: "seek", positionMs: Math.round(ms) });
    updateProgress();
    updateLyrics();
  }

  function bindVolume() {
    var volume = $("mVol");
    if (!volume) return;
    volume.oninput = function () {
      S.music.volume = parseInt(volume.value, 10);
      clearTimeout(volumeTimer);
      volumeTimer = setTimeout(function () {
        send({ cmd: "music", action: "volume", value: S.music.volume });
      }, 120);
    };
  }

  function musicMoodSnippetHtml() {
    var entry = accentEntry();
    var mood = entry && entry.mood;
    if (!mood) {
      return '<div class="ms-mood empty">' +
        '<span class="ms-mood-title">歌曲情绪</span>' +
        '<span class="ms-mood-empty">播放绑定动画或生成情绪画像后，主区顶光与交互焦点将跟随这首歌的情绪色。</span>' +
      "</div>";
    }
    var palette = mood.palette || [];
    var swatches = palette.map(function (c) {
      return '<span class="lyb-swatch" style="background:' + esc(c) + '" title="' + esc(c) + '"></span>';
    }).join("");
    var sections = (mood.sections || []).slice(0, 6);
    var bars = sections.length
      ? '<div class="ms-sec-bars">' + sections.map(function (s) {
          var w = Math.max(8, Math.min(100, Math.round((Number(s.intensity) || 0) * 100)));
          return '<div class="ms-sec-col" title="' + esc(s.name + " · 强度 " + s.intensity) + '">' +
            '<span class="ms-sec-fill" style="height:' + w + '%"></span></div>';
        }).join("") + "</div>"
      : "";
    return '<div class="ms-mood">' +
      '<div class="ms-mood-head">' +
        '<b class="lyb-mood-label">' + esc(mood.label) + "</b>" +
        '<span class="ms-mood-meta">明暗 ' + esc(String(mood.valence)) + " · 唤醒 " + esc(String(mood.arousal)) + "</span>" +
        '<span class="ms-mood-swatches">' + swatches + "</span>" +
      "</div>" +
      bars +
    "</div>";
  }

  function musicLyricPreviewHtml(track) {
    var lines = lyricsOf();
    if (!track) {
      return '<div class="ms-lyric-preview empty">选一首歌播放，实时歌词与逐字进度会同步在这里与桌面。</div>';
    }
    if (!lines.length) {
      return '<div class="ms-lyric-preview empty" data-view="player">当前歌曲还没有歌词，点此进入播放页切换或导入。</div>';
    }
    var idx = activeLyricIndex(lines, interpPos());
    var start = Math.max(0, (idx < 0 ? 0 : idx) - 1);
    var end = Math.min(lines.length, start + 3);
    if (end - start < 3 && start > 0) start = Math.max(0, end - 3);
    var slice = lines.slice(start, end).map(function (line, offset) {
      var cur = (start + offset) === idx;
      return '<div class="ms-lp-line' + (cur ? " on" : "") + '">' + esc(line.text || "♪") + "</div>";
    }).join("");
    return '<div class="ms-lyric-preview" data-view="player" title="打开正在播放看整份歌词">' + slice + "</div>";
  }

  function renderMiniPlayer() {
    var el = $("miniPlayer");
    if (!el) return;
    if (view === "player") {
      document.body.classList.remove("with-mini-player");
      el.hidden = true;
      el.innerHTML = "";
      return;
    }
    document.body.classList.add("with-mini-player");
    el.hidden = false;
    var music = S.music || {};
    var track = music.track;
    var duration = musicDuration();
    var lyricsOn = S.settings.lyrics !== false;
    var topmostOn = !!S.settings.lyricTopmost;

    el.innerHTML =
      '<div class="mp-left">' +
        '<button class="mp-art' + (track ? "" : " empty") + '" data-view="player" title="打开正在播放（歌词）">' +
          (track ? "♪" : "") + "</button>" +
        '<div class="mp-meta">' +
          '<div class="mp-title now-title" data-view="player" title="打开正在播放（歌词）">' +
            esc(track ? (track.name || track.id) : "还没在放歌") + "</div>" +
          '<div class="mp-sub">' + esc(track
            ? (track.singer || "未知歌手") + (track.album ? " · " + track.album : "")
            : "到音乐页搜一首或点榜单开播") + "</div>" +
        "</div>" +
        '<button class="fav' + (track && isFavorite(track) ? " on" : "") + '" data-fav-now="1" title="' +
          (track && isFavorite(track) ? "从「我的喜欢」里去掉" : "加进「我的喜欢」") + '">' + heartIcon() + "</button>" +
      "</div>" +
      '<div class="mp-center">' +
        '<div class="mp-controls">' +
          '<button class="btn ghost icon tiny-ctl" data-music="prev" title="上一首"><svg viewBox="0 0 24 24"><path d="M19 5l-9 7 9 7z"/><path d="M5 5v14"/></svg></button>' +
          '<button class="btn primary round mp-play" data-music="toggle" id="mToggle" title="播放 / 暂停">' + toggleIcon() + "</button>" +
          '<button class="btn ghost icon tiny-ctl" data-music="next" title="下一首"><svg viewBox="0 0 24 24"><path d="M5 5l9 7-9 7z"/><path d="M19 5v14"/></svg></button>' +
        "</div>" +
        '<div class="mp-prog">' +
          '<span class="times" id="mNow">0:00</span>' +
          '<div class="bar" id="mBar"><div class="bar-fill" id="mFill"></div><div class="bar-knob" id="mKnob"></div></div>' +
          '<span class="times" id="mDur">' + timeText(duration) + "</span>" +
        "</div>" +
      "</div>" +
      '<div class="mp-right">' +
        '<label class="vol" title="音量"><svg viewBox="0 0 24 24"><path d="M4 10v4h3l5 4V6l-5 4H4z"/><path d="M16 9.5a4 4 0 010 5"/></svg>' +
        '<input type="range" id="mVol" min="0" max="100" value="' + (music.volume || 0) + '"></label>' +
        '<div class="mp-sw" title="桌面歌词"><span>词</span>' +
          '<label class="switch small"><input type="checkbox" data-mini-setting="lyrics"' + (lyricsOn ? " checked" : "") + '><span></span></label></div>' +
        '<div class="mp-sw" title="歌词置顶"><span>顶</span>' +
          '<label class="switch small"><input type="checkbox" data-mini-setting="lyricTopmost"' + (topmostOn ? " checked" : "") + '><span></span></label></div>' +
        '<button class="btn ghost tiny" data-view="lyrics" title="打开歌词动画库">动画库</button>' +
        '<button class="btn ghost tiny" data-view="player" title="看整份歌词与导出">歌词 ›</button>' +
      "</div>";

    var swList = el.querySelectorAll("[data-mini-setting]");
    for (var i = 0; i < swList.length; i++) {
      (function (input) {
        input.onchange = function () {
          var key = input.dataset.miniSetting;
          if (!key) return;
          S.settings[key] = input.checked;
          send({ cmd: "setting", key: key, value: input.checked });
          var synced = key === "lyrics" ? $("setLyricsDesktop") : $("setLyricTopmost");
          if (synced) synced.checked = input.checked;
        };
      })(swList[i]);
    }
    bindBar();
    bindVolume();
    updateProgress();
  }

  function renderMusic() {
    var music = S.music;
    var track = music.track;

    // 这一页有输入框，而状态推送会重画整页：记住当前聚焦输入框与光标，插完 HTML 再恢复。
    var focused = document.activeElement;
    var focusId = focused && focused.id;
    var caret = 0;
    if (focusId === "mQuery" || focusId === "mPlUrl" || focusId === "mPlRename") {
      try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; }
    }

    var html = musicSubTabsHtml("music") + '<div class="music">';

    // 1. 顶部搜索与平台条
    html += '<div class="mq-top">';
    if (musicPlatforms.length > 1) {
      html += '<div class="mq-src">' + musicPlatforms.map(function (platform) {
        return '<button class="chipf' + (platform.source === musicSource ? " active" : "") +
          '" data-music-source="' + esc(platform.source) + '">' + esc(platform.label) + "</button>";
      }).join("") + "</div>";
    }
    html += '<div class="mq">' +
      '<label class="search wide"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
      '<input id="mQuery" type="search" placeholder="搜歌名或歌手，回车搜索…" autocomplete="off" value="' + esc(musicQuery) + '"></label>' +
      '<button class="btn primary" id="mSearchBtn"' + (musicSearching ? " disabled" : "") + ">" +
      (musicSearching ? "搜索中…" : "搜索") + "</button>" +
      '<button class="btn ghost" id="mOpenLocal" title="选择本机音频文件播放（自动加载同目录同名 .yrc / .lrc 歌词）">本地音频…</button>' +
      '<span class="mq-note">' + esc(musicNote || (music.core
        ? "搜" + platformLabel(musicSource) + " · 音源脚本取址"
        : "边车未运行：搜索与播放需启动 node")) + "</span>" +
      "</div></div>";

    // 2. 单张可切换发现条（排行榜 / 我的歌单 / 导入歌单）
    var mine = charts.filter(function (chart) { return chart.source === musicSource; });
    var discoverBody = "";
    if (musicDiscoverTab === "charts") {
      discoverBody = mine.length
        ? '<div class="charts">' +
            mine.map(function (chart) {
              return '<button class="chipf' + (chartBusy === chart.id ? " active" : "") +
                '" data-chart="' + esc(chart.id) + '" data-chart-source="' + esc(chart.source) +
                '" title="用「' + esc(chart.name) + '」换掉当前队列">' + esc(chart.name) + "</button>";
            }).join("") +
            (chartNote ? '<span class="mq-note">' + esc(chartNote) + "</span>" : "") +
          "</div>"
        : '<div class="discover-empty">' + esc(chartNote || "当前平台暂未提供榜单，或可切到上方其他平台。") + "</div>";
    } else if (musicDiscoverTab === "playlists") {
      discoverBody = savedPlaylists.length
        ? '<div class="pl-chips">' +
            savedPlaylists.map(function (row) {
              var on = openPlaylist && openPlaylist.id === row.id;
              if (renamingId === row.id) {
                return '<span class="pl-chip renaming">' +
                  '<input class="pl-rename" id="mPlRename" type="text" maxlength="80" spellcheck="false"' +
                    ' value="' + esc(renamingText) + '" placeholder="歌单名字">' +
                  '<button class="pl-del ok" data-sp-rename-ok="1" title="确定">✓</button>' +
                  '<button class="pl-del" data-sp-rename-cancel="1" title="算了">×</button>' +
                  "</span>";
              }
              return '<span class="pl-chip' + (on ? " on" : "") + '">' +
                '<button class="pl-name" data-sp-open="' + esc(row.id) + '" title="' + esc(row.name) + '">' +
                  esc(row.name) + '<em class="n">' + (row.count || 0) + "</em></button>" +
                '<button class="pl-del" data-sp-edit="' + esc(row.id) + '" title="改名">✎</button>' +
                '<button class="pl-del" data-sp-del="' + esc(row.id) + '" title="从列表里去掉（不动文件）">×</button>' +
                "</span>";
            }).join("") +
          "</div>"
        : '<div class="discover-empty">还没有保存的歌单，切到「导入歌单」粘链接或导入 .lxmc。</div>';
    } else {
      discoverBody = '<div class="pl-bar">' +
        '<label class="pl-input"><svg viewBox="0 0 24 24"><path d="M10 13a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1.3 1.3"/>' +
          '<path d="M14 11a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1.3-1.3"/></svg>' +
          '<input id="mPlUrl" type="text" spellcheck="false" autocomplete="off" value="' + esc(playlistUrl) +
            '" placeholder="粘网易云 / QQ / 酷狗歌单链接…"></label>' +
        '<button class="btn" id="mPlGo"' + (playlistBusy ? " disabled" : "") + ">" +
          (playlistBusy ? "解析中…" : "解析歌单") + "</button>" +
        '<button class="btn ghost" id="mPlImport">导入 .lxmc…</button>' +
        (playlistNote ? '<span class="pl-note">' + esc(playlistNote) + "</span>" : "") +
        "</div>";
    }

    html += '<section class="discover-strip">' +
      '<div class="discover-tabs">' +
        '<button class="chipf' + (musicDiscoverTab === "charts" ? " active" : "") + '" data-music-discover="charts">排行榜' +
          (mine.length ? " " + mine.length : "") + "</button>" +
        '<button class="chipf' + (musicDiscoverTab === "playlists" ? " active" : "") + '" data-music-discover="playlists">我的歌单' +
          (savedPlaylists.length ? " " + savedPlaylists.length : "") + "</button>" +
        '<button class="chipf' + (musicDiscoverTab === "import" ? " active" : "") + '" data-music-discover="import">导入歌单</button>' +
        (chartNote && musicDiscoverTab !== "charts" ? '<span class="mq-note">' + esc(chartNote) + "</span>" : "") +
      "</div>" +
      '<div class="discover-body">' + discoverBody + "</div>" +
      "</section>";

    // 3. 7:5 主列表 + 右侧歌词情绪控制卡
    var activeTab = musicListTab;
    if (!activeTab) {
      if (openPlaylist || musicResults.length) activeTab = "results";
      else if (music.queue.length) activeTab = "queue";
      else if (favorites.length) activeTab = "favs";
      else activeTab = "results";
    }

    var resultRows = openPlaylist ? (openPlaylist.tracks || []) : musicResults;
    var resultList = openPlaylist ? "playlist" : "results";
    var resultTitle = openPlaylist ? (openPlaylist.name || "歌单") : "搜索结果";
    var resultEmpty = openPlaylist
      ? "这个歌单里没有歌"
      : "还没有结果。搜「海阔天空」试试，或点上方排行榜 / 歌单。";

    var listHtml = "";
    if (activeTab === "queue") {
      listHtml = '<div class="mlist" id="mQueue">' +
        (music.queue.length
          ? music.queue.map(function (row, i) { return musicRow(row, i, "queue"); }).join("")
          : '<div class="mempty">放一首歌（或点一个排行榜），这份列表就变成顺序播放的队列。</div>') +
        "</div>";
    } else if (activeTab === "favs") {
      listHtml = '<div class="mlist" id="mFavs">' +
        (favorites.length
          ? favorites.map(function (row, i) { return musicRow(row, i, "favs"); }).join("")
          : '<div class="mempty">点行尾那颗心，歌就存这儿；存在边车的 sqlite 里，下次启动还在。</div>') +
        "</div>";
    } else {
      listHtml = '<div class="mlist" id="mResults">' +
        (resultRows.length
          ? resultRows.map(function (row, i) { return musicRow(row, i, resultList); }).join("")
          : '<div class="mempty">' + esc(resultEmpty) + "</div>") +
        "</div>";
    }

    var ai = llmAi();
    var aiState = ai.busy ? "生成中…"
      : (!llmKeyReady(ai) ? "未填密钥" : (/失败|错误|超时/.test(ai.status || "") ? ai.status : ""));
    var tagsHtml = heroTags(track);

    html += '<div class="music-grid">' +
      '<section class="music-main-pane">' +
        '<div class="mlist-tabs">' +
          '<button class="chipf' + (activeTab === "results" ? " active" : "") + '" data-music-tab="results">' +
            esc(resultTitle) + (resultRows.length ? " " + resultRows.length : "") + "</button>" +
          '<button class="chipf' + (activeTab === "queue" ? " active" : "") + '" data-music-tab="queue">' +
            "播放队列" + (music.queue.length ? " " + music.queue.length : "") + "</button>" +
          '<button class="chipf' + (activeTab === "favs" ? " active" : "") + '" data-music-tab="favs">' +
            "我的喜欢" + (favorites.length ? " " + favorites.length : "") + "</button>" +
          (openPlaylist ? '<button class="mcol-x" data-pl-close="1" title="收起这个歌单">收起歌单</button>' : "") +
          (activeTab === "queue" && music.queueLabel ? '<span class="mq-note">来自 ' + esc(music.queueLabel) + "</span>" : "") +
        "</div>" +
        listHtml +
      "</section>" +
      '<aside class="music-side-card">' +
        '<div class="ms-head">' +
          '<div class="ms-track">' +
            '<div class="now-title" data-view="player" title="打开正在播放（歌词）">' +
              esc(track ? (track.name || track.id) : "还没在放歌") + "</div>" +
            '<div class="now-sub">' + esc(track
              ? (track.singer || "未知歌手") + (track.album ? " · " + track.album : "")
              : "右侧管理桌面歌词、置顶层与当前歌曲情绪动画") + "</div>" +
          "</div>" +
          '<button class="btn ghost tiny" data-view="player" title="打开完整歌词与导出">完整歌词 ›</button>' +
        "</div>" +
        (tagsHtml ? '<div class="now-tags">' + tagsHtml + "</div>" : "") +
        musicMoodSnippetHtml() +
        '<div class="lyric-bar">' +
          '<div class="lb-group" title="放歌时歌词会叠在壁纸底部，跟着时间走；关掉就不画">' +
            '<span class="lb-title">桌面歌词</span>' +
            switchHtml("setLyricsDesktop", S.settings.lyrics) +
          "</div>" +
          '<span class="lb-sep"></span>' +
          '<div class="lb-group" title="歌词悬浮在所有窗口之上；面板在前台时不显示，切到别的窗口才看得到">' +
            '<span class="lb-title">歌词置顶</span>' +
            switchHtml("setLyricTopmost", S.settings.lyricTopmost) +
          "</div>" +
          '<span class="lb-sep"></span>' +
          '<div class="lb-group" title="用设置里那份配置，给这首歌现写一版动画，写完自动换上">' +
            '<span class="lb-title">AI 歌词动画</span>' +
            (aiState ? '<span class="lb-state">' + esc(aiState) + "</span>" : "") +
            '<button class="btn tiny" data-cmd="lyricAi"' + (ai.busy ? " disabled" : "") + ">" +
              (ai.busy ? "生成中…" : "AI 写动画") + "</button>" +
          "</div>" +
        "</div>" +
        lyricOwnBar() +
        musicLyricPreviewHtml(track) +
      "</aside>" +
      "</div>";

    html += "</div>";
    $("content").innerHTML = html;

    var input = $("mQuery");
    if (input) {
      input.oninput = function () { musicQuery = input.value; };
      input.onkeydown = function (event) { if (event.key === "Enter") doSearch(); };
    }

    var plInput = $("mPlUrl");
    if (plInput) {
      plInput.oninput = function () { playlistUrl = plInput.value; };
      plInput.onkeydown = function (event) { if (event.key === "Enter") resolvePlaylist(); };
    }
    var plGo = $("mPlGo");
    if (plGo) plGo.onclick = resolvePlaylist;
    var plImport = $("mPlImport");
    if (plImport) {
      plImport.onclick = function () {
        playlistNote = "选一个 .lxmc 文件…";
        renderMusic();
        send({ cmd: "music", action: "playlistImport" });
        log("ui: playlist import");
      };
    }

    var renameBox = $("mPlRename");
    if (renameBox) {
      renameBox.oninput = function () { renamingText = renameBox.value; };
      renameBox.onkeydown = function (event) {
        if (event.key === "Enter") { event.preventDefault(); confirmRename(); }
        else if (event.key === "Escape") { event.stopPropagation(); renamingId = null; renderMusic(); }
      };
    }

    if (focusId === "mPlRename" && renameBox) {
      renameBox.focus();
      try { renameBox.setSelectionRange(caret, caret); } catch (error) { }
    } else if (renameBox && !focusId) {
      renameBox.focus();
      try { renameBox.select(); } catch (error) { }
    } else if (focusId === "mPlUrl" && plInput) {
      plInput.focus();
      try { plInput.setSelectionRange(caret, caret); } catch (error) { }
    } else if (focusId === "mQuery" && input) {
      input.focus();
      try { input.setSelectionRange(caret, caret); } catch (error) { }
    }
    var go = $("mSearchBtn");
    if (go) go.onclick = doSearch;
    var openLocal = $("mOpenLocal");
    if (openLocal) openLocal.onclick = function () { send({ cmd: "music", action: "openLocal" }); };
    var lyricsSwitch = $("setLyricsDesktop");
    if (lyricsSwitch) {
      lyricsSwitch.onchange = function () {
        S.settings.lyrics = lyricsSwitch.checked;
        send({ cmd: "setting", key: "lyrics", value: lyricsSwitch.checked });
        renderMiniPlayer();
      };
    }
    var lyricTopmost = $("setLyricTopmost");
    if (lyricTopmost) {
      lyricTopmost.onchange = function () {
        S.settings.lyricTopmost = lyricTopmost.checked;
        send({ cmd: "setting", key: "lyricTopmost", value: lyricTopmost.checked });
        renderMiniPlayer();
      };
    }
  }

  function doSearch() {
    var text = (musicQuery || "").trim();
    if (!text || musicSearching) return;
    musicSearching = true;
    musicNote = "搜索中…";
    openPlaylist = null;          // 搜了就看搜索结果，歌单还留在「我的歌单」里
    musicListTab = "results";
    renderMusic();
    log("ui: music search " + text + " via " + musicSource);
    send({ cmd: "music", action: "search", query: text, source: musicSource, limit: 20 });
  }

  function resolvePlaylist() {
    var link = (playlistUrl || "").trim();
    if (!link || playlistBusy) return;
    playlistBusy = true;
    playlistNote = "正在解析…（平台接口有点慢，最多等一会儿）";
    renderMusic();
    log("ui: playlist resolve " + link);
    send({ cmd: "music", action: "playlistUrl", url: link });
  }

  /** 排行榜：整份换队列这件事由内核做，页面只等 musicChart 回来再去播放页。 */
  function resolveChart(source, id, name) {
    if (!id) return;
    chartBusy = id;
    chartNote = "正在取「" + (name || id) + "」…";
    renderMusic();
    log("ui: chart " + source + ":" + id + " " + (name || ""));
    send({ cmd: "music", action: "chart", source: source, id: id, name: name || "" });
  }

  /** 歌单改名：只改名字，id 不动（歌单里的歌、正在放的那份都还是它）。 */
  function confirmRename() {
    var id = renamingId;
    if (!id) return;
    var name = (renamingText || "").trim();
    if (!name) { toast("歌单名不能是空的", "warn"); return; }
    savedPlaylists = savedPlaylists.map(function (row) {
      if (row.id !== id) return row;
      return { id: row.id, name: name, source: row.source, count: row.count };
    });
    if (openPlaylist && openPlaylist.id === id) openPlaylist.name = name;
    renamingId = null;
    renamingText = "";
    renderMusic();
    send({ cmd: "music", action: "playlistRename", id: id, name: name });
    log("ui: playlist rename " + id + " -> " + name);
  }

  /** 点一行时告诉内核「这份列表叫什么」：队列标题和「按 X 播放」都靠它。 */
  function listLabel(listName) {
    if (listName === "queue") return S.music.queueLabel || "队列";
    if (listName === "favs") return "我的喜欢";
    if (listName === "playlist") return (openPlaylist && openPlaylist.name) || "歌单";
    return "搜索结果";
  }

  function bindBar() {
    var bar = $("mBar");
    if (!bar) return;
    barWidth = bar.getBoundingClientRect().width;   // 缓存条宽：rAF 每帧不量布局（§5.2）
    lastTimeBucket = -1;                            // 整页重画后时间文字重新对齐一次
    function ratioAt(event) {
      var rect = bar.getBoundingClientRect();
      var ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      return Math.min(1, Math.max(0, ratio));
    }
    bar.onpointerdown = function (event) {
      if (!S.music.track) return;
      musicDragging = true;
      try { if (bar.setPointerCapture) bar.setPointerCapture(event.pointerId); } catch (e) { }
      paintBar(ratioAt(event));
    };
    bar.onpointermove = function (event) {
      if (musicDragging) paintBar(ratioAt(event));
    };
    bar.onpointerup = function (event) {
      if (!musicDragging) return;
      musicDragging = false;
      var ms = Math.round(ratioAt(event) * musicDuration());
      S.music.positionMs = ms;
      snapTo(ms);   // 松手瞬间基准吸附到目标，等内核 tick 期间不回跳（§5.4）
      send({ cmd: "music", action: "seek", positionMs: ms });
      updateProgress();
    };
  }

  function nowMs() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  /** 插值位置：playing 时基准 + 本地流逝，暂停冻结在权威位置（§5.1，和桌面层同一套）。 */
  function interpPos() {
    if (!tickBase.seen) return 0;
    var pos = tickBase.playing ? tickBase.pos + (nowMs() - tickBase.at) : tickBase.pos;
    var duration = musicDuration();
    if (pos < 0) pos = 0;
    if (duration > 0 && pos > duration) pos = duration;
    return pos;
  }

  function setTickBase(positionMs, playing) {
    tickBase.pos = positionMs || 0;
    tickBase.at = nowMs();
    tickBase.playing = !!playing;
    tickBase.seen = true;
  }

  /** seek / 松手：立即吸附到目标；内核确认（state 或靠近目标的 tick）前旧位置 tick 不算数。 */
  function snapTo(ms) {
    setTickBase(ms, S.music.playing);
    seekHold = { target: ms, until: nowMs() + 3000 };
  }

  /** 唯一画条函数（rAF 与拖动共用）：只写 transform，零重排；时间文字 ≤10 Hz。 */
  function paintPosition(posMs) {
    var fill = $("mFill");
    if (!fill) return;
    var duration = musicDuration();
    var ratio = duration > 0 ? Math.min(1, Math.max(0, posMs / duration)) : 0;
    ratio = Math.round(ratio * 1e6) / 1e6;   // 定点小数，别写出科学计数法
    fill.style.transform = "scaleX(" + ratio + ")";
    var knob = $("mKnob");
    if (knob) knob.style.transform = "translateX(" + Math.round(ratio * barWidth) + "px)";
    var bucket = Math.floor(posMs / 100);
    if (bucket !== lastTimeBucket) {
      lastTimeBucket = bucket;
      var now = $("mNow");
      if (now) now.textContent = timeText(posMs);
    }
  }

  /** 播放条 rAF 循环：离开 music/player 或页面隐藏就自停（rafId=0），tick 到达再唤起。
      M34：动效暂停/系统减弱时不开连续插值（60fps 平滑位移属于持续动画），位置由
      applyMusicTick 按 tick 画——必要信息照常更新，装饰性平滑停掉。 */
  function progressLoop() {
    rafId = 0;
    if (!motionAllowed()) return;
    if (document.hidden || !$("mFill")) return;
    if (!musicDragging) paintPosition(interpPos());   // 拖动期间 rAF 不画（§5.4）
    updateLyrics();
    // 每帧经全局 requestAnimationFrame 重新请求：验收驱动包一层量回调内 JS 耗时（§8.6）。
    rafId = requestAnimationFrame(progressLoop);
  }

  function ensureProgressLoop() {
    if (rafId) return;
    if (!motionAllowed()) return;
    if (document.hidden || !$("mFill")) return;
    rafId = requestAnimationFrame(progressLoop);
  }

  /** 拖动中也走同一支画笔：ratio 换算成位置交给 paintPosition。 */
  function paintBar(ratio) {
    paintPosition(ratio * musicDuration());
  }

  /** 非位置职责（总时长、播放钮图标）+ 立即对齐一次；位置归 rAF 插值循环（M25）。 */
  function updateProgress() {
    var fill = $("mFill");
    if (!fill) return;   // nothing mounted
    if (!musicDragging) paintPosition(interpPos());
    var dur = $("mDur");
    if (dur) dur.textContent = timeText(musicDuration());
    var toggle = $("mToggle");
    if (toggle) toggle.innerHTML = toggleIcon();
    ensureProgressLoop();
  }

  function applyMusicState(message) {
    var previous = trackKey(S.music.track);
    var previousIndex = S.music.index;
    S.music = {
      playing: !!message.playing,
      paused: !!message.paused,
      open: !!message.open,
      positionMs: message.positionMs || 0,
      durationMs: message.durationMs || 0,
      volume: typeof message.volume === "number" ? message.volume : S.music.volume,
      track: message.track || null,
      queue: message.queue || [],
      index: typeof message.index === "number" ? message.index : -1,
      core: !!message.core,
      queueLabel: message.queueLabel || ""
    };
    // 权威快照（换歌/暂停/seek 确认）：基准立即吸附（§5.4）。唯一例外：seek 刚发出、
    // 内核 Seek 后立刻回的快照可能还带旧位置（播放器 seek 未落地）——同歌且离目标远就
    // 保持吸附在目标，等靠近目标的权威消息；换歌无条件清保护，新歌基准说了算。
    var sameTrack = trackKey(S.music.track) === previous && S.music.index === previousIndex;
    if (!(seekHold && sameTrack && nowMs() < seekHold.until
        && Math.abs(S.music.positionMs - seekHold.target) > 1500)) {
      seekHold = null;
      setTickBase(S.music.positionMs, S.music.playing);
    }
    if (trackKey(S.music.track) !== previous) {
      musicDragging = false;
      log("ui: music track " + trackKey(S.music.track) + " " + (S.music.track ? S.music.track.name : ""));
    }
    if (S.music.core && !musicPlatforms.length && !platformsAsked) askPlatforms();
    if (!S.music.core) { listsAsked = false; chartsAsked = false; }   // 边车还没起来：下一次状态推送再问一遍
    if (S.music.core && !listsAsked) askLists();
    applyMoodAccent();
    if (view === "music") renderMusic();
    else if (view === "player") {
      // 换歌或换了序号要整块重画（封面、标题、「第几首」、心），其余只挪进度条。
      if (trackKey(S.music.track) !== previous || S.music.index !== previousIndex) renderPlayer();
      else { updateProgress(); updateLyrics(); }
    } else {
      updateProgress();
      if (view === "settings" || view === "ai") renderContent();   // settings & ai workbench reflect active track
    }
    if (view !== "player") {
      if (trackKey(S.music.track) !== previous || S.music.index !== previousIndex || !$("mBar")) renderMiniPlayer();
      else updateProgress();
    }
  }

  function applyMusicTick(tick) {
    var pos = tick.positionMs || 0;
    if (seekHold && nowMs() < seekHold.until && Math.abs(pos - seekHold.target) > 1500) {
      // seek 之后还在途的旧位置 tick：不重定基准、不摆位置（§5.4 不回跳）。
      if (tick.durationMs) S.music.durationMs = tick.durationMs;
      return;
    }
    seekHold = null;
    S.music.positionMs = pos;
    if (tick.durationMs) S.music.durationMs = tick.durationMs;
    S.music.playing = !!tick.playing;
    setTickBase(pos, S.music.playing);   // tick 只给基准，位置交给 rAF 插值（§5.1）
    if (!motionAllowed()) {
      // M34 动效暂停：不跑连续插值，tick 到就画一次（位置是必要信息，4Hz 离散更新）。
      if (!musicDragging) paintPosition(interpPos());
      updateLyrics();
    } else {
      ensureProgressLoop();
    }
  }

  function applyMusicSearch(message) {
    musicSearching = false;
    musicResults = message.tracks || [];
    var where = platformLabel(message.source || musicSource);
    musicNote = message.error
      ? "搜索失败：" + message.error
      : (musicResults.length ? where + " · 找到 " + musicResults.length + " 首" : where + " · 没有找到这首歌");
    log("ui: music search -> " + musicResults.length + " track(s)"
      + (message.error ? " error=" + message.error : ""));
    if (view === "music") renderMusic();
  }

  /** The sidecar's platform list: [{source,label}], filled in once per page. */
  function applyMusicPlatforms(message) {
    var list = message.platforms || [];
    if (message.error) log("ui: platform list failed: " + message.error);
    if (!list.length) { platformsAsked = false; return; }   // core not up yet: try again later
    musicPlatforms = list;
    var known = list.some(function (platform) { return platform.source === musicSource; });
    if (!known) musicSource = list[0].source;
    log("ui: platforms " + list.map(function (platform) { return platform.source; }).join(","));
    if (view === "music") renderMusic();
  }

  /** 歌单解析/导入回来了：成功就摊在左栏，失败只留一行原因。 */
  function applyMusicPlaylist(message) {
    playlistBusy = false;
    if (message.error) {
      playlistNote = message.error;
      log("ui: playlist failed: " + message.error);
      toast(message.error, "warn");
    } else if (message.playlist) {
      openPlaylist = message.playlist;
      musicListTab = "results";
      var count = (openPlaylist.tracks || []).length;
      playlistNote = "「" + (openPlaylist.name || "歌单") + "」" + count + " 首";
      playlistUrl = "";
      log("ui: playlist " + openPlaylist.id + " -> " + count + " track(s)");
    }
    if (view === "music") renderMusic();
  }

  function applyMusicPlaylists(message) {
    savedPlaylists = message.playlists || [];
    if (openPlaylist && !savedPlaylists.some(function (row) { return row.id === openPlaylist.id; }))
      openPlaylist = null;        // 被删掉的那个正好摊开着
    log("ui: saved playlists " + savedPlaylists.length);
    if (view === "music") renderMusic();
  }

  function applyMusicFavorites(message) {
    favorites = message.tracks || [];
    log("ui: favorites " + favorites.length);
    if (view === "music") { renderMusic(); paintPlayerHeart(); }
    else paintPlayerHeart();
  }

  /** 播放页那颗心：收藏状态一变就地改，不整页重画（不然歌词会滚回去）。 */
  function paintPlayerHeart() {
    var heart = document.querySelector("[data-fav-now]");
    if (!heart) return;
    var on = !!S.music.track && isFavorite(S.music.track);
    heart.classList.toggle("on", on);
    heart.title = on ? "从「我的喜欢」里去掉" : "加进「我的喜欢」";
  }

  function applyMusicCharts(message) {
    charts = message.charts || [];
    // 空的只说明边车还没起来：下次进音乐页再问一遍，不然这一排按钮永远不出现。
    chartsAsked = charts.length > 0;
    log("ui: charts " + charts.length);
    if (view === "music") renderMusic();
  }

  /** 榜单到手：内核已经把队列换成这份榜单并从第一首放起来了，页面直接去播放页。 */
  function applyMusicChart(message) {
    chartBusy = null;
    var chart = message.chart || {};
    if (message.error) {
      // 取失败：内核那边已经弹过提示了，这儿只把「正在取…」换成原因。
      chartNote = "没拿到歌：" + message.error;
      log("ui: chart failed: " + message.error);
      if (view === "music") renderMusic();
      return;
    }
    chartNote = "";
    log("ui: chart \"" + (chart.name || "") + "\" -> " + ((chart.tracks || []).length) + " track(s)");
    view = "player";
    renderAll();
  }

  /** 歌词文档（和桌面那层同一份 LyraDoc）：播放页拿着它按位置高亮。 */
  // 歌词换源：chip 直接发；输入框 + 「换」发指定值。换源会让内核重取歌词再推回来。
  document.addEventListener("click", function (event) {
    var chip = event.target.closest("[data-lsrc]");
    if (chip) {
      lyricSrcPick = chip.getAttribute("data-lsrc") || "";
      send({ cmd: "lyricSource", value: lyricSrcPick });
      if (view === "player") renderPlayer();
      return;
    }
    var pchip = event.target.closest("[data-psrc]");
    if (pchip) { send({ cmd: "playSource", value: pchip.getAttribute("data-psrc") || "" }); return; }
    var apply = event.target.closest("[data-lsrc-apply]");
    if (apply) {
      var input = $("lsQs");
      var value = ((input && input.value) || "").trim();
      if (!value) { toast("先粘汽水链接或 ID", "warn"); return; }
      send({ cmd: "lyricSource", value: value });
      return;
    }
    var expBtn = event.target.closest("[data-lyric-export]");
    if (expBtn && !expBtn.disabled) {
      send({ cmd: "lyricExport", format: expBtn.getAttribute("data-lyric-export") || "lrc" });
      return;
    }
    var impBtn = event.target.closest("[data-lyric-import]");
    if (impBtn && !impBtn.disabled) {
      send({ cmd: "lyricManualImport" });
      return;
    }
    var resetBtn = event.target.closest("[data-lyric-reset]");
    if (resetBtn && !resetBtn.disabled) {
      send({ cmd: "lyricManualReset" });
      return;
    }
    var dlQ = event.target.closest("[data-dl-quality]");
    if (dlQ) {
      dlQuality = dlQ.getAttribute("data-dl-quality") || "320k";
      if (view === "player") renderPlayer();
      else if (view === "music") renderMusic();
      return;
    }
    var dlBtn = event.target.closest("[data-audio-download]");
    if (dlBtn && !dlBtn.disabled) {
      send({ cmd: "musicDownload", quality: dlQuality });
      return;
    }
    var dlCancel = event.target.closest("[data-audio-download-cancel]");
    if (dlCancel) {
      send({ cmd: "musicDownloadCancel" });
      return;
    }
    var openLocalBtn = event.target.closest("[data-local-audio-open]");
    if (openLocalBtn) {
      send({ cmd: "music", action: "openLocal" });
      return;
    }
    var playDlBtn = event.target.closest("[data-local-audio-path]");
    if (playDlBtn) {
      send({ cmd: "music", action: "openLocal", path: playDlBtn.getAttribute("data-local-audio-path") || "" });
    }
  });

  function applyDownloadState(message) {
    var wasActive = !!downloadState.active;
    var prevLast = downloadState.lastPath || "";
    downloadState = {
      active: !!message.active,
      trackKey: message.trackKey || "",
      name: message.name || "",
      quality: message.quality || dlQuality,
      bytes: message.bytes || 0,
      total: message.total || 0,
      percent: typeof message.percent === "number" ? message.percent : -1,
      status: message.status || "",
      lastPath: message.lastPath || "",
      lastName: message.lastName || ""
    };
    if (view !== "player") return;
    var statusEl = $("dlStatus");
    if (wasActive && downloadState.active && statusEl && prevLast === downloadState.lastPath) {
      statusEl.textContent = downloadState.status || "下载中…";
      return;
    }
    renderPlayer();
  }

  function applyLyricDoc(message) {
    lyricSrcPick = null;
    lyricDoc = message.doc || null;
    lyricShown = -2;
    var count = (lyricDoc && lyricDoc.lines && lyricDoc.lines.length) || 0;
    log("ui: lyric doc " + count + " line(s)");
    if (view === "player") renderPlayer();
    else if (view === "music") renderMusic();
  }

  // ------------------------------------------------------------------ lyrics library view (M18)

  /** payload 里的动画库那一块：没起来也给一份空壳，页面不用到处判空。 */
  function lyricLibrary() {
    var lyric = S.settings.lyric || {};
    return lyric.library || { enabled: true, folder: "", entries: [], defaultId: "", currentId: "", matchedBy: "" };
  }

  function lyricEntries() { return lyricLibrary().entries || []; }

  function lyricEntry(id) {
    if (!id) return null;
    var list = lyricEntries();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /** 选中的那一条：用户点过的 → 当前匹配到的 → 默认动画 → 第一份。 */
  function lyricSelectedEntry() {
    var library = lyricLibrary();
    var one = lyricEntry(lyricSelected);
    if (one) return one;
    return lyricEntry(library.currentId) || lyricEntry(library.defaultId) || lyricEntries()[0] || null;
  }

  function lyricSourceLabel(entry) {
    if (!entry) return "";
    if (entry.source === "ai") return "AI 写的";
    if (entry.source === "template") return "模板";
    if (entry.source === "import") return "导入的";
    return "老的";
  }

  /** payload 的 matchedBy -> 人话。 */
  function lyricMatchLabel(by) {
    if (by === "bound") return "按绑定";
    if (by === "title") return "按歌名";
    if (by === "default") return "默认动画";
    return "内置";
  }

  function sizeText(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
    return (n / 1024).toFixed(1) + " KB";
  }

  function dayText(ms) {
    var n = Number(ms) || 0;
    if (!n) return "—";
    var d = new Date(n);
    if (isNaN(d.getTime())) return "—";
    var pad = function (v) { return (v < 10 ? "0" : "") + v; };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  // M29 · 情绪画像：来源人话 / 秒数显示 / 手改表单收口。
  function moodSourceLabel(source) {
    if (source === "pass1") return "模型分析";
    if (source === "heuristic") return "启发式回落";
    if (source === "manual") return "手改";
    return String(source || "");
  }

  function moodSecText(value) {
    var n = Number(value) || 0;
    return String(Math.round(n * 10) / 10);
  }

  /** 手改表单 -> 整份 mood（只动 label/明暗/唤醒/三色/各段强度；段时间与母题原样保留）。 */
  function buildMoodEdit(entry) {
    var mood = entry && entry.mood;
    if (!mood) return null;
    var val = function (id) { var el = $(id); return el ? el.value.trim() : ""; };
    var label = val("lybMoodLabel");
    if (!label) return null;
    var num01 = function (text, fallback) {
      var n = Number(text);
      return isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
    };
    var palette = [];
    for (var i = 0; i < 3; i++) {
      var c = val("lybMoodColor" + i).toLowerCase();
      if (/^#[0-9a-f]{3}$/.test(c)) {
        c = "#" + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2) + c.charAt(3) + c.charAt(3);
      }
      if (!/^#[0-9a-f]{6}$/.test(c)) return null;
      palette.push(c);
    }
    var sections = (mood.sections || []).map(function (s, idx) {
      return { name: s.name, start: s.start, end: s.end, intensity: num01(val("lybMoodInt" + idx), s.intensity) };
    });
    var built = {
      label: label,
      valence: num01(val("lybMoodValence"), mood.valence),
      arousal: num01(val("lybMoodArousal"), mood.arousal),
      palette: palette,
      sections: sections,
      motifs: mood.motifs || []
    };
    if (mood.labelEn) built.labelEn = mood.labelEn;
    if (mood.basis) built.basis = mood.basis;
    if (mood.bpm) built.bpm = mood.bpm;
    return built;
  }

  // M20 · 预览缩略图：图走单独的 lyricThumb 消息（data URI 大，不进整包 state），
  // 行上的 thumbState 字段负责徽标；两者都认，谁先到都不闪错。
  function lyricThumbOf(entry) {
    var one = lyricThumbs[entry.id];
    if (one && one.state === "ok" && one.thumb) return one.thumb;
    return null;
  }

  function lyricThumbError(entry) {
    var one = lyricThumbs[entry.id];
    if (one && one.state === "failed") return one.error || "原因见日志";
    if (entry.thumbState === "failed") return entry.thumbError || "原因见日志";
    return null;
  }

  function applyLyricThumb(message) {
    if (!message || !message.id) return;
    lyricThumbs[message.id] = {
      state: message.state, sha256: message.sha256,
      thumb: message.thumb, error: message.error
    };
    if (view === "lyrics") renderLyrics();
  }

  /** 列表里一行：文件名、来源/模型/绑定几首/大小，右边是「当前 / 默认 / 文件不在了」。 */
  function lyricRowHtml(entry, library, selectedId) {
    var flags = "";
    if (entry.id === library.currentId) flags += '<span class="lyb-flag on">当前</span>';
    if (entry.id === library.defaultId) flags += '<span class="lyb-flag def">默认</span>';
    if (entry.missing) flags += '<span class="lyb-flag warn">文件不在了</span>';
    // M29：情绪画像徽标（label 可点进详情看全份；手改/重新分析在详情里）。
    if (entry.mood && entry.mood.label) {
      flags += '<span class="lyb-flag mood" title="情绪画像：' + esc(entry.mood.label) +
        (entry.mood.source ? "（" + esc(moodSourceLabel(entry.mood.source)) + "）" : "") + '">' +
        esc(entry.mood.label) + "</span>";
    }
    // M20：拍失败要显式说出来（徽标 + 悬停原因），不塞空白图假装没事。
    var thumbFail = lyricThumbError(entry);
    if (thumbFail) flags += '<span class="lyb-flag warn" title="' + esc(thumbFail) + '">预览失败</span>';
    var bound = (entry.bound || []).length;
    var sub = lyricSourceLabel(entry) + (entry.source === "ai" && entry.model ? " · " + entry.model : "") +
      (bound ? " · 绑了 " + bound + " 首" : "") + " · " + sizeText(entry.size);
    var initial = String(entry.songTitle || entry.file || "?").replace(/\.js$/i, "").charAt(0);
    // M20：有缩略图就直接看画面，没有才退回文件名首字。
    var thumb = lyricThumbOf(entry);
    var avatar = thumb
      ? '<span class="lyb-avatar has-img"><img src="' + thumb + '" alt=""></span>'
      : '<span class="lyb-avatar" style="' + placeholderStyle(entry.file) + '">' + esc(initial) + "</span>";
    return '<div class="lyb-row' + (entry.id === selectedId ? " selected" : "") + '"' +
      ' data-lyb="select" data-lyric-id="' + esc(entry.id) + '" title="' + esc(entry.file) + '">' +
      avatar +
      '<div class="lyb-txt"><b>' + esc(entry.file) + "</b><span>" + esc(sub) + "</span></div>" +
      '<div class="lyb-flags">' + flags + "</div></div>";
  }

  /** 右边详情：键值表 + 绑定（每个都能点掉）+ 一组按钮（绑到这首歌 / 设默认 / 改名 / 移除）。 */
  function lyricDetailHtml(entry, library) {
    var folder = library.folder || "";
    if (!entry) {
      return '<div class="lyb-detail"><div class="lyb-empty">还没有动画。先用「选择文件…」「用模板做一份」或「AI 写一版」弄一份，再来这儿管' +
        "：绑定、设默认、改名、移除都在这儿。</div>" +
        '<div class="lyb-actions">' +
          '<button class="btn ghost tiny" data-lyb="import">导入一份…</button>' +
          '<button class="btn ghost tiny" data-lyb="rebuild">整理索引</button>' +
          (folder ? '<button class="btn ghost tiny" data-open="' + esc(folder) + '">打开文件夹</button>' : "") +
        "</div></div>";
    }

    var isCurrent = entry.id === library.currentId;
    var isDefault = entry.id === library.defaultId;
    var playing = !!S.music.track;

    var kv = "";
    function row(name, value) {
      kv += "<em>" + esc(name) + "</em><span>" + value + "</span>";
    }
    row("文件", esc(entry.file) + (entry.missing ? ' <b class="lyb-warn-inline">（文件不在了）</b>' : ""));
    row("歌名", esc(entry.songTitle || "—") + (entry.songArtist ? " · " + esc(entry.songArtist) : ""));
    row("来源", esc(lyricSourceLabel(entry)) + (entry.model ? " · " + esc(entry.model) : ""));
    row("大小", esc(sizeText(entry.size)) + " · " + esc(dayText(entry.updatedAt || entry.createdAt)));
    row("正在放", playing
      ? (isCurrent ? esc(lyricMatchLabel(library.matchedBy)) + "匹配到这一份" : "没在用（这一份不是这首的）")
      : "还没在放歌");
    row("默认", isDefault ? "是：没有专属动画的歌都用它" : (library.defaultId ? "不是" : "还没设"));

    var mood = entry.mood || null;
    var moodCard = "";
    if (mood) {
      var palette = mood.palette || [];
      var swatches = palette.map(function (c) {
        return '<div class="lyb-swatch-chip"><span class="lyb-swatch" style="background:' + esc(c) +
          '" title="' + esc(c) + '"></span><em class="mono">' + esc(c) + "</em></div>";
      }).join("");
      var sections = mood.sections || [];
      var secBars = sections.length
        ? '<div class="lyb-sec-bars">' + sections.map(function (s) {
            var inten = Math.max(0, Math.min(1, Number(s.intensity) || 0));
            var pct = Math.max(8, Math.round(inten * 100));
            return '<div class="lyb-sec-item" title="' + esc(s.name + " " + moodSecText(s.start) + "–" + moodSecText(s.end) + "s · ×" + s.intensity) + '">' +
              '<div class="lyb-sec-top"><span>' + esc(s.name) + '</span><em class="mono">×' + esc(String(s.intensity)) + "</em></div>" +
              '<div class="lyb-sec-track"><span class="lyb-sec-fill" style="width:' + pct + '%"></span></div>' +
              '<div class="lyb-sec-time mono">' + esc(moodSecText(s.start)) + "–" + esc(moodSecText(s.end)) + "s</div>" +
              "</div>";
          }).join("") + "</div>"
        : "";
      var motifs = (mood.motifs || []).length
        ? '<div class="lyb-motif-row">' + mood.motifs.map(function (m) {
            return '<span class="lyb-motif" title="' + esc(m.visual || "") + '">' + esc(m.keyword) + "</span>";
          }).join("") + "</div>"
        : "";
      moodCard = '<div class="lyb-mood-panel">' +
        '<div class="lyb-mood-head">' +
          '<b class="lyb-mood-label">' + esc(mood.label) + "</b>" +
          (mood.labelEn ? '<span class="lyb-mood-en">' + esc(mood.labelEn) + "</span>" : "") +
          '<span class="lyb-mood-metrics">明暗 ' + esc(String(mood.valence)) + " · 唤醒 " + esc(String(mood.arousal)) + "</span>" +
          (mood.source ? '<span class="lyb-mood-src">' + esc(moodSourceLabel(mood.source)) + "</span>" : "") +
        "</div>" +
        (swatches ? '<div class="lyb-swatches">' + swatches + "</div>" : "") +
        secBars +
        motifs +
        "</div>";
    } else {
      row("情绪画像", "还没分析（点下面「重新分析情绪」，或开着 llm_mood_pass 让 AI 写一版）");
    }

    var techKv = "";
    function techRow(name, value) {
      techKv += "<em>" + esc(name) + "</em><span class=\"mono\">" + value + "</span>";
    }
    if (entry.sha256) techRow("文件哈希", esc(String(entry.sha256).slice(0, 12)));
    if (entry.scriptSha256) techRow("正文哈希", esc(String(entry.scriptSha256).slice(0, 12)));
    if (entry.contract) techRow("契约", esc(entry.contract));
    if (entry.style) techRow("风格", esc(entry.style));
    if (entry.styleTier) techRow("风格档", esc(entry.styleTier) + "（M23 自动挑风格的候选标记）");
    if (entry.audioReactive > 0) techRow("音频强度", esc(String(entry.audioReactive)) + "（M23 分析驱动，1=原样）");
    if (mood && mood.basis) techRow("画像依据", esc(mood.basis));
    if (mood && entry.moodAt) techRow("画像时间", esc(dayText(entry.moodAt)));
    var techDetails = techKv
      ? '<details class="lyb-tech"><summary>技术详情（SHA256 / 契约 / 风格参数）</summary>' +
          '<div class="lyb-kv lyb-kv-tech">' + techKv + "</div></details>"
      : "";

    var binds = (entry.bound || []).length
      ? '<div class="lyb-binds">' + entry.bound.map(function (key) {
          return '<span class="lyb-bind">' + esc(key) +
            '<button data-lyb="unbind" data-track="' + esc(key) + '" title="解绑 ' + esc(key) + '">×</button></span>';
        }).join("") + "</div>"
      : '<div class="lyb-binds"><span class="lyb-bind muted">还没绑任何歌：放那首歌的时候按下面的「绑到正在放的这首歌」</span></div>';

    var actions = '<div class="lyb-actions">' +
      '<button class="btn tiny" data-lyb="bind"' + (playing ? "" : " disabled") +
        ' title="' + (playing ? "把这份动画绑到正在放的这首歌上" : "先在音乐页放一首歌") + '">绑到正在放的这首歌</button>' +
      (isDefault
        ? '<button class="btn ghost tiny" data-lyb="undefault">取消默认</button>'
        : '<button class="btn ghost tiny" data-lyb="default">设为默认动画</button>') +
      (entry.source === "ai" && !entry.missing
        ? '<button class="btn ghost tiny" data-lyb="regen">让 AI 重写这一份</button>' : "") +
      // M29：画像三件事——显示 / 手改 / 重新分析（重跑 Pass 1）。
      (mood ? '<button class="btn ghost tiny" data-lyb="mood-edit">' +
        (lyricMoodEdit === entry.id ? "收起手改" : "手改画像") + "</button>" : "") +
      '<button class="btn ghost tiny" data-lyb="mood-reanalyse" title="重跑 Pass 1：按歌词与音频摘要重新估一份画像">重新分析情绪</button>' +
      '<button class="btn ghost tiny" data-lyb="remove">移除（移到 removed\\）</button>' +
      "</div>";

    // M29：手改表单——只动情绪词/明暗/唤醒/三色/各段强度；保存只更新画像，不重写动画。
    var moodEdit = "";
    if (mood && lyricMoodEdit === entry.id) {
      var moodColors = mood.palette || ["", "", ""];
      moodEdit = '<div class="lyb-mood-edit">' +
        '<label>情绪词<input id="lybMoodLabel" value="' + esc(mood.label) + '" autocomplete="off"></label>' +
        '<label>明暗 0–1<input id="lybMoodValence" value="' + esc(String(mood.valence)) + '" autocomplete="off"></label>' +
        '<label>唤醒 0–1<input id="lybMoodArousal" value="' + esc(String(mood.arousal)) + '" autocomplete="off"></label>' +
        moodColors.map(function (c, i) {
          return '<label>色 ' + (i + 1) + '<input id="lybMoodColor' + i + '" value="' + esc(c) + '" autocomplete="off"></label>';
        }).join("") +
        (mood.sections || []).map(function (s, i) {
          return '<label>' + esc(s.name) + ' 强度<input id="lybMoodInt' + i + '" value="' + esc(String(s.intensity)) + '" autocomplete="off"></label>';
        }).join("") +
        '<div class="lyb-mood-edit-actions">' +
          '<button class="btn tiny" data-lyb="mood-save">保存画像</button>' +
          '<button class="btn ghost tiny" data-lyb="mood-edit">收起</button>' +
        "</div>" +
        '<span class="lyb-mood-note">段时间与母题原样保留；保存只更新画像（标「手改」），不重写动画。</span>' +
        "</div>";
    }

    var renameText = lyricRename !== null ? lyricRename : (entry.songTitle || "");
    var rename = '<div class="lyb-rename">' +
      '<input id="lybRename" value="' + esc(renameText) + '" placeholder="改成歌名，文件跟着改名" autocomplete="off">' +
      '<button class="btn tiny" data-lyb="rename">改名</button></div>';

    // M20：详情顶部放 16:9 预览舞台；拍失败就把原因写明。
    var detailThumb = lyricThumbOf(entry);
    var detailFail = lyricThumbError(entry);
    var preview = detailThumb
      ? '<div class="lyb-preview lyb-stage"><img src="' + detailThumb + '" alt="预览"></div>'
      : (detailFail
        ? '<div class="lyb-preview lyb-stage"><span class="fail">预览失败：' + esc(detailFail) + "</span></div>"
        : '<div class="lyb-preview lyb-stage"><div class="lyb-stage-empty">' + placeholder(entry.file, "web") +
          '<span class="lyb-stage-caption">等待生成预览或播放触发</span></div></div>');

    return '<div class="lyb-detail">' +
      "<h2>" + esc(entry.file) + "</h2>" +
      preview +
      moodCard +
      '<div class="lyb-kv">' + kv + "</div>" +
      binds + actions + rename + moodEdit + techDetails +
      "</div>";
  }

  function renderLyrics() {
    var library = lyricLibrary();
    var entries = lyricEntries();
    var needle = (query || "").toLowerCase();
    var shown = entries.filter(function (entry) {
      if (!needle) return true;
      var hay = [entry.file, entry.songTitle, entry.songArtist, entry.model, (entry.bound || []).join(" ")]
        .join(" ").toLowerCase();
      return hay.indexOf(needle) >= 0;
    });
    var selected = lyricSelectedEntry();
    if (selected && shown.indexOf(selected) < 0) selected = shown[0] || null;
    var playing = S.music.track;
    var defaultEntry = lyricEntry(library.defaultId);

    var head = '<div class="lyb-head">' +
      "<span>" + entries.length + " 份动画" + (needle ? " · 匹配 " + shown.length : "") + "</span>" +
      "<span>默认：" + esc(defaultEntry ? defaultEntry.file : "没设（没有专属动画的歌用内置）") + "</span>" +
      "<span>" + (library.enabled === false ? "库关着：ini 里 lyric_library=0"
        : playing ? "正在放：" + esc(playing.name || playing.id) + " · " + esc(lyricMatchLabel(library.matchedBy))
          : "还没在放歌") + "</span>" +
      "</div>";

    var tools = '<div class="lyb-tools">' +
      '<button class="btn ghost tiny" data-lyb="import">导入…</button>' +
      '<button class="btn ghost tiny" data-lyb="rebuild">整理索引</button>' +
      (library.folder
        ? '<button class="btn ghost tiny icon" data-open="' + esc(library.folder) + '" title="打开放动画的文件夹">' +
          '<svg viewBox="0 0 24 24"><path d="M3 7.5h6l2 2.5h10v9.5H3z"/></svg></button>' : "") +
      "</div>";

    var rows = shown.length
      ? shown.map(function (entry) { return lyricRowHtml(entry, library, selected ? selected.id : ""); }).join("")
      : '<div class="lyb-empty-row">' + (entries.length
          ? "没有匹配「" + esc(query) + "」的动画" : "还没有动画：去设置页弄一份，或者在这儿导入") + "</div>";

    $("content").innerHTML = musicSubTabsHtml("lyrics") + head + '<div class="lyb">' +
      '<div class="lyb-list">' + tools + '<div class="lyb-rows">' + rows + "</div></div>" +
      lyricDetailHtml(selected, library) + "</div>";
  }

  /** 正在播放页那一行「这首歌的动画」（M18）：哪一份、怎么匹配上的、写一版 / 换个默认。 */
  function lyricOwnBar() {
    var library = lyricLibrary();
    var entry = lyricEntry(library.currentId);
    var text = entry
      ? "<b>" + esc(entry.file) + "</b>（" + esc(lyricMatchLabel(library.matchedBy)) + "）"
      : "内置渲染器（这首歌没有专属动画）";
    // M23：分析驱动自动风格挑过这份时，把判断依据亮出来（tier × 强度）。
    var auto = (S.settings.lyric && S.settings.lyric.autoStyle) || null;
    if (auto && auto.tier) text += ' · <span title="' + esc(auto.reason || "") + '">自动风格 ' +
      esc(auto.tier) + " ×" + esc(String(auto.intensity)) + "</span>";
    return '<div class="own-anim">' +
      '<span class="oa-title">这首歌的动画</span>' +
      '<span class="oa-text">' + text + "</span>" +
      '<button class="btn ghost tiny" data-cmd="lyricAi">为这首歌写一版</button>' +
      '<button class="btn ghost tiny" data-view="lyrics">换个默认</button>' +
      "</div>";
  }

  // ------------------------------------------------------------------ render

  function renderContent() {
    // 设置/桌面/AI 工作台沿用全宽对称容器 class，其余视图不受影响。
    var box = $("content");
    if (box) {
      if (view === "settings" || view === "desktop" || view === "ai") box.classList.add("settings");
      else box.classList.remove("settings");
    }
    if (view === "library") renderLibrary();
    else if (view === "playlist") renderPlaylist();
    else if (view === "music") renderMusic();
    else if (view === "player") renderPlayer();
    else if (view === "lyrics") renderLyrics();
    else if (view === "desktop") renderDesktop();
    else if (view === "ai") renderAiWorkbench();
    else renderSettings();
  }

  function renderAll() {
    applyMoodAccent();
    applyWindowTransparency();
    updateAmbientBackdrop();
    renderHeader();
    renderRail();
    renderWindowState(!!S.status.maximized);
    renderContent();
    renderSide();
    renderMiniPlayer();
  }

  function applyState(state) {
    var scrollTop = $("content").scrollTop;
    var hadItems = S.items.length;

    S.items = state.items || [];
    S.current = state.current;
    S.paused = !!state.paused;
    S.playlist = state.playlist || S.playlist;
    S.settings = state.settings || S.settings;
    S.status = state.status || S.status;
    S.folders = state.folders || [];
    if (state.music) {
      S.music = state.music;
      // 整页快照也是权威消息（H9 重载后第一份）：基准吸附，别从 0 插值。
      seekHold = null;
      setTickBase(S.music.positionMs, S.music.playing);
    }
    if (state.properties) S.properties = state.properties;
    if (state.lx) S.lx = state.lx;

    if (!selectedId && S.current) selectedId = S.current;
    if (selectedId && !itemById(selectedId)) selectedId = S.current;

    renderAll();
    applyMotion();   // M34：uiMotion 随 state 到达（按钮点击/重启恢复都走这里）
    $("content").scrollTop = scrollTop;
    if (!hadItems && S.items.length) log("ui: library loaded " + S.items.length + " item(s)");
    if (host && !miniGeomLogged) setTimeout(reportMiniGeometry, 250);
  }

  function applyStatus(status) {
    S.status = status || S.status;
    S.paused = !!S.status.paused;
    if (typeof status.current !== "undefined") S.current = status.current;
    if (S.settings && typeof status.wallpaperAudioMuteReason === "string") {
      S.settings.wallpaperAudioMuteReason = status.wallpaperAudioMuteReason;
    }
    renderRail();
    renderHeader();
    renderWindowState(!!S.status.maximized);
    updateAmbientBackdrop();
    applyMoodAccent();
    applyPanelTextShadow();
    if (view === "settings" || view === "desktop") renderContent();
    if (view === "library") {
      document.querySelectorAll(".card").forEach(function (card) {
        var isCurrent = card.dataset.card === S.current;
        var thumb = card.querySelector(".thumb");
        var badge = thumb.querySelector(".using");
        if (isCurrent && !badge) {
          var span = document.createElement("span");
          span.className = "using";
          span.textContent = "正在使用";
          thumb.appendChild(span);
        } else if (!isCurrent && badge) {
          badge.remove();
        }
      });
    }
    if (S.status.current !== undefined && S.status.current !== selectedId && !selectedId) selectedId = S.status.current;
    renderSide();
  }

  // 内核探测回来：这个视频是什么编码、多长、坏没坏（M28）。
  function applyProbe(probe) {
    if (!probe || !probe.id) return;
    probes[probe.id] = probe;
    log("ui: probe " + probe.id.split(/[\\/]/).pop() + " -> " + (probe.codecLabel || "?")
      + (probe.durationMs ? " · " + durationLabel(probe.durationMs) : ""));
    if (probe.id === selectedId) renderSide();
  }

  function applyLxState(message) {
    lxLoaded = message.loaded || [];
    lxNote = message.error || "";
    log("ui: lx loaded " + lxLoaded.length + (lxNote ? " (" + lxNote + ")" : ""));
    if (view === "settings") renderContent();
  }

  function applyThumb(message) {
    var item = itemById(message.id);
    if (!item || !message.thumb) return;
    item.thumb = message.thumb;
    var card = document.querySelector('[data-card="' + CSS.escape(item.id) + '"] .thumb');
    if (card) {
      var placeholderEl = card.querySelector(".placeholder");
      if (placeholderEl) {
        var img = document.createElement("img");
        img.src = message.thumb;
        img.alt = "";
        placeholderEl.replaceWith(img);
      }
      var first = card.firstElementChild;
      if (first && first.tagName === "IMG" && first.src !== message.thumb) first.src = message.thumb;
    }
    if (item.id === S.current) {
      updateAmbientBackdrop();
      applyMoodAccent();
      applyPanelTextShadow();
    }
  }

  // ------------------------------------------------------------------ events

  var SIMPLE_CMDS = {
    addFolder: 1,
    rescan: 1,
    openLog: 1,
    openWallpapers: 1,
    retryAttach: 1,
    quit: 1,
    lyricPick: 1,
    lyricTemplate: 1,
    desktopIconsToggle: 1
  };

  document.addEventListener("click", function (event) {
    var target = event.target.closest("[data-view],[data-card],[data-filter],[data-cmd],[data-music],[data-music-source],[data-music-discover],[data-music-tab],[data-music-play],[data-pl-add],[data-pl-remove],[data-pl-up],[data-pl-down],[data-pl-apply],[data-lx],[data-lx-remove],[data-open],[data-dl-index],[data-fav-index],[data-fav-now],[data-sp-open],[data-sp-del],[data-sp-edit],[data-sp-rename-ok],[data-sp-rename-cancel],[data-pl-close],[data-chart],[data-line],[data-lyric-follow],[data-regenerate],[data-lyb],[data-desk-mode],[data-ai-preset],[data-ai-open-lyric]");
    if (!target) return;

    if (target.dataset.deskMode) {
      var mode = target.dataset.deskMode;
      S.settings.taskbarMode = mode;
      send({ cmd: "setting", key: "taskbarMode", value: mode });
      if (view === "desktop") renderDesktop();
      return;
    }

    if (target.dataset.aiPreset) {
      var preset = target.dataset.aiPreset;
      llmAi();
      if (llmDraft) llmDraft.hint = preset;
      send({ cmd: "llmHint", hint: preset });
      toast("已填入风格要求");
      if (view === "ai") renderAiWorkbench();
      return;
    }

    if (target.dataset.aiOpenLyric) {
      lyricSelected = target.dataset.aiOpenLyric;
      lyricRename = null;
      lyricMoodEdit = null;
      view = "lyrics";
      renderAll();
      return;
    }

    if (target.dataset.lyb) {
      var lby = target.dataset.lyb;
      if (lby === "select") {
        lyricSelected = target.dataset.lyricId || "";
        lyricRename = null;
        lyricMoodEdit = null;
        renderLyrics();
        return;
      }
      if (lby === "import") { send({ cmd: "libraryImport" }); log("ui: libraryImport"); return; }
      if (lby === "rebuild") { send({ cmd: "libraryRebuild" }); log("ui: libraryRebuild"); return; }
      var one = lyricSelectedEntry();
      if (!one) return;
      if (lby === "bind") {
        send({ cmd: "libraryBind", id: one.id });
        log("ui: libraryBind " + one.file);
      } else if (lby === "unbind") {
        send({ cmd: "libraryUnbind", id: one.id, trackKey: target.dataset.track || "" });
        log("ui: libraryUnbind " + one.file + " " + (target.dataset.track || ""));
      } else if (lby === "default") {
        send({ cmd: "libraryDefault", id: one.id });
        log("ui: libraryDefault " + one.file);
      } else if (lby === "undefault") {
        send({ cmd: "libraryDefault", id: "" });
        log("ui: libraryDefault (none)");
      } else if (lby === "rename") {
        var input = $("lybRename");
        var text = input ? input.value.trim() : "";
        if (!text) { toast("名字不能是空的"); return; }
        send({ cmd: "libraryRename", id: one.id, name: text });
        log("ui: libraryRename " + one.file + " -> " + text);
        lyricRename = null;
      } else if (lby === "remove") {
        send({ cmd: "libraryRemove", id: one.id });
        log("ui: libraryRemove " + one.file);
        lyricSelected = "";
        lyricRename = null;
        lyricMoodEdit = null;
      } else if (lby === "mood-edit") {
        // M29：展开/收起手改表单（只改画像元数据，不重写动画）。
        lyricMoodEdit = lyricMoodEdit === one.id ? null : one.id;
        renderLyrics();
      } else if (lby === "mood-reanalyse") {
        send({ cmd: "libraryMoodReanalyse", id: one.id });
        log("ui: libraryMoodReanalyse " + one.file);
      } else if (lby === "mood-save") {
        var built = buildMoodEdit(one);
        if (!built) { toast("画像没保存：情绪词不能为空，三个色值都要是 #rrggbb"); return; }
        send({ cmd: "libraryMoodSet", id: one.id, mood: built });
        log("ui: libraryMoodSet " + one.file);
        lyricMoodEdit = null;
      } else if (lby === "regen") {
        var regen = llmDraft || {};
        send({
          cmd: "libraryRegenerate", id: one.id,
          provider: regen.provider || "", base: regen.base || "",
          model: regen.model || "", key: regen.key || "", hint: regen.hint || ""
        });
        log("ui: libraryRegenerate " + one.file);
      }
      return;
    }

    if (target.dataset.chart) {
      resolveChart(target.dataset.chartSource, target.dataset.chart, target.textContent);
      return;
    }

    if (target.dataset.view) {
      view = target.dataset.view;
      renderAll();
      if (view === "music" && !musicPlatforms.length) askPlatforms();
      if (view === "music") askLists();
      if (view === "settings") send({ cmd: "lx", action: "list" });
      return;
    }

    // 手动滚过歌词之后点「回到正在唱的那句」：重新跟着唱。
    if (target.dataset.lyricFollow) {
      lyricFollow = true;
      if (target.classList.contains("lyrics-back")) target.remove();
      updateLyrics(true);
      log("ui: lyric follow resumed");
      return;
    }

    // 点歌词里的一句：直接跳到那句的时间点。
    if (target.dataset.line !== undefined) {
      var lines = lyricsOf();
      var line = lines[parseInt(target.dataset.line, 10)];
      if (!line) return;
      seekMs((Number(line.start) || 0) * 1000);
      lyricFollow = true;                       // 手点了就说明又想跟着唱了
      var backTo = document.querySelector(".lyrics-back");
      if (backTo) backTo.remove();
      log("ui: seek to line " + target.dataset.line + " @" + Math.round((Number(line.start) || 0) * 1000) + "ms");
      return;
    }

    // 正在播放页那颗心：收藏的是「现在放的这一首」。
    if (target.dataset.favNow) {
      var nowTrack = S.music.track;
      if (!nowTrack) return;
      var dropNow = isFavorite(nowTrack);
      send({
        cmd: "music", action: "favoriteToggle",
        source: nowTrack.source || "", id: nowTrack.id || "",
        name: nowTrack.name || "", singer: nowTrack.singer || "",
        album: nowTrack.album || "", durationMs: nowTrack.durationMs || 0,
        remove: dropNow
      });
      log("ui: favorite " + (dropNow ? "remove " : "add ") + trackKey(nowTrack));
      return;
    }

    // 歌单改名：✎ 变输入框，✓ / × 收工。
    if (target.dataset.spEdit) {
      renamingId = target.dataset.spEdit;
      renamingText = "";
      for (var p = 0; p < savedPlaylists.length; p++)
        if (savedPlaylists[p].id === renamingId) renamingText = savedPlaylists[p].name || "";
      renderMusic();
      return;
    }
    if (target.dataset.spRenameOk) { confirmRename(); return; }
    if (target.dataset.spRenameCancel) {
      renamingId = null;
      renamingText = "";
      renderMusic();
      return;
    }

    if (target.dataset.musicSource) {
      musicSource = target.dataset.musicSource;
      musicResults = [];          // the old list belongs to the old platform
      musicNote = "";
      renderMusic();
      return;
    }

    if (target.dataset.musicDiscover) {
      musicDiscoverTab = target.dataset.musicDiscover;
      renderMusic();
      return;
    }

    if (target.dataset.musicTab) {
      musicListTab = target.dataset.musicTab;
      renderMusic();
      return;
    }

    if (target.dataset.filter) {
      filter = target.dataset.filter;
      renderContent();
      return;
    }

    if (target.dataset.card) {
      selectedId = target.dataset.card;
      if (view !== "library") {
        view = "library";
        renderAll();
      } else {
        document.querySelectorAll(".card").forEach(function (el) {
          el.classList.toggle("selected", el.dataset.card === selectedId);
        });
        renderSide();
      }
      return;
    }

    if (target.dataset.cmd) {
      var cmd = target.dataset.cmd;
      if (cmd === "lyricAi") {
        // 一起把这几格的值发过去：按下去这一刻页面上的值就是用户想要的值。
        var llm = readLlmPayload();
        var track = S.music.track || {};
        send({
          cmd: "lyricAi",
          provider: llm.provider,
          base: llm.base,
          model: llm.model,
          moodModel: llm.moodModel,
          key: llm.key,
          hint: llm.hint,
          songName: track.name || "",
          songSinger: track.singer || ""
        });
        log("ui: lyricAi model=" + (llm.model || "?") + " song=" + (track.name || "-"));
        return;
      }
      if (cmd === "lyricMoodTemplate") {
        var mtTrack = S.music.track || {};
        send({
          cmd: "lyricMoodTemplate",
          songName: mtTrack.name || "",
          songSinger: mtTrack.singer || ""
        });
        log("ui: lyricMoodTemplate song=" + (mtTrack.name || "-"));
        return;
      }
      if (cmd === "llmModels" || cmd === "llmTest") {
        var cfg = readLlmPayload();
        if (llmDraft) llmDraft.key = "";
        send({
          cmd: cmd,
          provider: cfg.provider,
          base: cfg.base,
          model: cfg.model,
          moodModel: cfg.moodModel,
          key: cfg.key
        });
        log("ui: " + cmd);
        return;
      }
      if (cmd === "llmKeyClear") {
        llmDraft = null;
        send({ cmd: cmd });
        log("ui: " + cmd);
        return;
      }
      if (cmd === "iconSnapshotSave") {
        var sname = ($("iconSnapshotName") && $("iconSnapshotName").value) || iconSnapName || "";
        iconSnapName = "";
        send({ cmd: cmd, name: sname.trim() });
        log("ui: iconSnapshotSave " + sname.trim());
        return;
      }
      if (cmd === "iconSnapshotRestore" || cmd === "iconSnapshotDelete") {
        var sid = ($("iconSnapshotSelect") && $("iconSnapshotSelect").value) || iconSnapSelected || "";
        if (!sid) { toast("先选一份快照", "warn"); return; }
        if (cmd === "iconSnapshotDelete") iconSnapSelected = "";
        send({ cmd: cmd, id: sid });
        log("ui: " + cmd + " " + sid);
        return;
      }
      if (SIMPLE_CMDS[cmd]) {
        send({ cmd: cmd });
        if (cmd === "desktopIconsToggle") log("ui: " + cmd);
        return;
      }
      log("ui: unhandled cmd " + cmd);
      return;
    }

    if (target.dataset.regenerate) {
      // 重写这一首（M19）：内核取词 → 生成 → 写回同一个文件；正在放别的歌就只入库，不打断桌面。
      var regenLlm = llmDraft || {};
      send({
        cmd: "libraryRegenerate",
        id: target.dataset.regenerate,
        provider: regenLlm.provider || "",
        base: regenLlm.base || "",
        model: regenLlm.model || "",
        key: regenLlm.key || "",
        hint: regenLlm.hint || ""
      });
      log("ui: libraryRegenerate " + target.dataset.regenerate);
      return;
    }

    if (target.dataset.lx) {
      if (target.dataset.lx === "add") send({ cmd: "lx", action: "add" });
      else if (target.dataset.lx === "addUrl") submitLxUrlImport();
      else send({ cmd: "lx", action: target.dataset.lx });
      log("ui: lx " + target.dataset.lx);
      return;
    }

    if (target.dataset.lxRemove) {
      send({ cmd: "lx", action: "remove", file: target.dataset.lxRemove });
      log("ui: lx remove " + target.dataset.lxRemove);
      return;
    }

    if (target.dataset.open) {
      send({ cmd: "openFolder", path: target.dataset.open });
      return;
    }

    if (target.dataset.music) {
      var action = target.dataset.music;
      if (action === "toggle" || action === "next" || action === "prev") {
        send({ cmd: "music", action: action });
      }
      return;
    }

    if (target.dataset.dlIndex !== undefined) {
      var dlTrack = listOf(target.dataset.dlList)[parseInt(target.dataset.dlIndex, 10)];
      if (!dlTrack) return;
      send({
        cmd: "musicDownload",
        source: dlTrack.source || "",
        id: dlTrack.id || "",
        name: dlTrack.name || "",
        singer: dlTrack.singer || "",
        album: dlTrack.album || "",
        durationMs: dlTrack.durationMs || 0,
        quality: dlQuality
      });
      log("ui: music download " + trackKey(dlTrack) + " (" + dlQuality + ")");
      return;
    }

    if (target.dataset.favIndex !== undefined) {
      var favTrack = listOf(target.dataset.favList)[parseInt(target.dataset.favIndex, 10)];
      if (!favTrack) return;
      var drop = isFavorite(favTrack);
      send({
        cmd: "music", action: "favoriteToggle",
        source: favTrack.source || "", id: favTrack.id || "",
        name: favTrack.name || "", singer: favTrack.singer || "",
        album: favTrack.album || "", durationMs: favTrack.durationMs || 0,
        remove: drop
      });
      log("ui: favorite " + (drop ? "remove " : "add ") + trackKey(favTrack));
      return;
    }

    if (target.dataset.spOpen) {
      openPlaylist = null;
      musicListTab = "results";
      playlistNote = "正在打开…";
      renderMusic();
      send({ cmd: "music", action: "playlistOpen", id: target.dataset.spOpen });
      log("ui: playlist open " + target.dataset.spOpen);
      return;
    }

    if (target.dataset.spDel) {
      send({ cmd: "music", action: "playlistRemove", id: target.dataset.spDel });
      log("ui: playlist remove " + target.dataset.spDel);
      return;
    }

    if (target.dataset.plClose) {
      openPlaylist = null;
      playlistNote = "";
      renderMusic();
      return;
    }

    if (target.dataset.musicPlay) {
      var playList = listOf(target.dataset.musicList);
      if (!playList || !playList.length) return;
      var at = parseInt(target.dataset.musicPlay, 10);
      var label = listLabel(target.dataset.musicList);
      // 这份列表整份送给内核当队列，顺带告诉它「来自哪儿」：顺序播放只在这份里走。
      send({ cmd: "music", action: "play", queue: playList, index: at, label: label });
      log("ui: music play " + label + " #" + (at + 1) + " / " + playList.length);
      openPlayer(playList, at);
      return;
    }

    if (target.dataset.plAdd) {
      pushPlaylist({ ids: S.playlist.ids.concat([target.dataset.plAdd]) });
      return;
    }
    if (target.dataset.plRemove) {
      pushPlaylist({ ids: S.playlist.ids.filter(function (id) { return id !== target.dataset.plRemove; }) });
      return;
    }
    if (target.dataset.plApply) {
      send({ cmd: "apply", id: target.dataset.plApply });
      return;
    }
    if (target.dataset.plUp || target.dataset.plDown) {
      var ids = S.playlist.ids.slice();
      var index = parseInt(target.dataset.plUp || target.dataset.plDown, 10);
      var swap = target.dataset.plUp ? index - 1 : index + 1;
      if (swap < 0 || swap >= ids.length) return;
      var tmp = ids[index];
      ids[index] = ids[swap];
      ids[swap] = tmp;
      pushPlaylist({ ids: ids });
    }
  });

  document.addEventListener("dblclick", function (event) {
    var card = event.target.closest("[data-card]");
    if (!card) return;
    log("ui: dblclick apply " + card.dataset.card + " (detail=" + event.detail + ")");
    send({ cmd: "apply", id: card.dataset.card });
  });

  // 音源脚本的启用开关：勾一下就改名重启，走 change 而不是 click（click 会先冒泡一次）。
  document.addEventListener("change", function (event) {
    var box = event.target.closest("[data-lx-toggle]");
    if (!box) return;
    send({ cmd: "lx", action: "toggle", file: box.dataset.lxToggle, value: box.checked });
    log("ui: lx toggle " + box.dataset.lxToggle + " -> " + box.checked);
  });

  // 改名格里的字要记住：状态推送会重渲染整页，不然打到一半就没了。
  document.addEventListener("input", function (event) {
    if (event.target && event.target.id === "lybRename") lyricRename = event.target.value;
  });

  $("search").addEventListener("input", function (event) {
    query = event.target.value.trim().toLowerCase();
    renderContent();
  });

  $("btnPause").addEventListener("click", function () {
    send({ cmd: "pause", value: !S.paused });
  });

  $("btnNext").addEventListener("click", function () {
    send({ cmd: "next" });
  });

  // M34：可见的「暂停动画」控件（WCAG 2.2.2——ini 开关不算界面控件，
  // prefers-reduced-motion 也不能替代它）。状态落 ini ui_motion，与 audio_reactive 分开。
  $("btnMotion").addEventListener("click", function () {
    send({ cmd: "setting", key: "uiMotion", value: !uiMotionOn() });
  });

  $("railStatus").addEventListener("click", function () {
    view = "settings";
    renderAll();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      selectedId = S.current;
      renderAll();
    }
  });

  document.querySelector(".tb-buttons").addEventListener("click", function (event) {
    var button = event.target.closest("[data-win]");
    if (!button) return;
    send({ cmd: button.dataset.win });
  });

  var titlebar = $("titlebar");
  var tbDragStart = null;
  titlebar.addEventListener("pointerdown", function (event) {
    if (event.target.closest("[data-win]")) return;
    if (event.button !== 0) return;
    tbDragStart = { x: event.clientX, y: event.clientY };
  });
  window.addEventListener("pointermove", function (event) {
    if (!tbDragStart) return;
    if ((event.buttons & 1) === 0) { tbDragStart = null; return; }
    var dx = event.clientX - tbDragStart.x;
    var dy = event.clientY - tbDragStart.y;
    if (dx * dx + dy * dy >= 16) {
      tbDragStart = null;
      send({ cmd: "drag" });
    }
  });
  window.addEventListener("pointerup", function () { tbDragStart = null; });
  window.addEventListener("pointercancel", function () { tbDragStart = null; });
  window.addEventListener("blur", function () { tbDragStart = null; });
  titlebar.addEventListener("dblclick", function (event) {
    tbDragStart = null;
    if (event.target.closest("[data-win]")) return;
    log("ui: titlebar dblclick maximize (detail=" + event.detail + ")");
    send({ cmd: "maximize" });
  });

  // 窗口尺寸变了才重新量条宽（rAF 每帧不 gBCR，§5.2）；顺手对齐一次。
  window.addEventListener("resize", function () {
    var bar = $("mBar");
    if (bar) barWidth = bar.getBoundingClientRect().width;
    if (!musicDragging) paintPosition(interpPos());
  });

  // 页面藏起来时 rAF 自停；露出来再唤起（tick 到达也会唤起，双保险）。
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) ensureProgressLoop();
  });

  // M34：系统「减弱动态效果」开关变化时实时跟进（另一条轴 ui_motion 随 state 推）。
  if (motionMql && motionMql.addEventListener) {
    motionMql.addEventListener("change", applyMotion);
  }

  // §3.1 面板拖放导入：经 WebView2 postMessageWithAdditionalObjects 传递 FileList 真实本机路径。
  var dragDepth = 0;
  function hasDraggedFiles(event) {
    var dt = event && event.dataTransfer;
    if (!dt || !dt.types) return false;
    for (var i = 0; i < dt.types.length; i++) {
      if (dt.types[i] === "Files") return true;
    }
    return false;
  }
  function setDropOverlay(visible) {
    var el = $("dropOverlay");
    if (!el) return;
    el.hidden = !visible;
  }
  window.addEventListener("dragenter", function (event) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    if (S.settings && S.settings.dragDropImport !== false) setDropOverlay(true);
  });
  window.addEventListener("dragover", function (event) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", function (event) {
    if (dragDepth > 0) dragDepth--;
    if (dragDepth === 0) setDropOverlay(false);
  });
  window.addEventListener("drop", function (event) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    setDropOverlay(false);
    var files = event.dataTransfer && event.dataTransfer.files
      ? Array.prototype.slice.call(event.dataTransfer.files) : [];
    if (!files.length) return;
    if (host && host.postMessageWithAdditionalObjects) {
      host.postMessageWithAdditionalObjects(JSON.stringify({ cmd: "dropImport", count: files.length }), files);
      log("ui: dropImport files=" + files.length);
    } else {
      toast("当前预览环境不支持原生文件拖放导入", "warn");
    }
  });

  // ------------------------------------------------------------------ boot

  try {
    var params = new URLSearchParams(location.search);
    if (params.get("view")) view = params.get("view");
    if (params.get("probe")) {
      setTimeout(function () {
        var r = document.getElementById("stage").getBoundingClientRect();
        document.title = "stage " + Math.round(r.width) + "x" + Math.round(r.height) +
          " side " + Math.round(document.getElementById("side").getBoundingClientRect().width);
      }, 500);
    }
  } catch (e) { }

  renderMiniPlayer();

  if (host) {
    host.addEventListener("message", function (event) {
      var message = event.data;
      if (!message || !message.type) return;
      if (message.type === "state") applyState(message);
      else if (message.type === "status") applyStatus(message);
      else if (message.type === "thumb") applyThumb(message);
      else if (message.type === "lyricThumb") applyLyricThumb(message);
      else if (message.type === "propertyState") applyPropertyState(message);
      else if (message.type === "musicState") applyMusicState(message);
      else if (message.type === "musicTick") applyMusicTick(message);
      else if (message.type === "musicSearch") applyMusicSearch(message);
      else if (message.type === "musicPlatforms") applyMusicPlatforms(message);
      else if (message.type === "musicPlaylist") applyMusicPlaylist(message);
      else if (message.type === "musicPlaylists") applyMusicPlaylists(message);
      else if (message.type === "musicFavorites") applyMusicFavorites(message);
      else if (message.type === "musicCharts") applyMusicCharts(message);
      else if (message.type === "musicChart") applyMusicChart(message);
      else if (message.type === "lyricDoc") applyLyricDoc(message);
      else if (message.type === "downloadState") applyDownloadState(message);
      else if (message.type === "probe") applyProbe(message);
      else if (message.type === "lxState") applyLxState(message);
      else if (message.type === "dropOverlay") setDropOverlay(!!message.visible);
      else if (message.type === "toast") toast(message.text, message.level);
    });
    send({ cmd: "ready" });
    if (view === "music") askPlatforms();
  } else {
    // Opened outside the app (design check in a browser): show sample data.
    applyState(mockState());
    document.title = "企鹅壁纸 · 预览";
  }

  function submitLxUrlImport() {
    var input = $("lxUrlInput");
    var raw = (input ? input.value : lxUrlDraft) || "";
    var url = raw.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      toast("请先输入以 http:// 或 https:// 开头的音源脚本链接", "warn");
      return;
    }
    lxUrlDraft = "";
    if (input) input.value = "";
    send({ cmd: "lx", action: "addUrl", url: url });
  }

  function mockState() {
    function item(title, kind, origin, w, h) {
      return {
        id: "C:\\demo\\" + title, title: title, kind: kind,
        kindLabel: kind === "video" ? "视频" : kind === "web" ? "网页" : "图片",
        ext: kind === "video" ? "MP4" : kind === "web" ? "HTML" : "JPG",
        origin: origin, w: w || 0, h: h || 0, size: 12.4, thumb: null,
        src: null, folder: "C:\\demo\\" + title
      };
    }
    return {
      items: [
        item("Gargantua 卡冈图雅黑洞", "video", "WE 工坊", 1920, 1080),
        item("极光雪原", "web", "本地"),
        item("深海光带", "web", "本地"),
        item("雨窗城市", "web", "本地"),
        item("夜空延时摄影", "video", "WE 工坊", 3840, 2160),
        item("雪山晨光", "image", "本地", 5760, 3840),
        item("Neon Drive", "video", "WE 工程", 1920, 1080),
        item("湖面倒影", "image", "本地", 3840, 2160)
      ],
      current: "C:\\demo\\Gargantua 卡冈图雅黑洞",
      paused: false,
      playlist: { enabled: true, shuffle: false, interval: 600, ids: ["C:\\demo\\极光雪原", "C:\\demo\\雨窗城市"] },
      settings: { fps: 30, pauseFullscreen: true, pauseMaximized: false, autostart: true },
      status: { attached: true, surfaces: 1, render: "运行中", error: "ok", title: "Gargantua 卡冈图雅黑洞", paused: false, fps: 30 },
      folders: [
        { path: "E:\\penguin-wall2\\wallpapers", origin: "本地" },
        { path: "D:\\steam\\steamapps\\workshop\\content\\431960", origin: "WE 工坊" }
      ]
    };
  }
})();

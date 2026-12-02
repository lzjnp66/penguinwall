/* 企鹅壁纸 控制面板模块：lyrics */
(function () {
  "use strict";

  var PW = window.PW = window.PW || {};
  var host = PW.host, mock = PW.mock, S = PW.S, ui = PW.ui, motionMql = PW.motionMql, $ = PW.$, esc = PW.esc, placeholderStyle = PW.placeholderStyle, placeholder = PW.placeholder, musicSubTabsHtml = PW.musicSubTabsHtml;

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
    var one = lyricEntry(ui.lyricSelected);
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
    var one = ui.lyricThumbs[entry.id];
    if (one && one.state === "ok" && one.thumb) return one.thumb;
    return null;
  }

  function lyricThumbError(entry) {
    var one = ui.lyricThumbs[entry.id];
    if (one && one.state === "failed") return one.error || "原因见日志";
    if (entry.thumbState === "failed") return entry.thumbError || "原因见日志";
    return null;
  }

  function applyLyricThumb(message) {
    if (!message || !message.id) return;
    ui.lyricThumbs[message.id] = {
      state: message.state, sha256: message.sha256,
      thumb: message.thumb, error: message.error
    };
    if (ui.view === "lyrics") renderLyrics();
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
        (ui.lyricMoodEdit === entry.id ? "收起手改" : "手改画像") + "</button>" : "") +
      '<button class="btn ghost tiny" data-lyb="mood-reanalyse" title="重跑 Pass 1：按歌词与音频摘要重新估一份画像">重新分析情绪</button>' +
      '<button class="btn ghost tiny" data-lyb="remove">移除（移到 removed\\）</button>' +
      "</div>";

    // M29：手改表单——只动情绪词/明暗/唤醒/三色/各段强度；保存只更新画像，不重写动画。
    var moodEdit = "";
    if (mood && ui.lyricMoodEdit === entry.id) {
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

    var renameText = ui.lyricRename !== null ? ui.lyricRename : (entry.songTitle || "");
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
    var needle = (ui.query || "").toLowerCase();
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
          ? "没有匹配「" + esc(ui.query) + "」的动画" : "还没有动画：去设置页弄一份，或者在这儿导入") + "</div>";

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
      '<button class="btn ghost tiny" data-view="ai">去 AI 工作台 ›</button>' +
      '<button class="btn ghost tiny" data-view="lyrics">换个默认</button>' +
      "</div>";
  }

  PW.applyLyricThumb = applyLyricThumb;
  PW.buildMoodEdit = buildMoodEdit;
  PW.dayText = dayText;
  PW.lyricDetailHtml = lyricDetailHtml;
  PW.lyricEntries = lyricEntries;
  PW.lyricEntry = lyricEntry;
  PW.lyricLibrary = lyricLibrary;
  PW.lyricMatchLabel = lyricMatchLabel;
  PW.lyricOwnBar = lyricOwnBar;
  PW.lyricRowHtml = lyricRowHtml;
  PW.lyricSelectedEntry = lyricSelectedEntry;
  PW.lyricSourceLabel = lyricSourceLabel;
  PW.lyricThumbError = lyricThumbError;
  PW.lyricThumbOf = lyricThumbOf;
  PW.moodSecText = moodSecText;
  PW.moodSourceLabel = moodSourceLabel;
  PW.renderLyrics = renderLyrics;
  PW.sizeText = sizeText;
})();

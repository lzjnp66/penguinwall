/* 企鹅壁纸 控制面板模块：settings */
(function () {
  "use strict";

  var PW = window.PW = window.PW || {};
  var host = PW.host, mock = PW.mock, S = PW.S, ui = PW.ui, motionMql = PW.motionMql, send = PW.send, log = PW.log, $ = PW.$, esc = PW.esc, midEllipsis = PW.midEllipsis, placeholder = PW.placeholder, toast = PW.toast, switchHtml = PW.switchHtml, moreHtml = PW.moreHtml, sectionHead = PW.sectionHead;

  // ------------------------------------------------------------------ settings view


  // 音源脚本：文件层面的东西（装了哪些、开没开）+ 边车报的（真跑起来了吗、能取哪些平台）。
  // 边车的回答是异步来的，所以按名字合并，不另存一份列表。

  /**
   * 边车重载要几秒：只要还有启用的脚本没报「运行中」，就每隔 2.5 秒问一次，
   * 最多问 40 秒（脚本自己起不来时不要一直问下去）。
   */
  function lxPoll() {
    clearTimeout(ui.lxPollTimer);
    if (ui.view !== "settings") return;
    var scripts = (S.lx && S.lx.scripts) || [];
    var pending = scripts.some(function (item) { return item.enabled && !lxRuntime(item.name, item.version); });
    if (!pending) { ui.lxPollTries = 0; return; }
    if (ui.lxPollTries++ > 16) return;
    ui.lxPollTimer = setTimeout(function () {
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
    for (var i = 0; i < ui.lxLoaded.length; i++) {
      var item = ui.lxLoaded[i];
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
        (ui.lxNote ? '<span class="lx-sum-core">' + esc(ui.lxNote) + "</span>" : "") +
      "</div>" +
      '<div class="lx-tools">' +
        '<button class="btn tiny primary" data-lx="add">添加脚本…</button>' +
        '<button class="btn tiny ghost" data-lx="openFolder">打开文件夹</button>' +
        '<button class="btn tiny ghost" data-lx="list">刷新状态</button>' +
      "</div>" +
      (lx.urlImportEnabled !== false
        ? '<div class="lx-url-row">' +
            '<input type="url" id="lxUrlInput" class="lx-url-input" placeholder="粘贴在线音源 .js 链接（https://…）" value="' +
              esc(ui.lxUrlDraft) + '"' + (lx.importingUrl ? " disabled" : "") + ' autocomplete="off">' +
            '<button class="btn tiny primary" data-lx="addUrl"' + (lx.importingUrl ? " disabled" : "") + ">" +
              (lx.importingUrl ? "导入中…" : "在线导入") + "</button>" +
          "</div>"
        : "") +
      '<div class="lx-list">' +
        (scripts.length ? scripts.map(lxRowHtml).join("")
          : '<div class="lx-empty">还没有音源脚本。点「添加脚本…」选一个 .js。</div>') +
      "</div></div>";
  }

  function renderSettings() {
    var s = S.settings;
    var lyric = s.lyric || { custom: false, template: false, commandLine: null, builtIn: "", folder: "" };
    // 状态推送会重渲染整页：先记住输入框焦点和光标，插完 HTML 再放回去。
    var focused = document.activeElement;
    var focusId = focused && focused.id === "lxUrlInput" ? focused.id : null;
    var caret = 0;
    if (focusId) { try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; } }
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
      '<div class="row"><div class="info"><label for="setPauseStopsMusic"><b>暂停壁纸时同时暂停音乐</b><span>默认仅暂停壁纸渲染；开启后暂停壁纸会同步暂停音乐</span></label></div>' +
      '<div class="ctl">' + switchHtml("setPauseStopsMusic", !!s.pauseStopsMusic, true) + "</div></div>" +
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
      PW.lyricSourceRow() +
      PW.lyricShadowRow() +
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
      '<div class="row"><div class="info"><b>AI 与歌词动画制作</b><span>在专属工作台使用 0 Token 情绪模板、AI 定制或管理动画库</span></div>' +
      '<div class="ctl">' +
        '<button class="btn" data-view="ai">去 AI 工作台 ›</button>' +
        '<button class="btn ghost" data-view="lyrics">打开动画库 ›</button>' +
        (lyric.folder ? '<button class="btn ghost icon" data-open="' + esc(lyric.folder) + '" title="打开放渲染器的文件夹">' +
          '<svg viewBox="0 0 24 24"><path d="M3 7.5h6l2 2.5h10v9.5H3z"/></svg></button>' : "") +
      "</div></div>" +
      "</div>";

    html += '<div class="section">' + sectionHead("系统") +
      '<div class="row"><div class="info"><b>任务栏透明与桌面图标</b><span>任务栏透明/磨砂、双击或热键显隐桌面图标与坐标快照</span></div>' +
      '<div class="ctl"><button class="btn" data-view="desktop">去桌面页 ›</button></div></div>' +
      '<div class="row"><div class="info"><b>开机自动启动</b>' +
        (s.autostartStatus === "invalid"
          ? '<span class="warn-line">配置失效：注册表指向旧位置或不存在' +
              (s.autostartPath ? "（" + esc(midEllipsis(s.autostartPath, 42)) + "）" : "") +
            "</span>"
          : "") +
      "</div>" +
      '<div class="ctl">' +
        (s.autostartStatus === "invalid"
          ? '<button class="btn tiny primary" data-cmd="autostartRepair">一键修复</button>'
          : "") +
        switchHtml("setAutostart", s.autostart) +
      "</div></div>" +
      '<div class="row"><div class="info"><b>日志</b></div>' +
      '<div class="ctl"><button class="btn" data-cmd="openLog">打开日志</button></div></div>' +
      '<div class="row"><div class="info"><b>退出企鹅壁纸</b></div>' +
      '<div class="ctl"><button class="btn danger" data-cmd="quit">退出</button></div></div>' +
      "</div>";

    $("content").innerHTML = html;

    var fps = $("setFps");
    if (fps) fps.onchange = function () { send({ cmd: "setting", key: "fps", value: parseInt(fps.value, 10) }); };
    var fullscreen = $("setFullscreen");
    if (fullscreen) fullscreen.onchange = function () { send({ cmd: "setting", key: "pauseFullscreen", value: fullscreen.checked }); };
    var maximized = $("setMaximized");
    if (maximized) maximized.onchange = function () { send({ cmd: "setting", key: "pauseMaximized", value: maximized.checked }); };
    var pauseMusic = $("setPauseStopsMusic");
    if (pauseMusic) pauseMusic.onchange = function () { send({ cmd: "setting", key: "pauseStopsMusic", value: pauseMusic.checked }); };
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
    lxPoll();
    var lxUrlInput = $("lxUrlInput");
    if (lxUrlInput) {
      lxUrlInput.oninput = function () { ui.lxUrlDraft = lxUrlInput.value; };
      lxUrlInput.onkeydown = function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          submitLxUrlImport();
        }
      };
    }
    if (focusId) {
      var againById = $(focusId);
      if (againById && document.activeElement !== againById) {
        againById.focus();
        try { againById.setSelectionRange(caret, caret); } catch (error) { }
      }
    }
  }

  function applyLxState(message) {
    ui.lxLoaded = message.loaded || [];
    ui.lxNote = message.error || "";
    log("ui: lx loaded " + ui.lxLoaded.length + (ui.lxNote ? " (" + ui.lxNote + ")" : ""));
    if (ui.view === "settings") PW.renderContent();
  }

  function submitLxUrlImport() {
    var input = $("lxUrlInput");
    var raw = (input ? input.value : ui.lxUrlDraft) || "";
    var url = raw.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      toast("请先输入以 http:// 或 https:// 开头的音源脚本链接", "warn");
      return;
    }
    ui.lxUrlDraft = "";
    if (input) input.value = "";
    send({ cmd: "lx", action: "addUrl", url: url });
  }

  PW.applyLxState = applyLxState;
  PW.lxPoll = lxPoll;
  PW.lxRowHtml = lxRowHtml;
  PW.lxRuntime = lxRuntime;
  PW.lyricSourceBlock = lyricSourceBlock;
  PW.renderSettings = renderSettings;
  PW.submitLxUrlImport = submitLxUrlImport;
})();

/* 企鹅壁纸 控制面板模块：desktop_ai */
(function () {
  "use strict";

  var PW = window.PW = window.PW || {};
  var host = PW.host, mock = PW.mock, S = PW.S, ui = PW.ui, motionMql = PW.motionMql, send = PW.send, log = PW.log, accentEntry = PW.accentEntry, $ = PW.$, esc = PW.esc, placeholder = PW.placeholder, switchHtml = PW.switchHtml, sectionHead = PW.sectionHead, toast = PW.toast;

  // ---- AI 写动画 -----------------------------------------------------------
  // 让模型照这首歌写一版渲染器。接口、模型名、密钥各存各的：每格离开时发一条命令落盘，
  // 草稿只是为了让状态推送重渲染整页时不打断打字。密钥存下就清空，页面上只留 placeholder。

  var LLM_FIELDS = ["provider", "base", "model", "moodModel", "key", "hint"];
  var LLM_COMMANDS = { base: "llmBase", model: "llmModel", moodModel: "llmMoodModel", key: "llmKey", hint: "llmHint" };

  function llmAi() {
    var ai = (S.settings.lyric && S.settings.lyric.ai) || {};
    if (!ui.llmDraft) {
      var provider = ai.provider || {};
      ui.llmDraft = {
        provider: ai.active || provider.id || "",
        base: provider.base || "",
        model: provider.model || "",
        moodModel: provider.moodModel || "",
        key: "",
        hint: ai.hint || ""
      };
    }
    // 内核自己换过模型（聚合中转换模型重试）：模型格跟着换，否则格子里写的和真用的是两个名字。
    if (typeof ai.modelEpoch === "number" && ai.modelEpoch !== ui.llmEpoch) {
      ui.llmEpoch = ai.modelEpoch;
      if (ui.llmDraft) ui.llmDraft.model = (ai.provider && ai.provider.model) || "";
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
    var value = (ui.llmDraft && ui.llmDraft.model) || "";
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
    var value = (ui.llmDraft && ui.llmDraft.moodModel) || "";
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
    var value = ui.llmDraft[field] || "";
    return '<label class="llm-field"><em>' + label + "</em>" +
      '<input type="' + (type || "text") + '" data-llm="' + field + '"' +
        ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"' +
        ' spellcheck="false" autocomplete="off"></label>';
  }

  function llmProviderHtml(ai) {
    var rows = ai.providers || [];
    var active = (ui.llmDraft && ui.llmDraft.provider) || ai.active || "";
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

  function lyricAiBlock(opts) {
    var hideActions = !!(opts && opts.hideActions);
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
      (hideActions ? "" :
        '<div class="ctl col">' +
          (ai.moodTemplateEnabled !== false
            ? '<button class="btn primary" data-cmd="lyricMoodTemplate"' + (ai.busy ? " disabled" : "") +
                ' title="用本地情绪画像与参数化模板直接生成，不消耗大模型 token">情绪模板生成（0 Token）</button>'
            : "") +
          '<button class="btn ' + (ai.moodTemplateEnabled !== false ? "ghost" : "primary") + '" data-cmd="lyricAi"' + (ai.busy ? " disabled" : "") + ">" +
            (ai.busy ? "正在生成…" : "生成并应用") + "</button>" +
        "</div>") +
      "</div>";
  }

  /** 输入时只动草稿：状态推送会把整页重渲染，靠草稿把用户刚打的值还原回去。
      模型格是原生 select（M34）：选中即 input+change，change 走 onLlmCommit 落盘，
      选项列表与当前值无关，不需要也不该在 input 时重画（重画会打断展开的 picker）。 */
  function onLlmInput(event) {
    var field = event.target.dataset.llm;
    if (ui.llmDraft && LLM_FIELDS.indexOf(field) >= 0) ui.llmDraft[field] = event.target.value;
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
      ui.llmDraft.key = "";
      event.target.value = "";     // placeholder 里已经写着「已保存」
    }
  }

  /** 换服务商：接口和模型由内核推回来的那一份算，草稿作废。 */
  function onLlmProvider(event) {
    var id = event.target.value;
    ui.llmDraft = null;
    send({ cmd: "llmProvider", provider: id });
    log("ui: llmProvider " + id);
  }

  /** 说明太长的部分收进一个「?」，点开才看得到。 */

  function readLlmPayload() {
    var src = ui.llmDraft || {};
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

  function desktopSectionHtml() {
    var s = S.settings;
    var snaps = Array.isArray(s.iconSnapshots) ? s.iconSnapshots : [];
    if (snaps.length && (!ui.iconSnapSelected || !snaps.some(function (one) { return one.id === ui.iconSnapSelected; }))) {
      ui.iconSnapSelected = snaps[0].id;
    }
    if (!snaps.length) ui.iconSnapSelected = "";
    var hotkeyVal = ui.desktopHotkeyDraft !== null ? ui.desktopHotkeyDraft : (s.desktopIconsHotkey || "off");
    var optSel = function (cur, val, label) {
      return '<option value="' + val + '"' + (cur === val ? " selected" : "") + ">" + label + "</option>";
    };

    return '<div class="section">' +
      '<div class="section-head"><h3>桌面与任务栏</h3></div>' +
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
        esc(ui.iconSnapName) + '" placeholder="快照名称（可空）" autocomplete="off"></span>' +
        '<button class="btn" id="btnIconSnapSave" data-cmd="iconSnapshotSave">保存当前快照</button></div></div>' +
      '<div class="row"><div class="info"><label for="iconSnapshotSelect"><b>已存布局快照</b><span>恢复前需在桌面右键「查看」取消勾选「自动排列图标」</span></label>' +
        '<div class="llm-provider"><select id="iconSnapshotSelect" class="llm-select"' + (snaps.length ? "" : " disabled") + ">" +
          (snaps.length
            ? snaps.map(function (snap) {
                var label = (snap.name || snap.id) + " (" + snap.count + " 个" + (snap.matchesCurrent ? " · 当前拓扑" : "") + ")";
                return '<option value="' + esc(snap.id) + '"' + (snap.id === ui.iconSnapSelected ? " selected" : "") + ">" + esc(label) + "</option>";
              }).join("")
            : '<option value="">（还没有快照）</option>') +
        "</select></div></div>" +
      '<div class="ctl"><button class="btn" id="btnIconSnapRestore" data-cmd="iconSnapshotRestore"' + (snaps.length ? "" : " disabled") +
        '>恢复选中快照</button><button class="btn danger" id="btnIconSnapDelete" data-cmd="iconSnapshotDelete"' + (snaps.length ? "" : " disabled") +
        ">删除选中快照</button></div></div>" +
      "</div>";
  }

  var SHELF_ANIM_LABELS = [["card", "就地玻璃面板"], ["center", "居中玻璃展台"], ["strip", "条状抽屉拉伸"], ["radial", "径向扇形弹出"]];

  function shelfSectionHtml() {
    var s = S.settings || {};
    var shelf = s.desktopShelf || {};
    var groups = Array.isArray(shelf.groups) ? shelf.groups : [];
    var opacity = Number(shelf.opacity);
    if (!isFinite(opacity)) opacity = 72;
    var iconsVisible = s.desktopIconsVisible !== false;
    var showHideHint = groups.length > 0 && s.desktopIconsAvailable !== false && iconsVisible;

    var html = '<div class="section">' +
      '<div class="section-head"><h3>桌面玻璃分类收纳</h3>' +
        '<span class="section-sub">纯路径引用保存于 data\\desktop-shelf.json，绝不移动或删除桌面原文件</span>' +
      "</div>" +
      '<div class="row"><div class="info"><label for="setShelfEnabled"><b>启用玻璃分类收纳</b><span>在桌面图标层生成可拖动小玻璃入口；关闭即零窗口零开销</span></label></div>' +
      '<div class="ctl">' + switchHtml("setShelfEnabled", !!shelf.enabled, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setShelfLocked"><b>锁定入口位置</b><span>开启后禁止拖动桌面玻璃入口，防止误触位移</span></label></div>' +
      '<div class="ctl">' + switchHtml("setShelfLocked", !!shelf.locked, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setShelfMoodAccent"><b>玻璃边框跟随情绪色</b><span>同步当前歌曲情绪色或壁纸主色微光</span></label></div>' +
      '<div class="ctl">' + switchHtml("setShelfMoodAccent", shelf.moodAccent !== false, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setShelfOpacity"><b>玻璃不透明度</b><span>调节桌面小入口与展开面板底板浓淡</span></label></div>' +
      '<div class="ctl shd">' +
        '<input type="range" id="setShelfOpacity" min="25" max="95" step="5" value="' + opacity + '">' +
        '<span class="shd-v" id="setShelfOpacityValue">' + opacity + '%</span>' +
      "</div></div>" +
      '<div class="shelf-ops">' +
        '<button type="button" class="btn primary" id="btnShelfScan" data-shelf-action="scan">一键扫描桌面自动分组</button>' +
        '<span class="llm-field shelf-new-wrap"><label class="sr-only" for="shelfNewGroupName">新分组名称</label>' +
          '<input type="text" id="shelfNewGroupName" value="' + esc(ui.shelfNewName || "") + '" placeholder="新分组名称（可空）" autocomplete="off"></span>' +
        '<button type="button" class="btn" id="btnShelfCreate" data-shelf-action="createGroup">新建空分组</button>' +
        '<button type="button" class="btn" id="btnShelfLinkFolder" data-shelf-action="linkFolder">直连本机文件夹…</button>' +
        '<button type="button" class="btn ghost" id="btnShelfArrange" data-shelf-action="arrange"' + (groups.length ? "" : " disabled") + ">整齐排列入口</button>" +
      "</div>";

    if (showHideHint) {
      html += '<div class="shelf-banner">' +
        '<span>已完成桌面归纳：可一键隐藏原生桌面图标，关闭玻璃收纳或退出程序时自动恢复。</span>' +
        '<button type="button" class="btn tiny" id="btnShelfHideIcons" data-shelf-action="hideDesktopIcons">一键隐藏原生桌面图标</button>' +
      "</div>";
    } else if (shelf.hidIcons && !iconsVisible) {
      html += '<div class="shelf-banner">' +
        '<span>原生桌面图标当前已随收纳隐藏（关闭收纳会自动恢复）。</span>' +
        '<button type="button" class="btn tiny ghost" id="btnShelfShowIcons" data-shelf-action="showDesktopIcons">立即恢复显示</button>' +
      "</div>";
    }

    if (!groups.length) {
      html += '<div class="empty-state"><b>还没有玻璃收纳分组</b>点击上方「一键扫描桌面自动分组」按应用/文档/媒体/文件夹生成入口，或新建分组并拖入桌面文件。</div>';
    } else {
      html += '<div class="shelf-list">' + groups.map(function (g) {
        var isFolder = g.kind === "folder";
        var renaming = ui.shelfRenamingId === g.id;
        var animId = "shelfAnim-" + g.id.replace(/[^a-zA-Z0-9_-]/g, "_");
        var samples = Array.isArray(g.sampleNames) && g.sampleNames.length
          ? g.sampleNames.join("、") + (g.count > g.sampleNames.length ? " 等" : "")
          : (isFolder ? (g.folderPath || "空目录") : "暂无条目（可把桌面文件拖到入口卡片）");
        return '<div class="shelf-card' + (g.pinned ? " pinned" : "") + '">' +
          '<div class="shelf-card-head">' +
            '<div class="shelf-card-title">' +
              (renaming
                ? '<span class="llm-field shelf-rename-wrap"><input type="text" id="shelfRenameInput" value="' + esc(ui.shelfRenamingText || "") + '" autocomplete="off"></span>' +
                  '<button type="button" class="btn tiny primary" data-shelf-rename-ok="' + esc(g.id) + '">保存</button>' +
                  '<button type="button" class="btn tiny ghost" data-shelf-rename-cancel="1">取消</button>'
                : '<b>' + esc(g.name) + '</b>' +
                  '<span class="shelf-badge">' + (isFolder ? "文件夹直连" : (g.autoGroup ? "桌面扫描" : "自定义")) + "</span>" +
                  '<span class="shelf-badge">' + (g.count || 0) + " 项</span>" +
                  (g.pinned ? '<span class="shelf-badge pin">图钉常开</span>' : "")) +
            "</div>" +
            '<div class="shelf-card-actions">' +
              '<label class="shelf-anim-label" for="' + esc(animId) + '"><span>展开动画</span>' +
                '<select id="' + esc(animId) + '" data-shelf-anim="' + esc(g.id) + '">' +
                  SHELF_ANIM_LABELS.map(function (a) {
                    return '<option value="' + a[0] + '"' + (g.animation === a[0] ? " selected" : "") + ">" + a[1] + "</option>";
                  }).join("") +
                "</select></label>" +
              '<button type="button" class="btn tiny" data-shelf-preview="' + esc(g.id) + '">预览展开</button>' +
              '<button type="button" class="btn tiny ' + (g.pinned ? "primary" : "ghost") + '" data-shelf-pin="' + esc(g.id) + '" data-pinned="' + (g.pinned ? "1" : "0") + '">' +
                (g.pinned ? "取消常开" : "图钉常开") + "</button>" +
              (!isFolder ? '<button type="button" class="btn tiny ghost" data-shelf-add-files="' + esc(g.id) + '">添加文件…</button>' : "") +
              (!renaming ? '<button type="button" class="btn tiny ghost" data-shelf-rename="' + esc(g.id) + '" data-name="' + esc(g.name) + '">改名</button>' : "") +
              '<button type="button" class="btn tiny danger" data-shelf-delete="' + esc(g.id) + '" title="仅移除收纳配置引用，不删除磁盘原文件">移除</button>' +
            "</div>" +
          "</div>" +
          '<div class="shelf-card-meta">' + esc(samples) + "</div>" +
        "</div>";
      }).join("") + "</div>";
    }
    html += "</div>";
    return html;
  }

  var ISLAND_MODE_LABELS = { hidden: "已隐身 / 未开启", sliver: "贴顶微光胶囊（防挡标签页）", compact: "常态灵动胶囊", expanded: "展开大岛" };

  function islandSectionHtml() {
    var s = S.settings || {};
    var isl = s.dynamicIsland || {};
    var stash = Array.isArray(isl.stash) ? isl.stash : [];
    var opacity = Number(isl.opacity);
    if (!isFinite(opacity)) opacity = 78;
    var modeLabel = ISLAND_MODE_LABELS[isl.mode || "hidden"] || "常态灵动胶囊";

    var html = '<div class="section">' +
      '<div class="section-head"><h3>顶部玻璃灵动岛与文件中转搁板</h3>' +
        '<span class="section-sub">纯引用暂存保存于 data\\island-stash.json，绝不移动或删除磁盘原文件</span>' +
      "</div>" +
      '<div class="island-status-bar">' +
        '<span class="shelf-badge ' + (isl.enabled ? "pin" : "") + '">' + (isl.enabled ? "运行中" : "已关闭（零开销）") + "</span>" +
        '<span class="shelf-badge">形态：' + esc(modeLabel) + "</span>" +
        '<span class="shelf-badge">中转搁板：' + stash.length + " 项</span>" +
      "</div>" +
      '<div class="row"><div class="info"><label for="setIslandEnabled"><b>启用顶部玻璃灵动岛</b><span>主屏顶部悬浮显示时钟、迷你律动条、音乐控制与文件中转搁板；关闭即零窗口零钩子</span></label></div><div class="ctl">' + switchHtml("setIslandEnabled", !!isl.enabled, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setIslandAutoSliver"><b>最大化窗口防遮挡微光胶囊</b><span>主屏存在最大化窗口时自动缩成 10px 贴顶细条，避免挡住浏览器标签页</span></label></div><div class="ctl">' + switchHtml("setIslandAutoSliver", isl.autoSliver !== false, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setIslandHoverExpand"><b>悬停自动弹性展开</b><span>鼠标停留在顶部胶囊或拖入文件时自动展开大岛</span></label></div><div class="ctl">' + switchHtml("setIslandHoverExpand", isl.hoverExpand !== false, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setIslandMoodAccent"><b>玻璃边框跟随情绪色</b><span>同步当前歌曲情绪色或壁纸主色微光</span></label></div><div class="ctl">' + switchHtml("setIslandMoodAccent", isl.moodAccent !== false, true) + "</div></div>" +
      '<div class="row"><div class="info"><label for="setIslandOpacity"><b>玻璃不透明度</b><span>调节灵动岛胶囊与展开面板底板浓淡</span></label></div>' +
      '<div class="ctl shd">' +
        '<input type="range" id="setIslandOpacity" min="25" max="95" step="5" value="' + opacity + '">' +
        '<span class="shd-v" id="setIslandOpacityValue">' + opacity + "%</span>" +
      "</div></div>" +
      '<div class="shelf-ops">' +
        '<button type="button" class="btn primary" id="btnIslandExpand" data-island-action="expand">预览展开大岛</button>' +
        '<button type="button" class="btn" id="btnIslandAddFiles" data-island-action="addFiles">添加文件到中转搁板…</button>' +
        '<button type="button" class="btn danger ghost" id="btnIslandClear" data-island-action="clearStash"' + (stash.length ? "" : " disabled") + ">清空中转搁板</button>" +
      "</div>";

    if (!stash.length) {
      html += '<div class="empty-state"><b>文件中转搁板暂无暂存项</b>把任意文件或文件夹直接拖到屏幕顶部灵动岛，或点击上方「添加文件到中转搁板…」，即可在各软件间随时拖出使用。</div>';
    } else {
      html += '<div class="island-stash-list">' + stash.map(function (item) {
        var missing = item.exists === false;
        return '<div class="island-stash-item">' +
          '<div class="island-stash-info">' +
            '<b>' + esc(item.name || item.path) + (item.isDir ? '<span class="shelf-badge">文件夹</span>' : "") +
              (missing ? '<span class="shelf-badge">原文件缺失</span>' : "") + "</b>" +
            '<span>' + esc(item.path) + "</span>" +
          "</div>" +
          '<div class="island-stash-ops">' +
            '<button type="button" class="btn tiny ghost" data-island-open="' + esc(item.path) + '"' + (missing ? " disabled" : "") + ">打开</button>" +
            '<button type="button" class="btn tiny ghost" data-island-reveal="' + esc(item.path) + '"' + (missing ? " disabled" : "") + ">定位</button>" +
            '<button type="button" class="btn tiny danger" data-island-remove="' + esc(item.path) + '" title="仅移出引用，不删原文件">移出</button>' +
          "</div>" +
        "</div>";
      }).join("") + "</div>";
    }
    html += "</div>";
    return html;
  }

  function bindDesktopControls() {
    var bindCheck = function (id, key) {
      var el = $(id);
      if (el) el.onchange = function () { send({ cmd: "setting", key: key, value: el.checked }); };
    };
    var bindVal = function (id, key) {
      var el = $(id);
      if (el) el.onchange = function () { send({ cmd: "setting", key: key, value: el.value }); };
    };
    var bindPctRange = function (id, valId, key) {
      var el = $(id);
      if (!el) return;
      el.oninput = function () { var v = $(valId); if (v) v.textContent = el.value + "%"; };
      el.onchange = function () { send({ cmd: "setting", key: key, value: parseInt(el.value, 10) }); };
    };
    bindCheck("setTaskbarDynamic", "taskbarDynamic");
    bindVal("setTaskbarMaxMode", "taskbarMaxMode");
    bindVal("setTaskbarTint", "taskbarTint");
    bindCheck("setDesktopDblClick", "desktopDblClick");
    bindCheck("setIconAutoRestore", "iconLayoutAutoRestore");
    bindCheck("setShelfEnabled", "desktopShelfEnabled");
    bindCheck("setShelfLocked", "desktopShelfLocked");
    bindCheck("setShelfMoodAccent", "desktopShelfMoodAccent");
    bindPctRange("setShelfOpacity", "setShelfOpacityValue", "desktopShelfOpacity");
    bindCheck("setIslandEnabled", "dynamicIslandEnabled");
    bindCheck("setIslandAutoSliver", "dynamicIslandAutoSliver");
    bindCheck("setIslandHoverExpand", "dynamicIslandHoverExpand");
    bindCheck("setIslandMoodAccent", "dynamicIslandMoodAccent");
    bindPctRange("setIslandOpacity", "setIslandOpacityValue", "dynamicIslandOpacity");

    var hkInput = $("setDesktopIconsHotkey");
    if (hkInput) {
      hkInput.oninput = function () { ui.desktopHotkeyDraft = hkInput.value; };
      hkInput.onchange = function () { ui.desktopHotkeyDraft = null; send({ cmd: "setting", key: "desktopIconsHotkey", value: hkInput.value }); };
    }
    var snapNameInput = $("iconSnapshotName");
    if (snapNameInput) snapNameInput.oninput = function () { ui.iconSnapName = snapNameInput.value; };
    var snapSelect = $("iconSnapshotSelect");
    if (snapSelect) snapSelect.onchange = function () { ui.iconSnapSelected = snapSelect.value; };
    var shelfNewInput = $("shelfNewGroupName");
    if (shelfNewInput) shelfNewInput.oninput = function () { ui.shelfNewName = shelfNewInput.value; };
    var shelfRenameInput = $("shelfRenameInput");
    if (shelfRenameInput) shelfRenameInput.oninput = function () { ui.shelfRenamingText = shelfRenameInput.value; };
    var animSelects = document.querySelectorAll("[data-shelf-anim]");
    for (var i = 0; i < animSelects.length; i++) {
      animSelects[i].onchange = function (ev) { send({ cmd: "shelf", action: "setAnimation", id: ev.target.dataset.shelfAnim, animation: ev.target.value }); };
    }
  }

  function renderDesktop() {
    var s = S.settings || {};
    var focused = document.activeElement;
    var focusId = focused && (focused.id === "setDesktopIconsHotkey" || focused.id === "iconSnapshotName" || focused.id === "lxUrlInput" || focused.id === "shelfNewGroupName" || focused.id === "shelfRenameInput")
      ? focused.id : null;
    var caret = 0;
    if (focusId) { try { caret = focused.selectionStart || 0; } catch (error) { caret = 0; } }

    var activeTab = ui.desktopSubTab === "shelf" ? "shelf" : (ui.desktopSubTab === "island" ? "island" : "taskbar");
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

    html += '<div class="sub-tabs desk-subtabs" role="tablist" focusgroup="tablist nomemory" aria-label="桌面功能分区">' +
      '<button type="button" role="tab" id="deskTabTaskbar" class="sub-tab' + (activeTab === "taskbar" ? " active" : "") + '"' +
        ' data-desk-tab="taskbar" aria-selected="' + (activeTab === "taskbar" ? "true" : "false") + '"' +
        (activeTab === "taskbar" ? " focusgroupstart" : "") + ">任务栏与桌面图标</button>" +
      '<button type="button" role="tab" id="deskTabShelf" class="sub-tab' + (activeTab === "shelf" ? " active" : "") + '"' +
        ' data-desk-tab="shelf" aria-selected="' + (activeTab === "shelf" ? "true" : "false") + '"' +
        (activeTab === "shelf" ? " focusgroupstart" : "") + ">玻璃分类收纳</button>" +
      '<button type="button" role="tab" id="deskTabIsland" class="sub-tab' + (activeTab === "island" ? " active" : "") + '"' +
        ' data-desk-tab="island" aria-selected="' + (activeTab === "island" ? "true" : "false") + '"' +
        (activeTab === "island" ? " focusgroupstart" : "") + ">顶部灵动岛</button>" +
    "</div>";

    if (activeTab === "shelf") {
      html += '<div role="tabpanel" aria-labelledby="deskTabShelf" tabindex="0">' + shelfSectionHtml() + "</div>";
    } else if (activeTab === "island") {
      html += '<div role="tabpanel" aria-labelledby="deskTabIsland" tabindex="0">' + islandSectionHtml() + "</div>";
    } else {
      html += '<div role="tabpanel" aria-labelledby="deskTabTaskbar">' +
        '<div class="desk-mode-grid" role="radiogroup" aria-label="任务栏样式">' +
          modes.map(function (m) {
            var active = curMode === m[0];
            return '<button class="desk-mode-card' + (active ? " active" : "") + '" role="radio" aria-checked="' + (active ? "true" : "false") + '" data-desk-mode="' + m[0] + '">' +
              "<b>" + m[1] + "</b><span>" + m[2] + "</span></button>";
          }).join("") +
        "</div>" +
        desktopSectionHtml() +
      "</div>";
    }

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
      lyricAiBlock({ hideActions: true }) +
    "</div>";

    var entries = PW.lyricEntries().filter(function (e) { return e.source === "ai"; });
    if (!entries.length) entries = PW.lyricEntries();
    html += '<div class="section">' +
      sectionHead("AI 生成与库内作品", entries.length ? "点任意卡片跳转到「音乐 → 歌词动画库」查看色板与绑定" : "还没有入库的动画") +
      (entries.length
        ? '<div class="ai-gallery">' + entries.slice(0, 6).map(function (e) {
            var ep = e.mood && Array.isArray(e.mood.palette) ? e.mood.palette : [];
            var dots = ep.slice(0, 3).map(function (c) {
              return '<i class="lyb-dot" style="background:' + esc(c) + '"></i>';
            }).join("");
            return '<button class="ai-work-card" data-ai-open-lyric="' + esc(e.id) + '">' +
              '<div class="ai-work-top"><span class="lyb-dots">' + dots + '</span><span class="ai-work-src">' + esc(PW.lyricSourceLabel(e)) + "</span></div>" +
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

  function handleShelfClick(target) {
    if (target.dataset.deskTab) {
      var tab = target.dataset.deskTab;
      ui.desktopSubTab = (tab === "shelf" || tab === "island") ? tab : "taskbar";
      renderDesktop();
      var activeTabEl = document.querySelector('[data-desk-tab="' + ui.desktopSubTab + '"]');
      if (activeTabEl && activeTabEl.scrollIntoView) activeTabEl.scrollIntoView({ block: "nearest", inline: "nearest" });
      return true;
    }
    if (target.dataset.islandAction) {
      send({ cmd: "island", action: target.dataset.islandAction });
      log("ui: island " + target.dataset.islandAction);
      return true;
    }
    if (target.dataset.islandOpen) { send({ cmd: "island", action: "openFile", path: target.dataset.islandOpen }); return true; }
    if (target.dataset.islandReveal) { send({ cmd: "island", action: "revealFile", path: target.dataset.islandReveal }); return true; }
    if (target.dataset.islandRemove) { send({ cmd: "island", action: "removeFile", path: target.dataset.islandRemove }); return true; }
    if (target.dataset.shelfAction) {
      var shelfAct = target.dataset.shelfAction;
      if (shelfAct === "createGroup") {
        var gName = ($("shelfNewGroupName") && $("shelfNewGroupName").value) || ui.shelfNewName || "";
        ui.shelfNewName = "";
        send({ cmd: "shelf", action: "createGroup", name: gName.trim() });
      } else {
        send({ cmd: "shelf", action: shelfAct });
      }
      log("ui: shelf " + shelfAct);
      return true;
    }
    if (target.dataset.shelfPreview) { send({ cmd: "shelf", action: "preview", id: target.dataset.shelfPreview }); return true; }
    if (target.dataset.shelfPin) { send({ cmd: "shelf", action: "togglePin", id: target.dataset.shelfPin, pinned: target.dataset.pinned !== "1" }); return true; }
    if (target.dataset.shelfAddFiles) { send({ cmd: "shelf", action: "addFiles", id: target.dataset.shelfAddFiles }); return true; }
    if (target.dataset.shelfRename) {
      ui.shelfRenamingId = target.dataset.shelfRename;
      ui.shelfRenamingText = target.dataset.name || "";
      renderDesktop();
      return true;
    }
    if (target.dataset.shelfRenameOk) {
      var newShelfName = (($("shelfRenameInput") && $("shelfRenameInput").value) || ui.shelfRenamingText || "").trim();
      if (!newShelfName) { toast("分组名称不能是空的", "warn"); return true; }
      ui.shelfRenamingId = null;
      ui.shelfRenamingText = "";
      send({ cmd: "shelf", action: "rename", id: target.dataset.shelfRenameOk, name: newShelfName });
      return true;
    }
    if (target.dataset.shelfRenameCancel) {
      ui.shelfRenamingId = null;
      ui.shelfRenamingText = "";
      renderDesktop();
      return true;
    }
    if (target.dataset.shelfDelete) { send({ cmd: "shelf", action: "delete", id: target.dataset.shelfDelete }); return true; }
    if (target.dataset.deskMode) {
      var mode = target.dataset.deskMode;
      S.settings.taskbarMode = mode;
      send({ cmd: "setting", key: "taskbarMode", value: mode });
      document.querySelectorAll(".desk-mode-card[data-desk-mode]").forEach(function (card) {
        var on = card.dataset.deskMode === mode;
        card.classList.toggle("active", on);
        card.setAttribute("aria-checked", on ? "true" : "false");
      });
      return true;
    }
    return false;
  }

  function handleDeskTabKeydown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
    var tabEl = event.target && event.target.closest ? event.target.closest("[data-desk-tab]") : null;
    if (!tabEl) return false;
    var order = ["taskbar", "shelf", "island"];
    var curIdx = order.indexOf(ui.desktopSubTab);
    if (curIdx < 0) curIdx = 0;
    var delta = event.key === "ArrowRight" ? 1 : -1;
    var nextTab = order[(curIdx + delta + order.length) % order.length];
    ui.desktopSubTab = nextTab;
    renderDesktop();
    var nextBtn = document.querySelector('[data-desk-tab="' + nextTab + '"]');
    if (nextBtn) nextBtn.focus();
    event.preventDefault();
    return true;
  }

  PW.AI_PROMPT_PRESETS = AI_PROMPT_PRESETS;
  PW.LLM_COMMANDS = LLM_COMMANDS;
  PW.LLM_FIELDS = LLM_FIELDS;
  PW.aiEntryNow = aiEntryNow;
  PW.baseSelectSupported = baseSelectSupported;
  PW.bindDesktopControls = bindDesktopControls;
  PW.bindLlmControls = bindLlmControls;
  PW.desktopSectionHtml = desktopSectionHtml;
  PW.handleDeskTabKeydown = handleDeskTabKeydown;
  PW.handleShelfClick = handleShelfClick;
  PW.llmAi = llmAi;
  PW.llmCostEstimateHtml = llmCostEstimateHtml;
  PW.llmFieldHtml = llmFieldHtml;
  PW.llmKeyReady = llmKeyReady;
  PW.llmModelNote = llmModelNote;
  PW.llmModelSelectHtml = llmModelSelectHtml;
  PW.llmMoodModelSelectHtml = llmMoodModelSelectHtml;
  PW.llmProviderHtml = llmProviderHtml;
  PW.lyricAiBlock = lyricAiBlock;
  PW.lyricShadowRow = lyricShadowRow;
  PW.lyricSourceRow = lyricSourceRow;
  PW.onLlmCommit = onLlmCommit;
  PW.onLlmInput = onLlmInput;
  PW.onLlmProvider = onLlmProvider;
  PW.ownAnimationHtml = ownAnimationHtml;
  PW.readLlmPayload = readLlmPayload;
  PW.renderAiWorkbench = renderAiWorkbench;
  PW.renderDesktop = renderDesktop;
})();

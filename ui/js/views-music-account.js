/* 企鹅壁纸 控制面板模块：music-account（§3.4.5 阶段 1 · 网易云音乐官方账号扫码登录与曲库） */
(function () {
  "use strict";

  var PW = window.PW = window.PW || {};
  var S = PW.S, ui = PW.ui, send = PW.send, log = PW.log, $ = PW.$, esc = PW.esc, toast = PW.toast;

  function cfg() {
    var ma = (S.settings && S.settings.musicAccount) || {};
    return {
      enabled: ma.enabled !== false,
      priority: ma.priority || "account_first",
      quality: ma.quality || "exhigh",
      wy: ma.wy || { loggedIn: false, verified: false, state: "logged_out", nickname: "", uid: "", avatarUrl: "", vipType: 0, vipLabel: "" }
    };
  }

  function safeSvg(svg) {
    var s = String(svg || "").trim();
    if (!s || s.indexOf("<svg") !== 0 || /<script|on\w+\s*=/i.test(s)) return "";
    return s;
  }

  function stopQrPoll() {
    if (ui.wy.qrTimer) {
      clearInterval(ui.wy.qrTimer);
      ui.wy.qrTimer = null;
    }
  }

  function startQrPoll() {
    stopQrPoll();
    if (!ui.wy.qrKey) return;
    ui.wy.qrTimer = setInterval(function () {
      var dlg = $("musicAccountDialog");
      if (!dlg || !dlg.open || !ui.wy.qrKey) {
        stopQrPoll();
        return;
      }
      send({ cmd: "musicAccount", action: "qrCheck", key: ui.wy.qrKey });
    }, 2000);
  }

  function ensureWyLazyInit() {
    if (ui.wy.lazyAsked) return;
    if (!cfg().enabled) return;
    ui.wy.lazyAsked = true;
    send({ cmd: "musicAccount", action: "lazyVerify" });
  }

  function musicAccountCapsuleHtml() {
    var c = cfg();
    if (!c.enabled) return "";
    var wy = c.wy;
    if (!wy.loggedIn) {
      return '<button class="ma-capsule" data-ma-action="open" title="扫码登录网易云音乐，支持账号直链播放与个人歌单/日推">' +
        '<span class="ma-dot"></span>' +
        '<span>网易云登录</span>' +
        "</button>";
    }
    var name = wy.nickname || wy.uid || "网易云用户";
    var initial = name ? name.charAt(0).toUpperCase() : "云";
    var avatar = wy.avatarUrl
      ? '<img class="ma-av" src="' + esc(wy.avatarUrl) + '" alt="">'
      : '<span class="ma-av ph">' + esc(initial) + "</span>";
    var vip = wy.vipType > 0 && wy.vipLabel
      ? '<span class="ma-vip">' + esc(wy.vipLabel) + "</span>"
      : "";
    return '<button class="ma-capsule on" data-ma-action="open" title="管理网易云音乐账号、音质与直链优先级">' +
      '<span class="ma-dot on"></span>' +
      avatar +
      '<span class="ma-name">' + esc(name) + "</span>" +
      vip +
      "</button>";
  }

  function renderWyLibraryDiscoverHtml() {
    var c = cfg();
    if (!c.enabled) return "";
    var wy = c.wy;
    if (!wy.loggedIn) {
      return '<div class="discover-empty ma-wy-prompt">' +
        '<span>登录后可浏览「我喜欢的音乐」、自建/收藏歌单（每单前 30 首）与每日推荐，并用账号权限直接播放。</span>' +
        '<button class="btn tiny primary" data-ma-action="open">扫码登录网易云</button>' +
        "</div>";
    }

    var playlists = ui.wy.playlists || [];
    var chips = playlists.length
      ? playlists.map(function (pl) {
          var active = ui.wy.activeKind === "playlist" && ui.wy.activePlaylistId === pl.id;
          return '<button class="chipf ma-pl-chip' + (active ? " active" : "") + '" data-ma-pl="' + esc(pl.id) +
            '" title="' + esc(pl.name) + '（加载前 30 首 / 共 ' + (pl.trackCount || 0) + ' 首）">' +
            (pl.isLiked ? '<span class="ma-like-ic">♥</span>' : "") +
            esc(pl.name) +
            '<em class="n">' + (pl.trackCount || 0) + "</em>" +
            "</button>";
        }).join("")
      : '<span class="mq-note">' + esc(ui.wy.playlistsBusy ? "正在读取云端歌单…" : (ui.wy.note || "暂无歌单，点右侧刷新试试")) + "</span>";

    return '<div class="ma-wy-discover">' +
      '<div class="ma-wy-bar">' +
        '<button class="chipf' + (ui.wy.activeKind === "daily" ? " active" : "") + '" data-ma-action="daily"' +
          (ui.wy.dailyBusy ? " disabled" : "") + ">" +
          (ui.wy.dailyBusy ? "读取日推中…" : "每日推荐") + "</button>" +
        '<button class="btn tiny ghost" data-ma-action="refreshWy" title="绕过 8 分钟内存缓存，重新拉取歌单与日推">刷新曲库</button>' +
        '<span class="mq-note">' + esc(ui.wy.note || "只读同步 · 每个歌单拉取前 30 首（仅内存缓存）") + "</span>" +
      "</div>" +
      '<div class="ma-wy-chips">' + chips + "</div>" +
    "</div>";
  }

  function renderMusicAccountDialog() {
    var dlg = $("musicAccountDialog");
    if (!dlg) return;

    var prevAdv = dlg.querySelector(".ma-adv");
    var advOpen = !!(prevAdv && prevAdv.open);
    var cookieInputPrev = $("maCookieInput");
    var draftCookie = cookieInputPrev ? cookieInputPrev.value : "";

    var c = cfg();
    var wy = c.wy;
    var body = '<div class="ma-dlg-head">' +
      '<div class="ma-dlg-title"><b>网易云音乐账号</b><span>DPAPI 本机加密保存 · 仅用于在线播放与只读曲库</span></div>' +
      '<button class="btn ghost icon tiny-ctl" data-ma-action="close" title="关闭" aria-label="关闭">×</button>' +
      "</div>";

    if (!wy.loggedIn) {
      var svgHtml = safeSvg(ui.wy.qrSvg);
      var statusText = ui.wy.qrStatus || (svgHtml ? "请使用网易云音乐 App 扫码" : "正在获取登录二维码…");
      if (ui.wy.qrStatusCode === 802 && ui.wy.qrNick) {
        statusText = "已扫码（" + ui.wy.qrNick + "），请在手机上确认登录";
      }
      var qrBox = svgHtml
        ? '<div class="ma-qr-box">' + svgHtml + "</div>"
        : '<div class="ma-qr-box loading"><span>' + esc(ui.wy.qrStatus || "生成中…") + "</span></div>";

      body += '<div class="ma-dlg-body qr">' +
        qrBox +
        '<div class="ma-qr-status' + (ui.wy.qrStatusCode === 800 ? " warn" : "") + '">' + esc(statusText) + "</div>" +
        '<div class="ma-qr-ops">' +
          '<button class="btn tiny ghost" data-ma-action="qrRefresh">刷新二维码</button>' +
        "</div>" +
        '<details class="ma-adv"' + (advOpen ? " open" : "") + ">" +
          '<summary>高级：手动粘贴 Cookie（应急）</summary>' +
          '<div class="ma-cookie-form">' +
            '<input id="maCookieInput" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴包含 MUSIC_U=... 的 Cookie">' +
            '<button class="btn tiny primary" data-ma-action="cookieSubmit">验证并保存</button>' +
          "</div>" +
          '<p class="ma-adv-hint">凭证由当前 Windows 用户 DPAPI 加密存于 data/music-accounts.dat，绝不明文落盘或写入日志。</p>' +
        "</details>" +
      "</div>";
    } else {
      var name = wy.nickname || wy.uid || "网易云用户";
      var initial = name ? name.charAt(0).toUpperCase() : "云";
      var avatar = wy.avatarUrl
        ? '<img class="ma-card-av" src="' + esc(wy.avatarUrl) + '" alt="">'
        : '<div class="ma-card-av ph">' + esc(initial) + "</div>";
      var vipBadge = wy.vipType > 0 && wy.vipLabel
        ? '<span class="ma-vip">' + esc(wy.vipLabel) + "</span>"
        : '<span class="ma-vip free">普通账号</span>';
      var verifyLabel = wy.state === "verifying" ? "正在校验…"
        : (wy.verified ? "在线状态正常" : "已保存凭证（点击播放或刷新时验证）");
      var optPrio = function (val, label) {
        return '<option value="' + val + '"' + (c.priority === val ? " selected" : "") + ">" + label + "</option>";
      };
      var optQual = function (val, label) {
        return '<option value="' + val + '"' + (c.quality === val ? " selected" : "") + ">" + label + "</option>";
      };

      body += '<div class="ma-dlg-body account">' +
        '<div class="ma-profile-card">' +
          avatar +
          '<div class="ma-profile-meta">' +
            '<div class="ma-profile-name"><b>' + esc(name) + "</b>" + vipBadge + "</div>" +
            '<div class="ma-profile-sub">UID ' + esc(wy.uid || "—") + " · " + esc(verifyLabel) + "</div>" +
          "</div>" +
        "</div>" +
        '<div class="ma-dlg-grid">' +
          '<label class="ma-field"><span>播放优先策略</span>' +
            '<select id="maDlgPriority">' +
              optPrio("account_first", "官方账号优先（失败/30s试听自动回退 LX）") +
              optPrio("lx_first", "LX 音源优先（失败回退官方账号）") +
              optPrio("account_only", "仅官方账号直链（严格不走 LX）") +
            "</select>" +
          "</label>" +
          '<label class="ma-field"><span>在线播放音质上限</span>' +
            '<select id="maDlgQuality">' +
              optQual("standard", "标准 128k") +
              optQual("exhigh", "极高 320k（推荐）") +
              optQual("lossless", "无损 FLAC") +
              optQual("hires", "Hi-Res（需会员与设备支持）") +
            "</select>" +
          "</label>" +
        "</div>" +
        '<div class="ma-dlg-foot">' +
          '<button class="btn ghost" data-ma-action="verify">刷新账号状态</button>' +
          '<button class="btn danger" data-ma-action="logout">退出登录</button>' +
        "</div>" +
      "</div>";
    }

    dlg.innerHTML = body;

    var cookieInput = $("maCookieInput");
    if (cookieInput && draftCookie) cookieInput.value = draftCookie;
    var prioEl = $("maDlgPriority");
    if (prioEl) {
      prioEl.onchange = function () {
        if (S.settings && S.settings.musicAccount) S.settings.musicAccount.priority = prioEl.value;
        send({ cmd: "setting", key: "musicAccountPriority", value: prioEl.value });
      };
    }
    var qualEl = $("maDlgQuality");
    if (qualEl) {
      qualEl.onchange = function () {
        if (S.settings && S.settings.musicAccount) S.settings.musicAccount.quality = qualEl.value;
        send({ cmd: "setting", key: "musicAccountQuality", value: qualEl.value });
      };
    }
  }

  function openMusicAccountDialog() {
    var dlg = $("musicAccountDialog");
    if (!dlg) return;
    if (!dlg.dataset.bound) {
      dlg.dataset.bound = "1";
      dlg.addEventListener("close", function () {
        stopQrPoll();
      });
    }
    var c = cfg();
    renderMusicAccountDialog();
    if (!dlg.open) {
      try { dlg.showModal(); }
      catch (err) { dlg.setAttribute("open", ""); }
    }
    if (!c.wy.loggedIn) {
      ui.wy.qrKey = "";
      ui.wy.qrSvg = "";
      ui.wy.qrStatus = "正在生成登录二维码…";
      ui.wy.qrStatusCode = 0;
      ui.wy.qrNick = "";
      renderMusicAccountDialog();
      send({ cmd: "musicAccount", action: "qrCreate" });
    }
  }

  function closeMusicAccountDialog() {
    stopQrPoll();
    var dlg = $("musicAccountDialog");
    if (dlg && dlg.open) dlg.close();
  }

  function clearWyList() {
    ui.wy.activeKind = "";
    ui.wy.activePlaylistId = "";
    ui.wy.activePlaylistMeta = null;
  }

  function applyMusicAccountState(message) {
    if (!S.settings) S.settings = {};
    if (message && message.account) S.settings.musicAccount = message.account;
    var c = cfg();
    if (!c.wy.loggedIn) {
      ui.wy.playlists = [];
      ui.wy.playlistsAsked = false;
      ui.wy.dailyTracks = [];
      if (ui.wy.activeKind) {
        clearWyList();
        ui.wy.tracks = [];
      }
    }
    var dlg = $("musicAccountDialog");
    if (dlg && dlg.open) {
      if (c.wy.loggedIn) stopQrPoll();
      renderMusicAccountDialog();
    }
    if (ui.view === "music" || ui.view === "settings") PW.renderContent();
  }

  function applyMusicAccountQr(message) {
    if (!message) return;
    if (message.action === "created") {
      if (!message.ok) {
        ui.wy.qrKey = "";
        ui.wy.qrSvg = "";
        ui.wy.qrStatus = message.error || "生成二维码失败";
        ui.wy.qrStatusCode = 0;
        stopQrPoll();
      } else {
        ui.wy.qrKey = message.key || "";
        ui.wy.qrSvg = message.svg || "";
        ui.wy.qrStatus = "请使用网易云音乐 App 扫码";
        ui.wy.qrStatusCode = 801;
        ui.wy.qrNick = "";
        startQrPoll();
      }
      renderMusicAccountDialog();
      return;
    }

    if (message.action === "check") {
      var code = Number(message.code || 0);
      ui.wy.qrStatusCode = code;
      if (code === 803) {
        stopQrPoll();
        ui.wy.qrKey = "";
        ui.wy.qrStatus = "登录成功";
        if (message.account) {
          if (!S.settings) S.settings = {};
          S.settings.musicAccount = message.account;
        }
        renderMusicAccountDialog();
        setTimeout(function () {
          closeMusicAccountDialog();
          if (ui.view === "music" && ui.musicDiscoverTab === "wy") {
            ui.wy.playlistsAsked = true;
            ui.wy.playlistsBusy = true;
            send({ cmd: "musicAccount", action: "playlists" });
          }
          if (ui.view === "music" || ui.view === "settings") PW.renderContent();
        }, 400);
        return;
      }
      if (code === 800) {
        stopQrPoll();
        ui.wy.qrStatus = "二维码已过期，请点击下方「刷新二维码」";
      } else if (code === 802) {
        ui.wy.qrNick = message.nickname || "";
        ui.wy.qrStatus = ui.wy.qrNick ? ("已扫码（" + ui.wy.qrNick + "），请在手机上确认") : "已扫码，请在手机上确认";
      } else if (code === 801) {
        ui.wy.qrStatus = "等待扫码…";
      } else if (!message.ok && message.error) {
        ui.wy.qrStatus = message.error;
      }
      var dlg = $("musicAccountDialog");
      if (dlg && dlg.open) renderMusicAccountDialog();
    }
  }

  function applyMusicAccountPlaylists(message) {
    ui.wy.playlistsBusy = false;
    if (!message || !message.ok) {
      ui.wy.note = (message && message.error) || "获取网易云歌单失败";
      if (ui.view === "music") PW.renderMusic();
      return;
    }
    ui.wy.playlists = message.playlists || [];
    ui.wy.note = "已同步 " + ui.wy.playlists.length + " 个歌单" + (message.cached ? "（内存缓存）" : "");
    log("ui: wy playlists " + ui.wy.playlists.length);
    if (ui.view === "music") PW.renderMusic();
  }

  function applyMusicAccountPlaylist(message) {
    ui.wy.playlistsBusy = false;
    if (!message || !message.ok) {
      var err = (message && message.error) || "加载歌单失败";
      ui.wy.note = err;
      toast(err, "warn");
      if (ui.view === "music") PW.renderMusic();
      return;
    }
    ui.openPlaylist = null;
    ui.wy.activeKind = "playlist";
    ui.wy.activePlaylistMeta = message.playlist || null;
    ui.wy.activePlaylistId = (message.playlist && message.playlist.id) || message.playlistId || "";
    ui.wy.tracks = message.tracks || [];
    ui.musicListTab = "results";
    var total = (message.playlist && message.playlist.totalCount) || ui.wy.tracks.length;
    ui.wy.note = "已加载前 " + ui.wy.tracks.length + " / 共 " + total + " 首" + (message.cached ? "（缓存）" : "");
    if (ui.view === "music") PW.renderMusic();
  }

  function applyMusicAccountDaily(message) {
    ui.wy.dailyBusy = false;
    if (!message || !message.ok) {
      var err = (message && message.error) || "获取每日推荐失败";
      ui.wy.note = err;
      toast(err, "warn");
      if (ui.view === "music") PW.renderMusic();
      return;
    }
    ui.openPlaylist = null;
    ui.wy.activeKind = "daily";
    ui.wy.activePlaylistId = "";
    ui.wy.activePlaylistMeta = null;
    ui.wy.dailyTracks = message.tracks || [];
    ui.wy.tracks = ui.wy.dailyTracks;
    ui.musicListTab = "results";
    ui.wy.note = "每日推荐 · " + ui.wy.tracks.length + " 首" + (message.cached ? "（缓存）" : "");
    if (ui.view === "music") PW.renderMusic();
  }

  function handleMusicAccountMessage(message) {
    if (!message || !message.type) return false;
    if (message.type === "musicAccountState") { applyMusicAccountState(message); return true; }
    if (message.type === "musicAccountQr") { applyMusicAccountQr(message); return true; }
    if (message.type === "musicAccountPlaylists") { applyMusicAccountPlaylists(message); return true; }
    if (message.type === "musicAccountPlaylist") { applyMusicAccountPlaylist(message); return true; }
    if (message.type === "musicAccountDaily") { applyMusicAccountDaily(message); return true; }
    return false;
  }

  function handleMusicAccountClick(target) {
    if (!target) return false;
    var action = target.dataset.maAction;
    if (action) {
      if (action === "open") { openMusicAccountDialog(); return true; }
      if (action === "close") { closeMusicAccountDialog(); return true; }
      if (action === "qrRefresh") {
        ui.wy.qrKey = "";
        ui.wy.qrSvg = "";
        ui.wy.qrStatus = "正在刷新二维码…";
        ui.wy.qrStatusCode = 0;
        renderMusicAccountDialog();
        send({ cmd: "musicAccount", action: "qrCreate" });
        return true;
      }
      if (action === "cookieSubmit") {
        var input = $("maCookieInput");
        var raw = input ? input.value.trim() : "";
        if (!raw) { toast("请先粘贴网易云 Cookie", "warn"); return true; }
        if (input) input.value = "";
        send({ cmd: "musicAccount", action: "cookieLogin", cookie: raw });
        return true;
      }
      if (action === "verify") {
        send({ cmd: "musicAccount", action: "status", verify: true });
        return true;
      }
      if (action === "logout") {
        stopQrPoll();
        send({ cmd: "musicAccount", action: "logout" });
        closeMusicAccountDialog();
        return true;
      }
      if (action === "daily") {
        ui.wy.dailyBusy = true;
        ui.wy.note = "正在读取每日推荐…";
        PW.renderMusic();
        send({ cmd: "musicAccount", action: "daily" });
        return true;
      }
      if (action === "refreshWy") {
        ui.wy.playlistsAsked = true;
        ui.wy.playlistsBusy = true;
        ui.wy.note = "正在刷新云端曲库…";
        send({ cmd: "musicAccount", action: "playlists", refresh: true });
        if (ui.wy.activeKind === "daily") {
          ui.wy.dailyBusy = true;
          send({ cmd: "musicAccount", action: "daily", refresh: true });
        } else if (ui.wy.activeKind === "playlist" && ui.wy.activePlaylistId) {
          send({ cmd: "musicAccount", action: "playlist", id: ui.wy.activePlaylistId, refresh: true });
        }
        PW.renderMusic();
        return true;
      }
      if (action === "closeList") {
        clearWyList();
        ui.wy.tracks = [];
        PW.renderMusic();
        return true;
      }
    }

    var plId = target.dataset.maPl;
    if (plId) {
      ui.wy.activePlaylistId = plId;
      ui.wy.note = "正在加载歌单前 30 首…";
      PW.renderMusic();
      send({ cmd: "musicAccount", action: "playlist", id: plId });
      return true;
    }

    return false;
  }

  PW.musicAccountCfg = cfg;
  PW.musicAccountCapsuleHtml = musicAccountCapsuleHtml;
  PW.renderWyLibraryDiscoverHtml = renderWyLibraryDiscoverHtml;
  PW.openMusicAccountDialog = openMusicAccountDialog;
  PW.closeMusicAccountDialog = closeMusicAccountDialog;
  PW.clearWyList = clearWyList;
  PW.applyMusicAccountState = applyMusicAccountState;
  PW.applyMusicAccountQr = applyMusicAccountQr;
  PW.applyMusicAccountPlaylists = applyMusicAccountPlaylists;
  PW.applyMusicAccountPlaylist = applyMusicAccountPlaylist;
  PW.applyMusicAccountDaily = applyMusicAccountDaily;
  PW.ensureWyLazyInit = ensureWyLazyInit;
  PW.handleMusicAccountClick = handleMusicAccountClick;
  PW.handleMusicAccountMessage = handleMusicAccountMessage;
})();

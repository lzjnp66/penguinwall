/* 企鹅壁纸 控制面板模块：views-video-player（§3.5 V1 播放内核与会话控制） */
(function () {
  "use strict";

  var PW = window.PW = window.PW || {};
  var S = PW.S, ui = PW.ui, send = PW.send, log = PW.log, $ = PW.$, esc = PW.esc, toast = PW.toast;

  var hlsInstance = null;
  var boundVideoEl = null;
  var boundProxyUrl = "";

  function vs() {
    return ui.video;
  }

  function coreReady() {
    return !!(S.core && S.core.ready && S.core.baseUrl && S.core.token);
  }

  function videoApi(path, opts) {
    if (!coreReady()) {
      send({ cmd: "video", action: "getCoreInfo" });
      return Promise.resolve({ ok: false, error: "边车服务尚未就绪" });
    }
    if (typeof fetch !== "function") {
      return Promise.resolve({ ok: false, error: "当前环境不支持 fetch" });
    }
    var base = String(S.core.baseUrl).replace(/\/$/, "");
    var reqOpts = opts || {};
    var headers = Object.assign({ "x-penguin-token": S.core.token }, reqOpts.headers || {});
    if (reqOpts.body && typeof reqOpts.body !== "string") {
      headers["content-type"] = "application/json; charset=utf-8";
    }
    return fetch(base + path, {
      method: reqOpts.method || "GET",
      headers: headers,
      body: reqOpts.body ? (typeof reqOpts.body === "string" ? reqOpts.body : JSON.stringify(reqOpts.body)) : undefined,
    }).then(function (res) {
      return res.text().then(function (txt) {
        try {
          var parsed = txt ? JSON.parse(txt) : {};
          parsed._httpStatus = res.status;
          return parsed;
        } catch (e) {
          return { ok: false, _httpStatus: res.status, error: txt || ("HTTP " + res.status) };
        }
      });
    }).catch(function (err) {
      return { ok: false, error: String((err && err.message) || err) };
    });
  }

  function formatSec(sec) {
    var total = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return n < 10 ? "0" + n : String(n); };
    return h > 0 ? (h + ":" + pad(m) + ":" + pad(s)) : (pad(m) + ":" + pad(s));
  }

  function videoDestroyPlayer() {
    videoSaveProgressNow(true);
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (e) { }
      hlsInstance = null;
    }
    if (boundVideoEl) {
      try {
        boundVideoEl.pause();
        boundVideoEl.removeAttribute("src");
        if (boundVideoEl.load) boundVideoEl.load();
      } catch (e) { }
      boundVideoEl = null;
    }
    boundProxyUrl = "";
    var st = vs();
    st.playing = false;
    st.paused = true;
    st.sessionId = "";
    st.proxyUrl = "";
  }

  function videoSaveProgressNow(force) {
    var st = vs();
    if (!st.detail || !st.detail.sourceId || !st.detail.detailId) return;
    if (S.settings && S.settings.videoEnabled === false) return;
    var now = Date.now();
    if (!force && now - (st.lastProgressSaveAt || 0) < 10000) return;
    st.lastProgressSaveAt = now;
    var lineIdx = Number(st.lineIndex) || 0;
    var epIdx = Number(st.epIndex) || 0;
    var eps = (st.detail.episodes && st.detail.episodes[lineIdx]) || [];
    var ep = eps[epIdx] || {};
    var pos = boundVideoEl ? Number(boundVideoEl.currentTime) || 0 : (Number(st.currentTime) || 0);
    var dur = boundVideoEl && isFinite(boundVideoEl.duration) ? Number(boundVideoEl.duration) || 0 : (Number(st.duration) || 0);

    videoApi("/v1/video/history", {
      method: "POST",
      body: {
        sourceId: st.detail.sourceId,
        detailId: st.detail.detailId,
        name: st.detail.name || "",
        cover: st.detail.cover || "",
        lineIndex: lineIdx,
        epIndex: epIdx,
        epName: ep.name || ("第" + (epIdx + 1) + "集"),
        positionSec: Math.round(pos * 10) / 10,
        durationSec: Math.round(dur * 10) / 10,
      },
    }).then(function (res) {
      if (res && res.ok && Array.isArray(res.history)) st.history = res.history;
    });
  }

  function videoPlayEpisode(epIndex, opts) {
    var st = vs();
    if (!st.detail) return;
    var options = opts || {};
    var lineIdx = options.lineIndex !== undefined ? Number(options.lineIndex) : (Number(st.lineIndex) || 0);
    st.lineIndex = lineIdx;
    st.epIndex = Number(epIndex) || 0;
    st.pendingSeekSec = Number(options.seekToSec) || 0;
    st.playerError = "";
    st.blockedHost = "";

    var groups = st.detail.episodes || [];
    var list = groups[lineIdx] || groups[0] || [];
    var ep = list[st.epIndex];
    if (!ep) {
      st.playerError = "该线路下没有这一集";
      if (PW.renderVideo) PW.renderVideo();
      return;
    }

    videoSaveProgressNow(true);
    videoDestroyPlayer();
    st.epIndex = Number(epIndex) || 0;
    st.lineIndex = lineIdx;
    st.pendingSeekSec = Number(options.seekToSec) || 0;
    if (PW.renderVideo) PW.renderVideo();

    videoApi("/v1/video/play", {
      method: "POST",
      body: {
        sourceId: st.detail.sourceId,
        detailId: st.detail.detailId,
        lineIndex: lineIdx,
        epIndex: st.epIndex,
        episodeUrl: ep.url,
      },
    }).then(function (res) {
      if (!res || !res.ok) {
        st.playerError = (res && res.error) || "播放地址解析失败";
        st.blockedHost = (res && res.blockedHost) || "";
        if (PW.renderVideo) PW.renderVideo();
        return;
      }
      if (res.mode === "sniff") {
        st.playerError = res.note || "该源需要嗅探（将在 V2 支持）";
        if (PW.renderVideo) PW.renderVideo();
        return;
      }
      var base = String(S.core.baseUrl).replace(/\/$/, "");
      var sep = res.proxyPath.indexOf("?") >= 0 ? "&" : "?";
      st.sessionId = res.sessionId || "";
      st.isHls = !!res.isHls;
      st.proxyUrl = base + res.proxyPath + sep + "token=" + encodeURIComponent(S.core.token);
      st.playerError = "";
      st.blockedHost = "";
      log("video: play " + st.detail.sourceId + ":" + st.detail.detailId + " ep=" + (st.epIndex + 1));
      if (PW.renderVideo) PW.renderVideo();
    });
  }

  function syncPlayerDomControls() {
    var st = vs();
    var vid = $("vidVideo");
    var playBtn = $("vidPlayBtn");
    if (playBtn) playBtn.textContent = (vid && !vid.paused) ? "暂停" : "播放";
    var seekEl = $("vidSeek");
    var timeEl = $("vidTime");
    var cur = vid ? (Number(vid.currentTime) || 0) : (Number(st.currentTime) || 0);
    var dur = (vid && isFinite(vid.duration)) ? Number(vid.duration) : (Number(st.duration) || 0);
    if (seekEl && dur > 0) {
      seekEl.max = String(Math.floor(dur));
      seekEl.value = String(Math.min(Math.floor(dur), Math.floor(cur)));
    }
    if (timeEl) timeEl.textContent = formatSec(cur) + " / " + formatSec(dur);
  }

  function applyPendingSeek(vid) {
    var st = vs();
    if (!vid || !(st.pendingSeekSec > 0)) return;
    var target = st.pendingSeekSec;
    st.pendingSeekSec = 0;
    try {
      if (isFinite(vid.duration) && vid.duration > 2) {
        vid.currentTime = Math.min(target, vid.duration - 1);
      } else {
        vid.currentTime = target;
      }
    } catch (e) { }
  }

  function attachVideoEvents(vid) {
    var st = vs();
    vid.volume = Math.max(0, Math.min(1, (Number(st.volume) || 80) / 100));
    vid.muted = !!st.muted;
    vid.playbackRate = Number(st.rate) || 1;

    vid.onloadedmetadata = function () {
      st.duration = isFinite(vid.duration) ? vid.duration : 0;
      applyPendingSeek(vid);
      syncPlayerDomControls();
    };
    vid.ontimeupdate = function () {
      st.currentTime = Number(vid.currentTime) || 0;
      st.duration = isFinite(vid.duration) ? vid.duration : st.duration;
      syncPlayerDomControls();
      videoSaveProgressNow(false);
    };
    vid.onplay = function () {
      st.playing = true;
      st.paused = false;
      syncPlayerDomControls();
    };
    vid.onpause = function () {
      st.playing = false;
      st.paused = true;
      syncPlayerDomControls();
      videoSaveProgressNow(true);
    };
    vid.onvolumechange = function () {
      st.muted = !!vid.muted;
      st.volume = Math.round((Number(vid.volume) || 0) * 100);
    };
    vid.onended = function () {
      videoSaveProgressNow(true);
      if (st.autoNext && st.detail && st.detail.episodes) {
        var eps = st.detail.episodes[Number(st.lineIndex) || 0] || [];
        if (st.epIndex + 1 < eps.length) {
          videoPlayEpisode(st.epIndex + 1, { lineIndex: st.lineIndex });
          return;
        }
      }
      st.playing = false;
      st.paused = true;
      syncPlayerDomControls();
    };
    vid.onerror = function () {
      if (!st.playerError && st.proxyUrl) {
        st.playerError = "视频流加载失败（可能是编码不受支持或网络中断）";
        if (PW.renderVideo) PW.renderVideo();
      }
    };
  }

  function videoMountPlayer() {
    var st = vs();
    var vid = $("vidVideo");
    if (!vid || !st.proxyUrl) return;
    if (boundVideoEl === vid && boundProxyUrl === st.proxyUrl) {
      syncPlayerDomControls();
      return;
    }

    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (e) { }
      hlsInstance = null;
    }

    boundVideoEl = vid;
    boundProxyUrl = st.proxyUrl;
    attachVideoEvents(vid);

    if (st.isHls && typeof window.Hls === "function" && window.Hls.isSupported()) {
      var hls = new window.Hls({ enableWorker: false, lowLatencyMode: false });
      hlsInstance = hls;
      var recoveredMedia = false;
      hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
        applyPendingSeek(vid);
        try {
          var p = vid.play();
          if (p && typeof p.catch === "function") p.catch(function () { });
        } catch (e) { }
      });
      hls.on(window.Hls.Events.ERROR, function (_ev, data) {
        if (!data || !data.fatal) return;
        if (data.response && data.response.code === 403 && data.response.text) {
          try {
            var parsed = JSON.parse(data.response.text);
            st.blockedHost = parsed.blockedHost || "";
            st.playerError = parsed.error || "白名单拦截了播放请求";
            hls.destroy();
            hlsInstance = null;
            if (PW.renderVideo) PW.renderVideo();
            return;
          } catch (e) { }
        }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
          recoveredMedia = true;
          hls.recoverMediaError();
          return;
        }
        st.playerError = "HLS 播放失败：" + (data.details || data.type || "未知错误");
        if (PW.renderVideo) PW.renderVideo();
      });
      hls.loadSource(st.proxyUrl);
      hls.attachMedia(vid);
      return;
    }

    vid.src = st.proxyUrl;
    try {
      var p2 = vid.play();
      if (p2 && typeof p2.catch === "function") p2.catch(function () { });
    } catch (e) { }
  }

  function videoPlayerStageHtml() {
    var st = vs();
    var aspectClass = st.aspect === "cover" ? "aspect-cover"
      : (st.aspect === "16:9" ? "aspect-16x9" : (st.aspect === "4:3" ? "aspect-4x3" : ""));
    var rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
    var aspects = [
      ["contain", "适应"],
      ["cover", "填充"],
      ["16:9", "16:9"],
      ["4:3", "4:3"],
    ];

    var blockedBanner = st.blockedHost
      ? '<div class="vid-blocked-banner"><span><b>白名单拦截：</b>域名 <code>' + esc(st.blockedHost) +
        "</code> 未写入当前影视源 allowedHosts（如需放行请手动编辑源 JSON）</span></div>"
      : (st.playerError ? '<div class="vid-blocked-banner"><span>' + esc(st.playerError) + "</span></div>" : "");

    return '<div class="vid-player-card" id="vidPlayerCard">' +
      '<div class="vid-stage ' + aspectClass + '" id="vidStage">' +
        '<video id="vidVideo" playsinline></video>' +
      "</div>" +
      blockedBanner +
      '<div class="vid-controls">' +
        '<div class="vid-seek-row">' +
          '<input type="range" id="vidSeek" min="0" max="100" step="1" value="' + Math.floor(st.currentTime || 0) + '">' +
          '<span class="vid-time" id="vidTime">' + formatSec(st.currentTime) + " / " + formatSec(st.duration) + "</span>" +
        "</div>" +
        '<div class="vid-ctrl-row">' +
          '<div class="vid-ctrl-group">' +
            '<button class="btn tiny primary" id="vidPlayBtn" data-video-player="toggle">' + (st.paused ? "播放" : "暂停") + "</button>" +
            '<button class="btn tiny ghost" data-video-player="prev">上一集</button>' +
            '<button class="btn tiny ghost" data-video-player="next">下一集</button>' +
            '<button class="btn tiny ghost" data-video-player="mute">' + (st.muted ? "取消静音" : "静音") + "</button>" +
            '<input type="range" class="vid-vol" id="vidVol" min="0" max="100" step="2" value="' + (st.volume != null ? st.volume : 80) + '" title="音量">' +
          "</div>" +
          '<div class="vid-ctrl-group">' +
            '<select class="vid-select" id="vidRate" title="倍速">' +
              rates.map(function (r) {
                return '<option value="' + r + '"' + (Number(st.rate) === r ? " selected" : "") + ">" + r + "x</option>";
              }).join("") +
            "</select>" +
            '<select class="vid-select" id="vidAspect" title="画面比例">' +
              aspects.map(function (a) {
                return '<option value="' + a[0] + '"' + ((st.aspect || "contain") === a[0] ? " selected" : "") + ">" + a[1] + "</option>";
              }).join("") +
            "</select>" +
            '<label class="vid-chip" style="display:inline-flex;align-items:center;gap:5px;">' +
              '<input type="checkbox" id="vidAutoNext"' + (st.autoNext !== false ? " checked" : "") + ">连播" +
            "</label>" +
            '<button class="btn tiny ghost" data-video-player="fullscreen">全屏</button>' +
          "</div>" +
        "</div>" +
      "</div>" +
    "</div>";
  }

  function handleVideoPlayerClick(target) {
    var act = target.dataset.videoPlayer;
    if (!act) return false;
    var st = vs();
    var vid = $("vidVideo");
    if (act === "toggle") {
      if (!vid) return true;
      if (vid.paused) {
        try {
          var p = vid.play();
          if (p && typeof p.catch === "function") p.catch(function () { });
        } catch (e) { }
      } else {
        vid.pause();
      }
      return true;
    }
    if (act === "mute") {
      st.muted = !st.muted;
      if (vid) vid.muted = st.muted;
      target.textContent = st.muted ? "取消静音" : "静音";
      return true;
    }
    if (act === "prev" || act === "next") {
      if (!st.detail || !st.detail.episodes) return true;
      var eps = st.detail.episodes[Number(st.lineIndex) || 0] || [];
      var nextIdx = act === "next" ? st.epIndex + 1 : st.epIndex - 1;
      if (nextIdx >= 0 && nextIdx < eps.length) videoPlayEpisode(nextIdx, { lineIndex: st.lineIndex });
      else toast(act === "next" ? "已经是最后一集" : "已经是第一集");
      return true;
    }
    if (act === "fullscreen") {
      var card = $("vidPlayerCard") || $("vidStage");
      if (!card) return true;
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
      } else if (card.requestFullscreen) {
        card.requestFullscreen();
      }
      return true;
    }
    return false;
  }

  function handleVideoPlayerInput(target) {
    var st = vs();
    var vid = $("vidVideo");
    if (target.id === "vidSeek") {
      var val = Number(target.value) || 0;
      st.currentTime = val;
      if (vid && isFinite(vid.duration)) vid.currentTime = val;
      syncPlayerDomControls();
      return true;
    }
    if (target.id === "vidVol") {
      var vol = Math.max(0, Math.min(100, Number(target.value) || 0));
      st.volume = vol;
      st.muted = vol === 0;
      if (vid) { vid.volume = vol / 100; vid.muted = st.muted; }
      return true;
    }
    return false;
  }

  function handleVideoPlayerChange(target) {
    var st = vs();
    var vid = $("vidVideo");
    if (target.id === "vidRate") {
      st.rate = Number(target.value) || 1;
      if (vid) vid.playbackRate = st.rate;
      return true;
    }
    if (target.id === "vidAspect") {
      st.aspect = target.value || "contain";
      var stage = $("vidStage");
      if (stage) {
        stage.className = "vid-stage" +
          (st.aspect === "cover" ? " aspect-cover" : (st.aspect === "16:9" ? " aspect-16x9" : (st.aspect === "4:3" ? " aspect-4x3" : "")));
      }
      return true;
    }
    if (target.id === "vidAutoNext") {
      st.autoNext = !!target.checked;
      return true;
    }
    return false;
  }

  function handleVideoKeydown(event) {
    if (ui.view !== "video" || vs().subTab !== "detail" || !vs().detail) return false;
    var active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
    var vid = $("vidVideo");
    if (!vid || !vs().proxyUrl) return false;
    if (event.key === " ") {
      event.preventDefault();
      if (vid.paused) {
        try { var p = vid.play(); if (p && typeof p.catch === "function") p.catch(function () { }); } catch (e) { }
      } else {
        vid.pause();
      }
      return true;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      var delta = event.key === "ArrowRight" ? 10 : -10;
      vid.currentTime = Math.max(0, Math.min(isFinite(vid.duration) ? vid.duration : 99999, (vid.currentTime || 0) + delta));
      return true;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      var vdelta = event.key === "ArrowUp" ? 0.05 : -0.05;
      vid.volume = Math.max(0, Math.min(1, (vid.volume || 0) + vdelta));
      vs().volume = Math.round(vid.volume * 100);
      var volEl = $("vidVol");
      if (volEl) volEl.value = String(vs().volume);
      return true;
    }
    if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      var btn = document.querySelector('[data-video-player="fullscreen"]');
      if (btn) handleVideoPlayerClick(btn);
      return true;
    }
    return false;
  }

  function videoOnTrayHide(trayPause) {
    if (!trayPause) return;
    var vid = $("vidVideo");
    if (vid && !vid.paused) {
      try { vid.pause(); } catch (e) { }
      videoSaveProgressNow(true);
    }
  }

  PW.formatVideoSec = formatSec;
  PW.handleVideoKeydown = handleVideoKeydown;
  PW.handleVideoPlayerChange = handleVideoPlayerChange;
  PW.handleVideoPlayerClick = handleVideoPlayerClick;
  PW.handleVideoPlayerInput = handleVideoPlayerInput;
  PW.videoApi = videoApi;
  PW.videoDestroyPlayer = videoDestroyPlayer;
  PW.videoMountPlayer = videoMountPlayer;
  PW.videoOnTrayHide = videoOnTrayHide;
  PW.videoPlayEpisode = videoPlayEpisode;
  PW.videoPlayerStageHtml = videoPlayerStageHtml;
  PW.videoSaveProgressNow = videoSaveProgressNow;
})();

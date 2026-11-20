// M30 run C 驱动：重启保持。ini lyric_topmost=1 起跑，内核应在启动时记 lyric: overlay restored，
// 面板两处开关都应从 state.settings.lyricTopmost 拿到「开」。驱动只采证，不改开关。
// 独立 IIFE：wait/until/send/post 全部在本文件里定义（H18）；false→0.9s 重跑、上限 40（H9）。
// --ui-shot-at 12 拍设置页（开关为开），拍完 1.2s Shutdown（H14：ready 是最后一步）。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var send = function (obj) { window.chrome.webview.postMessage(JSON.stringify(obj)); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var until = function (fn, tries, gap) {
    var n = 0;
    return new Promise(function (resolve) {
      (function poll() {
        var ok = false;
        try { ok = !!fn(); } catch (e) { ok = false; }
        if (ok || ++n >= (tries || 40)) return resolve(ok);
        setTimeout(poll, gap || 300);
      })();
    });
  };
  var q = function (sel) { return document.querySelector(sel); };
  var qa = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var text = function (sel) { var el = q(sel); return el ? el.textContent : ''; };
  var clean = function (t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
  var nav = function (id) { var el = q('[data-view="' + id + '"]'); if (!el) return false; el.click(); return true; };
  var shown = function (el) { return !!el && el.getClientRects().length > 0; };
  function musicReady() { return text('#viewTitle') === '音乐' && shown(q('.lyric-bar')) && !!q('#setLyricTopmost'); }
  function settingsReady() { return text('#viewTitle') === '设置' && !!q('#setLyricTopmost'); }

  var steps = [];
  var at = 0;
  var retries = 0;
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 500);

  // 1) 设置页：开关从状态来，应为开（ini 记着 1）。
  steps.push(function () {
    if (!settingsReady()) { if (text('#viewTitle') !== '设置') nav('settings'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) return false;
    post('C settings switch restored checked=true');
  });

  // 2) 音乐页 .lyric-bar 里那颗也应为开（两处同源，重启后都认状态）。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) return false;
    post('C music switch restored checked=true');
  });

  // 3) 最后一步：回设置页把歌词分区拉到中间，等 --ui-shot-at 12（H14）。
  steps.push(function () {
    if (!settingsReady()) { if (text('#viewTitle') !== '设置') nav('settings'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) return false;
    var section = el.closest ? el.closest('.section') : null;
    if (section) section.scrollIntoView({ block: 'center' });
    post('C ready for the settings-restored shot');
  });
})();
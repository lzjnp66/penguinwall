// M30 run B 驱动：对照组 + 开关循环。起跑时置顶是关的（ini lyric_topmost=0），
// node 侧在 ~5s 把记事本置前 → 8s 的 --desktop-shot overlay-off.png 就是「置顶关着、歌词看不见」的对照。
// 驱动等 8s 那张拍完（t0≈4s，elapsed>5s≈9s）再 开→关 一个循环，验证 overlay off + desktop layer resumed。
// 独立 IIFE：wait/until/send/post 全部在本文件里定义（H18）；false→0.9s 重跑、上限 40（H9）。
// --ui-shot-at 16 拍音乐页（开关回到关），拍完 1.2s Shutdown（H14：ready 是最后一步）。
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

  var steps = [];
  var at = 0;
  var retries = 0;
  var t0 = Date.now();   // ≈ 程序启动后 4s
  var onAt = 0;
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 500);

  // 1) 基线：音乐页到位，开关是关的（对照组的前提）。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (el.checked) { post('B baseline unexpected: already on'); return; }
    post('B baseline checked=false');
  });

  // 2) 让 8s 的整屏对照截图先拍完（这是和固定时机的协调，不是等界面；界面到位仍由重试保证）。
  steps.push(function () {
    if (Date.now() - t0 < 5000) return false;
    post('B control shot window passed elapsed=' + (Date.now() - t0));
  });

  // 3) 开：此刻记事本在前台（node 置前的），覆盖层应直接 shown。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (el.checked) { onAt = onAt || Date.now(); post('B cycle on checked=true'); return; }
    el.click();
    post('B cycle on sent');
    return false;
  });

  // 4) 等回执确认开，停 1.2s 给 overlay shown / 渲染稳定，再关。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) return false;
    onAt = onAt || Date.now();
    if (Date.now() - onAt < 1200) return false;
    el.click();
    post('B cycle off sent');
  });

  // 5) 等回执确认关 —— 最后一步，等 --ui-shot-at 16 拍 cycle-off.png（H14）。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (el.checked) return false;
    post('B cycle off checked=false ready for the cycle shot');
  });
})();
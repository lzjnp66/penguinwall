// M30 B5/E6 最小驱动（诊断用，不是验收）：~6s 时把歌词置顶开一次。
// 此刻 node 侧已把记事本置前并核验过——复现「开时记事本在前台」的 B5 场景。
// 只开不关、不配合截图：ini 由探针的 shieldIni 还原。重试纪律同 cycle-drive（false→0.9s，上限 40）。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  var text = function (sel) { var el = q(sel); return el ? el.textContent : ''; };
  var shown = function (el) { return !!el && el.getClientRects().length > 0; };
  var nav = function (id) { var el = q('[data-view="' + id + '"]'); if (!el) return false; el.click(); return true; };
  function musicReady() { return text('#viewTitle') === '音乐' && shown(q('.lyric-bar')) && !!q('#setLyricTopmost'); }

  var steps = [];
  var at = 0;
  var retries = 0;
  var t0 = Date.now();   // ≈ 程序启动后 4s
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 500);

  // 1) 基线：音乐页到位，开关是关的。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    if (q('#setLyricTopmost').checked) { post('B5E6 baseline unexpected: already on'); return; }
    post('B5E6 baseline checked=false');
  });

  // 2) 等 node 侧把记事本置前并核验完（~6s 窗口）。
  steps.push(function () {
    if (Date.now() - t0 < 6000) return false;
    post('B5E6 front window passed elapsed=' + (Date.now() - t0));
  });

  // 3) 开：JS click 不抢前台，记事本仍应在前。等回执确认开。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (el.checked) { post('B5E6 on checked=true'); return; }
    el.click();
    post('B5E6 on sent');
    return false;
  });
})();
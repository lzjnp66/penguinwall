// M30 run A 驱动：音乐页 .lyric-bar 里点 setLyricTopmost 开 → 两处开关同源 → 设置页截图。
// 独立 IIFE：wait/until/send/post 全部在本文件里定义（H18）。
// 每步「等界面到位再断言」，返回 false 就 0.9s 后重跑，上限 40 次（H9 面板会自己重载一次）。
// 时机：--eval-file 启动后 4s 执行；--desktop-shot 固定 8s（node 侧负责在那之前把记事本置前）；
//       --ui-shot-at 12 拍设置页，拍完 1.2s Shutdown —— 所以「ready for the shot」必须是最后一步（H14）。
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
  var clicked = false;
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 500);

  // 1) 音乐页到位：.lyric-bar 里「桌面歌词」旁边有 setLyricTopmost，初始应为关（ini lyric_topmost=0）。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    post('A baseline music switch checked=' + el.checked
      + ' bar=' + clean(text('.lyric-bar')).slice(0, 60));
    if (el.checked) { post('A baseline unexpected: already on'); return; }
    el.click();
    clicked = true;
    post('A topmost click sent (music .lyric-bar)');
  });

  // 2) 等内核回执：状态从 state.settings.lyricTopmost 来，重渲染后开关应为开。
  steps.push(function () {
    if (!musicReady()) { if (text('#viewTitle') !== '音乐') nav('music'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) {
      if (!clicked) { el.click(); clicked = true; post('A topmost click re-sent'); }
      return false;
    }
    post('A music switch on checked=true toast=' + clean(text('#toast')).slice(0, 90));
  });

  // 3) 设置页「歌词」分区里同一颗开关也应为开（两处同源）。
  steps.push(function () {
    if (!settingsReady()) { if (text('#viewTitle') !== '设置') nav('settings'); return false; }
    var el = q('#setLyricTopmost');
    if (!el.checked) return false;
    post('A settings switch on checked=true');
  });

  // 4) 最后一步：把歌词分区拉到中间，等 --ui-shot-at 12 拍 settings-on.png（H14：此后不再有任何步骤）。
  steps.push(function () {
    if (!settingsReady()) { if (text('#viewTitle') !== '设置') nav('settings'); return false; }
    var el = q('#setLyricTopmost');
    var section = el.closest ? el.closest('.section') : null;
    if (section) section.scrollIntoView({ block: 'center' });
    post('A ready for the settings-on shot');
  });
})();
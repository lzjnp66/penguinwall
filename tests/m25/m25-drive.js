// M25 面板驱动（--eval-file 注入，启动后 4s 执行）。独立 IIFE，helper 自带（H18）。
// 由 E:/tools/media-test/m25/m25-drive.js 骨架搬入仓库（原件保留不动），C2 起判据全开：
//   - 面板已是 rAF 插值 + transform:scaleX：err95（面板侧插值误差，§8.5）与 paint95
//     （rAF 回调内 JS 耗时，§8.6）是硬判据（A4/A5）；
//   - D 交互组（拖动/暂停/seek/换歌不回跳，§5.4）由 INTERACT 门控制：run.mjs 给 D 跑
//     生成带 `window.__M25_INTERACT=true;` 前缀的变体（out/，不入库）。A 跑不开交互——
//     交互里的 seek 会在 music: tick 日志里造出合法的位置倒退，A6 连续性断言只吃无交互的跑；
//   - 回报线带 clockHz/tickMs（state.settings 协议字段）与 tickHz（musicTick.clockHz 字段），
//     live 验证 §4.3 的两个新增字段。
//
// 职责（契约见 docs/M25-plan.md §4/§5/§7 与 run.mjs 头注）：
//   1. 等音乐页到位（H9：面板会自己重载一次，step 返回 false 隔 0.9s 重试，上限 40 次）；
//   2. 装仪表：自己挂一条 chrome.webview message 监听数 musicTick（不依赖 app.js 内部状态，
//      S 是闭包拿不到）；包一层全局 requestAnimationFrame 量**回调内 JS 耗时**（§8.6 已定稿：
//      C2 的硬判据；DevTools 全帧耗时含 GPU/合成，只作参考记录。app.js 的循环每帧经全局 rAF
//      重新请求，这是 plan §5.2 定下的可测性契约）；
//   3. 10s 测量窗：ticks 计数、**面板侧** |画出位置 − (最新tick + 本地流逝)| 的 p95/max
//      （§8.5：误差判据测面板侧，C2 才判定）、rAF 回调 JS 耗时 p95/max、tick 新鲜度 max
//      → send({cmd:'log'}) 回报 `ui: m25 report <tag> …`；
//   4. tag 从 state.settings 推断：clockHz=60 → hz60；musicTickMs=1000 → rollback；否则 default。
//      state 在面板 ready 时（驱动注入前）已发过一轮，驱动重发一次 {cmd:'ready'} 再取
//      （内核侧幂等：StartMusicTimer 有 null 门，其余只是重发快照）；
//   5. 时间预算：eval@4s + 就位≤3s + 测量10s ≈ 17s（A/B/C 跑 --seconds 22..28）；
//      D 跑再加交互 ≈8..18s（换歌取址是异步的，等落地最多 10s），--seconds 给 44。
(function () {
  // D 组开关：run.mjs 的 D 跑用带 `window.__M25_INTERACT=true;` 前缀的变体注入（out/ 现造）。
  var INTERACT = !!window.__M25_INTERACT;

  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var post = function (o) { try { window.chrome.webview.postMessage(JSON.stringify(o)); } catch (e) { } };
  var send = function (o) { post(o); };
  var log = function (t) { send({ cmd: 'log', text: t }); };
  var $ = function (id) { return document.getElementById(id); };
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
  async function until(fn, ms) {
    var deadline = now() + (ms || 8000);
    while (now() < deadline) { var v = fn(); if (v) return v; await wait(150); }
    return null;
  }
  function p95(arr) {
    if (!arr.length) return NaN;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
  }

  // ---------------- 仪表 ----------------
  var ticks = [];            // {at, positionMs, durationMs, playing, clockHz}
  var paintSamples = [];     // rAF 回调耗时 ms
  var settings = { clockHz: 0, musicTickMs: 0 };   // 0 = 还没收到 state（不猜默认值）
  var instrumented = false;

  function instrument() {
    if (instrumented) return;
    instrumented = true;
    window.chrome.webview.addEventListener('message', function (event) {
      var m = event.data;
      if (!m || !m.type) return;
      if (m.type === 'musicTick') {
        ticks.push({ at: now(), positionMs: +m.positionMs || 0, durationMs: +m.durationMs || 0, playing: !!m.playing, clockHz: m.clockHz });
        if (ticks.length > 1200) ticks.shift();
      } else if (m.type === 'state' && m.settings) {
        if (typeof m.settings.clockHz === 'number') settings.clockHz = m.settings.clockHz;
        if (typeof m.settings.musicTickMs === 'number') settings.musicTickMs = m.settings.musicTickMs;
      }
    });
    // 量 rAF 回调内的 JS 耗时（§8.6；C2 起是硬判据，C1 只记录）。
    var orig = window.requestAnimationFrame;
    window.requestAnimationFrame = function (cb) {
      return orig.call(window, function (t) {
        var s = now();
        try { cb(t); } finally { paintSamples.push(now() - s); }
      });
    };
    // state 在驱动注入前已发过：重发 ready 再取一份（内核幂等）。
    send({ cmd: 'ready' });
  }

  function tag() {
    var hz = settings.clockHz || (ticks.length ? ticks[ticks.length - 1].clockHz : 0);
    if (hz === 60) return 'hz60';
    if (settings.musicTickMs === 1000) return 'rollback';
    return 'default';
  }

  // 画出的位置：C2 读 transform:scaleX（width% 回落只兼容未重编的旧副本，量到旧行为会如实暴露）。
  function paintedRatio() {
    var fill = $('mFill');
    if (!fill) return null;
    var m = (fill.style.transform || '').match(/scaleX\(([\d.]+)\)/);
    if (m) return +m[1];
    var w = parseFloat(fill.style.width);
    return isNaN(w) ? null : w / 100;
  }
  function latestTick() { return ticks.length ? ticks[ticks.length - 1] : null; }
  function paintedMs() {
    var t = latestTick(), r = paintedRatio();
    if (!t || r === null || !t.durationMs) return null;
    return r * t.durationMs;
  }
  function expectedMs() {
    var t = latestTick();
    if (!t) return null;
    return t.playing ? t.positionMs + (now() - t.at) : t.positionMs;
  }

  // ---------------- 测量窗（误差判据=面板侧，§8.5；C1 只记录） ----------------
  async function measure(windowMs) {
    var t0 = now();
    var errs = [], fresh = [];
    while (now() - t0 < windowMs) {
      await wait(50);
      var p = paintedMs(), e = expectedMs(), t = latestTick();
      if (p !== null && e !== null && t && t.playing) {
        errs.push(Math.abs(p - e));
        fresh.push(now() - t.at);
      }
    }
    var win = now() - t0;
    // 窗口边界上的 tick 可能落在窗外：用时间戳精确数一遍。
    var n = ticks.filter(function (t) { return t.at >= t0 && t.at <= t0 + win; }).length;
    var paints = paintSamples.slice();
    var last = latestTick();
    return {
      ticks: n, window: Math.round(win),
      err95: +p95(errs).toFixed(1), errMax: errs.length ? +Math.max.apply(null, errs).toFixed(1) : NaN,
      paint95: +p95(paints).toFixed(2), paintMax: paints.length ? +Math.max.apply(null, paints).toFixed(2) : NaN,
      fresh: fresh.length ? Math.round(Math.max.apply(null, fresh)) : NaN,
      clockHz: settings.clockHz, tickMs: settings.musicTickMs,
      tickHz: last && typeof last.clockHz === 'number' ? last.clockHz : NaN
    };
  }

  // ---------------- 交互组（C2 才开；代码照骨架保留） ----------------
  function barRect() { var b = $('mBar'); return b ? b.getBoundingClientRect() : null; }
  function pointer(type, x, y) {
    var b = $('mBar');
    if (!b) return;
    var ev;
    try {
      ev = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
    } catch (e) {
      ev = new MouseEvent(type.replace('pointer', 'mouse'), { bubbles: true, cancelable: true, clientX: x, clientY: y });
    }
    b.dispatchEvent(ev);
  }
  async function samplePainted(ms) {
    var out = [], t0 = now();
    while (now() - t0 < ms) { var p = paintedMs(); if (p !== null) out.push({ t: now() - t0, pos: p }); await wait(50); }
    return out;
  }
  function backs(samples, tol) {
    var n = 0;
    for (var i = 1; i < samples.length; i++) if (samples[i].pos < samples[i - 1].pos - tol) n++;
    return n;
  }
  async function dragTo(ratio) {
    var r = barRect();
    if (!r) return null;
    var x = r.left + r.width * ratio, y = r.top + r.height / 2;
    pointer('pointerdown', x, y);
    await wait(120);
    pointer('pointermove', x, y);
    await wait(120);
    pointer('pointerup', x, y);
    return ratio;
  }

  async function interact() {
    var out = { drag: null, pause: null, seek: null, next: null };
    var t, r, samples, target;

    // D1 拖动：拖到 70%，松手后 1.5s 内画出的位置不得退回拖动前的区域。
    t = latestTick();
    r = await dragTo(0.7);
    if (t && r !== null) {
      target = r * t.durationMs;
      samples = await samplePainted(1500);
      var backToOld = samples.filter(function (s) { return s.pos < target - 2000; }).length;
      out.drag = { back: backToOld, target: Math.round(target), n: samples.length };
    }

    // D2 暂停：点播放钮，1.2s 内画出位置极差 < 50ms 视为冻结；再点恢复。
    var toggle = $('mToggle');
    if (toggle) {
      toggle.click();
      await wait(400);
      samples = await samplePainted(1200);
      var poss = samples.map(function (s) { return s.pos; });
      var spread = poss.length ? Math.max.apply(null, poss) - Math.min.apply(null, poss) : NaN;
      out.pause = { frozen: poss.length > 3 && spread < 50, spread: Math.round(spread), n: poss.length };
      toggle.click(); // 恢复播放
      await wait(400);
    }

    // D3 seek：再拖到 30%（显式位置变更），落点后不得回跳。
    t = latestTick();
    r = await dragTo(0.3);
    if (t && r !== null) {
      target = r * t.durationMs;
      samples = await samplePainted(1500);
      out.seek = { back: backs(samples, 250), target: Math.round(target), n: samples.length };
    }

    // D4 换歌：下一首（播放页/音乐页的 transport 按钮 data-music="next"；单曲队列手动 next
    // 会绕回同一首从头放，位置同样归零）。取址是异步的（H9：等落地再采样，不靠固定延时）：
    // 落地前旧歌还在放、位置继续前进是内核真相，不算回跳；落地后不得被旧歌在途 tick 拉回。
    var next = document.querySelector('[data-music="next"]');
    if (next) {
      var oldPos = paintedMs() || 0;
      next.click();
      var landed = await until(function () {
        var p = paintedMs();
        return p !== null && p < oldPos - 2000;
      }, 10000);
      samples = await samplePainted(1500);
      var pulledBack = samples.filter(function (s) { return s.pos > oldPos + 2000; }).length;
      out.next = { back: pulledBack, reset: !!landed && samples.length > 0 && samples[0].pos < oldPos, n: samples.length };
    }
    return out;
  }

  // ---------------- 主步骤（H9 重试门） ----------------
  var attempts = 0;
  async function step() {
    attempts++;
    // 音乐页就位：左导航点「音乐」，等 #mBar 出现且有 tick 流入。
    var nav = document.querySelector('[data-view="music"]');
    if (nav) nav.click();
    var bar = await until(function () { return $('mBar'); }, 3000);
    if (!bar) return false;
    instrument();
    var gotTick = await until(function () { return latestTick(); }, 6000);
    if (!gotTick) return false;
    // state 重发后 settings 到位再测（tag 推断要用）。
    await until(function () { return settings.clockHz > 0 && settings.musicTickMs > 0; }, 3000);

    var rep = await measure(10000);
    log('m25 report ' + tag() + ' ticks=' + rep.ticks + ' window=' + rep.window
      + ' err95=' + rep.err95 + ' errMax=' + rep.errMax
      + ' paint95=' + rep.paint95 + ' paintMax=' + rep.paintMax + ' fresh=' + rep.fresh
      + ' clockHz=' + rep.clockHz + ' tickMs=' + rep.tickMs + ' tickHz=' + rep.tickHz);

    if (INTERACT && tag() === 'default') {
      var it = await interact();
      log('m25 interact drag=' + JSON.stringify(it.drag) + ' pause=' + JSON.stringify(it.pause)
        + ' seek=' + JSON.stringify(it.seek) + ' next=' + JSON.stringify(it.next));
    }
    log('m25 drive done (tag=' + tag() + ', attempts=' + attempts + ', interact=' + INTERACT + ')');
    return true;
  }

  (async function () {
    for (var i = 0; i < 40; i++) {
      try { if (await step()) return; } catch (e) { log('m25 drive error: ' + (e && e.message || e)); }
      await wait(900);
    }
    log('m25 drive GAVE UP after 40 attempts');
  })();
})();
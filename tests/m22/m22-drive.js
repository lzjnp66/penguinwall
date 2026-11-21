// M22 C2 面板驱动（--eval-file 注入，启动后 4s 执行）。独立 IIFE，helper 自带（H18）。
// 不依赖 app.js 内部状态（S 是闭包）：自己挂 chrome.webview message 监听数 musicTick，
// 读它身上的 M22 新字段 audioIndex/energy/audioPending（C2 起内核随 tick 下发，与桌面层
// 同一份缓存帧、同一个 FrameAt 口径——§2.4 同源判据的面板半边）。
//
// 两种跑法（run.mjs 用前缀变体切换，out/ 现造不入库）：
//   默认（__M22_HZ 未设）：等分析就绪 → 30s 测量窗（ai 必须跟 floor(pos/1000*clockHz)±1，
//     energy 0..255，无 audioPending）→ seek 60s（ai 应跳到 ≈1800）→ 暂停 2.4s（ai/energy
//     冻结，极差 0）→ 恢复。回报 `ui: m22 report main …` 与 `ui: m22 interact seek={…} pause={…}`；
//     暂停窗用 `ui: m22 pause-start/end` 两条日志圈出时间戳，run.mjs 拿同一窗口里桌面探针
//     ack 的 ai/e 与面板回报逐值比对（同源硬证据）。
//   __M22_HZ=60：等就绪 → 6s 按 30fps 口径采样 → {cmd:'setting',key:'clockHz',value:60}
//     → 12s 采样：改频后、重析完成前 ai 仍按【缓存行自己的 fps=30】走，完成后按 60 走，
//     两个口径都不沾的样本记 bad。回报 `ui: m22 report hz …`。
//
// H9：面板会自己重载一次——所有等待都走 until() 重试，音乐没开/分析没就绪就继续等。
(function () {
  var HZ = window.__M22_HZ || 0;
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var post = function (o) { try { window.chrome.webview.postMessage(JSON.stringify(o)); } catch (e) { } };
  var log = function (t) { post({ cmd: 'log', text: t }); };
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
  async function until(fn, ms) {
    var deadline = now() + (ms || 8000);
    while (now() < deadline) { var v = fn(); if (v) return v; await wait(200); }
    return null;
  }

  var ticks = [];
  var last = function () { return ticks.length ? ticks[ticks.length - 1] : null; };
  window.chrome.webview.addEventListener('message', function (event) {
    var m = event.data;
    if (!m || m.type !== 'musicTick') return;
    ticks.push({
      at: now(), pos: +m.positionMs || 0, dur: +m.durationMs || 0, playing: !!m.playing,
      hz: +m.clockHz || 0,
      ai: (typeof m.audioIndex === 'number') ? m.audioIndex : undefined,
      e: (typeof m.energy === 'number') ? m.energy : undefined,
      pend: !!m.audioPending
    });
    if (ticks.length > 4000) ticks.shift();
  });
  post({ cmd: 'ready' });   // state/tick 通道幂等重开（H9 重载后驱动还在才收得到）

  function ruleBad(t, hz) {
    if (t.ai === undefined) return 1;
    return Math.abs(t.ai - Math.floor(t.pos / 1000 * hz)) > 1 ? 1 : 0;
  }

  async function main() {
    var opened = await until(function () { var t = last(); return t && t.dur > 0; }, 20000);
    if (!opened) { log('m22 drive: music never opened'); return; }
    var ready = await until(function () { var t = last(); return t && t.ai !== undefined; }, 40000);
    log('m22 ready=' + (ready ? 1 : 0) + ' pos=' + Math.round(last().pos));
    if (!ready) return;

    if (HZ === 60) {
      var pre = [], t0 = now();
      while (now() - t0 < 6000) { await wait(250); var a = last(); if (a) pre.push(a); }
      var preBad = 0;
      for (var i = 0; i < pre.length; i++) preBad += ruleBad(pre[i], 30);
      post({ cmd: 'setting', key: 'clockHz', value: 60 });
      log('m22 hz-set 60');
      var postS = [], bad = 0, t1 = now();
      while (now() - t1 < 12000) {
        await wait(250);
        var b = last();
        if (!b) continue;
        postS.push(b);
        // 改频过渡期：旧缓存行按自己的 30fps 服务，新行落地后按 60——两个口径都算对，
        // 都不沾才是错（FrameAt 用缓存行 fps，不是当前 ClockHz）。
        if (ruleBad(b, 30) && ruleBad(b, 60)) bad++;
      }
      var fin = last();
      log('m22 report hz pre=' + pre.length + ' preBad=' + preBad + ' n=' + postS.length
        + ' bad=' + bad + ' finalHz=' + fin.hz + ' finalOk=' + (ruleBad(fin, 60) ? 0 : 1)
        + ' finalAi=' + fin.ai + ' pos=' + Math.round(fin.pos));
      return;
    }

    // ---- 30s 测量窗（无交互；seek/pause 在窗口之后，不污染帧数/连续性口径）
    var samples = [], start = now();
    while (now() - start < 30000) {
      await wait(250);
      var t = last();
      if (t) samples.push(t);
    }
    var aiBad = 0, eBad = 0, pendN = 0, exact = 0;
    for (var j = 0; j < samples.length; j++) {
      var s = samples[j];
      aiBad += ruleBad(s, s.hz);
      if (s.ai === Math.floor(s.pos / 1000 * s.hz)) exact++;
      if (!(s.e >= 0 && s.e <= 255)) eBad++;
      if (s.pend) pendN++;
    }
    var hz = last().hz;
    log('m22 report main n=' + samples.length + ' win=' + Math.round(now() - start)
      + ' aiBad=' + aiBad + ' exact=' + exact + ' eBad=' + eBad + ' pend=' + pendN + ' hz=' + hz);

    // ---- seek 60s：位置是唯一真相，下一帧就是新位置的帧（30fps → ai≈1800）
    post({ cmd: 'music', action: 'seek', positionMs: 60000 });
    await wait(1500);
    var sk = last();
    var seekRep = { target: 60000, pos: Math.round(sk.pos), ai: sk.ai, e: sk.e };

    // ---- 暂停：内核继续发当前帧（playing:false），ai/energy 必须冻结
    post({ cmd: 'music', action: 'toggle' });
    await wait(700);
    log('m22 pause-start');
    var ps = [], pEnd = now() + 2400;
    while (now() < pEnd) { await wait(200); var p = last(); if (p) ps.push(p); }
    log('m22 pause-end');
    var aiMin = Infinity, aiMax = -Infinity, eMin = Infinity, eMax = -Infinity;
    for (var k = 0; k < ps.length; k++) {
      aiMin = Math.min(aiMin, ps[k].ai); aiMax = Math.max(aiMax, ps[k].ai);
      eMin = Math.min(eMin, ps[k].e); eMax = Math.max(eMax, ps[k].e);
    }
    var pauseRep = {
      ai: ps.length ? ps[0].ai : null, e: ps.length ? ps[0].e : null,
      spread: aiMax - aiMin, eSpread: eMax - eMin, n: ps.length,
      playing: ps.length ? ps[ps.length - 1].playing : null
    };
    post({ cmd: 'music', action: 'toggle' });   // 恢复，别把音乐停在暂停上
    await wait(400);
    log('m22 interact seek=' + JSON.stringify(seekRep) + ' pause=' + JSON.stringify(pauseRep));
  }

  main().catch(function (e) { log('m22 drive error: ' + (e && e.message || e)); });
})();
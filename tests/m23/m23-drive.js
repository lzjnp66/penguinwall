// M23 面板驱动（--eval-file 注入，启动后执行）。独立 IIFE，helper 自带（H18）。
// 不依赖 app.js 内部状态（S 是闭包）：自己挂 chrome.webview message 监听，
//   - musicTick：数 styleIntensity（M23 新字段）/audioIndex/audioPending；
//   - state：读 settings.lyric.autoStyle（判断依据）与 settings.lyric.library（条目 audioReactive）。
// 模式（run.mjs 用前缀 window.__M23_MODE 切换，out/ 现造不入库）：
//   pick    等分析就绪 → 等 autoStyle 出现 → 回报判断依据/当前条目 audioReactive/si 计数，
//           再切到动画库页与正在播放页做 DOM 采证（详情「音频强度」「风格档」、own bar「自动风格」）。
//   bound   等就绪 → 回报 bound 档（autoStyle 必须 null、si 必须 0）→ 解绑 bound.js → 回报 title 档。
//   default 先把 plain.js 设为默认 → 等就绪 + autoStyle → 回报 kept default。
//   off     auto_style=0：等就绪 → 回报 autoStyle null、siSeen 0。
//   hardoff --no-audio：等 8s → 回报 aiSeen 0（连音频字段都没有）。
// H9：面板会自己重载一次——所有等待都走 until() 重试。
(function () {
  var MODE = window.__M23_MODE || 'pick';
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var post = function (o) { try { window.chrome.webview.postMessage(JSON.stringify(o)); } catch (e) { } };
  var log = function (t) { post({ cmd: 'log', text: t }); };
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
  async function until(fn, ms) {
    var deadline = now() + (ms || 8000);
    while (now() < deadline) { var v = fn(); if (v) return v; await wait(200); }
    return null;
  }

  var ticks = { n: 0, aiSeen: 0, siSeen: 0, si: null, pend: 0, pendPre: 0, earlyStyle: 0 };
  // state 消息里 settings 与 music 是平级的两块（BuildState）：settings 进 state，
  // music（含 track.source/id，解绑要用）单独存——早先误把 music 当 settings 的子键等，永远等不到。
  var state = null, musicState = null;
  window.chrome.webview.addEventListener('message', function (event) {
    var m = event.data;
    if (!m) return;
    if (m.type === 'musicTick') {
      ticks.n++;
      if (typeof m.audioIndex === 'number') ticks.aiSeen++;
      if (m.audioPending) { ticks.pend++; if (ticks.aiSeen === 0) ticks.pendPre++; }
      if (typeof m.styleIntensity === 'number') {
        ticks.siSeen++; ticks.si = m.styleIntensity;
        if (ticks.aiSeen === 0) ticks.earlyStyle++;   // 分析没就绪不该有强度字段
      }
    } else if (m.type === 'state' && m.settings) {
      state = m.settings;
      musicState = m.music || null;
    }
  });
  post({ cmd: 'ready' });   // state/tick 通道幂等重开，也触发内核 SyncLyricLibrary（H9）

  function lyric() { return (state && state.lyric) || {}; }
  function library() { return lyric().library || {}; }
  function entryByFile(file) {
    var list = library().entries || [];
    for (var i = 0; i < list.length; i++) if (list[i].file === file) return list[i];
    return null;
  }
  function entryById(id) {
    var list = library().entries || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function snap() {
    var lib = library();
    var auto = lyric().autoStyle || null;
    var cur = entryById(lib.currentId);
    var def = entryById(lib.defaultId);
    return {
      auto: auto ? { tier: auto.tier, intensity: auto.intensity, bpm: auto.bpm,
        energy: auto.energy, brightness: auto.brightness, file: auto.file, reason: auto.reason } : null,
      matchedBy: lib.matchedBy, currentFile: cur ? cur.file : null,
      curReactive: cur ? cur.audioReactive : null, curTier: cur ? cur.styleTier : null,
      defFile: def ? def.file : null,
      allReactive: (lib.entries || []).filter(function (e) { return e.audioReactive > 0; })
        .map(function (e) { return e.file + '=' + e.audioReactive; }).join(','),
      siSeen: ticks.siSeen, si: ticks.si, aiSeen: ticks.aiSeen, pend: ticks.pend,
      pendPre: ticks.pendPre, earlyStyle: ticks.earlyStyle
    };
  }
  function report(tag) { log('m23 report ' + tag + ' ' + JSON.stringify(snap())); }

  async function domProof() {
    // 动画库页：当前条目详情应显示「音频强度」「风格档」（M23 面板可见性）
    var out = { detail: 0, own: 0, detailText: '', ownText: '' };
    try {
      var btn = document.querySelector('[data-view="lyrics"]');
      if (btn) { btn.click(); await wait(900); }
      var d = document.querySelector('.lyb-detail');
      if (d) {
        out.detailText = d.innerText.replace(/\s+/g, ' ').slice(0, 220);
        out.detail = (d.innerText.indexOf('音频强度') >= 0 && d.innerText.indexOf('风格档') >= 0) ? 1 : 0;
      }
      var mb = document.querySelector('[data-view="music"]');
      if (mb) { mb.click(); await wait(900); }
      // own bar（lyricOwnBar）挂在「正在播放」player 视图，不在歌单 music 视图：
      // 从音乐页的封面/标题（data-view="player"）再点进去才看得到「自动风格」徽标。
      var pb = document.querySelector('[data-view="player"]');
      if (pb) { pb.click(); await wait(900); }
      var o = document.querySelector('.own-anim');
      if (o) {
        out.ownText = o.innerText.replace(/\s+/g, ' ').slice(0, 160);
        out.own = o.innerText.indexOf('自动风格') >= 0 ? 1 : 0;
      }
    } catch (e) { out.err = String(e).slice(0, 120); }
    log('m23 dom ' + JSON.stringify(out));
  }

  // 播放由驱动在注入之后发起（{cmd:'music',action:'play',source:'file'}，与 --music 同一条
  // PlayTrack 路径）：--eval-file 固定启动后 4s 才注入，若用 --music 抢先放歌，分析就绪会落在
  // 注入之前——「就绪前 pending 无强度」看不到、R3 的绑定索引也赶不上就绪事件。驱动自己放歌，
  // 就绪必然发生在注入之后，时序不再靠轨道长度去赌。hardoff 模式例外（--music 走 CLI 路径）。
  function playTrack() {
    var t = window.__M23_TRACK;
    if (!t) return;
    post({ cmd: 'music', action: 'play', source: 'file', id: t,
      name: t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''), durationMs: 0 });
    log('m23 play ' + t);
  }

  async function main() {
    var opened = await until(function () { return state && musicState; }, 20000);
    if (!opened) { log('m23 drive: no state'); return; }

    if (MODE === 'hardoff') {
      await wait(8000);
      report('hardoff');
      return;
    }

    if (MODE === 'bound') {
      // bound.js / title.js 是这一跑前才放进 lyric\ 的：先整理索引让文件头绑定生效，
      // 再放歌——绑定必须在分析就绪之前落位，否则就绪事件会先按默认档挑一次 calm 候选。
      post({ cmd: 'libraryRebuild' });
      log('m23 rebuild sent');
      await until(function () { return entryByFile('bound.js'); }, 20000);
      playTrack();
      await until(function () { return library().matchedBy === 'bound'; }, 20000);
      var readyB = await until(function () { return ticks.aiSeen > 0; }, 45000);
      log('m23 ready=' + (readyB ? 1 : 0) + ' pendPre=' + ticks.pendPre);
      await wait(5000);   // 给 autoStyle 充分的时间出现（它不该出现）
      report('bound');
      var bound = entryByFile('bound.js');
      var track = (musicState && musicState.track) || null;
      if (bound && track) {
        var key = (track.source || '') + ':' + (track.id || '');
        post({ cmd: 'libraryUnbind', id: bound.id, trackKey: key });
        log('m23 unbind ' + key);
        await wait(5000);
        report('title');
      }
      return;
    }

    if (MODE === 'default') {
      var plain = await until(function () { return entryByFile('plain.js'); }, 15000);
      if (plain) { post({ cmd: 'libraryDefault', id: plain.id }); log('m23 default-set plain.js'); }
      playTrack();
      var readyD = await until(function () { return ticks.aiSeen > 0; }, 45000);
      log('m23 ready=' + (readyD ? 1 : 0) + ' pendPre=' + ticks.pendPre);
      await until(function () { var a = lyric().autoStyle; return a && a.file === 'plain.js'; }, 30000);
      await wait(1500);
      report('default');
      return;
    }

    playTrack();
    var ready = await until(function () { return ticks.aiSeen > 0; }, 45000);
    log('m23 ready=' + (ready ? 1 : 0) + ' pendPre=' + ticks.pendPre);

    if (MODE === 'off') {
      await wait(5000);
      report('off');
      return;
    }

    // pick：等自动风格决定落地
    var applied = await until(function () { return lyric().autoStyle; }, 30000);
    await wait(1500);
    report('pick');
    if (applied) await domProof();
  }

  main();
})();
// M29 C1 · D11 优先级观察驱动（R5）：不放生成、不碰 LLM，只看「正在放的歌匹配到哪一档」。
// 种子库由 run.mjs 写好（绑定档/歌名档 + 默认档）。
// 关键：--music-lx 只在 SeedQueueFromOptions 里设 _now，不走 PlayTrack/SyncLyricLibrary，
// 所以这里经面板「播放」命令重放当前曲目（PlayFromPanel -> PlayTrack -> SyncLyricLibrary），
// 让库真正按 D11 解析一次，再把 head 的匹配方式与详情里的画像 label 报回去。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  var send = function (m) { window.chrome.webview.postMessage(JSON.stringify(m)); };
  var tries = 0;
  var played = false;
  function tick() {
    tries++;
    if (!played) {
      // 重放当前曲目（wy:347230，名字与 CLI 一致 -> titleKey 与种子条目对得上）。
      send({ cmd: 'music', action: 'play', source: 'wy', id: '347230', name: '347230' });
      played = true;
      post('d11 replay sent');
    }
    var nav = q('[data-view="lyrics"]');
    if (nav && !q('.lyb')) nav.click();
    var head = q('.lyb-head');
    var headText = head ? head.textContent.replace(/\s+/g, ' ') : '';
    // 解析到位的标志：head 出现「按绑定」或「按歌名」（而不是初始的「内置」）。
    if (headText.indexOf('按绑定') >= 0 || headText.indexOf('按歌名') >= 0) {
      var row = q('[data-lyb="select"]');
      if (row) row.click();
      setTimeout(function () {
        var detail = q('.lyb-detail');
        var text = detail ? detail.textContent : '';
        var mood = text.indexOf('绑定档') >= 0 ? '绑定档'
          : text.indexOf('歌名档') >= 0 ? '歌名档'
          : text.indexOf('默认档') >= 0 ? '默认档' : '(none)';
        post('d11 head=' + headText);
        post('d11 mood=' + mood);
        post('d11 done');
      }, 800);
      return;
    }
    if (tries > 40) { post('d11 TIMEOUT head=' + headText); return; }
    setTimeout(tick, 1000);
  }
  setTimeout(tick, 4500);
})();
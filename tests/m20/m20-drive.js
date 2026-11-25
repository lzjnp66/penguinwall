// M20 · 面板驱动（--eval-file 注入，独立 IIFE，helper 不共享——H18）。
// 做三件事：
//   1. 每 300ms 发一条 probe tick（内核收到即落日志）——「拍图不阻塞主流程」的测量通道：
//      UI 线程若被同步卡住，tick 的日志时间戳会断流。
//   2. 切到动画库视图，每 2s 报一次 DOM 现状：行数 / 头像位缩略图数 / 「预览失败」徽标
//      （带 title 原因）/ 详情预览图 / 详情失败文案。
//   3. 详情里先看到好条目（m20a）的预览图后，点一次坏条目（m20b）的行，
//      让详情失败文案也进入后续报告。
(function () {
  var post = function (t) {
    window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t }));
  };
  post('m20 drive start t=' + Date.now());

  var ticks = 0;
  setInterval(function () {
    ticks++;
    post('m20 tick n=' + ticks + ' t=' + Date.now());
  }, 300);

  var tries = 0;
  var opener = setInterval(function () {
    tries++;
    var btn = document.querySelector('.nav[data-view="lyrics"]');
    if (btn) { btn.click(); post('m20 nav clicked'); clearInterval(opener); }
    else if (tries > 60) { post('m20 nav missing'); clearInterval(opener); }
  }, 250);

  var clickedBad = false;
  setInterval(function () {
    var rows = document.querySelectorAll('.lyb-row');
    var imgs = document.querySelectorAll('.lyb-row .lyb-avatar img');
    var fails = [];
    var flags = document.querySelectorAll('.lyb-row .lyb-flag.warn');
    for (var i = 0; i < flags.length; i++) {
      if (flags[i].textContent === '预览失败')
        fails.push(flags[i].getAttribute('title') || '(no title)');
    }
    var detailImg = document.querySelector('.lyb-preview img');
    var detailFail = document.querySelector('.lyb-preview .fail');
    post('m20 ui rows=' + rows.length + ' imgs=' + imgs.length +
      ' fail=' + (fails.length ? fails.join(' | ').slice(0, 160) : '(none)') +
      ' detailImg=' + (detailImg ? 'yes' : 'no') +
      ' detailFail=' + (detailFail ? detailFail.textContent.slice(0, 120) : '(none)'));
    if (!clickedBad && detailImg) {
      var bad = document.querySelector('[data-lyb="select"][data-lyric-id="m20b"]');
      if (bad) { bad.click(); clickedBad = true; post('m20 clicked bad row'); }
    }
  }, 2000);
})();
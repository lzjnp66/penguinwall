// M29 C2 主歌/副歌截图驱动（--eval-file 注入；前缀由 run-real.mjs 写入 __M29_SEEK_MS）。
// 手法照 m22-seek：反复 seek 把播放位置钉在目标段中点，让 8s 处的 --lyric-shot 截到该段画面。
// 30 次 × 300ms = 9s，覆盖 8s 截图时刻；截图后进程按 --seconds 自退。零 LLM 请求。
(function () {
  var raw = function (o) { try { window.chrome.webview.postMessage(JSON.stringify(o)); } catch (e) { } };
  var target = window.__M29_SEEK_MS;
  var i = 0;
  (function loop() {
    raw({ cmd: 'music', action: 'seek', positionMs: target });
    i++;
    if (i < 30) setTimeout(loop, 300);
    else raw({ cmd: 'log', text: 'probe: m29 seek positionMs=' + target });
  })();
})();
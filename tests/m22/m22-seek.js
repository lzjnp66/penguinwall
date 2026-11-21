// M22 C3 像素判据面板驱动（--eval-file 注入，启动后 4s 执行）：把播放位置 seek 到
// 能量起伏轨的轻段（20s，轻段 16–32s），让 8s 处的 --lyric-shot 截到轻段画面；
// 对照跑（不注入本驱动）同一时刻截到的是响段（0–16s）。同一份音轨、同一个渲染器、
// 同一个截图时刻，唯一变量是能量——「像素随能量变化」的干净对照。
(function () {
  var post = function (o) { try { window.chrome.webview.postMessage(JSON.stringify(o)); } catch (e) { } };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function main() {
    // 等音乐真的开了再 seek（H9：面板可能自己重载，幂等重试）
    for (var i = 0; i < 20; i++) {
      post({ cmd: 'music', action: 'seek', positionMs: 20000 });
      await wait(300);
    }
    post({ cmd: 'log', text: 'm22 seek-quiet: positionMs=20000 (quiet segment 16-32s)' });
  }
  main();
})();
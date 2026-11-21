// M23 桌面歌词层探针渲染器（作为 tier=lively 的库条目被自动挑中，不是 --lyric-layer 注入——
// 注入会 pin 住渲染器，自动挑选就换不动了）。照 m22-probe.js 的套路：收 penguin-clock，
// 数 clocks，把最近一帧的 audioIndex/energy/styleIntensity 与累计校验放进 penguin-ack 的
// first 字段——OnAck 把 first 原样写进 drift 日志，run.mjs 据此断言桌面层真收到了 M23 强度。
//   ai   最近一帧 audioIndex（null = 还没收到带音频字段的帧）
//   e    最近一帧 energy
//   si   最近一帧 styleIntensity（null = 内核没发——M23 关着/没决定/老内核）
//   siN  累计收到 styleIntensity 的帧数
//   bad  |audioIndex - floor(positionMs/1000*clockHz)| > 1 的累计次数
//   pend 累计 audioPending:true 帧数
(function () {
  var clocks = 0, pend = 0, aiSeen = 0, bad = 0, siN = 0;
  var ai = null, e = null, si = null, hz = 0, pos = 0;
  if (window.chrome && window.chrome.webview && window.chrome.webview.addEventListener) {
    window.chrome.webview.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m || m.type !== 'penguin-clock') return;
      clocks++; hz = +m.clockHz || 0; pos = +m.positionMs || 0;
      if (m.audioPending) pend++;
      if (typeof m.audioIndex === 'number') {
        aiSeen++; ai = m.audioIndex; e = m.energy;
        if (Math.abs(m.audioIndex - Math.floor(pos / 1000 * hz)) > 1) bad++;
      }
      if (typeof m.styleIntensity === 'number') { siN++; si = m.styleIntensity; }
    });
  }
  setInterval(function () {
    try {
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack', version: 'penguin.lyric/1',
        positionMs: pos, seen: clocks > 0, clocks: clocks,
        first: 'ai=' + ai + ' e=' + e + ' si=' + si + ' siN=' + siN + ' bad=' + bad + ' pend=' + pend
      }));
    } catch (err) { }
  }, 400);
})();
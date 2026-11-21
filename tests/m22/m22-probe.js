// M22 C2 桌面歌词层探针渲染器（--lyric-layer 注入，静态入库）。只读契约既有字段，不改产品协议。
// 收 penguin-clock，数 clocks（桌面实收帧率 = drift 日志 clocks 斜率，照 m25 §8.9），
// 并把最近一帧的 audioIndex/energy/clockHz 与累计校验放进 penguin-ack 的 first 字段——
// OnAck 把 first 原样写进 drift 日志，run-c2.mjs 据此断言：
//   ai   最近一帧 audioIndex（null = 还没收到带音频字段的帧）
//   e    最近一帧 energy
//   hz   最近一帧 clockHz（页面永远不猜频率）
//   bad  |audioIndex - floor(positionMs/1000*clockHz)| > 1 的累计次数（30Hz 档必须 0；
//        改频过渡跑 G 档不看它——缓存行按自己的 fps 服务，drive 的双口径判据才作数）
//   pend 累计 audioPending:true 帧数（分析就绪前/降级档 >0）
//   beats 累计 beat=1 帧数（合成点击轨每 0.5s 一拍，必须 >0）
// ack 每 400ms 一条：OnAck 前 3 条每条记日志、之后每 5 条记一条 → 每 2s 一条 drift，
// 保证 drive 的 2.4s 暂停窗里至少有一条桌面 ack 可供同源比对。
(function () {
  var clocks = 0, pend = 0, aiSeen = 0, bad = 0, beats = 0;
  var ai = null, e = null, hz = 0, pos = 0;
  if (window.chrome && window.chrome.webview && window.chrome.webview.addEventListener) {
    window.chrome.webview.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m || m.type !== 'penguin-clock') return;
      clocks++; hz = +m.clockHz || 0; pos = +m.positionMs || 0;
      if (m.audioPending) pend++;
      if (typeof m.audioIndex === 'number') {
        aiSeen++; ai = m.audioIndex; e = m.energy;
        if (m.beat) beats++;
        if (Math.abs(m.audioIndex - Math.floor(pos / 1000 * hz)) > 1) bad++;
      }
    });
  }
  setInterval(function () {
    try {
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack', version: 'penguin.lyric/1',
        positionMs: pos, seen: clocks > 0, clocks: clocks,
        first: 'ai=' + ai + ' e=' + e + ' hz=' + hz + ' bad=' + bad + ' pend=' + pend + ' beats=' + beats
      }));
    } catch (err) { }
  }, 400);
})();
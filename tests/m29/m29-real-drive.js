// M29 C2 真生成驱动（--eval-file 注入；前缀由 run-real.mjs 写入 __M29_BASE/__M29_MODEL）。
// 手法照 m29-drive + m31 B 组缓解：设置页 -> 预设 magpie（免 key 通道）-> 填真网关/模型
// -> AI 写动画 -> 进入「正在分析情绪/正在生成」后**暂停音乐**（避开 core/fallback.mjs 的
// 流媒体 5XX unhandled rejection 崩溃，HANDOFF §4.5 第 8 条，未修产品）-> 等结论 -> quit 早退。
// 真网关单次 ~175s（qwen3.8-flash，reasoning 重）；沙箱 ini llm_timeout=600 后单 Pass 合法
// 上限 600s；收尾第三步起内核等待窗 = timeout×尝试数+宽限（质量重试在窗内合法跑完），
// Pass 1 + Pass 2 串行最坏 ~1920s，安全计数 1900s（正常完成 quit 早退，不白等）。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var raw = function (o) { window.chrome.webview.postMessage(JSON.stringify(o)); };
  var q = function (sel) { return document.querySelector(sel); };
  function setInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    // M34：模型格已是原生 <select>——值不在选项里就先补一条（内核 ModelChoices 本就会
    // 把手打名字并进列表，这里等价模拟「该模型在列表里」），再选中 + change，走用户挑选
    // 的同一条提交路。其余格仍是 <input>，走原路。判据不变，只是驱动说新元素的语言。
    if (el.tagName === 'SELECT') {
      var found = false;
      for (var i = 0; i < el.options.length; i++) if (el.options[i].value === value) { found = true; break; }
      if (!found) {
        var opt = document.createElement('option');
        opt.value = value;
        opt.textContent = value;
        el.appendChild(opt);
      }
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function setProvider(id) {
    var el = q('[data-llm="provider"]');
    if (!el) return false;
    el.value = id;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function statusText() {
    var fields = q('.llm-fields');
    if (!fields || !fields.parentNode) return '';
    var warn = fields.parentNode.querySelector('.warn-line');
    return warn ? warn.textContent : '';
  }
  function openSettings() {
    var nav = q('[data-view="settings"]');
    if (nav && !q('.llm-fields')) nav.click();
    return !!q('.llm-fields');
  }
  function click(sel) {
    var el = q(sel);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  function quit() { setTimeout(function () { raw({ cmd: 'quit' }); }, 800); }
  var paused = false;
  var started = Date.now();
  // 驱动变更（M29 第三步 m31 回归定性同类加固，产品判据不动）：隐藏/被遮挡页的链式
  // setTimeout 会进 Chromium intensive throttling（~5 分钟后每分钟才醒一次）——m31 B 组
  // step3 实测因此漏捕「没成功」文案。真生成 Pass1+Pass2 可达数百秒，同一风险。修法：
  // 轮询保留（暂停音乐/补点击/1900s 兜底仍靠它），终态判定加 MutationObserver 双通道
  // （DOM 一变即查，不受计时器节流影响），finished 门保证 done/quit 恰好一次；心跳留证据。
  var finished = false;
  var polls = 0;
  var mo = null;
  var moStarted = false;
  function finish(status, via) {
    if (finished) return;
    finished = true;
    if (mo) mo.disconnect();
    post('done via ' + via + ' after ' + (Date.now() - started) + 'ms, polls=' + polls + ', hidden=' + document.hidden);
    post('done status=' + status);
    quit();
  }
  function lookTerminal(via) {
    if (finished) return;
    var s = statusText();
    if (s.indexOf('已换上') >= 0 || s.indexOf('已存进动画库') >= 0 || s.indexOf('没成功') >= 0) finish(s, via);
  }
  mo = new MutationObserver(function () { lookTerminal('mutation'); });
  var steps = [];
  steps.push(function () { post('nav ' + openSettings()); });
  steps.push(function () { post('provider ' + setProvider('magpie')); });
  steps.push(function () {
    var ok = setInput('base', window.__M29_BASE);
    ok = setInput('model', window.__M29_MODEL) && ok;
    post('filled ' + ok + ' (magpie 免 key，不填密钥)');
  });
  steps.push(function () { post('generate ' + click('[data-cmd="lyricAi"]')); });
  steps.push(function tick() {
    if (finished) return;
    if (!moStarted) {
      mo.observe(document.body, { childList: true, subtree: true, characterData: true });
      moStarted = true;
    }
    polls++;
    var status = statusText();
    var busy = status.indexOf('正在生成') >= 0 || status.indexOf('正在分析情绪') >= 0;
    if (busy && !paused) {
      paused = true;
      raw({ cmd: 'music', action: 'toggle' });
      post('music paused for generation (m31 缓解)');
    }
    lookTerminal('poll');
    if (finished) return;
    if (Date.now() - started > 1900000) {
      finish('TIMEOUT(1900s)', 'timeout');
      return;
    }
    if (!busy) click('[data-cmd="lyricAi"]');
    if (polls % 15 === 0) post('wait heartbeat polls=' + polls + ' hidden=' + document.hidden + ' status=' + status);
    setTimeout(tick, 2000);
  });
  var at = 0;
  function next() {
    if (at >= steps.length) return;
    try { steps[at++](); } catch (error) { post('driver error: ' + error); }
    if (at < steps.length) setTimeout(next, 900);
  }
  setTimeout(next, 3500);
})();
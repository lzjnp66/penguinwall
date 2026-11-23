// M29 C2 真生成驱动（--eval-file 注入；前缀由 run-real.mjs 写入 __M29_BASE/__M29_MODEL）。
// 手法照 m29-drive + m31 B 组缓解：设置页 -> 预设 magpie（免 key 通道）-> 填真网关/模型
// -> AI 写动画 -> 进入「正在分析情绪/正在生成」后**暂停音乐**（避开 core/fallback.mjs 的
// 流媒体 5XX unhandled rejection 崩溃，HANDOFF §4.5 第 8 条，未修产品）-> 等结论 -> quit 早退。
// 真网关单次 ~175s（qwen3.8-flash，reasoning 重）；沙箱 ini llm_timeout=600 后单 Pass 合法
// 上限 600s，Pass 1 + Pass 2 串行最坏 ~1200s，安全计数 1320s（正常完成 quit 早退，不白等）。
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
    var status = statusText();
    var busy = status.indexOf('正在生成') >= 0 || status.indexOf('正在分析情绪') >= 0;
    if (busy && !paused) {
      paused = true;
      raw({ cmd: 'music', action: 'toggle' });
      post('music paused for generation (m31 缓解)');
    }
    if (status.indexOf('已换上') >= 0 || status.indexOf('已存进动画库') >= 0 || status.indexOf('没成功') >= 0) {
      post('done status=' + status);
      quit();
      return;
    }
    if (Date.now() - started > 1320000) {
      post('done status=TIMEOUT(1320s)');
      quit();
      return;
    }
    if (!busy) click('[data-cmd="lyricAi"]');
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
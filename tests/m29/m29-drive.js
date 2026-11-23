// M29 C1 生成驱动（--eval-file 注入；前缀由 run.mjs 写入 __M29_BASE/__M29_KEY）。
// 手法照 m24-drive：设置页 -> 自定义接口 -> 填假网关/模型/测试密钥 -> AI 写动画 -> 等结论。
// 歌词还没取到时 generate 会被内核挡回（Toast「还没有歌词」），状态不变就重点，
// 直到进入「正在生成/正在分析情绪」或出结论——不烧 token，假网关秒回。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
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
  var steps = [];
  steps.push(function () { post('nav ' + openSettings()); });
  steps.push(function () { post('provider ' + setProvider('custom')); });
  steps.push(function () {
    var ok = setInput('base', window.__M29_BASE);
    ok = setInput('model', 'm29-fake-model') && ok;
    ok = setInput('key', window.__M29_KEY) && ok;
    post('filled ' + ok);
  });
  steps.push(function () { post('generate ' + click('[data-cmd="lyricAi"]')); });
  steps.push(function tick() {
    var status = statusText();
    if (status.indexOf('已换上') >= 0 || status.indexOf('已存进动画库') >= 0 || status.indexOf('没成功') >= 0) {
      post('done status=' + status);
      return;
    }
    if (status.indexOf('正在生成') < 0 && status.indexOf('正在分析情绪') < 0) click('[data-cmd="lyricAi"]');
    setTimeout(tick, 1500);
  });
  var at = 0;
  function next() {
    if (at >= steps.length) return;
    try { steps[at++](); } catch (error) { post('driver error: ' + error); }
    if (at < steps.length) setTimeout(next, 900);
  }
  setTimeout(next, 3500);
})();
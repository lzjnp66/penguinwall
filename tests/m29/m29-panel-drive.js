// M29 C1 面板三件事驱动（R4）：显示 -> 手改 -> 重新分析。
// 前置：库里已有一条带画像的条目（R2/R3 生成）。填好假网关后切到动画库页操作。
// 手改把 label 改成「手改测试」、valence 改成 0.31；重新分析后应回到假模型的「燃」。
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  function setInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    // M34：模型格已是原生 <select>——值不在选项里就先补一条（等价内核合并手打名字），
    // 再选中 + change，走用户挑选的同一条提交路。其余格仍是 <input>，走原路。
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
  function setValue(id, value) {
    var el = document.getElementById(id);
    if (!el) return false;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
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
  function detailText() {
    var d = q('.lyb-detail');
    return d ? d.textContent : '';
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
  steps.push(function () {
    var nav = q('[data-view="lyrics"]');
    if (nav) nav.click();
    post('lyrics-view ' + !!q('.lyb'));
  });
  steps.push(function () {
    var row = q('[data-lyb="select"]');
    if (row) row.click();
    post('selected ' + !!row);
  });
  steps.push(function () {
    var t = detailText();
    var ok = t.indexOf('燃') >= 0 && t.indexOf('色板') >= 0 && t.indexOf('依据') >= 0 && t.indexOf('母题') >= 0;
    post('mood-show ' + (ok ? 'ok' : 'MISSING') + ' len=' + t.length);
  });
  steps.push(function () { post('mood-edit-open ' + click('[data-lyb="mood-edit"]')); });
  steps.push(function () {
    var ok = setValue('lybMoodLabel', '手改测试');
    ok = setValue('lybMoodValence', '0.31') && ok;
    post('mood-edit-filled ' + ok);
  });
  steps.push(function () { post('mood-save ' + click('[data-lyb="mood-save"]')); });
  // 轮询手改落定（DOM 见「手改测试」+「手改」来源），再接重新分析；带安全计数不无限等。
  steps.push(function tickEdit(tries) {
    tries = tries || 0;
    var t = detailText();
    if (t.indexOf('手改测试') >= 0 && t.indexOf('手改') >= 0) {
      post('mood-edit done');
      setTimeout(reanalyse, 700);
      return;
    }
    if (tries > 40) { post('mood-edit TIMEOUT'); return; }
    setTimeout(function () { tickEdit(tries + 1); }, 800);
  });
  function reanalyse() {
    post('mood-reanalyse ' + click('[data-lyb="mood-reanalyse"]'));
    tickRe(0);
  }
  function tickRe(tries) {
    var t = detailText();
    if (t.indexOf('燃') >= 0 && t.indexOf('模型分析') >= 0) {
      post('mood-reanalyse done');
      return;
    }
    if (tries > 40) { post('mood-reanalyse TIMEOUT'); return; }
    setTimeout(function () { tickRe(tries + 1); }, 800);
  }
  var at = 0;
  function next() {
    if (at >= steps.length) return;
    try { steps[at++](); } catch (error) { post('driver error: ' + error); }
    if (at < steps.length) setTimeout(next, 900);
  }
  setTimeout(next, 3500);
})();
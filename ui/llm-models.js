/* 模型名过滤（M16.5）：给「AI 写动画」的模型格用。
 *
 * 聚合中转（Magpie 这类）一个地址后面挂着几百个模型（`openai/gpt-4o`、
 * `anthropic/claude-3-5-sonnet`…），全塞进 <datalist> 既卡又没法找。规则只有一条：
 * 空格分开的每个词都得出现在模型名里（不分大小写）；`vendor/` 前缀算名字的一部分，
 * 所以搜 `claude`、`anthropic/`、`gemini 2.5` 都能命中。
 *
 * 例外（m33 修复）：query 去首尾空格后与列表里某个模型 id 完全相等（不分大小写）时，
 * 它是「已选中的值」而不是「正在输入的搜索词」——返回完整列表。面板把模型格的当前值
 * 当 query 传进来，选中某个模型后若仍按搜索过滤，下拉就只剩它自己，永远切不到别的模型。
 * 部分匹配（正在打字）仍按原规则收窄；空 query 仍返回全部。
 *
 * 纯函数、不碰 DOM：面板（ui/app.js）和单测（core/test/llm.test.mjs 用 vm 加载本文件）
 * 共用这一份，规则不会两边跑偏。
 */
(function (root) {
  /** 一次最多画多少条：够用，又不至于让下拉卡住。 */
  var LIMIT = 200;

  function filterModels(models, query) {
    var list = [];
    for (var i = 0; i < (models || []).length; i++) {
      if (typeof models[i] === 'string' && models[i]) list.push(models[i]);
    }
    var text = String(query == null ? '' : query);
    var parts = text.toLowerCase().split(/\s+/);
    var words = [];
    for (var w = 0; w < parts.length; w++) if (parts[w]) words.push(parts[w]);
    if (!words.length) return list;
    // 完整模型 id = 已选中，不是搜索（m33）：返回完整列表，让下拉还能切到别的模型。
    var selected = text.trim().toLowerCase();
    for (var s = 0; s < list.length; s++) {
      if (list[s].toLowerCase() === selected) return list;
    }
    return list.filter(function (model) {
      var lower = model.toLowerCase();
      for (var k = 0; k < words.length; k++) if (lower.indexOf(words[k]) < 0) return false;
      return true;
    });
  }

  root.PenguinLlm = { filterModels: filterModels, LIMIT: LIMIT };
}(typeof window !== 'undefined' ? window : this));

/* 模型名过滤（M16.5）：给「AI 写动画」的模型格用。
 *
 * 聚合中转（Magpie 这类）一个地址后面挂着几百个模型（`openai/gpt-4o`、
 * `anthropic/claude-3-5-sonnet`…），全塞进 <datalist> 既卡又没法找。规则只有一条：
 * 空格分开的每个词都得出现在模型名里（不分大小写）；`vendor/` 前缀算名字的一部分，
 * 所以搜 `claude`、`anthropic/`、`gemini 2.5` 都能命中。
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
    var parts = String(query == null ? '' : query).toLowerCase().split(/\s+/);
    var words = [];
    for (var w = 0; w < parts.length; w++) if (parts[w]) words.push(parts[w]);
    if (!words.length) return list;
    return list.filter(function (model) {
      var lower = model.toLowerCase();
      for (var k = 0; k < words.length; k++) if (lower.indexOf(words[k]) < 0) return false;
      return true;
    });
  }

  root.PenguinLlm = { filterModels: filterModels, LIMIT: LIMIT };
}(typeof window !== 'undefined' ? window : this));

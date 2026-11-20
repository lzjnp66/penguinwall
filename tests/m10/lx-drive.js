// M10 面板驱动（音源脚本）：设置页 → 添加脚本（走 C# 的 path 后门，等价于选完文件）→ 等边车报运行中
// → 停用 → 启用 → 移除 → 再装回来（截图要看得见它）。每一步写一行 probe: 到壁纸日志。
// --ui-shot 拍完 1.2 秒就退出，所以它必须排在最后。
(function () {
  var ATTACH = __ATTACH__;      // run.mjs 填进来：新音源脚本的绝对路径
  var SHOT_AT = 24000;          // 页面活到这么久再滚到音源块：截图定在进程第 26 秒
  var send = function (text) {
    try { window.chrome.webview.postMessage(JSON.stringify({ cmd: "log", text: "probe: " + text })); }
    catch (e) { }
  };
  var post = function (message) {
    try { window.chrome.webview.postMessage(JSON.stringify(message)); }
    catch (e) { }
  };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var until = function (test, ms) {
    var started = Date.now();
    return new Promise(function (resolve) {
      (function loop() {
        var value = null;
        try { value = test(); } catch (e) { value = null; }
        if (value) { resolve(value); return; }
        if (Date.now() - started > ms) { resolve(null); return; }
        setTimeout(loop, 250);
      })();
    });
  };
  var rows = function () { return document.querySelectorAll(".lx-list .lx-row"); };
  var rowText = function (index) { return (rows()[index] || {}).textContent || ""; };
  var clean = function (text) { return String(text).replace(/\s+/g, " ").trim(); };

  var add = function () { post({ cmd: "lx", action: "add", path: ATTACH }); };
  var waitRunning = function (ms) {
    return until(function () {
      return rows().length > 0 && /运行中/.test(rowText(0)) && rowText(0);
    }, ms || 25000);
  };

  (async function () {
    var nav = document.querySelector('[data-view="settings"]');
    if (!nav) { send("no settings nav button"); return; }
    nav.click();
    await wait(500);

    var list = await until(function () { return document.querySelector(".lx-list"); }, 5000);
    // 设置页里「壁纸库 → 正在扫描的位置」也有 .folder-list，所以认音源块自己的那一个。
    var folder = (document.querySelector("[data-lx-folder]") || {}).textContent || "";
    send("settings rows=" + rows().length + " list=" + (list ? "yes" : "no") + " folder=" + clean(folder));

    // 添加：面板上的按钮会打开文件对话框，这里直接把路径交给同一个命令。
    add();
    var added = await until(function () { return rows().length > 0 && rowText(0); }, 8000);
    send("added=" + (added ? rows().length : 0) + " row0=" + clean(rowText(0)));

    var alive = await waitRunning(25000);
    send("runtime=" + (alive ? clean(rowText(0)) : "not yet"));

    // 停用：勾掉 → 文件改名 .js.off → 边车重启
    var box = document.querySelector("[data-lx-toggle]");
    if (box) { box.checked = false; box.dispatchEvent(new Event("change", { bubbles: true })); }
    send("toggle off sent, box=" + (box ? box.dataset.lxToggle : "none"));
    var parked = await until(function () {
      var row = document.querySelector(".lx-list .lx-row");
      return row && row.className.indexOf("off") >= 0 && rows().length;
    }, 12000);
    send("parked=" + (parked ? rows().length : 0) + " off=" + (parked ? "yes" : "no") +
      " row0=" + clean(rowText(0)));

    // 再启用回来
    var box2 = document.querySelector("[data-lx-toggle]");
    if (box2) { box2.checked = true; box2.dispatchEvent(new Event("change", { bubbles: true })); }
    var back = await until(function () {
      var row = document.querySelector(".lx-list .lx-row");
      return row && row.className.indexOf("off") < 0 && rows().length;
    }, 12000);
    send("reenabled=" + (back ? "yes" : "no") + " row0=" + clean(rowText(0)));

    // 移除：挪进 lx\removed，不删文件
    var remove = document.querySelector("[data-lx-remove]");
    send("remove file=" + (remove ? remove.dataset.lxRemove : "none"));
    if (remove) remove.click();
    var gone = await until(function () { return rows().length === 0; }, 10000);
    send("after remove rows=" + rows().length + " empty=" +
      ((document.querySelector(".lx-empty") || {}).textContent || "none"));

    // 装回去：截图要看的是一份真在跑的脚本。
    add();
    var again = await waitRunning(25000);
    send("reinstalled=" + (again ? clean(rowText(0)) : "not running"));

    var rest = SHOT_AT - performance.now();
    if (rest > 0) await wait(rest);
    var block = document.querySelector(".lx-list");
    if (block) block.scrollIntoView({ block: "center" });
    await wait(1200);
    send("ready for the screenshot pageMs=" + Math.round(performance.now()));
  })();
})();

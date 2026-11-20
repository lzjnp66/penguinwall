// M10 面板驱动（歌词渲染器）：内置 → 自定义文件（选择文件… 的 path 后门）→ 回内置 → 用模板做一份。
// 每换一次，日志里应该出现一条新的 "lyric: page renderer ..."（页面被重建并重新注入）。
(function () {
  var CUSTOM = __CUSTOM__;      // run.mjs 填进来：带 +my 版本号的渲染器副本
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
  var select = function () { return document.getElementById("setLyricRenderer"); };
  var currentPath = function () {
    var rows = document.querySelectorAll(".folder-list div");
    for (var i = 0; i < rows.length; i++) {
      if (/^当前$/.test((rows[i].querySelector("em") || {}).textContent || "")) {
        return (rows[i].querySelector("span") || {}).textContent || "";
      }
    }
    return "";
  };

  (async function () {
    var nav = document.querySelector('[data-view="settings"]');
    if (!nav) { send("no settings nav button"); return; }
    nav.click();
    await wait(600);

    send("baseline select=" + (select() ? select().value : "none") + " current=" + currentPath());

    // 选择文件…（对话框换成 path）
    post({ cmd: "lyricPick", path: CUSTOM });
    await wait(4000);
    send("custom select=" + (select() ? select().value : "none") + " current=" + currentPath());

    // 下拉切回内置
    if (select()) {
      select().value = "builtin";
      select().dispatchEvent(new Event("change", { bubbles: true }));
    }
    await wait(4000);
    send("builtin select=" + (select() ? select().value : "none") + " current=" + currentPath());

    // 用模板做一份（文件已存在，不覆盖；只把它设回当前）
    var template = document.querySelector('[data-cmd="lyricTemplate"]');
    send("template button=" + (template ? "yes" : "no") + " disabled=" + (template ? template.disabled : "?"));
    if (template) template.click();
    await wait(4000);
    send("template select=" + (select() ? select().value : "none") + " current=" + currentPath());

    // 桌面歌词的总开关在「音乐」页（正在播放下面）：关掉 → 页面不再注入歌词层，打开 → 重新注入
    var desktop = function () { return document.getElementById("setLyricsDesktop"); };
    var music = document.querySelector('[data-view="music"]');
    if (music) music.click();
    await wait(600);
    var sw = await until(function () { return desktop(); }, 6000);
    send("music switch=" + (sw ? "yes" : "no") + " hint=" +
      ((document.querySelector(".lyric-bar .lb-hint") || {}).textContent || "none"));
    send("desktop baseline=" + (sw ? sw.checked : "none"));
    if (sw) { sw.checked = false; sw.dispatchEvent(new Event("change", { bubbles: true })); }
    await wait(5000);
    var off = desktop();
    send("desktop off=" + (off ? off.checked : "none") + " hint=" +
      ((document.querySelector(".lyric-bar .lb-hint") || {}).textContent || "none"));
    if (off) { off.checked = true; off.dispatchEvent(new Event("change", { bubbles: true })); }
    await wait(5000);
    var on = desktop();
    send("desktop on=" + (on ? on.checked : "none") + " hint=" +
      ((document.querySelector(".lyric-bar .lb-hint") || {}).textContent || "none"));

    // 截图停在音乐页：开关就在正在播放下面
    send("stayed on the music page for the screenshot");

    await wait(1500);
    send("done");
  })();
})();

(function () {
  var send = function (t) { try { window.chrome.webview.postMessage(JSON.stringify({cmd:"log",text:"probe: "+t})); } catch(e){} };
  send("start t=" + Math.round(performance.now()));
  setTimeout(function () { send("after one 26s timeout t=" + Math.round(performance.now())); }, 26000);
  var ticks = 0, started = performance.now();
  var iv = setInterval(function () {
    ticks++;
    send("tick " + ticks + " t=" + Math.round(performance.now()) + " hidden=" + document.hidden);
    if (performance.now() - started > 32000) { clearInterval(iv); send("interval done"); }
  }, 2000);
})();

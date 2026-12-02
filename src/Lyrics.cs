using System;
using System.Collections.Generic;
using System.IO;

namespace PenguinWall
{
    /// <summary>
    /// Glue between the engine and the lyric layer: which renderer to inject, how a plain media
    /// file becomes a page (so the lyric canvas can sit above it), and a stand-in document until
    /// the sidecar has real lyrics.
    /// </summary>
    internal static class Lyrics
    {
        // One cached copy, keyed by path + timestamp + size: editing the renderer takes effect on
        // the next page, without restarting the wallpaper.
        private static string _script;
        private static string _scriptPath;
        private static DateTime _scriptStamp = DateTime.MinValue;
        private static long _scriptLength = -1;

        /// <summary>
        /// The injected renderer: the file named in the ini/command line, or the built-in one.
        /// Returns null when neither can be read, which simply leaves the page without lyrics.
        /// </summary>
        /// <summary>
        /// 每个字的柔和阴影（assets/lyric/shadow.js）。单独成文件而不是拼在 C# 字符串里：
        /// 这段是 JS，写进字符串字面量既难读又要跟转义搏斗。
        /// 由 Engine 拼在渲染器**前面**注入，内置渲染器和 AI 动画层一起吃。ini lyric_shadow 关。
        /// </summary>
        public static string ShadowScript()
        {
            string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "assets", "lyric", "shadow.js");
            return Read(path) ?? "";
        }

        public static string Script(string custom)
        {
            if (!string.IsNullOrEmpty(custom))
            {
                string script = Read(resolve(custom));
                if (script != null) return script;
                Log.Write("lyric: cannot read the custom renderer " + custom + ", using the built-in one");
            }
            return Read(BuiltInPath());
        }

        /// <summary>The renderer that ships with the app: what "内置" means in the panel.</summary>
        public static string BuiltInPath()
        {
            return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "assets", "lyric", "lyric-layer.js");
        }

        /// <summary>A commented, ready-to-edit copy of the renderer the panel offers as a starting point.</summary>
        public static string TemplatePath()
        {
            return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "assets", "lyric", "layer-template.js");
        }

        /// <summary>`lyric_layer` may be relative (next to the exe): the panel shows the same path it will use.</summary>
        public static string Resolve(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            return resolve(path);
        }

        /// <summary>A relative path in the ini means "next to the exe", not "wherever we were started".</summary>
        private static string resolve(string path)
        {
            if (Path.IsPathRooted(path)) return path;
            return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, path);
        }

        private static string Read(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            try
            {
                FileInfo info = new FileInfo(path);
                if (!info.Exists) return null;

                bool same = _script != null && _scriptPath == path
                            && info.LastWriteTimeUtc == _scriptStamp && info.Length == _scriptLength;
                if (same) return _script;

                string text = File.ReadAllText(path);
                _script = text;
                _scriptPath = path;
                _scriptStamp = info.LastWriteTimeUtc;
                _scriptLength = info.Length;
                Log.Write(string.Format("lyric: layer {0} ({1} bytes, {2:HH:mm:ss})",
                    path, info.Length, info.LastWriteTimeUtc.ToLocalTime()));
                return text;
            }
            catch (Exception ex)
            {
                Log.Write("lyric: cannot read " + path + ": " + ex.Message);
                return null;
            }
        }

        /// <summary>Video containers a page can open. Media Foundation is narrower, not wider: the
        /// same file can fail on the desktop and play in the page (M28).</summary>
        public const string PageExtensions = ".mp4 .m4v .webm .ogv";

        /// <summary>
        /// True when the installed WebView2 (Chromium) can decode this file. Anything else keeps
        /// playing through WPF MediaElement, just without a lyric layer above it.
        /// </summary>
        public static bool PageCanRender(WallpaperItem item)
        {
            if (item == null || string.IsNullOrEmpty(item.MediaPath)) return false;
            string ext = Path.GetExtension(item.MediaPath).ToLowerInvariant();
            switch (item.Kind)
            {
                case WallpaperKind.Video:
                    return ext == ".mp4" || ext == ".m4v" || ext == ".webm" || ext == ".ogv";
                case WallpaperKind.Image:
                    return ext == ".jpg" || ext == ".jpeg" || ext == ".png" || ext == ".webp"
                           || ext == ".gif" || ext == ".bmp";
                default:
                    return false;
            }
        }

        /// <summary>
        /// Writes a minimal page that shows one video or image full screen, so the injected lyric
        /// canvas has a page to live in. Same trick the scene previews use for GIFs. A video page
        /// also reports its own decode failures (M28): the engine would otherwise only see a black
        /// page and could not tell "still loading" from "Chromium refuses this codec".
        /// </summary>
        public static string MediaPage(string mediaPath, bool video)
        {
            string dir = CoreSidecar.TempFolder;
            string file = Path.Combine(dir, "media-" + Hash(mediaPath) + ".html");
            string uri = new Uri(mediaPath).AbsoluteUri;
            string attrUri = uri.Replace("&", "&amp;").Replace("\"", "&quot;");
            string media = video
                ? "<video src=\"" + attrUri + "\" autoplay loop muted playsinline></video>"
                : "<img src=\"" + attrUri + "\" alt=\"\">";
            string html = "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><style>" +
                          "html,body{margin:0;height:100%;background:#000;overflow:hidden}" +
                          "video,img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}" +
                          "</style></head><body>" + media + Report + "</body></html>";
            try
            {
                Directory.CreateDirectory(dir);
                // The page is cached per file path, but a newer build can change what it says:
                // rewrite it whenever the text differs, so an upgrade never keeps the old page.
                bool stale = true;
                try
                {
                    if (File.Exists(file))
                        stale = File.ReadAllText(file, System.Text.Encoding.UTF8) != html;
                }
                catch (Exception) { }
                if (stale) File.WriteAllText(file, html, new System.Text.UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Log.Write("lyric: cannot write " + file + ": " + ex.Message);
            }
            return file;
        }

        /// <summary>Page -&gt; kernel: decode failures, stall, image load, and playback watchdog telemetry.</summary>
        private const string Report =
            "<script>(function(){" +
            "function tell(kind,detail){try{window.chrome.webview.postMessage(" +
            "JSON.stringify({penguinMedia:kind,detail:detail}));}catch(e){}}" +
            "var img=document.querySelector('img');" +
            "if(img){" +
            "var toldImg=false;" +
            "function imgOk(){if(toldImg)return;toldImg=true;" +
            "tell('penguin-image-loaded',img.naturalWidth+'x'+img.naturalHeight+' '+(img.currentSrc||img.src));}" +
            "function imgErr(why){if(toldImg)return;toldImg=true;" +
            "tell('penguin-image-error',why+' '+(img.currentSrc||img.src));}" +
            "img.addEventListener('load',function(){if(img.naturalWidth>0)imgOk();else imgErr('IMG_EMPTY');});" +
            "img.addEventListener('error',function(){imgErr('IMG_ERR');});" +
            "if(img.complete){if(img.naturalWidth>0)imgOk();else imgErr('IMG_EMPTY');}" +
            "return;" +
            "}" +
            "var v=document.querySelector('video');" +
            "if(!v)return;" +
            "var targetRate=1,targetMuted=true,targetVol=0.5;" +
            "function applyCtrl(){" +
            "try{v.muted=!!targetMuted;v.volume=Math.min(1,Math.max(0,Number(targetVol)||0));" +
            "var r=Number(targetRate)||1;if(r>=0.25&&r<=4&&Math.abs(v.playbackRate-r)>0.001){v.playbackRate=r;v.defaultPlaybackRate=r;}}catch(e){}}" +
            "if(window.chrome&&window.chrome.webview&&window.chrome.webview.addEventListener){" +
            "window.chrome.webview.addEventListener('message',function(ev){" +
            "var m=ev&&ev.data;if(!m||m.type!=='penguin-media-ctrl')return;" +
            "if(typeof m.playbackRate==='number')targetRate=m.playbackRate;" +
            "if(typeof m.muted==='boolean')targetMuted=m.muted;" +
            "if(typeof m.volume==='number')targetVol=m.volume;" +
            "applyCtrl();});}" +
            "function kick(){applyCtrl();if(v.paused){try{var p=v.play();if(p&&p.catch)p.catch(function(err){tell('penguin-media-play-error',String(err));});}catch(e){}}}" +
            "v.addEventListener('error',function(){var e=v.error||{};" +
            "tell('penguin-media-error','MEDIA_ERR '+(e.code||0)+' '+(e.message||'')+' '+v.currentSrc);});" +
            "v.addEventListener('stalled',function(){tell('penguin-media-stalled',v.currentSrc);});" +
            "v.addEventListener('loadedmetadata',kick);" +
            "v.addEventListener('canplay',kick);" +
            "v.addEventListener('play',applyCtrl);" +
            "var toldPlay=false;" +
            "v.addEventListener('playing',function(){applyCtrl();if(toldPlay)return;toldPlay=true;" +
            "tell('penguin-media-playing',v.videoWidth+'x'+v.videoHeight+' t='+v.currentTime.toFixed(2)+' rs='+v.readyState);});" +
            "kick();" +
            "setTimeout(function(){if(v.paused||v.currentTime===0){" +
            "tell('penguin-media-check','paused='+v.paused+' t='+v.currentTime.toFixed(2)+' rs='+v.readyState+' ns='+v.networkState+' '+v.videoWidth+'x'+v.videoHeight);" +
            "}},3000);" +
            "})();</script>";

        private static string Hash(string text)
        {
            uint hash = 2166136261;
            foreach (char c in text)
            {
                hash ^= c;
                hash *= 16777619;
            }
            return hash.ToString("x8");
        }

        public static string DemoPage()
        {
            return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "assets", "lyric", "demo.html");
        }

        /// <summary>
        /// A stand-in document until the sidecar parses real lyrics: ten lines, 3 s each, word
        /// timings left to the page's own synthesiser.
        /// </summary>
        public static Dictionary<string, object> DemoDoc()
        {
            string[] texts = new string[]
            {
                "夜色在窗上慢慢流",
                "键盘敲出一段节奏",
                "桌面那层光还在呼吸",
                "把今天放在这里",
                "让歌词替我说一句",
                "风从屏幕边缘吹过",
                "低频像心跳一样",
                "这一句跟着拍子亮起来",
                "亮到最后一个字",
                "然后安静地等下一首"
            };

            List<object> lines = new List<object>();
            for (int i = 0; i < texts.Length; i++)
            {
                double start = i * 3.0;
                Dictionary<string, object> line = new Dictionary<string, object>();
                line["text"] = texts[i];
                line["start"] = start;
                line["end"] = start + 2.8;
                if (i % 3 == 0) line["translation"] = "demo line " + (i + 1);
                lines.Add(line);
            }

            Dictionary<string, object> doc = new Dictionary<string, object>();
            doc["schema"] = "lyra.lyric.v1";
            doc["offsetMs"] = 0;
            doc["lines"] = lines.ToArray();
            Dictionary<string, object> source = new Dictionary<string, object>();
            source["providerId"] = "demo";
            source["format"] = "demo";
            source["wordByWord"] = false;
            doc["source"] = source;
            return doc;
        }
    }
}

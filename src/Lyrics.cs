using System;
using System.Collections.Generic;
using System.IO;

namespace PenguinWall
{
    /// <summary>
    /// Glue between the engine and the lyric layer: where the injected script lives, how a plain
    /// media file becomes a page (so the lyric canvas can sit above it), and a stand-in document
    /// until the sidecar parses real lyrics.
    /// </summary>
    internal static class Lyrics
    {
        private static string _script;
        private static bool _scriptChecked;

        /// <summary>The injected renderer, or null when assets\lyric is missing.</summary>
        public static string Script()
        {
            if (_scriptChecked) return _script;
            _scriptChecked = true;
            string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "assets", "lyric", "lyric-layer.js");
            try
            {
                if (File.Exists(path)) _script = File.ReadAllText(path);
                else Log.Write("lyric: missing " + path);
            }
            catch (Exception ex)
            {
                Log.Write("lyric: cannot read " + path + ": " + ex.Message);
            }
            return _script;
        }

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
        /// canvas has a page to live in. Same trick the scene previews use for GIFs.
        /// </summary>
        public static string MediaPage(string mediaPath, bool video)
        {
            string dir = Path.Combine(Path.GetTempPath(), "penguin-wall");
            string file = Path.Combine(dir, "media-" + Hash(mediaPath) + ".html");
            string uri = new Uri(mediaPath).AbsoluteUri;
            string media = video
                ? "<video src=\"" + uri + "\" autoplay loop muted playsinline></video>"
                : "<img src=\"" + uri + "\" alt=\"\">";
            string html = "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><style>" +
                          "html,body{margin:0;height:100%;background:#000;overflow:hidden}" +
                          "video,img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}" +
                          "</style></head><body>" + media + "</body></html>";
            try
            {
                Directory.CreateDirectory(dir);
                if (!File.Exists(file)) File.WriteAllText(file, html, new System.Text.UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Log.Write("lyric: cannot write " + file + ": " + ex.Message);
            }
            return file;
        }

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

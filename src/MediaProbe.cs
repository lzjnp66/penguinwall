using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace PenguinWall
{
    /// <summary>
    /// What one video file actually is: container, codec, profile, pixel format, size, duration,
    /// audio. Read with ffprobe (the ffmpeg the app already knows about); when ffprobe is missing
    /// there is simply no probe result, and the runtime decides - the point is that "it does not
    /// play" comes with a reason instead of a black desktop.
    /// </summary>
    internal sealed class MediaFacts
    {
        public string Path;
        public long Size;
        public string Source = "none";     // ffprobe
        public string Container;           // mp4 / matroska,webm
        public string Codec;               // h264 / hevc / vp9 / av1
        public string Profile;
        public string PixelFormat;
        public int Width;
        public int Height;
        public double DurationMs;
        public string AudioCodec;
        /// <summary>ffprobe could not read the file at all (missing, no moov atom, ...).</summary>
        public string Damage;

        public bool Known { get { return Codec != null; } }

        /// <summary>"hevc Main 10 (yuv420p10le) 1920x1080, aac" - for the panel and the log.</summary>
        public string Short
        {
            get
            {
                if (Damage != null) return "读不出来：" + Damage;
                if (!Known) return "没有探测（找不到 ffprobe）";
                StringBuilder sb = new StringBuilder();
                sb.Append(Codec.ToUpperInvariant());
                if (!string.IsNullOrEmpty(Profile)) sb.Append(' ').Append(Profile);
                if (!string.IsNullOrEmpty(PixelFormat)) sb.Append(" (").Append(PixelFormat).Append(')');
                if (Width > 0) sb.Append(' ').Append(Width).Append('x').Append(Height);
                if (!string.IsNullOrEmpty(AudioCodec)) sb.Append(", 音频 ").Append(AudioCodec);
                return sb.ToString();
            }
        }

        /// <summary>One line of log, stable enough for a harness to assert on.</summary>
        public string Describe()
        {
            if (Damage != null) return "probe failed " + Path + ": " + Damage;
            if (!Known) return "probe unavailable " + Path + " (no ffprobe)";
            return "probe " + Path
                   + " codec=" + Codec
                   + " profile=" + (Profile ?? "-")
                   + " pix_fmt=" + (PixelFormat ?? "-")
                   + " " + Width + "x" + Height
                   + " duration=" + (DurationMs / 1000.0).ToString("0.00", CultureInfo.InvariantCulture) + "s"
                   + " audio=" + (AudioCodec ?? "none")
                   + " container=" + (Container ?? "-")
                   + " size=" + Size;
        }
    }

    internal static class MediaProbe
    {
        private static readonly Dictionary<string, MediaFacts> Cache =
            new Dictionary<string, MediaFacts>(StringComparer.OrdinalIgnoreCase);
        private static readonly object Gate = new object();
        private static string _ffprobe;
        private static bool _searched;

        /// <summary>
        /// Facts for one file, cached by path + size + mtime. Costs one ffprobe run per file and
        /// never throws: a missing tool or a broken file is a fact too.
        /// </summary>
        public static MediaFacts Get(string path, Settings config)
        {
            if (string.IsNullOrEmpty(path)) return null;
            string key = null;
            MediaFacts cached;
            try
            {
                FileInfo info = new FileInfo(path);
                key = path + "|" + (info.Exists ? info.Length : -1) + "|"
                      + (info.Exists ? info.LastWriteTimeUtc.Ticks : 0);
            }
            catch (Exception) { key = path; }

            lock (Gate)
            {
                if (Cache.TryGetValue(key, out cached)) return cached;
            }

            MediaFacts facts = Run(path, config);
            lock (Gate) { Cache[key] = facts; }
            Log.Write("video: " + facts.Describe());
            return facts;
        }

        /// <summary>The one line to log, or null when there is nothing worth saying.</summary>
        public static string Describe(string path, Settings config)
        {
            MediaFacts facts = Get(path, config);
            return facts == null ? null : facts.Describe();
        }

        /// <summary>Fills the library item's size fields from the probe, once it is known.</summary>
        public static void Apply(WallpaperItem item, Settings config)
        {
            if (item == null || item.Kind != WallpaperKind.Video) return;
            MediaFacts facts = Get(item.MediaPath, config);
            if (facts == null || !facts.Known) return;
            if (facts.Width > 0)
            {
                item.Width = facts.Width;
                item.Height = facts.Height;
            }
        }

        private static MediaFacts Run(string path, Settings config)
        {
            MediaFacts facts = new MediaFacts();
            facts.Path = path;
            try
            {
                if (File.Exists(path)) facts.Size = new FileInfo(path).Length;
            }
            catch (Exception) { }

            if (!File.Exists(path))
            {
                facts.Damage = "文件不存在";
                return facts;
            }

            string exe = Ffprobe(config);
            if (exe == null) return facts;

            string output;
            string error;
            if (!Execute(exe, path, out output, out error)) return facts;

            if (string.IsNullOrEmpty(output))
            {
                // ffprobe found nothing to read: say why in the user's own words.
                facts.Damage = Clean(error);
                facts.Source = "ffprobe";
                return facts;
            }

            try
            {
                JavaScriptSerializer json = new JavaScriptSerializer();
                Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(output);
                object streams;
                // JavaScriptSerializer hands back an ArrayList (or object[]) depending on the
                // shape; both are IEnumerable, and each entry is a dictionary.
                IEnumerable list = null;
                if (root.TryGetValue("streams", out streams)) list = streams as IEnumerable;
                if (list != null)
                {
                    foreach (object one in list)
                    {
                        IDictionary<string, object> stream = one as IDictionary<string, object>;
                        if (stream == null) continue;
                        string type = Str(stream, "codec_type");
                        if (type == "video" && facts.Codec == null)
                        {
                            facts.Codec = Str(stream, "codec_name");
                            facts.Profile = Str(stream, "profile");
                            facts.PixelFormat = Str(stream, "pix_fmt");
                            facts.Width = Int(stream, "width");
                            facts.Height = Int(stream, "height");
                        }
                        else if (type == "audio" && facts.AudioCodec == null)
                        {
                            facts.AudioCodec = Str(stream, "codec_name");
                        }
                    }
                }
                object format;
                if (root.TryGetValue("format", out format) && format is IDictionary<string, object>)
                {
                    IDictionary<string, object> f = (IDictionary<string, object>)format;
                    facts.Container = ShortContainer(Str(f, "format_name"));
                    double duration;
                    if (double.TryParse(Str(f, "duration"), NumberStyles.Float,
                                        CultureInfo.InvariantCulture, out duration))
                        facts.DurationMs = duration * 1000.0;
                }
                facts.Source = "ffprobe";
                if (facts.Codec == null)
                    // ffprobe answers with an empty stream list for a file it cannot open, and
                    // the real reason is only on stderr ("moov atom not found", ...).
                    facts.Damage = string.IsNullOrEmpty(error) ? "容器里没有视频流" : Clean(error);
            }
            catch (Exception ex)
            {
                facts.Damage = "ffprobe 输出看不懂：" + ex.Message;
                facts.Source = "ffprobe";
            }
            return facts;
        }

        /// <summary>
        /// ffprobe next to the configured ffmpeg first (the ini already points at one tool), then
        /// whatever the PATH has. Nothing is installed on the user's behalf.
        /// </summary>
        private static string Ffprobe(Settings config)
        {
            lock (Gate)
            {
                if (_searched) return _ffprobe;
                _searched = true;
            }

            List<string> candidates = new List<string>();
            string configured = config == null ? null : config.Get("ffprobe_path", null);
            if (!string.IsNullOrEmpty(configured)) candidates.Add(configured);
            string ffmpeg = config == null ? null : config.Get("ffmpeg_path", null);
            if (!string.IsNullOrEmpty(ffmpeg))
            {
                try
                {
                    string dir = System.IO.Path.GetDirectoryName(ffmpeg);
                    if (!string.IsNullOrEmpty(dir)) candidates.Add(System.IO.Path.Combine(dir, "ffprobe.exe"));
                }
                catch (Exception) { }
            }
            string onPath = CoreSidecar.FindTool(null, "ffprobe.exe");
            if (onPath != null) candidates.Add(onPath);

            foreach (string candidate in candidates)
            {
                try
                {
                    if (File.Exists(candidate)) { _ffprobe = candidate; break; }
                }
                catch (Exception) { }
            }
            if (_ffprobe != null) Log.Write("video: ffprobe=" + _ffprobe);
            return _ffprobe;
        }

        private static bool Execute(string exe, string path, out string output, out string error)
        {
            output = null;
            error = null;
            ProcessStartInfo start = new ProcessStartInfo();
            start.FileName = exe;
            start.Arguments = "-v error -hide_banner -show_entries "
                              + "stream=codec_type,codec_name,profile,pix_fmt,width,height"
                              + ":format=duration,format_name -of json " + Quote(path);
            start.CreateNoWindow = true;
            start.UseShellExecute = false;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
            start.StandardOutputEncoding = new UTF8Encoding(false);
            start.StandardErrorEncoding = new UTF8Encoding(false);

            StringBuilder outText = new StringBuilder();
            StringBuilder errText = new StringBuilder();
            try
            {
                using (Process process = new Process())
                {
                    process.StartInfo = start;
                    process.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (e.Data != null) outText.AppendLine(e.Data);
                    };
                    process.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (e.Data != null) errText.AppendLine(e.Data);
                    };
                    process.Start();
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    if (!process.WaitForExit(8000))
                    {
                        try { process.Kill(); } catch (Exception) { }
                        error = "ffprobe 超时";
                        return false;
                    }
                    process.WaitForExit();
                }
            }
            catch (Exception ex)
            {
                error = "ffprobe 起不来：" + ex.Message;
                return false;
            }
            output = outText.ToString();
            error = errText.ToString();
            return true;
        }

        /// <summary>
        /// The first real sentence out of ffprobe's stderr: "[mov,mp4 @ 0000…] moov atom not found"
        /// is the useful one, the "Invalid data found when processing input" trailer is not.
        /// </summary>
        private static string Clean(string text)
        {
            if (string.IsNullOrEmpty(text)) return "ffprobe 没有输出";
            string[] lines = text.Replace("\r", "").Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i].Trim();
                if (line.Length == 0) continue;
                if (line[0] == '[')
                {
                    int close = line.IndexOf(']');
                    if (close > 0 && close + 1 < line.Length) line = line.Substring(close + 1).Trim();
                }
                int at = line.IndexOf(": ", StringComparison.Ordinal);
                if (at > 0 && at + 2 < line.Length && line[0] != '[') line = line.Substring(at + 2);
                if (line.Length > 0) return line;
            }
            return "ffprobe 读不出来";
        }

        private static string ShortContainer(string name)
        {
            if (string.IsNullOrEmpty(name)) return null;
            if (name.IndexOf("mp4", StringComparison.OrdinalIgnoreCase) >= 0) return "mp4";
            if (name.IndexOf("webm", StringComparison.OrdinalIgnoreCase) >= 0) return "webm";
            if (name.IndexOf("matroska", StringComparison.OrdinalIgnoreCase) >= 0) return "mkv";
            return name;
        }

        private static string Quote(string value)
        {
            return "\"" + (value == null ? "" : value.Replace("\"", "\\\"")) + "\"";
        }

        private static string Str(IDictionary<string, object> source, string key)
        {
            object value;
            if (!source.TryGetValue(key, out value) || value == null) return null;
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }

        private static int Int(IDictionary<string, object> source, string key)
        {
            string raw = Str(source, key);
            int value;
            if (raw != null && int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out value))
                return value;
            return 0;
        }
    }
}

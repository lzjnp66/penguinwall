using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    internal sealed partial class MainWindow
    {
        private bool LyricManualIoEnabled()
        {
            return _engine != null && _engine.Config.GetBool("lyric_manual_io", true);
        }

        private void ExportCurrentLyric(string rawFormat)
        {
            if (!LyricManualIoEnabled())
            {
                Toast("歌词导入导出已关闭（lyric_manual_io=0）", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("导出歌词要靠边车（node），请确认它已就绪", "warn");
                return;
            }

            string format = NormalizeExportFormat(rawFormat);
            if (format == null)
            {
                Toast("不支持的导出格式：" + (rawFormat ?? ""), "warn");
                return;
            }

            Dictionary<string, object> track = _now;
            string source = track == null ? "" : (Str(track, "source") ?? "");
            string id = track == null ? "" : (Str(track, "id") ?? "");
            Dictionary<string, object> doc = _panelLyric ?? _engine.LyricDoc;
            if ((doc == null || !HasLyricLines(doc)) && (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)))
            {
                Toast("当前没有可导出的歌词", "warn");
                return;
            }

            Dictionary<string, object> meta = new Dictionary<string, object>();
            if (track != null)
            {
                meta["name"] = Str(track, "name") ?? "";
                meta["singer"] = Str(track, "singer") ?? "";
                meta["album"] = Str(track, "album") ?? "";
            }

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["source"] = source;
            body["id"] = id;
            body["format"] = format;
            body["meta"] = meta;
            if (doc != null && HasLyricLines(doc)) body["doc"] = doc;

            string suggestedName = DefaultExportFileName(track);
            core.PostJson("/v1/lyric/export", body, 15000, delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null || json == null)
                    {
                        Log.Write("lyric: export failed: " + (error ?? "empty response"));
                        Toast("导出歌词失败：" + (error ?? "边车没有应答"), "warn");
                        return;
                    }
                    string content = Str(json, "content");
                    if (string.IsNullOrEmpty(content))
                    {
                        Toast("导出失败：歌词内容为空", "warn");
                        return;
                    }
                    SaveExportedLyricFile(format, suggestedName, content);
                });
            });
        }

        private void SaveExportedLyricFile(string format, string suggestedBaseName, string content)
        {
            string ext = ".lrc";
            string filter = "LRC 歌词 (*.lrc)|*.lrc|所有文件 (*.*)|*.*";
            string title = format == "elrc" ? "导出增强逐字 LRC 歌词" : "导出标准 LRC 歌词";
            if (format == "yrc")
            {
                ext = ".yrc";
                filter = "网易云逐字 YRC (*.yrc)|*.yrc|所有文件 (*.*)|*.*";
                title = "导出逐字 YRC 歌词";
            }
            else if (format == "json")
            {
                ext = ".json";
                filter = "Lyra 歌词文档 (*.json)|*.json|所有文件 (*.*)|*.*";
                title = "导出原始结构 JSON 歌词";
            }

            using (WF.SaveFileDialog dialog = new WF.SaveFileDialog())
            {
                dialog.Title = title;
                dialog.Filter = filter;
                dialog.DefaultExt = ext.TrimStart('.');
                dialog.AddExtension = true;
                dialog.FileName = suggestedBaseName + ext;
                string initialDir = InitialLyricDir("lyric_export_dir");
                if (!string.IsNullOrEmpty(initialDir)) dialog.InitialDirectory = initialDir;
                if (dialog.ShowDialog() != WF.DialogResult.OK) return;

                string target = dialog.FileName;
                try
                {
                    File.WriteAllText(target, content, new UTF8Encoding(false));
                    RememberLyricDir("lyric_export_dir", Path.GetDirectoryName(target));
                    Log.Write("lyric: exported " + format + " -> " + target);
                    Toast("已导出歌词：" + Path.GetFileName(target), "info");
                }
                catch (Exception ex)
                {
                    Log.Write("lyric: write export failed " + target + ": " + ex.Message);
                    Toast("写入歌词文件失败：" + ex.Message, "warn");
                }
            }
        }

        private void ImportManualLyric(string path)
        {
            if (!LyricManualIoEnabled())
            {
                Toast("歌词导入导出已关闭（lyric_manual_io=0）", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("导入歌词要靠边车（node），请确认它已就绪", "warn");
                return;
            }
            if (_now == null)
            {
                Toast("先播放一首歌，再导入它的手工歌词", "warn");
                return;
            }

            string source = Str(_now, "source") ?? "";
            string id = Str(_now, "id") ?? "";
            string name = Str(_now, "name") ?? id;
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id))
            {
                Toast("当前曲目缺少标识，无法绑定手工歌词", "warn");
                return;
            }

            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入手工逐字/行级歌词（.yrc / .lrc / .krc / .vtt / .json）";
                    dialog.Filter = "歌词文件 (*.yrc;*.lrc;*.krc;*.vtt;*.json)|*.yrc;*.lrc;*.krc;*.vtt;*.json|所有文件 (*.*)|*.*";
                    string initialDir = InitialLyricDir("lyric_import_dir");
                    if (!string.IsNullOrEmpty(initialDir)) dialog.InitialDirectory = initialDir;
                    if (dialog.ShowDialog() != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }

            if (!File.Exists(picked))
            {
                Toast("这个歌词文件不在了：" + picked, "warn");
                return;
            }

            string content;
            try
            {
                FileInfo info = new FileInfo(picked);
                if (info.Length > 2 * 1024 * 1024)
                {
                    Toast("歌词文件过大（超过 2 MB）", "warn");
                    return;
                }
                byte[] bytes = File.ReadAllBytes(picked);
                content = DecodeTextBytes(bytes);
                RememberLyricDir("lyric_import_dir", Path.GetDirectoryName(picked));
            }
            catch (Exception ex)
            {
                Toast("读不了这个歌词文件：" + ex.Message, "warn");
                return;
            }

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["source"] = source;
            body["id"] = id;
            body["title"] = name;
            body["content"] = content;
            string hint = FormatHintFromPath(picked);
            if (!string.IsNullOrEmpty(hint)) body["format"] = hint;

            Log.Write("lyric: manual import " + source + ":" + id + " <- " + picked);
            core.PostJson("/v1/lyric/manual", body, 15000, delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null || json == null)
                    {
                        Log.Write("lyric: manual import failed: " + (error ?? "empty response"));
                        Toast("导入歌词失败：" + (error ?? "格式校验未通过"), "warn");
                        return;
                    }
                    object rawDoc;
                    Dictionary<string, object> doc = json.TryGetValue("doc", out rawDoc)
                        ? rawDoc as Dictionary<string, object> : null;
                    if (doc == null)
                    {
                        Toast("导入失败：边车未返回歌词文档", "warn");
                        return;
                    }

                    int lines = Int(json, "lines");
                    Log.Write("lyric: manual imported " + source + ":" + id + " (" + lines + " lines)");
                    if (TrackIfCurrent(source, id) != null)
                    {
                        _lyricQs = null;
                        _panelLyric = doc;
                        if (_engine.LyricsEnabled || _engine.LyricTopmost) _engine.ApplyLyricDoc(doc);
                        SendLyricDoc();
                        SendState();
                    }
                    Toast("已导入手工歌词（" + lines + " 行），立即生效", "info");
                });
            });
        }

        private void ResetManualLyric()
        {
            if (!LyricManualIoEnabled())
            {
                Toast("歌词导入导出已关闭（lyric_manual_io=0）", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null || _now == null)
            {
                Toast("当前没有可恢复的曲目", "warn");
                return;
            }
            string source = Str(_now, "source") ?? "";
            string id = Str(_now, "id") ?? "";
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return;

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["source"] = source;
            body["id"] = id;
            core.PostJson("/v1/lyric/manual/reset", body, 15000, delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null)
                    {
                        Toast("恢复自动歌词失败：" + error, "warn");
                        return;
                    }
                    Log.Write("lyric: manual reset " + source + ":" + id);
                    if (TrackIfCurrent(source, id) != null)
                    {
                        _lyricQs = null;
                        SendState();
                        ResolveLyrics(source, id);
                    }
                    Toast("已恢复自动歌词", "info");
                });
            });
        }

        private string InitialLyricDir(string iniKey)
        {
            try
            {
                string saved = _engine.Config.Get(iniKey, null);
                if (!string.IsNullOrEmpty(saved) && Directory.Exists(saved)) return saved;
                string music = Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
                if (Directory.Exists(music)) return music;
            }
            catch (Exception) { }
            return null;
        }

        private void RememberLyricDir(string iniKey, string dir)
        {
            if (string.IsNullOrEmpty(dir)) return;
            try
            {
                _engine.Config.Set(iniKey, dir);
                _engine.Config.Save();
            }
            catch (Exception) { }
        }

        private static string NormalizeExportFormat(string raw)
        {
            string kind = (raw ?? "lrc").Trim().ToLowerInvariant();
            if (kind == "" || kind == "lrc") return "lrc";
            if (kind == "elrc" || kind == "yrc" || kind == "json") return kind;
            return null;
        }

        private static string FormatHintFromPath(string path)
        {
            string ext = (Path.GetExtension(path) ?? "").ToLowerInvariant();
            if (ext == ".yrc") return "yrc";
            if (ext == ".krc") return "krc";
            if (ext == ".vtt") return "vtt";
            return null;
        }

        private static bool HasLyricLines(Dictionary<string, object> doc)
        {
            if (doc == null) return false;
            object raw;
            if (!doc.TryGetValue("lines", out raw) || raw == null) return false;
            System.Collections.IList list = raw as System.Collections.IList;
            return list != null && list.Count > 0;
        }

        private static string DefaultExportFileName(Dictionary<string, object> track)
        {
            string name = track == null ? "" : (Str(track, "name") ?? "").Trim();
            string singer = track == null ? "" : (Str(track, "singer") ?? "").Trim();
            string raw = string.IsNullOrEmpty(name) ? "lyrics"
                : (string.IsNullOrEmpty(singer) ? name : (name + " - " + singer));
            return SanitizeFileName(raw);
        }

        private static string SanitizeFileName(string raw)
        {
            char[] invalid = Path.GetInvalidFileNameChars();
            StringBuilder sb = new StringBuilder(raw.Length);
            foreach (char c in raw)
            {
                bool bad = Array.IndexOf(invalid, c) >= 0 || c < 32;
                sb.Append(bad ? '_' : c);
            }
            string clean = sb.ToString().Trim().TrimEnd('.');
            if (clean.Length == 0) clean = "lyrics";
            string upper = clean.ToUpperInvariant();
            if (upper == "CON" || upper == "PRN" || upper == "AUX" || upper == "NUL"
                || (upper.Length == 4 && (upper.StartsWith("COM") || upper.StartsWith("LPT"))
                    && upper[3] >= '1' && upper[3] <= '9'))
            {
                clean = "_" + clean;
            }
            return clean.Length > 100 ? clean.Substring(0, 100) : clean;
        }

        private static string DecodeTextBytes(byte[] bytes)
        {
            if (bytes == null || bytes.Length == 0) return "";
            int offset = 0;
            if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
                offset = 3;
            try
            {
                UTF8Encoding strictUtf8 = new UTF8Encoding(false, true);
                return strictUtf8.GetString(bytes, offset, bytes.Length - offset);
            }
            catch (DecoderFallbackException)
            {
                return Encoding.GetEncoding(936).GetString(bytes);
            }
        }
    }
}

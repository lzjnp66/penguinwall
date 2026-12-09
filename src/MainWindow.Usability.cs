using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Windows;

namespace PenguinWall
{
    /// <summary>
    /// §3.1 内测体验优化：AI 成本预估/零 token 情绪模板、面板拖放导入、壁纸倍速与受控音量。
    /// 保持纯 C# 5 语法（csc.exe 14.8 / .NET 4.8）。
    /// </summary>
    internal sealed partial class MainWindow
    {
        private bool _lxUrlBusy;
        private Dictionary<string, object> BuildLlmEstimate(LlmProfile profile)
        {
            bool moodPass = _engine.Config.GetBool("llm_mood_pass", true);
            bool compactRef = _engine.Config.GetBool("llm_compact_ref", true);
            int maxTokens = _engine.Config.GetInt("llm_tokens", 32000);
            int moodMaxTokens = _engine.Config.GetInt("llm_mood_tokens", 8000);
            if (moodMaxTokens < 512) moodMaxTokens = 512;
            if (moodMaxTokens > 8000) moodMaxTokens = 8000;

            string layer = _engine.Config.Get("lyric_layer", "") ?? "";
            string refPath = Lyrics.Resolve(layer);
            if (string.IsNullOrEmpty(refPath) || !File.Exists(refPath))
                refPath = File.Exists(Lyrics.TemplatePath()) ? Lyrics.TemplatePath() : Lyrics.BuiltInPath();

            long refChars = 25000;
            try { if (!string.IsNullOrEmpty(refPath) && File.Exists(refPath)) refChars = new FileInfo(refPath).Length; }
            catch (Exception) { }

            bool isBuiltin = IsBuiltinReferencePath(refPath);
            long fullRef = Math.Min(40000L, Math.Max(0L, refChars));
            long usedRef = compactRef
                ? (isBuiltin ? 1700L : Math.Min(12000L, (long)Math.Round(fullRef * 0.55)))
                : fullRef;
            int compactSavedTokens = (int)Math.Max(0L, (long)Math.Round((fullRef - usedRef) / 2.2));

            int lyricChars = 2600;
            if (_engine.LyricDoc != null)
            {
                try { lyricChars = Math.Min(24000, _json.Serialize(_engine.LyricDoc).Length); }
                catch (Exception) { }
            }

            LyricEntry cached = _now != null ? FindSongEntry(_now) : null;
            bool hasCachedMood = cached != null && cached.Mood != null;

            int pass1In = (moodPass && !hasCachedMood) ? (int)Math.Round((1400 + lyricChars + 400) / 2.2) : 0;
            int pass1Out = (moodPass && !hasCachedMood) ? Math.Min(moodMaxTokens, 1200) : 0;
            int pass2In = (int)Math.Round((5600 + lyricChars + usedRef + (moodPass ? 900 : 0) + 300) / 2.2);
            int outCap = Math.Max(256, Math.Min(32000, maxTokens));
            int pass2OutTypical = Math.Min(outCap, 5500);

            string mainModel = profile == null ? "" : (profile.Model ?? "");
            string moodModel = ResolveMoodModel(profile, mainModel);

            Dictionary<string, object> est = new Dictionary<string, object>();
            est["pass1In"] = pass1In;
            est["pass1Out"] = pass1Out;
            est["pass2In"] = pass2In;
            est["pass2OutTypical"] = pass2OutTypical;
            est["totalIn"] = pass1In + pass2In;
            est["totalOutTypical"] = pass1Out + pass2OutTypical;
            est["totalTypical"] = pass1In + pass1Out + pass2In + pass2OutTypical;
            est["compactSavedTokens"] = compactSavedTokens;
            est["hasCachedMood"] = hasCachedMood;
            est["pass1Tiered"] = !string.IsNullOrEmpty(moodModel) && !string.Equals(moodModel, mainModel, StringComparison.Ordinal);
            est["moodModel"] = moodModel;
            est["templateTokens"] = 0;
            return est;
        }

        private string ResolveMoodModel(LlmProfile profile, string mainModel)
        {
            if (profile != null && !string.IsNullOrEmpty(profile.MoodModel))
                return profile.MoodModel.Trim();
            string iniMoodModel = (_engine.Config.Get("llm_mood_model", "") ?? "").Trim();
            if (iniMoodModel.Length > 0) return iniMoodModel;
            return mainModel ?? "";
        }

        private static bool IsBuiltinReferencePath(string path)
        {
            if (string.IsNullOrEmpty(path)) return true;
            string name = Path.GetFileName(path);
            return string.Equals(name, "layer-template.js", StringComparison.OrdinalIgnoreCase)
                || string.Equals(name, "lyric-layer.js", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>§13.10 零 token 情绪参数化模板生成：不依赖 API Key，复用已有画像或启发式画像直接产出渲染器。</summary>
        private void GenerateMoodTemplateAnimation(string songName, string songSinger)
        {
            if (!_engine.Config.GetBool("llm_mood_template_enabled", true))
            {
                Toast("已禁用情绪模板生成（ini llm_mood_template_enabled=0）", "warn");
                return;
            }
            if (_llmBusy)
            {
                Toast("上一版还在写，等它回来", "info");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模板生成需要边车支持", "warn");
                return;
            }

            Dictionary<string, object> track = _now;
            if (track == null)
            {
                if (string.IsNullOrEmpty((songName ?? "").Trim()))
                {
                    Toast("先到「音乐」页播放一首歌，再用情绪模板生成动画", "warn");
                    return;
                }
                track = new Dictionary<string, object>();
                track["name"] = songName;
                track["singer"] = songSinger;
            }

            Dictionary<string, object> doc = _engine.LyricDoc;
            Dictionary<string, object> song = new Dictionary<string, object>();
            song["name"] = Str(track, "name");
            song["singer"] = Str(track, "singer");

            Dictionary<string, object> mood = null;
            LyricEntry cached = FindSongEntry(track);
            if (cached != null && cached.Mood != null) mood = cached.Mood;

            Dictionary<string, object> request = new Dictionary<string, object>();
            request["song"] = song;
            if (doc != null) request["lyrics"] = doc;
            request["trackKey"] = SongKey.TrackKey(track);
            if (mood != null) request["mood"] = mood;

            _pendingMood = mood;
            _pendingMoodAt = mood != null ? cached.MoodAt : NowMs();
            _generatingTrack = track;
            _llmBusy = true;
            _llmStatus = "正在按情绪模板生成（0 token）…";
            SendSettingsPatch();

            _engine.Core.GenerateMoodTemplate(request, delegate(Dictionary<string, object> result, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (error == null && result != null && _pendingMood == null)
                    {
                        object moodRaw;
                        if (result.TryGetValue("mood", out moodRaw))
                            _pendingMood = LyricLibrary.SanitizeMood(moodRaw as Dictionary<string, object>);
                        _pendingMoodAt = NowMs();
                    }
                    OnAnimationResult(result, error, "mood-template", "local");
                }));
            });
        }

        // ---------------------------------------------------------------- §3.1 拖放导入

        private static bool HasFileDrop(DragEventArgs e)
        {
            return e != null && e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop);
        }

        private void SendDropOverlay(bool visible)
        {
            if (!_uiReady) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "dropOverlay";
            msg["visible"] = visible;
            Send(msg);
        }

        private void OnWindowDragEnter(object sender, DragEventArgs e)
        {
            if (!HasFileDrop(e)) return;
            if (!_engine.Config.GetBool("drag_drop_import", true))
            {
                e.Effects = DragDropEffects.None;
                e.Handled = true;
                return;
            }
            e.Effects = DragDropEffects.Copy;
            e.Handled = true;
            SendDropOverlay(true);
        }

        private void OnWindowDragOver(object sender, DragEventArgs e)
        {
            if (!HasFileDrop(e)) return;
            e.Effects = _engine.Config.GetBool("drag_drop_import", true)
                ? DragDropEffects.Copy
                : DragDropEffects.None;
            e.Handled = true;
        }

        private void OnWindowDragLeave(object sender, DragEventArgs e)
        {
            SendDropOverlay(false);
        }

        private void OnWindowDrop(object sender, DragEventArgs e)
        {
            if (!HasFileDrop(e)) return;
            e.Handled = true;
            SendDropOverlay(false);
            string[] files = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (files != null && files.Length > 0)
            {
                HandleDropImport(null, new List<string>(files));
            }
        }

        private bool AddFolderPath(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string normalized = path.Trim().TrimEnd('\\');
            if (normalized.Length == 0 || !Directory.Exists(normalized)) return false;

            string existing = _engine.Config.Get("folders", "");
            List<string> parts = new List<string>();
            foreach (string part in existing.Split(';'))
            {
                string trimmed = part.Trim();
                if (trimmed.Length > 0) parts.Add(trimmed);
            }
            if (parts.Exists(delegate(string p) { return string.Equals(p.TrimEnd('\\'), normalized, StringComparison.OrdinalIgnoreCase); }))
                return false;
            if (string.Equals(Library.DefaultFolder().TrimEnd('\\'), normalized, StringComparison.OrdinalIgnoreCase))
                return false;

            parts.Add(normalized);
            _engine.Config.Set("folders", string.Join(";", parts.ToArray()));
            _engine.Config.Save();
            return true;
        }

        private void HandleDropImport(Dictionary<string, object> message, List<string> droppedPaths)
        {
            if (!_engine.Config.GetBool("drag_drop_import", true))
            {
                Log.Write("library: drop-import ignored (drag_drop_import=0)");
                Toast("拖放导入已关闭（ini drag_drop_import=0）", "warn");
                return;
            }

            List<string> all = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (droppedPaths != null)
            {
                foreach (string p in droppedPaths)
                {
                    string clean = (p ?? "").Trim();
                    if (clean.Length > 0 && seen.Add(clean)) all.Add(clean);
                }
            }
            object extraPaths;
            if (message != null && message.TryGetValue("paths", out extraPaths) && extraPaths != null && !(extraPaths is string))
            {
                System.Collections.IEnumerable seq = extraPaths as System.Collections.IEnumerable;
                if (seq != null)
                {
                    foreach (object item in seq)
                    {
                        string clean = item == null ? "" : Convert.ToString(item, CultureInfo.InvariantCulture).Trim();
                        if (clean.Length > 0 && seen.Add(clean)) all.Add(clean);
                    }
                }
            }

            if (all.Count == 0)
            {
                Toast("没有拿到可导入的文件或文件夹路径", "warn");
                return;
            }

            int filesImported = 0;
            int foldersAdded = 0;
            int skipped = 0;
            bool rescanNeeded = false;
            string defaultFolder = Library.DefaultFolder();
            List<string> bookDrops = new List<string>();
            bool readerOn = _engine.Config.GetBool("reader_enabled", true);

            foreach (string path in all)
            {
                if (Directory.Exists(path))
                {
                    if (AddFolderPath(path)) foldersAdded++;
                    rescanNeeded = true;
                    continue;
                }
                if (readerOn && File.Exists(path) && IsReaderBookFile(path))
                {
                    bookDrops.Add(path);
                    continue;
                }
                if (!File.Exists(path) || Library.KindOfOrNull(path) == null)
                {
                    skipped++;
                    continue;
                }

                bool alreadyInLibrary = false;
                string parent = Path.GetDirectoryName(path) ?? "";
                foreach (LibraryFolder folder in _engine.Folders)
                {
                    if (string.Equals(parent.TrimEnd('\\'), (folder.Path ?? "").TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                    {
                        alreadyInLibrary = true;
                        break;
                    }
                }

                if (alreadyInLibrary)
                {
                    filesImported++;
                    rescanNeeded = true;
                    continue;
                }

                try
                {
                    Library.EnsureFolder(defaultFolder);
                    string stem = Path.GetFileNameWithoutExtension(path);
                    string ext = Path.GetExtension(path);
                    string candidate = stem + ext;
                    int n = 2;
                    while (File.Exists(Path.Combine(defaultFolder, candidate)))
                    {
                        candidate = stem + " (" + n.ToString(CultureInfo.InvariantCulture) + ")" + ext;
                        n++;
                    }
                    File.Copy(path, Path.Combine(defaultFolder, candidate), false);
                    filesImported++;
                    rescanNeeded = true;
                }
                catch (Exception ex)
                {
                    Log.Write("library: drop-import copy failed for " + path + ": " + ex.Message);
                    skipped++;
                }
            }

            if (bookDrops.Count > 0 && _uiReady)
            {
                Dictionary<string, object> bookMsg = new Dictionary<string, object>();
                bookMsg["type"] = "readerDroppedBooks";
                bookMsg["paths"] = bookDrops.ToArray();
                Send(bookMsg);
                Log.Write("reader: drop-import books=" + bookDrops.Count);
                if (filesImported == 0 && foldersAdded == 0 && skipped == 0) return;
            }

            Log.Write("library: drop-import files=" + filesImported + " folders=" + foldersAdded + " skipped=" + skipped);
            if (foldersAdded > 0) _engine.RefreshFolders();
            else if (rescanNeeded) _engine.Rescan(true);

            if (foldersAdded > 0 || rescanNeeded)
            {
                _engine.EnsureThumbnails();
                SendState();
            }

            List<string> summary = new List<string>();
            if (filesImported > 0) summary.Add(filesImported + " 个壁纸文件");
            if (foldersAdded > 0) summary.Add(foldersAdded + " 个文件夹");
            if (summary.Count > 0)
            {
                string msg = "已导入 " + string.Join("、", summary.ToArray());
                if (skipped > 0) msg += "（跳过 " + skipped + " 项不支持或不可读）";
                Toast(msg, "info");
            }
            else if (skipped > 0)
            {
                Toast("没有可导入的壁纸（仅支持图片、视频、HTML 或文件夹）", "warn");
            }
            else
            {
                Toast("这些文件夹已在壁纸库中", "info");
            }
        }

        // ---------------------------------------------------------------- §3.1 倍速与受控音量

        private void SetWallpaperPlaybackCommand(Dictionary<string, object> message)
        {
            string id = Str(message, "id");
            if (string.IsNullOrEmpty(id)) id = _engine.CurrentId;
            if (string.IsNullOrEmpty(id)) return;

            double? speed = null;
            if (message.ContainsKey("speed")) speed = Num(message, "speed");

            bool? audioOn = null;
            if (message.ContainsKey("audioOn")) audioOn = Bool(message, "audioOn");

            int? volume = null;
            if (message.ContainsKey("volume")) volume = Int(message, "volume");

            _engine.SetWallpaperPlayback(id, speed, audioOn, volume);
            SendState();
        }

        // ---------------------------------------------------------------- 在线导入 LX 音源脚本

        private void AddLxScriptFromUrl(string rawUrl)
        {
            if (!_engine.Config.GetBool("lx_url_import", true))
            {
                Toast("在线导入音源已关闭（ini lx_url_import=0）", "warn");
                return;
            }
            if (_lxUrlBusy)
            {
                Toast("正在导入上一个链接，请稍候", "info");
                return;
            }
            string url = (rawUrl ?? "").Trim();
            if (url.Length == 0)
            {
                Toast("请先粘贴音源脚本链接（http:// 或 https://）", "warn");
                return;
            }

            _lxUrlBusy = true;
            SendLxPatch();
            Toast("正在下载音源脚本…", "info");

            ThreadPool.QueueUserWorkItem(delegate
            {
                string fallbackTitle;
                string fetchError;
                string text = LxScripts.FetchScriptText(url, out fallbackTitle, out fetchError);
                string addError = null;
                string installed = null;
                if (fetchError == null)
                {
                    installed = LxScripts.AddFromText(text, fallbackTitle, url, out addError);
                }

                Dispatcher.BeginInvoke(new Action(delegate
                {
                    _lxUrlBusy = false;
                    string err = fetchError ?? addError;
                    if (installed == null)
                    {
                        Toast(err ?? "在线导入失败", "warn");
                        SendLxPatch();
                        return;
                    }
                    RestartCore();
                    SendLxPatch();
                    Toast("已在线导入音源脚本：" + installed + "（边车正在重载）", "info");
                    SendLxState(3000);
                }));
            });
        }
    }
}

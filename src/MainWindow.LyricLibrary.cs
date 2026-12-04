using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>歌词动画库视图操作（绑定/重命名/情绪画像/预览缩略图）。</summary>
    internal sealed partial class MainWindow
    {
        // ---------------------------------------------------------------- 动画库视图（M18）

        /// <summary>管理库之前的两条前提：库起来了、并且开着（ini lyric_library=0 时整块只读）。</summary>
        private bool LibraryUsable()
        {
            if (_library == null)
            {
                Toast("动画库没有起来", "warn");
                return false;
            }
            if (!_library.Enabled)
            {
                Toast("动画库关着（ini 里 lyric_library=0）：打开它才能管理", "warn");
                return false;
            }
            return true;
        }

        /// <summary>条目变了之后重挑一次渲染器：正在放的歌立刻跟上，别的歌不动。</summary>
        private void AfterLibraryChange(string why)
        {
            Log.Write("library: " + why);
            if (_now != null) SyncLyricLibrary(_now);
            if (_preview != null) _preview.Ensure();   // M20：导入/改名/移除/生成后补拍或清图
            SendSettingsPatch();
        }

        private LyricEntry FindByFile(string file)
        {
            if (_library == null || string.IsNullOrEmpty(file)) return null;
            foreach (LyricEntry entry in _library.Entries)
                if (string.Equals(entry.File, file, StringComparison.OrdinalIgnoreCase)) return entry;
            return null;
        }

        private string FileOfEntry(string entryId)
        {
            if (_library == null || string.IsNullOrEmpty(entryId)) return null;
            LyricEntry entry = _library.FindById(entryId);
            return entry == null ? null : entry.File;
        }

        /// <summary>绑定（M18）：不带 trackKey 就是「正在放的这首歌」。</summary>
        private void BindLibraryEntry(string entryId, string trackKey)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendSettingsPatch();
                return;
            }
            string key = string.IsNullOrEmpty(trackKey) ? SongKey.TrackKey(_now) : trackKey;
            if (string.IsNullOrEmpty(key))
            {
                Toast("先放一首歌，再从面板上按「绑到这首歌」", "warn");
                return;
            }
            _library.Bind(entryId, key);
            Toast("已绑定：" + entry.File + " ← " + key + "（放到这首歌时自动用上）", "info");
            AfterLibraryChange("bound " + entry.File + " to " + key);
        }

        private void UnbindLibraryEntry(string entryId, string trackKey)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendSettingsPatch();
                return;
            }
            string key = string.IsNullOrEmpty(trackKey) ? SongKey.TrackKey(_now) : trackKey;
            if (string.IsNullOrEmpty(key) || !SongKey.SameKey(entry.TrackKeys, key))
            {
                Toast("这一份没绑着 " + (string.IsNullOrEmpty(key) ? "这首歌" : key), "warn");
                return;
            }
            _library.Unbind(entryId, key);
            Toast("已解绑：" + entry.File + " ✕ " + key, "info");
            AfterLibraryChange("unbound " + entry.File + " from " + key);
        }

        /// <summary>设默认（M18）：没有专属动画的歌都用它；传空 id = 清掉默认，回到内置。</summary>
        private void SetLibraryDefault(string entryId)
        {
            if (!LibraryUsable()) return;
            if (string.IsNullOrEmpty(entryId))
            {
                _library.SetDefault("");
                Toast("默认动画清掉了：没有专属动画的歌回到内置", "info");
                AfterLibraryChange("default cleared (built-in)");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendSettingsPatch();
                return;
            }
            _library.SetDefault(entryId);
            Toast("默认动画：" + entry.File + "（没有专属动画的歌都用它）", "info");
            AfterLibraryChange("default -> " + entry.File);
        }

        private void RenameLibraryEntry(string entryId, string name)
        {
            if (!LibraryUsable()) return;
            if (string.IsNullOrEmpty(name) || name.Trim().Length == 0)
            {
                Toast("名字不能是空的", "warn");
                return;
            }
            string before = FileOfEntry(entryId);
            LyricEntry entry = _library.Rename(entryId, name);
            if (entry == null)
            {
                Toast("改不了：文件不在了，或者这个名字里没有能用的字", "warn");
                SendSettingsPatch();
                return;
            }
            Toast("改名：" + (before ?? "?") + " → " + entry.File, "info");
            AfterLibraryChange("renamed " + (before ?? "?") + " -> " + entry.File);
        }

        private void RemoveLibraryEntry(string entryId)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了", "warn");
                SendSettingsPatch();
                return;
            }
            string file = entry.File;
            if (!_library.Remove(entryId))
            {
                Toast("移不走 " + file + "（可能在别的程序里开着）", "warn");
                SendSettingsPatch();
                return;
            }
            Toast("已移除：lyric\\removed\\" + file + "（文件没删，随时能捞回来）", "info");
            AfterLibraryChange("removed " + file);
        }

        private void ImportLibraryEntry(string path)
        {
            if (!LibraryUsable()) return;
            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入一份歌词动画";
                    dialog.Filter = "歌词渲染器 (*.js)|*.js|所有文件 (*.*)|*.*";
                    try { dialog.InitialDirectory = LyricFolder(); } catch (Exception) { }
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }
            if (!File.Exists(picked))
            {
                Toast("这个文件不在了：" + picked, "warn");
                return;
            }
            LyricEntry entry = _library.Import(picked);
            if (entry == null)
            {
                Toast("导入失败：" + Path.GetFileName(picked), "warn");
                SendSettingsPatch();
                return;
            }
            Toast("已导入：" + entry.File + "（挑一首歌按「绑到这首歌」，或者设为默认）", "info");
            AfterLibraryChange("imported " + entry.File + " from " + Path.GetFileName(picked));
        }

        /// <summary>
        /// 整理索引：按 lyric 文件夹里的 *.js 重扫。条目 id 会重排，所以默认动画按文件名找回来；
        /// 带 track= 头的文件能把绑定带回来，老的（没头）文件本来就没有绑定。
        /// </summary>
        private void RebuildLibrary()
        {
            if (!LibraryUsable()) return;
            int before = _library.Entries.Count;
            string defaultFile = FileOfEntry(_library.DefaultId);
            _library.Rebuild();
            bool restored = false;
            if (!string.IsNullOrEmpty(defaultFile))
            {
                LyricEntry def = FindByFile(defaultFile);
                if (def != null) restored = _library.SetDefault(def.Id);
            }
            _library.Save();
            Log.Write("library: rebuilt " + before + " -> " + _library.Entries.Count + " entries"
                      + (string.IsNullOrEmpty(defaultFile) ? " (no default)"
                         : restored ? " (default " + defaultFile + ")"
                         : " (default " + defaultFile + " is gone)"));
            Toast("整理完了：" + _library.Entries.Count + " 份动画"
                  + (!string.IsNullOrEmpty(defaultFile) && !restored ? "（默认动画那份文件不在了）" : ""), "info");
            if (_preview != null) _preview.Ensure();   // M20：重建换了 id，旧图清掉、按新 id 补拍
            if (_now != null) SyncLyricLibrary(_now); else SendSettingsPatch();
        }

        /// <summary>
        /// 「重新生成」库里的一条（M19）：正在放的就是它 → 直接用内存里的词；否则问边车取词
        /// （`/v1/lyric`，有缓存就直接回）。生成完不打断正在放的歌，见 OnAnimationResult。
        /// </summary>
        private void RegenerateForEntry(string entryId)
        {
            if (_library == null || !_library.Enabled)
            {
                Toast("动画库没启用（lyric_library=0），先把它打开", "warn");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("库里没有这一条（可能刚被移走）", "warn");
                return;
            }

            Dictionary<string, object> track = TrackOfEntry(entry);
            if (track == null)
            {
                Toast("这一条没有绑定任何歌：先放一遍那首歌，再让它写", "warn");
                return;
            }
            if (IsSameSong(track, _now))
            {
                StartGeneration(track, _engine.LyricDoc);     // 正在放的就是它，词就在手边
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：取歌词要它", "warn");
                return;
            }

            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            string title = Str(track, "name") ?? id;
            _llmStatus = "正在取《" + title + "》的歌词…";
            SendSettingsPatch();
            Log.Write("library: regenerate \"" + entry.SongTitle + "\" needs its own lyrics ("
                      + source + ":" + id + ")");
            _engine.Core.ResolveLyric(source, id, TrackIfCurrent(source, id), LyricQsParam(), delegate(Dictionary<string, object> lyric, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (lyric == null || LineCount(lyric) == 0)
                    {
                        _llmStatus = "这首歌还没有歌词，先放一遍再生成"
                                   + (string.IsNullOrEmpty(error) ? "" : "（" + error + "）");
                        Log.Write("library: no lyrics for \"" + entry.SongTitle + "\": " + (error ?? "empty doc"));
                        Toast(_llmStatus, "warn");
                        SendSettingsPatch();
                        return;
                    }
                    StartGeneration(track, lyric);
                }));
            });
        }

        /// <summary>
        /// M29 C1 · 手改画像：面板把整份 mood 发过来，SanitizeMood 收口（越界钳制、缺四样拒收），
        /// 标 source=manual 落库。只改元数据——不重写动画、不动绑定（Pass 2 带画像属 C2）。
        /// </summary>
        private void SetLibraryMood(string entryId, Dictionary<string, object> raw)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendSettingsPatch();
                return;
            }
            Dictionary<string, object> mood = LyricLibrary.SanitizeMood(raw);
            if (mood == null)
            {
                Toast("画像没保存：字段不完整（要有情绪词、三个 #rrggbb 色、段落、母题）", "warn");
                return;
            }
            mood["source"] = "manual";
            entry.Mood = mood;
            entry.MoodAt = NowMs();
            _library.Save();
            AfterLibraryChange("mood edited for " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
            Toast("情绪画像已保存：" + MoodLabelOf(mood), "info");
        }

        /// <summary>
        /// M29 C1 · 「重新分析情绪」：对库里一条重跑 Pass 1（v1 §6.6——再生成默认复用画像，
        /// 只有这个按钮重跑）。正在放的就是它 → 用内存里的词；否则问边车取词。手动动作，
        /// 不受 llm_mood_pass=0 限制（那个开关管的是生成时要不要自动带 Pass 1）。
        /// </summary>
        private void ReanalyseLibraryMood(string entryId)
        {
            if (!LibraryUsable()) return;
            if (_llmBusy)
            {
                Toast("上一版还在写，等它回来", "info");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendSettingsPatch();
                return;
            }
            Dictionary<string, object> track = TrackOfEntry(entry);
            if (track == null)
            {
                Toast("这一条没有绑定任何歌：先放一遍那首歌，再来重新分析", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            if ((profile.Base ?? "").Length == 0)
            {
                Toast("还没填接口地址：设置 → 歌词 → AI 写动画 → 接口", "warn");
                return;
            }
            if ((profile.Model ?? "").Length == 0)
            {
                Toast("还没填模型名：设置 → 歌词 → AI 写动画 → 模型", "warn");
                return;
            }
            if (key.Length == 0 && _llm.KeyRequired(profile.Id))
            {
                Toast("先填密钥（DPAPI 加密存在 data\\llm-keys.dat，不进日志，也不回页面）", "warn");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型调用是边车发出去的", "warn");
                return;
            }

            if (IsSameSong(track, _now) && LineCount(_engine.LyricDoc) > 0)
            {
                AskMood(entry, track, _engine.LyricDoc, profile, key);
                return;
            }
            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            _llmStatus = "正在取《" + (Str(track, "name") ?? id) + "》的歌词…";
            SendSettingsPatch();
            Log.Write("mood: reanalyse \"" + entry.SongTitle + "\" needs its own lyrics (" + source + ":" + id + ")");
            _engine.Core.ResolveLyric(source, id, delegate(Dictionary<string, object> lyric, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (lyric == null || LineCount(lyric) == 0)
                    {
                        _llmStatus = "这首歌还没有歌词，先放一遍再分析"
                                   + (string.IsNullOrEmpty(error) ? "" : "（" + error + "）");
                        Log.Write("mood: no lyrics for \"" + entry.SongTitle + "\": " + (error ?? "empty doc"));
                        Toast(_llmStatus, "warn");
                        SendSettingsPatch();
                        return;
                    }
                    AskMood(entry, track, lyric, profile, key);
                }));
            });
        }

        /// <summary>发一次 Pass 1 并把画像写回那条库条目（重新分析专用；生成链路走 StartGeneration）。</summary>
        private void AskMood(LyricEntry entry, Dictionary<string, object> track,
            Dictionary<string, object> doc, LlmProfile profile, string key)
        {
            Dictionary<string, object> song = new Dictionary<string, object>();
            song["name"] = Str(track, "name");
            song["singer"] = Str(track, "singer");
            string moodModel = ResolveMoodModel(profile, profile.Model);
            int moodMaxTokens = _engine.Config.GetInt("llm_mood_tokens", 0);
            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = profile.Base ?? "";
            if (key.Length > 0) request["key"] = key;
            request["keyRequired"] = _llm.KeyRequired(profile.Id);
            request["model"] = moodModel;
            if (moodMaxTokens > 0) request["maxTokens"] = moodMaxTokens;
            request["song"] = song;
            request["lyrics"] = doc;
            request["trackKey"] = SongKey.TrackKey(track);
            request["timeoutMs"] = _engine.Config.GetInt("llm_timeout", 300) * 1000;
            _llmBusy = true;
            _llmStatus = "正在重新分析情绪…（Pass 1，" + moodModel + "）";
            Log.Write("mood: reanalyse asking " + moodModel + " for \"" + entry.SongTitle + "\"");
            SendSettingsPatch();
            _engine.Core.GenerateMood(request, delegate(Dictionary<string, object> result, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    _llmBusy = false;
                    Dictionary<string, object> mood = null;
                    if (error == null && result != null)
                    {
                        object moodRaw;
                        if (result.TryGetValue("mood", out moodRaw))
                            mood = LyricLibrary.SanitizeMood(moodRaw as Dictionary<string, object>);
                        if (mood != null)
                        {
                            string source = Str(result, "source");
                            if (!string.IsNullOrEmpty(source)) mood["source"] = source;
                        }
                    }
                    if (mood == null)
                    {
                        _llmStatus = "没成功：" + (error ?? "边车没有给出可用的画像");
                        Log.Write("mood: reanalyse failed: " + (error ?? "bad shape"));
                        Toast(_llmStatus, "warn");
                        SendSettingsPatch();
                        return;
                    }
                    entry.Mood = mood;
                    entry.MoodAt = NowMs();
                    _library.Save();
                    _llmStatus = "情绪画像已更新：" + MoodLabelOf(mood)
                        + (Str(result, "source") == "heuristic" ? "（启发式回落）" : "（模型分析）");
                    AfterLibraryChange("mood reanalysed for " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
                    Toast(_llmStatus, "info");
                }));
            });
        }

        /// <summary>库条目 -> 一首歌的身份（trackKeys 里第一个 source:id）。</summary>
        private static Dictionary<string, object> TrackOfEntry(LyricEntry entry)
        {
            if (entry == null || entry.TrackKeys == null || entry.TrackKeys.Count == 0) return null;
            string key = entry.TrackKeys[0] ?? "";
            int at = key.IndexOf(':');
            if (at <= 0 || at >= key.Length - 1) return null;
            Dictionary<string, object> track = new Dictionary<string, object>();
            track["source"] = key.Substring(0, at);
            track["id"] = key.Substring(at + 1);
            track["name"] = entry.SongTitle;
            track["singer"] = entry.SongArtist;
            return track;
        }


        // M20：一张动画缩略图拍完（成功或失败）——推图 + 让行上的 thumbState 跟上。
        private void OnLyricThumbReady(string id)
        {
            if (!_uiReady) return;
            if (_panelDormant) { _dirtyState = true; _suppressedPushes++; return; }
            SendLyricThumb(id);
            SendSettingsPatch();
        }

        private void SendLyricThumb(string id)
        {
            if (_preview == null) return;
            Dictionary<string, object> state = _preview.StateOf(id);
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "lyricThumb";
            message["id"] = id;
            message["state"] = state["state"];
            message["sha256"] = state["sha256"];
            message["error"] = state["error"];
            message["thumb"] = string.Equals(Convert.ToString(state["state"], CultureInfo.InvariantCulture),
                "ok", StringComparison.Ordinal) ? _preview.DataUriOf(id) : null;
            Send(message);
        }

        /// <summary>面板刚就绪：把已经拍好（或已失败）的缩略图都补推一遍。</summary>
        private void PushLyricThumbs()
        {
            if (_preview == null || _library == null) return;
            foreach (LyricEntry entry in _library.Entries)
            {
                Dictionary<string, object> state = _preview.StateOf(entry.Id);
                string status = Convert.ToString(state["state"], CultureInfo.InvariantCulture);
                if (status == "ok" || status == "failed") SendLyricThumb(entry.Id);
            }
        }
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace PenguinWall
{
    /// <summary>一份歌词动画文件 + 它属于哪首歌。字段就是 `lyric\library.json` 里的一条。</summary>
    internal sealed class LyricEntry
    {
        public string Id = "";
        public string File = "";          // 相对 <exe>\lyric\ 的文件名，拷走整个程序文件夹照样能用
        public string SongTitle = "";
        public string SongArtist = "";
        public string TitleKey = "";      // SongKey.TitleKey(SongTitle)
        public List<string> TrackKeys = new List<string>();   // 精确绑定：source:id，可以多个
        public string Source = "";        // ai / template / import / legacy
        public string Provider = "";
        public string Model = "";
        public string Hint = "";
        public string Prompt = "";        // 生成它的提示词版本（M24 用）
        public string Style = "";         // 文件首行 // STYLE: 的那句
        public string StyleTier = "";     // M23：文件头 tier=calm/steady/lively，自动挑风格的候选标记
        public double AudioReactive;      // M23：分析驱动挑中的强度（0=没有决定；v1 §5.10 的 audioReactive 字段）
        public string Contract = "";      // penguin.lyric/1
        /// <summary>M29：情绪画像（Pass 1 产物，可手改）。null = 还没分析；只是元数据，删掉不影响播放。</summary>
        public Dictionary<string, object> Mood;
        public long MoodAt;               // 画像落定/手改的时间（Unix ms）
        public string Sha256 = "";
        /// <summary>去掉文件头注释之后的正文哈希：同内容去重用（M19）。</summary>
        public string ScriptSha256 = "";
        public long Size;
        public long CreatedAt;
        public long UpdatedAt;
    }

    /// <summary>
    /// 歌词动画库（M17）。真相在 `lyric\library.json`，由内核独占读写：建页面那一刻就要知道注入
    /// 哪个脚本，而那时候边车可能还没起来（没装 node、正在重启），所以不能把这件事交给边车。
    ///
    /// 解析优先级（README 里也是这个顺序）：
    ///   1. trackKeys 精确命中（source:id）
    ///   2. titleKey 命中（同名多份取 updatedAt 最新的）
    ///   3. defaultId（"所有歌都用这份"）
    ///   4. null = 内置 assets\lyric\lyric-layer.js
    /// 文件不在了就跳过那一条，继续往下退 —— 用户手动删文件不该让桌面白屏。
    /// </summary>
    internal sealed class LyricLibrary
    {
        public const string IndexName = "library.json";

        private readonly string _folder;
        private readonly Settings _config;
        private readonly List<LyricEntry> _entries = new List<LyricEntry>();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private string _defaultId = "";
        private bool _loaded;

        public LyricLibrary(string folder, Settings config)
        {
            _folder = folder;
            _config = config;
            _json.MaxJsonLength = 8 * 1024 * 1024;
        }

        public string Folder { get { return _folder; } }
        public string DefaultId { get { return _defaultId; } }
        public List<LyricEntry> Entries { get { return _entries; } }
        public string IndexPath { get { return Path.Combine(_folder, IndexName); } }

        /// <summary>ini `lyric_library=0` 是这一整套功能的回滚开关（退回"全局一份 lyric_layer"）。</summary>
        public bool Enabled
        {
            get { return _config == null ? true : _config.GetBool("lyric_library", true); }
        }

        // ---------------------------------------------------------------- load / save

        /// <summary>
        /// 读索引；没有/坏了就从 `lyric\*.js` 重建。`currentLayer` 是 ini 里现在生效的那份 ——
        /// 升级上来的用户第一次启动时，它会被登记成一条 legacy 条目并设为默认动画，
        /// 于是"升级后开箱行为和升级前一样"（全曲一份），再由用户逐首绑定。
        /// </summary>
        public void Load(string currentLayer)
        {
            if (_loaded) return;
            _loaded = true;
            EnsureFolder();

            Dictionary<string, object> index = null;
            bool rebuilt = false;
            if (File.Exists(IndexPath))
            {
                try
                {
                    index = _json.Deserialize<Dictionary<string, object>>(File.ReadAllText(IndexPath));
                }
                catch (Exception ex)
                {
                    string bad = IndexPath + ".bad-" + Stamp();
                    try { File.Copy(IndexPath, bad, true); File.Delete(IndexPath); } catch (Exception) { }
                    Log.Write("library: index unreadable (" + ex.Message + "), rebuilding from " + _folder);
                }
            }
            bool changed = false;
            if (index == null)
            {
                rebuilt = true;
                Rebuild();
                changed = true;
            }
            else
            {
                ReadIndex(index);
            }

            if (rebuilt)
            {
                // 重建出来的条目都没有绑定，也没有默认：拿现在生效的渲染器当默认动画。
                LyricEntry legacy = Adopt(currentLayer);
                if (legacy != null)
                {
                    _defaultId = legacy.Id;
                    Log.Write("library: adopted " + legacy.File + " as the default animation");
                }
            }
            else if (string.IsNullOrEmpty(_defaultId) || FindById(_defaultId) == null)
            {
                LyricEntry legacy = Adopt(currentLayer);
                if (legacy != null)
                {
                    _defaultId = legacy.Id;
                    changed = true;
                    Log.Write("library: adopted " + legacy.File + " as the default animation");
                }
            }

            Log.Write("library: " + _entries.Count + " entr" + (_entries.Count == 1 ? "y" : "ies")
                      + " in " + _folder + ", default=" + DefaultName());
            if (changed) Save();
        }

        /// <summary>把 ini 里现在生效的那份文件登记进库（已经是库条目就返回那一条）。</summary>
        private LyricEntry Adopt(string currentLayer)
        {
            if (string.IsNullOrEmpty(currentLayer)) return null;
            string path = Lyrics.Resolve(currentLayer);
            if (path == null || !File.Exists(path)) return null;
            LyricEntry entry = FindByPath(path);
            if (entry != null) return entry;
            entry = Register(path, "legacy", null);
            if (entry != null) Log.Write("library: registered " + entry.File + " (legacy)");
            return entry;
        }

        private void ReadIndex(Dictionary<string, object> root)
        {
            _entries.Clear();
            object value;
            _defaultId = root.TryGetValue("defaultId", out value) && value != null ? Convert.ToString(value, CultureInfo.InvariantCulture) : "";
            object listValue;
            if (!root.TryGetValue("entries", out listValue) || listValue == null) return;
            System.Collections.IList list = listValue as System.Collections.IList;
            if (list == null) return;
            foreach (object item in list)
            {
                Dictionary<string, object> map = item as Dictionary<string, object>;
                if (map == null) continue;
                LyricEntry entry = FromMap(map);
                if (entry == null || entry.File.Length == 0) continue;
                _entries.Add(entry);
            }
        }

        private LyricEntry FromMap(Dictionary<string, object> map)
        {
            LyricEntry entry = new LyricEntry();
            entry.Id = Str(map, "id") ?? "";
            entry.File = Str(map, "file") ?? "";
            entry.SongTitle = Str(map, "songTitle") ?? "";
            entry.SongArtist = Str(map, "songArtist") ?? "";
            entry.TitleKey = Str(map, "titleKey") ?? "";
            entry.Source = Str(map, "source") ?? "";
            entry.Provider = Str(map, "provider") ?? "";
            entry.Model = Str(map, "model") ?? "";
            entry.Hint = Str(map, "hint") ?? "";
            entry.Prompt = Str(map, "prompt") ?? "";
            entry.Style = Str(map, "style") ?? "";
            entry.StyleTier = Str(map, "styleTier") ?? "";
            entry.AudioReactive = Dbl(map, "audioReactive");
            object moodValue;
            entry.Mood = map.TryGetValue("mood", out moodValue) ? moodValue as Dictionary<string, object> : null;
            entry.MoodAt = Num(map, "moodAt");
            entry.Contract = Str(map, "contract") ?? "";
            entry.Sha256 = Str(map, "sha256") ?? "";
            entry.ScriptSha256 = Str(map, "scriptSha256") ?? "";
            entry.Size = Num(map, "size");
            entry.CreatedAt = Num(map, "createdAt");
            entry.UpdatedAt = Num(map, "updatedAt");
            object keys;
            if (map.TryGetValue("trackKeys", out keys) && keys != null)
            {
                System.Collections.IList list = keys as System.Collections.IList;
                if (list != null)
                    foreach (object key in list)
                    {
                        string text = Convert.ToString(key, CultureInfo.InvariantCulture);
                        if (!string.IsNullOrEmpty(text)) entry.TrackKeys.Add(text);
                    }
            }
            return entry;
        }

        private Dictionary<string, object> ToMap(LyricEntry entry)
        {
            Dictionary<string, object> map = new Dictionary<string, object>();
            map["id"] = entry.Id;
            map["file"] = entry.File;
            map["songTitle"] = entry.SongTitle;
            map["songArtist"] = entry.SongArtist;
            map["titleKey"] = entry.TitleKey;
            map["trackKeys"] = entry.TrackKeys;
            map["source"] = entry.Source;
            map["provider"] = entry.Provider;
            map["model"] = entry.Model;
            map["hint"] = entry.Hint;
            map["prompt"] = entry.Prompt;
            map["style"] = entry.Style;
            map["styleTier"] = entry.StyleTier;
            map["audioReactive"] = entry.AudioReactive;
            map["mood"] = entry.Mood;
            map["moodAt"] = entry.MoodAt;
            map["contract"] = entry.Contract;
            map["sha256"] = entry.Sha256;
            map["scriptSha256"] = entry.ScriptSha256;
            map["size"] = entry.Size;
            map["createdAt"] = entry.CreatedAt;
            map["updatedAt"] = entry.UpdatedAt;
            return map;
        }

        public void Save()
        {
            try
            {
                EnsureFolder();
                Dictionary<string, object> root = new Dictionary<string, object>();
                root["version"] = 1;
                root["defaultId"] = _defaultId ?? "";
                List<object> list = new List<object>();
                foreach (LyricEntry entry in _entries) list.Add(ToMap(entry));
                root["entries"] = list;

                string text = _json.Serialize(root);
                string tmp = IndexPath + ".tmp";
                File.WriteAllText(tmp, text, new UTF8Encoding(false));
                if (File.Exists(IndexPath))
                {
                    try { File.Copy(IndexPath, IndexPath + ".bak", true); } catch (Exception) { }
                    File.Delete(IndexPath);
                }
                File.Move(tmp, IndexPath);
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot save the index: " + ex.Message);
            }
        }

        // ---------------------------------------------------------------- resolve

        /// <summary>
        /// 这首歌该用哪份动画。返回绝对路径；null 表示用内置渲染器。
        /// </summary>
        public string Resolve(Dictionary<string, object> track, out string matchedBy, out LyricEntry found)
        {
            matchedBy = "builtin";
            found = null;
            if (!Enabled) { matchedBy = "off"; return null; }
            if (track == null) return null;

            string trackKey = SongKey.TrackKey(track);
            if (trackKey.Length > 0)
            {
                LyricEntry exact = FindByTrackKey(trackKey);
                if (exact != null && Exists(exact))
                {
                    matchedBy = "bound";
                    found = exact;
                    return PathOf(exact);
                }
                if (exact != null)
                    Log.Write("library: bound " + trackKey + " points at " + exact.File
                              + ", which is not on disk any more - falling back");
            }

            string titleKey = SongKey.TitleKey(Str(track, "name"));
            if (titleKey.Length > 0)
            {
                LyricEntry byTitle = FindByTitleKey(titleKey);
                if (byTitle != null)
                {
                    matchedBy = "title";
                    found = byTitle;
                    return PathOf(byTitle);
                }
                LyricEntry gone = FindByTitleKeyEvenMissing(titleKey);
                if (gone != null)
                    Log.Write("library: " + gone.File + " is not on disk any more, skipping it");
            }

            LyricEntry def = FindById(_defaultId);
            if (def != null && Exists(def))
            {
                matchedBy = "default";
                found = def;
                return PathOf(def);
            }
            return null;
        }

        /// <summary>一行人话，日志和 `--library-selftest` 用的是同一句，出问题能直接对照。</summary>
        public string Describe(Dictionary<string, object> track)
        {
            string matchedBy;
            LyricEntry entry;
            string path = Resolve(track, out matchedBy, out entry);
            string name = Str(track, "name") ?? "";
            if (path == null) return "library: \"" + name + "\" -> (builtin)";
            switch (matchedBy)
            {
                case "bound":
                    return "library: \"" + name + "\" -> " + Path.GetFileName(path)
                           + " (bound " + SongKey.TrackKey(track) + ")";
                case "default":
                    return "library: \"" + name + "\" -> (default) " + Path.GetFileName(path);
                case "off":
                    return "library: \"" + name + "\" -> (off, lyric_library=0)";
                default:
                    return "library: \"" + name + "\" -> " + Path.GetFileName(path) + " (" + matchedBy + ")";
            }
        }

        public LyricEntry FindById(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (LyricEntry entry in _entries)
                if (entry.Id == id) return entry;
            return null;
        }

        public LyricEntry FindByTrackKey(string trackKey)
        {
            if (string.IsNullOrEmpty(trackKey)) return null;
            foreach (LyricEntry entry in _entries)
                if (SongKey.SameKey(entry.TrackKeys, trackKey)) return entry;
            return null;
        }

        /// <summary>
        /// "同一首歌里能原地重写的那一份"（M19）：模型写的、文件还在。索引里常留着早就被删掉的
        /// 文件（用户自己删、测试跑完清理），所以这里挑的是第一个真能用的，而不是第一个命中的 ——
        /// 不然重新生成会绕开自己那份，又起一个 "(2)"。
        /// </summary>
        public LyricEntry FindRegenerable(string trackKey)
        {
            if (string.IsNullOrEmpty(trackKey)) return null;
            foreach (LyricEntry entry in _entries)
            {
                if (!SongKey.SameKey(entry.TrackKeys, trackKey)) continue;
                if (!string.Equals(entry.Source, "ai", StringComparison.OrdinalIgnoreCase)) continue;
                if (Exists(entry)) return entry;
            }
            return null;
        }

        /// <summary>
        /// 同名多份时取 updatedAt 最新、而且文件还在的那份（同名不同版本会共用，这是有意的）。
        /// 文件被用户删掉的那条直接跳过 —— 退回同名的另一份，而不是一路掉到默认动画。
        /// </summary>
        public LyricEntry FindByTitleKey(string titleKey)
        {
            if (string.IsNullOrEmpty(titleKey)) return null;
            LyricEntry best = null;
            foreach (LyricEntry entry in _entries)
            {
                if (entry.TitleKey != titleKey) continue;
                if (!Exists(entry)) continue;
                if (best == null || entry.UpdatedAt > best.UpdatedAt) best = entry;
            }
            return best;
        }

        /// <summary>
        /// M23：自动挑风格的候选——打了 tier 标记（文件头 `// @penguin-layer tier=calm/steady/lively`）、
        /// 没有精确绑定、文件还在的条目里取 updatedAt 最新的一份。只在 Resolve 落到「默认/内置」档时
        /// 由 MainWindow.TryAutoStyle 调用；绑定与歌名两档永远轮不到它（D11 优先级不破坏）。
        /// 没有候选返回 null = 保留用户设的默认（或内置），只调强度。
        /// </summary>
        public LyricEntry FindAutoStyleCandidate(string tier)
        {
            if (string.IsNullOrEmpty(tier)) return null;
            LyricEntry best = null;
            foreach (LyricEntry entry in _entries)
            {
                if (!string.Equals(entry.StyleTier, tier, StringComparison.OrdinalIgnoreCase)) continue;
                if (entry.TrackKeys.Count > 0) continue;   // 有绑定的那是别人的专属动画，不抢
                if (!Exists(entry)) continue;
                if (best == null || entry.UpdatedAt > best.UpdatedAt) best = entry;
            }
            return best;
        }

        /// <summary>只用来记一行"文件不在了"的日志。</summary>
        private LyricEntry FindByTitleKeyEvenMissing(string titleKey)
        {
            if (string.IsNullOrEmpty(titleKey)) return null;
            foreach (LyricEntry entry in _entries)
                if (entry.TitleKey == titleKey) return entry;
            return null;
        }

        public LyricEntry FindByPath(string absolutePath)
        {
            if (string.IsNullOrEmpty(absolutePath)) return null;
            string name = Path.GetFileName(absolutePath);
            foreach (LyricEntry entry in _entries)
                if (string.Equals(entry.File, name, StringComparison.OrdinalIgnoreCase)) return entry;
            return null;
        }

        public string PathOf(LyricEntry entry)
        {
            if (entry == null) return null;
            return Path.Combine(_folder, entry.File);
        }

        public bool Exists(LyricEntry entry)
        {
            if (entry == null) return false;
            try { return File.Exists(PathOf(entry)); }
            catch (Exception) { return false; }
        }

        private string DefaultName()
        {
            LyricEntry entry = FindById(_defaultId);
            return entry == null ? "(none)" : entry.File;
        }

        // ---------------------------------------------------------------- mutations

        /// <summary>把一个已有的 .js 文件登记进库（不复制、不改名）。</summary>
        public LyricEntry Register(string absolutePath, string source, Dictionary<string, object> track)
        {
            if (string.IsNullOrEmpty(absolutePath) || !File.Exists(absolutePath)) return null;
            string file = Path.GetFileName(absolutePath);
            LyricEntry existing = FindByPath(absolutePath);
            long now = NowMs();

            LyricEntry entry = existing != null ? existing : new LyricEntry();
            if (existing == null)
            {
                entry.Id = NewId();
                entry.CreatedAt = now;
            }
            entry.File = file;
            entry.Source = string.IsNullOrEmpty(entry.Source) ? (source ?? "") : entry.Source;
            entry.UpdatedAt = now;
            FillFileFacts(entry);
            ApplyHeader(entry, absolutePath);

            if (track != null)
            {
                string key = SongKey.TrackKey(track);
                if (key.Length > 0 && !SongKey.SameKey(entry.TrackKeys, key)) entry.TrackKeys.Add(key);
                if (string.IsNullOrEmpty(entry.SongTitle)) entry.SongTitle = Str(track, "name") ?? "";
                if (string.IsNullOrEmpty(entry.SongArtist)) entry.SongArtist = Str(track, "singer") ?? "";
            }
            if (string.IsNullOrEmpty(entry.SongTitle)) entry.SongTitle = Path.GetFileNameWithoutExtension(file);
            entry.TitleKey = SongKey.TitleKey(entry.SongTitle);

            if (existing == null) _entries.Add(entry);
            return entry;
        }

        /// <summary>模型生成的文件入库：文件已经在 <exe>\lyric\ 里了，这里只补元信息。</summary>
        public LyricEntry AddGenerated(string absolutePath, Dictionary<string, object> track,
                                       string hint, string provider, string model, string prompt)
        {
            LyricEntry entry = Register(absolutePath, "ai", track);
            if (entry == null) return null;
            entry.Hint = hint ?? "";
            entry.Provider = provider ?? "";
            entry.Model = model ?? "";
            entry.Prompt = prompt ?? "";
            entry.UpdatedAt = NowMs();
            if (track != null) entry.SongTitle = Str(track, "name") ?? entry.SongTitle;
            entry.TitleKey = SongKey.TitleKey(entry.SongTitle);
            return entry;
        }

        /// <summary>
        /// 模型写回来的一份脚本落盘（M19 / §13.10）：文件名就是歌名（`lyric\海阔天空.js`，同名自动 (2)(3)）。
        /// §13.10 默认 keepVersions=true：重新生成新建编号版本（如 `海阔天空 (2).js`）并切换绑定，
        /// 旧版完整保留在动画库供随时切回或手动移除；`lyric_keep_versions=0` 时回退原地覆写。
        /// </summary>
        public LyricEntry GenerateFile(string title, Dictionary<string, object> track, string script,
                                       string hint, string provider, string model, string prompt)
        {
            return GenerateFile(title, track, script, hint, provider, model, prompt, true);
        }

        public LyricEntry GenerateFile(string title, Dictionary<string, object> track, string script,
                                       string hint, string provider, string model, string prompt, bool keepVersions)
        {
            if (string.IsNullOrEmpty(script)) return null;
            EnsureFolder();

            string trackKey = SongKey.TrackKey(track);
            LyricEntry entry = keepVersions ? null : FindRegenerable(trackKey);
            bool fresh = entry == null;
            if (fresh) entry = new LyricEntry();

            if (keepVersions && trackKey.Length > 0)
            {
                foreach (LyricEntry other in _entries)
                {
                    if (!SongKey.SameKey(other.TrackKeys, trackKey)) continue;
                    other.TrackKeys.RemoveAll(delegate(string key)
                    {
                        return string.Equals(key, trackKey, StringComparison.OrdinalIgnoreCase);
                    });
                    other.UpdatedAt = NowMs();
                    RewriteTrackHeader(other);
                }
            }

            string clean = (title ?? "").Trim();
            if (clean.Length > 0) entry.SongTitle = clean;
            if (string.IsNullOrEmpty(entry.SongTitle)) entry.SongTitle = "未命名";
            string artist = track == null ? null : Str(track, "singer");
            if (!string.IsNullOrEmpty(artist)) entry.SongArtist = artist;
            if (trackKey.Length > 0 && !SongKey.SameKey(entry.TrackKeys, trackKey)) entry.TrackKeys.Add(trackKey);
            entry.TitleKey = SongKey.TitleKey(entry.SongTitle);
            entry.Source = "ai";
            entry.Provider = provider ?? "";
            entry.Model = model ?? "";
            entry.Hint = hint ?? "";
            entry.Prompt = prompt ?? "";
            if (string.IsNullOrEmpty(entry.Contract)) entry.Contract = "penguin.lyric/1";

            long now = NowMs();
            if (fresh)
            {
                entry.Id = NewId();
                entry.CreatedAt = now;
                entry.File = FileNameFor(entry.SongTitle);
            }
            entry.UpdatedAt = now;

            string path = PathOf(entry);
            try
            {
                File.WriteAllText(path, HeaderBlock(entry) + script, new UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot write " + path + ": " + ex.Message);
                return null;
            }
            FillFileFacts(entry);
            // M29 C2：首行 // STYLE: / // MOOD: 当场读进条目——v1 §6.6 要求画像头
            // 「动画库列表直接可见」，不能等下次重建索引才出现（导入路径走 ApplyHeader，
            // 生成路径此前漏了这一手，C2 验收 R2h 抓住）。
            entry.Style = ReadStyleLine(path);
            if (fresh) _entries.Add(entry);
            Save();
            return entry;
        }

        public bool Bind(string entryId, string trackKey)
        {
            LyricEntry entry = FindById(entryId);
            if (entry == null || string.IsNullOrEmpty(trackKey)) return false;
            foreach (LyricEntry other in _entries)
            {
                if (other == entry) continue;
                if (!SongKey.SameKey(other.TrackKeys, trackKey)) continue;
                other.TrackKeys.RemoveAll(delegate(string key)
                {
                    return string.Equals(key, trackKey, StringComparison.OrdinalIgnoreCase);
                });
                other.UpdatedAt = NowMs();
                RewriteTrackHeader(other);
            }
            if (!SongKey.SameKey(entry.TrackKeys, trackKey))
            {
                entry.TrackKeys.Add(trackKey);
                RewriteTrackHeader(entry);
            }
            entry.UpdatedAt = NowMs();
            Save();
            return true;
        }

        public bool Unbind(string entryId, string trackKey)
        {
            LyricEntry entry = FindById(entryId);
            if (entry == null) return false;
            entry.TrackKeys.RemoveAll(delegate(string key)
            {
                return string.Equals(key, trackKey, StringComparison.OrdinalIgnoreCase);
            });
            entry.UpdatedAt = NowMs();
            Save();
            return true;
        }

        public bool SetDefault(string entryId)
        {
            if (!string.IsNullOrEmpty(entryId) && FindById(entryId) == null) return false;
            _defaultId = entryId ?? "";
            Save();
            return true;
        }

        /// <summary>改名 = 文件也改名（"动画文件用歌名命名"是这套东西的基本约定）。</summary>
        public LyricEntry Rename(string entryId, string newName)
        {
            LyricEntry entry = FindById(entryId);
            if (entry == null || Exists(entry) == false) return null;
            string baseName = Sanitize(newName);
            if (baseName.Length == 0) return null;
            string target = baseName + ".js";
            int n = 2;
            while (File.Exists(Path.Combine(_folder, target))
                   && !string.Equals(target, entry.File, StringComparison.OrdinalIgnoreCase))
            {
                target = baseName + " (" + n + ").js";
                n++;
            }
            string from = PathOf(entry);
            string to = Path.Combine(_folder, target);
            try
            {
                if (!string.Equals(from, to, StringComparison.OrdinalIgnoreCase)) File.Move(from, to);
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot rename " + entry.File + ": " + ex.Message);
                return null;
            }
            entry.File = target;
            entry.SongTitle = newName.Trim();
            entry.TitleKey = SongKey.TitleKey(entry.SongTitle);
            entry.UpdatedAt = NowMs();
            RewriteHeader(entry);
            Save();
            return entry;
        }

        /// <summary>删除只挪进 `removed\`，跟音源脚本一致：不删用户的东西。</summary>
        public bool Remove(string entryId)
        {
            LyricEntry entry = FindById(entryId);
            if (entry == null) return false;
            string from = PathOf(entry);
            try
            {
                if (File.Exists(from))
                {
                    string removedDir = Path.Combine(_folder, "removed");
                    if (!Directory.Exists(removedDir)) Directory.CreateDirectory(removedDir);
                    string to = Path.Combine(removedDir, entry.File);
                    int n = 2;
                    while (File.Exists(to))
                    {
                        to = Path.Combine(removedDir,
                            Path.GetFileNameWithoutExtension(entry.File) + " (" + n + ").js");
                        n++;
                    }
                    File.Move(from, to);
                    Log.Write("library: moved " + entry.File + " -> removed\\" + Path.GetFileName(to));
                }
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot move " + entry.File + " to removed\\: " + ex.Message);
                return false;
            }
            _entries.Remove(entry);
            if (_defaultId == entry.Id) _defaultId = "";
            Save();
            return true;
        }

        /// <summary>导入一个外面拿来的 .js：拷进 lyric\，名字取文件头注释里的歌名，没有就用文件名。</summary>
        public LyricEntry Import(string sourcePath)
        {
            if (string.IsNullOrEmpty(sourcePath) || !File.Exists(sourcePath)) return null;
            string title = Path.GetFileNameWithoutExtension(sourcePath);
            string headerName = ReadHeaderName(sourcePath);
            if (!string.IsNullOrEmpty(headerName)) title = headerName;
            string target = FileNameFor(title);
            try
            {
                File.Copy(sourcePath, Path.Combine(_folder, target), true);
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot import " + sourcePath + ": " + ex.Message);
                return null;
            }
            LyricEntry entry = Register(Path.Combine(_folder, target), "import", null);
            if (entry != null) Save();
            return entry;
        }

        /// <summary>索引丢了/条目对不上时，按 `lyric\*.js` 重来一遍。不动任何文件，并尽量保留既有情绪画像与元数据。</summary>
        public void Rebuild()
        {
            Dictionary<string, LyricEntry> prevByFile = new Dictionary<string, LyricEntry>(StringComparer.OrdinalIgnoreCase);
            Dictionary<string, LyricEntry> prevByScript = new Dictionary<string, LyricEntry>(StringComparer.OrdinalIgnoreCase);
            foreach (LyricEntry old in _entries)
            {
                if (!string.IsNullOrEmpty(old.File) && !prevByFile.ContainsKey(old.File))
                    prevByFile[old.File] = old;
                if (!string.IsNullOrEmpty(old.ScriptSha256) && !prevByScript.ContainsKey(old.ScriptSha256))
                    prevByScript[old.ScriptSha256] = old;
            }

            _entries.Clear();
            _defaultId = "";
            string[] files;
            try { files = Directory.GetFiles(_folder, "*.js"); }
            catch (Exception ex)
            {
                Log.Write("library: cannot scan " + _folder + ": " + ex.Message);
                return;
            }
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            foreach (string file in files)
            {
                string name = Path.GetFileName(file);
                LyricEntry entry = new LyricEntry();
                entry.Id = NewId();
                entry.File = name;
                entry.CreatedAt = FileStamp(file);
                entry.UpdatedAt = entry.CreatedAt;
                FillFileFacts(entry);
                ApplyHeader(entry, file);

                LyricEntry prev = null;
                if (!prevByFile.TryGetValue(name, out prev) && !string.IsNullOrEmpty(entry.ScriptSha256))
                    prevByScript.TryGetValue(entry.ScriptSha256, out prev);
                if (prev != null)
                {
                    if (prev.Mood != null)
                    {
                        entry.Mood = prev.Mood;
                        entry.MoodAt = prev.MoodAt;
                    }
                    if (string.IsNullOrEmpty(entry.Hint) && !string.IsNullOrEmpty(prev.Hint))
                        entry.Hint = prev.Hint;
                    if (string.IsNullOrEmpty(entry.Prompt) && !string.IsNullOrEmpty(prev.Prompt))
                        entry.Prompt = prev.Prompt;
                    if (entry.AudioReactive <= 0 && prev.AudioReactive > 0)
                        entry.AudioReactive = prev.AudioReactive;
                    if (string.IsNullOrEmpty(entry.Source) && !string.IsNullOrEmpty(prev.Source))
                        entry.Source = prev.Source;
                }
                if (string.IsNullOrEmpty(entry.Source)) entry.Source = GuessSource(name);

                if (string.IsNullOrEmpty(entry.SongTitle) || entry.Source == "legacy")
                {
                    string title = LegacyTitle(name);
                    if (!string.IsNullOrEmpty(title)) entry.SongTitle = title;
                }
                entry.TitleKey = SongKey.TitleKey(entry.SongTitle);
                _entries.Add(entry);
            }
        }

        /// <summary>`ai-lyric-20261115-182718.js` 这种旧文件名没有歌名，显示成「未命名（时间）」。</summary>
        private static string LegacyTitle(string file)
        {
            string stem = Path.GetFileNameWithoutExtension(file);
            if (!stem.StartsWith("ai-lyric-", StringComparison.OrdinalIgnoreCase)) return stem;
            string tail = stem.Substring("ai-lyric-".Length);
            if (tail.Length >= 13 && tail[8] == '-')
            {
                string day = tail.Substring(0, 8);
                string time = tail.Substring(9, 6);
                return "未命名（" + day.Substring(0, 4) + "-" + day.Substring(4, 2) + "-" + day.Substring(6, 2)
                       + " " + time.Substring(0, 2) + ":" + time.Substring(2, 2) + "）";
            }
            return stem;
        }

        private static string GuessSource(string file)
        {
            string stem = Path.GetFileNameWithoutExtension(file);
            if (stem.StartsWith("ai-lyric-", StringComparison.OrdinalIgnoreCase)) return "legacy";
            if (stem.StartsWith("my-lyric-layer", StringComparison.OrdinalIgnoreCase)) return "template";
            return "import";
        }

        // ---------------------------------------------------------------- files & header

        /// <summary>
        /// 动画文件头部那段自描述注释。不影响执行，索引坏了能靠它重建。
        /// 值里允许空格（歌名/歌手常常有），所以解析时只按第一个 '=' 切。
        /// </summary>
        public static string HeaderBlock(LyricEntry entry)
        {
            StringBuilder text = new StringBuilder();
            text.Append("// @penguin-layer name=").Append(entry.SongTitle).Append("\n");
            if (!string.IsNullOrEmpty(entry.SongArtist)) text.Append("// @penguin-layer artist=").Append(entry.SongArtist).Append("\n");
            foreach (string key in entry.TrackKeys) text.Append("// @penguin-layer track=").Append(key).Append("\n");
            text.Append("// @penguin-layer contract=").Append(string.IsNullOrEmpty(entry.Contract) ? "penguin.lyric/1" : entry.Contract).Append("\n");
            if (!string.IsNullOrEmpty(entry.Source)) text.Append("// @penguin-layer source=").Append(entry.Source).Append("\n");
            if (!string.IsNullOrEmpty(entry.StyleTier)) text.Append("// @penguin-layer tier=").Append(entry.StyleTier).Append("\n");
            if (!string.IsNullOrEmpty(entry.Provider)) text.Append("// @penguin-layer provider=").Append(entry.Provider).Append("\n");
            if (!string.IsNullOrEmpty(entry.Model)) text.Append("// @penguin-layer model=").Append(entry.Model).Append("\n");
            if (entry.CreatedAt > 0)
                text.Append("// @penguin-layer created=").Append(IsoTime(entry.CreatedAt)).Append("\n");
            return text.ToString();
        }

        private void ApplyHeader(LyricEntry entry, string path)
        {
            Dictionary<string, List<string>> header = ReadHeader(path);
            List<string> values;
            if (header.TryGetValue("name", out values) && values.Count > 0) entry.SongTitle = values[0];
            if (header.TryGetValue("artist", out values) && values.Count > 0) entry.SongArtist = values[0];
            if (header.TryGetValue("track", out values))
                foreach (string key in values)
                    if (!SongKey.SameKey(entry.TrackKeys, key)) entry.TrackKeys.Add(key);
            if (header.TryGetValue("contract", out values) && values.Count > 0) entry.Contract = values[0];
            if (header.TryGetValue("source", out values) && values.Count > 0
                && string.IsNullOrEmpty(entry.Source)) entry.Source = values[0];
            if (header.TryGetValue("provider", out values) && values.Count > 0) entry.Provider = values[0];
            if (header.TryGetValue("model", out values) && values.Count > 0) entry.Model = values[0];
            if (header.TryGetValue("tier", out values) && values.Count > 0) entry.StyleTier = values[0];
            entry.Style = ReadStyleLine(path);
        }

        /// <summary>读文件头：只看到第一段不认识的代码为止（最多前 40 行）。</summary>
        public static Dictionary<string, List<string>> ReadHeader(string path)
        {
            Dictionary<string, List<string>> header = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
            try
            {
                using (StreamReader reader = new StreamReader(path, Encoding.UTF8, true))
                {
                    for (int i = 0; i < 40; i++)
                    {
                        string line = reader.ReadLine();
                        if (line == null) break;
                        string trimmed = line.Trim();
                        if (trimmed.Length == 0) continue;
                        if (!trimmed.StartsWith("//")) continue;
                        int at = trimmed.IndexOf("@penguin-layer ");
                        if (at < 0) continue;
                        string body = trimmed.Substring(at + "@penguin-layer ".Length);
                        int eq = body.IndexOf('=');
                        if (eq <= 0) continue;
                        string key = body.Substring(0, eq).Trim();
                        string value = body.Substring(eq + 1).Trim();
                        List<string> list;
                        if (!header.TryGetValue(key, out list)) { list = new List<string>(); header[key] = list; }
                        list.Add(value);
                    }
                }
            }
            catch (Exception) { }
            return header;
        }

        private static string ReadHeaderName(string path)
        {
            Dictionary<string, List<string>> header = ReadHeader(path);
            List<string> values;
            if (header.TryGetValue("name", out values) && values.Count > 0) return values[0];
            return null;
        }

        private static string ReadStyleLine(string path)
        {
            try
            {
                using (StreamReader reader = new StreamReader(path, Encoding.UTF8, true))
                {
                    for (int i = 0; i < 40; i++)
                    {
                        string line = reader.ReadLine();
                        if (line == null) break;
                        string trimmed = line.Trim();
                        int at = trimmed.IndexOf("// STYLE:", StringComparison.OrdinalIgnoreCase);
                        if (at >= 0) return trimmed.Substring(at + "// STYLE:".Length).Trim();
                        at = trimmed.IndexOf("// MOOD:", StringComparison.OrdinalIgnoreCase);
                        if (at >= 0) return trimmed.Substring(at + "// MOOD:".Length).Trim();
                    }
                }
            }
            catch (Exception) { }
            return "";
        }

        /// <summary>改名后把头部注释里的 name 一起改掉（只动我们认识的那几行）。</summary>
        private void RewriteHeader(LyricEntry entry)
        {
            string path = PathOf(entry);
            try
            {
                if (!File.Exists(path)) return;
                string text = File.ReadAllText(path);
                string[] lines = text.Replace("\r\n", "\n").Split('\n');
                bool replaced = false;
                for (int i = 0; i < lines.Length && i < 40; i++)
                {
                    if (lines[i].IndexOf("@penguin-layer name=", StringComparison.Ordinal) < 0) continue;
                    lines[i] = "// @penguin-layer name=" + entry.SongTitle;
                    replaced = true;
                    break;
                }
                string joined = string.Join("\n", lines);
                if (!replaced) joined = HeaderBlock(entry) + joined;
                File.WriteAllText(path, joined, new UTF8Encoding(false));
                FillFileFacts(entry);
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot rewrite the header of " + entry.File + ": " + ex.Message);
            }
        }

        /// <summary>绑定变更后把头部 `// @penguin-layer track=` 同步重写，确保重建索引时一致。</summary>
        private void RewriteTrackHeader(LyricEntry entry)
        {
            string path = PathOf(entry);
            try
            {
                if (!File.Exists(path)) return;
                string text = File.ReadAllText(path);
                string body = StripHeader(text);
                File.WriteAllText(path, HeaderBlock(entry) + body, new UTF8Encoding(false));
                FillFileFacts(entry);
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot rewrite track header of " + entry.File + ": " + ex.Message);
            }
        }

        private void FillFileFacts(LyricEntry entry)
        {
            try
            {
                string path = PathOf(entry);
                FileInfo info = new FileInfo(path);
                if (!info.Exists) return;
                entry.Size = info.Length;
                entry.Sha256 = Sha256Of(path);
                entry.ScriptSha256 = ScriptHashOfFile(path);
            }
            catch (Exception) { }
        }

        public static string Sha256Of(string path)
        {
            try
            {
                using (FileStream stream = File.OpenRead(path))
                using (SHA256 sha = SHA256.Create())
                {
                    byte[] hash = sha.ComputeHash(stream);
                    StringBuilder text = new StringBuilder(hash.Length * 2);
                    foreach (byte b in hash) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                    return text.ToString();
                }
            }
            catch (Exception) { return ""; }
        }

        /// <summary>去掉开头那几行 `// @penguin-layer …` 再算的哈希。换行统一成 \n，所以 CRLF/LF 算同一份。</summary>
        public static string ScriptHashOfFile(string path)
        {
            try { return Sha256OfText(StripHeader(File.ReadAllText(path, Encoding.UTF8))); }
            catch (Exception) { return ""; }
        }

        /// <summary>只剥开头的注释块；正文里自己写的注释不动。</summary>
        public static string StripHeader(string text)
        {
            string rest = (text ?? "").Replace("\r\n", "\n");
            while (rest.Length > 0)
            {
                int newline = rest.IndexOf('\n');
                string head = newline < 0 ? rest : rest.Substring(0, newline);
                if (!head.StartsWith("// @penguin-layer ", StringComparison.Ordinal)) break;
                rest = newline < 0 ? "" : rest.Substring(newline + 1);
            }
            return rest;
        }

        public static string Sha256OfText(string text)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(new UTF8Encoding(false).GetBytes((text ?? "").Replace("\r\n", "\n")));
                StringBuilder hex = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) hex.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return hex.ToString();
            }
        }

        /// <summary>库里有没有正文一模一样的这份（M19：同样的回答不写第二个文件）。</summary>
        public LyricEntry FindByScriptHash(string hash)
        {
            if (string.IsNullOrEmpty(hash)) return null;
            foreach (LyricEntry entry in _entries)
            {
                if (!Exists(entry)) continue;
                string own = entry.ScriptSha256;
                if (string.IsNullOrEmpty(own)) own = ScriptHashOfFile(PathOf(entry));
                if (string.Equals(own, hash, StringComparison.OrdinalIgnoreCase)) return entry;
            }
            return null;
        }

        // ---------------------------------------------------------------- naming

        /// <summary>
        /// 动画文件以歌名命名（`lyric\海阔天空.js`），同名自动 `(2)`、`(3)`。
        /// 规则写死在 README 里，改这里要一起改文档。
        /// </summary>
        public string FileNameFor(string title)
        {
            string baseName = Sanitize(title);
            string candidate = baseName + ".js";
            int n = 2;
            while (File.Exists(Path.Combine(_folder, candidate)))
            {
                candidate = baseName + " (" + n + ").js";
                n++;
            }
            return candidate;
        }

        public static string Sanitize(string title)
        {
            string text = (title ?? "").Trim();
            if (text.Length == 0) return "未命名";
            StringBuilder clean = new StringBuilder(text.Length);
            foreach (char c in text)
            {
                bool bad = c == '\\' || c == '/' || c == ':' || c == '*' || c == '?' || c == '"'
                           || c == '<' || c == '>' || c == '|' || char.IsControl(c);
                clean.Append(bad ? '_' : c);
            }
            // 连续空白压成一个空格（连同全角空格），首尾空格与点去掉
            string squeezed = System.Text.RegularExpressions.Regex.Replace(clean.ToString(), "\\s+", " ");
            squeezed = squeezed.Trim().TrimEnd('.').Trim();
            if (squeezed.Length == 0) return "未命名";
            if (squeezed.Length > 60) squeezed = squeezed.Substring(0, 60).TrimEnd('.', ' ');
            string upper = squeezed.ToUpperInvariant();
            string[] reserved = { "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5",
                                  "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4",
                                  "LPT5", "LPT6", "LPT7", "LPT8", "LPT9" };
            foreach (string name in reserved)
                if (upper == name) return "_" + squeezed;
            return squeezed;
        }

        // ---------------------------------------------------------------- M29 · 情绪画像

        /// <summary>
        /// 手改入口的形状门（M29 C1）：面板发来的 mood 对象在这儿收口才进库。比 Pass 1 的
        /// validateMood 宽——数值越界钳进 0–1 而不是整份拒收（用户手滑不该丢画像）；但
        /// label / 三色 palette / sections / motifs 这四样缺任何一样仍回 null（不存半成品）。
        /// sections 按 start 排序、丢掉重叠段（时间单调）；motifs 收字符串或 {keyword,visual}。
        /// </summary>
        public static Dictionary<string, object> SanitizeMood(Dictionary<string, object> raw)
        {
            if (raw == null) return null;
            string label = Str(raw, "label");
            if (string.IsNullOrEmpty(label)) return null;
            if (label.Length > 40) label = label.Substring(0, 40);

            object paletteRaw;
            if (!raw.TryGetValue("palette", out paletteRaw) || !(paletteRaw is System.Collections.IList)) return null;
            System.Collections.IList paletteList = (System.Collections.IList)paletteRaw;
            if (paletteList.Count != 3) return null;
            List<object> palette = new List<object>();
            foreach (object color in paletteList)
            {
                string hex = NormalizeHex(Convert.ToString(color, CultureInfo.InvariantCulture));
                if (hex == null) return null;
                palette.Add(hex);
            }

            object sectionsRaw;
            if (!raw.TryGetValue("sections", out sectionsRaw) || !(sectionsRaw is System.Collections.IList)) return null;
            List<Dictionary<string, object>> sections = new List<Dictionary<string, object>>();
            foreach (object item in (System.Collections.IList)sectionsRaw)
            {
                Dictionary<string, object> sm = item as Dictionary<string, object>;
                if (sm == null) continue;
                string name = Str(sm, "name");
                if (string.IsNullOrEmpty(name)) name = Str(sm, "label");
                double start = Dbl(sm, "start");
                double end = Dbl(sm, "end");
                if (string.IsNullOrEmpty(name) || start < 0 || end <= start) continue;
                Dictionary<string, object> one = new Dictionary<string, object>();
                one["name"] = name.Length > 40 ? name.Substring(0, 40) : name;
                one["start"] = start;
                one["end"] = end;
                one["intensity"] = Clamp01(Dbl(sm, "intensity"));
                sections.Add(one);
            }
            if (sections.Count == 0) return null;
            sections.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                return Convert.ToDouble(a["start"], CultureInfo.InvariantCulture)
                    .CompareTo(Convert.ToDouble(b["start"], CultureInfo.InvariantCulture));
            });
            List<object> monotonic = new List<object>();
            double lastEnd = -1;
            foreach (Dictionary<string, object> one in sections)
            {
                double start = Convert.ToDouble(one["start"], CultureInfo.InvariantCulture);
                if (start < lastEnd) continue;   // 重叠段丢掉，保时间单调
                monotonic.Add(one);
                lastEnd = Convert.ToDouble(one["end"], CultureInfo.InvariantCulture);
            }

            object motifsRaw;
            if (!raw.TryGetValue("motifs", out motifsRaw) || !(motifsRaw is System.Collections.IList)) return null;
            List<object> motifs = new List<object>();
            foreach (object item in (System.Collections.IList)motifsRaw)
            {
                string keyword = null;
                string visual = "";
                if (item is string) keyword = ((string)item).Trim();
                else
                {
                    Dictionary<string, object> mm = item as Dictionary<string, object>;
                    if (mm != null) { keyword = Str(mm, "keyword"); visual = Str(mm, "visual") ?? ""; }
                }
                if (string.IsNullOrEmpty(keyword)) continue;
                Dictionary<string, object> one = new Dictionary<string, object>();
                one["keyword"] = keyword.Length > 60 ? keyword.Substring(0, 60) : keyword;
                one["visual"] = visual.Length > 200 ? visual.Substring(0, 200) : visual;
                motifs.Add(one);
                if (motifs.Count >= 12) break;
            }
            if (motifs.Count == 0) return null;

            Dictionary<string, object> mood = new Dictionary<string, object>();
            mood["label"] = label;
            mood["valence"] = Clamp01(Dbl(raw, "valence"));
            mood["arousal"] = Clamp01(Dbl(raw, "arousal"));
            mood["palette"] = palette;
            mood["sections"] = monotonic;
            mood["motifs"] = motifs;
            string labelEn = Str(raw, "labelEn");
            if (!string.IsNullOrEmpty(labelEn)) mood["labelEn"] = labelEn.Length > 40 ? labelEn.Substring(0, 40) : labelEn;
            string basis = Str(raw, "basis");
            if (!string.IsNullOrEmpty(basis)) mood["basis"] = basis.Length > 600 ? basis.Substring(0, 600) : basis;
            string source = Str(raw, "source");
            if (!string.IsNullOrEmpty(source)) mood["source"] = source.Length > 20 ? source.Substring(0, 20) : source;
            double bpm = Dbl(raw, "bpm");
            if (bpm > 0) mood["bpm"] = Math.Round(bpm);
            object avoidRaw;
            if (raw.TryGetValue("avoid", out avoidRaw) && avoidRaw is System.Collections.IList)
            {
                List<object> avoid = new List<object>();
                foreach (object item in (System.Collections.IList)avoidRaw)
                {
                    string text = item is string ? ((string)item).Trim() : null;
                    if (!string.IsNullOrEmpty(text)) avoid.Add(text.Length > 80 ? text.Substring(0, 80) : text);
                    if (avoid.Count >= 8) break;
                }
                if (avoid.Count > 0) mood["avoid"] = avoid;
            }
            return mood;
        }

        private static double Clamp01(double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value)) return 0;
            return Math.Min(1, Math.Max(0, value));
        }

        /// <summary>#rgb / #rrggbb -> 小写 #rrggbb；别的一律 null（与 core/mood.mjs 同一口径）。</summary>
        private static string NormalizeHex(string raw)
        {
            string text = (raw ?? "").Trim().ToLowerInvariant();
            if (System.Text.RegularExpressions.Regex.IsMatch(text, "^#[0-9a-f]{6}$")) return text;
            if (System.Text.RegularExpressions.Regex.IsMatch(text, "^#[0-9a-f]{3}$"))
                return "#" + text[1] + text[1] + text[2] + text[2] + text[3] + text[3];
            return null;
        }

        // ---------------------------------------------------------------- panel payload

        /// <summary>面板要的库状态（M18 用；不含路径，只有库里认识的那几个字段）。</summary>
        public Dictionary<string, object> PayloadForPanel(Dictionary<string, object> now, string matchedBy, string currentId)
        {
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["enabled"] = Enabled;
            payload["folder"] = _folder;
            payload["defaultId"] = _defaultId;
            payload["matchedBy"] = matchedBy;
            payload["currentId"] = currentId;
            List<object> list = new List<object>();
            foreach (LyricEntry entry in _entries)
            {
                Dictionary<string, object> row = new Dictionary<string, object>();
                row["id"] = entry.Id;
                row["file"] = entry.File;
                row["songTitle"] = entry.SongTitle;
                row["songArtist"] = entry.SongArtist;
                row["bound"] = entry.TrackKeys;
                row["source"] = entry.Source;
                row["provider"] = entry.Provider;
                row["model"] = entry.Model;
                row["style"] = entry.Style;
                row["styleTier"] = entry.StyleTier;
                row["audioReactive"] = entry.AudioReactive;
                row["mood"] = entry.Mood;
                row["moodAt"] = entry.MoodAt;
                row["hint"] = entry.Hint;
                row["contract"] = entry.Contract;
                row["sha256"] = entry.Sha256;
                row["scriptSha256"] = entry.ScriptSha256;
                row["size"] = entry.Size;
                row["createdAt"] = entry.CreatedAt;
                row["updatedAt"] = entry.UpdatedAt;
                row["missing"] = !Exists(entry);
                row["current"] = entry.Id == currentId;
                row["default"] = entry.Id == _defaultId;
                list.Add(row);
            }
            payload["entries"] = list;
            if (now == null) payload["track"] = null;
            return payload;
        }

        // ---------------------------------------------------------------- helpers

        private void EnsureFolder()
        {
            try { if (!Directory.Exists(_folder)) Directory.CreateDirectory(_folder); }
            catch (Exception ex) { Log.Write("library: cannot create " + _folder + ": " + ex.Message); }
        }

        private static long NowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static string IsoTime(long ms)
        {
            DateTime time = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms);
            return time.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
        }

        private static long FileStamp(string path)
        {
            try
            {
                return (long)(File.GetLastWriteTimeUtc(path) - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc))
                    .TotalMilliseconds;
            }
            catch (Exception) { return 0; }
        }

        private static string Stamp()
        {
            return DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
        }

        private static string NewId()
        {
            byte[] random = new byte[2];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(random);
            return "lq_" + DateTime.Now.ToString("yyyyMMdd_HHmmss", CultureInfo.InvariantCulture)
                   + "_" + random[0].ToString("x2") + random[1].ToString("x2");
        }

        private static string Str(Dictionary<string, object> map, string key)
        {
            if (map == null) return null;
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return null;
            string text = Convert.ToString(value, CultureInfo.InvariantCulture);
            return text == null ? null : text.Trim();
        }

        private static long Num(Dictionary<string, object> map, string key)
        {
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return 0;
            try { return Convert.ToInt64(value, CultureInfo.InvariantCulture); }
            catch (Exception) { return 0; }
        }

        private static double Dbl(Dictionary<string, object> map, string key)
        {
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return 0;
            try { return Convert.ToDouble(value, CultureInfo.InvariantCulture); }
            catch (Exception) { return 0; }
        }
    }

    /// <summary>
    /// `--library-selftest &lt;folder&gt; &lt;tracks.json&gt;`：不建页面、不播音，只把每一首的解析结果
    /// 打出来（日志 + 标准输出），用来验证优先级和命名规则。测试脚本读的是日志。
    /// </summary>
    internal static class LibrarySelfTest
    {
        public static int Run(string folder, string tracksFile)
        {
            LyricLibrary library = new LyricLibrary(folder, null);
            library.Load(null);
            Console.WriteLine("library: " + library.Entries.Count + " entries, default="
                              + (string.IsNullOrEmpty(library.DefaultId) ? "(none)" : library.DefaultId));
            Log.Write("selftest: " + library.Entries.Count + " entries in " + folder
                      + ", default=" + (string.IsNullOrEmpty(library.DefaultId) ? "(none)" : library.DefaultId));

            List<Dictionary<string, object>> tracks = ReadTracks(tracksFile);
            if (tracks == null)
            {
                Log.Write("selftest: cannot read tracks from " + tracksFile);
                return 2;
            }
            List<string> names = ReadNames(tracksFile);
            foreach (Dictionary<string, object> track in tracks)
            {
                string text = library.Describe(track);
                Console.WriteLine(text);
                Log.Write("selftest: " + text);
            }

            // 命名规则：同一个 Folder 里已有晴天.js / 晴天 (2).js 时，再要"晴天"就该是 (3)。
            foreach (string title in names)
            {
                string line = "name: \"" + title + "\" -> " + library.FileNameFor(title);
                Console.WriteLine(line);
                Log.Write("selftest: " + line);
            }
            return 0;
        }

        /// <summary>可选的 "names" 数组：只用来验命名规则（非法字符、截断、保留名、同名 (2)）。</summary>
        private static List<string> ReadNames(string path)
        {
            List<string> names = new List<string>();
            try
            {
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 8 * 1024 * 1024;
                string text = File.ReadAllText(path);
                object root = json.DeserializeObject(text);
                Dictionary<string, object> map = root as Dictionary<string, object>;
                if (map == null) return names;
                object inner;
                if (!map.TryGetValue("names", out inner)) return names;
                System.Collections.IList list = inner as System.Collections.IList;
                if (list == null) return names;
                foreach (object item in list)
                {
                    string text2 = Convert.ToString(item, CultureInfo.InvariantCulture);
                    if (!string.IsNullOrEmpty(text2)) names.Add(text2);
                }
            }
            catch (Exception) { }
            return names;
        }

        private static List<Dictionary<string, object>> ReadTracks(string path)
        {
            try
            {
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 8 * 1024 * 1024;
                string text = File.ReadAllText(path);
                object root = json.DeserializeObject(text);
                System.Collections.IList list = root as System.Collections.IList;
                if (list == null)
                {
                    Dictionary<string, object> map = root as Dictionary<string, object>;
                    object inner;
                    if (map != null && map.TryGetValue("tracks", out inner)) list = inner as System.Collections.IList;
                }
                if (list == null) return null;
                List<Dictionary<string, object>> tracks = new List<Dictionary<string, object>>();
                foreach (object item in list)
                {
                    Dictionary<string, object> map = item as Dictionary<string, object>;
                    if (map != null) tracks.Add(map);
                }
                return tracks;
            }
            catch (Exception ex)
            {
                Log.Write("selftest: bad tracks file " + path + ": " + ex.Message);
                return null;
            }
        }
    }
}

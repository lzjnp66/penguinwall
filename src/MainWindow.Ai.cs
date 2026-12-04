using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>AI 写歌词动画、模型列表与连接测试、手动选渲染器。</summary>
    internal sealed partial class MainWindow
    {
        // ---------------------------------------------------------------- lyric renderer

        private static string LyricFolder()
        {
            return CoreSidecar.LyricFolder;
        }

        private Dictionary<string, object> LyricPayload()
        {
            string layer = _engine.Config.Get("lyric_layer", "") ?? "";
            string resolved = Lyrics.Resolve(layer);
            Dictionary<string, object> lyric = new Dictionary<string, object>();
            lyric["layer"] = layer;
            lyric["path"] = resolved;
            lyric["name"] = string.IsNullOrEmpty(resolved) ? null : Path.GetFileName(resolved);
            lyric["custom"] = layer.Length > 0;
            lyric["exists"] = layer.Length == 0 || (resolved != null && File.Exists(resolved));
            lyric["commandLine"] = _options.LyricLayer;   // --lyric-layer 压过 ini
            lyric["builtIn"] = Lyrics.BuiltInPath();
            lyric["template"] = File.Exists(Lyrics.TemplatePath());
            lyric["folder"] = LyricFolder();
            lyric["ai"] = LlmPayload();
            lyric["matchedBy"] = _libraryMatchedBy;
            lyric["currentId"] = _libraryCurrentId;
            Dictionary<string, object> libraryPayload = _library == null
                ? null : _library.PayloadForPanel(_now, _libraryMatchedBy, _libraryCurrentId);
            // M20：行上附缩略图状态（ok/failed/pending + 失败原因）。图片本体走单独的
            // lyricThumb 消息（data URI 很大，不塞进每次 SendState 的整包状态里）。
            if (libraryPayload != null && _preview != null)
            {
                System.Collections.IList rows = libraryPayload["entries"] as System.Collections.IList;
                if (rows != null)
                {
                    foreach (object item in rows)
                    {
                        Dictionary<string, object> row = item as Dictionary<string, object>;
                        if (row == null) continue;
                        string id = Convert.ToString(row["id"], CultureInfo.InvariantCulture);
                        Dictionary<string, object> state = _preview.StateOf(id);
                        row["thumbState"] = state["state"];
                        row["thumbError"] = state["error"];
                        row["thumbSha256"] = state["sha256"];
                    }
                }
            }
            lyric["library"] = libraryPayload;
            lyric["autoStyle"] = _autoStyle;   // M23：判断依据（tier/强度/BPM/能量/亮度/为什么），null=没决定
            return lyric;
        }

        // ---------------------------------------------------------------- AI 写动画

        /// <summary>
        /// 面板要的整块 AI 配置：服务商列表 + 当前选中那一份 + 两行状态。密钥只有「有没有」
        /// 和末四位，永远不回明码：页面是一个 file:// 的网页，没有理由让它拿着 key。
        /// </summary>
        private Dictionary<string, object> LlmPayload()
        {
            Dictionary<string, object> ai = _llm.PayloadForPanel();
            ai["hint"] = _engine.Config.Get("llm_hint", "");
            ai["busy"] = _llmBusy;
            ai["status"] = _llmStatus;
            ai["note"] = _llmNote;
            ai["lastFile"] = _engine.Config.Get("llm_last", "");
            ai["modelEpoch"] = _llmModelEpoch;
            ai["folder"] = LyricFolder();
            ai["compactRef"] = _engine.Config.GetBool("llm_compact_ref", true);
            ai["keepVersions"] = _engine.Config.GetBool("lyric_keep_versions", true);
            ai["moodTemplateEnabled"] = _engine.Config.GetBool("llm_mood_template_enabled", true);
            ai["lastUsage"] = _llmLastUsage;
            ai["estimate"] = BuildLlmEstimate(_llm.Current);
            return ai;
        }

        /// <summary>
        /// 那几格先落盘（空值表示"不改"）。命令可以只带一格（llmModel / llmBase / llmKey /
        /// llmHint / llmProvider / llmMoodModel），也可以像老版本那样一次带全（llmConfig / lyricAi）。
        /// </summary>
        private void SaveLlmConfig(Dictionary<string, object> message, bool generate)
        {
            string provider = (Str(message, "provider") ?? "").Trim();
            if (provider.Length > 0) _llm.Use(provider);

            string id = _llm.Active;
            string baseUrl = (Str(message, "base") ?? "").Trim();
            string model = (Str(message, "model") ?? "").Trim();
            string key = (Str(message, "key") ?? "").Trim();
            string hint = (Str(message, "hint") ?? "").Trim();

            if (baseUrl.Length > 0) _llm.SetBase(id, baseUrl);
            if (model.Length > 0) _llm.SetModel(id, model);
            if (message.ContainsKey("moodModel")) _llm.SetMoodModel(id, (Str(message, "moodModel") ?? "").Trim());
            // m33：密钥库写失败要当面说清（此前 Save 吞失败，面板照样显示「已保存」）。
            if (key.Length > 0 && !_llm.SetKey(id, key))
            {
                _llmNote = "密钥没保存上：data\\llm-keys.dat 写不进去（磁盘满 / 文件被占用 / 权限，原因见日志）。"
                    + "这次输入没有被记住，修好后再存一次";
                Toast(_llmNote, "warn");
            }
            // 音乐页那个按钮只发 {cmd:"lyricAi"}：没有 hint 键就保留 ini 里原来那句。
            if (message.ContainsKey("hint"))
            {
                _engine.Config.Set("llm_hint", hint);
                _engine.Config.Save();
            }

            SendSettingsPatch();
            if (generate) GenerateLyricAnimation(Str(message, "songName"), Str(message, "songSinger"));
        }

        /// <summary>
        /// 「AI 写一版」：把**正在放的这首歌**的歌词交给边车，让模型照它写一份动画（M13/M19）。
        /// 身份用 `_now`（有 source:id），生成出来的文件才绑得上这首歌；没在放就只带歌名。
        /// </summary>
        private void GenerateLyricAnimation(string songName, string songSinger)
        {
            Dictionary<string, object> track = _now;
            if (track == null)
            {
                track = new Dictionary<string, object>();
                track["name"] = songName;
                track["singer"] = songSinger;
            }
            StartGeneration(track, _engine.LyricDoc);
        }

        /// <summary>
        /// 为**某一首歌**生成（M19）：`track` 决定文件名（歌名）、绑定（source:id）与"生成完要不要立刻换上"；
        /// `doc` 是那首歌的歌词文档（正在放的那首用内存里的，别的歌先问边车取词）。
        /// </summary>
        private void StartGeneration(Dictionary<string, object> track, Dictionary<string, object> doc)
        {
            if (_llmBusy)
            {
                Toast("上一版还在写，等它回来", "info");
                return;
            }

            // 哪个接口、哪个模型、哪个密钥全看现在选中的那份档案（M16），不再读 ini。
            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            string baseUrl = profile.Base ?? "";
            string model = profile.Model ?? "";
            bool keyRequired = _llm.KeyRequired(profile.Id);
            if (baseUrl.Length == 0)
            {
                Toast(profile.Id == "magpie"
                    ? "还没填 Magpie 的地址，长这样：http://127.0.0.1:3425/v1（示例，以你网关实际端口为准；设置 → 歌词 → AI 写动画 → 接口）"
                    : "还没填接口地址：设置 → 歌词 → AI 写动画 → 接口", "warn");
                return;
            }
            if (model.Length == 0)
            {
                Toast("还没填模型名：设置 → 歌词 → AI 写动画 → 模型", "warn");
                return;
            }
            if (key.Length == 0 && keyRequired)
            {
                Toast("先填密钥（DPAPI 加密存在 data\\llm-keys.dat，不进日志，也不回页面）", "warn");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型调用是边车发出去的", "warn");
                return;
            }

            int lines = LineCount(doc);
            if (lines == 0)
            {
                Toast("还没有歌词：先在音乐页放一首歌，再来让它写动画", "warn");
                return;
            }

            // 参考脚本：现在生效的那份（模型可以照着改）；没有自己的就用带注释的模板。
            string layer = _engine.Config.Get("lyric_layer", "") ?? "";
            string referencePath = Lyrics.Resolve(layer);
            if (string.IsNullOrEmpty(referencePath) || !File.Exists(referencePath))
                referencePath = File.Exists(Lyrics.TemplatePath()) ? Lyrics.TemplatePath() : Lyrics.BuiltInPath();

            string reference = "";
            try { reference = File.ReadAllText(referencePath); }
            catch (Exception ex) { Log.Write("llm: cannot read " + referencePath + ": " + ex.Message); }
            if (reference.Length == 0)
            {
                Toast("读不到参考渲染器：" + referencePath, "warn");
                return;
            }

            // 模型要知道写给谁：歌名歌手从 track 来（正在放的、或者库里那一条绑定的那首）。
            string songName = track == null ? null : Str(track, "name");
            string songSinger = track == null ? null : Str(track, "singer");
            Dictionary<string, object> song = new Dictionary<string, object>();
            song["name"] = songName;
            song["singer"] = songSinger;

            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = baseUrl;
            if (key.Length > 0) request["key"] = key;   // 本地接口没有密钥：不发 Authorization
            request["keyRequired"] = keyRequired;
            request["model"] = model;
            // 聚合中转（Magpie）背后的上游很多：整份模型列表交给边车，某个模型这会儿不可用时
            // 它换下一个再试一次（M16.5，ini 里 llm_magpie_retry=0 可关）。
            request["models"] = _llm.ModelChoices(profile.Id).ToArray();
            request["retry"] = _engine.Config.GetInt("llm_magpie_retry", 1) != 0;
            request["provider"] = profile.Id;
            request["hint"] = _engine.Config.Get("llm_hint", "");
            request["song"] = song;
            request["lyrics"] = doc;
            request["reference"] = reference;
            request["referenceName"] = Path.GetFileName(referencePath);
            request["compactRef"] = _engine.Config.GetBool("llm_compact_ref", true);
            request["referenceIsBuiltin"] = IsBuiltinReferencePath(referencePath);
            // M29 收尾第三步（HANDOFF §4.5 第 13 条）：默认 8000→16000，与 core/llm.mjs
            // 同步——带画像 Pass 2 的完整脚本 ~22k chars 撞 8000 正文 token 上限被截断
            // （定性证据 pass2 diag）。内核每次都显式发 maxTokens，只改边车默认不生效。
            // M29 收尾第四步（HANDOFF §4.5 第 17 条）：16000→32000，与 core/llm.mjs 同步。
            // flash 上游把 max_tokens 记在 reasoning+正文合计上，16000 被思考吃光返回
            // HTTP 502 空回复；32000 档实测 68.5s 产出 8423 chars 完整合格脚本。
            request["maxTokens"] = _engine.Config.GetInt("llm_tokens", 32000);
            request["temperature"] = _engine.Config.GetInt("llm_temperature100", 80) / 100.0;
            // M31 定档：默认 180→300 秒。qwen3.8-flash 实测单次 174.6s（reasoning 9710 tokens，
            // 2026-11-19），180 贴线；300 约 1.7 倍余量。边车钳制 5..600 秒（core/llm.mjs 同步）。
            // M29 收尾第三步起内核等待 = 这个值 × 最坏尝试数 + 60 秒宽限（Core.cs LlmPost，
            // 质量重试/换模型重试都要有窗口跑完），不会先于边车挂断。
            request["timeoutMs"] = _engine.Config.GetInt("llm_timeout", 300) * 1000;
            // M24: 提示词外置——频率给真值（边车渲染 {{clockHz}}，还掉「每 25 Hz」硬编码债务），
            // trackKey 让边车从 M22 分析缓存取音频摘要（没就绪就不编数字）；
            // ini llm_prompt=animation-v1 是回滚开关，回到内置旧提示词。
            request["clockHz"] = _engine.ClockHz;
            request["trackKey"] = SongKey.TrackKey(track);
            request["prompt"] = _engine.Config.Get("llm_prompt", "");

            // M29 C1 · Pass 1 情绪画像：ini llm_mood_pass=0 回单段（M24 行为，只发一次请求）。
            // 开着时：这首歌已有画像（绑定/歌名档条目）就默认复用——「重新分析情绪」按钮才重跑
            // Pass 1（v1 §6.6 缓存语义）；没有画像先问边车要 Pass 1（坏 JSON 在那边退启发式，
            // 不重试烧 token），拿到再发 Pass 2。Pass 2 带画像写渲染器（C2）：BeginAnimation
            // 把 _pendingMood 随请求交给边车注入 user message，画像同时随条目落库。
            _pendingMood = null;
            _pendingMoodAt = 0;
            bool moodPass = _engine.Config.GetBool("llm_mood_pass", true);
            if (moodPass && _library != null && _library.Enabled)
            {
                LyricEntry cached = FindSongEntry(track);
                if (cached != null && cached.Mood != null)
                {
                    _pendingMood = cached.Mood;
                    _pendingMoodAt = cached.MoodAt;
                    Log.Write("mood: reuse cached profile for \"" + cached.SongTitle
                              + "\" (label=" + MoodLabelOf(cached.Mood) + ")");
                    BeginAnimation(request, track, model, profile.Id, lines, referencePath);
                    return;
                }
                string moodModel = ResolveMoodModel(profile, model);
                int moodMaxTokens = _engine.Config.GetInt("llm_mood_tokens", 0);
                Dictionary<string, object> moodRequest = new Dictionary<string, object>();
                moodRequest["base"] = baseUrl;
                if (key.Length > 0) moodRequest["key"] = key;   // 本地接口没有密钥：不发 Authorization
                moodRequest["keyRequired"] = keyRequired;
                moodRequest["model"] = moodModel;
                if (moodMaxTokens > 0) moodRequest["maxTokens"] = moodMaxTokens;
                moodRequest["song"] = song;
                moodRequest["lyrics"] = doc;
                moodRequest["trackKey"] = SongKey.TrackKey(track);
                moodRequest["timeoutMs"] = request["timeoutMs"];
                _llmBusy = true;
                _llmStatus = "正在分析情绪…（Pass 1，" + moodModel + "）";
                Log.Write("mood: pass1 asking " + moodModel + " (no cached profile for this song)");
                SendSettingsPatch();
                _engine.Core.GenerateMood(moodRequest, delegate(Dictionary<string, object> result, string error)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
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
                        if (mood != null)
                        {
                            _pendingMood = mood;
                            _pendingMoodAt = NowMs();
                            Log.Write("mood: pass1 done source=" + (Str(result, "source") ?? "?")
                                      + " label=" + MoodLabelOf(mood));
                        }
                        else
                        {
                            Log.Write("mood: pass1 no usable profile (" + (error ?? "bad shape")
                                      + "), generating without one");
                        }
                        BeginAnimation(request, track, model, profile.Id, lines, referencePath);
                    }));
                });
                return;
            }
            BeginAnimation(request, track, model, profile.Id, lines, referencePath);
        }

        /// <summary>把拼好的生成请求发出去（M29 起 Pass 1 之后也走这儿；单段时就是原来的尾段）。</summary>
        private void BeginAnimation(Dictionary<string, object> request, Dictionary<string, object> track,
            string model, string profileId, int lines, string referencePath)
        {
            // M29 C2 · Pass 2 带画像：确认过的画像（Pass 1 新分析 / 缓存复用 / 手改）随请求
            // 原样交给边车，注入 user message 的「已确认的情绪设定」段（palette/sections/
            // motifs/label 四样 + 首行 // MOOD: 要求，v1 §6.6 第 3 步）。null = 单段或这次
            // 没有画像——不注入，M24 行为原样。
            if (_pendingMood != null)
            {
                request["mood"] = _pendingMood;
                Log.Write("mood: pass2 with profile (label=" + MoodLabelOf(_pendingMood) + ")");
            }
            _generatingTrack = track;
            _llmBusy = true;
            _llmStatus = "正在生成…（" + model + "，一般 20–90 秒）";
            Log.Write("llm: provider " + profileId + " keyRequired=" + _llm.KeyRequired(profileId)
                      + " key=" + ((_llm.Key(profileId) ?? "").Length > 0 ? "stored" : "none"));
            Log.Write("llm: asking " + model + " at " + (_llm.Current.Base ?? "") + " ref=" + Path.GetFileName(referencePath)
                      + " lyrics=" + lines + " lines clockHz=" + _engine.ClockHz);
            SendSettingsPatch();
            Toast("已发给 " + model + "，写回来会自动保存并换上", "info");

            _engine.Core.GenerateAnimation(request, delegate(Dictionary<string, object> result, string error)
            {
                // The sidecar answers on a pool thread; the panel lives on the UI thread.
                Dispatcher.BeginInvoke(new Action(delegate { OnAnimationResult(result, error, model, profileId); }));
            });
        }

        /// <summary>
        /// M29：这首歌的专属条目（绑定优先，其次歌名；**绝不拿默认档**——默认动画的画像属于
        /// 它自己那首歌）。画像缓存按歌走，不碰 Resolve 的 D11 优先级。
        /// </summary>
        private LyricEntry FindSongEntry(Dictionary<string, object> track)
        {
            if (_library == null || !_library.Enabled || track == null) return null;
            string trackKey = SongKey.TrackKey(track);
            if (trackKey.Length > 0)
            {
                LyricEntry bound = _library.FindByTrackKey(trackKey);
                if (bound != null && _library.Exists(bound)) return bound;
            }
            string titleKey = SongKey.TitleKey(Str(track, "name"));
            return titleKey.Length > 0 ? _library.FindByTitleKey(titleKey) : null;
        }

        private static string MoodLabelOf(Dictionary<string, object> mood)
        {
            if (mood == null) return "?";
            object label;
            return mood.TryGetValue("label", out label) && label != null
                ? Convert.ToString(label, CultureInfo.InvariantCulture) : "?";
        }

        private static long NowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }


        /// <summary>两首歌是不是同一首：先比 source:id，没有 id 的（本地/未命名）再看归一化歌名。</summary>
        private static bool IsSameSong(Dictionary<string, object> a, Dictionary<string, object> b)
        {
            if (a == null || b == null) return false;
            string ka = SongKey.TrackKey(a);
            string kb = SongKey.TrackKey(b);
            if (ka.Length > 0 && kb.Length > 0) return string.Equals(ka, kb, StringComparison.OrdinalIgnoreCase);
            string ta = SongKey.TitleKey(Str(a, "name"));
            string tb = SongKey.TitleKey(Str(b, "name"));
            return ta.Length > 0 && string.Equals(ta, tb, StringComparison.Ordinal);
        }

        /// <summary>边车回来了：成功就存文件、换渲染器、把状态推回页面；失败就只留一行原因。</summary>
        private void OnAnimationResult(Dictionary<string, object> result, string error, string model,
            string profileId)
        {
            _llmBusy = false;
            Dictionary<string, object> track = _generatingTrack;
            _generatingTrack = null;
            // M29 C1：Pass 1 画像（或复用的缓存）在这儿随条目落定；失败/单段时是 null。
            Dictionary<string, object> mood = _pendingMood;
            long moodAt = _pendingMoodAt;
            _pendingMood = null;
            _pendingMoodAt = 0;

            if (error != null)
            {
                _llmStatus = "没成功：" + error;
                Log.Write("llm: failed: " + error);
                Toast(_llmStatus, "warn");
                SendSettingsPatch();
                return;
            }

            string script = Str(result, "script");
            if (string.IsNullOrEmpty(script))
            {
                _llmStatus = "没成功：边车没有给出脚本";
                Log.Write("llm: empty script");
                Toast(_llmStatus, "warn");
                SendSettingsPatch();
                return;
            }

            // 边车换过模型（M16.5）：这次用的是另一个名字，档案跟着改，下次直接用它。
            bool retried = false;
            object retriedRaw;
            if (result != null && result.TryGetValue("retried", out retriedRaw) && retriedRaw is bool)
                retried = (bool)retriedRaw;
            string usedModel = Str(result, "usedModel");
            if (retried && !string.IsNullOrEmpty(usedModel)
                && !string.Equals(usedModel, model, StringComparison.Ordinal))
            {
                _llm.SetModel(profileId, usedModel);
                _llmModelEpoch++;
                Log.Write("llm: model now " + usedModel + " (was " + model + ", after retry)");
                model = usedModel;
            }

            List<string> warnings = BuildWarnings(result);
            int ms = Int(result, "ms");
            object usageRaw;
            if (result != null && result.TryGetValue("usage", out usageRaw) && usageRaw is Dictionary<string, object>)
                _llmLastUsage = usageRaw as Dictionary<string, object>;
            else
                _llmLastUsage = null;

            // 这首歌是谁（M19）：文件名、绑定、要不要立刻换上，全看它。
            string songTitle = track == null ? "" : (Str(track, "name") ?? "");
            string songKey = SongKey.TrackKey(track);
            bool live = IsSameSong(track, _now);

            string folder = LyricFolder();
            string file = null;
            LyricEntry entry = null;
            bool libraryOn = _library != null && _library.Enabled;

            if (libraryOn)
            {
                // 同内容不写第二份（M19）：库里已经有一模一样的正文，就把它绑到这首歌上。
                LyricEntry same = _library.FindByScriptHash(LyricLibrary.Sha256OfText(script));
                if (same != null)
                {
                    file = _library.PathOf(same);
                    entry = same;
                    // 同一份脚本两首歌用（M19）：把这首歌也绑上去，下次放它就直接命中。
                    if (songKey.Length > 0) _library.Bind(same.Id, songKey);
                    Log.Write("library: same content, reusing " + same.File
                              + (songKey.Length > 0 ? " (bound " + songKey + ")" : ""));
                }
            }
            if (file == null)
            {
                if (libraryOn)
                {
                    // 文件名就是歌名（`lyric\海阔天空.js`，同名 (2)(3)）；§13.10 默认保留历史版本（lyric_keep_versions=1）。
                    // M24: 提示词版本跟着边车实际用的走（外置 animation-v3 / 归档 animation-v2 / 内置 animation-v1 / mood-template-v1），
                    // 库条目 prompt= 字段存它，方便以后比较同一首歌不同提示词的产出。
                    bool keepVersions = _engine.Config.GetBool("lyric_keep_versions", true);
                    entry = _library.GenerateFile(songTitle, track, script,
                        _engine.Config.Get("llm_hint", ""), _llm.Current.Base ?? "", model,
                        Str(result, "promptVersion") ?? "animation-v1", keepVersions);
                    if (entry == null)
                    {
                        _llmStatus = "没成功：写不进 " + folder;
                        Log.Write("llm: cannot write the generated script into " + folder);
                        Toast(_llmStatus, "warn");
                        SendSettingsPatch();
                        return;
                    }
                    file = _library.PathOf(entry);
                }
                else
                {
                    // 库关着（lyric_library=0）：回到老行为，时间戳文件名，谁也别管。
                    file = Path.Combine(folder, "ai-lyric-"
                        + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".js");
                    try
                    {
                        Directory.CreateDirectory(folder);
                        File.WriteAllText(file, script, new System.Text.UTF8Encoding(false));
                    }
                    catch (Exception ex)
                    {
                        _llmStatus = "写不了 " + file + "：" + ex.Message;
                        Log.Write("llm: cannot write " + file + ": " + ex.Message);
                        Toast(_llmStatus, "warn");
                        SendSettingsPatch();
                        return;
                    }
                }
                if (entry != null)
                {
                    Log.Write("library: generated " + entry.File + " for \"" + entry.SongTitle + "\""
                              + (songKey.Length > 0 ? " (bound " + songKey + ")" : " (not bound: nothing is playing)"));
                }
            }

            // M29 C1：画像进库条目（可显示、可手改、可重新分析）。只是元数据：不改匹配、
            // 不改去重、不碰 D11 优先级；库关着（entry=null）时画像丢弃，老行为不变。
            if (entry != null && mood != null)
            {
                entry.Mood = mood;
                entry.MoodAt = moodAt;
                _library.Save();
                Log.Write("mood: profile attached to " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
            }

            long bytes = new FileInfo(file).Length;
            _engine.Config.Set("llm_last", file);
            _engine.Config.Save();

            string size = (bytes / 1024.0).ToString("F1", CultureInfo.InvariantCulture)
                          + " KB，" + (ms / 1000.0).ToString("F1", CultureInfo.InvariantCulture) + " s";
            if (live)
            {
                if (entry != null)
                {
                    _libraryCurrentId = entry.Id;
                    _libraryMatchedBy = songKey.Length > 0 ? "bound" : "default";
                }
                SyncTaskbarMoodColor();
                _engine.SetLyricLayer(file);   // 写 ini lyric_layer= + 立刻重建表面，页面马上换脚本
                _llmStatus = (retried ? "换了 " + model + " 重试成功；" : "") + "已换上 "
                             + Path.GetFileName(file) + "（" + size + "）";
                Log.Write("llm: applied " + file + " (" + script.Length + " chars, " + bytes + " bytes, "
                          + ms + "ms, model=" + model + ")");
            }
            else
            {
                // 正在放的还是别的歌（M19）：只入库，不打断桌面上的动画。
                _llmStatus = "已存进动画库：" + Path.GetFileName(file)
                             + (songTitle.Length > 0 ? "（放到《" + songTitle + "》时自动用上）" : "");
                Log.Write("llm: stored " + file + " (" + script.Length + " chars, " + bytes + " bytes, "
                          + ms + "ms, model=" + model + ", not playing)");
            }
            if (warnings.Count > 0) Log.Write("llm: warnings " + string.Join("; ", warnings.ToArray()));

            Toast(warnings.Count > 0 ? _llmStatus + "；" + warnings[0] : _llmStatus,
                warnings.Count > 0 ? "warn" : "info");
            if (!string.IsNullOrEmpty(_options.LyricLayer))
                Toast("注意：这次是命令行 --lyric-layer 指定的渲染器，面板换上的要下次启动才生效", "warn");
            if (_preview != null) _preview.Ensure();   // M20：新生成/重写的脚本要重拍缩略图
            SendSettingsPatch();
        }

        // ---------------------------------------------------------------- 模型列表 / 测试连接

        /// <summary>问边车这个接口有哪些模型（GET /models），回来换掉面板里的模型下拉。</summary>
        private void RefreshLlmModels()
        {
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型列表是边车去问的", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            if (string.IsNullOrEmpty(profile.Base))
            {
                Toast("先填接口地址，再刷新模型列表", "warn");
                return;
            }
            _llmNote = "正在问 " + profile.Base + " 有哪些模型…";
            SendSettingsPatch();
            string id = profile.Id;
            _engine.Core.PostJson("/v1/llm/models", LlmRequest(profile, null), 40000,
                delegate(Dictionary<string, object> result, string error)
                {
                    // 边车回在池线程上；面板在 UI 线程上。
                    Dispatcher.BeginInvoke(new Action(delegate { OnLlmModels(id, result, error); }));
                });
        }

        private void OnLlmModels(string id, Dictionary<string, object> result, string error)
        {
            if (error != null)
            {
                _llmNote = "没拿到模型列表：" + error;
                Log.Write("llm: models failed: " + error);
                Toast(_llmNote, "warn");
                SendSettingsPatch();
                return;
            }
            List<string> models = StringList(result, "models");
            string warning = Str(result, "warning");
            if (models.Count == 0)
            {
                _llmNote = string.IsNullOrEmpty(warning) ? "接口没有给模型列表，模型名可以手填" : warning;
                Log.Write("llm: no model list for " + id + ": " + _llmNote);
                Toast(_llmNote, "warn");
                SendSettingsPatch();
                return;
            }
            _llm.SetModels(id, models);
            if (string.IsNullOrEmpty(_llm.Profile(id).Model)) _llm.SetModel(id, models[0]);
            _llmNote = "拿到 " + models.Count + " 个模型"
                       + (string.IsNullOrEmpty(warning) ? "" : "（" + warning + "）");
            Log.Write("llm: " + models.Count + " model(s) for " + id
                      + " (" + string.Join(", ", models.GetRange(0, Math.Min(5, models.Count)).ToArray()) + ")");
            Toast(_llmNote, "info");
            SendSettingsPatch();
        }

        /// <summary>测试连接：先 /models 看通不通，再发一次 max_tokens:1 的小请求验证模型名。</summary>
        private void TestLlmConnection()
        {
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：这个测试是边车去问的", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            if (string.IsNullOrEmpty(profile.Base) || string.IsNullOrEmpty(profile.Model))
            {
                Toast("先填接口地址和模型名，再测试连接", "warn");
                return;
            }
            if (_llm.KeyRequired(profile.Id) && string.IsNullOrEmpty(_llm.Key(profile.Id)))
            {
                Toast("这个服务商要密钥：先填一次，再测试连接", "warn");
                return;
            }
            _llmNote = "正在测试 " + profile.Model + "…";
            SendSettingsPatch();
            _engine.Core.PostJson("/v1/llm/test", LlmRequest(profile, profile.Model), 60000,
                delegate(Dictionary<string, object> result, string error)
                {
                    Dispatcher.BeginInvoke(new Action(delegate { OnLlmTest(result, error); }));
                });
        }

        private void OnLlmTest(Dictionary<string, object> result, string error)
        {
            if (error != null)
            {
                _llmNote = "不可用：" + error;
                Log.Write("llm: test failed: " + error);
                Toast(_llmNote, "warn");
                SendSettingsPatch();
                return;
            }
            int ms = Int(result, "ms");
            string model = Str(result, "model") ?? "";
            string warning = Str(result, "warning");
            object verifiedRaw;
            bool verified = !(result != null && result.TryGetValue("verified", out verifiedRaw)
                              && verifiedRaw is bool && !(bool)verifiedRaw);
            _llmNote = verified
                ? "可用（" + ms + " ms）：" + model
                : (string.IsNullOrEmpty(warning) ? "接口可达，模型名未验证" : warning);
            Log.Write("llm: test " + model + " " + (verified ? "ok" : "unverified") + " in " + ms + "ms");
            Toast(_llmNote, verified ? "info" : "warn");
            SendSettingsPatch();
        }

        /// <summary>发给边车的那点东西：base + keyRequired，有 key 才带 key（本地接口没有）。</summary>
        private Dictionary<string, object> LlmRequest(LlmProfile profile, string model)
        {
            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = profile.Base ?? "";
            request["keyRequired"] = _llm.KeyRequired(profile.Id);
            string key = _llm.Key(profile.Id);
            if (!string.IsNullOrEmpty(key)) request["key"] = key;
            if (!string.IsNullOrEmpty(model)) request["model"] = model;
            return request;
        }

        private static List<string> StringList(Dictionary<string, object> data, string key)
        {
            List<string> list = new List<string>();
            object raw;
            if (data == null || !data.TryGetValue(key, out raw) || raw == null) return list;
            if (raw is string) { list.Add((string)raw); return list; }
            System.Collections.IEnumerable sequence = raw as System.Collections.IEnumerable;
            if (sequence == null) return list;
            foreach (object entry in sequence)
            {
                string text = Convert.ToString(entry, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(text)) list.Add(text);
            }
            return list;
        }

        private static int LineCount(Dictionary<string, object> doc)
        {
            object raw;
            if (doc == null || !doc.TryGetValue("lines", out raw) || raw == null) return 0;
            System.Collections.IList list = raw as System.Collections.IList;
            return list == null ? 0 : list.Count;
        }

        private static List<string> BuildWarnings(Dictionary<string, object> result)
        {
            List<string> warnings = new List<string>();
            object raw;
            if (result == null || !result.TryGetValue("warnings", out raw) || raw == null) return warnings;
            if (raw is string) { warnings.Add((string)raw); return warnings; }
            System.Collections.IEnumerable sequence = raw as System.Collections.IEnumerable;
            if (sequence == null) return warnings;
            foreach (object entry in sequence)
            {
                string text = Convert.ToString(entry, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(text)) warnings.Add(text);
            }
            return warnings;
        }

        /// <summary>Chooses the renderer file; a given `path` skips the dialog (tests).</summary>
        private void PickLyricLayer(string path)
        {
            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "选一个歌词渲染器";
                    dialog.Filter = "歌词渲染器 (*.js)|*.js|所有文件 (*.*)|*.*";
                    try
                    {
                        string folder = LyricFolder();
                        Directory.CreateDirectory(folder);
                        string current = Lyrics.Resolve(_engine.Config.Get("lyric_layer", ""));
                        string currentFolder = string.IsNullOrEmpty(current) ? null : Path.GetDirectoryName(current);
                        dialog.InitialDirectory = currentFolder != null && Directory.Exists(currentFolder)
                            ? currentFolder : folder;
                    }
                    catch (Exception) { }
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }

            if (!File.Exists(picked))
            {
                Toast("这个文件不在了：" + picked, "warn");
                return;
            }
            UseDefaultRenderer(picked, "import");
            Toast("默认动画：" + Path.GetFileName(picked) + "（没有专属动画的歌都用它）", "info");
            SendSettingsPatch();
        }

        /// <summary>
        /// 用模板做一份: copies the commented template into a folder of the user's own, makes it the
        /// renderer and opens it - so "自定义" starts from something that already works.
        /// </summary>
        private void NewLyricLayerFromTemplate()
        {
            string template = Lyrics.TemplatePath();
            if (!File.Exists(template))
            {
                Toast("找不到模板：" + template, "warn");
                return;
            }
            string folder = LyricFolder();
            string file = Path.Combine(folder, "my-lyric-layer.js");
            try
            {
                Directory.CreateDirectory(folder);
                if (!File.Exists(file)) File.Copy(template, file);
            }
            catch (Exception ex)
            {
                Toast("写不了 " + file + "：" + ex.Message, "warn");
                return;
            }
            UseDefaultRenderer(file, "template");
            // Opening an editor is a visible side effect; --no-dialog means "do not surprise me".
            if (!_options.NoDialog) Native.OpenPath(file);
            Toast("已生成 " + Path.GetFileName(file) + " 并设为渲染器，改完保存就生效", "info");
            SendSettingsPatch();
        }
    }
}

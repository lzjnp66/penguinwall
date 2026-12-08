using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>影视播放器栏目（§3.5 V1/V2）与侧边栏 6 栏自定义配置桥接。</summary>
    internal sealed partial class MainWindow
    {
        private VideoSniffer _videoSniffer;

        private static readonly string[] DefaultNavOrder = new string[]
        {
            "library", "music", "video", "reader", "desktop", "ai"
        };

        private void HookVideoCoreEvents()
        {
            if (_engine.Core == null) return;
            _engine.Core.ReadyChanged += delegate
            {
                if (Dispatcher.CheckAccess()) SendCoreInfo();
                else Dispatcher.BeginInvoke(new Action(SendCoreInfo));
            };
        }

        private void NotifyTrayHideForVideo()
        {
            if (!_uiReady || _panelDormant) return;
            bool trayPause = _engine.Config.GetBool("video_tray_pause", true);
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "panelTrayHide";
            msg["videoTrayPause"] = trayPause;
            Send(msg);
        }

        private static string[] NormalizedNavOrder(object raw)
        {
            List<string> items = ParseNavTokens(raw);
            List<string> result = new List<string>();
            for (int i = 0; i < items.Count; i++)
            {
                if (IsValidNavId(items[i]) && !result.Contains(items[i])) result.Add(items[i]);
            }
            for (int i = 0; i < DefaultNavOrder.Length; i++)
            {
                if (!result.Contains(DefaultNavOrder[i])) result.Add(DefaultNavOrder[i]);
            }
            return result.ToArray();
        }

        private static string[] NormalizedNavHidden(object raw)
        {
            List<string> items = ParseNavTokens(raw);
            List<string> result = new List<string>();
            for (int i = 0; i < items.Count; i++)
            {
                if (IsValidNavId(items[i]) && !result.Contains(items[i])) result.Add(items[i]);
            }
            while (result.Count >= DefaultNavOrder.Length)
            {
                result.RemoveAt(result.Count - 1);
            }
            return result.ToArray();
        }

        private static List<string> ParseNavTokens(object raw)
        {
            List<string> tokens = new List<string>();
            if (raw == null) return tokens;
            string s = raw as string;
            if (s != null)
            {
                string[] parts = s.Split(',');
                for (int i = 0; i < parts.Length; i++)
                {
                    string t = parts[i].Trim().ToLowerInvariant();
                    if (t.Length > 0) tokens.Add(t);
                }
                return tokens;
            }
            IEnumerable seq = raw as IEnumerable;
            if (seq != null)
            {
                foreach (object item in seq)
                {
                    if (item == null) continue;
                    string t = Convert.ToString(item, CultureInfo.InvariantCulture).Trim().ToLowerInvariant();
                    if (t.Length > 0) tokens.Add(t);
                }
            }
            return tokens;
        }

        private static bool IsValidNavId(string id)
        {
            for (int i = 0; i < DefaultNavOrder.Length; i++)
            {
                if (DefaultNavOrder[i] == id) return true;
            }
            return false;
        }

        private void ApplyVideoOrNavSetting(string key, Dictionary<string, object> message)
        {
            switch (key)
            {
                case "videoEnabled":
                {
                    bool on = Bool(message, "value");
                    _engine.Config.Set("video_enabled", on);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.VideoEnabled = on;
                        RestartCore();
                    }
                    Log.Write("video: video_enabled -> " + (on ? "1" : "0"));
                    Toast(on ? "已开启影视引擎（边车正在重载）" : "已关闭影视引擎（零后台进程与建表开销）", "info");
                    break;
                }
                case "videoAdFilter":
                {
                    bool on = Bool(message, "value");
                    _engine.Config.Set("video_ad_filter", on);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.VideoAdFilter = on;
                        RestartCore();
                    }
                    Log.Write("video: video_ad_filter -> " + (on ? "1" : "0"));
                    break;
                }
                case "videoSniff":
                {
                    bool on = Bool(message, "value");
                    _engine.Config.Set("video_sniff", on);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.VideoSniff = on;
                        RestartCore();
                    }
                    Log.Write("video: video_sniff -> " + (on ? "1" : "0"));
                    SendSettingsPatch();
                    break;
                }
                case "videoPauseMusic":
                    _engine.Config.Set("video_pause_music", Bool(message, "value"));
                    _engine.Config.Save();
                    break;
                case "videoTrayPause":
                    _engine.Config.Set("video_tray_pause", Bool(message, "value"));
                    _engine.Config.Save();
                    break;
                case "videoCastEnabled":
                    _engine.Config.Set("video_cast_enabled", Bool(message, "value"));
                    _engine.Config.Save();
                    break;
                case "videoExternalPlayer":
                {
                    string exePath = (Str(message, "value") ?? "").Trim();
                    _engine.Config.Set("video_external_player", exePath);
                    _engine.Config.Save();
                    Log.Write("video: video_external_player -> " + (exePath.Length > 0 ? Path.GetFileName(exePath) : "(cleared)"));
                    SendSettingsPatch();
                    break;
                }
                case "videoDanmakuApi":
                {
                    string api = (Str(message, "value") ?? "").Trim();
                    if (api.Length > 0)
                    {
                        Uri u;
                        if (!Uri.TryCreate(api, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https"))
                        {
                            Toast("第三方弹幕接口仅支持 http/https 地址", "warn");
                            SendSettingsPatch();
                            break;
                        }
                    }
                    _engine.Config.Set("video_danmaku_api", api);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.VideoDanmakuApi = api;
                        RestartCore();
                    }
                    Log.Write("video: video_danmaku_api -> " + (api.Length > 0 ? "configured" : "(cleared)"));
                    Toast(api.Length > 0 ? "已保存第三方弹幕接口（边车正在重载）" : "已清除第三方弹幕接口（零出网）", "info");
                    SendSettingsPatch();
                    break;
                }
                case "videoAiAssist":
                    _engine.Config.Set("video_ai_assist", Bool(message, "value"));
                    _engine.Config.Save();
                    break;
                case "navOrder":
                {
                    object raw;
                    message.TryGetValue("value", out raw);
                    string[] order = NormalizedNavOrder(raw);
                    _engine.Config.Set("nav_order", string.Join(",", order));
                    _engine.Config.Save();
                    Log.Write("ui: nav_order -> " + string.Join(",", order));
                    break;
                }
                case "navHidden":
                {
                    object raw;
                    message.TryGetValue("value", out raw);
                    string[] hidden = NormalizedNavHidden(raw);
                    _engine.Config.Set("nav_hidden", string.Join(",", hidden));
                    _engine.Config.Save();
                    Log.Write("ui: nav_hidden -> " + string.Join(",", hidden));
                    break;
                }
            }
        }

        private void VideoCommand(Dictionary<string, object> message)
        {
            string action = Str(message, "action") ?? "";
            switch (action)
            {
                case "getCoreInfo":
                    SendCoreInfo();
                    return;

                case "openSourcesFolder":
                    Directory.CreateDirectory(CoreSidecar.VideoSourcesFolder);
                    Native.OpenPath(CoreSidecar.VideoSourcesFolder);
                    return;

                case "importFile":
                    ImportVideoSourceFile(Str(message, "path"));
                    return;

                case "exportFile":
                    ExportVideoSourcesFile(Str(message, "json"));
                    return;

                case "loadSample":
                    LoadExampleVideoSourceTemplate();
                    return;

                case "sniff":
                    VideoSniffCommand(message);
                    return;

                case "cancelSniff":
                    if (_videoSniffer != null) _videoSniffer.CancelCurrent();
                    return;

                case "pickExternalPlayer":
                    PickExternalVideoPlayer();
                    return;

                case "openExternalPlayer":
                    OpenInExternalVideoPlayer(Str(message, "sessionId"));
                    return;

                default:
                    Log.Write("ui: unknown video action '" + action + "'");
                    return;
            }
        }

        private void ImportVideoSourceFile(string explicitPath)
        {
            string picked = (explicitPath ?? "").Trim();
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入企鹅影视源 JSON";
                    dialog.Filter = "影视源 JSON (*.json)|*.json|所有文件 (*.*)|*.*";
                    try
                    {
                        Directory.CreateDirectory(CoreSidecar.VideoSourcesFolder);
                        dialog.InitialDirectory = CoreSidecar.VideoSourcesFolder;
                    }
                    catch (Exception) { }
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }
            if (string.IsNullOrEmpty(picked) || !File.Exists(picked))
            {
                Toast("找不到所选影视源 JSON 文件", "warn");
                return;
            }
            string content;
            try
            {
                content = File.ReadAllText(picked, Encoding.UTF8);
            }
            catch (Exception ex)
            {
                Toast("读取影视源失败：" + ex.Message, "warn");
                return;
            }

            CoreSidecar core = _engine.Core;
            if (core == null || !core.Ready)
            {
                Toast("边车服务尚未就绪", "warn");
                return;
            }
            Dictionary<string, object> req = new Dictionary<string, object>();
            req["content"] = content;
            core.PostJson("/v1/video/sources/import", req, 15000, delegate(Dictionary<string, object> res, string err)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (err != null || res == null)
                    {
                        Toast("导入影视源失败：" + (err ?? "未知错误"), "warn");
                        return;
                    }
                    object cntObj;
                    int cnt = res.TryGetValue("importedCount", out cntObj) && cntObj != null
                        ? Convert.ToInt32(cntObj, CultureInfo.InvariantCulture) : 0;
                    Toast("已导入 " + cnt + " 个影视源", "info");
                    Dictionary<string, object> notify = new Dictionary<string, object>();
                    notify["type"] = "videoSourcesUpdated";
                    notify["sources"] = res.ContainsKey("sources") ? res["sources"] : null;
                    Send(notify);
                }));
            });
        }

        private void ExportVideoSourcesFile(string jsonText)
        {
            if (string.IsNullOrEmpty(jsonText))
            {
                CoreSidecar core = _engine.Core;
                if (core == null || !core.Ready)
                {
                    Toast("边车服务尚未就绪", "warn");
                    return;
                }
                core.GetJson("/v1/video/sources/export", delegate(Dictionary<string, object> res, string err)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (err != null || res == null || !res.ContainsKey("sources"))
                        {
                            Toast("导出影视源失败：" + (err ?? "未知错误"), "warn");
                            return;
                        }
                        SaveExportedVideoJson(_json.Serialize(res["sources"]));
                    }));
                });
                return;
            }
            SaveExportedVideoJson(jsonText);
        }

        private void SaveExportedVideoJson(string jsonText)
        {
            using (WF.SaveFileDialog dialog = new WF.SaveFileDialog())
            {
                dialog.Title = "导出影视源备份";
                dialog.Filter = "JSON 文件 (*.json)|*.json";
                dialog.FileName = "penguin-video-sources.json";
                if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                try
                {
                    File.WriteAllText(dialog.FileName, jsonText ?? "[]", new UTF8Encoding(false));
                    Toast("已导出影视源备份：" + Path.GetFileName(dialog.FileName), "info");
                }
                catch (Exception ex)
                {
                    Toast("保存备份失败：" + ex.Message, "warn");
                }
            }
        }

        private void LoadExampleVideoSourceTemplate()
        {
            string samplePath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "docs", "samples", "example-video-source.json");
            if (!File.Exists(samplePath))
            {
                Toast("找不到示例模板：" + samplePath, "warn");
                return;
            }
            try
            {
                string content = File.ReadAllText(samplePath, Encoding.UTF8);
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "videoSample";
                msg["content"] = content;
                Send(msg);
            }
            catch (Exception ex)
            {
                Toast("读取示例模板失败：" + ex.Message, "warn");
            }
        }

        private void DisposeVideoSniffer()
        {
            if (_videoSniffer != null)
            {
                _videoSniffer.Dispose();
                _videoSniffer = null;
            }
        }

        private async void VideoSniffCommand(Dictionary<string, object> message)
        {
            string reqId = Str(message, "reqId") ?? "";
            if (!_engine.Config.GetBool("video_enabled", true) || !_engine.Config.GetBool("video_sniff", true))
            {
                SendVideoSniffResult(new VideoSniffResult
                {
                    ReqId = reqId,
                    Ok = false,
                    Error = "已关闭网页嗅探（video_sniff=0）"
                });
                return;
            }

            if (_videoSniffer == null) _videoSniffer = new VideoSniffer(Dispatcher);

            VideoSniffRequest req = new VideoSniffRequest();
            req.ReqId = reqId;
            req.SourceId = Str(message, "sourceId") ?? "";
            req.PageUrl = Str(message, "pageUrl") ?? "";
            req.Match = Str(message, "match") ?? "";
            req.TimeoutMs = Int(message, "timeoutMs");
            if (req.TimeoutMs <= 0) req.TimeoutMs = 15000;

            object rawAllowed;
            if (message.TryGetValue("allowedHosts", out rawAllowed) && rawAllowed is IEnumerable && !(rawAllowed is string))
            {
                foreach (object item in (IEnumerable)rawAllowed)
                {
                    if (item == null) continue;
                    string s = Convert.ToString(item, CultureInfo.InvariantCulture).Trim();
                    if (s.Length > 0) req.AllowedHosts.Add(s);
                }
            }

            object rawHeaders;
            if (message.TryGetValue("headers", out rawHeaders) && rawHeaders is IDictionary)
            {
                foreach (DictionaryEntry kv in (IDictionary)rawHeaders)
                {
                    if (kv.Key == null || kv.Value == null) continue;
                    string k = Convert.ToString(kv.Key, CultureInfo.InvariantCulture).Trim();
                    string v = Convert.ToString(kv.Value, CultureInfo.InvariantCulture);
                    if (k.Length > 0) req.Headers[k] = v;
                }
            }

            VideoSniffResult res = await _videoSniffer.SniffAsync(req);
            if (string.IsNullOrEmpty(res.ReqId)) res.ReqId = reqId;
            SendVideoSniffResult(res);
        }

        private void SendVideoSniffResult(VideoSniffResult res)
        {
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "videoSniffResult";
            msg["reqId"] = res.ReqId ?? "";
            msg["ok"] = res.Ok;
            msg["url"] = res.Url ?? "";
            msg["headers"] = res.Headers ?? new Dictionary<string, string>();
            msg["error"] = res.Error ?? "";
            msg["blockedHost"] = res.BlockedHost ?? "";
            Send(msg);
        }

        private void PickExternalVideoPlayer()
        {
            using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
            {
                dialog.Title = "选择外部播放器（如 PotPlayer / MPV）";
                dialog.Filter = "可执行程序 (*.exe)|*.exe";
                string cur = (_engine.Config.Get("video_external_player", "") ?? "").Trim();
                if (!string.IsNullOrEmpty(cur))
                {
                    try
                    {
                        string dir = Path.GetDirectoryName(cur);
                        if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
                            dialog.InitialDirectory = dir;
                    }
                    catch (Exception) { }
                }
                if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                string picked = (dialog.FileName ?? "").Trim();
                if (string.IsNullOrEmpty(picked)) return;
                _engine.Config.Set("video_external_player", picked);
                _engine.Config.Save();
                Log.Write("video: picked external player " + Path.GetFileName(picked));
                Toast("已设置外部播放器：" + Path.GetFileName(picked), "info");
                SendSettingsPatch();
            }
        }

        private void OpenInExternalVideoPlayer(string sessionId)
        {
            string exe = (_engine.Config.Get("video_external_player", "") ?? "").Trim();
            if (string.IsNullOrEmpty(exe) || !File.Exists(exe) ||
                !exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                Toast("外部播放器路径无效，请先在设置页选择 PotPlayer 或 MPV", "warn");
                return;
            }
            string sid = (sessionId ?? "").Trim();
            if (string.IsNullOrEmpty(sid))
            {
                Toast("当前还没有可导出的播放会话", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null || !core.Ready)
            {
                Toast("边车服务尚未就绪", "warn");
                return;
            }
            core.GetJson("/v1/video/external-info?sid=" + Uri.EscapeDataString(sid),
                delegate(Dictionary<string, object> res, string err)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (err != null || res == null)
                        {
                            Toast("获取真实播放地址失败：" + (err ?? "未知错误"), "warn");
                            return;
                        }
                        string streamUrl = Str(res, "url") ?? "";
                        if (string.IsNullOrEmpty(streamUrl))
                        {
                            Toast("未能提取到有效流地址", "warn");
                            return;
                        }
                        Dictionary<string, string> hdrs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        object rawH;
                        if (res.TryGetValue("headers", out rawH) && rawH is IDictionary)
                        {
                            foreach (DictionaryEntry kv in (IDictionary)rawH)
                            {
                                if (kv.Key == null || kv.Value == null) continue;
                                string k = Convert.ToString(kv.Key, CultureInfo.InvariantCulture).Trim();
                                string v = Convert.ToString(kv.Value, CultureInfo.InvariantCulture).Trim();
                                if (k.Length > 0 && v.Length > 0) hdrs[k] = v;
                            }
                        }
                        try
                        {
                            string args = BuildExternalPlayerArgs(exe, streamUrl, hdrs);
                            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
                            psi.UseShellExecute = false;
                            Process.Start(psi);
                            Log.Write("video: launched external player " + Path.GetFileName(exe));
                            Toast("已拉起外部播放器：" + Path.GetFileName(exe), "info");
                        }
                        catch (Exception ex)
                        {
                            Log.Write("video: external player failed " + ex.Message);
                            Toast("拉起外部播放器失败：" + ex.Message, "warn");
                        }
                    }));
                });
        }

        private static string QuoteCmdArg(string value)
        {
            string s = (value ?? "").Replace("\"", "\\\"");
            return "\"" + s + "\"";
        }

        public static string BuildExternalPlayerArgs(string exePath, string streamUrl, IDictionary<string, string> headers)
        {
            string baseName = Path.GetFileName(exePath ?? "").ToLowerInvariant();
            string referer = "";
            string ua = "";
            List<string> extra = new List<string>();
            if (headers != null)
            {
                foreach (KeyValuePair<string, string> kv in headers)
                {
                    if (string.IsNullOrEmpty(kv.Key) || string.IsNullOrEmpty(kv.Value)) continue;
                    string kl = kv.Key.ToLowerInvariant();
                    if (kl == "referer") referer = kv.Value;
                    else if (kl == "user-agent") ua = kv.Value;
                    else extra.Add(kv.Key + ": " + kv.Value);
                }
            }

            List<string> args = new List<string>();
            if (baseName.Contains("mpv"))
            {
                if (!string.IsNullOrEmpty(referer)) args.Add(QuoteCmdArg("--referrer=" + referer));
                if (!string.IsNullOrEmpty(ua)) args.Add(QuoteCmdArg("--user-agent=" + ua));
                if (extra.Count > 0) args.Add(QuoteCmdArg("--http-header-fields=" + string.Join(",", extra.ToArray())));
                args.Add(QuoteCmdArg(streamUrl));
                return string.Join(" ", args.ToArray());
            }

            if (baseName.Contains("potplayer"))
            {
                List<string> lines = new List<string>();
                if (!string.IsNullOrEmpty(referer)) lines.Add("Referer: " + referer);
                if (!string.IsNullOrEmpty(ua)) lines.Add("User-Agent: " + ua);
                for (int i = 0; i < extra.Count; i++) lines.Add(extra[i]);
                args.Add(QuoteCmdArg(streamUrl));
                if (lines.Count > 0) args.Add(QuoteCmdArg("/headers=" + string.Join("\\r\\n", lines.ToArray())));
                return string.Join(" ", args.ToArray());
            }

            return QuoteCmdArg(streamUrl);
        }
    }
}

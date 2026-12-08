using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>影视播放器栏目（§3.5 V1）与侧边栏 6 栏自定义配置桥接。</summary>
    internal sealed partial class MainWindow
    {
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
                    _engine.Config.Set("video_sniff", Bool(message, "value"));
                    _engine.Config.Save();
                    break;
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
                    _engine.Config.Set("video_external_player", (Str(message, "value") ?? "").Trim());
                    _engine.Config.Save();
                    break;
                case "videoDanmakuApi":
                    _engine.Config.Set("video_danmaku_api", (Str(message, "value") ?? "").Trim());
                    _engine.Config.Save();
                    break;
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
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>阅读栏目（§3.6 R1）内核命令、本地书路径选择与书源导入/导出桥接。</summary>
    internal sealed partial class MainWindow
    {
        private void ApplyReaderSetting(string key, Dictionary<string, object> message)
        {
            switch (key)
            {
                case "readerEnabled":
                {
                    bool on = Bool(message, "value");
                    _engine.Config.Set("reader_enabled", on);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.ReaderEnabled = on;
                        RestartCore();
                    }
                    Log.Write("reader: reader_enabled -> " + (on ? "1" : "0"));
                    Toast(on ? "已开启阅读引擎（边车正在重载）" : "已关闭阅读引擎（零后台进程与建表开销）", "info");
                    break;
                }
                case "readerCacheChapters":
                {
                    int val = ClampReaderCacheChapters(Int(message, "value"));
                    _engine.Config.Set("reader_cache_chapters", val);
                    _engine.Config.Save();
                    if (_engine.Core != null)
                    {
                        _engine.Core.ReaderCacheChapters = val;
                        RestartCore();
                    }
                    Log.Write("reader: reader_cache_chapters -> " + val.ToString(CultureInfo.InvariantCulture));
                    Toast("自动预缓存章节数已设为 " + val.ToString(CultureInfo.InvariantCulture) + " 章（边车正在重载）", "info");
                    break;
                }
            }
        }

        private static int ClampReaderCacheChapters(int val)
        {
            if (val < 0) return 0;
            if (val > 20) return 20;
            return val;
        }

        private void ReaderCommand(Dictionary<string, object> message)
        {
            string action = Str(message, "action") ?? "";
            switch (action)
            {
                case "getCoreInfo":
                    SendCoreInfo();
                    return;

                case "openSourcesFolder":
                    Directory.CreateDirectory(CoreSidecar.BookSourcesFolder);
                    Native.OpenPath(CoreSidecar.BookSourcesFolder);
                    return;

                case "pickLocalBook":
                    PickLocalBooks();
                    return;

                case "importSourceFile":
                    PickReaderSourceFile(Str(message, "path"));
                    return;

                case "exportSourceFile":
                    ExportReaderSourcesFile(Str(message, "json"));
                    return;

                case "importReplaceFile":
                    ImportReaderReplaceFile(Str(message, "path"));
                    return;

                case "loadSample":
                    LoadExampleBookSourceTemplate();
                    return;

                default:
                    Log.Write("ui: unknown reader action '" + action + "'");
                    return;
            }
        }

        private void PickLocalBooks()
        {
            using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
            {
                dialog.Title = "导入本地电子书（仅保存路径引用，不复制原文件）";
                dialog.Filter = "电子书文件 (*.txt;*.epub;*.md;*.markdown)|*.txt;*.epub;*.md;*.markdown|所有文件 (*.*)|*.*";
                dialog.Multiselect = true;
                if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                string[] files = dialog.FileNames;
                if (files == null || files.Length == 0) return;

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "readerPickedBooks";
                msg["paths"] = files;
                Send(msg);
            }
        }

        private void PickReaderSourceFile(string explicitPath)
        {
            string picked = (explicitPath ?? "").Trim();
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "选择企鹅书源 / Legado 书源 JSON";
                    dialog.Filter = "书源 JSON (*.json)|*.json|所有文件 (*.*)|*.*";
                    try
                    {
                        Directory.CreateDirectory(CoreSidecar.BookSourcesFolder);
                        dialog.InitialDirectory = CoreSidecar.BookSourcesFolder;
                    }
                    catch (Exception) { }
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }
            if (string.IsNullOrEmpty(picked) || !File.Exists(picked))
            {
                Toast("找不到所选书源 JSON 文件", "warn");
                return;
            }
            try
            {
                string content = File.ReadAllText(picked, Encoding.UTF8);
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "readerImportText";
                msg["content"] = content;
                Send(msg);
            }
            catch (Exception ex)
            {
                Toast("读取书源文件失败：" + ex.Message, "warn");
            }
        }

        private void ExportReaderSourcesFile(string jsonText)
        {
            if (string.IsNullOrEmpty(jsonText))
            {
                CoreSidecar core = _engine.Core;
                if (core == null || !core.Ready)
                {
                    Toast("边车服务尚未就绪", "warn");
                    return;
                }
                core.GetJson("/v1/reader/sources/export", delegate(Dictionary<string, object> res, string err)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (err != null || res == null || !res.ContainsKey("sources"))
                        {
                            Toast("导出书源失败：" + (err ?? "未知错误"), "warn");
                            return;
                        }
                        SaveExportedReaderJson(_json.Serialize(res["sources"]));
                    }));
                });
                return;
            }
            SaveExportedReaderJson(jsonText);
        }

        private void SaveExportedReaderJson(string jsonText)
        {
            using (WF.SaveFileDialog dialog = new WF.SaveFileDialog())
            {
                dialog.Title = "导出书源备份";
                dialog.Filter = "JSON 文件 (*.json)|*.json";
                dialog.FileName = "penguin-book-sources.json";
                if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                try
                {
                    File.WriteAllText(dialog.FileName, jsonText ?? "[]", new UTF8Encoding(false));
                    Toast("已导出书源备份：" + Path.GetFileName(dialog.FileName), "info");
                }
                catch (Exception ex)
                {
                    Toast("保存书源备份失败：" + ex.Message, "warn");
                }
            }
        }

        private void ImportReaderReplaceFile(string explicitPath)
        {
            string picked = (explicitPath ?? "").Trim();
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入 Legado 正文替换规则 JSON";
                    dialog.Filter = "替换规则 JSON (*.json)|*.json|所有文件 (*.*)|*.*";
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }
            if (string.IsNullOrEmpty(picked) || !File.Exists(picked))
            {
                Toast("找不到所选替换规则文件", "warn");
                return;
            }
            string content;
            try
            {
                content = File.ReadAllText(picked, Encoding.UTF8);
            }
            catch (Exception ex)
            {
                Toast("读取替换规则失败：" + ex.Message, "warn");
                return;
            }

            CoreSidecar core = _engine.Core;
            if (core == null || !core.Ready)
            {
                Toast("边车服务尚未就绪", "warn");
                return;
            }
            Dictionary<string, object> req = new Dictionary<string, object>();
            req["action"] = "import";
            req["content"] = content;
            core.PostJson("/v1/reader/replace-rules", req, 15000, delegate(Dictionary<string, object> res, string err)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (err != null || res == null)
                    {
                        Toast("导入净化规则失败：" + (err ?? "未知错误"), "warn");
                        return;
                    }
                    object cntObj;
                    int cnt = res.TryGetValue("importedCount", out cntObj) && cntObj != null
                        ? Convert.ToInt32(cntObj, CultureInfo.InvariantCulture) : 0;
                    Toast("已导入 " + cnt + " 条正文净化规则", "info");
                    Dictionary<string, object> notify = new Dictionary<string, object>();
                    notify["type"] = "readerReplaceUpdated";
                    notify["rules"] = res.ContainsKey("rules") ? res["rules"] : null;
                    Send(notify);
                }));
            });
        }

        private void LoadExampleBookSourceTemplate()
        {
            string samplePath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "docs", "samples", "example-book-source.json");
            if (!File.Exists(samplePath))
            {
                Toast("找不到书源示例模板：" + samplePath, "warn");
                return;
            }
            try
            {
                string content = File.ReadAllText(samplePath, Encoding.UTF8);
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "readerSample";
                msg["content"] = content;
                Send(msg);
            }
            catch (Exception ex)
            {
                Toast("读取书源示例模板失败：" + ex.Message, "warn");
            }
        }

        private static bool IsReaderBookFile(string path)
        {
            string ext = (Path.GetExtension(path) ?? "").ToLowerInvariant();
            return ext == ".txt" || ext == ".epub" || ext == ".md" || ext == ".markdown";
        }
    }
}

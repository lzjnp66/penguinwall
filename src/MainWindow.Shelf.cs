using System;
using System.Collections.Generic;
using System.IO;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>§3.4A 玻璃分类收纳命令处理。</summary>
    internal sealed partial class MainWindow
    {
        private void HookDesktopShelfEvents()
        {
            if (_engine == null || _engine.DesktopShelf == null) return;
            _engine.DesktopShelf.RequestOpenPanel += delegate
            {
                Raise();
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "openDesktopShelfTab";
                Send(msg);
            };
            _engine.DesktopShelf.Notice += delegate(string text, string level)
            {
                Toast(text, level);
            };
        }

        private void ShelfCommand(Dictionary<string, object> message)
        {
            if (_engine.DesktopShelf == null) return;
            string action = (Str(message, "action") ?? "").Trim();
            string msg = "";
            bool ok = false;

            switch (action)
            {
                case "scan":
                {
                    int groupCount, itemCount;
                    ok = _engine.DesktopShelf.ScanDesktop(out groupCount, out itemCount, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "createGroup":
                {
                    ShelfGroup created;
                    ok = _engine.DesktopShelf.CreateGroup(Str(message, "name"), out created, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "linkFolder":
                {
                    string folderPath = (Str(message, "path") ?? "").Trim();
                    if (folderPath.Length == 0)
                    {
                        using (WF.FolderBrowserDialog dialog = new WF.FolderBrowserDialog())
                        {
                            dialog.Description = "选择要直连到桌面玻璃收纳的文件夹";
                            dialog.ShowNewFolderButton = false;
                            if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                            folderPath = dialog.SelectedPath;
                        }
                    }
                    ShelfGroup created;
                    ok = _engine.DesktopShelf.LinkFolder(folderPath, Str(message, "name"), out created, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "rename":
                {
                    ok = _engine.DesktopShelf.RenameGroup(Str(message, "id"), Str(message, "name"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "delete":
                {
                    ok = _engine.DesktopShelf.DeleteGroup(Str(message, "id"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "setAnimation":
                {
                    ok = _engine.DesktopShelf.SetGroupAnimation(Str(message, "id"), Str(message, "animation"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "togglePin":
                {
                    ok = _engine.DesktopShelf.SetGroupPinned(Str(message, "id"), Bool(message, "pinned"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "arrange":
                {
                    ok = _engine.DesktopShelf.ArrangeDocks(out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "preview":
                {
                    ok = _engine.DesktopShelf.PreviewGroup(Str(message, "id"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "addFiles":
                {
                    string id = Str(message, "id");
                    string[] paths = null;
                    object rawPaths;
                    if (message.TryGetValue("paths", out rawPaths) && rawPaths != null)
                    {
                        System.Collections.IEnumerable seq = rawPaths as System.Collections.IEnumerable;
                        if (seq != null && !(rawPaths is string))
                        {
                            List<string> list = new List<string>();
                            foreach (object o in seq)
                            {
                                if (o != null) list.Add(Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture));
                            }
                            paths = list.ToArray();
                        }
                    }
                    if (paths == null || paths.Length == 0)
                    {
                        using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                        {
                            dialog.Title = "选择要加入收纳分组的文件（仅保存引用，不移动原文件）";
                            dialog.Multiselect = true;
                            dialog.Filter = "所有文件 (*.*)|*.*";
                            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                            if (!string.IsNullOrEmpty(desktop) && Directory.Exists(desktop))
                                dialog.InitialDirectory = desktop;
                            if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                            paths = dialog.FileNames;
                        }
                    }
                    int added;
                    ok = _engine.DesktopShelf.AddItemsToGroup(id, paths, out added, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "removeItem":
                {
                    ok = _engine.DesktopShelf.RemoveItemFromGroup(Str(message, "id"), Str(message, "path"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "hideDesktopIcons":
                {
                    ok = _engine.DesktopIcons.SetVisible(false, "shelf");
                    if (ok)
                    {
                        _engine.DesktopShelf.MarkHidIconsForShelf(true);
                        Toast("已隐藏原生桌面图标（关闭玻璃分类收纳时会自动恢复）", "info");
                    }
                    else
                    {
                        Toast("当前隔离会话未找到桌面图标窗口", "warn");
                    }
                    break;
                }
                case "showDesktopIcons":
                {
                    ok = _engine.DesktopIcons.SetVisible(true, "shelf");
                    _engine.DesktopShelf.MarkHidIconsForShelf(false);
                    Toast(ok ? "已恢复显示原生桌面图标" : "当前隔离会话未找到桌面图标窗口", ok ? "info" : "warn");
                    break;
                }
                default:
                    Log.Write("shelf: unknown action " + action);
                    return;
            }
            SendSettingsPatch();
        }
    }
}

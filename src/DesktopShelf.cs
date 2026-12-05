using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;

namespace PenguinWall
{
    /// <summary>
    /// §3.4A Glass Desktop Shelf manager.
    /// Zero overhead when disabled (creates zero windows). Pure path references in
    /// data\desktop-shelf.json; never moves, renames, or deletes user files on disk.
    /// </summary>
    internal sealed class DesktopShelf : IDisposable
    {
        private readonly Dispatcher _dispatcher;
        private readonly string _storePath;
        private readonly Dictionary<string, ShelfDockWindow> _docks =
            new Dictionary<string, ShelfDockWindow>(StringComparer.Ordinal);
        private ShelfStageWindow _stage;
        private List<ShelfGroup> _groups = new List<ShelfGroup>();
        private bool _disposed;
        private bool _skipDesktopBind;
        private bool _fullscreenOrLocked;
        private string _moodHex = "";
        private string _wallpaperHex = "";

        public event Action Changed;
        public event Action RequestOpenPanel;
        public event Action<bool> LockChangedFromDock;
        public event Action<string, string> Notice;

        public DesktopShelf(Dispatcher dispatcher, string storePath)
        {
            _dispatcher = dispatcher;
            _storePath = storePath;
            _groups = DesktopShelfStore.Load(storePath);
            Opacity = 72;
            MoodAccent = true;
            Motion = true;
        }

        public bool Enabled { get; private set; }
        public bool Locked { get; private set; }
        public bool MoodAccent { get; private set; }
        public int Opacity { get; private set; }
        public bool Motion { get; private set; }
        public bool HidIconsForShelf { get; private set; }

        public string ActiveGroupId
        {
            get { return _stage != null && _stage.IsVisible ? (_stage.ActiveGroupId ?? "") : ""; }
        }

        public void Configure(bool enabled, bool locked, bool moodAccent, int opacity, bool skipDesktopBind)
        {
            _skipDesktopBind = skipDesktopBind;
            Enabled = enabled;
            Locked = locked;
            MoodAccent = moodAccent;
            Opacity = ClampOpacity(opacity);

            if (!Enabled || _disposed)
            {
                DestroyWindows();
                return;
            }
            SyncWindows();
            EnsurePinnedStageOpen();
        }

        public void SetEnabled(bool enabled)
        {
            if (Enabled == enabled) return;
            Enabled = enabled;
            if (!Enabled)
            {
                DestroyWindows();
                Log.Write("shelf: disabled (zero windows)");
            }
            else
            {
                SyncWindows();
                EnsurePinnedStageOpen();
                Log.Write("shelf: enabled groups=" + _groups.Count);
            }
            RaiseChanged();
        }

        public void SetLocked(bool locked)
        {
            if (Locked == locked) return;
            Locked = locked;
            if (Enabled) SyncWindows();
            RaiseChanged();
        }

        public void SetMoodAccent(bool moodAccent)
        {
            if (MoodAccent == moodAccent) return;
            MoodAccent = moodAccent;
            if (Enabled) RefreshAppearance();
            RaiseChanged();
        }

        public void SetOpacity(int opacity)
        {
            int clamped = ClampOpacity(opacity);
            if (Opacity == clamped) return;
            Opacity = clamped;
            if (Enabled) RefreshAppearance();
            RaiseChanged();
        }

        public void SetMotion(bool motion)
        {
            if (Motion == motion) return;
            Motion = motion;
            if (Enabled) SyncWindows();
        }

        public void SetMoodColor(string hex)
        {
            _moodHex = hex ?? "";
            if (Enabled && MoodAccent) RefreshAppearance();
        }

        public void SetWallpaperColor(string hex)
        {
            _wallpaperHex = hex ?? "";
            if (Enabled && MoodAccent) RefreshAppearance();
        }

        public void MarkHidIconsForShelf(bool hid)
        {
            HidIconsForShelf = hid;
        }

        public void OnFullscreenOrLock(bool active)
        {
            if (_fullscreenOrLocked == active) return;
            _fullscreenOrLocked = active;
            if (!Enabled) return;
            if (active)
            {
                if (_stage != null) _stage.HideImmediately();
                foreach (ShelfDockWindow dock in _docks.Values)
                {
                    if (dock.IsVisible) dock.Hide();
                }
            }
            else
            {
                SyncWindows();
                EnsurePinnedStageOpen();
            }
        }

        public void RebindOwners()
        {
            if (!Enabled || _skipDesktopBind || _fullscreenOrLocked) return;
            foreach (ShelfDockWindow dock in _docks.Values) dock.BindDesktopOwner();
            if (_stage != null && _stage.IsVisible)
            {
                ShelfGroup g = FindGroup(_stage.ActiveGroupId);
                if (g != null && g.Pinned) _stage.BindDesktopOwner(true);
            }
        }

        public bool ScanDesktop(out int groupCount, out int itemCount, out string message)
        {
            groupCount = 0;
            itemCount = 0;
            string userDesktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string commonDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
            Rect wa = SystemParameters.WorkArea;

            List<ShelfGroup> scanned = DesktopShelfStore.ScanDesktopDirectories(userDesktop, commonDesktop, wa);
            if (scanned.Count == 0)
            {
                message = "桌面上没有可归纳的项目（未创建空分组）";
                return false;
            }

            Dictionary<string, ShelfGroup> existingById = new Dictionary<string, ShelfGroup>(StringComparer.Ordinal);
            foreach (ShelfGroup g in _groups) existingById[g.Id] = g;

            List<ShelfGroup> next = new List<ShelfGroup>();
            foreach (ShelfGroup sg in scanned)
            {
                ShelfGroup prev;
                if (existingById.TryGetValue(sg.Id, out prev))
                {
                    prev.Items = sg.Items;
                    prev.AutoGroup = true;
                    next.Add(prev);
                    existingById.Remove(sg.Id);
                }
                else
                {
                    next.Add(sg);
                }
                groupCount++;
                itemCount += sg.Items.Count;
            }
            foreach (ShelfGroup g in _groups)
            {
                if (existingById.ContainsKey(g.Id) && !g.AutoGroup) next.Add(g);
            }

            _groups = next;
            SaveStore();
            if (Enabled) SyncWindows();
            message = "已扫描桌面并归纳为 " + groupCount + " 个玻璃分组（共 " + itemCount + " 项纯引用，原文件零移动）";
            Log.Write("shelf: scan groups=" + groupCount + " items=" + itemCount);
            RaiseChanged();
            return true;
        }

        public bool CreateGroup(string name, out ShelfGroup created, out string message)
        {
            created = null;
            string clean = (name ?? "").Trim();
            if (clean.Length == 0) clean = "新建收纳 " + (_groups.Count + 1);

            ShelfGroup g = new ShelfGroup();
            g.Id = "grp-" + DateTime.Now.ToString("yyyyMMddHHmmss", CultureInfo.InvariantCulture)
                   + "-" + (_groups.Count + 1).ToString(CultureInfo.InvariantCulture);
            g.Name = clean;
            g.Kind = "group";
            g.Animation = "card";
            Point pt = NextDockSlot();
            g.X = pt.X;
            g.Y = pt.Y;

            _groups.Add(g);
            SaveStore();
            if (Enabled) SyncWindows();
            created = g;
            message = "已新建分组「" + g.Name + "」";
            Log.Write("shelf: group created id=" + g.Id + " name=" + g.Name);
            RaiseChanged();
            return true;
        }

        public bool LinkFolder(string folderPath, string name, out ShelfGroup created, out string message)
        {
            created = null;
            string path = (folderPath ?? "").Trim();
            if (path.Length == 0 || !Directory.Exists(path))
            {
                message = "选择的文件夹不存在";
                return false;
            }
            string cleanName = (name ?? "").Trim();
            if (cleanName.Length == 0)
            {
                cleanName = Path.GetFileName(path.TrimEnd('\\', '/'));
                if (string.IsNullOrEmpty(cleanName)) cleanName = path;
            }

            ShelfGroup g = new ShelfGroup();
            g.Id = "dir-" + DateTime.Now.ToString("yyyyMMddHHmmss", CultureInfo.InvariantCulture)
                   + "-" + (_groups.Count + 1).ToString(CultureInfo.InvariantCulture);
            g.Name = cleanName;
            g.Kind = "folder";
            g.FolderPath = path;
            g.Animation = "card";
            Point pt = NextDockSlot();
            g.X = pt.X;
            g.Y = pt.Y;

            _groups.Add(g);
            SaveStore();
            if (Enabled) SyncWindows();
            created = g;
            message = "已直连文件夹「" + g.Name + "」";
            Log.Write("shelf: folder linked id=" + g.Id + " path=" + path);
            RaiseChanged();
            return true;
        }

        public bool RenameGroup(string id, string name, out string message)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到该分组"; return false; }
            string clean = (name ?? "").Trim();
            if (clean.Length == 0) { message = "分组名称不能为空"; return false; }
            g.Name = clean;
            SaveStore();
            if (Enabled) SyncWindows();
            message = "已重命名为「" + clean + "」";
            RaiseChanged();
            return true;
        }

        public bool DeleteGroup(string id, out string message)
        {
            for (int i = 0; i < _groups.Count; i++)
            {
                if (string.Equals(_groups[i].Id, id, StringComparison.Ordinal))
                {
                    string name = _groups[i].Name;
                    _groups.RemoveAt(i);
                    SaveStore();
                    if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, id, StringComparison.Ordinal))
                        _stage.HideImmediately();
                    if (Enabled) SyncWindows();
                    message = "已移除分组「" + name + "」（仅删除配置引用，磁盘原文件未动）";
                    Log.Write("shelf: group deleted id=" + id);
                    RaiseChanged();
                    return true;
                }
            }
            message = "找不到要移除的分组";
            return false;
        }

        public bool SetGroupAnimation(string id, string animation, out string message)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到该分组"; return false; }
            g.Animation = DesktopShelfStore.NormalizeAnimation(animation);
            SaveStore();
            if (Enabled)
            {
                SyncWindows();
                if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, g.Id, StringComparison.Ordinal))
                    ShowStageForGroup(g);
            }
            message = "「" + g.Name + "」展开动画已切换为 " + AnimationLabel(g.Animation);
            RaiseChanged();
            return true;
        }

        public bool SetGroupPinned(string id, bool pinned, out string message)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到该分组"; return false; }
            if (pinned)
            {
                foreach (ShelfGroup other in _groups) other.Pinned = false;
            }
            g.Pinned = pinned;
            SaveStore();
            if (Enabled)
            {
                SyncWindows();
                if (pinned) ShowStageForGroup(g);
                else if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, g.Id, StringComparison.Ordinal))
                    _stage.CloseAnimated("unpin");
            }
            message = pinned ? "已将「" + g.Name + "」图钉常开在桌面" : "已取消「" + g.Name + "」常开";
            RaiseChanged();
            return true;
        }

        public bool AddItemsToGroup(string id, string[] paths, out int added, out string message)
        {
            added = 0;
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到目标分组"; return false; }
            if (DesktopShelfStore.NormalizeKind(g.Kind) == "folder")
            {
                message = "文件夹直连分组直接映射磁盘目录，无需手动拖入引用";
                return false;
            }
            if (paths == null || paths.Length == 0) { message = "没有可添加的路径"; return false; }

            HashSet<string> existing = new HashSet<string>(g.Items, StringComparer.OrdinalIgnoreCase);
            foreach (string raw in paths)
            {
                string p = (raw ?? "").Trim();
                if (p.Length == 0) continue;
                if (existing.Add(p))
                {
                    g.Items.Add(p);
                    added++;
                }
            }
            if (added > 0)
            {
                SaveStore();
                if (Enabled)
                {
                    SyncWindows();
                    if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, g.Id, StringComparison.Ordinal))
                        ShowStageForGroup(g);
                }
                RaiseChanged();
            }
            message = added > 0 ? "已为「" + g.Name + "」添加 " + added + " 项引用" : "所选项目已在分组中";
            return added > 0;
        }

        public bool RemoveItemFromGroup(string id, string itemPath, out string message)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到该分组"; return false; }
            if (DesktopShelfStore.NormalizeKind(g.Kind) == "folder")
            {
                message = "文件夹直连分组不支持单独移除条目";
                return false;
            }
            for (int i = 0; i < g.Items.Count; i++)
            {
                if (string.Equals(g.Items[i], itemPath, StringComparison.OrdinalIgnoreCase))
                {
                    g.Items.RemoveAt(i);
                    SaveStore();
                    if (Enabled)
                    {
                        SyncWindows();
                        if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, g.Id, StringComparison.Ordinal))
                            ShowStageForGroup(g);
                    }
                    message = "已从「" + g.Name + "」移除引用（原文件未删除）";
                    RaiseChanged();
                    return true;
                }
            }
            message = "分组内未找到该项目";
            return false;
        }

        public bool ArrangeDocks(out string message)
        {
            if (_groups.Count == 0)
            {
                message = "还没有任何收纳分组";
                return false;
            }
            DesktopShelfStore.AssignInitialPositions(_groups, SystemParameters.WorkArea);
            SaveStore();
            if (Enabled) SyncWindows();
            message = "已按桌面边缘网格整齐排列 " + _groups.Count + " 个入口";
            RaiseChanged();
            return true;
        }

        public bool PreviewGroup(string id, out string message)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) { message = "找不到该分组"; return false; }
            if (!Enabled)
            {
                message = "请先开启「启用玻璃分类收纳」总开关再预览展开动画";
                return false;
            }
            SyncWindows();
            ShowStageForGroup(g);
            message = "正在演示「" + g.Name + "」（" + AnimationLabel(g.Animation) + "）";
            RaiseChanged();
            return true;
        }

        public Dictionary<string, object> PanelPayload()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["enabled"] = Enabled;
            d["locked"] = Locked;
            d["moodAccent"] = MoodAccent;
            d["opacity"] = Opacity;
            d["hidIcons"] = HidIconsForShelf;
            d["activeGroupId"] = ActiveGroupId;

            List<object> list = new List<object>();
            foreach (ShelfGroup g in _groups)
            {
                List<string> eff = DesktopShelfStore.GetEffectiveItems(g, 64);
                List<string> sample = new List<string>();
                for (int i = 0; i < Math.Min(4, eff.Count); i++) sample.Add(ShelfTheme.ShortLabel(eff[i]));

                Dictionary<string, object> gd = new Dictionary<string, object>();
                gd["id"] = g.Id;
                gd["name"] = g.Name;
                gd["kind"] = DesktopShelfStore.NormalizeKind(g.Kind);
                gd["folderPath"] = g.FolderPath ?? "";
                gd["animation"] = DesktopShelfStore.NormalizeAnimation(g.Animation);
                gd["x"] = Math.Round(g.X, 1);
                gd["y"] = Math.Round(g.Y, 1);
                gd["pinned"] = g.Pinned;
                gd["autoGroup"] = g.AutoGroup;
                gd["count"] = eff.Count;
                gd["sampleNames"] = sample.ToArray();
                list.Add(gd);
            }
            d["groups"] = list.ToArray();
            return d;
        }

        public List<IslandQuickGroup> GetQuickGroups(int maxCount)
        {
            List<IslandQuickGroup> list = new List<IslandQuickGroup>();
            if (_groups == null || maxCount <= 0) return list;
            for (int i = 0; i < _groups.Count && list.Count < maxCount; i++)
            {
                ShelfGroup g = _groups[i];
                if (g == null) continue;
                List<string> eff = DesktopShelfStore.GetEffectiveItems(g, 64);
                IslandQuickGroup q = new IslandQuickGroup();
                q.Id = g.Id;
                q.Name = g.Name ?? "分组";
                q.Count = eff.Count;
                list.Add(q);
            }
            return list;
        }

        private ShelfGroup FindGroup(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (ShelfGroup g in _groups)
            {
                if (string.Equals(g.Id, id, StringComparison.Ordinal)) return g;
            }
            return null;
        }

        private Point NextDockSlot()
        {
            Rect wa = SystemParameters.WorkArea;
            int idx = _groups.Count;
            double x = wa.Left + 28 + (idx / 6) * 104;
            double y = wa.Top + 28 + (idx % 6) * 112;
            return ShelfLayout.ClampDockPosition(x, y, ShelfLayout.DockWidth, ShelfLayout.DockHeight, wa);
        }

        private Color ResolveAccentColor()
        {
            if (!MoodAccent) return Color.FromRgb(92, 225, 230);
            if (!string.IsNullOrEmpty(_moodHex)) return ShelfTheme.ParseAccent(_moodHex);
            if (!string.IsNullOrEmpty(_wallpaperHex)) return ShelfTheme.ParseAccent(_wallpaperHex);
            return Color.FromRgb(92, 225, 230);
        }

        private void EnsureStage()
        {
            if (_stage != null) return;
            _stage = new ShelfStageWindow(SystemParameters.WorkArea, _skipDesktopBind);
            _stage.ClosedByUser += delegate { RaiseChanged(); };
            _stage.PinRequested += delegate(string id, bool pin)
            {
                string msg;
                SetGroupPinned(id, pin, out msg);
            };
            _stage.AnimationRequested += delegate(string id, string anim)
            {
                string msg;
                SetGroupAnimation(id, anim, out msg);
            };
            _stage.RemoveItemRequested += delegate(string id, string path)
            {
                string msg;
                RemoveItemFromGroup(id, path, out msg);
                if (Notice != null) Notice(msg, "info");
            };
        }

        private void EnsurePinnedStageOpen()
        {
            if (!Enabled || _fullscreenOrLocked) return;
            foreach (ShelfGroup g in _groups)
            {
                if (g.Pinned)
                {
                    ShowStageForGroup(g);
                    break;
                }
            }
        }

        private void ShowStageForGroup(ShelfGroup group)
        {
            if (!Enabled || _fullscreenOrLocked || group == null) return;
            EnsureStage();
            ShelfDockWindow dock;
            Rect anchor = _docks.TryGetValue(group.Id, out dock)
                ? dock.AnchorRect
                : new Rect(group.X, group.Y, ShelfLayout.DockWidth, ShelfLayout.DockHeight);
            _stage.ShowGroup(group, anchor, ResolveAccentColor(), Opacity, Motion, SystemParameters.WorkArea);
        }

        private void OnDockClicked(string id)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) return;
            if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, id, StringComparison.Ordinal))
            {
                if (g.Pinned)
                {
                    string msg;
                    SetGroupPinned(id, false, out msg);
                }
                else
                {
                    _stage.CloseAnimated("dock-toggle");
                }
                return;
            }
            ShowStageForGroup(g);
            RaiseChanged();
        }

        private void OnDockMoved(string id, double left, double top)
        {
            ShelfGroup g = FindGroup(id);
            if (g == null) return;
            g.X = left;
            g.Y = top;
            SaveStore();
            if (_stage != null && _stage.IsVisible && string.Equals(_stage.ActiveGroupId, id, StringComparison.Ordinal))
                ShowStageForGroup(g);
            RaiseChanged();
        }

        private void SyncWindows()
        {
            if (!Enabled || _disposed || _fullscreenOrLocked)
            {
                if (_stage != null) _stage.HideImmediately();
                foreach (ShelfDockWindow dock in _docks.Values)
                {
                    if (dock.IsVisible) dock.Hide();
                }
                return;
            }

            HashSet<string> keep = new HashSet<string>(StringComparer.Ordinal);
            foreach (ShelfGroup g in _groups) keep.Add(g.Id);

            List<string> dropIds = new List<string>();
            foreach (string existingId in _docks.Keys)
            {
                if (!keep.Contains(existingId)) dropIds.Add(existingId);
            }
            foreach (string id in dropIds)
            {
                ShelfDockWindow oldDock = _docks[id];
                _docks.Remove(id);
                try { oldDock.Close(); }
                catch (Exception) { }
            }

            Color accent = ResolveAccentColor();
            Rect wa = SystemParameters.WorkArea;
            string activeId = ActiveGroupId;

            foreach (ShelfGroup g in _groups)
            {
                ShelfDockWindow dock;
                if (!_docks.TryGetValue(g.Id, out dock))
                {
                    dock = new ShelfDockWindow(g, _skipDesktopBind);
                    dock.Clicked += OnDockClicked;
                    dock.Moved += OnDockMoved;
                    dock.FilesDropped += delegate(string gid, string[] files)
                    {
                        int added;
                        string msg;
                        AddItemsToGroup(gid, files, out added, out msg);
                        if (Notice != null) Notice(msg, added > 0 ? "info" : "warn");
                    };
                    dock.AnimationRequested += delegate(string gid, string anim)
                    {
                        string msg;
                        SetGroupAnimation(gid, anim, out msg);
                    };
                    dock.PinRequested += delegate(string gid, bool pin)
                    {
                        string msg;
                        SetGroupPinned(gid, pin, out msg);
                    };
                    dock.DeleteRequested += delegate(string gid)
                    {
                        string msg;
                        DeleteGroup(gid, out msg);
                        if (Notice != null) Notice(msg, "info");
                    };
                    dock.LockToggleRequested += delegate
                    {
                        if (LockChangedFromDock != null) LockChangedFromDock(!Locked);
                        else SetLocked(!Locked);
                    };
                    dock.OpenPanelRequested += delegate
                    {
                        if (RequestOpenPanel != null) RequestOpenPanel();
                    };
                    _docks[g.Id] = dock;
                }
                dock.ApplyState(g, accent, Opacity, Locked, Motion, string.Equals(g.Id, activeId, StringComparison.Ordinal), wa);
                if (!dock.IsVisible) dock.Show();
                dock.BindDesktopOwner();
            }
        }

        private void RefreshAppearance()
        {
            if (!Enabled || _disposed) return;
            SyncWindows();
            if (_stage != null && _stage.IsVisible)
            {
                ShelfGroup g = FindGroup(_stage.ActiveGroupId);
                if (g != null) ShowStageForGroup(g);
            }
        }

        private void DestroyWindows()
        {
            if (_stage != null)
            {
                try { _stage.HideImmediately(); _stage.Close(); }
                catch (Exception) { }
                _stage = null;
            }
            foreach (ShelfDockWindow dock in _docks.Values)
            {
                try { dock.Close(); }
                catch (Exception) { }
            }
            _docks.Clear();
        }

        private void SaveStore()
        {
            DesktopShelfStore.Save(_storePath, _groups);
        }

        private void RaiseChanged()
        {
            if (Changed != null) Changed();
        }

        private static int ClampOpacity(int value)
        {
            return Math.Max(25, Math.Min(95, value));
        }

        private static string AnimationLabel(string anim)
        {
            if (anim == "center") return "居中玻璃展台";
            if (anim == "strip") return "条状抽屉拉伸";
            if (anim == "radial") return "径向扇形弹出";
            return "就地玻璃面板";
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            DestroyWindows();
            ShelfIconCache.Clear();
        }
    }

    internal static class DesktopShelfSelfTest
    {
        public static int Run()
        {
            int checks = 0;
            int failures = 0;
            Action<bool, string> check = delegate(bool ok, string label)
            {
                checks++;
                if (!ok) failures++;
                Console.WriteLine((ok ? "PASS " : "FAIL ") + label);
            };

            // 1. Normalizers
            check(DesktopShelfStore.NormalizeAnimation("card") == "card"
                  && DesktopShelfStore.NormalizeAnimation("CENTER") == "center"
                  && DesktopShelfStore.NormalizeAnimation("strip") == "strip"
                  && DesktopShelfStore.NormalizeAnimation("radial") == "radial"
                  && DesktopShelfStore.NormalizeAnimation("bogus") == "card",
                "NormalizeAnimation whitelist & fallback to card");
            check(DesktopShelfStore.NormalizeKind("folder") == "folder"
                  && DesktopShelfStore.NormalizeKind("anything") == "group",
                "NormalizeKind whitelist & fallback to group");

            // 2. ScanDesktopDirectories (temp desktop, empty groups omitted, zero file mutation)
            string tempDir = Path.Combine(Path.GetTempPath(), "penguin-shelf-selftest-" + Guid.NewGuid().ToString("N"));
            try
            {
                string desktopDir = Path.Combine(tempDir, "desktop");
                string subFolder = Path.Combine(desktopDir, "MyProject");
                Directory.CreateDirectory(subFolder);
                string lnkFile = Path.Combine(desktopDir, "Browser.lnk");
                string docFile = Path.Combine(desktopDir, "Notes.docx");
                string iniFile = Path.Combine(desktopDir, "desktop.ini");
                File.WriteAllText(lnkFile, "lnk");
                File.WriteAllText(docFile, "doc");
                File.WriteAllText(iniFile, "[.ShellClassInfo]");

                Rect wa = new Rect(0, 0, 1920, 1040);
                List<ShelfGroup> scanned = DesktopShelfStore.ScanDesktopDirectories(desktopDir, null, wa);
                check(scanned.Count == 3,
                    "ScanDesktopDirectories omits empty 'media' group (expected 3 groups, got " + scanned.Count + ")");
                check(File.Exists(lnkFile) && File.Exists(docFile) && Directory.Exists(subFolder),
                    "ScanDesktopDirectories leaves all original files untouched on disk");

                bool hasIni = false;
                foreach (ShelfGroup g in scanned)
                {
                    foreach (string p in g.Items)
                    {
                        if (p.EndsWith("desktop.ini", StringComparison.OrdinalIgnoreCase)) hasIni = true;
                    }
                }
                check(!hasIni, "ScanDesktopDirectories skips desktop.ini");

                // 3. Atomic store load/save roundtrip
                string storePath = Path.Combine(tempDir, "desktop-shelf.json");
                check(DesktopShelfStore.Load(storePath).Count == 0 && !File.Exists(storePath),
                    "DesktopShelfStore.Load missing file returns empty without creating file");

                scanned[0].Animation = "radial";
                scanned[0].Pinned = true;
                bool savedOk = DesktopShelfStore.Save(storePath, scanned);
                List<ShelfGroup> loaded = DesktopShelfStore.Load(storePath);
                check(savedOk && !File.Exists(storePath + ".tmp")
                      && loaded.Count == 3 && loaded[0].Animation == "radial" && loaded[0].Pinned,
                    "DesktopShelfStore atomic Save & Load roundtrip");

                // 4. Layout geometry bounds & inward radial clamping
                Point cardOrigin;
                Rect rightBottomAnchor = new Rect(1810, 920, 86, 104);
                Rect cardRect = ShelfLayout.ComputeCardRect(rightBottomAnchor, new Size(364, 336), wa, out cardOrigin);
                check(cardOrigin.X == 1.0 && cardOrigin.Y == 1.0
                      && cardRect.Left >= wa.Left && cardRect.Right <= wa.Right
                      && cardRect.Top >= wa.Top && cardRect.Bottom <= wa.Bottom,
                    "ComputeCardRect flips quadrant cleanly at bottom-right edge");

                Rect centerRect = ShelfLayout.ComputeCenterRect(new Size(590, 430), wa);
                check(Math.Abs((centerRect.Left + centerRect.Width * 0.5) - 960.0) < 1.0
                      && Math.Abs((centerRect.Top + centerRect.Height * 0.5) - 520.0) < 1.0,
                    "ComputeCenterRect centers cleanly inside WorkArea");

                Point stripOrigin;
                bool expandLeft;
                Rect stripRect = ShelfLayout.ComputeStripRect(rightBottomAnchor, new Size(520, 112), wa, out stripOrigin, out expandLeft);
                check(expandLeft && stripOrigin.X == 1.0
                      && stripRect.Right <= rightBottomAnchor.Left
                      && stripRect.Left >= wa.Left && stripRect.Bottom <= wa.Bottom,
                    "ComputeStripRect reverses leftward at right edge");

                List<ShelfNodePos> fullNodes = ShelfLayout.ComputeRadialNodes(new Point(960, 520), 6, 74, wa);
                List<ShelfNodePos> edgeNodes = ShelfLayout.ComputeRadialNodes(new Point(40, 40), 6, 74, wa);
                bool allInside = fullNodes.Count == 6 && edgeNodes.Count == 6;
                foreach (ShelfNodePos n in edgeNodes)
                {
                    if (n.X < wa.Left || n.X + 74 > wa.Right || n.Y < wa.Top || n.Y + 74 > wa.Bottom)
                        allInside = false;
                }
                check(allInside, "ComputeRadialNodes 360 center + inward corner fan stay strictly inside WorkArea");
            }
            finally
            {
                try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true); }
                catch (Exception) { }
            }

            Console.WriteLine("SHELF SELFTEST " + (failures == 0 ? "ALL PASS" : failures + " FAILURE(S)")
                              + " (" + (checks - failures) + "/" + checks + ")");
            return failures == 0 ? 0 : 1;
        }
    }
}

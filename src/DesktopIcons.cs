using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Threading;
using Microsoft.Win32;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    internal sealed class IconPos
    {
        public string Name;
        public int X;
        public int Y;

        public IconPos() { }

        public IconPos(string name, int x, int y)
        {
            Name = name ?? "";
            X = x;
            Y = y;
        }
    }

    internal sealed class IconSnapshot
    {
        public string Id;
        public string Name;
        public string TopologyKey;
        public int ScreenCount;
        public string SavedAt;
        public List<IconPos> Items = new List<IconPos>();
    }

    internal sealed class IconRestoreMove
    {
        public int Index;
        public int X;
        public int Y;

        public IconRestoreMove(int index, int x, int y)
        {
            Index = index;
            X = x;
            Y = y;
        }
    }

    internal static class IconLayoutStore
    {
        public static List<IconSnapshot> Load(string path)
        {
            List<IconSnapshot> list = new List<IconSnapshot>();
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return list;
            try
            {
                string raw = File.ReadAllText(path, new UTF8Encoding(false));
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 16 * 1024 * 1024;
                Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null) return list;
                object rawSnaps;
                if (!root.TryGetValue("snapshots", out rawSnaps) || rawSnaps == null) return list;
                System.Collections.IEnumerable seq = rawSnaps as System.Collections.IEnumerable;
                if (seq == null) return list;
                foreach (object item in seq)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    IconSnapshot s = new IconSnapshot();
                    s.Id = Str(d, "id") ?? "";
                    s.Name = Str(d, "name") ?? "";
                    s.TopologyKey = Str(d, "topologyKey") ?? "";
                    s.ScreenCount = Int(d, "screenCount");
                    s.SavedAt = Str(d, "savedAt") ?? "";
                    object rawItems;
                    if (d.TryGetValue("items", out rawItems) && rawItems != null)
                    {
                        System.Collections.IEnumerable iseq = rawItems as System.Collections.IEnumerable;
                        if (iseq != null)
                        {
                            foreach (object p in iseq)
                            {
                                Dictionary<string, object> pd = p as Dictionary<string, object>;
                                if (pd == null) continue;
                                s.Items.Add(new IconPos(Str(pd, "name") ?? "", Int(pd, "x"), Int(pd, "y")));
                            }
                        }
                    }
                    if (!string.IsNullOrEmpty(s.Id)) list.Add(s);
                }
            }
            catch (Exception ex)
            {
                Log.Write("icons: layout store load failed (" + path + "): " + ex.Message);
            }
            return list;
        }

        public static bool Save(string path, List<IconSnapshot> snapshots)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

                List<object> outSnaps = new List<object>();
                foreach (IconSnapshot s in snapshots)
                {
                    List<object> outItems = new List<object>();
                    foreach (IconPos pos in s.Items)
                    {
                        Dictionary<string, object> pd = new Dictionary<string, object>();
                        pd["name"] = pos.Name ?? "";
                        pd["x"] = pos.X;
                        pd["y"] = pos.Y;
                        outItems.Add(pd);
                    }
                    Dictionary<string, object> sd = new Dictionary<string, object>();
                    sd["id"] = s.Id ?? "";
                    sd["name"] = s.Name ?? "";
                    sd["topologyKey"] = s.TopologyKey ?? "";
                    sd["screenCount"] = s.ScreenCount;
                    sd["savedAt"] = s.SavedAt ?? "";
                    sd["items"] = outItems.ToArray();
                    outSnaps.Add(sd);
                }

                Dictionary<string, object> root = new Dictionary<string, object>();
                root["version"] = 1;
                root["snapshots"] = outSnaps.ToArray();

                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 16 * 1024 * 1024;
                string serialized = json.Serialize(root);

                string tmp = path + ".tmp";
                File.WriteAllText(tmp, serialized, new UTF8Encoding(false));
                if (File.Exists(path))
                {
                    try { File.Replace(tmp, path, null); }
                    catch (Exception)
                    {
                        File.Delete(path);
                        File.Move(tmp, path);
                    }
                }
                else
                {
                    File.Move(tmp, path);
                }
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("icons: layout store save failed (" + path + "): " + ex.Message);
                return false;
            }
        }

        public static string ComputeTopologyKey(Rectangle[] bounds)
        {
            if (bounds == null || bounds.Length == 0) return "";
            Rectangle[] sorted = new Rectangle[bounds.Length];
            Array.Copy(bounds, sorted, bounds.Length);
            Array.Sort(sorted, delegate(Rectangle a, Rectangle b)
            {
                int cmp = a.X.CompareTo(b.X);
                if (cmp != 0) return cmp;
                cmp = a.Y.CompareTo(b.Y);
                if (cmp != 0) return cmp;
                cmp = a.Width.CompareTo(b.Width);
                return cmp != 0 ? cmp : a.Height.CompareTo(b.Height);
            });
            List<string> parts = new List<string>(sorted.Length);
            foreach (Rectangle r in sorted)
            {
                parts.Add(string.Format(CultureInfo.InvariantCulture, "{0}x{1}@{2},{3}",
                    r.Width, r.Height, r.X, r.Y));
            }
            return string.Join("|", parts.ToArray());
        }

        public static List<IconRestoreMove> MatchRestorePlan(List<IconPos> liveItems, List<IconPos> savedItems)
        {
            List<IconRestoreMove> moves = new List<IconRestoreMove>();
            if (liveItems == null || savedItems == null) return moves;

            Dictionary<string, Queue<IconPos>> queues =
                new Dictionary<string, Queue<IconPos>>(StringComparer.Ordinal);
            foreach (IconPos s in savedItems)
            {
                string key = s.Name ?? "";
                Queue<IconPos> q;
                if (!queues.TryGetValue(key, out q))
                {
                    q = new Queue<IconPos>();
                    queues[key] = q;
                }
                q.Enqueue(s);
            }

            for (int i = 0; i < liveItems.Count; i++)
            {
                string key = liveItems[i].Name ?? "";
                Queue<IconPos> q;
                if (queues.TryGetValue(key, out q) && q.Count > 0)
                {
                    IconPos target = q.Dequeue();
                    moves.Add(new IconRestoreMove(i, target.X, target.Y));
                }
            }
            return moves;
        }

        private static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null
                ? Convert.ToString(v, CultureInfo.InvariantCulture) : null;
        }

        private static int Int(Dictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v) || v == null) return 0;
            if (v is int) return (int)v;
            int parsed;
            return int.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture),
                NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) ? parsed : 0;
        }
    }

    /// <summary>
    /// Non-injecting desktop icon utility (M40): toggles SysListView32 ("FolderView") visibility
    /// cleanly via ShowWindow, optionally detects empty-desktop double-clicks with a lightweight
    /// in-process WH_MOUSE_LL hook, and snapshots/restores icon coordinates via VirtualAllocEx
    /// PAGE_READWRITE data buffers only (never code/DLL injection into explorer.exe).
    /// </summary>
    internal sealed class DesktopIcons : IDisposable
    {
        private readonly Dispatcher _dispatcher;
        private readonly string _storePath;
        private readonly List<IconSnapshot> _snapshots;
        private readonly DispatcherTimer _displayDebounce;

        private bool _hiddenByUs;
        private bool _displayHooked;
        private bool _disposed;

        private Thread _hookThread;
        private uint _hookThreadId;
        private IntPtr _mouseHook;
        private Native.LowLevelMouseProc _mouseProc;
        private int _lastClickTick;
        private POINT _lastClickPt;
        private bool _hasLastClick;
        private uint _dblMs = 500;
        private int _maxDx = 8;
        private int _maxDy = 8;
        private EventHandler _processExitHandler;

        public DesktopIcons(Dispatcher dispatcher, string storePath)
        {
            _dispatcher = dispatcher;
            _storePath = storePath;
            _snapshots = IconLayoutStore.Load(storePath);
            RestoreOnExit = true;

            _displayDebounce = new DispatcherTimer(DispatcherPriority.Background, dispatcher);
            _displayDebounce.Interval = TimeSpan.FromMilliseconds(1500);
            _displayDebounce.Tick += delegate
            {
                _displayDebounce.Stop();
                AutoRestoreMatchingTopology();
            };
        }

        public event Action Changed;

        public bool DoubleClickHide { get; private set; }
        public bool AutoRestoreOnTopologyChange { get; private set; }
        public bool RestoreOnExit { get; private set; }

        public bool Available
        {
            get { return DesktopHost.FindIconListView() != IntPtr.Zero; }
        }

        public bool IconsVisible
        {
            get
            {
                IntPtr lv = DesktopHost.FindIconListView();
                if (lv == IntPtr.Zero) return true;
                return Native.IsWindowVisible(lv);
            }
        }

        public List<IconSnapshot> Snapshots
        {
            get { return new List<IconSnapshot>(_snapshots); }
        }

        public void Configure(bool doubleClickHide, bool autoRestore, bool restoreOnExit)
        {
            DoubleClickHide = doubleClickHide;
            AutoRestoreOnTopologyChange = autoRestore;
            RestoreOnExit = restoreOnExit;

            SyncMouseHook();
            SyncDisplayListener();
            SyncProcessExit();
        }

        private void SyncProcessExit()
        {
            if (_processExitHandler == null && (DoubleClickHide || _hiddenByUs))
            {
                _processExitHandler = delegate { RestoreVisibleOnExit(); };
                AppDomain.CurrentDomain.ProcessExit += _processExitHandler;
            }
        }

        public bool SetVisible(bool visible, string origin)
        {
            IntPtr lv = DesktopHost.FindIconListView();
            if (lv == IntPtr.Zero)
            {
                Log.Write("icons: no desktop SysListView32 found (" + (origin ?? "unknown") + ")");
                return false;
            }

            Native.ShowWindow(lv, visible ? Native.SW_SHOW : Native.SW_HIDE);
            _hiddenByUs = !visible;
            SyncProcessExit();
            Log.Write("icons: visible -> " + (visible ? "shown" : "hidden") + " (" + (origin ?? "panel") + ")");
            if (Changed != null) Changed();
            return true;
        }

        public bool Toggle(string origin)
        {
            return SetVisible(!IconsVisible, origin);
        }

        public object[] PanelSnapshotsPayload()
        {
            string currentTopo = CurrentTopologyKey();
            List<object> list = new List<object>();
            for (int i = _snapshots.Count - 1; i >= 0; i--)
            {
                IconSnapshot s = _snapshots[i];
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["id"] = s.Id;
                d["name"] = s.Name;
                d["topologyKey"] = s.TopologyKey;
                d["screenCount"] = s.ScreenCount;
                d["count"] = s.Items.Count;
                d["savedAt"] = s.SavedAt;
                d["matchesCurrent"] = string.Equals(s.TopologyKey, currentTopo, StringComparison.Ordinal);
                list.Add(d);
            }
            return list.ToArray();
        }

        public bool SaveSnapshot(string name, out IconSnapshot created, out string message)
        {
            created = null;
            IntPtr lv = DesktopHost.FindIconListView();
            if (lv == IntPtr.Zero)
            {
                message = "找不到桌面图标列表（Explorer 桌面未挂载）";
                return false;
            }

            List<IconPos> live = ReadLiveIcons(lv);
            if (live == null)
            {
                message = "读取桌面图标坐标失败（详见日志）";
                return false;
            }

            WF.Screen[] screens = WF.Screen.AllScreens;
            string topo = CurrentTopologyKey();
            string cleanName = (name ?? "").Trim();
            if (cleanName.Length == 0)
            {
                cleanName = DateTime.Now.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)
                            + " · " + (screens.Length > 1 ? screens.Length + "屏" : screens[0].Bounds.Width + "x" + screens[0].Bounds.Height);
            }

            IconSnapshot snap = new IconSnapshot();
            snap.Id = "snap-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture)
                      + "-" + (_snapshots.Count + 1).ToString(CultureInfo.InvariantCulture);
            snap.Name = cleanName;
            snap.TopologyKey = topo;
            snap.ScreenCount = screens.Length;
            snap.SavedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
            snap.Items = live;

            _snapshots.Add(snap);
            if (!IconLayoutStore.Save(_storePath, _snapshots))
            {
                _snapshots.Remove(snap);
                message = "保存图标布局文件失败（详见日志）";
                return false;
            }

            created = snap;
            message = "已保存「" + snap.Name + "」（" + snap.Items.Count + " 个图标）";
            Log.Write("icons: snapshot saved id=" + snap.Id + " count=" + snap.Items.Count + " topo=" + topo);
            if (Changed != null) Changed();
            return true;
        }

        public bool DeleteSnapshot(string id, out string message)
        {
            for (int i = 0; i < _snapshots.Count; i++)
            {
                if (string.Equals(_snapshots[i].Id, id, StringComparison.Ordinal))
                {
                    IconSnapshot removed = _snapshots[i];
                    _snapshots.RemoveAt(i);
                    IconLayoutStore.Save(_storePath, _snapshots);
                    message = "已删除快照「" + removed.Name + "」";
                    Log.Write("icons: snapshot deleted id=" + removed.Id);
                    if (Changed != null) Changed();
                    return true;
                }
            }
            message = "找不到要删除的快照";
            return false;
        }

        public bool RestoreSnapshot(string id, out int movedCount, out int totalCount, out string message)
        {
            movedCount = 0;
            totalCount = 0;
            IconSnapshot target = null;
            foreach (IconSnapshot s in _snapshots)
            {
                if (string.Equals(s.Id, id, StringComparison.Ordinal)) { target = s; break; }
            }
            if (target == null)
            {
                message = "找不到这个桌面图标快照";
                return false;
            }

            IntPtr lv = DesktopHost.FindIconListView();
            if (lv == IntPtr.Zero)
            {
                message = "找不到桌面图标列表（Explorer 桌面未挂载）";
                return false;
            }

            int style = Native.GetWindowLong(lv, Native.GWL_STYLE);
            if ((style & Native.LVS_AUTOARRANGE) != 0)
            {
                message = "桌面已开启「自动排列图标」，系统会立即弹回位置；请先右键桌面 → 查看 → 取消勾选「自动排列图标」";
                Log.Write("icons: restore aborted (LVS_AUTOARRANGE is active)");
                return false;
            }

            List<IconPos> live = ReadLiveIcons(lv);
            if (live == null)
            {
                message = "读取当前桌面图标失败";
                return false;
            }

            totalCount = live.Count;
            List<IconRestoreMove> moves = IconLayoutStore.MatchRestorePlan(live, target.Items);
            if (moves.Count == 0)
            {
                message = "没有匹配到可恢复的图标";
                return false;
            }

            uint pid;
            Native.GetWindowThreadProcessId(lv, out pid);
            if (pid == 0)
            {
                message = "无法定位 Explorer 进程";
                return false;
            }

            IntPtr hProc = Native.OpenProcess(
                Native.PROCESS_VM_OPERATION | Native.PROCESS_VM_READ | Native.PROCESS_VM_WRITE, false, pid);
            if (hProc == IntPtr.Zero)
            {
                message = "无权访问桌面图标进程（错误 " + Marshal.GetLastWin32Error() + "）";
                return false;
            }

            IntPtr remotePt = IntPtr.Zero;
            IntPtr localPt = IntPtr.Zero;
            bool redrawPaused = false;
            try
            {
                int ptSize = Marshal.SizeOf(typeof(POINT));
                remotePt = Native.VirtualAllocEx(hProc, IntPtr.Zero, (UIntPtr)ptSize,
                    Native.MEM_COMMIT | Native.MEM_RESERVE, Native.PAGE_READWRITE);
                if (remotePt == IntPtr.Zero)
                {
                    message = "分配桌面图标坐标缓冲区失败";
                    return false;
                }
                localPt = Marshal.AllocHGlobal(ptSize);

                Native.SendMessage(lv, Native.WM_SETREDRAW, IntPtr.Zero, IntPtr.Zero);
                redrawPaused = true;

                foreach (IconRestoreMove move in moves)
                {
                    POINT pt = new POINT();
                    pt.X = move.X;
                    pt.Y = move.Y;
                    Marshal.StructureToPtr(pt, localPt, false);
                    UIntPtr written;
                    if (Native.WriteProcessMemory(hProc, remotePt, localPt, (UIntPtr)ptSize, out written))
                    {
                        Native.SendMessage(lv, Native.LVM_SETITEMPOSITION32, new IntPtr(move.Index), remotePt);
                        movedCount++;
                    }
                }
            }
            finally
            {
                if (redrawPaused)
                {
                    Native.SendMessage(lv, Native.WM_SETREDRAW, new IntPtr(1), IntPtr.Zero);
                    Native.RedrawWindow(lv, IntPtr.Zero, IntPtr.Zero, Native.RDW_INVALIDATE | Native.RDW_UPDATENOW);
                }
                if (localPt != IntPtr.Zero) Marshal.FreeHGlobal(localPt);
                if (remotePt != IntPtr.Zero) Native.VirtualFreeEx(hProc, remotePt, UIntPtr.Zero, Native.MEM_RELEASE);
                Native.CloseHandle(hProc);
            }

            message = "已恢复「" + target.Name + "」：" + movedCount + " / " + totalCount + " 个图标已归位";
            Log.Write("icons: snapshot restored id=" + target.Id + " moved=" + movedCount + "/" + totalCount);
            return true;
        }

        private List<IconPos> ReadLiveIcons(IntPtr lv)
        {
            int count = Native.SendMessage(lv, Native.LVM_GETITEMCOUNT, IntPtr.Zero, IntPtr.Zero).ToInt32();
            List<IconPos> result = new List<IconPos>();
            if (count <= 0) return result;

            uint pid;
            Native.GetWindowThreadProcessId(lv, out pid);
            if (pid == 0) return null;

            IntPtr hProc = Native.OpenProcess(
                Native.PROCESS_VM_OPERATION | Native.PROCESS_VM_READ | Native.PROCESS_VM_WRITE, false, pid);
            if (hProc == IntPtr.Zero)
            {
                Log.Write("icons: OpenProcess failed err=" + Marshal.GetLastWin32Error());
                return null;
            }

            const int MaxChars = 260;
            int itemSize = Marshal.SizeOf(typeof(LVITEMW));
            int ptSize = Marshal.SizeOf(typeof(POINT));
            int textBytes = MaxChars * 2;
            int totalBytes = itemSize + textBytes + ptSize;

            IntPtr remote = IntPtr.Zero;
            IntPtr localItem = IntPtr.Zero;
            try
            {
                remote = Native.VirtualAllocEx(hProc, IntPtr.Zero, (UIntPtr)totalBytes,
                    Native.MEM_COMMIT | Native.MEM_RESERVE, Native.PAGE_READWRITE);
                if (remote == IntPtr.Zero)
                {
                    Log.Write("icons: VirtualAllocEx failed err=" + Marshal.GetLastWin32Error());
                    return null;
                }

                IntPtr remoteText = new IntPtr(remote.ToInt64() + itemSize);
                IntPtr remotePt = new IntPtr(remote.ToInt64() + itemSize + textBytes);
                localItem = Marshal.AllocHGlobal(itemSize);
                byte[] textBuf = new byte[textBytes];
                byte[] ptBuf = new byte[ptSize];

                for (int i = 0; i < count; i++)
                {
                    LVITEMW item = new LVITEMW();
                    item.mask = Native.LVIF_TEXT;
                    item.iItem = i;
                    item.iSubItem = 0;
                    item.pszText = remoteText;
                    item.cchTextMax = MaxChars;
                    Marshal.StructureToPtr(item, localItem, false);

                    UIntPtr written;
                    Native.WriteProcessMemory(hProc, remote, localItem, (UIntPtr)itemSize, out written);
                    Native.SendMessage(lv, Native.LVM_GETITEMTEXTW, new IntPtr(i), remote);

                    UIntPtr bytesRead;
                    string label = "";
                    if (Native.ReadProcessMemory(hProc, remoteText, textBuf, (UIntPtr)textBytes, out bytesRead))
                    {
                        label = Encoding.Unicode.GetString(textBuf);
                        int nul = label.IndexOf('\0');
                        if (nul >= 0) label = label.Substring(0, nul);
                    }

                    Native.SendMessage(lv, Native.LVM_GETITEMPOSITION, new IntPtr(i), remotePt);
                    int x = 0, y = 0;
                    if (Native.ReadProcessMemory(hProc, remotePt, ptBuf, (UIntPtr)ptSize, out bytesRead))
                    {
                        x = BitConverter.ToInt32(ptBuf, 0);
                        y = BitConverter.ToInt32(ptBuf, 4);
                    }
                    result.Add(new IconPos(label, x, y));
                }
            }
            finally
            {
                if (localItem != IntPtr.Zero) Marshal.FreeHGlobal(localItem);
                if (remote != IntPtr.Zero) Native.VirtualFreeEx(hProc, remote, UIntPtr.Zero, Native.MEM_RELEASE);
                Native.CloseHandle(hProc);
            }
            return result;
        }

        private static int HitTestDesktopIcon(IntPtr lv, POINT screenPt)
        {
            if (lv == IntPtr.Zero) return -1;
            POINT clientPt = screenPt;
            if (!Native.ScreenToClient(lv, ref clientPt)) return -1;

            uint pid;
            Native.GetWindowThreadProcessId(lv, out pid);
            if (pid == 0) return -1;

            IntPtr hProc = Native.OpenProcess(
                Native.PROCESS_VM_OPERATION | Native.PROCESS_VM_READ | Native.PROCESS_VM_WRITE, false, pid);
            if (hProc == IntPtr.Zero) return -1;

            int htSize = Marshal.SizeOf(typeof(LVHITTESTINFO));
            IntPtr remote = IntPtr.Zero;
            IntPtr local = IntPtr.Zero;
            try
            {
                remote = Native.VirtualAllocEx(hProc, IntPtr.Zero, (UIntPtr)htSize,
                    Native.MEM_COMMIT | Native.MEM_RESERVE, Native.PAGE_READWRITE);
                if (remote == IntPtr.Zero) return -1;
                local = Marshal.AllocHGlobal(htSize);

                LVHITTESTINFO info = new LVHITTESTINFO();
                info.pt = clientPt;
                info.iItem = -1;
                Marshal.StructureToPtr(info, local, false);

                UIntPtr written;
                Native.WriteProcessMemory(hProc, remote, local, (UIntPtr)htSize, out written);
                return Native.SendMessage(lv, Native.LVM_HITTEST, IntPtr.Zero, remote).ToInt32();
            }
            finally
            {
                if (local != IntPtr.Zero) Marshal.FreeHGlobal(local);
                if (remote != IntPtr.Zero) Native.VirtualFreeEx(hProc, remote, UIntPtr.Zero, Native.MEM_RELEASE);
                Native.CloseHandle(hProc);
            }
        }

        // ---------------------------------------------------------------- double-click detector

        private void SyncMouseHook()
        {
            if (_disposed || !DoubleClickHide)
            {
                StopMouseHook();
                return;
            }
            if (_hookThread != null) return;

            _hasLastClick = false;
            uint dbl = Native.GetDoubleClickTime();
            _dblMs = dbl == 0 ? 500 : dbl;
            _maxDx = Math.Max(8, Native.GetSystemMetrics(Native.SM_CXDOUBLECLK));
            _maxDy = Math.Max(8, Native.GetSystemMetrics(Native.SM_CYDOUBLECLK));
            ManualResetEvent started = new ManualResetEvent(false);
            _hookThread = new Thread(delegate()
            {
                _hookThreadId = Native.GetCurrentThreadId();
                _mouseProc = OnLowLevelMouse;
                using (Process cur = Process.GetCurrentProcess())
                using (ProcessModule mod = cur.MainModule)
                {
                    IntPtr hMod = Native.GetModuleHandle(mod == null ? null : mod.ModuleName);
                    _mouseHook = Native.SetWindowsHookEx(Native.WH_MOUSE_LL, _mouseProc, hMod, 0);
                }
                if (_mouseHook != IntPtr.Zero) Log.Write("icons: dblclick hook installed");
                else Log.Write("icons: dblclick SetWindowsHookEx failed err=" + Marshal.GetLastWin32Error());
                started.Set();

                MSG msg;
                while (Native.GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
                {
                    Native.TranslateMessage(ref msg);
                    Native.DispatchMessage(ref msg);
                }

                if (_mouseHook != IntPtr.Zero)
                {
                    Native.UnhookWindowsHookEx(_mouseHook);
                    _mouseHook = IntPtr.Zero;
                    Log.Write("icons: dblclick hook removed");
                }
                _mouseProc = null;
                _hookThreadId = 0;
            });
            _hookThread.IsBackground = true;
            _hookThread.Name = "penguin-desktop-dblclick";
            _hookThread.Start();
            started.WaitOne(1000);
            started.Dispose();
        }

        private void StopMouseHook()
        {
            Thread t = _hookThread;
            uint tid = _hookThreadId;
            _hookThread = null;
            if (t == null) return;
            if (tid != 0) Native.PostThreadMessage(tid, Native.WM_QUIT, IntPtr.Zero, IntPtr.Zero);
            try { t.Join(500); }
            catch (Exception) { }
        }

        private IntPtr OnLowLevelMouse(int nCode, IntPtr wParam, IntPtr lParam)
        {
            try
            {
                if (nCode >= 0 && wParam == (IntPtr)Native.WM_LBUTTONDOWN && lParam != IntPtr.Zero)
                {
                    MSLLHOOKSTRUCT ms = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                    int now = Environment.TickCount;

                    if (_hasLastClick
                        && unchecked((uint)(now - _lastClickTick)) <= _dblMs
                        && Math.Abs(ms.pt.X - _lastClickPt.X) <= _maxDx
                        && Math.Abs(ms.pt.Y - _lastClickPt.Y) <= _maxDy)
                    {
                        _hasLastClick = false;
                        POINT clickPt = ms.pt;
                        _dispatcher.BeginInvoke((Action)delegate { OnDoubleClickAt(clickPt); });
                    }
                    else
                    {
                        _hasLastClick = true;
                        _lastClickTick = now;
                        _lastClickPt = ms.pt;
                    }
                }
            }
            catch (Exception) { }
            return Native.CallNextHookEx(_mouseHook, nCode, wParam, lParam);
        }

        private void OnDoubleClickAt(POINT pt)
        {
            if (!DoubleClickHide || _disposed) return;
            if ((Native.GetAsyncKeyState(Native.VK_CONTROL) & 0x8000) != 0
                || (Native.GetAsyncKeyState(Native.VK_SHIFT) & 0x8000) != 0
                || (Native.GetAsyncKeyState(Native.VK_MENU) & 0x8000) != 0)
                return;

            IntPtr hit = Native.WindowFromPoint(pt);
            if (hit == IntPtr.Zero) return;

            IntPtr root = Native.GetAncestor(hit, Native.GA_ROOT);
            string cls = Native.ClassOf(hit);
            string rootCls = root != IntPtr.Zero ? Native.ClassOf(root) : "";
            if (rootCls == "Shell_TrayWnd" || rootCls == "Shell_SecondaryTrayWnd") return;

            IntPtr lv = DesktopHost.FindIconListView();
            IntPtr defView = DesktopHost.FindDefView();
            IntPtr progman = DesktopHost.Progman;
            IntPtr defRoot = defView != IntPtr.Zero ? Native.GetAncestor(defView, Native.GA_ROOT) : IntPtr.Zero;

            uint hitPid;
            Native.GetWindowThreadProcessId(hit, out hitPid);
            bool ownHit = hitPid == (uint)Process.GetCurrentProcess().Id;

            bool onDesktop = (lv != IntPtr.Zero && hit == lv)
                || (defView != IntPtr.Zero && hit == defView)
                || (progman != IntPtr.Zero && (hit == progman || root == progman))
                || (defRoot != IntPtr.Zero && root == defRoot)
                || cls == "WorkerW" || cls == "SHELLDLL_DefView" || cls == "Progman"
                || (rootCls == "WorkerW" && (ownHit || Native.FindWindowEx(root, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero));
            if (!onDesktop)
            {
                if (ownHit)
                {
                    Log.Write("icons: dblclick ignored (own window hit=" + hit.ToString("X")
                              + " cls=" + cls + " root=" + root.ToString("X") + " rootCls=" + rootCls + ")");
                }
                return;
            }

            if (lv != IntPtr.Zero && Native.IsWindowVisible(lv))
            {
                if (HitTestDesktopIcon(lv, pt) != -1) return;
            }
            Toggle("dblclick");
        }

        // ---------------------------------------------------------------- topology auto-restore

        private void SyncDisplayListener()
        {
            if (!_disposed && AutoRestoreOnTopologyChange && !_displayHooked)
            {
                SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
                _displayHooked = true;
                Log.Write("icons: display topology watcher on");
            }
            else if ((!AutoRestoreOnTopologyChange || _disposed) && _displayHooked)
            {
                SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
                _displayHooked = false;
                _displayDebounce.Stop();
                Log.Write("icons: display topology watcher off");
            }
        }

        private void OnDisplaySettingsChanged(object sender, EventArgs e)
        {
            if (!AutoRestoreOnTopologyChange || _disposed) return;
            _dispatcher.BeginInvoke((Action)delegate
            {
                if (!AutoRestoreOnTopologyChange || _disposed) return;
                _displayDebounce.Stop();
                _displayDebounce.Start();
            });
        }

        private void AutoRestoreMatchingTopology()
        {
            if (!AutoRestoreOnTopologyChange || _disposed) return;
            string topo = CurrentTopologyKey();
            for (int i = _snapshots.Count - 1; i >= 0; i--)
            {
                if (string.Equals(_snapshots[i].TopologyKey, topo, StringComparison.Ordinal))
                {
                    int moved, total;
                    string msg;
                    RestoreSnapshot(_snapshots[i].Id, out moved, out total, out msg);
                    return;
                }
            }
        }

        public static string CurrentTopologyKey()
        {
            WF.Screen[] screens = WF.Screen.AllScreens;
            Rectangle[] bounds = new Rectangle[screens.Length];
            for (int i = 0; i < screens.Length; i++) bounds[i] = screens[i].Bounds;
            return IconLayoutStore.ComputeTopologyKey(bounds);
        }

        private void RestoreVisibleOnExit()
        {
            if (_hiddenByUs && RestoreOnExit)
            {
                IntPtr lv = DesktopHost.FindIconListView();
                if (lv != IntPtr.Zero)
                {
                    Native.ShowWindow(lv, Native.SW_SHOW);
                    Log.Write("icons: restored visible on exit");
                }
                _hiddenByUs = false;
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            StopMouseHook();
            SyncDisplayListener();
            RestoreVisibleOnExit();
            if (_processExitHandler != null)
            {
                AppDomain.CurrentDomain.ProcessExit -= _processExitHandler;
                _processExitHandler = null;
            }
        }
    }
}

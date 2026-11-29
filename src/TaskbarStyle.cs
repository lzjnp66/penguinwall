using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Text;
using System.Threading;
using System.Windows.Threading;
using Microsoft.Win32;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>
    /// Taskbar appearance controller (M40): applies DWM accent policies to
    /// Shell_TrayWnd / Shell_SecondaryTrayWnd via SetWindowCompositionAttribute, attaches a
    /// lightweight XAML Diagnostics TAP on Win11 22H2+ so TaskbarFrame's BackgroundFill /
    /// BackgroundStroke no longer occlude clear/tint effects, guards against resets with
    /// out-of-context SetWinEventHook + lightweight timer, and guarantees full restoration on
    /// disable or exit. Zero overhead and zero attachment while taskbar_mode=off.
    /// </summary>
    internal sealed class TaskbarStyle : IDisposable
    {
        private static readonly Guid TapClsid = new Guid("9D84B2C1-5E7A-4F13-9B22-714E8AC35619");
        private const string TapShmName = "Local\\PenguinWall2.TaskbarTap.State.v1";
        private const string TapWakeName = "Local\\PenguinWall2.TaskbarTap.Wake.v1";
        private const uint TapMagic = 0x50575431u;
        private const uint TapVersion = 1u;

        private readonly Dispatcher _dispatcher;
        private readonly DispatcherTimer _guard;
        private readonly HashSet<IntPtr> _touched = new HashSet<IntPtr>();
        private readonly List<IntPtr> _hooks = new List<IntPtr>();
        private Native.WinEventDelegate _winEventDelegate;
        private EventHandler _processExitHandler;
        private bool _locked;
        private bool _missingLogged;
        private string _lastStateLog = "";
        private string _moodHex = "";
        private string _wallpaperHex = "";
        private bool _wasActivated;
        private bool _disposed;

        private MemoryMappedFile _tapMap;
        private MemoryMappedViewAccessor _tapView;
        private EventWaitHandle _tapWake;
        private uint _tapAttachedPid;
        private uint _tapSeq;
        private bool _tapMissingDllLogged;
        private bool _tapAttachFailedLogged;
        private string _lastTapDiag = "";

        public TaskbarStyle(Dispatcher dispatcher)
        {
            _dispatcher = dispatcher;
            Mode = "off";
            Dynamic = true;
            MaxMode = "acrylic";
            Tint = "off";

            _guard = new DispatcherTimer(DispatcherPriority.Background, dispatcher);
            _guard.Interval = TimeSpan.FromMilliseconds(500);
            _guard.Tick += delegate { if (!_locked) ApplyNow(); };
        }

        public string Mode { get; private set; }
        public bool Dynamic { get; private set; }
        public string MaxMode { get; private set; }
        public string Tint { get; private set; }

        public bool Active { get { return Mode != "off"; } }

        public static string NormalizeMode(string raw)
        {
            string value = (raw ?? "").Trim().ToLowerInvariant();
            if (value == "" || value == "off") return "off";
            if (value == "clear" || value == "blur" || value == "acrylic") return value;
            Log.Write("taskbar: warn taskbar_mode=" + raw + " not in whitelist off/clear/blur/acrylic, falling back to off");
            return "off";
        }

        public static string NormalizeMaxMode(string raw)
        {
            string value = (raw ?? "").Trim().ToLowerInvariant();
            if (value == "" || value == "acrylic") return "acrylic";
            if (value == "default" || value == "keep") return value;
            Log.Write("taskbar: warn taskbar_max_mode=" + raw + " not in whitelist acrylic/default/keep, falling back to acrylic");
            return "acrylic";
        }

        public static string NormalizeTint(string raw)
        {
            string value = (raw ?? "").Trim().ToLowerInvariant();
            if (value == "" || value == "off") return "off";
            if (value == "mood" || value == "wallpaper") return value;
            Log.Write("taskbar: warn taskbar_tint=" + raw + " not in whitelist off/mood/wallpaper, falling back to off");
            return "off";
        }

        public void Configure(string mode, bool dynamic, string maxMode, string tint)
        {
            string nextMode = NormalizeMode(mode);
            bool nextDynamic = dynamic;
            string nextMax = NormalizeMaxMode(maxMode);
            string nextTint = NormalizeTint(tint);

            Mode = nextMode;
            Dynamic = nextDynamic;
            MaxMode = nextMax;
            Tint = nextTint;

            if (Mode == "off")
            {
                Restore();
                return;
            }

            EnsureHooks();
            ApplyNow();
        }

        public void SetMoodColor(string hex)
        {
            string next = (hex ?? "").Trim();
            if (string.Equals(_moodHex, next, StringComparison.OrdinalIgnoreCase)) return;
            _moodHex = next;
            if (Active && Tint == "mood") ApplyNow();
        }

        public void SetWallpaperColor(string hex)
        {
            string next = (hex ?? "").Trim();
            if (string.Equals(_wallpaperHex, next, StringComparison.OrdinalIgnoreCase)) return;
            _wallpaperHex = next;
            if (Active && Tint == "wallpaper") ApplyNow();
        }

        public void SetLocked(bool locked)
        {
            _locked = locked;
            if (!Active) return;
            if (locked)
            {
                if (_guard.IsEnabled) _guard.Stop();
            }
            else
            {
                if (!_guard.IsEnabled) _guard.Start();
                ApplyNow();
            }
        }

        private void EnsureHooks()
        {
            if (_disposed || !Active) return;
            _wasActivated = true;

            if (_processExitHandler == null)
            {
                _processExitHandler = delegate { Restore(); };
                AppDomain.CurrentDomain.ProcessExit += _processExitHandler;
            }

            if (_hooks.Count == 0)
            {
                _winEventDelegate = OnWinEvent;
                uint flags = Native.WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS;
                IntPtr h1 = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND,
                    IntPtr.Zero, _winEventDelegate, 0, 0, flags);
                IntPtr h2 = Native.SetWinEventHook(Native.EVENT_SYSTEM_MOVESIZEEND, Native.EVENT_SYSTEM_MOVESIZEEND,
                    IntPtr.Zero, _winEventDelegate, 0, 0, flags);
                IntPtr h3 = Native.SetWinEventHook(Native.EVENT_SYSTEM_MINIMIZESTART, Native.EVENT_SYSTEM_MINIMIZEEND,
                    IntPtr.Zero, _winEventDelegate, 0, 0, flags);
                if (h1 != IntPtr.Zero) _hooks.Add(h1);
                if (h2 != IntPtr.Zero) _hooks.Add(h2);
                if (h3 != IntPtr.Zero) _hooks.Add(h3);
                if (_hooks.Count > 0) Log.Write("taskbar: win-event hook installed (" + _hooks.Count + " ranges)");
            }

            if (!_locked && !_guard.IsEnabled) _guard.Start();
        }

        private void OnWinEvent(IntPtr hWinEventHook, uint eventType, IntPtr hwnd,
            int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
        {
            if (!Active || _disposed) return;
            _dispatcher.BeginInvoke((Action)delegate
            {
                if (Active && !_disposed && !_locked) ApplyNow();
            });
        }

        public void ApplyNow()
        {
            if (!Active || _disposed) return;

            List<IntPtr> bars = FindTaskbars();
            if (bars.Count == 0)
            {
                if (!_missingLogged)
                {
                    _missingLogged = true;
                    Log.Write("taskbar: no Shell_TrayWnd found");
                }
                return;
            }
            _missingLogged = false;

            bool startOpen = Dynamic && IsStartOrSearchForeground();
            string tintHex = Tint == "mood" ? _moodHex : (Tint == "wallpaper" ? _wallpaperHex : "");
            string primaryEffective = null;
            bool wantTapTransparent = false;
            bool allWcaOk = true;

            foreach (IntPtr hwnd in bars)
            {
                bool obstructed = false;
                if (Dynamic)
                {
                    if (startOpen)
                    {
                        obstructed = true;
                    }
                    else
                    {
                        WF.Screen screen = null;
                        try { screen = WF.Screen.FromHandle(hwnd); }
                        catch (Exception) { screen = WF.Screen.PrimaryScreen; }
                        obstructed = HasMaximizedWindowOnScreen(screen);
                    }
                }

                string effective = EffectiveMode(Mode, Dynamic, MaxMode, obstructed);
                if (primaryEffective == null) primaryEffective = effective;
                if (effective == "clear" || effective == "blur" || effective == "acrylic")
                    wantTapTransparent = true;
                AccentPolicy policy = BuildPolicy(effective, tintHex);
                if (!Native.TrySetWindowCompositionAttribute(hwnd, policy)) allWcaOk = false;
                _touched.Add(hwnd);
            }

            SyncTapState(bars[0], wantTapTransparent);

            string logKey = (primaryEffective ?? Mode) + "|" + Tint + "|" + tintHex + "|" + bars.Count + "|" + (allWcaOk ? "1" : "0");
            if (logKey != _lastStateLog)
            {
                _lastStateLog = logKey;
                Log.Write("taskbar: applied mode=" + (primaryEffective ?? Mode)
                          + " (desktop=" + Mode + ", dynamic=" + (Dynamic ? "1" : "0") + ", max=" + MaxMode + ")"
                          + (string.IsNullOrEmpty(tintHex) ? "" : " tint=" + tintHex)
                          + " taskbars=" + bars.Count
                          + (allWcaOk ? "" : " wca=failed"));
            }
        }

        private static bool IsWin11XamlTaskbar()
        {
            try
            {
                object raw = Registry.GetValue(
                    @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion",
                    "CurrentBuildNumber", "0");
                int build;
                if (int.TryParse(Convert.ToString(raw, CultureInfo.InvariantCulture), out build))
                    return build >= 22621;
            }
            catch (Exception) { }
            return false;
        }

        private bool EnsureTapIpc()
        {
            try
            {
                if (_tapMap == null)
                    _tapMap = MemoryMappedFile.CreateOrOpen(TapShmName, 512);
                if (_tapView == null)
                    _tapView = _tapMap.CreateViewAccessor(0, 512);
                if (_tapWake == null)
                    _tapWake = new EventWaitHandle(false, EventResetMode.AutoReset, TapWakeName);
                if (_tapView.ReadUInt32(0) != TapMagic || _tapView.ReadUInt32(4) != TapVersion)
                {
                    byte[] zeros = new byte[512];
                    _tapView.WriteArray(0, zeros, 0, zeros.Length);
                    _tapView.Write(0, TapMagic);
                    _tapView.Write(4, TapVersion);
                }
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("taskbar: xaml tap ipc failed: " + ex.Message);
                return false;
            }
        }

        private void WriteTapDesired(bool transparent)
        {
            if (!EnsureTapIpc()) return;
            _tapView.Write(8, (uint)Process.GetCurrentProcess().Id);
            _tapView.Write(12, transparent ? 1u : 0u);
            _tapView.Write(16, ++_tapSeq);
            if (_tapWake != null) _tapWake.Set();
        }

        private static string StageTapDll(string srcPath)
        {
            try
            {
                FileInfo info = new FileInfo(srcPath);
                if (!info.Exists) return null;
                string tempDir = CoreSidecar.TempFolder;
                Directory.CreateDirectory(tempDir);
                string stagedName = "PenguinTaskbarTap-"
                    + info.Length.ToString("x", CultureInfo.InvariantCulture) + "-"
                    + info.LastWriteTimeUtc.Ticks.ToString("x", CultureInfo.InvariantCulture) + ".dll";
                string stagedPath = Path.Combine(tempDir, stagedName);
                foreach (string old in Directory.GetFiles(tempDir, "PenguinTaskbarTap-*.dll"))
                {
                    if (!string.Equals(old, stagedPath, StringComparison.OrdinalIgnoreCase))
                    {
                        try { File.Delete(old); }
                        catch (Exception) { }
                    }
                }
                if (!File.Exists(stagedPath)) File.Copy(srcPath, stagedPath, true);
                return stagedPath;
            }
            catch (Exception ex)
            {
                Log.Write("taskbar: xaml tap stage copy failed (" + ex.Message + "), using source dll");
                return srcPath;
            }
        }

        private void SyncTapState(IntPtr primaryBar, bool transparent)
        {
            if (!IsWin11XamlTaskbar() || primaryBar == IntPtr.Zero) return;

            uint explorerPid;
            Native.GetWindowThreadProcessId(primaryBar, out explorerPid);
            if (explorerPid == 0) return;

            WriteTapDesired(transparent);
            if (_tapView == null) return;

            uint liveTapPid = _tapView.ReadUInt32(20);
            uint liveReady = _tapView.ReadUInt32(24);

            if (liveReady != 1u || liveTapPid != explorerPid)
            {
                if (_tapAttachedPid != explorerPid)
                {
                    string srcDll = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PenguinTaskbarTap.dll");
                    if (!File.Exists(srcDll))
                    {
                        if (!_tapMissingDllLogged)
                        {
                            _tapMissingDllLogged = true;
                            Log.Write("taskbar: Win11 XAML TAP dll missing (" + srcDll + "), using WCA only");
                        }
                        return;
                    }
                    _tapMissingDllLogged = false;

                    string stagedDll = StageTapDll(srcDll);
                    if (string.IsNullOrEmpty(stagedDll)) return;

                    int hr = -1;
                    string usedEp = "";
                    for (int ep = 1; ep <= 16; ep++)
                    {
                        string epName = "VisualDiagConnection" + ep.ToString(CultureInfo.InvariantCulture);
                        Guid clsid = TapClsid;
                        hr = Native.InitializeXamlDiagnosticsEx(epName, explorerPid, "", stagedDll, ref clsid, "");
                        if (hr >= 0)
                        {
                            usedEp = epName;
                            break;
                        }
                    }

                    if (hr >= 0)
                    {
                        _tapAttachedPid = explorerPid;
                        _tapAttachFailedLogged = false;
                        Log.Write("taskbar: xaml tap attached pid=" + explorerPid
                                  + " ep=" + usedEp + " hr=0x" + hr.ToString("X8", CultureInfo.InvariantCulture));
                        WriteTapDesired(transparent);
                    }
                    else if (!_tapAttachFailedLogged)
                    {
                        _tapAttachFailedLogged = true;
                        Log.Write("taskbar: xaml tap attach failed pid=" + explorerPid
                                  + " hr=0x" + hr.ToString("X8", CultureInfo.InvariantCulture));
                    }
                }
            }
            else
            {
                _tapAttachedPid = explorerPid;
            }

            uint applied = _tapView.ReadUInt32(28);
            uint matched = _tapView.ReadUInt32(32);
            int lastHr = _tapView.ReadInt32(36);
            string elems = ReadTapMatchedNames();
            string diag = liveReady + "|" + applied + "|" + matched + "|" + lastHr + "|" + elems;
            if (diag != _lastTapDiag && (liveReady == 1u || matched > 0u || elems.Length > 0))
            {
                _lastTapDiag = diag;
                Log.Write("taskbar: xaml tap state ready=" + liveReady + " applied=" + applied
                          + " matched=" + matched + " lastHr=0x" + lastHr.ToString("X8", CultureInfo.InvariantCulture)
                          + (elems.Length == 0 ? "" : " elems=" + elems));
            }
        }

        private string ReadTapMatchedNames()
        {
            if (_tapView == null) return "";
            byte[] buf = new byte[256];
            _tapView.ReadArray(40, buf, 0, buf.Length);
            int len = 0;
            while (len < buf.Length && buf[len] != 0) len++;
            return len == 0 ? "" : Encoding.ASCII.GetString(buf, 0, len);
        }

        public void Restore()
        {
            bool hadHooks = _guard.IsEnabled || _hooks.Count > 0;
            if (_guard.IsEnabled) _guard.Stop();
            if (_hooks.Count > 0)
            {
                foreach (IntPtr hook in _hooks)
                {
                    try { Native.UnhookWinEvent(hook); }
                    catch (Exception) { }
                }
                _hooks.Clear();
                _winEventDelegate = null;
                Log.Write("taskbar: win-event hook removed");
            }

            if (!_wasActivated && !hadHooks && _touched.Count == 0)
            {
                _lastStateLog = "";
                return;
            }

            if (_tapView != null)
            {
                WriteTapDesired(false);
                Thread.Sleep(40);
            }
            _tapAttachedPid = 0;
            _lastTapDiag = "";

            List<IntPtr> targets = new List<IntPtr>(_touched);
            foreach (IntPtr bar in FindTaskbars())
            {
                if (!targets.Contains(bar)) targets.Add(bar);
            }

            AccentPolicy offPolicy = BuildPolicy("off", null);
            int restoredCount = 0;
            foreach (IntPtr hwnd in targets)
            {
                if (hwnd == IntPtr.Zero || !Native.IsWindow(hwnd)) continue;
                Native.TrySetWindowCompositionAttribute(hwnd, offPolicy);
                Native.SendNotifyMessage(hwnd, Native.WM_THEMECHANGED, IntPtr.Zero, IntPtr.Zero);
                Native.RedrawWindow(hwnd, IntPtr.Zero, IntPtr.Zero,
                    Native.RDW_INVALIDATE | Native.RDW_UPDATENOW | Native.RDW_ALLCHILDREN);
                restoredCount++;
            }

            Log.Write("taskbar: restored (" + restoredCount + " taskbar(s))");
            _touched.Clear();
            _lastStateLog = "";
            _wasActivated = false;
        }

        public static string EffectiveMode(string desktopMode, bool dynamic, string maxMode, bool obstructed)
        {
            string mode = NormalizeMode(desktopMode);
            if (!dynamic || !obstructed) return mode;
            string fallback = NormalizeMaxMode(maxMode);
            if (fallback == "keep") return mode;
            return fallback;
        }

        public static AccentPolicy BuildPolicy(string effectiveMode, string tintHex)
        {
            AccentPolicy policy = new AccentPolicy();
            string mode = (effectiveMode ?? "off").Trim().ToLowerInvariant();
            if (mode == "off" || mode == "default")
            {
                policy.AccentState = AccentState.ACCENT_DISABLED;
                policy.AccentFlags = 0;
                policy.GradientColor = 0;
                return policy;
            }

            byte r = 20, g = 24, b = 29;
            byte tr, tg, tb;
            bool hasTint = ParseHexRgb(tintHex, out tr, out tg, out tb);
            if (hasTint)
            {
                r = (byte)Math.Round(r * 0.25 + tr * 0.75);
                g = (byte)Math.Round(g * 0.25 + tg * 0.75);
                b = (byte)Math.Round(b * 0.25 + tb * 0.75);
            }

            policy.AccentFlags = 2;
            if (mode == "clear")
            {
                policy.AccentState = AccentState.ACCENT_ENABLE_TRANSPARENTGRADIENT;
                policy.GradientColor = hasTint ? ToAbgr(0x5A, tr, tg, tb) : 0u;
            }
            else if (mode == "blur")
            {
                policy.AccentState = AccentState.ACCENT_ENABLE_BLURBEHIND;
                policy.GradientColor = hasTint ? ToAbgr(0x64, tr, tg, tb) : 0u;
            }
            else
            {
                policy.AccentState = AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND;
                policy.GradientColor = ToAbgr(0x78, r, g, b);
            }
            return policy;
        }

        public static bool ParseHexRgb(string hex, out byte r, out byte g, out byte b)
        {
            r = 0;
            g = 0;
            b = 0;
            if (string.IsNullOrEmpty(hex)) return false;
            string s = hex.Trim();
            if (s.StartsWith("#", StringComparison.Ordinal)) s = s.Substring(1);
            if (s.Length == 3)
            {
                s = new string(new char[] { s[0], s[0], s[1], s[1], s[2], s[2] });
            }
            if (s.Length != 6) return false;
            uint rgb;
            if (!uint.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out rgb)) return false;
            r = (byte)((rgb >> 16) & 0xFF);
            g = (byte)((rgb >> 8) & 0xFF);
            b = (byte)(rgb & 0xFF);
            return true;
        }

        public static uint ToAbgr(byte a, byte r, byte g, byte b)
        {
            return ((uint)a << 24) | ((uint)b << 16) | ((uint)g << 8) | r;
        }

        public static List<IntPtr> FindTaskbars()
        {
            List<IntPtr> list = new List<IntPtr>();
            IntPtr primary = Native.FindWindow("Shell_TrayWnd", null);
            if (primary != IntPtr.Zero) list.Add(primary);

            IntPtr prev = IntPtr.Zero;
            while (true)
            {
                IntPtr next = Native.FindWindowEx(IntPtr.Zero, prev, "Shell_SecondaryTrayWnd", null);
                if (next == IntPtr.Zero) break;
                if (!list.Contains(next)) list.Add(next);
                prev = next;
            }
            return list;
        }

        private static bool IsStartOrSearchForeground()
        {
            IntPtr fg = Native.GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            string name = ProcessNameOf(fg);
            if (!string.IsNullOrEmpty(name))
            {
                if (name.Equals("SearchHost", StringComparison.OrdinalIgnoreCase)
                    || name.Equals("StartMenuExperienceHost", StringComparison.OrdinalIgnoreCase)
                    || name.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        private static bool HasMaximizedWindowOnScreen(WF.Screen screen)
        {
            if (screen == null) return false;
            IntPtr fg = Native.GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            if (!Native.IsWindowVisible(fg) || Native.IsIconic(fg) || !Native.IsZoomed(fg)) return false;

            string cls = Native.ClassOf(fg);
            if (cls == "WorkerW" || cls == "Progman"
                || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd")
                return false;

            uint pid;
            Native.GetWindowThreadProcessId(fg, out pid);
            if (pid == (uint)Process.GetCurrentProcess().Id) return false;

            RECT frame = Native.VisibleFrame(fg);
            System.Drawing.Rectangle b = screen.Bounds;
            int left = Math.Max(frame.Left, b.Left);
            int top = Math.Max(frame.Top, b.Top);
            int right = Math.Min(frame.Right, b.Right);
            int bottom = Math.Min(frame.Bottom, b.Bottom);
            if (right <= left || bottom <= top) return false;
            double covered = (double)(right - left) * (bottom - top) / ((double)b.Width * b.Height);
            return covered >= 0.92;
        }

        private static string ProcessNameOf(IntPtr hwnd)
        {
            try
            {
                uint pid;
                Native.GetWindowThreadProcessId(hwnd, out pid);
                if (pid == 0) return null;
                using (Process p = Process.GetProcessById((int)pid)) return p.ProcessName;
            }
            catch (Exception) { return null; }
        }

        public void Dispose()
        {
            if (_disposed) return;
            Restore();
            _disposed = true;
            if (_tapView != null) { try { _tapView.Dispose(); } catch (Exception) { } _tapView = null; }
            if (_tapMap != null) { try { _tapMap.Dispose(); } catch (Exception) { } _tapMap = null; }
            if (_tapWake != null) { try { _tapWake.Dispose(); } catch (Exception) { } _tapWake = null; }
            if (_processExitHandler != null)
            {
                AppDomain.CurrentDomain.ProcessExit -= _processExitHandler;
                _processExitHandler = null;
            }
        }
    }
}

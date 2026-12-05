using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Threading;

namespace PenguinWall
{
    internal sealed class IslandNotification
    {
        public string Id = "";
        public string AppKey = "other";
        public string AppName = "消息提醒";
        public string AccentHex = "#5CE1E6";
        public string Sender = "";
        public string Preview = "";
        public IntPtr SourceHwnd = IntPtr.Zero;
        public string ProcessName = "";
        public DateTime ReceivedAtUtc = DateTime.UtcNow;
        public int UnreadCount = 1;
    }

    internal static class IslandNotifyPolicy
    {
        private static readonly Regex UnreadBadgeRegex = new Regex(
            @"(?:\(|（|\[)\s*\d+\+?\s*(?:\)|）|\])",
            RegexOptions.Compiled);

        public static string NormalizeScope(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            return s == "all" ? "all" : "chat";
        }

        public static void ClassifyApp(
            string processName,
            string windowTitle,
            string appLabel,
            out string appKey,
            out string appName,
            out string accentHex)
        {
            string hay = ((processName ?? "") + " " + (windowTitle ?? "") + " " + (appLabel ?? "")).Trim();
            string lower = hay.ToLowerInvariant();
            string procLower = (processName ?? "").Trim().ToLowerInvariant();

            if (procLower.IndexOf("wechatappex", StringComparison.Ordinal) >= 0
                || procLower.IndexOf("wechatplayer", StringComparison.Ordinal) >= 0
                || procLower.IndexOf("wechatutility", StringComparison.Ordinal) >= 0
                || procLower.IndexOf("wechatupdate", StringComparison.Ordinal) >= 0)
            {
                appKey = "other";
                appName = Truncate(procLower.Length > 0 ? processName.Trim() : "应用通知", 18);
                accentHex = "#5CE1E6";
                return;
            }

            if (lower.IndexOf("wxwork", StringComparison.Ordinal) >= 0
                || hay.IndexOf("企业微信", StringComparison.Ordinal) >= 0)
            {
                appKey = "wxwork";
                appName = "企业微信";
                accentHex = "#2A7BF6";
                return;
            }
            if (lower.IndexOf("wechat", StringComparison.Ordinal) >= 0
                || lower.IndexOf("weixin", StringComparison.Ordinal) >= 0
                || hay.IndexOf("微信", StringComparison.Ordinal) >= 0)
            {
                appKey = "wechat";
                appName = "微信";
                accentHex = "#07C160";
                return;
            }
            if (lower == "qq" || lower.IndexOf("qq.exe", StringComparison.Ordinal) >= 0
                || lower.IndexOf("qqnt", StringComparison.Ordinal) >= 0
                || lower.IndexOf("tim", StringComparison.Ordinal) >= 0
                || hay.IndexOf("QQ", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                appKey = "qq";
                appName = "QQ";
                accentHex = "#12B7F5";
                return;
            }
            if (lower.IndexOf("feishu", StringComparison.Ordinal) >= 0
                || lower.IndexOf("lark", StringComparison.Ordinal) >= 0
                || hay.IndexOf("飞书", StringComparison.Ordinal) >= 0)
            {
                appKey = "feishu";
                appName = "飞书";
                accentHex = "#3370FF";
                return;
            }
            if (lower.IndexOf("dingtalk", StringComparison.Ordinal) >= 0
                || hay.IndexOf("钉钉", StringComparison.Ordinal) >= 0)
            {
                appKey = "dingtalk";
                appName = "钉钉";
                accentHex = "#0089FF";
                return;
            }
            if (lower.IndexOf("telegram", StringComparison.Ordinal) >= 0)
            {
                appKey = "telegram";
                appName = "Telegram";
                accentHex = "#2AABEE";
                return;
            }
            if (lower.IndexOf("discord", StringComparison.Ordinal) >= 0)
            {
                appKey = "discord";
                appName = "Discord";
                accentHex = "#5865F2";
                return;
            }

            appKey = "other";
            string fallback = (appLabel ?? "").Trim();
            if (fallback.Length == 0) fallback = (windowTitle ?? "").Trim();
            if (fallback.Length == 0) fallback = (processName ?? "").Trim();
            if (fallback.Length == 0) fallback = "应用通知";
            appName = Truncate(fallback, 18);
            accentHex = "#5CE1E6";
        }

        public static bool IsChatApp(string appKey)
        {
            return appKey == "wechat"
                || appKey == "wxwork"
                || appKey == "qq"
                || appKey == "feishu"
                || appKey == "dingtalk"
                || appKey == "telegram"
                || appKey == "discord";
        }

        public static bool ShouldAccept(string appKey, string scope)
        {
            if (NormalizeScope(scope) == "all") return true;
            return IsChatApp(appKey);
        }

        public static bool HasUnreadTitleHint(string title)
        {
            if (string.IsNullOrEmpty(title)) return false;
            string t = title.Trim();
            if (t.Length == 0) return false;
            if (t.IndexOf("条新消息", StringComparison.Ordinal) >= 0
                || t.IndexOf("新消息", StringComparison.Ordinal) >= 0
                || t.IndexOf("条未读", StringComparison.Ordinal) >= 0
                || t.IndexOf("未读", StringComparison.Ordinal) >= 0
                || t.IndexOf("unread", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return true;
            }
            return UnreadBadgeRegex.IsMatch(t);
        }

        public static bool IsChatAudioRisingEdge(
            bool wasActive,
            DateTime silentSinceUtc,
            DateTime lastAlertUtc,
            DateTime nowUtc)
        {
            if (wasActive) return false;
            if ((nowUtc - silentSinceUtc).TotalSeconds < 1.2) return false;
            if ((nowUtc - lastAlertUtc).TotalSeconds < 3.0) return false;
            return true;
        }

        public static void FormatDisplay(
            IslandNotification n,
            bool privacyMode,
            out string headline,
            out string detail)
        {
            if (n == null)
            {
                headline = "新消息";
                detail = "";
                return;
            }
            string app = string.IsNullOrEmpty(n.AppName) ? "消息" : n.AppName;
            string badge = n.UnreadCount > 1 ? (" (" + n.UnreadCount + ")") : "";

            if (privacyMode)
            {
                headline = app + badge;
                detail = "收到新消息 · 点击查看";
                return;
            }

            string sender = (n.Sender ?? "").Trim();
            string body = (n.Preview ?? "").Trim();
            headline = sender.Length > 0 ? (app + " · " + Truncate(sender, 16) + badge) : (app + badge);
            detail = body.Length > 0 ? Truncate(body, 48) : "收到新消息 · 点击查看";
        }

        public static bool IsDuplicate(string prevKey, DateTime prevUtc, string nextKey, DateTime nowUtc)
        {
            if (string.IsNullOrEmpty(prevKey) || string.IsNullOrEmpty(nextKey)) return false;
            if (!string.Equals(prevKey, nextKey, StringComparison.OrdinalIgnoreCase)) return false;
            return (nowUtc - prevUtc).TotalSeconds <= 2.5;
        }

        public static string Truncate(string text, int maxLen)
        {
            if (string.IsNullOrEmpty(text)) return "";
            string clean = text.Replace('\r', ' ').Replace('\n', ' ').Trim();
            if (clean.Length <= maxLen) return clean;
            if (maxLen <= 1) return clean.Substring(0, maxLen);
            return clean.Substring(0, maxLen - 1) + "…";
        }
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorCom
    {
    }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);

        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionManager2
    {
        [PreserveSig]
        int GetAudioSessionControl(IntPtr AudioSessionGuid, int StreamFlags, out IntPtr SessionControl);

        [PreserveSig]
        int GetSimpleAudioVolume(IntPtr AudioSessionGuid, int StreamFlags, out IntPtr AudioVolume);

        [PreserveSig]
        int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionEnumerator
    {
        [PreserveSig]
        int GetCount(out int SessionCount);

        [PreserveSig]
        int GetSession(int SessionCount, out IAudioSessionControl2 Session);
    }

    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl2
    {
        [PreserveSig]
        int GetState(out int pRetVal);

        [PreserveSig]
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);

        [PreserveSig]
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);

        [PreserveSig]
        int GetGroupingParam(out Guid pRetVal);

        [PreserveSig]
        int SetGroupingParam(ref Guid Override, ref Guid EventContext);

        [PreserveSig]
        int RegisterAudioSessionNotification(IntPtr NewNotifications);

        [PreserveSig]
        int UnregisterAudioSessionNotification(IntPtr NewNotifications);

        [PreserveSig]
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int GetProcessId(out uint pRetVal);

        [PreserveSig]
        int IsSystemSoundsSession();

        [PreserveSig]
        int SetDuckingPreference(bool optOut);
    }

    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioMeterInformation
    {
        [PreserveSig]
        int GetPeakValue(out float pfPeak);
    }

    /// <summary>
    /// Out-of-context Windows toast + taskbar flash + chat audio session + title monitor for §3.4B Dynamic Island.
    /// Zero hooks and zero timers when stopped/disabled.
    /// </summary>
    internal sealed class IslandNotificationMonitor : IDisposable
    {
        private sealed class AudioTrackState
        {
            public bool WasActive;
            public DateTime SilentSinceUtc = DateTime.MinValue;
            public DateTime LastAlertUtc = DateTime.MinValue;
        }

        private sealed class CachedProcName
        {
            public string Name = "";
            public DateTime CachedAtUtc = DateTime.MinValue;
        }

        private readonly Dispatcher _dispatcher;
        private readonly Dictionary<string, AudioTrackState> _audioStates = new Dictionary<string, AudioTrackState>(StringComparer.Ordinal);
        private readonly Dictionary<uint, CachedProcName> _pidProcCache = new Dictionary<uint, CachedProcName>();
        private readonly object _audioLock = new object();

        private IntPtr _createShowHook = IntPtr.Zero;
        private IntPtr _nameHook = IntPtr.Zero;
        private Native.WinEventDelegate _winEventDelegate;
        private Timer _audioTimer;
        private int _audioPolling;
        private int _audioPollCount;
        private string _scope = "chat";
        private bool _running;
        private bool _disposed;

        private DateTime _lastToastInspectUtc = DateTime.MinValue;
        private string _lastDedupKey = "";
        private DateTime _lastDedupUtc = DateTime.MinValue;
        private string _lastActiveAppKey = "";
        private int _unreadCount;
        private DateTime _lastActiveUtc = DateTime.MinValue;

        public event Action<IslandNotification> NotificationArrived;

        public IslandNotificationMonitor(Dispatcher dispatcher)
        {
            _dispatcher = dispatcher;
        }

        public string Scope
        {
            get { return _scope; }
            set { _scope = IslandNotifyPolicy.NormalizeScope(value); }
        }

        public bool IsRunning
        {
            get { return _running; }
        }

        public void Start()
        {
            if (_disposed || _running) return;
            _running = true;
            _audioPollCount = 0;
            _winEventDelegate = OnWinEvent;
            uint flags = Native.WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS;
            _createShowHook = Native.SetWinEventHook(
                Native.EVENT_OBJECT_CREATE,
                Native.EVENT_OBJECT_SHOW,
                IntPtr.Zero,
                _winEventDelegate,
                0,
                0,
                flags);
            _nameHook = Native.SetWinEventHook(
                Native.EVENT_OBJECT_NAMECHANGE,
                Native.EVENT_OBJECT_NAMECHANGE,
                IntPtr.Zero,
                _winEventDelegate,
                0,
                0,
                flags);
            _audioTimer = new Timer(OnAudioPollTick, null, 400, 250);
            Log.Write("island: notify monitor started scope=" + _scope);
        }

        public void Stop()
        {
            if (!_running && _createShowHook == IntPtr.Zero && _nameHook == IntPtr.Zero && _audioTimer == null) return;
            _running = false;
            if (_createShowHook != IntPtr.Zero)
            {
                try { Native.UnhookWinEvent(_createShowHook); }
                catch (Exception) { }
                _createShowHook = IntPtr.Zero;
            }
            if (_nameHook != IntPtr.Zero)
            {
                try { Native.UnhookWinEvent(_nameHook); }
                catch (Exception) { }
                _nameHook = IntPtr.Zero;
            }
            if (_audioTimer != null)
            {
                try { _audioTimer.Dispose(); }
                catch (Exception) { }
                _audioTimer = null;
            }
            lock (_audioLock)
            {
                _audioStates.Clear();
                _pidProcCache.Clear();
            }
            _winEventDelegate = null;
            _lastDedupKey = "";
            _lastActiveAppKey = "";
            _unreadCount = 0;
            Log.Write("island: notify monitor stopped");
        }

        public void ResetUnread()
        {
            _unreadCount = 0;
            _lastActiveAppKey = "";
        }

        public void HandleShellHookFlash(IntPtr flashingHwnd)
        {
            if (!_running || _disposed || flashingHwnd == IntPtr.Zero) return;
            if (!Native.IsWindow(flashingHwnd)) return;

            string title = Native.GetWindowTextString(flashingHwnd);
            string procName = ResolveProcessName(flashingHwnd);

            string appKey, appName, accentHex;
            IslandNotifyPolicy.ClassifyApp(procName, title, "", out appKey, out appName, out accentHex);
            if (!IslandNotifyPolicy.ShouldAccept(appKey, _scope)) return;

            string sender = "";
            if (!string.IsNullOrEmpty(title) && !string.Equals(title, appName, StringComparison.OrdinalIgnoreCase))
            {
                sender = title;
            }

            EmitNotification(appKey, appName, accentHex, sender, "有新的未读消息（窗口闪烁提醒）", flashingHwnd, procName, "flash");
        }

        public bool ActivateSource(IslandNotification n)
        {
            if (n == null) return false;
            if (n.SourceHwnd != IntPtr.Zero && Native.IsWindow(n.SourceHwnd) && Native.ActivateExternalWindow(n.SourceHwnd))
            {
                return true;
            }

            string hint = !string.IsNullOrEmpty(n.ProcessName) ? n.ProcessName : DefaultProcessHint(n.AppKey);
            if (string.IsNullOrEmpty(hint)) return false;

            IntPtr found = FindAppWindowByProcessHint(hint);
            if (found != IntPtr.Zero && Native.ActivateExternalWindow(found))
            {
                return true;
            }

            return TryActivateViaProcessExecutable(hint);
        }

        private void OnAudioPollTick(object state)
        {
            if (!_running || _disposed) return;
            if (Interlocked.CompareExchange(ref _audioPolling, 1, 0) != 0) return;

            try
            {
                PollChatAudioSessions();
            }
            catch (Exception)
            {
            }
            finally
            {
                Interlocked.Exchange(ref _audioPolling, 0);
            }
        }

        private void PollChatAudioSessions()
        {
            IMMDeviceEnumerator enumerator = null;
            IMMDevice device = null;
            object mgrObj = null;
            IAudioSessionManager2 mgr = null;
            IAudioSessionEnumerator sessionEnum = null;
            Dictionary<string, string> activeApps = new Dictionary<string, string>(StringComparer.Ordinal);

            try
            {
                enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
                if (enumerator.GetDefaultAudioEndpoint(0, 1, out device) != 0 || device == null) return;

                Guid iid = typeof(IAudioSessionManager2).GUID;
                if (device.Activate(ref iid, 23, IntPtr.Zero, out mgrObj) != 0 || mgrObj == null) return;
                mgr = mgrObj as IAudioSessionManager2;
                if (mgr == null) return;

                if (mgr.GetSessionEnumerator(out sessionEnum) != 0 || sessionEnum == null) return;
                int count = 0;
                if (sessionEnum.GetCount(out count) != 0 || count <= 0)
                {
                    UpdateAudioStates(activeApps);
                    return;
                }

                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl2 sc = null;
                    try
                    {
                        if (sessionEnum.GetSession(i, out sc) != 0 || sc == null) continue;
                        int st;
                        if (sc.GetState(out st) != 0 || st != 1) continue;
                        uint pid;
                        if (sc.GetProcessId(out pid) != 0 || pid == 0) continue;

                        IAudioMeterInformation meter = sc as IAudioMeterInformation;
                        float peak = 0.0f;
                        if (meter != null && meter.GetPeakValue(out peak) == 0 && peak < 0.005f) continue;

                        string procName = ResolveProcessNameByPid(pid);
                        if (string.IsNullOrEmpty(procName)) continue;

                        string appKey, appName, accentHex;
                        IslandNotifyPolicy.ClassifyApp(procName, "", "", out appKey, out appName, out accentHex);
                        if (!IslandNotifyPolicy.IsChatApp(appKey) || !IslandNotifyPolicy.ShouldAccept(appKey, _scope)) continue;

                        if (!activeApps.ContainsKey(appKey))
                        {
                            activeApps[appKey] = procName;
                        }
                    }
                    finally
                    {
                        if (sc != null) try { Marshal.ReleaseComObject(sc); } catch (Exception) { }
                    }
                }

                UpdateAudioStates(activeApps);
            }
            finally
            {
                if (sessionEnum != null) try { Marshal.ReleaseComObject(sessionEnum); } catch (Exception) { }
                if (mgrObj != null) try { Marshal.ReleaseComObject(mgrObj); } catch (Exception) { }
                if (device != null) try { Marshal.ReleaseComObject(device); } catch (Exception) { }
                if (enumerator != null) try { Marshal.ReleaseComObject(enumerator); } catch (Exception) { }
            }
        }

        private void UpdateAudioStates(Dictionary<string, string> activeApps)
        {
            DateTime nowUtc = DateTime.UtcNow;
            List<KeyValuePair<string, string>> toTrigger = null;

            lock (_audioLock)
            {
                if (!_running || _disposed) return;
                bool isFirstPoll = (_audioPollCount == 0);
                _audioPollCount++;

                foreach (KeyValuePair<string, string> kv in activeApps)
                {
                    string appKey = kv.Key;
                    string procName = kv.Value;
                    AudioTrackState st;
                    if (!_audioStates.TryGetValue(appKey, out st))
                    {
                        st = new AudioTrackState();
                        if (isFirstPoll)
                        {
                            st.WasActive = true;
                            st.SilentSinceUtc = nowUtc;
                            st.LastAlertUtc = nowUtc;
                        }
                        else
                        {
                            st.WasActive = false;
                            st.SilentSinceUtc = nowUtc.AddSeconds(-5.0);
                            st.LastAlertUtc = DateTime.MinValue;
                        }
                        _audioStates[appKey] = st;
                    }

                    if (IslandNotifyPolicy.IsChatAudioRisingEdge(st.WasActive, st.SilentSinceUtc, st.LastAlertUtc, nowUtc))
                    {
                        st.LastAlertUtc = nowUtc;
                        if (toTrigger == null) toTrigger = new List<KeyValuePair<string, string>>();
                        toTrigger.Add(kv);
                    }
                    st.WasActive = true;
                }

                foreach (KeyValuePair<string, AudioTrackState> kv in _audioStates)
                {
                    if (!activeApps.ContainsKey(kv.Key) && kv.Value.WasActive)
                    {
                        kv.Value.WasActive = false;
                        kv.Value.SilentSinceUtc = nowUtc;
                    }
                }
            }

            if (toTrigger == null) return;
            foreach (KeyValuePair<string, string> kv in toTrigger)
            {
                string procName = kv.Value;
                string appKey, appName, accentHex;
                IslandNotifyPolicy.ClassifyApp(procName, "", "", out appKey, out appName, out accentHex);
                IntPtr srcHwnd = FindAppWindowByProcessHint(procName);
                _dispatcher.BeginInvoke((Action)delegate
                {
                    if (!_running || _disposed) return;
                    EmitNotification(appKey, appName, accentHex, "", "收到新消息（声音提醒）", srcHwnd, procName, "audio");
                });
            }
        }

        private void OnWinEvent(
            IntPtr hWinEventHook,
            uint eventType,
            IntPtr hwnd,
            int idObject,
            int idChild,
            uint dwEventThread,
            uint dwmsEventTime)
        {
            if (!_running || _disposed || hwnd == IntPtr.Zero) return;

            IntPtr rootHwnd = Native.GetAncestor(hwnd, Native.GA_ROOT);
            if (rootHwnd == IntPtr.Zero) rootHwnd = hwnd;

            string cls = Native.ClassOf(rootHwnd);
            if (cls == "Windows.UI.Core.CoreWindow")
            {
                string toastTitle = Native.GetWindowTextString(rootHwnd);
                bool looksLikeToast = toastTitle.IndexOf("通知", StringComparison.Ordinal) >= 0
                    || toastTitle.IndexOf("notification", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!looksLikeToast)
                {
                    string hostProc = ResolveProcessName(rootHwnd);
                    looksLikeToast = string.Equals(hostProc, "ShellExperienceHost", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(hostProc, "NotificationCenter", StringComparison.OrdinalIgnoreCase);
                }
                if (!looksLikeToast || !Native.IsWindowVisible(rootHwnd)) return;

                DateTime nowUtc = DateTime.UtcNow;
                if ((nowUtc - _lastToastInspectUtc).TotalMilliseconds < 350.0) return;
                _lastToastInspectUtc = nowUtc;

                ThreadPool.QueueUserWorkItem(delegate
                {
                    InspectToastWindowAsync(rootHwnd);
                });
                return;
            }

            if (idObject != Native.OBJID_WINDOW) return;
            if (cls == "Shell_TrayWnd" || cls == "Progman" || cls == "WorkerW" || cls == "tooltips_class32") return;

            if (eventType == Native.EVENT_OBJECT_NAMECHANGE)
            {
                string title = Native.GetWindowTextString(rootHwnd);
                if (!IslandNotifyPolicy.HasUnreadTitleHint(title)) return;

                string procName = ResolveProcessName(rootHwnd);
                string appKey, appName, accentHex;
                IslandNotifyPolicy.ClassifyApp(procName, title, "", out appKey, out appName, out accentHex);
                if (!IslandNotifyPolicy.IsChatApp(appKey) || !IslandNotifyPolicy.ShouldAccept(appKey, _scope)) return;

                EmitNotification(appKey, appName, accentHex, "", IslandNotifyPolicy.Truncate(title, 48), rootHwnd, procName, "title");
                return;
            }

            if (eventType == Native.EVENT_OBJECT_SHOW && LooksLikePopupClass(cls))
            {
                string procName = ResolveProcessName(rootHwnd);
                string title = Native.GetWindowTextString(rootHwnd);
                string appKey, appName, accentHex;
                IslandNotifyPolicy.ClassifyApp(procName, title, "", out appKey, out appName, out accentHex);
                if (!IslandNotifyPolicy.IsChatApp(appKey) || !IslandNotifyPolicy.ShouldAccept(appKey, _scope)) return;

                string preview = !string.IsNullOrEmpty(title) ? IslandNotifyPolicy.Truncate(title, 48) : "收到新消息（桌面提醒）";
                EmitNotification(appKey, appName, accentHex, "", preview, rootHwnd, procName, "popup");
            }
        }

        private static bool LooksLikePopupClass(string cls)
        {
            if (string.IsNullOrEmpty(cls)) return false;
            return cls.IndexOf("Notify", StringComparison.OrdinalIgnoreCase) >= 0
                || cls.IndexOf("TrayMsg", StringComparison.OrdinalIgnoreCase) >= 0
                || cls.IndexOf("Toast", StringComparison.OrdinalIgnoreCase) >= 0
                || cls.IndexOf("Balloon", StringComparison.OrdinalIgnoreCase) >= 0
                || cls.IndexOf("MsgTip", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void InspectToastWindowAsync(IntPtr hwnd)
        {
            if (!_running || _disposed) return;
            try
            {
                AutomationElement root = AutomationElement.FromHandle(hwnd);
                if (root == null) return;

                AutomationElementCollection texts = root.FindAll(
                    TreeScope.Descendants,
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
                if (texts == null || texts.Count == 0) return;

                List<string> lines = new List<string>();
                for (int i = 0; i < texts.Count && lines.Count < 4; i++)
                {
                    AutomationElement el = texts[i];
                    if (el == null) continue;
                    string txt = (el.Current.Name ?? "").Trim();
                    if (txt.Length == 0) continue;
                    if (txt == "新通知" || txt.Equals("New notification", StringComparison.OrdinalIgnoreCase)) continue;
                    if (lines.Count == 0 || !string.Equals(lines[lines.Count - 1], txt, StringComparison.Ordinal))
                    {
                        lines.Add(txt);
                    }
                }
                if (lines.Count == 0) return;

                string appLabel = lines[0];
                string sender = lines.Count >= 2 ? lines[1] : "";
                string preview = lines.Count >= 3 ? lines[2] : "";
                if (lines.Count == 2 && IsAppLabelOnly(appLabel))
                {
                    preview = lines[1];
                    sender = "";
                }

                string appKey, appName, accentHex;
                IslandNotifyPolicy.ClassifyApp("", "", appLabel, out appKey, out appName, out accentHex);
                if (!IslandNotifyPolicy.ShouldAccept(appKey, _scope)) return;

                string procHint = DefaultProcessHint(appKey);
                IntPtr srcHwnd = string.IsNullOrEmpty(procHint) ? IntPtr.Zero : FindAppWindowByProcessHint(procHint);

                _dispatcher.BeginInvoke((Action)delegate
                {
                    if (!_running || _disposed) return;
                    EmitNotification(appKey, appName, accentHex, sender, preview, srcHwnd, procHint, "toast");
                });
            }
            catch (Exception)
            {
            }
        }

        private void EmitNotification(
            string appKey,
            string appName,
            string accentHex,
            string sender,
            string preview,
            IntPtr srcHwnd,
            string procName,
            string sourceTag)
        {
            DateTime nowUtc = DateTime.UtcNow;
            string dedupKey = appKey + "|" + (sender ?? "") + "|" + (preview ?? "");
            if (IslandNotifyPolicy.IsDuplicate(_lastDedupKey, _lastDedupUtc, dedupKey, nowUtc)) return;

            _lastDedupKey = dedupKey;
            _lastDedupUtc = nowUtc;

            if (string.Equals(_lastActiveAppKey, appKey, StringComparison.Ordinal)
                && (nowUtc - _lastActiveUtc).TotalMinutes <= 5.0)
            {
                _unreadCount++;
            }
            else
            {
                _lastActiveAppKey = appKey;
                _unreadCount = 1;
            }
            _lastActiveUtc = nowUtc;

            IslandNotification n = new IslandNotification();
            n.Id = Guid.NewGuid().ToString("N");
            n.AppKey = appKey;
            n.AppName = appName;
            n.AccentHex = accentHex;
            n.Sender = sender ?? "";
            n.Preview = preview ?? "";
            n.SourceHwnd = srcHwnd;
            n.ProcessName = procName ?? "";
            n.ReceivedAtUtc = nowUtc;
            n.UnreadCount = _unreadCount;

            Log.Write("island: notify arrived src=" + (sourceTag ?? "") + " app=" + appKey + " unread=" + _unreadCount);
            if (NotificationArrived != null) NotificationArrived(n);
        }

        private static bool IsAppLabelOnly(string label)
        {
            string k, name, hex;
            IslandNotifyPolicy.ClassifyApp("", "", label, out k, out name, out hex);
            return k != "other";
        }

        private static string DefaultProcessHint(string appKey)
        {
            if (appKey == "wechat") return "Weixin";
            if (appKey == "wxwork") return "WXWork";
            if (appKey == "qq") return "QQ";
            if (appKey == "feishu") return "Feishu";
            if (appKey == "dingtalk") return "DingTalk";
            if (appKey == "telegram") return "Telegram";
            if (appKey == "discord") return "Discord";
            return "";
        }

        private static string[] ProcessCandidatesForHint(string procHint)
        {
            if (string.IsNullOrEmpty(procHint)) return new string[0];
            if (string.Equals(procHint, "WeChat", StringComparison.OrdinalIgnoreCase)
                || string.Equals(procHint, "Weixin", StringComparison.OrdinalIgnoreCase))
            {
                return new string[] { "Weixin", "WeChat" };
            }
            return new string[] { procHint };
        }

        private string ResolveProcessName(IntPtr hwnd)
        {
            try
            {
                uint pid;
                Native.GetWindowThreadProcessId(hwnd, out pid);
                return ResolveProcessNameByPid(pid);
            }
            catch (Exception)
            {
                return "";
            }
        }

        private string ResolveProcessNameByPid(uint pid)
        {
            if (pid == 0) return "";
            DateTime nowUtc = DateTime.UtcNow;
            lock (_audioLock)
            {
                CachedProcName cached;
                if (_pidProcCache.TryGetValue(pid, out cached) && (nowUtc - cached.CachedAtUtc).TotalSeconds < 20.0)
                {
                    return cached.Name;
                }
            }

            string name = "";
            try
            {
                using (Process p = Process.GetProcessById((int)pid))
                {
                    name = p != null ? (p.ProcessName ?? "") : "";
                }
            }
            catch (Exception)
            {
                name = "";
            }

            lock (_audioLock)
            {
                if (_pidProcCache.Count > 128) _pidProcCache.Clear();
                CachedProcName entry = new CachedProcName();
                entry.Name = name;
                entry.CachedAtUtc = nowUtc;
                _pidProcCache[pid] = entry;
            }
            return name;
        }

        private static IntPtr FindAppWindowByProcessHint(string procHint)
        {
            string[] candidates = ProcessCandidatesForHint(procHint);
            if (candidates.Length == 0) return IntPtr.Zero;

            HashSet<uint> pids = new HashSet<uint>();
            try
            {
                foreach (string name in candidates)
                {
                    Process[] procs = Process.GetProcessesByName(name);
                    if (procs == null) continue;
                    foreach (Process p in procs)
                    {
                        try
                        {
                            pids.Add((uint)p.Id);
                            if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle;
                        }
                        finally
                        {
                            p.Dispose();
                        }
                    }
                }
            }
            catch (Exception) { }

            if (pids.Count == 0) return IntPtr.Zero;

            IntPtr visibleMatch = IntPtr.Zero;
            IntPtr anyMatch = IntPtr.Zero;
            try
            {
                Native.EnumWindows(delegate(IntPtr hwnd, IntPtr lp)
                {
                    uint pid;
                    Native.GetWindowThreadProcessId(hwnd, out pid);
                    if (!pids.Contains(pid)) return true;

                    string cls = Native.ClassOf(hwnd);
                    string title = Native.GetWindowTextString(hwnd);
                    bool looksMain = cls == "WeChatMainWndForPC"
                        || cls.IndexOf("mmui", StringComparison.OrdinalIgnoreCase) >= 0
                        || (cls.IndexOf("QWindow", StringComparison.OrdinalIgnoreCase) >= 0 && !string.IsNullOrEmpty(title))
                        || (!string.IsNullOrEmpty(title) && (title.IndexOf("微信", StringComparison.Ordinal) >= 0 || title.IndexOf("WeChat", StringComparison.OrdinalIgnoreCase) >= 0));
                    if (!looksMain) return true;

                    if (Native.IsWindowVisible(hwnd))
                    {
                        visibleMatch = hwnd;
                        return false;
                    }
                    if (anyMatch == IntPtr.Zero) anyMatch = hwnd;
                    return true;
                }, IntPtr.Zero);
            }
            catch (Exception) { }

            return visibleMatch != IntPtr.Zero ? visibleMatch : anyMatch;
        }

        private static bool TryActivateViaProcessExecutable(string procHint)
        {
            string[] candidates = ProcessCandidatesForHint(procHint);
            foreach (string name in candidates)
            {
                try
                {
                    Process[] procs = Process.GetProcessesByName(name);
                    if (procs == null) continue;
                    foreach (Process p in procs)
                    {
                        try
                        {
                            string exePath = p.MainModule != null ? p.MainModule.FileName : "";
                            if (!string.IsNullOrEmpty(exePath))
                            {
                                Process.Start(new ProcessStartInfo(exePath) { UseShellExecute = true });
                                return true;
                            }
                        }
                        catch (Exception) { }
                        finally
                        {
                            p.Dispose();
                        }
                    }
                }
                catch (Exception) { }
            }
            return false;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            Stop();
        }
    }
}

using System;
using System.Collections.Generic;
using System.Diagnostics;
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

            if (lower.IndexOf("wechat", StringComparison.Ordinal) >= 0
                || lower.IndexOf("weixin", StringComparison.Ordinal) >= 0
                || hay.IndexOf("微信", StringComparison.Ordinal) >= 0)
            {
                if (lower.IndexOf("wxwork", StringComparison.Ordinal) >= 0
                    || hay.IndexOf("企业微信", StringComparison.Ordinal) >= 0)
                {
                    appKey = "wxwork";
                    appName = "企业微信";
                    accentHex = "#2A7BF6";
                    return;
                }
                appKey = "wechat";
                appName = "微信";
                accentHex = "#07C160";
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

    /// <summary>
    /// Out-of-context Windows toast + taskbar flash monitor for §3.4B Dynamic Island.
    /// Zero hooks and zero timers when stopped/disabled.
    /// </summary>
    internal sealed class IslandNotificationMonitor : IDisposable
    {
        private readonly Dispatcher _dispatcher;
        private IntPtr _showHook = IntPtr.Zero;
        private Native.WinEventDelegate _winEventDelegate;
        private string _scope = "chat";
        private bool _running;
        private bool _disposed;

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
            _winEventDelegate = OnWinEvent;
            uint flags = Native.WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS;
            _showHook = Native.SetWinEventHook(
                Native.EVENT_OBJECT_SHOW,
                Native.EVENT_OBJECT_SHOW,
                IntPtr.Zero,
                _winEventDelegate,
                0,
                0,
                flags);
        }

        public void Stop()
        {
            _running = false;
            if (_showHook != IntPtr.Zero)
            {
                try { Native.UnhookWinEvent(_showHook); }
                catch (Exception) { }
                _showHook = IntPtr.Zero;
            }
            _winEventDelegate = null;
            _lastDedupKey = "";
            _lastActiveAppKey = "";
            _unreadCount = 0;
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

            EmitNotification(appKey, appName, accentHex, sender, "有新的未读消息（窗口闪烁提醒）", flashingHwnd, procName);
        }

        public bool ActivateSource(IslandNotification n)
        {
            if (n == null) return false;
            if (n.SourceHwnd != IntPtr.Zero && Native.ActivateExternalWindow(n.SourceHwnd))
            {
                return true;
            }

            string hint = !string.IsNullOrEmpty(n.ProcessName) ? n.ProcessName : DefaultProcessHint(n.AppKey);
            if (string.IsNullOrEmpty(hint)) return false;

            IntPtr found = FindAppWindowByProcessHint(hint);
            if (found != IntPtr.Zero)
            {
                return Native.ActivateExternalWindow(found);
            }
            return false;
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
            if (idObject != Native.OBJID_WINDOW) return;

            string cls = Native.ClassOf(hwnd);
            if (cls != "Windows.UI.Core.CoreWindow") return;

            string title = Native.GetWindowTextString(hwnd);
            bool looksLikeToast = title.IndexOf("通知", StringComparison.Ordinal) >= 0
                || title.IndexOf("notification", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!looksLikeToast) return;

            ThreadPool.QueueUserWorkItem(delegate
            {
                InspectToastWindowAsync(hwnd);
            });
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
                    EmitNotification(appKey, appName, accentHex, sender, preview, srcHwnd, procHint);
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
            string procName)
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
            if (appKey == "wechat") return "WeChat";
            if (appKey == "wxwork") return "WXWork";
            if (appKey == "qq") return "QQ";
            if (appKey == "feishu") return "Feishu";
            if (appKey == "dingtalk") return "DingTalk";
            if (appKey == "telegram") return "Telegram";
            if (appKey == "discord") return "Discord";
            return "";
        }

        private static string ResolveProcessName(IntPtr hwnd)
        {
            try
            {
                uint pid;
                Native.GetWindowThreadProcessId(hwnd, out pid);
                if (pid == 0) return "";
                using (Process p = Process.GetProcessById((int)pid))
                {
                    return p != null ? (p.ProcessName ?? "") : "";
                }
            }
            catch (Exception)
            {
                return "";
            }
        }

        private static IntPtr FindAppWindowByProcessHint(string procHint)
        {
            if (string.IsNullOrEmpty(procHint)) return IntPtr.Zero;
            try
            {
                string[] candidates = procHint == "WeChat"
                    ? new string[] { "WeChat", "Weixin" }
                    : new string[] { procHint };
                foreach (string name in candidates)
                {
                    Process[] procs = Process.GetProcessesByName(name);
                    if (procs == null) continue;
                    foreach (Process p in procs)
                    {
                        try
                        {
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
            return IntPtr.Zero;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            Stop();
        }
    }
}

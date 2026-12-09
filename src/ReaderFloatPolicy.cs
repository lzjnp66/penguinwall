using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;

namespace PenguinWall
{
    internal sealed class ReaderLiveSnapshot
    {
        public bool Active;
        public string BookId = "";
        public string BookName = "";
        public int ChapterIndex;
        public int ChapterCount;
        public string ChapterTitle = "";
        public string Content = "";
        public string[] Lines = new string[0];
        public int LineIndex;
        public double ScrollRatio;
        public bool TtsActive;
        public bool TtsPlaying;
        public bool TtsPaused;
        public int TtsSleepMinutes;

        public string CurrentLine
        {
            get
            {
                if (Lines != null && Lines.Length > 0)
                {
                    int idx = Math.Max(0, Math.Min(Lines.Length - 1, LineIndex));
                    string line = Lines[idx];
                    if (!string.IsNullOrEmpty(line)) return line;
                }
                if (!string.IsNullOrEmpty(ChapterTitle)) return ChapterTitle;
                return BookName ?? "";
            }
        }

        public string Excerpt
        {
            get
            {
                if (Lines == null || Lines.Length == 0)
                {
                    return !string.IsNullOrEmpty(Content) ? Content.Trim() : (ChapterTitle ?? "");
                }
                int start = Math.Max(0, Math.Min(Lines.Length - 1, LineIndex));
                int end = Math.Min(Lines.Length, start + 4);
                StringBuilder sb = new StringBuilder();
                for (int i = start; i < end; i++)
                {
                    if (sb.Length > 0) sb.Append("\n");
                    sb.Append(Lines[i]);
                }
                return sb.ToString();
            }
        }

        public string ProgressText
        {
            get
            {
                if (!Active) return "暂未打开书籍";
                int chTotal = Math.Max(1, ChapterCount);
                int chCur = Math.Max(1, Math.Min(chTotal, ChapterIndex + 1));
                int lineTotal = Lines != null ? Lines.Length : 0;
                if (lineTotal > 0)
                {
                    int lineCur = Math.Max(1, Math.Min(lineTotal, LineIndex + 1));
                    return "第 " + chCur.ToString(CultureInfo.InvariantCulture) + " / "
                        + chTotal.ToString(CultureInfo.InvariantCulture) + " 章 · "
                        + lineCur.ToString(CultureInfo.InvariantCulture) + "/"
                        + lineTotal.ToString(CultureInfo.InvariantCulture) + " 行";
                }
                return "第 " + chCur.ToString(CultureInfo.InvariantCulture) + " / "
                    + chTotal.ToString(CultureInfo.InvariantCulture) + " 章";
            }
        }

        public ReaderLiveSnapshot Clone()
        {
            ReaderLiveSnapshot copy = new ReaderLiveSnapshot();
            copy.Active = Active;
            copy.BookId = BookId ?? "";
            copy.BookName = BookName ?? "";
            copy.ChapterIndex = ChapterIndex;
            copy.ChapterCount = ChapterCount;
            copy.ChapterTitle = ChapterTitle ?? "";
            copy.Content = Content ?? "";
            if (Lines != null && Lines.Length > 0)
            {
                copy.Lines = (string[])Lines.Clone();
            }
            copy.LineIndex = LineIndex;
            copy.ScrollRatio = ScrollRatio;
            copy.TtsActive = TtsActive;
            copy.TtsPlaying = TtsPlaying;
            copy.TtsPaused = TtsPaused;
            copy.TtsSleepMinutes = TtsSleepMinutes;
            return copy;
        }
    }

    internal sealed class ReaderBossRestoreSnapshot
    {
        public bool Changed;
        public bool Hidden;
        public bool RestoreFloat;
        public bool RestoreIslandLine;
        public bool RestoreReaderWidget;
        public bool RestoreTts;
    }

    internal sealed class ReaderBossKeyState
    {
        public bool Hidden { get; private set; }
        public bool HadFloatVisible { get; private set; }
        public bool HadIslandLineActive { get; private set; }
        public bool HadReaderWidgetVisible { get; private set; }
        public bool HadTtsPlaying { get; private set; }

        public ReaderBossRestoreSnapshot EnterHide(
            bool floatVisible,
            bool islandLineActive,
            bool readerWidgetVisible,
            bool ttsPlaying)
        {
            ReaderBossRestoreSnapshot res = new ReaderBossRestoreSnapshot();
            res.Hidden = true;
            if (Hidden)
            {
                res.Changed = false;
                return res;
            }
            Hidden = true;
            HadFloatVisible = floatVisible;
            HadIslandLineActive = islandLineActive;
            HadReaderWidgetVisible = readerWidgetVisible;
            HadTtsPlaying = ttsPlaying;
            res.Changed = true;
            return res;
        }

        public ReaderBossRestoreSnapshot ExitRestore()
        {
            ReaderBossRestoreSnapshot res = new ReaderBossRestoreSnapshot();
            res.Hidden = false;
            if (!Hidden)
            {
                res.Changed = false;
                return res;
            }
            res.Changed = true;
            res.RestoreFloat = HadFloatVisible;
            res.RestoreIslandLine = HadIslandLineActive;
            res.RestoreReaderWidget = HadReaderWidgetVisible;
            res.RestoreTts = HadTtsPlaying;
            Hidden = false;
            HadFloatVisible = false;
            HadIslandLineActive = false;
            HadReaderWidgetVisible = false;
            HadTtsPlaying = false;
            return res;
        }
    }

    /// <summary>
    /// §3.6 R3 纯策略与几何辅助：摸鱼浮窗透明度/防窥、矩形夹紧、灵动岛微读分行与老板键恢复。
    /// </summary>
    internal static class ReaderFloatPolicy
    {
        public const int MinFloatOpacity = 20;
        public const int MaxFloatOpacity = 100;
        public const int DefaultFloatOpacity = 78;
        public const int MinLeaveOpacity = 10;
        public const int MaxLeaveOpacity = 95;
        public const int DefaultLeaveOpacity = 28;
        public const int MinFloatWidth = 260;
        public const int MinFloatHeight = 110;
        public const int DefaultFloatWidth = 440;
        public const int DefaultFloatHeight = 260;

        public static int ClampFloatOpacity(int value)
        {
            if (value < MinFloatOpacity) return MinFloatOpacity;
            if (value > MaxFloatOpacity) return MaxFloatOpacity;
            return value;
        }

        public static int ClampLeaveOpacity(int value, int activeOpacity)
        {
            int active = ClampFloatOpacity(activeOpacity);
            int maxAllowed = Math.Min(MaxLeaveOpacity, active);
            if (value < MinLeaveOpacity) return MinLeaveOpacity;
            if (value > maxAllowed) return maxAllowed;
            return value;
        }

        public static double ComputeEffectiveOpacity(int activeOpacity, int leaveOpacity, bool leaveDimEnabled, bool pointerInside)
        {
            int active = ClampFloatOpacity(activeOpacity);
            if (!leaveDimEnabled || pointerInside) return active / 100.0;
            int leave = ClampLeaveOpacity(leaveOpacity, active);
            double result = leave / 100.0;
            if (result < 0.10) return 0.10;
            if (result > 1.0) return 1.0;
            return result;
        }

        public static Rect ClampFloatBounds(double left, double top, double width, double height, Rect workArea)
        {
            double waW = workArea.Width > 300 ? workArea.Width : 1920.0;
            double waH = workArea.Height > 200 ? workArea.Height : 1040.0;
            double maxW = Math.Max(MinFloatWidth, Math.Floor(waW * 0.90));
            double maxH = Math.Max(MinFloatHeight, Math.Floor(waH * 0.85));

            double w = (double.IsNaN(width) || double.IsInfinity(width) || width <= 0) ? DefaultFloatWidth : width;
            double h = (double.IsNaN(height) || double.IsInfinity(height) || height <= 0) ? DefaultFloatHeight : height;
            if (w < MinFloatWidth) w = MinFloatWidth;
            if (w > maxW) w = maxW;
            if (h < MinFloatHeight) h = MinFloatHeight;
            if (h > maxH) h = maxH;

            double x = left;
            double y = top;
            if (double.IsNaN(x) || double.IsInfinity(x))
                x = workArea.Right - w - 36.0;
            if (double.IsNaN(y) || double.IsInfinity(y))
                y = workArea.Bottom - h - 48.0;

            double minX = workArea.Left + 8.0;
            double minY = workArea.Top + 8.0;
            double maxX = Math.Max(minX, workArea.Right - w - 8.0);
            double maxY = Math.Max(minY, workArea.Bottom - h - 8.0);
            if (x < minX) x = minX;
            if (x > maxX) x = maxX;
            if (y < minY) y = minY;
            if (y > maxY) y = maxY;

            return new Rect(Math.Round(x), Math.Round(y), Math.Round(w), Math.Round(h));
        }

        public static string[] SplitContentToMicroLines(string text, int maxCharsPerLine)
        {
            if (string.IsNullOrEmpty(text)) return new string[0];
            int limit = maxCharsPerLine >= 10 ? maxCharsPerLine : 30;
            List<string> lines = new List<string>();
            string[] rawParas = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            foreach (string raw in rawParas)
            {
                string trimmed = raw.Trim();
                if (trimmed.Length == 0) continue;
                int pos = 0;
                while (pos < trimmed.Length)
                {
                    int remaining = trimmed.Length - pos;
                    if (remaining <= limit)
                    {
                        lines.Add(trimmed.Substring(pos).Trim());
                        break;
                    }
                    int cut = -1;
                    for (int i = pos + limit - 1; i >= pos + Math.Max(6, limit / 3); i--)
                    {
                        char ch = trimmed[i];
                        if (ch == '。' || ch == '！' || ch == '？' || ch == '；' || ch == '…' || ch == '.' || ch == '!' || ch == '?')
                        {
                            cut = i + 1;
                            break;
                        }
                    }
                    if (cut <= pos)
                    {
                        for (int i = pos + limit - 1; i >= pos + Math.Max(6, limit / 2); i--)
                        {
                            char ch = trimmed[i];
                            if (ch == '，' || ch == '、' || ch == ',' || ch == '：' || ch == ':' || ch == ' ')
                            {
                                cut = i + 1;
                                break;
                            }
                        }
                    }
                    if (cut <= pos) cut = pos + limit;
                    string slice = trimmed.Substring(pos, cut - pos).Trim();
                    if (slice.Length > 0) lines.Add(slice);
                    pos = cut;
                    while (pos < trimmed.Length && trimmed[pos] == ' ') pos++;
                }
            }
            return lines.ToArray();
        }

        public static int NextSleepMinutes(int currentMinutes)
        {
            if (currentMinutes <= 0) return 15;
            if (currentMinutes < 30) return 30;
            if (currentMinutes < 60) return 60;
            return 0;
        }
    }

    internal static class ReaderR3SelfTest
    {
        private static void Check(bool cond, string msg)
        {
            if (!cond) throw new InvalidOperationException("ReaderR3SelfTest failed: " + msg);
        }

        public static int Run()
        {
            try
            {
                // 1. Float opacity, leave dim, bounds clamping & micro-lines
                Check(ReaderFloatPolicy.ClampFloatOpacity(5) == ReaderFloatPolicy.MinFloatOpacity, "float opacity min");
                Check(ReaderFloatPolicy.ClampFloatOpacity(180) == ReaderFloatPolicy.MaxFloatOpacity, "float opacity max");
                Check(ReaderFloatPolicy.ClampLeaveOpacity(90, 60) == 60, "leave opacity capped at active");
                double activeOp = ReaderFloatPolicy.ComputeEffectiveOpacity(78, 28, true, true);
                double leaveOp = ReaderFloatPolicy.ComputeEffectiveOpacity(78, 28, true, false);
                Check(Math.Abs(activeOp - 0.78) < 0.01, "active opacity");
                Check(Math.Abs(leaveOp - 0.28) < 0.01, "leave dim opacity");

                Rect wa = new Rect(0, 0, 1920, 1040);
                Rect clamped = ReaderFloatPolicy.ClampFloatBounds(-500, 9000, 120, 50, wa);
                Check(clamped.Width == ReaderFloatPolicy.MinFloatWidth && clamped.Height == ReaderFloatPolicy.MinFloatHeight, "float min size");
                Check(clamped.Left >= 8 && clamped.Bottom <= wa.Bottom - 8, "float clamped inside workArea");

                string[] micro = ReaderFloatPolicy.SplitContentToMicroLines("第一句很短。第二句也在这里，用来测试灵动岛单行微读分行逻辑是否正常！\n第三段文本", 18);
                Check(micro.Length >= 3, "micro line split count=" + micro.Length);
                Check(ReaderFloatPolicy.NextSleepMinutes(0) == 15 && ReaderFloatPolicy.NextSleepMinutes(60) == 0, "sleep cycle");

                // 2. Global boss-key IDs (15-17) & parser
                Check(Hotkeys.IdReaderBossKey == 15 && Hotkeys.IdReaderFloatToggle == 16 && Hotkeys.IdReaderIslandToggle == 17, "hotkey ids 15-17");
                Check(Hotkeys.NameOf(15) == "reader-boss" && Hotkeys.NameOf(16) == "reader-float-toggle" && Hotkeys.NameOf(17) == "reader-island-toggle", "hotkey names");
                uint mod, vk;
                Check(Hotkeys.ParseCombo("Alt+Q", out mod, out vk) && mod == 1 && vk == 'Q', "parse Alt+Q");

                // 3. Boss-key state machine
                ReaderBossKeyState boss = new ReaderBossKeyState();
                ReaderBossRestoreSnapshot enter1 = boss.EnterHide(true, true, true, true);
                Check(enter1.Changed && boss.Hidden, "boss enter hide");
                ReaderBossRestoreSnapshot enter2 = boss.EnterHide(false, false, false, false);
                Check(!enter2.Changed && boss.Hidden, "boss re-enter preserves snapshot");
                ReaderBossRestoreSnapshot restore = boss.ExitRestore();
                Check(restore.Changed && !boss.Hidden && restore.RestoreFloat && restore.RestoreIslandLine && restore.RestoreReaderWidget && restore.RestoreTts, "boss full restore");

                // 4. Real WPF ReaderFloatWindow HWND & WS_EX_TOOLWINDOW assertion
                ReaderFloatWindow win = new ReaderFloatWindow(null, true);
                try
                {
                    win.Show();
                    IntPtr hwnd = new WindowInteropHelper(win).Handle;
                    Check(hwnd != IntPtr.Zero, "float window HWND created");
                    int ex = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
                    Check((ex & Native.WS_EX_TOOLWINDOW) != 0, "float window has WS_EX_TOOLWINDOW");
                    win.ApplySettings(78, 28, true, false, "#5CE1E6");
                    Check(Math.Abs(win.Opacity - 0.78) < 0.02, "float active opacity applied");
                    win.SimulatePointerHover(false);
                    Check(Math.Abs(win.Opacity - 0.28) < 0.02, "float leave-dim opacity lowered");
                    win.SetPureTextMode(true);
                    Check(win.PureTextMode, "float pure-text toggle");
                }
                finally
                {
                    win.ForceClose();
                }

                // 5. DynamicIsland micro-reader push
                DynamicIsland island = new DynamicIsland(Dispatcher.CurrentDispatcher, Path.Combine(Path.GetTempPath(), "pw-r3-island-test.json"));
                try
                {
                    island.SetReaderLineEnabled(true);
                    IslandReaderSnapshot irs = new IslandReaderSnapshot();
                    irs.Enabled = true;
                    irs.Active = true;
                    irs.BookName = "测试小说";
                    irs.ChapterTitle = "第一章";
                    irs.CurrentLine = micro[0];
                    irs.LineCount = micro.Length;
                    island.SetReaderSnapshot(irs);
                    Check(island.ReaderLineEnabled && !island.ReaderBossHidden, "island reader state");
                    island.SetReaderBossHidden(true);
                    Check(island.ReaderBossHidden, "island boss hidden");
                }
                finally
                {
                    island.Dispose();
                }

                // 6. Widget discovery contract
                string realWidgetsDir = DesktopWidgetStore.DefaultWidgetsDir();
                string readerJson = Path.Combine(realWidgetsDir, "reader", "widget.json");
                if (File.Exists(readerJson))
                {
                    List<WidgetManifest> discovered = DesktopWidgetStore.Discover(realWidgetsDir);
                    WidgetManifest rw = null;
                    foreach (WidgetManifest m in discovered)
                    {
                        if (string.Equals(m.Id, "reader", StringComparison.OrdinalIgnoreCase)) { rw = m; break; }
                    }
                    Check(rw != null, "reader widget discovered");
                    Check(rw.Capabilities.Contains("reader") && rw.Capabilities.Contains("readercontrol")
                        && rw.Capabilities.Contains("mood") && rw.Capabilities.Contains("motion"),
                        "reader widget capabilities");
                }

                Console.WriteLine("READER_R3_SELFTEST PASS");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.ToString());
                return 1;
            }
        }
    }
}

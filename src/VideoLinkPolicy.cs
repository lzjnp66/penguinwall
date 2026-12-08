using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows;

namespace PenguinWall
{
    internal enum VideoDetachedMode
    {
        None = 0,
        Mini = 1,
        Cast = 2
    }

    internal sealed class VideoPlaybackSpec
    {
        public string ProxyUrl = "";
        public string SessionId = "";
        public bool IsHls;
        public string SourceId = "";
        public string DetailId = "";
        public string Title = "";
        public string EpisodeName = "";
        public string CoverUrl = "";
        public int LineIndex;
        public int EpisodeIndex;
        public int EpisodeCount;
        public double CurrentTime;
        public double Duration;
        public bool Paused;
        public int Volume = 80;
        public bool Muted;
        public double Rate = 1.0;
        public string Aspect = "contain";
        public bool SubOn = true;
        public int SubFontSize = 20;
        public double SubOffsetSec;
        public object[] SubCues = new object[0];
        public bool DmOn = true;
        public double DmOpacity = 0.85;
        public int DmFontSize = 18;
        public double DmArea = 0.5;
        public object[] DmItems = new object[0];
        public string ScreenDevice = "";
        public bool Motion = true;
        public bool CastAllowed = true;

        public VideoPlaybackSpec Clone()
        {
            VideoPlaybackSpec copy = new VideoPlaybackSpec();
            copy.ProxyUrl = ProxyUrl ?? "";
            copy.SessionId = SessionId ?? "";
            copy.IsHls = IsHls;
            copy.SourceId = SourceId ?? "";
            copy.DetailId = DetailId ?? "";
            copy.Title = Title ?? "";
            copy.EpisodeName = EpisodeName ?? "";
            copy.CoverUrl = CoverUrl ?? "";
            copy.LineIndex = LineIndex;
            copy.EpisodeIndex = EpisodeIndex;
            copy.EpisodeCount = EpisodeCount;
            copy.CurrentTime = CurrentTime;
            copy.Duration = Duration;
            copy.Paused = Paused;
            copy.Volume = VideoLinkPolicy.ClampVolume(Volume);
            copy.Muted = Muted;
            copy.Rate = VideoLinkPolicy.ClampRate(Rate);
            copy.Aspect = VideoLinkPolicy.NormalizeAspect(Aspect);
            copy.SubOn = SubOn;
            copy.SubFontSize = SubFontSize;
            copy.SubOffsetSec = SubOffsetSec;
            copy.SubCues = SubCues ?? new object[0];
            copy.DmOn = DmOn;
            copy.DmOpacity = DmOpacity;
            copy.DmFontSize = DmFontSize;
            copy.DmArea = DmArea;
            copy.DmItems = DmItems ?? new object[0];
            copy.ScreenDevice = ScreenDevice ?? "";
            copy.Motion = Motion;
            copy.CastAllowed = CastAllowed;
            return copy;
        }

        public Dictionary<string, object> ToJsonPayload()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["proxyUrl"] = ProxyUrl ?? "";
            d["sessionId"] = SessionId ?? "";
            d["isHls"] = IsHls;
            d["sourceId"] = SourceId ?? "";
            d["detailId"] = DetailId ?? "";
            d["title"] = Title ?? "";
            d["episodeName"] = EpisodeName ?? "";
            d["coverUrl"] = CoverUrl ?? "";
            d["lineIndex"] = LineIndex;
            d["episodeIndex"] = EpisodeIndex;
            d["episodeCount"] = EpisodeCount;
            d["currentTime"] = Math.Max(0.0, CurrentTime);
            d["duration"] = Math.Max(0.0, Duration);
            d["paused"] = Paused;
            d["volume"] = VideoLinkPolicy.ClampVolume(Volume);
            d["muted"] = Muted;
            d["rate"] = VideoLinkPolicy.ClampRate(Rate);
            d["aspect"] = VideoLinkPolicy.NormalizeAspect(Aspect);
            d["subOn"] = SubOn;
            d["subFontSize"] = Math.Max(12, Math.Min(40, SubFontSize));
            d["subOffsetSec"] = SubOffsetSec;
            d["subCues"] = SubCues ?? new object[0];
            d["dmOn"] = DmOn;
            d["dmOpacity"] = Math.Max(0.15, Math.Min(1.0, DmOpacity));
            d["dmFontSize"] = Math.Max(12, Math.Min(32, DmFontSize));
            d["dmArea"] = Math.Max(0.25, Math.Min(1.0, DmArea));
            d["dmItems"] = DmItems ?? new object[0];
            d["screenDevice"] = ScreenDevice ?? "";
            d["motion"] = Motion;
            d["castAllowed"] = CastAllowed;
            return d;
        }
    }

    /// <summary>
    /// §3.5 V3 pure linkage policies: tray pause, music exclusion, fullscreen/maximized pause,
    /// multi-screen resolution, media key routing, island subtitle &amp; mini window bounds.
    /// </summary>
    internal static class VideoLinkPolicy
    {
        public static bool ShouldPausePanelOnTrayHide(bool videoTrayPause, VideoDetachedMode mode)
        {
            return videoTrayPause && mode == VideoDetachedMode.None;
        }

        public static bool ShouldPauseMusicOnVideoPlay(bool videoPauseMusic, bool videoPlaying)
        {
            return videoPauseMusic && videoPlaying;
        }

        public static bool ShouldSuppressDesktopLyrics(bool videoPauseMusic, bool videoPlaying, VideoDetachedMode mode)
        {
            return mode == VideoDetachedMode.Cast || (videoPauseMusic && videoPlaying);
        }

        public static bool ShouldApplyMaximizedCover(bool videoCastActive, bool pauseOnMaximized)
        {
            return !videoCastActive && pauseOnMaximized;
        }

        public static bool ShouldApplyFullscreenPause(bool videoCastActive, bool pauseOnFullscreen)
        {
            return pauseOnFullscreen;
        }

        public static bool ShouldRouteMediaKeysToVideo(VideoDetachedMode mode, bool panelVideoPlaying, bool musicPlaying)
        {
            return mode != VideoDetachedMode.None || (panelVideoPlaying && !musicPlaying);
        }

        public static bool ShouldShowVideoInIsland(VideoDetachedMode mode)
        {
            return mode != VideoDetachedMode.None;
        }

        public static bool ShouldSuspendPanelWebView(bool panelDormant, VideoDetachedMode mode)
        {
            return panelDormant && mode == VideoDetachedMode.None;
        }

        public static int ResolveTargetScreenIndex(string requestedDevice, string[] deviceNames, int primaryIndex)
        {
            if (deviceNames == null || deviceNames.Length == 0) return -1;
            string req = (requestedDevice ?? "").Trim();
            if (req.Length > 0)
            {
                for (int i = 0; i < deviceNames.Length; i++)
                {
                    if (string.Equals(deviceNames[i], req, StringComparison.OrdinalIgnoreCase))
                        return i;
                }
            }
            if (primaryIndex >= 0 && primaryIndex < deviceNames.Length) return primaryIndex;
            return 0;
        }

        public static int ClampVolume(int volume)
        {
            if (volume < 0) return 0;
            if (volume > 100) return 100;
            return volume;
        }

        public static double ClampRate(double rate)
        {
            if (double.IsNaN(rate) || double.IsInfinity(rate)) return 1.0;
            if (rate < 0.25) return 0.25;
            if (rate > 4.0) return 4.0;
            return Math.Round(rate, 2);
        }

        public static string NormalizeAspect(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            if (s == "cover" || s == "16:9" || s == "4:3") return s;
            return "contain";
        }

        public static string ModeName(VideoDetachedMode mode)
        {
            if (mode == VideoDetachedMode.Mini) return "mini";
            if (mode == VideoDetachedMode.Cast) return "cast";
            return "none";
        }

        public static string FormatIslandSubtitle(VideoDetachedMode mode, string epName, bool paused)
        {
            string modeLabel = mode == VideoDetachedMode.Cast ? "桌面投放"
                : (mode == VideoDetachedMode.Mini ? "置顶小窗" : "影视播放");
            string ep = (epName ?? "").Trim();
            string baseText = ep.Length > 0 ? (ep + " · " + modeLabel) : modeLabel;
            return paused ? (baseText + "（已暂停）") : baseText;
        }

        public static Rect ClampMiniWindowBounds(double left, double top, double width, double height, Rect workArea)
        {
            double areaW = workArea.Width > 0 ? workArea.Width : 1280.0;
            double areaH = workArea.Height > 0 ? workArea.Height : 720.0;
            double maxW = Math.Max(320.0, Math.Round(areaW * 0.90));
            double maxH = Math.Max(180.0, Math.Round(areaH * 0.90));

            double w = (double.IsNaN(width) || double.IsInfinity(width) || width <= 0) ? 560.0 : width;
            double h = (double.IsNaN(height) || double.IsInfinity(height) || height <= 0) ? 315.0 : height;
            if (w < 320.0) w = 320.0;
            if (w > maxW) w = maxW;
            if (h < 180.0) h = 180.0;
            if (h > maxH) h = maxH;

            double x = double.IsNaN(left) || double.IsInfinity(left)
                ? (workArea.Right - w - 24.0)
                : left;
            double y = double.IsNaN(top) || double.IsInfinity(top)
                ? (workArea.Bottom - h - 24.0)
                : top;

            if (x < workArea.Left) x = workArea.Left;
            if (x + w > workArea.Right) x = Math.Max(workArea.Left, workArea.Right - w);
            if (y < workArea.Top) y = workArea.Top;
            if (y + h > workArea.Bottom) y = Math.Max(workArea.Top, workArea.Bottom - h);

            return new Rect(Math.Round(x), Math.Round(y), Math.Round(w), Math.Round(h));
        }
    }

    internal static class VideoV3SelfTest
    {
        private static void Check(bool cond, string msg)
        {
            if (!cond) throw new InvalidOperationException("VideoV3SelfTest failed: " + msg);
        }

        public static int Run()
        {
            try
            {
                // 1. Tray pause policy
                Check(VideoLinkPolicy.ShouldPausePanelOnTrayHide(true, VideoDetachedMode.None), "tray pause in none");
                Check(!VideoLinkPolicy.ShouldPausePanelOnTrayHide(false, VideoDetachedMode.None), "tray pause disabled");
                Check(!VideoLinkPolicy.ShouldPausePanelOnTrayHide(true, VideoDetachedMode.Mini), "mini keeps playing on tray hide");
                Check(!VideoLinkPolicy.ShouldPausePanelOnTrayHide(true, VideoDetachedMode.Cast), "cast keeps playing on tray hide");

                // 2. Music exclusion & desktop lyric suppression
                Check(VideoLinkPolicy.ShouldPauseMusicOnVideoPlay(true, true), "pause music when enabled and video playing");
                Check(!VideoLinkPolicy.ShouldPauseMusicOnVideoPlay(false, true), "no pause music when disabled");
                Check(!VideoLinkPolicy.ShouldPauseMusicOnVideoPlay(true, false), "no pause music when video paused");
                Check(VideoLinkPolicy.ShouldSuppressDesktopLyrics(true, true, VideoDetachedMode.None), "suppress lyrics on panel video");
                Check(VideoLinkPolicy.ShouldSuppressDesktopLyrics(false, false, VideoDetachedMode.Cast), "suppress lyrics on desktop cast");
                Check(!VideoLinkPolicy.ShouldSuppressDesktopLyrics(true, false, VideoDetachedMode.Mini), "do not suppress lyrics when mini paused and exclusion idle");

                // 3. PauseOnFullscreen / PauseOnMaximized policy during cast
                Check(!VideoLinkPolicy.ShouldApplyMaximizedCover(true, true), "cast ignores PauseOnMaximized");
                Check(VideoLinkPolicy.ShouldApplyMaximizedCover(false, true), "normal wallpaper obeys PauseOnMaximized");
                Check(VideoLinkPolicy.ShouldApplyFullscreenPause(true, true), "cast obeys PauseOnFullscreen");
                Check(!VideoLinkPolicy.ShouldApplyFullscreenPause(true, false), "cast respects PauseOnFullscreen=0");

                // 4. Media key routing & webview suspend guard
                Check(VideoLinkPolicy.ShouldRouteMediaKeysToVideo(VideoDetachedMode.Cast, false, true), "cast owns media keys");
                Check(VideoLinkPolicy.ShouldRouteMediaKeysToVideo(VideoDetachedMode.Mini, false, false), "mini owns media keys");
                Check(VideoLinkPolicy.ShouldRouteMediaKeysToVideo(VideoDetachedMode.None, true, false), "active panel video owns media keys when music paused");
                Check(!VideoLinkPolicy.ShouldRouteMediaKeysToVideo(VideoDetachedMode.None, false, true), "music keeps media keys");
                Check(!VideoLinkPolicy.ShouldSuspendPanelWebView(true, VideoDetachedMode.Cast), "do not suspend panel webview while casting");
                Check(!VideoLinkPolicy.ShouldSuspendPanelWebView(true, VideoDetachedMode.Mini), "do not suspend panel webview while mini active");
                Check(VideoLinkPolicy.ShouldSuspendPanelWebView(true, VideoDetachedMode.None), "suspend dormant panel when detached inactive");

                // 5. Screen resolution
                string[] screens = new string[] { @"\\.\DISPLAY1", @"\\.\DISPLAY2" };
                Check(VideoLinkPolicy.ResolveTargetScreenIndex(@"\\.\display2", screens, 0) == 1, "case-insensitive screen match");
                Check(VideoLinkPolicy.ResolveTargetScreenIndex(@"\\.\DISPLAY9", screens, 0) == 0, "missing screen falls back to primary");
                Check(VideoLinkPolicy.ResolveTargetScreenIndex("", screens, 1) == 1, "empty screen picks primary");
                Check(VideoLinkPolicy.ResolveTargetScreenIndex("", new string[0], 0) == -1, "empty screen array returns -1");

                // 6. Clamping & formatting
                Check(VideoLinkPolicy.ClampVolume(-5) == 0 && VideoLinkPolicy.ClampVolume(150) == 100, "clamp volume");
                Check(VideoLinkPolicy.ClampRate(0.1) == 0.25 && VideoLinkPolicy.ClampRate(6.0) == 4.0, "clamp rate");
                Check(VideoLinkPolicy.NormalizeAspect("COVER") == "cover" && VideoLinkPolicy.NormalizeAspect("bad") == "contain", "normalize aspect");
                Check(VideoLinkPolicy.FormatIslandSubtitle(VideoDetachedMode.Cast, "第3集", false) == "第3集 · 桌面投放", "cast subtitle");
                Check(VideoLinkPolicy.FormatIslandSubtitle(VideoDetachedMode.Mini, "第1集", true) == "第1集 · 置顶小窗（已暂停）", "mini paused subtitle");

                Rect wa = new Rect(0, 0, 1920, 1040);
                Rect tiny = VideoLinkPolicy.ClampMiniWindowBounds(-100, -50, 120, 90, wa);
                Check(tiny.Width == 320 && tiny.Height == 180 && tiny.Left == 0 && tiny.Top == 0, "mini window min clamp");
                Rect huge = VideoLinkPolicy.ClampMiniWindowBounds(1800, 1000, 3000, 2000, wa);
                Check(huge.Width <= Math.Round(1920 * 0.90) && huge.Height <= Math.Round(1040 * 0.90), "mini window max clamp");
                Check(huge.Right <= wa.Right && huge.Bottom <= wa.Bottom, "mini window stays inside workArea");

                // 7. Playback spec clone & payload
                VideoPlaybackSpec spec = new VideoPlaybackSpec();
                spec.ProxyUrl = "http://127.0.0.1:4680/v1/video/hls?sid=1";
                spec.Title = "测试剧集";
                spec.EpisodeName = "第1集";
                spec.Rate = 1.5;
                spec.Volume = 65;
                VideoPlaybackSpec cloned = spec.Clone();
                cloned.Title = "改名";
                Check(spec.Title == "测试剧集", "clone isolation");
                Dictionary<string, object> json = spec.ToJsonPayload();
                Check(Convert.ToString(json["proxyUrl"], CultureInfo.InvariantCulture) == spec.ProxyUrl, "json proxyUrl");
                Check(Convert.ToInt32(json["volume"], CultureInfo.InvariantCulture) == 65, "json volume");

                // 8. Surface HTML contract
                string castHtml = VideoSurfacePage.BuildHtml("cast");
                string miniHtml = VideoSurfacePage.BuildHtml("mini");
                Check(castHtml.Contains("<video id=\"v\"") && castHtml.Contains("<canvas id=\"dm\"") && !castHtml.Contains("vidMiniBar"), "cast html minimal");
                Check(miniHtml.Contains("vidMiniTop") && miniHtml.Contains("vidMiniBot") && miniHtml.Contains("switchCast"), "mini html controls");
                Check(miniHtml.Contains("prefers-reduced-motion"), "mini html respects reduced motion");

                Console.WriteLine("VIDEO_V3_SELFTEST PASS");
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

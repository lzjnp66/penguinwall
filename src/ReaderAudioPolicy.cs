using System;

namespace PenguinWall
{
    /// <summary>阅读听书策略与参数规整（§3.6 R2 纯静态策略，零外部依赖，严格 C# 5）。</summary>
    internal static class ReaderAudioPolicy
    {
        public const int DefaultDuckVolumePercent = 25;

        public static bool IsValidHttpTtsTemplate(string raw)
        {
            string s = (raw ?? "").Trim();
            if (s.Length == 0) return false;
            Uri u;
            if (!Uri.TryCreate(s, UriKind.Absolute, out u)) return false;
            return string.Equals(u.Scheme, "http", StringComparison.OrdinalIgnoreCase)
                || string.Equals(u.Scheme, "https", StringComparison.OrdinalIgnoreCase);
        }

        public static string NormalizeTtsEngine(string raw, string httpTemplate)
        {
            string engine = (raw ?? "").Trim().ToLowerInvariant();
            if (engine == "http" && IsValidHttpTtsTemplate(httpTemplate)) return "http";
            return "sapi";
        }

        public static string NormalizeMusicMode(string raw)
        {
            string mode = (raw ?? "").Trim().ToLowerInvariant();
            if (mode == "duck" || mode == "none" || mode == "pause") return mode;
            return "pause";
        }

        public static int ClampDuckVolume(int percent)
        {
            if (percent < 5) return 5;
            if (percent > 80) return 80;
            return percent;
        }

        public static int ClampTtsRate(int rate)
        {
            if (rate < -5) return -5;
            if (rate > 5) return 5;
            return rate;
        }

        public static bool ShouldPauseVideoOnTtsStart(bool ttsPlaying)
        {
            return ttsPlaying;
        }

        public static bool ShouldStopTtsOnVideoStart(bool videoPlaying)
        {
            return videoPlaying;
        }

        /// <summary>返回听书状态变化时音乐应执行的动作：pause / duck / restore / none。</summary>
        public static string ComputeMusicAction(string musicMode, bool ttsPlaying)
        {
            string mode = NormalizeMusicMode(musicMode);
            if (!ttsPlaying) return "restore";
            if (mode == "pause") return "pause";
            if (mode == "duck") return "duck";
            return "none";
        }
    }
}

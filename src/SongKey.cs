using System;
using System.Collections.Generic;
using System.Globalization;

namespace PenguinWall
{
    /// <summary>
    /// 「同一首歌」的归一化规则。换源守卫（M15）要它，动画库按歌名匹配（M17）也要它，
    /// 所以抽成一份：以后改规则两边一起变，不会出现「换源认这是一首、动画库认那是另一首」。
    /// </summary>
    internal static class SongKey
    {
        /// <summary>"（Live版）"、feat.、「」、空格、大小写都不算差别。</summary>
        public static string TitleKey(string title)
        {
            if (string.IsNullOrEmpty(title)) return "";
            System.Text.StringBuilder text = new System.Text.StringBuilder(title.Length);
            int depth = 0;
            foreach (char c in title.ToLowerInvariant())
            {
                if (c == '(' || c == '（' || c == '[' || c == '【') { depth++; continue; }
                if (c == ')' || c == '）' || c == ']' || c == '】') { if (depth > 0) depth--; continue; }
                if (depth > 0) continue;
                if (char.IsLetterOrDigit(c)) text.Append(c);
            }
            return text.ToString();
        }

        /// <summary>"wy:347230"：平台 + 平台 id。缺一个就回空串 —— 不猜。</summary>
        public static string TrackKey(Dictionary<string, object> track)
        {
            if (track == null) return "";
            return TrackKey(Str(track, "source"), Str(track, "id"));
        }

        public static string TrackKey(string source, string id)
        {
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return "";
            return source.Trim() + ":" + id.Trim();
        }

        /// <summary>一首歌可能是同一个平台上不同 id（现场版、重制版），所以绑定是数组。</summary>
        public static bool SameKey(List<string> keys, string wanted)
        {
            if (keys == null || keys.Count == 0 || string.IsNullOrEmpty(wanted)) return false;
            for (int i = 0; i < keys.Count; i++)
                if (string.Equals(keys[i], wanted, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        private static string Str(Dictionary<string, object> map, string key)
        {
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return null;
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }
    }
}

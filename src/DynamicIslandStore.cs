using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;

namespace PenguinWall
{
    internal enum IslandVisualMode
    {
        Hidden,
        Sliver,
        Compact,
        Expanded
    }

    /// <summary>
    /// Three-state policy and geometry helpers for §3.4B Dynamic Island.
    /// </summary>
    internal static class DynamicIslandPolicy
    {
        public const double StageWidth = 592.0;
        public const double StageHeight = 352.0;
        public const double SliverWidth = 148.0;
        public const double SliverHeight = 10.0;
        public const double CompactWidth = 296.0;
        public const double CompactHeight = 40.0;
        public const double ExpandedWidth = 560.0;
        public const double ExpandedHeight = 312.0;

        public static int ClampOpacity(int value)
        {
            return Math.Max(25, Math.Min(95, value));
        }

        public static IslandVisualMode ComputeBaseMode(bool enabled, bool fullscreenOrLock, bool autoSliver, bool primaryMaximized)
        {
            if (!enabled || fullscreenOrLock) return IslandVisualMode.Hidden;
            if (autoSliver && primaryMaximized) return IslandVisualMode.Sliver;
            return IslandVisualMode.Compact;
        }

        public static IslandVisualMode ComputeEffectiveMode(
            bool enabled,
            bool fullscreenOrLock,
            bool autoSliver,
            bool primaryMaximized,
            bool expandedRequested)
        {
            if (!enabled || fullscreenOrLock) return IslandVisualMode.Hidden;
            if (expandedRequested) return IslandVisualMode.Expanded;
            return ComputeBaseMode(enabled, fullscreenOrLock, autoSliver, primaryMaximized);
        }

        public static Point ComputeStageTopLeft(Rect workArea, double stageWidth, double stageHeight)
        {
            double x = workArea.Left + Math.Round((workArea.Width - stageWidth) * 0.5);
            if (x < workArea.Left) x = workArea.Left;
            double y = workArea.Top;
            return new Point(x, y);
        }

        public static bool IsBorderlessFullscreenRect(RECT frame, System.Drawing.Rectangle screenBounds)
        {
            if (frame.Width <= 0 || frame.Height <= 0 || screenBounds.Width <= 0 || screenBounds.Height <= 0)
                return false;
            return Math.Abs(frame.Left - screenBounds.Left) <= 2
                && Math.Abs(frame.Top - screenBounds.Top) <= 2
                && Math.Abs(frame.Right - screenBounds.Right) <= 2
                && Math.Abs(frame.Bottom - screenBounds.Bottom) <= 2;
        }

        public static bool IsMaximizedCoverRect(RECT frame, System.Drawing.Rectangle screenBounds)
        {
            if (frame.Width <= 0 || frame.Height <= 0 || screenBounds.Width <= 0 || screenBounds.Height <= 0)
                return false;
            int left = Math.Max(frame.Left, screenBounds.Left);
            int top = Math.Max(frame.Top, screenBounds.Top);
            int right = Math.Min(frame.Right, screenBounds.Right);
            int bottom = Math.Min(frame.Bottom, screenBounds.Bottom);
            if (right <= left || bottom <= top) return false;
            double area = (double)(right - left) * (bottom - top);
            double screenArea = (double)screenBounds.Width * screenBounds.Height;
            return (area / screenArea) >= 0.88;
        }

        public static string ModeName(IslandVisualMode mode)
        {
            switch (mode)
            {
                case IslandVisualMode.Sliver: return "sliver";
                case IslandVisualMode.Compact: return "compact";
                case IslandVisualMode.Expanded: return "expanded";
                default: return "hidden";
            }
        }
    }

    /// <summary>
    /// Pure-path-reference persistence for §3.4B temporary file stash shelf.
    /// Stores references in data\island-stash.json; never moves, renames, or deletes user files on disk.
    /// </summary>
    internal static class DynamicIslandStore
    {
        public const int MaxStashItems = 32;

        public static List<string> Load(string path)
        {
            List<string> items = new List<string>();
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return items;
            try
            {
                string raw = File.ReadAllText(path, new UTF8Encoding(false));
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 4 * 1024 * 1024;
                Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null) return items;
                object rawItems;
                if (!root.TryGetValue("items", out rawItems) || rawItems == null) return items;
                System.Collections.IEnumerable seq = rawItems as System.Collections.IEnumerable;
                if (seq == null || rawItems is string) return items;

                HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (object entry in seq)
                {
                    if (entry == null) continue;
                    string s = Convert.ToString(entry, CultureInfo.InvariantCulture).Trim();
                    if (s.Length == 0) continue;
                    if (seen.Add(s))
                    {
                        items.Add(s);
                        if (items.Count >= MaxStashItems) break;
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Write("island: stash load failed (" + path + "): " + ex.Message);
            }
            return items;
        }

        public static bool Save(string path, List<string> items)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

                List<string> clean = new List<string>();
                if (items != null)
                {
                    HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    foreach (string raw in items)
                    {
                        string s = (raw ?? "").Trim();
                        if (s.Length > 0 && seen.Add(s))
                        {
                            clean.Add(s);
                            if (clean.Count >= MaxStashItems) break;
                        }
                    }
                }

                Dictionary<string, object> root = new Dictionary<string, object>();
                root["version"] = 1;
                root["items"] = clean.ToArray();

                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 4 * 1024 * 1024;
                string serialized = json.Serialize(root);

                // Atomic store persistence only (touches data\island-stash.json, never user files)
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
                Log.Write("island: stash save failed (" + path + "): " + ex.Message);
                return false;
            }
        }

        public static int MergePaths(List<string> stash, IEnumerable<string> incoming, out List<string> addedPaths)
        {
            addedPaths = new List<string>();
            if (stash == null || incoming == null) return 0;

            HashSet<string> existing = new HashSet<string>(stash, StringComparer.OrdinalIgnoreCase);
            List<string> toPrepend = new List<string>();
            foreach (string raw in incoming)
            {
                string s = (raw ?? "").Trim();
                if (s.Length == 0) continue;
                if (existing.Add(s))
                {
                    toPrepend.Add(s);
                    addedPaths.Add(s);
                }
            }

            if (toPrepend.Count == 0) return 0;

            for (int i = toPrepend.Count - 1; i >= 0; i--)
            {
                stash.Insert(0, toPrepend[i]);
            }
            if (stash.Count > MaxStashItems)
            {
                stash.RemoveRange(MaxStashItems, stash.Count - MaxStashItems);
            }
            return toPrepend.Count;
        }

        public static bool RemovePath(List<string> stash, string path)
        {
            if (stash == null || string.IsNullOrEmpty(path)) return false;
            for (int i = 0; i < stash.Count; i++)
            {
                if (string.Equals(stash[i], path, StringComparison.OrdinalIgnoreCase))
                {
                    stash.RemoveAt(i);
                    return true;
                }
            }
            return false;
        }

        public static string[] FilterExistingPaths(IEnumerable<string> paths)
        {
            List<string> result = new List<string>();
            if (paths == null) return result.ToArray();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string raw in paths)
            {
                string p = (raw ?? "").Trim();
                if (p.Length == 0 || !seen.Add(p)) continue;
                if (File.Exists(p) || Directory.Exists(p)) result.Add(p);
            }
            return result.ToArray();
        }
    }
}

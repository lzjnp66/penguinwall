using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;

namespace PenguinWall
{
    internal sealed class ShelfGroup
    {
        public string Id = "";
        public string Name = "";
        public string Kind = "group";
        public string FolderPath = "";
        public List<string> Items = new List<string>();
        public string Animation = "card";
        public double X = 28;
        public double Y = 28;
        public bool Pinned;
        public string Accent = "";
        public bool AutoGroup;
    }

    internal sealed class ShelfHubPosition
    {
        public bool HasPosition;
        public double X;
        public double Y;
    }

    internal sealed class ShelfSectorSpec
    {
        public double StartDeg;
        public double SweepDeg;
        public double Radius;
        public Point Origin;
        public string Quadrant = "top-right";
    }

    internal sealed class ShelfNodePos
    {
        public double X;
        public double Y;
        public double AngleDeg;

        public ShelfNodePos() { }

        public ShelfNodePos(double x, double y, double angleDeg)
        {
            X = x;
            Y = y;
            AngleDeg = angleDeg;
        }
    }

    /// <summary>
    /// Pure-path-reference persistence and desktop scanning for §3.4A glass shelf groups.
    /// Never moves, renames, or deletes user files on disk.
    /// </summary>
    internal static class DesktopShelfStore
    {
        private static readonly HashSet<string> AppExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".exe", ".lnk", ".url", ".bat", ".cmd", ".msi", ".appref-ms", ".msc"
        };

        private static readonly HashSet<string> MediaExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".ico", ".tif", ".tiff",
            ".mp4", ".mkv", ".avi", ".mov", ".webm", ".wmv", ".flv",
            ".mp3", ".flac", ".wav", ".aac", ".ogg", ".m4a", ".wma"
        };

        public static string NormalizeAnimation(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            if (s == "center" || s == "strip" || s == "radial") return s;
            return "card";
        }

        public static string NormalizeKind(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            return s == "folder" ? "folder" : "group";
        }

        public static List<ShelfGroup> Load(string path)
        {
            ShelfHubPosition ignored;
            return LoadWithHub(path, out ignored);
        }

        public static List<ShelfGroup> LoadWithHub(string path, out ShelfHubPosition hubPos)
        {
            hubPos = new ShelfHubPosition();
            List<ShelfGroup> groups = new List<ShelfGroup>();
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return groups;
            try
            {
                string raw = File.ReadAllText(path, new UTF8Encoding(false));
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 16 * 1024 * 1024;
                Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null) return groups;
                if (root.ContainsKey("hubX") && root.ContainsKey("hubY"))
                {
                    double hx = Num(root, "hubX", double.NaN);
                    double hy = Num(root, "hubY", double.NaN);
                    if (!double.IsNaN(hx) && !double.IsNaN(hy))
                    {
                        hubPos.HasPosition = true;
                        hubPos.X = hx;
                        hubPos.Y = hy;
                    }
                }
                object rawGroups;
                if (!root.TryGetValue("groups", out rawGroups) || rawGroups == null) return groups;
                System.Collections.IEnumerable seq = rawGroups as System.Collections.IEnumerable;
                if (seq == null) return groups;
                foreach (object item in seq)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    ShelfGroup g = new ShelfGroup();
                    g.Id = Str(d, "id") ?? "";
                    if (string.IsNullOrEmpty(g.Id)) continue;
                    g.Name = Str(d, "name") ?? "未命名分组";
                    g.Kind = NormalizeKind(Str(d, "kind"));
                    g.FolderPath = Str(d, "folderPath") ?? "";
                    g.Animation = NormalizeAnimation(Str(d, "animation"));
                    g.X = Num(d, "x", 28);
                    g.Y = Num(d, "y", 28);
                    g.Pinned = Bool(d, "pinned");
                    g.Accent = Str(d, "accent") ?? "";
                    g.AutoGroup = Bool(d, "autoGroup");

                    object rawItems;
                    if (d.TryGetValue("items", out rawItems) && rawItems != null)
                    {
                        System.Collections.IEnumerable iseq = rawItems as System.Collections.IEnumerable;
                        if (iseq != null)
                        {
                            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                            foreach (object p in iseq)
                            {
                                string sp = p == null ? "" : Convert.ToString(p, CultureInfo.InvariantCulture).Trim();
                                if (sp.Length > 0 && seen.Add(sp)) g.Items.Add(sp);
                            }
                        }
                    }
                    groups.Add(g);
                }
            }
            catch (Exception ex)
            {
                Log.Write("shelf: store load failed (" + path + "): " + ex.Message);
            }
            return groups;
        }

        public static bool Save(string path, List<ShelfGroup> groups)
        {
            return SaveWithHub(path, groups, null);
        }

        public static bool SaveWithHub(string path, List<ShelfGroup> groups, ShelfHubPosition hubPos)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

                List<object> outGroups = new List<object>();
                if (groups != null)
                {
                    foreach (ShelfGroup g in groups)
                    {
                        if (g == null || string.IsNullOrEmpty(g.Id)) continue;
                        Dictionary<string, object> gd = new Dictionary<string, object>();
                        gd["id"] = g.Id;
                        gd["name"] = g.Name ?? "";
                        gd["kind"] = NormalizeKind(g.Kind);
                        gd["folderPath"] = g.FolderPath ?? "";
                        gd["items"] = g.Items != null ? g.Items.ToArray() : new string[0];
                        gd["animation"] = NormalizeAnimation(g.Animation);
                        gd["x"] = Math.Round(g.X, 1);
                        gd["y"] = Math.Round(g.Y, 1);
                        gd["pinned"] = g.Pinned;
                        gd["accent"] = g.Accent ?? "";
                        gd["autoGroup"] = g.AutoGroup;
                        outGroups.Add(gd);
                    }
                }

                Dictionary<string, object> root = new Dictionary<string, object>();
                root["version"] = 1;
                if (hubPos != null && hubPos.HasPosition)
                {
                    root["hubX"] = Math.Round(hubPos.X, 1);
                    root["hubY"] = Math.Round(hubPos.Y, 1);
                }
                root["groups"] = outGroups.ToArray();

                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 16 * 1024 * 1024;
                string serialized = json.Serialize(root);

                // Atomic store persistence only (touches data\desktop-shelf.json, never user desktop files)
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
                Log.Write("shelf: store save failed (" + path + "): " + ex.Message);
                return false;
            }
        }

        public static string ClassifyDesktopEntry(string fullPath, bool isDirectory)
        {
            if (isDirectory) return "folders";
            string ext = "";
            try { ext = Path.GetExtension(fullPath) ?? ""; }
            catch (Exception) { ext = ""; }
            if (AppExts.Contains(ext)) return "apps";
            if (MediaExts.Contains(ext)) return "media";
            return "docs";
        }

        public static List<ShelfGroup> ScanDesktopDirectories(string userDesktop, string commonDesktop, Rect workArea)
        {
            List<string> apps = new List<string>();
            List<string> docs = new List<string>();
            List<string> media = new List<string>();
            List<string> folders = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            string[] roots = new string[] { userDesktop, commonDesktop };
            foreach (string root in roots)
            {
                if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
                try
                {
                    DirectoryInfo di = new DirectoryInfo(root);
                    foreach (DirectoryInfo sub in di.GetDirectories())
                    {
                        if ((sub.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                        if (!seen.Add(sub.FullName)) continue;
                        folders.Add(sub.FullName);
                    }
                    foreach (FileInfo fi in di.GetFiles())
                    {
                        if (string.Equals(fi.Name, "desktop.ini", StringComparison.OrdinalIgnoreCase)) continue;
                        if ((fi.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                        if (!seen.Add(fi.FullName)) continue;
                        string cat = ClassifyDesktopEntry(fi.FullName, false);
                        if (cat == "apps") apps.Add(fi.FullName);
                        else if (cat == "media") media.Add(fi.FullName);
                        else docs.Add(fi.FullName);
                    }
                }
                catch (Exception ex)
                {
                    Log.Write("shelf: scan directory failed (" + root + "): " + ex.Message);
                }
            }

            apps.Sort(StringComparer.CurrentCultureIgnoreCase);
            docs.Sort(StringComparer.CurrentCultureIgnoreCase);
            media.Sort(StringComparer.CurrentCultureIgnoreCase);
            folders.Sort(StringComparer.CurrentCultureIgnoreCase);

            List<ShelfGroup> built = new List<ShelfGroup>();
            AddAutoGroupIfNonEmpty(built, "auto-apps", "应用", apps);
            AddAutoGroupIfNonEmpty(built, "auto-docs", "文档", docs);
            AddAutoGroupIfNonEmpty(built, "auto-media", "媒体", media);
            AddAutoGroupIfNonEmpty(built, "auto-folders", "文件夹", folders);

            AssignInitialPositions(built, workArea);
            return built;
        }

        private static void AddAutoGroupIfNonEmpty(List<ShelfGroup> target, string id, string name, List<string> items)
        {
            if (items == null || items.Count == 0) return;
            ShelfGroup g = new ShelfGroup();
            g.Id = id;
            g.Name = name;
            g.Kind = "group";
            g.Animation = "card";
            g.AutoGroup = true;
            g.Items = new List<string>(items);
            target.Add(g);
        }

        public static void AssignInitialPositions(List<ShelfGroup> groups, Rect workArea)
        {
            if (groups == null || groups.Count == 0) return;
            double startX = workArea.Left + 28;
            double startY = workArea.Top + 28;
            double maxY = Math.Max(startY + 120, workArea.Bottom - 116);
            double x = startX;
            double y = startY;
            foreach (ShelfGroup g in groups)
            {
                Point clamped = ShelfLayout.ClampDockPosition(x, y, ShelfLayout.DockWidth, ShelfLayout.DockHeight, workArea);
                g.X = clamped.X;
                g.Y = clamped.Y;
                y += 112;
                if (y > maxY)
                {
                    y = startY;
                    x += 104;
                }
            }
        }

        public static List<string> ListFolderEntries(string folderPath, int maxCount)
        {
            List<string> result = new List<string>();
            if (string.IsNullOrEmpty(folderPath) || !Directory.Exists(folderPath)) return result;
            if (maxCount <= 0) maxCount = 64;
            try
            {
                DirectoryInfo di = new DirectoryInfo(folderPath);
                List<string> dirs = new List<string>();
                foreach (DirectoryInfo sub in di.GetDirectories())
                {
                    if ((sub.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                    dirs.Add(sub.FullName);
                }
                dirs.Sort(StringComparer.CurrentCultureIgnoreCase);
                foreach (string d in dirs)
                {
                    result.Add(d);
                    if (result.Count >= maxCount) return result;
                }

                List<string> files = new List<string>();
                foreach (FileInfo fi in di.GetFiles())
                {
                    if (string.Equals(fi.Name, "desktop.ini", StringComparison.OrdinalIgnoreCase)) continue;
                    if ((fi.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                    files.Add(fi.FullName);
                }
                files.Sort(StringComparer.CurrentCultureIgnoreCase);
                foreach (string f in files)
                {
                    result.Add(f);
                    if (result.Count >= maxCount) return result;
                }
            }
            catch (Exception ex)
            {
                Log.Write("shelf: list folder failed (" + folderPath + "): " + ex.Message);
            }
            return result;
        }

        public static List<string> GetEffectiveItems(ShelfGroup group, int maxCount)
        {
            if (group == null) return new List<string>();
            if (maxCount <= 0) maxCount = 64;
            if (NormalizeKind(group.Kind) == "folder")
                return ListFolderEntries(group.FolderPath, maxCount);

            List<string> list = new List<string>();
            if (group.Items != null)
            {
                foreach (string p in group.Items)
                {
                    if (string.IsNullOrEmpty(p)) continue;
                    list.Add(p);
                    if (list.Count >= maxCount) break;
                }
            }
            return list;
        }

        private static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null
                ? Convert.ToString(v, CultureInfo.InvariantCulture) : null;
        }

        private static bool Bool(Dictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v) || v == null) return false;
            if (v is bool) return (bool)v;
            string s = Convert.ToString(v, CultureInfo.InvariantCulture);
            return s == "1" || s.Equals("true", StringComparison.OrdinalIgnoreCase);
        }

        private static double Num(Dictionary<string, object> d, string key, double fallback)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v) || v == null) return fallback;
            if (v is double) return (double)v;
            if (v is int) return (int)v;
            double parsed;
            return double.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture),
                NumberStyles.Float, CultureInfo.InvariantCulture, out parsed) ? parsed : fallback;
        }
    }

    internal static class ShelfLayout
    {
        public const double DockWidth = 86;
        public const double DockHeight = 104;
        public const double HubWindowSize = 84;
        public const double HubCardSize = 64;

        public static Point DefaultHubPosition(Rect workArea)
        {
            double x = workArea.Left + 26;
            double y = workArea.Bottom - HubWindowSize - 26;
            return ClampDockPosition(x, y, HubWindowSize, HubWindowSize, workArea);
        }

        public static ShelfSectorSpec ComputeHubSector(Point hubCenter, Rect workArea, int groupCount)
        {
            double pad = 18.0;
            double spaceLeft = Math.Max(0, hubCenter.X - workArea.Left - pad);
            double spaceRight = Math.Max(0, workArea.Right - hubCenter.X - pad);
            double spaceTop = Math.Max(0, hubCenter.Y - workArea.Top - pad);
            double spaceBottom = Math.Max(0, workArea.Bottom - hubCenter.Y - pad);

            ShelfSectorSpec spec = new ShelfSectorSpec();
            double idealR = groupCount > 4 ? 395.0 : 356.0;

            bool centerX = Math.Abs(spaceRight - spaceLeft) < workArea.Width * 0.20;
            if (centerX && spaceTop < spaceBottom * 0.45)
            {
                spec.Quadrant = "bottom-fan";
                spec.StartDeg = 35.0;
                spec.SweepDeg = 110.0;
                double maxHalfW = Math.Min(spaceLeft, spaceRight) / Math.Max(0.2, Math.Cos(35.0 * Math.PI / 180.0));
                double availR = Math.Min(maxHalfW, spaceBottom);
                spec.Radius = Math.Max(220.0, Math.Min(idealR, availR));
            }
            else if (centerX && spaceBottom < spaceTop * 0.45)
            {
                spec.Quadrant = "top-fan";
                spec.StartDeg = -145.0;
                spec.SweepDeg = 110.0;
                double maxHalfW = Math.Min(spaceLeft, spaceRight) / Math.Max(0.2, Math.Cos(35.0 * Math.PI / 180.0));
                double availR = Math.Min(maxHalfW, spaceTop);
                spec.Radius = Math.Max(220.0, Math.Min(idealR, availR));
            }
            else if (spaceRight >= spaceLeft && spaceTop >= spaceBottom)
            {
                spec.Quadrant = "top-right";
                spec.StartDeg = -90.0;
                spec.SweepDeg = 90.0;
                spec.Radius = Math.Max(240.0, Math.Min(idealR, Math.Min(spaceRight, spaceTop)));
            }
            else if (spaceRight < spaceLeft && spaceTop >= spaceBottom)
            {
                spec.Quadrant = "top-left";
                spec.StartDeg = -180.0;
                spec.SweepDeg = 90.0;
                spec.Radius = Math.Max(240.0, Math.Min(idealR, Math.Min(spaceLeft, spaceTop)));
            }
            else if (spaceRight >= spaceLeft && spaceTop < spaceBottom)
            {
                spec.Quadrant = "bottom-right";
                spec.StartDeg = 0.0;
                spec.SweepDeg = 90.0;
                spec.Radius = Math.Max(240.0, Math.Min(idealR, Math.Min(spaceRight, spaceBottom)));
            }
            else
            {
                spec.Quadrant = "bottom-left";
                spec.StartDeg = 90.0;
                spec.SweepDeg = 90.0;
                spec.Radius = Math.Max(240.0, Math.Min(idealR, Math.Min(spaceLeft, spaceBottom)));
            }

            // Clamp origin gently inward if needed so the swept sector arc stays inside workArea
            double minOx = workArea.Left + pad;
            double maxOx = Math.Max(minOx, workArea.Right - pad);
            double minOy = workArea.Top + pad;
            double maxOy = Math.Max(minOy, workArea.Bottom - pad);

            double ox = hubCenter.X;
            double oy = hubCenter.Y;
            if (spec.Quadrant == "top-right")
            {
                maxOx = Math.Max(minOx, workArea.Right - pad - spec.Radius);
                minOy = Math.Min(maxOy, workArea.Top + pad + spec.Radius);
            }
            else if (spec.Quadrant == "top-left")
            {
                minOx = Math.Min(maxOx, workArea.Left + pad + spec.Radius);
                minOy = Math.Min(maxOy, workArea.Top + pad + spec.Radius);
            }
            else if (spec.Quadrant == "bottom-right")
            {
                maxOx = Math.Max(minOx, workArea.Right - pad - spec.Radius);
                maxOy = Math.Max(minOy, workArea.Bottom - pad - spec.Radius);
            }
            else if (spec.Quadrant == "bottom-left")
            {
                minOx = Math.Min(maxOx, workArea.Left + pad + spec.Radius);
                maxOy = Math.Max(minOy, workArea.Bottom - pad - spec.Radius);
            }
            else if (spec.Quadrant == "bottom-fan")
            {
                double xSpan = Math.Cos(35.0 * Math.PI / 180.0) * spec.Radius;
                minOx = Math.Min(maxOx, workArea.Left + pad + xSpan);
                maxOx = Math.Max(minOx, workArea.Right - pad - xSpan);
                maxOy = Math.Max(minOy, workArea.Bottom - pad - spec.Radius);
            }
            else if (spec.Quadrant == "top-fan")
            {
                double xSpan = Math.Cos(35.0 * Math.PI / 180.0) * spec.Radius;
                minOx = Math.Min(maxOx, workArea.Left + pad + xSpan);
                maxOx = Math.Max(minOx, workArea.Right - pad - xSpan);
                minOy = Math.Min(maxOy, workArea.Top + pad + spec.Radius);
            }

            ox = Math.Max(minOx, Math.Min(maxOx, ox));
            oy = Math.Max(minOy, Math.Min(maxOy, oy));
            spec.Origin = new Point(Math.Round(ox), Math.Round(oy));
            return spec;
        }

        public static List<ShelfNodePos> ComputeSectorCardPositions(
            ShelfSectorSpec spec, int count, double cardW, double cardH, Rect workArea)
        {
            List<ShelfNodePos> result = new List<ShelfNodePos>();
            if (spec == null || count <= 0) return result;

            double pad = 12.0;
            double halfW = cardW * 0.5;
            double halfH = cardH * 0.5;
            double minX = workArea.Left + pad;
            double minY = workArea.Top + pad;
            double maxX = Math.Max(minX, workArea.Right - cardW - pad);
            double maxY = Math.Max(minY, workArea.Bottom - cardH - pad);

            if (count <= 4)
            {
                double r = spec.Radius * 0.72;
                double edgePad = count == 1 ? spec.SweepDeg * 0.5 : 16.0;
                double usable = Math.Max(0.0, spec.SweepDeg - edgePad * 2.0);
                for (int i = 0; i < count; i++)
                {
                    double deg = count == 1
                        ? (spec.StartDeg + spec.SweepDeg * 0.5)
                        : (spec.StartDeg + edgePad + (usable * i) / (count - 1));
                    double rad = deg * (Math.PI / 180.0);
                    double x = Math.Round(spec.Origin.X + Math.Cos(rad) * r - halfW);
                    double y = Math.Round(spec.Origin.Y + Math.Sin(rad) * r - halfH);
                    x = Math.Max(minX, Math.Min(maxX, x));
                    y = Math.Max(minY, Math.Min(maxY, y));
                    result.Add(new ShelfNodePos(x, y, deg));
                }
                return result;
            }

            int outerCount = (count + 1) / 2;
            int innerCount = count - outerCount;
            double rOuter = spec.Radius * 0.76;
            double rInner = spec.Radius * 0.44;

            for (int i = 0; i < outerCount; i++)
            {
                double edgePad = outerCount == 1 ? spec.SweepDeg * 0.5 : 14.0;
                double usable = Math.Max(0.0, spec.SweepDeg - edgePad * 2.0);
                double deg = outerCount == 1
                    ? (spec.StartDeg + spec.SweepDeg * 0.5)
                    : (spec.StartDeg + edgePad + (usable * i) / (outerCount - 1));
                double rad = deg * (Math.PI / 180.0);
                double x = Math.Round(spec.Origin.X + Math.Cos(rad) * rOuter - halfW);
                double y = Math.Round(spec.Origin.Y + Math.Sin(rad) * rOuter - halfH);
                x = Math.Max(minX, Math.Min(maxX, x));
                y = Math.Max(minY, Math.Min(maxY, y));
                result.Add(new ShelfNodePos(x, y, deg));
            }

            for (int j = 0; j < innerCount; j++)
            {
                double edgePad = innerCount == 1 ? spec.SweepDeg * 0.5 : 22.0;
                double usable = Math.Max(0.0, spec.SweepDeg - edgePad * 2.0);
                double deg = innerCount == 1
                    ? (spec.StartDeg + spec.SweepDeg * 0.5)
                    : (spec.StartDeg + edgePad + (usable * j) / (innerCount - 1));
                double rad = deg * (Math.PI / 180.0);
                double x = Math.Round(spec.Origin.X + Math.Cos(rad) * rInner - halfW);
                double y = Math.Round(spec.Origin.Y + Math.Sin(rad) * rInner - halfH);
                x = Math.Max(minX, Math.Min(maxX, x));
                y = Math.Max(minY, Math.Min(maxY, y));
                result.Add(new ShelfNodePos(x, y, deg));
            }
            return result;
        }

        public static Point ClampDockPosition(double x, double y, double dockW, double dockH, Rect workArea)
        {
            double pad = 8;
            double minX = workArea.Left + pad;
            double minY = workArea.Top + pad;
            double maxX = Math.Max(minX, workArea.Right - dockW - pad);
            double maxY = Math.Max(minY, workArea.Bottom - dockH - pad);
            double cx = Math.Max(minX, Math.Min(maxX, x));
            double cy = Math.Max(minY, Math.Min(maxY, y));
            return new Point(cx, cy);
        }

        public static Rect ClampRect(double x, double y, double w, double h, Rect workArea, double pad)
        {
            double safeW = Math.Min(w, Math.Max(120, workArea.Width - pad * 2));
            double safeH = Math.Min(h, Math.Max(80, workArea.Height - pad * 2));
            double minX = workArea.Left + pad;
            double minY = workArea.Top + pad;
            double maxX = Math.Max(minX, workArea.Right - safeW - pad);
            double maxY = Math.Max(minY, workArea.Bottom - safeH - pad);
            return new Rect(
                Math.Max(minX, Math.Min(maxX, x)),
                Math.Max(minY, Math.Min(maxY, y)),
                safeW, safeH);
        }

        public static Rect ComputeCardRect(Rect anchor, Size panelSize, Rect workArea, out Point origin)
        {
            double gap = 12;
            double pad = 12;
            double w = Math.Min(panelSize.Width, Math.Max(180, workArea.Width - pad * 2));
            double h = Math.Min(panelSize.Height, Math.Max(140, workArea.Height - pad * 2));

            bool canRight = (anchor.Right + gap + w) <= (workArea.Right - pad);
            bool canLeft = (anchor.Left - gap - w) >= (workArea.Left + pad);
            bool expandLeft = !canRight && canLeft;
            double x = expandLeft ? (anchor.Left - gap - w) : (anchor.Right + gap);

            bool canDown = (anchor.Top + h) <= (workArea.Bottom - pad);
            bool canUp = (anchor.Bottom - h) >= (workArea.Top + pad);
            bool expandUp = !canDown && canUp;
            double y = expandUp ? (anchor.Bottom - h) : anchor.Top;

            origin = new Point(expandLeft ? 1.0 : 0.0, expandUp ? 1.0 : 0.0);
            return ClampRect(x, y, w, h, workArea, pad);
        }

        public static Rect ComputeCenterRect(Size panelSize, Rect workArea)
        {
            double pad = 16;
            double w = Math.Min(panelSize.Width, Math.Max(220, workArea.Width - pad * 2));
            double h = Math.Min(panelSize.Height, Math.Max(160, workArea.Height - pad * 2));
            double x = workArea.Left + (workArea.Width - w) * 0.5;
            double y = workArea.Top + (workArea.Height - h) * 0.5;
            return ClampRect(x, y, w, h, workArea, pad);
        }

        public static Rect ComputeStripRect(Rect anchor, Size stripSize, Rect workArea, out Point origin, out bool expandLeft)
        {
            double gap = 10;
            double pad = 12;
            double w = Math.Min(stripSize.Width, Math.Max(200, workArea.Width - pad * 2));
            double h = Math.Min(stripSize.Height, Math.Max(84, workArea.Height - pad * 2));

            bool canRight = (anchor.Right + gap + w) <= (workArea.Right - pad);
            bool canLeft = (anchor.Left - gap - w) >= (workArea.Left + pad);
            expandLeft = !canRight && canLeft;
            if (!canRight && !canLeft)
            {
                double spaceRight = workArea.Right - anchor.Right;
                double spaceLeft = anchor.Left - workArea.Left;
                expandLeft = spaceLeft > spaceRight;
            }
            double x = expandLeft ? (anchor.Left - gap - w) : (anchor.Right + gap);
            double anchorCenterY = anchor.Top + anchor.Height * 0.5;
            double y = anchorCenterY - h * 0.5;

            origin = new Point(expandLeft ? 1.0 : 0.0, 0.5);
            return ClampRect(x, y, w, h, workArea, pad);
        }

        public static List<ShelfNodePos> ComputeRadialNodes(Point center, int count, double itemSize, Rect workArea)
        {
            List<ShelfNodePos> nodes = new List<ShelfNodePos>();
            if (count <= 0) return nodes;

            double radius = Math.Max(96, Math.Min(144, 72 + count * 6));
            double half = itemSize * 0.5;
            double pad = 12;
            double need = radius + half + pad;

            bool nearLeft = (center.X - workArea.Left) < need;
            bool nearRight = (workArea.Right - center.X) < need;
            bool nearTop = (center.Y - workArea.Top) < need;
            bool nearBottom = (workArea.Bottom - center.Y) < need;

            int edgeHits = (nearLeft ? 1 : 0) + (nearRight ? 1 : 0) + (nearTop ? 1 : 0) + (nearBottom ? 1 : 0);

            if (edgeHits == 0)
            {
                for (int i = 0; i < count; i++)
                {
                    double deg = -90.0 + (360.0 * i) / count;
                    nodes.Add(PlaceNode(center, radius, deg, half, pad, workArea));
                }
                return nodes;
            }

            double areaCx = workArea.Left + workArea.Width * 0.5;
            double areaCy = workArea.Top + workArea.Height * 0.5;
            double dx = areaCx - center.X;
            double dy = areaCy - center.Y;
            double inwardDeg = (Math.Abs(dx) < 1e-3 && Math.Abs(dy) < 1e-3)
                ? 0.0
                : Math.Atan2(dy, dx) * (180.0 / Math.PI);

            double spanDeg = edgeHits >= 2 ? 92.0 : 156.0;
            if (count == 1)
            {
                nodes.Add(PlaceNode(center, radius, inwardDeg, half, pad, workArea));
                return nodes;
            }

            double startDeg = inwardDeg - spanDeg * 0.5;
            for (int i = 0; i < count; i++)
            {
                double deg = startDeg + (spanDeg * i) / (count - 1);
                nodes.Add(PlaceNode(center, radius, deg, half, pad, workArea));
            }
            return nodes;
        }

        private static ShelfNodePos PlaceNode(Point center, double radius, double deg, double half, double pad, Rect workArea)
        {
            double rad = deg * (Math.PI / 180.0);
            double x = center.X + Math.Cos(rad) * radius - half;
            double y = center.Y + Math.Sin(rad) * radius - half;
            double minX = workArea.Left + pad;
            double minY = workArea.Top + pad;
            double maxX = Math.Max(minX, workArea.Right - half * 2 - pad);
            double maxY = Math.Max(minY, workArea.Bottom - half * 2 - pad);
            x = Math.Max(minX, Math.Min(maxX, x));
            y = Math.Max(minY, Math.Min(maxY, y));
            return new ShelfNodePos(x, y, deg);
        }
    }
}

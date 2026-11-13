using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace PenguinWall
{
    internal enum WallpaperKind
    {
        Image,
        Video,
        Web,
        /// <summary>A Wallpaper Engine scene (.pkg). Not renderable here - the item carries the
        /// author's preview (GIF or still) so the wallpaper still moves.</summary>
        Scene
    }

    internal sealed class WallpaperItem
    {
        public string Id;          // full path of the media file, unique
        public string Title;
        public string MediaPath;
        public string Folder;      // project folder (or the file's folder)
        public WallpaperKind Kind;
        public string PreviewPath; // cover image on disk, may be null
        public int Width;
        public int Height;
        public string Origin;      // 本地 / WE 工程 / WE 工坊
        public long SizeBytes;
        public string Thumb;       // data: URI, filled in lazily

        public string KindLabel
        {
            get
            {
                switch (Kind)
                {
                    case WallpaperKind.Video: return "视频";
                    case WallpaperKind.Web: return "网页";
                    case WallpaperKind.Scene: return "场景 · 预览";
                    default: return "图片";
                }
            }
        }

        public string Extension
        {
            get
            {
                if (Kind == WallpaperKind.Scene) return "PKG";
                return Path.GetExtension(MediaPath).TrimStart('.').ToUpperInvariant();
            }
        }
    }

    /// <summary>
    /// Builds the library out of three kinds of sources:
    ///  * the drop-in folder next to the exe,
    ///  * extra folders the user points at,
    ///  * the projects installed by Wallpaper Engine (local projects + Steam workshop).
    /// A project is a folder with project.json - the same format WE uses, so anything that
    /// is a video or a web page in the user's WE library just shows up here.
    /// </summary>
    internal static class Library
    {
        public const string FolderName = "wallpapers";
        private const string WorkshopAppId = "431960"; // Wallpaper Engine

        public static string DefaultFolder()
        {
            return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, FolderName);
        }

        public static void EnsureFolder(string folder)
        {
            try
            {
                if (Directory.Exists(folder)) return;
                Directory.CreateDirectory(folder);
                File.WriteAllText(Path.Combine(folder, "说明.txt"),
                    "把壁纸放这里就会出现在「库」里。\r\n\r\n" +
                    "支持的格式：\r\n" +
                    "  图片  .jpg .jpeg .png .bmp .webp .tif .tiff\r\n" +
                    "  视频  .mp4 .m4v .webm .mkv .avi .mov .wmv（取决于系统解码器，H.264 mp4 最稳）\r\n" +
                    "  网页  .html / 子文件夹里的 index.html\r\n\r\n" +
                    "也可以直接放 Wallpaper Engine 的工程文件夹（带 project.json、preview.jpg），\r\n" +
                    "程序会读它的标题和封面；scene 类型（.pkg 场景包）暂时不支持。\r\n");
            }
            catch (Exception ex)
            {
                Log.Write("library: cannot prepare folder " + folder + ": " + ex.Message);
            }
        }

        // ---------------------------------------------------------------- scanning

        public static List<WallpaperItem> Scan(IEnumerable<LibraryFolder> folders)
        {
            List<WallpaperItem> items = new List<WallpaperItem>();
            Dictionary<string, bool> seen = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
            int sceneCount = 0;

            foreach (LibraryFolder folder in folders)
            {
                if (!Directory.Exists(folder.Path)) continue;
                Log.Write("library: scanning [" + folder.Origin + "] " + folder.Path);
                try
                {
                    ScanOne(folder, items, seen, ref sceneCount);
                }
                catch (Exception ex)
                {
                    Log.Write("library: scan of " + folder.Path + " failed: " + ex.Message);
                }
            }

            items.Sort(delegate(WallpaperItem a, WallpaperItem b)
            {
                int o = OriginRank(a.Origin).CompareTo(OriginRank(b.Origin));
                if (o != 0) return o;
                return string.Compare(a.Title, b.Title, StringComparison.CurrentCultureIgnoreCase);
            });
            Log.Write("library: " + items.Count + " wallpaper(s), " + sceneCount + " scene preview(s)");
            return items;
        }

        private static int OriginRank(string origin)
        {
            if (origin == "本地") return 0;
            if (origin == "WE 工程") return 1;
            return 2;
        }

        private static void ScanOne(LibraryFolder folder, List<WallpaperItem> items,
            Dictionary<string, bool> seen, ref int sceneCount)
        {
            // 1. folders that are projects
            foreach (string dir in Directory.GetDirectories(folder.Path))
            {
                WallpaperItem item = FromProject(dir, folder.Origin, ref sceneCount);
                if (item != null) Add(item, items, seen);
            }

            // 2. loose files dropped next to the projects
            foreach (string file in Directory.GetFiles(folder.Path))
            {
                if (!IsMedia(file)) continue;
                WallpaperItem item = FromFile(file, folder.Origin);
                Add(item, items, seen);
            }

            // 3. a project folder that is itself the scanned folder
            if (File.Exists(Path.Combine(folder.Path, "project.json")))
            {
                WallpaperItem item = FromProject(folder.Path, folder.Origin, ref sceneCount);
                if (item != null) Add(item, items, seen);
            }
        }

        private static void Add(WallpaperItem item, List<WallpaperItem> items, Dictionary<string, bool> seen)
        {
            if (item == null) return;
            if (seen.ContainsKey(item.Id)) return;
            seen[item.Id] = true;
            items.Add(item);
        }

        private static WallpaperItem FromProject(string dir, string origin, ref int sceneCount)
        {
            string manifest = Path.Combine(dir, "project.json");
            if (!File.Exists(manifest)) return null;

            Dictionary<string, object> json = ReadJson(manifest);
            if (json == null) return null;

            string type = Str(json, "type");
            string media = Str(json, "file");
            if (type == "scene" || type == "Scene"
                || (media != null && media.EndsWith(".pkg", StringComparison.OrdinalIgnoreCase)))
            {
                // Wallpaper Engine renders these with its own engine, but every scene project
                // ships a preview: play that instead of hiding the item entirely.
                sceneCount++;
                WallpaperItem scene = BuildScene(dir, origin, json);
                if (scene == null) Log.Write("library: scene project without preview " + dir);
                return scene;
            }

            if (string.IsNullOrEmpty(media)) media = FirstMedia(dir, null);
            else media = Path.Combine(dir, media);
            if (media == null || !File.Exists(media)) return null;
            if (!IsMedia(media)) return null;

            WallpaperItem item = new WallpaperItem();
            item.Id = media;
            item.MediaPath = media;
            item.Folder = dir;
            item.Kind = KindOf(media);
            item.Title = Str(json, "title");
            if (string.IsNullOrEmpty(item.Title)) item.Title = Path.GetFileName(dir);
            item.Origin = origin;

            string preview = Str(json, "preview");
            if (!string.IsNullOrEmpty(preview))
            {
                string path = Path.Combine(dir, preview);
                if (File.Exists(path)) item.PreviewPath = path;
            }
            if (item.PreviewPath == null) item.PreviewPath = FindCover(dir, null);
            if (item.PreviewPath == null && item.Kind == WallpaperKind.Image) item.PreviewPath = media;

            FillSize(item);
            return item;
        }

        private static WallpaperItem FromFile(string file, string origin)
        {
            WallpaperItem item = new WallpaperItem();
            item.Id = file;
            item.MediaPath = file;
            item.Folder = Path.GetDirectoryName(file);
            item.Kind = KindOf(file);
            item.Title = Path.GetFileNameWithoutExtension(file);
            item.Origin = origin;
            item.PreviewPath = FindCover(item.Folder, Path.GetFileNameWithoutExtension(file));
            if (item.PreviewPath == null && item.Kind == WallpaperKind.Image) item.PreviewPath = file;
            FillSize(item);
            return item;
        }

        /// <summary>Turns a scene project into a playable item by using its preview art: the GIF
        /// most workshop scenes ship (which animates) or a still image.</summary>
        private static WallpaperItem BuildScene(string dir, string origin, Dictionary<string, object> json)
        {
            string preview = Str(json, "preview");
            string chosen = null;
            if (!string.IsNullOrEmpty(preview))
            {
                string candidate = Path.Combine(dir, preview);
                if (File.Exists(candidate)) chosen = candidate;
            }
            if (chosen == null) chosen = FindScenePreview(dir);
            if (chosen == null) return null;

            string pkg = Path.Combine(dir, "scene.pkg");
            WallpaperItem item = new WallpaperItem();
            item.Id = File.Exists(pkg) ? pkg : dir;
            item.MediaPath = chosen;
            item.Folder = dir;
            item.Kind = WallpaperKind.Scene;
            item.PreviewPath = chosen;
            item.Title = Str(json, "title");
            if (string.IsNullOrEmpty(item.Title)) item.Title = Path.GetFileName(dir.TrimEnd('\\'));
            item.Origin = origin;
            FillSize(item);
            return item;
        }

        private static string FindScenePreview(string dir)
        {
            string[] names = { "preview.gif", "preview.jpg", "preview.jpeg", "preview.png", "preview.webp" };
            foreach (string name in names)
            {
                string path = Path.Combine(dir, name);
                if (File.Exists(path)) return path;
            }
            return null;
        }

        private static void FillSize(WallpaperItem item)
        {
            try
            {
                item.SizeBytes = new FileInfo(item.MediaPath).Length;
            }
            catch (Exception) { }

            if (item.Kind != WallpaperKind.Image && item.Kind != WallpaperKind.Scene) return;
            try
            {
                using (FileStream fs = File.OpenRead(item.MediaPath))
                using (Image image = Image.FromStream(fs, false, false))
                {
                    item.Width = image.Width;
                    item.Height = image.Height;
                }
            }
            catch (Exception) { }
        }

        private static string FindCover(string dir, string stem)
        {
            string[] names = { "preview.jpg", "preview.png", "preview.jpeg", "thumb.jpg", "thumbnail.png" };
            foreach (string name in names)
            {
                string path = Path.Combine(dir, name);
                if (File.Exists(path)) return path;
            }
            if (!string.IsNullOrEmpty(stem))
            {
                foreach (string ext in new[] { ".jpg", ".png", ".jpeg" })
                {
                    string path = Path.Combine(dir, stem + ext);
                    if (File.Exists(path)) return path;
                }
            }
            return null;
        }

        private static string FirstMedia(string dir, string stem)
        {
            try
            {
                List<string> files = new List<string>(Directory.GetFiles(dir));
                files.Sort(StringComparer.OrdinalIgnoreCase);
                foreach (string file in files)
                {
                    if (!IsMedia(file)) continue;
                    string name = Path.GetFileNameWithoutExtension(file).ToLowerInvariant();
                    if (name == "preview" || name == "thumb" || name == "thumbnail") continue;
                    if (!string.IsNullOrEmpty(stem) && name == stem.ToLowerInvariant()) return file;
                }
                foreach (string file in files)
                {
                    if (!IsMedia(file)) continue;
                    string name = Path.GetFileNameWithoutExtension(file).ToLowerInvariant();
                    if (name == "preview" || name == "thumb" || name == "thumbnail") continue;
                    return file;
                }
            }
            catch (Exception) { }
            return null;
        }

        private static bool IsMedia(string path)
        {
            return KindOfOrNull(path) != null;
        }

        public static WallpaperKind? KindOfOrNull(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".jpg":
                case ".jpeg":
                case ".png":
                case ".bmp":
                case ".webp":
                case ".tif":
                case ".tiff":
                    return WallpaperKind.Image;
                case ".mp4":
                case ".m4v":
                case ".webm":
                case ".mkv":
                case ".avi":
                case ".mov":
                case ".wmv":
                    return WallpaperKind.Video;
                case ".html":
                case ".htm":
                    return WallpaperKind.Web;
            }
            return null;
        }

        private static WallpaperKind KindOf(string path)
        {
            WallpaperKind? kind = KindOfOrNull(path);
            return kind.HasValue ? kind.Value : WallpaperKind.Image;
        }

        // ---------------------------------------------------------------- json

        private static Dictionary<string, object> ReadJson(string path)
        {
            try
            {
                string text = File.ReadAllText(path);
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                serializer.MaxJsonLength = 8 * 1024 * 1024;
                return serializer.Deserialize<Dictionary<string, object>>(text);
            }
            catch (Exception ex)
            {
                Log.Write("library: bad project.json " + path + ": " + ex.Message);
                return null;
            }
        }

        private static string Str(Dictionary<string, object> json, string key)
        {
            object value;
            if (!json.TryGetValue(key, out value) || value == null) return null;
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }

        // ---------------------------------------------------------------- known folders

        /// <summary>Wallpaper Engine projects + workshop items, if the game is installed.</summary>
        public static List<LibraryFolder> WallpaperEngineFolders()
        {
            List<LibraryFolder> found = new List<LibraryFolder>();
            List<string> roots = SteamRoots();
            foreach (string root in roots)
            {
                string workshop = Path.Combine(root, "steamapps", "workshop", "content", WorkshopAppId);
                if (Directory.Exists(workshop))
                    found.Add(new LibraryFolder(workshop, "WE 工坊"));

                string myprojects = Path.Combine(root, "steamapps", "common", "wallpaper_engine", "projects", "myprojects");
                if (Directory.Exists(myprojects))
                    found.Add(new LibraryFolder(myprojects, "WE 工程"));
            }
            return found;
        }

        private static List<string> SteamRoots()
        {
            List<string> roots = new List<string>();
            AddRoot(roots, ReadRegistryHive(Registry.CurrentUser, @"Software\Valve\Steam", "SteamPath"));
            AddRoot(roots, ReadRegistryHive(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"));
            AddRoot(roots, ReadRegistryHive(Registry.LocalMachine, @"SOFTWARE\Valve\Steam", "InstallPath"));

            string[] candidates =
            {
                @"C:\Program Files (x86)\Steam", @"C:\Program Files\Steam", @"D:\Steam", @"D:\steam",
                @"E:\Steam", @"E:\steam", @"F:\Steam", @"F:\steam"
            };
            foreach (string c in candidates) AddRoot(roots, c);
            return roots;
        }

        private static string ReadRegistryHive(RegistryKey hive, string key, string value)
        {
            try
            {
                using (RegistryKey k = hive.OpenSubKey(key))
                {
                    if (k == null) return null;
                    return k.GetValue(value) as string;
                }
            }
            catch (Exception) { return null; }
        }

        private static void AddRoot(List<string> roots, string root)
        {
            if (string.IsNullOrEmpty(root)) return;
            string trimmed = root.Replace('/', '\\').Trim().TrimEnd('\\');
            if (trimmed.Length == 0) return;
            if (!Directory.Exists(trimmed)) return;
            foreach (string existing in roots)
                if (string.Equals(existing, trimmed, StringComparison.OrdinalIgnoreCase)) return;
            roots.Add(trimmed);
        }
    }

    internal sealed class LibraryFolder
    {
        public readonly string Path;
        public readonly string Origin;

        public LibraryFolder(string path, string origin)
        {
            Path = path;
            Origin = origin;
        }
    }
}

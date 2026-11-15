using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace PenguinWall
{
    /// <summary>
    /// The LX source scripts this wallpaper runs, one plain *.js per script in
    /// %LOCALAPPDATA%\penguin-wall\lx (the folder core/lx.mjs reads).
    ///
    /// Everything the panel can do happens to files, never inside the sidecar's database:
    ///   add    - copy the picked *.js in, under the name in its own header (@name)
    ///   off    - rename x.js to x.js.off (the loader only matches *.js, so this unloads it)
    ///   remove - move it into lx\removed, never delete: a source script can carry a license key
    /// A change means node has to start again, which the caller does with CoreSidecar.Restart().
    /// </summary>
    internal static class LxScripts
    {
        /// <summary>Parked scripts keep their text but must not match the loader's *.js.</summary>
        public const string OffSuffix = ".off";

        private static readonly Regex NamePattern =
            new Regex("@name\\s+([^\\r\\n*]+)", RegexOptions.IgnoreCase);
        private static readonly Regex VersionPattern =
            new Regex("@version\\s+([^\\r\\n*]+)", RegexOptions.IgnoreCase);

        public static string Folder
        {
            get { return CoreSidecar.LxFolder; }
        }

        public static string ParkedFolder
        {
            get { return Path.Combine(Folder, "removed"); }
        }

        /// <summary>Where LX itself keeps its user API scripts (read only when lx_import is on).</summary>
        public static string ImportFile
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "lx-music-desktop", "LxDatas", "user_api.json");
            }
        }

        // ---------------------------------------------------------------- list

        /// <summary>Every script file in the folder, enabled ones first: what the panel draws.</summary>
        public static List<Dictionary<string, object>> List()
        {
            List<Dictionary<string, object>> rows = new List<Dictionary<string, object>>();
            try
            {
                Directory.CreateDirectory(Folder);
                List<string> files = new List<string>(Directory.GetFiles(Folder));
                files.Sort(StringComparer.OrdinalIgnoreCase);
                foreach (string path in files)
                {
                    string file = Path.GetFileName(path);
                    string baseName = BaseName(file);
                    if (baseName == null) continue;   // not a script file (.json, .txt, ...)
                    rows.Add(Row(path, file, baseName));
                }
            }
            catch (Exception ex)
            {
                Log.Write("lx: cannot list " + Folder + ": " + ex.Message);
            }
            // Enabled first, then by name: the ones that are actually running are what you look for.
            rows.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                bool ea = (bool)a["enabled"], eb = (bool)b["enabled"];
                if (ea != eb) return ea ? -1 : 1;
                return string.Compare((string)a["name"], (string)b["name"], StringComparison.OrdinalIgnoreCase);
            });
            return rows;
        }

        private static Dictionary<string, object> Row(string path, string file, string baseName)
        {
            Dictionary<string, object> row = new Dictionary<string, object>();
            bool enabled = file.EndsWith(".js", StringComparison.OrdinalIgnoreCase);
            row["file"] = file;
            row["enabled"] = enabled;
            row["name"] = baseName;
            row["version"] = "";
            row["note"] = null;
            row["size"] = 0;

            try
            {
                FileInfo info = new FileInfo(path);
                row["size"] = info.Length;
                string text = ReadHead(path, 4096);
                if (text != null)
                {
                    if (!text.Contains("globalThis.lx")) row["note"] = "没有 globalThis.lx：可能不是 LX 音源脚本";
                    Match name = NamePattern.Match(text);
                    if (name.Success) row["name"] = name.Groups[1].Value.Trim();
                    Match version = VersionPattern.Match(text);
                    if (version.Success) row["version"] = version.Groups[1].Value.Trim();
                }
            }
            catch (Exception ex)
            {
                row["note"] = "读不了：" + ex.Message;
            }
            return row;
        }

        /// <summary>How many scripts LX's own database would add, so the panel can say why names repeat.</summary>
        public static int ImportCount()
        {
            try
            {
                if (!File.Exists(ImportFile)) return 0;
                JavaScriptSerializer json = new JavaScriptSerializer();
                json.MaxJsonLength = 64 * 1024 * 1024;
                Dictionary<string, object> root =
                    json.Deserialize<Dictionary<string, object>>(File.ReadAllText(ImportFile, Encoding.UTF8));
                if (root == null) return 0;

                System.Collections.IList list = root.ContainsKey("list") ? root["list"] as System.Collections.IList : null;
                if (list == null)
                {
                    // LX has stored it as a bare array now and as an object before: accept both.
                    foreach (object value in root.Values)
                    {
                        list = value as System.Collections.IList;
                        if (list != null) break;
                    }
                }
                if (list == null) return 0;

                int count = 0;
                foreach (object entry in list)
                {
                    Dictionary<string, object> item = entry as Dictionary<string, object>;
                    if (item == null) continue;
                    object script;
                    if (item.TryGetValue("script", out script) && script != null
                        && Convert.ToString(script).Trim().Length > 0) count++;
                }
                return count;
            }
            catch (Exception ex)
            {
                Log.Write("lx: cannot read " + ImportFile + ": " + ex.Message);
                return 0;
            }
        }

        // ---------------------------------------------------------------- add

        /// <summary>
        /// Copies one picked file in. Returns the file name it got, or null (and fills `error`).
        /// The name comes from the script's own @name header, so the panel list reads like the real
        /// thing instead of "xinghai-music-sourcev2.3.19.js".
        /// </summary>
        public static string Add(string sourcePath, out string error)
        {
            error = null;
            try
            {
                if (string.IsNullOrEmpty(sourcePath) || !File.Exists(sourcePath))
                {
                    error = "找不到文件：" + sourcePath;
                    return null;
                }
                string text = File.ReadAllText(sourcePath, Encoding.UTF8);
                if (text.TrimStart().StartsWith("gz_"))
                {
                    error = "这是 LX 数据库里的 gz_ 格式，先解出 .js 再添加";
                    return null;
                }
                if (!text.Contains("globalThis.lx"))
                {
                    error = "这个文件里没有 globalThis.lx，不像 LX 音源脚本";
                    return null;
                }

                Match name = NamePattern.Match(text);
                string title = name.Success ? name.Groups[1].Value.Trim()
                    : Path.GetFileNameWithoutExtension(sourcePath);
                string file = UniqueFile(Sanitize(title));
                Directory.CreateDirectory(Folder);
                File.WriteAllText(Path.Combine(Folder, file), text, new UTF8Encoding(false));
                Log.Write("lx: added " + file + " from " + sourcePath);
                return file;
            }
            catch (Exception ex)
            {
                error = "添加失败：" + ex.Message;
                return null;
            }
        }

        /// <summary>`星海音乐源.js`, `星海音乐源-2.js`, ... - never overwrite a script already there.</summary>
        private static string UniqueFile(string title)
        {
            string file = title + ".js";
            int index = 2;
            while (File.Exists(Path.Combine(Folder, file))
                   || File.Exists(Path.Combine(Folder, file + OffSuffix)))
            {
                file = title + "-" + index.ToString() + ".js";
                index++;
            }
            return file;
        }

        /// <summary>Windows-safe file name, and short enough that the sidecar's cache name still fits.</summary>
        private static string Sanitize(string title)
        {
            StringBuilder builder = new StringBuilder();
            foreach (char c in title)
            {
                if (char.IsLetterOrDigit(c) || c > 127 || c == '-' || c == '_' || c == ' ') builder.Append(c);
                else builder.Append('_');
            }
            string text = builder.ToString().Trim();
            if (text.Length == 0) text = "lx-source";
            if (text.Length > 40) text = text.Substring(0, 40).Trim();
            return text;
        }

        // ---------------------------------------------------------------- enable / remove

        /// <summary>Renames between x.js and x.js.off. The sidecar still has to restart to notice.</summary>
        public static bool SetEnabled(string file, bool enabled, out string error)
        {
            error = null;
            try
            {
                string path = Path.Combine(Folder, file ?? "");
                if (!File.Exists(path))
                {
                    error = "文件不在了：" + file;
                    return false;
                }
                bool isOn = file.EndsWith(".js", StringComparison.OrdinalIgnoreCase);
                if (isOn == enabled) return true;

                string target = enabled
                    ? file.Substring(0, file.Length - OffSuffix.Length)
                    : file + OffSuffix;
                if (File.Exists(Path.Combine(Folder, target)))
                {
                    error = "已经有一个叫 " + target + " 的同名文件";
                    return false;
                }
                File.Move(path, Path.Combine(Folder, target));
                Log.Write("lx: " + file + (enabled ? " enabled" : " parked") + " -> " + target);
                return true;
            }
            catch (Exception ex)
            {
                error = "改名失败：" + ex.Message;
                return false;
            }
        }

        /// <summary>Moves a script into lx\removed instead of deleting it: a script may hold a license key.</summary>
        public static bool Remove(string file, out string error)
        {
            error = null;
            try
            {
                string path = Path.Combine(Folder, file ?? "");
                if (!File.Exists(path))
                {
                    error = "文件不在了：" + file;
                    return false;
                }
                Directory.CreateDirectory(ParkedFolder);
                string target = Path.Combine(ParkedFolder, file);
                if (File.Exists(target))
                {
                    string stem = Path.GetFileNameWithoutExtension(file);
                    string ext = Path.GetExtension(file);
                    int index = 2;
                    while (File.Exists(target))
                    {
                        target = Path.Combine(ParkedFolder, stem + "-" + index.ToString() + ext);
                        index++;
                    }
                }
                File.Move(path, target);
                Log.Write("lx: removed " + file + " -> " + target);
                return true;
            }
            catch (Exception ex)
            {
                error = "移除失败：" + ex.Message;
                return false;
            }
        }

        // ---------------------------------------------------------------- helpers

        /// <summary>`x.js` and `x.js.off` both answer `x`; anything else answers null.</summary>
        private static string BaseName(string file)
        {
            if (file.EndsWith(".js" + OffSuffix, StringComparison.OrdinalIgnoreCase))
                return file.Substring(0, file.Length - 3 - OffSuffix.Length);
            if (file.EndsWith(".js", StringComparison.OrdinalIgnoreCase))
                return file.Substring(0, file.Length - 3);
            return null;
        }

        /// <summary>The first few KB, enough for the header. A 20 MB script does not get read twice.</summary>
        private static string ReadHead(string path, int bytes)
        {
            using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                int length = (int)Math.Min(bytes, stream.Length);
                byte[] buffer = new byte[length];
                int read = stream.Read(buffer, 0, length);
                return Encoding.UTF8.GetString(buffer, 0, read);
            }
        }
    }
}

using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;

namespace PenguinWall
{
    /// <summary>
    /// Discovers and parses sibling lyric files next to a local audio track
    /// (&lt;dir&gt;\&lt;stem&gt;.yrc / .lrc / .krc / .vtt / .json) without writing to SQLite.
    /// </summary>
    internal static class LocalLyrics
    {
        private const int MaxLyricBytes = 2 * 1024 * 1024;

        private static readonly string[] SiblingExtensions = new string[]
        {
            ".yrc", ".lrc", ".krc", ".vtt", ".json"
        };

        public static List<string> FindSiblingCandidates(string audioPath)
        {
            List<string> found = new List<string>();
            if (string.IsNullOrEmpty(audioPath)) return found;
            try
            {
                string dir = Path.GetDirectoryName(audioPath);
                string stem = Path.GetFileNameWithoutExtension(audioPath);
                if (string.IsNullOrEmpty(dir) || string.IsNullOrEmpty(stem) || !Directory.Exists(dir))
                    return found;

                for (int i = 0; i < SiblingExtensions.Length; i++)
                {
                    string candidate = Path.Combine(dir, stem + SiblingExtensions[i]);
                    if (!File.Exists(candidate)) continue;
                    try
                    {
                        FileInfo info = new FileInfo(candidate);
                        if (info.Length > 0 && info.Length <= MaxLyricBytes)
                            found.Add(candidate);
                    }
                    catch (Exception) { }
                }
            }
            catch (Exception) { }
            return found;
        }

        public static string FormatHintFromPath(string path)
        {
            string ext = (Path.GetExtension(path) ?? "").ToLowerInvariant();
            if (ext == ".yrc") return "yrc";
            if (ext == ".krc") return "krc";
            if (ext == ".vtt") return "vtt";
            return null;
        }

        public static string DecodeTextBytes(byte[] bytes)
        {
            if (bytes == null || bytes.Length == 0) return "";
            int offset = 0;
            if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
                offset = 3;
            try
            {
                UTF8Encoding strictUtf8 = new UTF8Encoding(false, true);
                return strictUtf8.GetString(bytes, offset, bytes.Length - offset);
            }
            catch (DecoderFallbackException)
            {
                return Encoding.GetEncoding(936).GetString(bytes);
            }
        }

        /// <summary>
        /// Tries sibling lyric candidates sequentially off the UI thread.
        /// Calls done(doc, candidatePath, error) once.
        /// </summary>
        public static void TryLoadSibling(CoreSidecar core, string audioPath,
            Action<Dictionary<string, object>, string, string> done)
        {
            if (core == null || string.IsNullOrEmpty(audioPath))
            {
                if (done != null) done(null, null, "本地文件没有匹配到同目录歌词");
                return;
            }

            ThreadPool.QueueUserWorkItem(delegate
            {
                List<string> candidates = FindSiblingCandidates(audioPath);
                if (candidates.Count == 0)
                {
                    if (done != null) done(null, null, "同目录没有同名歌词文件");
                    return;
                }
                TryCandidateAt(core, candidates, 0, done);
            });
        }

        private static void TryCandidateAt(CoreSidecar core, List<string> candidates, int index,
            Action<Dictionary<string, object>, string, string> done)
        {
            if (index >= candidates.Count)
            {
                if (done != null) done(null, null, "同目录歌词文件均未能解析");
                return;
            }

            string candidate = candidates[index];
            string content;
            try
            {
                byte[] bytes = File.ReadAllBytes(candidate);
                content = DecodeTextBytes(bytes);
            }
            catch (Exception ex)
            {
                Log.Write("lyric: read sibling failed " + candidate + ": " + ex.Message);
                TryCandidateAt(core, candidates, index + 1, done);
                return;
            }

            string hint = FormatHintFromPath(candidate);
            string fileName = Path.GetFileName(candidate);
            core.ParseLocalLyric(content, hint, fileName, delegate(Dictionary<string, object> doc, string error)
            {
                if (doc != null && HasLines(doc))
                {
                    if (done != null) done(doc, candidate, null);
                    return;
                }
                if (!string.IsNullOrEmpty(error))
                    Log.Write("lyric: sibling skip " + fileName + ": " + error);
                TryCandidateAt(core, candidates, index + 1, done);
            });
        }

        private static bool HasLines(Dictionary<string, object> doc)
        {
            if (doc == null) return false;
            object raw;
            if (!doc.TryGetValue("lines", out raw) || raw == null) return false;
            System.Collections.IList list = raw as System.Collections.IList;
            return list != null && list.Count > 0;
        }
    }
}

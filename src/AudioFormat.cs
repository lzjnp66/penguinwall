using System;
using System.Globalization;
using System.IO;
using System.Text;

namespace PenguinWall
{
    /// <summary>
    /// Audio stream sniffing and file extension resolution.
    /// Rejects HTML/JSON error pages masquerading as audio and resolves the real container
    /// from magic bytes, Content-Type, and URL path without ever blindly assuming .mp3.
    /// </summary>
    internal static class AudioFormat
    {
        private static readonly string[] AllowedExtensions = new string[]
        {
            ".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".ape", ".wma", ".webm"
        };

        public static bool IsRejectedContentType(string contentType)
        {
            string ct = CleanMime(contentType);
            if (ct.Length == 0) return false;
            if (ct.StartsWith("text/", StringComparison.Ordinal)) return true;
            if (ct.StartsWith("image/", StringComparison.Ordinal)) return true;
            if (ct == "application/json" || ct == "application/problem+json"
                || ct == "application/xml" || ct == "application/javascript"
                || ct == "application/xhtml+xml" || ct == "application/x-javascript")
            {
                return true;
            }
            return false;
        }

        public static bool IsRejectedTextMagic(byte[] buf, int count)
        {
            if (buf == null || count <= 0) return false;
            int i = 0;
            if (count >= 3 && buf[0] == 0xEF && buf[1] == 0xBB && buf[2] == 0xBF) i = 3;
            while (i < count && (buf[i] == 0x20 || buf[i] == 0x09 || buf[i] == 0x0D || buf[i] == 0x0A))
                i++;
            if (i >= count) return true;
            byte b = buf[i];
            return b == (byte)'<' || b == (byte)'{' || b == (byte)'[';
        }

        public static string DetectFromMagic(byte[] buf, int count)
        {
            if (buf == null || count < 3) return null;

            // fLaC
            if (count >= 4 && buf[0] == 0x66 && buf[1] == 0x4C && buf[2] == 0x61 && buf[3] == 0x43)
                return ".flac";

            // ID3 tag (MP3)
            if (buf[0] == 0x49 && buf[1] == 0x44 && buf[2] == 0x33)
                return ".mp3";

            // OggS
            if (count >= 4 && buf[0] == 0x4F && buf[1] == 0x67 && buf[2] == 0x67 && buf[3] == 0x53)
                return ".ogg";

            // RIFF....WAVE
            if (count >= 12
                && buf[0] == 0x52 && buf[1] == 0x49 && buf[2] == 0x46 && buf[3] == 0x46
                && buf[8] == 0x57 && buf[9] == 0x41 && buf[10] == 0x56 && buf[11] == 0x45)
                return ".wav";

            // ISO BMFF (ftyp at offset 4 -> .m4a)
            if (count >= 8 && buf[4] == 0x66 && buf[5] == 0x74 && buf[6] == 0x79 && buf[7] == 0x70)
                return ".m4a";

            // Monkey's Audio ("MAC ")
            if (count >= 4 && buf[0] == 0x4D && buf[1] == 0x41 && buf[2] == 0x43 && buf[3] == 0x20)
                return ".ape";

            // ASF / WMA header GUID: 30 26 B2 75 8E 66 CF 11
            if (count >= 8
                && buf[0] == 0x30 && buf[1] == 0x26 && buf[2] == 0xB2 && buf[3] == 0x75
                && buf[4] == 0x8E && buf[5] == 0x66 && buf[6] == 0xCF && buf[7] == 0x11)
                return ".wma";

            // EBML / WebM
            if (count >= 4 && buf[0] == 0x1A && buf[1] == 0x45 && buf[2] == 0xDF && buf[3] == 0xA3)
                return ".webm";

            // ADTS AAC (FF F1 / FF F9): must be checked before generic MPEG frame sync
            if (buf[0] == 0xFF && (buf[1] & 0xF6) == 0xF0)
                return ".aac";

            // Raw MPEG audio frame sync (MP3 / MP2) without ID3 header
            if (buf[0] == 0xFF && (buf[1] & 0xE0) == 0xE0
                && (buf[1] & 0x06) != 0 && (buf[2] & 0xF0) != 0xF0)
                return ".mp3";

            return null;
        }

        public static string ExtFromContentType(string contentType)
        {
            string ct = CleanMime(contentType);
            if (ct == "audio/flac" || ct == "audio/x-flac") return ".flac";
            if (ct == "audio/mpeg" || ct == "audio/mp3" || ct == "audio/mpeg3" || ct == "audio/x-mpeg-3") return ".mp3";
            if (ct == "audio/mp4" || ct == "audio/x-m4a" || ct == "audio/m4a") return ".m4a";
            if (ct == "audio/aac" || ct == "audio/aacp" || ct == "audio/x-aac") return ".aac";
            if (ct == "audio/ogg" || ct == "application/ogg" || ct == "audio/opus") return ".ogg";
            if (ct == "audio/wav" || ct == "audio/x-wav" || ct == "audio/wave") return ".wav";
            if (ct == "audio/x-ms-wma") return ".wma";
            if (ct == "audio/ape" || ct == "audio/x-ape") return ".ape";
            if (ct == "audio/webm") return ".webm";
            return null;
        }

        public static string ExtFromUrl(string url)
        {
            if (string.IsNullOrEmpty(url)) return null;
            try
            {
                Uri uri;
                if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return null;
                string ext = (Path.GetExtension(uri.AbsolutePath) ?? "").ToLowerInvariant();
                if (Array.IndexOf(AllowedExtensions, ext) >= 0) return ext;
            }
            catch (Exception) { }
            return null;
        }

        public static string ResolveExtension(byte[] head, int headLen, string contentType, string url)
        {
            if (head == null || headLen <= 0) return null;

            string byMagic = DetectFromMagic(head, headLen);
            if (byMagic != null) return byMagic;

            if (IsRejectedContentType(contentType) || IsRejectedTextMagic(head, headLen))
                return null;

            string byCt = ExtFromContentType(contentType);
            if (byCt != null) return byCt;

            string ct = CleanMime(contentType);
            if (ct.Length == 0 || ct.StartsWith("audio/", StringComparison.Ordinal)
                || ct == "application/octet-stream" || ct == "binary/octet-stream")
            {
                return ExtFromUrl(url);
            }
            return null;
        }

        public static string FilterForExtension(string ext)
        {
            string e = (ext ?? "").ToLowerInvariant();
            if (e == ".flac") return "FLAC 无损音频 (*.flac)|*.flac|所有文件 (*.*)|*.*";
            if (e == ".m4a") return "M4A / AAC 音频 (*.m4a)|*.m4a|所有文件 (*.*)|*.*";
            if (e == ".aac") return "AAC 音频 (*.aac)|*.aac|所有文件 (*.*)|*.*";
            if (e == ".ogg" || e == ".opus") return "Ogg / Opus 音频 (*" + e + ")|*" + e + "|所有文件 (*.*)|*.*";
            if (e == ".wav") return "WAV 无损音频 (*.wav)|*.wav|所有文件 (*.*)|*.*";
            if (e == ".ape") return "APE 无损音频 (*.ape)|*.ape|所有文件 (*.*)|*.*";
            if (e == ".wma") return "WMA 音频 (*.wma)|*.wma|所有文件 (*.*)|*.*";
            if (e == ".webm") return "WebM 音频 (*.webm)|*.webm|所有文件 (*.*)|*.*";
            return "MP3 音频 (*.mp3)|*.mp3|所有文件 (*.*)|*.*";
        }

        public static string UniqueFilePath(string dir, string baseName, string ext)
        {
            string safeBase = string.IsNullOrEmpty(baseName) ? "track" : baseName;
            string safeExt = string.IsNullOrEmpty(ext) ? ".mp3" : ext;
            string candidate = Path.Combine(dir, safeBase + safeExt);
            if (!File.Exists(candidate)) return candidate;
            for (int i = 2; i < 1000; i++)
            {
                candidate = Path.Combine(dir, safeBase + " (" + i.ToString(CultureInfo.InvariantCulture) + ")" + safeExt);
                if (!File.Exists(candidate)) return candidate;
            }
            return Path.Combine(dir, safeBase + "-" + Guid.NewGuid().ToString("N").Substring(0, 6) + safeExt);
        }

        public static string HeadHexPreview(byte[] buf, int count)
        {
            if (buf == null || count <= 0) return "";
            int n = Math.Min(16, count);
            StringBuilder sb = new StringBuilder(n * 3);
            for (int i = 0; i < n; i++)
            {
                if (i > 0) sb.Append(' ');
                sb.Append(buf[i].ToString("X2", CultureInfo.InvariantCulture));
            }
            return sb.ToString();
        }

        private static string CleanMime(string contentType)
        {
            if (string.IsNullOrEmpty(contentType)) return "";
            int semi = contentType.IndexOf(';');
            string bare = semi >= 0 ? contentType.Substring(0, semi) : contentType;
            return bare.Trim().ToLowerInvariant();
        }
    }
}

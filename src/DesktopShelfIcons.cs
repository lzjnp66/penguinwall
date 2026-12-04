using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;

namespace PenguinWall
{
    /// <summary>
    /// Extracts real Windows Shell icons via SHGetFileInfo and caches frozen BitmapSources.
    /// </summary>
    internal static class ShelfIconCache
    {
        private static readonly Dictionary<string, BitmapSource> Cache =
            new Dictionary<string, BitmapSource>(StringComparer.OrdinalIgnoreCase);

        public static BitmapSource GetIcon(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            string key = path.Trim();
            if (key.Length == 0) return null;

            BitmapSource cached;
            if (Cache.TryGetValue(key, out cached)) return cached;

            bool isDir = Directory.Exists(key);
            bool exists = isDir || File.Exists(key);
            string cacheKey = exists ? key : ("ext:" + (Path.GetExtension(key) ?? "").ToLowerInvariant());
            if (!exists && Cache.TryGetValue(cacheKey, out cached)) return cached;

            BitmapSource icon = ExtractIcon(key, isDir, exists);
            if (icon != null)
            {
                if (Cache.Count >= 256) Cache.Clear();
                Cache[cacheKey] = icon;
                if (!exists) Cache[key] = icon;
            }
            return icon;
        }

        public static void Clear()
        {
            Cache.Clear();
        }

        private static BitmapSource ExtractIcon(string path, bool isDir, bool exists)
        {
            SHFILEINFOW shfi = new SHFILEINFOW();
            uint attrs = isDir ? Native.FILE_ATTRIBUTE_DIRECTORY : Native.FILE_ATTRIBUTE_NORMAL;
            uint flags = Native.SHGFI_ICON | Native.SHGFI_LARGEICON;
            if (!exists) flags |= Native.SHGFI_USEFILEATTRIBUTES;

            try
            {
                IntPtr res = Native.SHGetFileInfo(path, attrs, out shfi, (uint)Marshal.SizeOf(typeof(SHFILEINFOW)), flags);
                if (res == IntPtr.Zero || shfi.hIcon == IntPtr.Zero) return null;
                BitmapSource src = Imaging.CreateBitmapSourceFromHIcon(
                    shfi.hIcon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
                src.Freeze();
                return src;
            }
            catch (Exception ex)
            {
                Log.Write("shelf: icon extract failed (" + path + "): " + ex.Message);
                return null;
            }
            finally
            {
                if (shfi.hIcon != IntPtr.Zero)
                {
                    try { Native.DestroyIcon(shfi.hIcon); }
                    catch (Exception) { }
                }
            }
        }
    }
}

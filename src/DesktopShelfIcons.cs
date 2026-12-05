using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PenguinWall
{
    /// <summary>
    /// Extracts high-DPI Windows Shell icons (SHIL_JUMBO / SHIL_EXTRALARGE with SHGFI_LARGEICON fallback)
    /// and caches frozen BitmapSources.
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
            uint idxFlags = Native.SHGFI_SYSICONINDEX;
            if (!exists) idxFlags |= Native.SHGFI_USEFILEATTRIBUTES;

            try
            {
                IntPtr res = Native.SHGetFileInfo(path, attrs, out shfi, (uint)Marshal.SizeOf(typeof(SHFILEINFOW)), idxFlags);
                if (res != IntPtr.Zero && shfi.iIcon >= 0)
                {
                    BitmapSource jumbo = ExtractFromImageList(shfi.iIcon, Native.SHIL_JUMBO);
                    if (jumbo != null && !IsCornerPaddedJumbo(jumbo))
                    {
                        return jumbo;
                    }
                    BitmapSource xl = ExtractFromImageList(shfi.iIcon, Native.SHIL_EXTRALARGE);
                    if (xl != null)
                    {
                        return xl;
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Write("shelf: high-res icon extract fallback (" + path + "): " + ex.Message);
            }

            SHFILEINFOW fallbackInfo = new SHFILEINFOW();
            uint flags = Native.SHGFI_ICON | Native.SHGFI_LARGEICON;
            if (!exists) flags |= Native.SHGFI_USEFILEATTRIBUTES;

            try
            {
                IntPtr res = Native.SHGetFileInfo(path, attrs, out fallbackInfo, (uint)Marshal.SizeOf(typeof(SHFILEINFOW)), flags);
                if (res == IntPtr.Zero || fallbackInfo.hIcon == IntPtr.Zero) return null;
                BitmapSource src = Imaging.CreateBitmapSourceFromHIcon(
                    fallbackInfo.hIcon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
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
                if (fallbackInfo.hIcon != IntPtr.Zero)
                {
                    try { Native.DestroyIcon(fallbackInfo.hIcon); }
                    catch (Exception) { }
                }
            }
        }

        private static BitmapSource ExtractFromImageList(int iconIndex, int shilType)
        {
            IImageList imgList = null;
            IntPtr hIcon = IntPtr.Zero;
            try
            {
                Guid iid = Native.IID_IImageList;
                int hr = Native.SHGetImageList(shilType, ref iid, out imgList);
                if (hr != 0 || imgList == null) return null;

                hr = imgList.GetIcon(iconIndex, Native.ILD_TRANSPARENT, out hIcon);
                if (hr != 0 || hIcon == IntPtr.Zero) return null;

                BitmapSource src = Imaging.CreateBitmapSourceFromHIcon(
                    hIcon, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
                src.Freeze();
                return src;
            }
            catch (Exception)
            {
                return null;
            }
            finally
            {
                if (hIcon != IntPtr.Zero)
                {
                    try { Native.DestroyIcon(hIcon); }
                    catch (Exception) { }
                }
                if (imgList != null)
                {
                    try { Marshal.ReleaseComObject(imgList); }
                    catch (Exception) { }
                }
            }
        }

        private static bool IsCornerPaddedJumbo(BitmapSource bmp)
        {
            if (bmp == null || bmp.PixelWidth < 128 || bmp.PixelHeight < 128) return false;
            try
            {
                BitmapSource bgra = bmp;
                if (bmp.Format != PixelFormats.Bgra32 && bmp.Format != PixelFormats.Pbgra32)
                {
                    FormatConvertedBitmap conv = new FormatConvertedBitmap(bmp, PixelFormats.Bgra32, null, 0);
                    conv.Freeze();
                    bgra = conv;
                }

                int w = bgra.PixelWidth;
                int h = bgra.PixelHeight;
                int stride = w * 4;
                byte[] pixels = new byte[stride * h];
                bgra.CopyPixels(pixels, stride, 0);

                int boxW = (w * 3) / 8;
                int boxH = (h * 3) / 8;
                for (int y = 0; y < h; y += 4)
                {
                    int rowBase = y * stride;
                    int xStart = y < boxH ? boxW : 0;
                    for (int x = xStart; x < w; x += 4)
                    {
                        if (pixels[rowBase + x * 4 + 3] > 16) return false;
                    }
                }
                return true;
            }
            catch (Exception)
            {
                return false;
            }
        }
    }
}

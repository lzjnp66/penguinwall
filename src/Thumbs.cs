using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace PenguinWall
{
    /// <summary>
    /// Cover images for the library. A wallpaper project (yours or one from the Steam workshop)
    /// ships preview.jpg, so the common case is just decoding that file - no shell thumbnails,
    /// no COM, no waiting on the shell's cache.
    /// </summary>
    internal static class Thumbs
    {
        /// <summary>JPEG data URI, or null when the file cannot be decoded.</summary>
        public static string DataUri(string path, int width)
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return null;
            try
            {
                BitmapImage image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.CreateOptions = BitmapCreateOptions.IgnoreImageCache;
                image.DecodePixelWidth = width;
                image.UriSource = new Uri(path, UriKind.Absolute);
                image.EndInit();
                image.Freeze();

                int w = image.PixelWidth;
                int h = image.PixelHeight;
                if (w <= 0 || h <= 0) return null;

                DrawingVisual visual = new DrawingVisual();
                using (DrawingContext dc = visual.RenderOpen())
                {
                    dc.DrawRectangle(new SolidColorBrush(Color.FromRgb(18, 20, 26)), null, new Rect(0, 0, w, h));
                    dc.DrawImage(image, new Rect(0, 0, w, h));
                }

                RenderTargetBitmap bitmap = new RenderTargetBitmap(w, h, 96, 96, PixelFormats.Pbgra32);
                bitmap.Render(visual);

                JpegBitmapEncoder encoder = new JpegBitmapEncoder();
                encoder.QualityLevel = 82;
                encoder.Frames.Add(BitmapFrame.Create(bitmap));

                using (MemoryStream stream = new MemoryStream())
                {
                    encoder.Save(stream);
                    return "data:image/jpeg;base64," + Convert.ToBase64String(stream.ToArray());
                }
            }
            catch (Exception ex)
            {
                Log.Write("thumb: " + Path.GetFileName(path) + " -> " + ex.Message);
                return null;
            }
        }
    }
}

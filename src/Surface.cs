using System;
using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>
    /// One screen = one HwndSource. The window is created as a plain top level popup (a foreign
    /// parent would be refused at creation time) and then re-parented into the desktop host,
    /// where it sits behind the icon view.
    /// </summary>
    internal sealed class Surface : IDisposable
    {
        private HwndSource _source;
        private Canvas _stage;
        private WallpaperSource _content;

        public WF.Screen Monitor;
        public double Scale = 1.0;
        public bool Suspended;
        public string SuspendReason = "none";

        public IntPtr Handle
        {
            get { return _source == null ? IntPtr.Zero : _source.Handle; }
        }

        public double StageWidth
        {
            get { return _stage == null ? 0 : _stage.Width; }
        }

        public double StageHeight
        {
            get { return _stage == null ? 0 : _stage.Height; }
        }

        /// <summary>Returns null when the desktop refused the window (nothing is left on screen).</summary>
        public static Surface Create(IntPtr host, POINT origin, WF.Screen screen, int fps)
        {
            System.Drawing.Rectangle b = screen.Bounds;

            Surface surface = new Surface();
            surface.Monitor = screen;

            HwndSourceParameters p = new HwndSourceParameters("PenguinWallSurface" + screen.DeviceName.Replace("\\", ""));
            p.WindowStyle = Native.WS_POPUP | Native.WS_VISIBLE;
            p.ExtendedWindowStyle = Native.WS_EX_NOACTIVATE | Native.WS_EX_TOOLWINDOW;
            p.PositionX = b.X;
            p.PositionY = b.Y;
            p.Width = b.Width;
            p.Height = b.Height;
            p.UsesPerPixelOpacity = false;

            HwndSource src = new HwndSource(p);
            surface._source = src;

            if (host != IntPtr.Zero)
            {
                if (!DesktopHost.Adopt(src.Handle, b.X - origin.X, b.Y - origin.Y, b.Width, b.Height, host))
                {
                    // Never leave a full screen popup covering the user's desktop.
                    src.Dispose();
                    Log.Write("surface: desktop refused the surface for " + screen.DeviceName);
                    return null;
                }
            }

            surface.AttachStage(b);
            Log.Write(string.Format(CultureInfo.InvariantCulture,
                "surface {0}: {1}x{2} @ {3}x{4} scale={5:0.##} dip={6:0.#}x{7:0.#} hwnd={8:X}",
                screen.DeviceName, b.Width, b.Height, b.X, b.Y, surface.Scale,
                surface.StageWidth, surface.StageHeight, src.Handle.ToInt64()));
            return surface;
        }

        private void AttachStage(System.Drawing.Rectangle bounds)
        {
            double scale = 1.0;
            if (_source.CompositionTarget != null && _source.CompositionTarget.TransformToDevice.M11 > 0)
                scale = _source.CompositionTarget.TransformToDevice.M11;
            Scale = scale;

            // Author the stage in DIPs that map 1:1 onto real pixels, so nothing is blurry.
            _stage = new Canvas();
            _stage.Width = bounds.Width / scale;
            _stage.Height = bounds.Height / scale;
            _stage.ClipToBounds = true;
            _stage.Background = System.Windows.Media.Brushes.Black;

            _source.RootVisual = _stage;
        }

        /// <summary>Swap what this monitor shows. Takes ownership of the source.</summary>
        public void Load(WallpaperSource source)
        {
            if (_stage == null) return;

            if (_content != null)
            {
                try { _content.Dispose(); }
                catch (Exception ex) { Log.Write("surface: dispose content failed " + ex.Message); }
                _content = null;
            }
            _stage.Children.Clear();

            if (source == null) return;
            _content = source;
            _stage.Children.Add(source.Visual);

            if (Suspended) source.Suspend();
            else source.Start();
        }

        public void SetParallax(double nx, double ny)
        {
            if (_content != null && !Suspended) _content.SetParallax(nx, ny);
        }

        public void Suspend(string reason)
        {
            if (Suspended) return;
            Suspended = true;
            SuspendReason = reason;
            if (_content != null) _content.Suspend();
            Log.Write("suspend " + (Monitor == null ? "?" : Monitor.DeviceName) + " (" + reason + ")");
        }

        public void Resume()
        {
            if (!Suspended) return;
            Suspended = false;
            SuspendReason = "none";
            if (_content != null) _content.Resume();
            Log.Write("resume " + (Monitor == null ? "?" : Monitor.DeviceName));
        }

        /// <summary>Renders the live stage into a PNG - used to verify what is actually on screen.</summary>
        public bool SaveSnapshot(string path)
        {
            if (_stage == null) return false;
            try
            {
                int w = (int)Math.Max(1, _stage.ActualWidth);
                int h = (int)Math.Max(1, _stage.ActualHeight);
                RenderTargetBitmap bmp = new RenderTargetBitmap(w, h, 96, 96,
                    System.Windows.Media.PixelFormats.Pbgra32);
                bmp.Render(_stage);

                PngBitmapEncoder encoder = new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(bmp));
                using (System.IO.FileStream fs = System.IO.File.Create(path)) encoder.Save(fs);
                Log.Write("snapshot -> " + path + " (" + w + "x" + h + ")");
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("snapshot failed: " + ex.Message);
                return false;
            }
        }

        public void Dispose()
        {
            if (_content != null)
            {
                try { _content.Dispose(); }
                catch (Exception ex) { Log.Write("surface: dispose failed " + ex.Message); }
                _content = null;
            }
            if (_source != null)
            {
                try { _source.Dispose(); }
                catch (Exception ex) { Log.Write("surface: window dispose failed " + ex.Message); }
                _source = null;
            }
            _stage = null;
        }
    }
}

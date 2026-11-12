using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace PenguinWall
{
    /// <summary>One playable thing on one monitor. Each monitor gets its own instance.</summary>
    internal abstract class WallpaperSource : IDisposable
    {
        public UIElement Visual { get; protected set; }

        public abstract void Start();
        public abstract void Suspend();
        public abstract void Resume();

        public virtual void SetParallax(double nx, double ny)
        {
        }

        public virtual void Dispose()
        {
        }

        /// <summary>Never returns null: any failure falls back to the built-in animated gradient.</summary>
        public static WallpaperSource Create(WallpaperItem item, double width, double height, int fps)
        {
            if (item == null) return new GradientWallpaper(width, height, fps);
            try
            {
                switch (item.Kind)
                {
                    case WallpaperKind.Web: return new WebWallpaper(item.MediaPath, width, height);
                    case WallpaperKind.Video: return new VideoWallpaper(item.MediaPath, width, height);
                    default: return new ImageWallpaper(item.MediaPath, width, height);
                }
            }
            catch (Exception ex)
            {
                Log.Write("source: cannot play " + item.MediaPath + ": " + ex.Message);
            }
            return new GradientWallpaper(width, height, fps);
        }
    }

    // ------------------------------------------------------------------ image

    /// <summary>Still image with a very slow push so the desktop never looks frozen.</summary>
    internal sealed class ImageWallpaper : WallpaperSource
    {
        private readonly Storyboard _board = new Storyboard();
        private readonly Canvas _canvas;

        public ImageWallpaper(string path, double width, double height)
        {
            BitmapImage bitmap = new BitmapImage();
            bitmap.BeginInit();
            bitmap.CacheOption = BitmapCacheOption.OnLoad;
            bitmap.CreateOptions = BitmapCreateOptions.IgnoreImageCache;
            bitmap.UriSource = new Uri(path, UriKind.Absolute);
            bitmap.EndInit();
            bitmap.Freeze();

            const double overscan = 1.12;
            Image image = new Image();
            image.Source = bitmap;
            image.Stretch = Stretch.UniformToFill;
            image.Width = width * overscan;
            image.Height = height * overscan;

            _canvas = new Canvas();
            _canvas.Width = width;
            _canvas.Height = height;
            _canvas.ClipToBounds = true;
            _canvas.Background = Brushes.Black;
            Canvas.SetLeft(image, -(width * (overscan - 1) / 2));
            Canvas.SetTop(image, -(height * (overscan - 1) / 2));
            _canvas.Children.Add(image);

            ScaleTransform scale = new ScaleTransform(1.0, 1.0, width / 2, height / 2);
            TranslateTransform pan = new TranslateTransform();
            TransformGroup group = new TransformGroup();
            group.Children.Add(scale);
            group.Children.Add(pan);
            image.RenderTransform = group;

            Attach(Animation(1.0, 1.07, 70), scale, ScaleTransform.ScaleXProperty);
            Attach(Animation(1.0, 1.07, 70), scale, ScaleTransform.ScaleYProperty);
            Attach(Animation(-width * 0.018, width * 0.018, 53), pan, TranslateTransform.XProperty);
            Attach(Animation(-height * 0.012, height * 0.012, 43), pan, TranslateTransform.YProperty);

            Timeline.SetDesiredFrameRate(_board, 24);
            Visual = _canvas;
        }

        private static DoubleAnimation Animation(double from, double to, double seconds)
        {
            DoubleAnimation a = new DoubleAnimation(from, to, TimeSpan.FromSeconds(seconds));
            a.AutoReverse = true;
            a.RepeatBehavior = RepeatBehavior.Forever;
            a.EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut };
            return a;
        }

        private void Attach(AnimationTimeline animation, DependencyObject target, DependencyProperty property)
        {
            Storyboard.SetTarget(animation, target);
            Storyboard.SetTargetProperty(animation, new PropertyPath(property));
            _board.Children.Add(animation);
        }

        public override void Start()
        {
            _board.Begin(_canvas, true);
        }

        public override void Suspend()
        {
            _board.Pause(_canvas);
        }

        public override void Resume()
        {
            _board.Resume(_canvas);
        }

        public override void Dispose()
        {
            _board.Stop(_canvas);
        }
    }

    // ------------------------------------------------------------------ video

    internal sealed class VideoWallpaper : WallpaperSource
    {
        private readonly MediaElement _media;
        private readonly Canvas _canvas;

        public VideoWallpaper(string path, double width, double height)
        {
            _media = new MediaElement();
            _media.LoadedBehavior = MediaState.Manual;
            _media.UnloadedBehavior = MediaState.Manual;
            _media.Stretch = Stretch.UniformToFill;
            _media.Width = width;
            _media.Height = height;
            _media.IsMuted = true;
            _media.Source = new Uri(path, UriKind.Absolute);
            _media.MediaEnded += delegate
            {
                try
                {
                    _media.Position = TimeSpan.Zero;
                    _media.Play();
                }
                catch (Exception ex) { Log.Write("video: loop failed " + ex.Message); }
            };
            _media.MediaOpened += delegate
            {
                Log.Write("video: opened " + Path.GetFileName(path)
                          + " " + _media.NaturalVideoWidth + "x" + _media.NaturalVideoHeight
                          + " duration=" + _media.NaturalDuration);
            };
            _media.MediaFailed += delegate(object s, ExceptionRoutedEventArgs e)
            {
                Log.Write("video: playback failed for " + path + ": "
                          + (e.ErrorException == null ? "?" : e.ErrorException.Message));
            };

            _canvas = new Canvas();
            _canvas.Width = width;
            _canvas.Height = height;
            _canvas.ClipToBounds = true;
            _canvas.Background = Brushes.Black;
            _canvas.Children.Add(_media);
            Visual = _canvas;
        }

        public override void Start()
        {
            try { _media.Play(); }
            catch (Exception ex) { Log.Write("video: play failed " + ex.Message); }
        }

        public override void Suspend()
        {
            try { _media.Pause(); }
            catch (Exception) { }
        }

        public override void Resume()
        {
            try { _media.Play(); }
            catch (Exception) { }
        }

        public override void Dispose()
        {
            try
            {
                _media.Stop();
                _media.Close();
                _media.Source = null;
            }
            catch (Exception) { }
        }
    }

    // ------------------------------------------------------------------ web

    /// <summary>HTML/CSS/JS/WebGL wallpaper, rendered by the installed WebView2 runtime.</summary>
    internal sealed class WebWallpaper : WallpaperSource
    {
        private static Task<CoreWebView2Environment> _environment;

        private readonly Canvas _canvas;
        private readonly WebView2 _view;
        private readonly Uri _uri;
        private bool _initialising;
        private bool _ready;
        private bool _visible = true;

        public WebWallpaper(string path, double width, double height)
        {
            _uri = new Uri(path, UriKind.Absolute);

            _view = new WebView2();
            _view.Width = width;
            _view.Height = height;
            _view.DefaultBackgroundColor = System.Drawing.Color.Black;

            _canvas = new Canvas();
            _canvas.Width = width;
            _canvas.Height = height;
            _canvas.ClipToBounds = true;
            _canvas.Background = Brushes.Black;
            _canvas.Children.Add(_view);
            Visual = _canvas;
        }

        public override void Start()
        {
            if (_initialising) return;
            _initialising = true;
            Initialise();
        }

        private async void Initialise()
        {
            try
            {
                CoreWebView2Environment environment = await Environment();
                await _view.EnsureCoreWebView2Async(environment);

                CoreWebView2Settings settings = _view.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.AreDevToolsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsZoomControlEnabled = false;
                settings.IsBuiltInErrorPageEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;

                _view.CoreWebView2.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e)
                {
                    Log.Write("web: process failed (" + e.ProcessFailedKind + ") for " + _uri);
                };

                _view.CoreWebView2.Navigate(_uri.AbsoluteUri);
                _ready = true;
                if (!_visible) _view.Visibility = Visibility.Collapsed;
                Log.Write("web: " + _uri);
            }
            catch (Exception ex)
            {
                Log.Write("web: cannot start WebView2 for " + _uri + ": " + ex.Message);
            }
        }

        private static Task<CoreWebView2Environment> Environment()
        {
            if (_environment == null)
            {
                string data = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "webview2-data");
                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions(
                    "--autoplay-policy=no-user-gesture-required" +
                    " --allow-file-access-from-files" +
                    " --disable-backgrounding-occluded-windows" +
                    " --disable-renderer-backgrounding" +
                    " --disable-background-timer-throttling" +
                    " --disable-features=CalculateNativeWinOcclusion" +
                    " --mute-audio");
                _environment = CoreWebView2Environment.CreateAsync(null, data, options);
            }
            return _environment;
        }

        public override void Suspend()
        {
            _visible = false;
            if (_ready) _view.Visibility = Visibility.Collapsed;
        }

        public override void Resume()
        {
            _visible = true;
            if (_ready) _view.Visibility = Visibility.Visible;
        }

        public override void Dispose()
        {
            try { _view.Dispose(); }
            catch (Exception) { }
        }
    }

    // ------------------------------------------------------------------ fallback

    /// <summary>When a file cannot be decoded: a slow dark gradient instead of a black screen.</summary>
    internal sealed class GradientWallpaper : WallpaperSource
    {
        private readonly Canvas _canvas;
        private readonly Storyboard _board = new Storyboard();

        public GradientWallpaper(double width, double height, int fps)
        {
            LinearGradientBrush brush = new LinearGradientBrush();
            brush.StartPoint = new Point(0, 0);
            brush.EndPoint = new Point(1, 1);
            brush.GradientStops.Add(new GradientStop(Color.FromRgb(9, 14, 28), 0));
            brush.GradientStops.Add(new GradientStop(Color.FromRgb(18, 40, 62), 0.6));
            brush.GradientStops.Add(new GradientStop(Color.FromRgb(6, 8, 16), 1));

            _canvas = new Canvas();
            _canvas.Width = width;
            _canvas.Height = height;
            _canvas.Background = brush;
            Visual = _canvas;

            DoubleAnimation breathe = new DoubleAnimation(0.55, 1.0, TimeSpan.FromSeconds(9));
            breathe.AutoReverse = true;
            breathe.RepeatBehavior = RepeatBehavior.Forever;
            breathe.EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut };
            Storyboard.SetTarget(breathe, _canvas);
            Storyboard.SetTargetProperty(breathe, new PropertyPath(UIElement.OpacityProperty));
            _board.Children.Add(breathe);
            Timeline.SetDesiredFrameRate(_board, fps);
        }

        public override void Start()
        {
            _board.Begin(_canvas, true);
        }

        public override void Suspend()
        {
            _board.Pause(_canvas);
        }

        public override void Resume()
        {
            _board.Resume(_canvas);
        }

        public override void Dispose()
        {
            _board.Stop(_canvas);
        }
    }
}

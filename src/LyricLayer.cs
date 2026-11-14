using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace PenguinWall
{
    /// <summary>
    /// One monitor's lyric layer: a WebView2 page that owns the lyric canvas. The clock arrives as
    /// messages from the engine (25 Hz) and the page only interpolates between two of them - it
    /// never accumulates time on its own, which is what keeps lyrics glued to the audio.
    /// </summary>
    internal sealed class LyricWallpaper : WallpaperSource
    {
        private readonly Canvas _canvas;
        private readonly WebView2 _view;
        private readonly Uri _uri;
        private readonly Func<double> _clockNow;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();

        private bool _ready;
        private bool _visible = true;
        private bool _sentDoc;
        private double _positionMs;
        private bool _playing;
        private double _durationMs;
        private int _acks;
        private double _maxDrift;

        public LyricWallpaper(string pagePath, double width, double height, Func<double> clockNow)
        {
            _uri = new Uri(pagePath, UriKind.Absolute);
            _clockNow = clockNow;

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
            if (_ready) return;
            Initialise();
        }

        private async void Initialise()
        {
            try
            {
                CoreWebView2Environment environment = await WebWallpaper.Environment();
                await _view.EnsureCoreWebView2Async(environment);

                CoreWebView2Settings settings = _view.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.AreDevToolsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsZoomControlEnabled = false;
                settings.IsBuiltInErrorPageEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;

                _view.CoreWebView2.WebMessageReceived += OnPageMessage;
                _view.CoreWebView2.NavigationCompleted += delegate
                {
                    _ready = true;
                    if (!_visible) _view.Visibility = Visibility.Collapsed;
                    SendDoc();
                    Post("penguin-clock", ClockMessage());
                    Log.Write("lyric: page ready " + _uri);
                };
                _view.CoreWebView2.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e)
                {
                    Log.Write("lyric: process failed (" + e.ProcessFailedKind + ")");
                };

                _view.CoreWebView2.Navigate(_uri.AbsoluteUri);
                Log.Write("lyric: loading " + _uri);
            }
            catch (Exception ex)
            {
                Log.Write("lyric: cannot start WebView2: " + ex.Message);
            }
        }

        /// <summary>Called from the engine's music tick: 25 messages a second, one per surface.</summary>
        public override void SetClock(double positionMs, bool playing, double durationMs)
        {
            _positionMs = positionMs;
            _playing = playing;
            _durationMs = durationMs;
            if (!_ready) return;
            if (!_sentDoc) SendDoc();
            Post("penguin-clock", ClockMessage());
        }

        private Dictionary<string, object> ClockMessage()
        {
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "penguin-clock";
            message["positionMs"] = Math.Round(_positionMs, 1);
            message["playing"] = _playing;
            message["durationMs"] = Math.Round(_durationMs, 1);
            return message;
        }

        private void Post(string type, Dictionary<string, object> payload)
        {
            try
            {
                _view.CoreWebView2.PostWebMessageAsJson(_json.Serialize(payload));
            }
            catch (Exception ex)
            {
                Log.Write("lyric: post " + type + " failed: " + ex.Message);
            }
        }

        private void OnPageMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string text;
            try { text = e.TryGetWebMessageAsString(); }
            catch (Exception) { return; }
            if (string.IsNullOrEmpty(text) || text.IndexOf("penguin-ack", StringComparison.Ordinal) < 0) return;

            Dictionary<string, object> message;
            try { message = _json.Deserialize<Dictionary<string, object>>(text); }
            catch (Exception) { return; }
            if (message == null) return;

            object raw;
            if (!message.TryGetValue("positionMs", out raw) || raw == null) return;
            double pageMs;
            if (!double.TryParse(Convert.ToString(raw, CultureInfo.InvariantCulture),
                NumberStyles.Float, CultureInfo.InvariantCulture, out pageMs)) return;

            double clockMs = _clockNow();
            double drift = pageMs - clockMs;
            if (Math.Abs(drift) > Math.Abs(_maxDrift)) _maxDrift = drift;

            _acks++;
            if (_acks <= 3 || _acks % 5 == 0)
            {
                Log.Write(string.Format(CultureInfo.InvariantCulture,
                    "music: page drift={0:+0;-0;0}ms (page={1:0}ms clock={2:0}ms playing={3} max={4:+0;-0;0}ms"
                    + " index={5} lines={6} first={7} last={8} offset={9})",
                    drift, pageMs, clockMs, _playing, _maxDrift,
                    Str(message, "index"), Str(message, "lines"), Str(message, "first"),
                    Str(message, "last"), Str(message, "offsetMs")));
            }
        }

        private string Str(Dictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) && value != null
                ? Convert.ToString(value, CultureInfo.InvariantCulture) : "?";
        }

        /// <summary>Ships the (for now hard-coded) lyric document once per page.</summary>
        private void SendDoc()
        {
            if (!_ready) return;
            Dictionary<string, object> doc = DemoDoc();
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "penguin-lyric";
            message["doc"] = doc;
            Post("penguin-lyric", message);
            _sentDoc = true;
        }

        /// <summary>
        /// A stand-in document until the sidecar parses real lyrics: ten lines, 3 s each, with the
        /// word timeline left to the page's own synthesiser.
        /// </summary>
        private static Dictionary<string, object> DemoDoc()
        {
            string[] texts = new string[]
            {
                "夜色在窗上慢慢流",
                "键盘敲出一段节奏",
                "桌面那层光还在呼吸",
                "把今天放在这里",
                "让歌词替我说一句",
                "风从屏幕边缘吹过",
                "低频像心跳一样",
                "这一句跟着拍子亮起来",
                "亮到最后一个字",
                "然后安静地等下一首"
            };

            List<object> lines = new List<object>();
            for (int i = 0; i < texts.Length; i++)
            {
                double start = i * 3.0;
                Dictionary<string, object> line = new Dictionary<string, object>();
                line["text"] = texts[i];
                line["start"] = start;
                line["end"] = start + 2.8;
                if (i % 3 == 0) line["translation"] = "demo line " + (i + 1);
                lines.Add(line);
            }

            Dictionary<string, object> doc = new Dictionary<string, object>();
            doc["schema"] = "lyra.lyric.v1";
            doc["offsetMs"] = 0;
            doc["lines"] = lines.ToArray();
            Dictionary<string, object> source = new Dictionary<string, object>();
            source["providerId"] = "demo";
            source["format"] = "demo";
            source["wordByWord"] = false;
            doc["source"] = source;
            return doc;
        }

        /// <summary>DevTools screenshot of the lyric page - the only way to see what a wallpaper renders.</summary>
        public async void CapturePng(string path)
        {
            try
            {
                if (!_ready) { Log.Write("lyric: capture skipped, page not ready"); return; }
                string json = await _view.CoreWebView2.CallDevToolsProtocolMethodAsync(
                    "Page.captureScreenshot", "{\"format\":\"png\"}");
                Dictionary<string, object> result = _json.Deserialize<Dictionary<string, object>>(json);
                object data;
                if (result == null || !result.TryGetValue("data", out data) || data == null)
                {
                    Log.Write("lyric: capture returned no data");
                    return;
                }
                byte[] bytes = Convert.FromBase64String(Convert.ToString(data, CultureInfo.InvariantCulture));
                File.WriteAllBytes(path, bytes);
                Log.Write("lyric: captured " + path + " (" + bytes.Length + " bytes)"
                          + " at positionMs=" + Math.Round(_positionMs, 1));
            }
            catch (Exception ex)
            {
                Log.Write("lyric: capture failed: " + ex.Message);
            }
        }

        public override void Suspend()
        {
            _visible = false;
            if (_ready)
            {
                try { _view.Visibility = Visibility.Collapsed; } catch (Exception) { }
            }
        }

        public override void Resume()
        {
            _visible = true;
            if (_ready)
            {
                try { _view.Visibility = Visibility.Visible; } catch (Exception) { }
            }
        }

        public override void Dispose()
        {
            try { _view.Dispose(); } catch (Exception) { }
        }
    }
}

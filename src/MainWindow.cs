using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>
    /// The control panel. Its whole UI is one HTML page in a WebView2 - the same shape as
    /// Wallpaper Engine's own CEF panel - and it talks to the engine over postMessage JSON.
    /// </summary>
    internal sealed class MainWindow : Window
    {
        private readonly Engine _engine;
        private readonly Options _options;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private WebView2 _web;
        private bool _uiReady;
        private bool _reallyClosing;
        private System.Windows.Threading.DispatcherTimer _boundsTimer;

        /// <summary>Width of the invisible grip left around the WebView2 for edge resizing.</summary>
        private const int Grip = 6;

        /// <summary>The flattened panel document in %TEMP%; deleted on exit.</summary>
        public string RuntimeFile { get; private set; }

        public MainWindow(Engine engine, Options options)
        {
            _engine = engine;
            _options = options;

            Title = "企鹅壁纸";
            MinWidth = 1080;
            MinHeight = 680;
            Width = Math.Max(MinWidth, _engine.Config.GetInt("window_width", 1360));
            Height = Math.Max(MinHeight, _engine.Config.GetInt("window_height", 860));

            // A 1360x860 panel is taller than the work area on a 1080p screen at 125%, and
            // WindowStartupLocation.CenterScreen centres on the whole screen: the title bar
            // ended up above the screen edge (top = -22), which put its buttons out of reach.
            Rect area = SystemParameters.WorkArea;
            Width = Math.Min(Width, Math.Max(MinWidth, area.Width));
            Height = Math.Min(Height, Math.Max(MinHeight, area.Height));
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = area.Left + (area.Width - Width) / 2;
            Top = area.Top + (area.Height - Height) / 2;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.CanResize;
            Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(15, 17, 22));
            try { Icon = Imaging.CreateBitmapSourceFromHIcon(Icons.App.Handle, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions()); }
            catch (Exception) { }

            System.Windows.Shell.WindowChrome chrome = new System.Windows.Shell.WindowChrome();
            chrome.CaptionHeight = 0;
            chrome.ResizeBorderThickness = new Thickness(6);
            chrome.GlassFrameThickness = new Thickness(0);
            chrome.UseAeroCaptionButtons = false;
            System.Windows.Shell.WindowChrome.SetWindowChrome(this, chrome);

            _web = new WebView2();
            _web.DefaultBackgroundColor = Color.FromArgb(15, 17, 22);

            // The WebView2 is a native child window covering the whole client area, so mouse
            // messages (including WM_NCHITTEST) go straight to it and the WindowChrome resize
            // borders never get a chance to answer: the window was impossible to resize. Leaving
            // a few pixels of WPF around it gives the edges something to hit.
            System.Windows.Controls.Border frame = new System.Windows.Controls.Border();
            frame.Background = Background;
            frame.Padding = new Thickness(Grip);
            frame.SnapsToDevicePixels = true;
            frame.Child = _web;
            Content = frame;

            Loaded += delegate
            {
                if (_engine.Config.GetBool("window_maximized", false)) WindowState = WindowState.Maximized;
                InitializeWebView();
            };
            Closing += OnClosing;
            SizeChanged += delegate { ScheduleSaveBounds(); };
            StateChanged += delegate { ScheduleSaveBounds(); };

            _engine.Changed += OnEngineChanged;
            _engine.StatusChanged += OnStatusChanged;
            _engine.ThumbReady += OnThumbReady;
        }

        private void OnClosing(object sender, System.ComponentModel.CancelEventArgs e)
        {
            if (_reallyClosing) return;
            // Closing the panel keeps the wallpaper alive in the tray - same as WE.
            e.Cancel = true;
            SaveBounds();
            Hide();
        }

        /// <summary>Remembers the panel size between runs - dragging resizes fire a lot of
        /// events, so it waits for them to stop before touching the ini.</summary>
        private void ScheduleSaveBounds()
        {
            if (_boundsTimer == null)
            {
                _boundsTimer = new System.Windows.Threading.DispatcherTimer(
                    System.Windows.Threading.DispatcherPriority.Background, Dispatcher);
                _boundsTimer.Interval = TimeSpan.FromMilliseconds(400);
                _boundsTimer.Tick += delegate
                {
                    _boundsTimer.Stop();
                    SaveBounds();
                };
            }
            _boundsTimer.Stop();
            _boundsTimer.Start();
        }

        private void SaveBounds()
        {
            try
            {
                Rect bounds = WindowState == WindowState.Normal
                    ? new Rect(Left, Top, ActualWidth, ActualHeight)
                    : RestoreBounds;
                if (bounds.Width >= MinWidth && bounds.Height >= MinHeight)
                {
                    _engine.Config.Set("window_width", (int)Math.Round(bounds.Width));
                    _engine.Config.Set("window_height", (int)Math.Round(bounds.Height));
                }
                _engine.Config.Set("window_maximized", WindowState == WindowState.Maximized);
                _engine.Config.Save();
            }
            catch (Exception ex)
            {
                Log.Write("window: could not save bounds: " + ex.Message);
            }
        }

        public void Shutdown()
        {
            _reallyClosing = true;
            Close();
        }

        /// <summary>
        /// Restores and brings the panel to the front. Windows only grants SetForegroundWindow to
        /// a process the user just clicked in, so a panel opened from the tray - and in
        /// particular one restored from the minimised state our own title bar button creates -
        /// stayed behind the window the user was working in. The topmost flip is the one raise
        /// that goes through regardless, and it leaves the panel a normal window.
        /// </summary>
        public void Raise()
        {
            if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
            Show();
            try
            {
                IntPtr handle = new WindowInteropHelper(this).Handle;
                Native.SetWindowPos(handle, Native.HWND_TOPMOST, 0, 0, 0, 0,
                    Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_SHOWWINDOW);
                Native.SetWindowPos(handle, Native.HWND_NOTOPMOST, 0, 0, 0, 0,
                    Native.SWP_NOMOVE | Native.SWP_NOSIZE);
                Native.SetForegroundWindow(handle);
            }
            catch (Exception ex)
            {
                Log.Write("window: raise failed: " + ex.Message);
            }
            Activate();
        }

        // ---------------------------------------------------------------- webview

        private async void InitializeWebView()
        {
            try
            {
                string data = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "webview2-ui");
                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions(
                    "--autoplay-policy=no-user-gesture-required --allow-file-access-from-files");
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, data, options);
                await _web.EnsureCoreWebView2Async(environment);

                CoreWebView2Settings settings = _web.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsZoomControlEnabled = false;
                settings.AreDevToolsEnabled = true;
                _web.CoreWebView2.WebMessageReceived += OnWebMessage;

                string index = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui", "index.html");
                if (!File.Exists(index))
                {
                    Log.Write("ui: missing " + index);
                    MessageBox.Show("找不到界面文件：\r\n" + index, "企鹅壁纸");
                    return;
                }

                // WebView2 keeps file:// documents in its disk cache (and ignores the query
                // string for file URLs), which makes an updated panel look unchanged. Flatten
                // the three files into one document under a brand new file name: nothing to
                // cache, and the page still lives on file:// so the preview can show the very
                // same local media the desktop is playing.
                string document = Flatten(index);
                RuntimeFile = WriteRuntimeDocument(document);
                _web.CoreWebView2.Navigate(new Uri(RuntimeFile).AbsoluteUri);
                Log.Write("ui: loaded " + index + " -> " + RuntimeFile);
            }
            catch (Exception ex)
            {
                Log.Write("ui: WebView2 failed: " + ex);
                MessageBox.Show("控制面板没能启动。\r\n\r\n" + ex.Message, "企鹅壁纸",
                    MessageBoxButton.OK, MessageBoxImage.Warning);
            }
        }

        /// <summary>
        /// Writes the flattened panel under a fresh file name so WebView2 cannot serve a cached
        /// copy. Prefers the app's own ui folder (next to the media it may want to preview) and
        /// falls back to %TEMP% when that folder is read-only.
        /// </summary>
        private static string WriteRuntimeDocument(string document)
        {
            string name = "runtime-" + DateTime.Now.Ticks.ToString(CultureInfo.InvariantCulture) + ".html";
            System.Text.UTF8Encoding encoding = new System.Text.UTF8Encoding(false);

            string folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui");
            try
            {
                foreach (string stale in Directory.GetFiles(folder, "runtime-*.html"))
                {
                    try { File.Delete(stale); } catch (Exception) { }
                }
                string path = Path.Combine(folder, name);
                File.WriteAllText(path, document, encoding);
                return path;
            }
            catch (Exception ex)
            {
                Log.Write("ui: app folder not writable (" + ex.Message + "), using %TEMP%");
            }

            folder = Path.Combine(Path.GetTempPath(), "penguin-wall");
            Directory.CreateDirectory(folder);
            foreach (string stale in Directory.GetFiles(folder, "ui-*.html"))
            {
                try { File.Delete(stale); } catch (Exception) { }
            }
            string fallback = Path.Combine(folder, "ui-" + name.Substring(8));
            File.WriteAllText(fallback, document, encoding);
            return fallback;
        }

        /// <summary>Inlines style.css and app.js into the panel document.</summary>
        private static string Flatten(string index)
        {
            string folder = Path.GetDirectoryName(index);
            string html = File.ReadAllText(index);
            html = html.Replace("<link rel=\"stylesheet\" href=\"style.css\">",
                "<style>" + File.ReadAllText(Path.Combine(folder, "style.css")) + "</style>");
            html = html.Replace("<script src=\"app.js\"></script>",
                "<script>" + File.ReadAllText(Path.Combine(folder, "app.js")) + "</script>");
            return html;
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string text;
            try { text = e.TryGetWebMessageAsString(); }
            catch (Exception) { return; }
            if (string.IsNullOrEmpty(text)) return;

            Dictionary<string, object> message;
            try { message = _json.Deserialize<Dictionary<string, object>>(text); }
            catch (Exception ex)
            {
                Log.Write("ui: bad message " + text + " (" + ex.Message + ")");
                return;
            }
            if (message == null) return;

            string cmd = Str(message, "cmd");
            try
            {
                HandleCommand(cmd, message);
            }
            catch (Exception ex)
            {
                Log.Write("ui: command " + cmd + " failed: " + ex);
                Toast("操作失败：" + ex.Message, "warn");
            }
        }

        private void HandleCommand(string cmd, Dictionary<string, object> message)
        {
            switch (cmd)
            {
                case "ready":
                    _uiReady = true;
                    SendState();
                    SendStatus();
                    _engine.EnsureThumbnails();
                    LogPanelGeometry();
                    break;

                case "log":
                    Log.Write("ui: " + Str(message, "text"));
                    break;

                case "apply":
                    _engine.Apply(Str(message, "id"), true);
                    break;

                case "next":
                    _engine.Next();
                    break;

                case "prev":
                    _engine.Previous();
                    break;

                case "pause":
                    _engine.SetPaused(Bool(message, "value"));
                    break;

                case "rescan":
                    _engine.Rescan(true);
                    _engine.EnsureThumbnails();
                    SendState();
                    Toast("已重新扫描壁纸库", "info");
                    break;

                case "retryAttach":
                    _engine.RetryAttach();
                    SendStatus();
                    break;

                case "setting":
                    Setting(Str(message, "key"), message);
                    break;

                case "playlist":
                    Playlist(message);
                    break;

                case "addFolder":
                    AddFolder();
                    break;

                case "openFolder":
                    Native.OpenPath(Str(message, "path"));
                    break;

                case "openWallpapers":
                    Native.OpenPath(Library.DefaultFolder());
                    break;

                case "openLog":
                    Native.OpenPath(Log.Path);
                    break;

                case "quit":
                    Application.Current.Shutdown();
                    break;

                case "drag":
                    // The title bar is HTML, so start the system move loop by hand.
                    Native.ReleaseCapture();
                    Native.SendMessage(new WindowInteropHelper(this).Handle, Native.WM_NCLBUTTONDOWN,
                        new IntPtr(Native.HTCAPTION), IntPtr.Zero);
                    break;

                case "min":
                case "minimize":
                    // the panel's window buttons send data-win="min" / "max"
                    WindowState = WindowState.Minimized;
                    break;

                case "max":
                case "maximize":
                    WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                    SendStatus();
                    break;

                case "close":
                    Hide();
                    Toast("窗口已收进托盘，壁纸继续在桌面上运行。要完全退出请右键托盘图标。", "info");
                    break;
            }
        }

        /// <summary>
        /// Screenshots the panel straight from the browser (DevTools protocol): the WebView2
        /// surface is a child HWND, so an ordinary screen grab is the only other option and it
        /// needs the window to be on top.
        /// </summary>
        public async void CapturePage(string path)
        {
            try
            {
                string json = await _web.CoreWebView2.CallDevToolsProtocolMethodAsync(
                    "Page.captureScreenshot", "{\"format\":\"png\"}");
                Dictionary<string, object> result = _json.Deserialize<Dictionary<string, object>>(json);
                string data = Convert.ToString(result["data"], CultureInfo.InvariantCulture);
                File.WriteAllBytes(path, Convert.FromBase64String(data));
                Log.Write("ui: page captured -> " + path);
            }
            catch (Exception ex)
            {
                Log.Write("ui: page capture failed: " + ex.Message);
            }
        }

        /// <summary>Runs JavaScript in the panel - used to exercise the bridge from tests.</summary>
        public async void Evaluate(string code)
        {
            try
            {
                string result = await _web.CoreWebView2.ExecuteScriptAsync(code);
                Log.Write("ui: eval -> " + result);
            }
            catch (Exception ex)
            {
                Log.Write("ui: eval failed: " + ex.Message);
            }
        }

        private async void LogPanelGeometry()
        {
            try
            {
                string info = await _web.CoreWebView2.ExecuteScriptAsync(
                    "JSON.stringify({titlebar:!!document.querySelector('.titlebar')," +
                    "w:innerWidth,h:innerHeight,dpr:devicePixelRatio,url:location.href," +
                    "css:getComputedStyle(document.querySelector('.titlebar')||document.body).height})");
                Log.Write("ui: geometry " + info);
            }
            catch (Exception ex)
            {
                Log.Write("ui: geometry probe failed: " + ex.Message);
            }
        }

        private void Setting(string key, Dictionary<string, object> message)
        {
            switch (key)
            {
                case "fps":
                    _engine.SetFps(Int(message, "value"));
                    break;

                case "pauseFullscreen":
                    _engine.SetPauseRules(Bool(message, "value"), _engine.PauseOnMaximized);
                    break;

                case "pauseMaximized":
                    _engine.SetPauseRules(_engine.PauseOnFullscreen, Bool(message, "value"));
                    break;

                case "autostart":
                    Settings.SetAutostart(Bool(message, "value"));
                    Toast(Bool(message, "value") ? "已设为开机自启" : "已取消开机自启", "info");
                    break;
            }
            SendState();
            SendStatus();
        }

        private void Playlist(Dictionary<string, object> message)
        {
            List<string> ids = new List<string>();
            object raw;
            if (message.TryGetValue("ids", out raw) && raw != null && !(raw is string))
            {
                System.Collections.IEnumerable sequence = raw as System.Collections.IEnumerable;
                if (sequence != null)
                {
                    foreach (object id in sequence)
                        if (id != null) ids.Add(Convert.ToString(id, CultureInfo.InvariantCulture));
                }
            }

            Log.Write("ui: playlist ids=" + ids.Count);
            _engine.SavePlaylist(
                Bool(message, "enabled"),
                Bool(message, "shuffle"),
                Int(message, "interval"),
                ids);
            SendState();
        }

        private void AddFolder()
        {
            using (WF.FolderBrowserDialog dialog = new WF.FolderBrowserDialog())
            {
                dialog.Description = "选一个放壁纸的文件夹（里面可以是图片、视频、HTML 或 WE 工程）";
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog() != WF.DialogResult.OK) return;

                string path = dialog.SelectedPath;
                string existing = _engine.Config.Get("folders", "");
                List<string> parts = new List<string>();
                foreach (string part in existing.Split(';'))
                    if (part.Trim().Length > 0) parts.Add(part.Trim());
                if (!parts.Exists(delegate(string p) { return string.Equals(p, path, StringComparison.OrdinalIgnoreCase); }))
                    parts.Add(path);

                _engine.Config.Set("folders", string.Join(";", parts.ToArray()));
                _engine.Config.Save();
                _engine.RefreshFolders();
                _engine.Rescan(true);
                _engine.EnsureThumbnails();
                SendState();
                Toast("已加入文件夹：" + path, "info");
            }
        }

        // ---------------------------------------------------------------- pushes

        private void OnEngineChanged()
        {
            SendState();
            SendStatus();
        }

        private void OnStatusChanged()
        {
            SendStatus();
        }

        private void OnThumbReady(WallpaperItem item)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "thumb";
            message["id"] = item.Id;
            message["thumb"] = item.Thumb;
            Send(message);
        }

        public void SendState()
        {
            if (!_uiReady) return;
            Send(BuildState());
        }

        public void SendStatus()
        {
            if (!_uiReady) return;
            Send(BuildStatus());
        }

        private void Toast(string text, string level)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "toast";
            message["text"] = text;
            message["level"] = level;
            Send(message);
        }

        private void Send(Dictionary<string, object> message)
        {
            try
            {
                if (_web.CoreWebView2 == null) return;
                _web.CoreWebView2.PostWebMessageAsJson(_json.Serialize(message));
            }
            catch (Exception ex)
            {
                Log.Write("ui: send failed: " + ex.Message);
            }
        }

        private Dictionary<string, object> BuildStatus()
        {
            WallpaperItem current = _engine.Current;
            Dictionary<string, object> status = new Dictionary<string, object>();
            status["type"] = "status";
            status["attached"] = _engine.Attached;
            status["surfaces"] = _engine.SurfaceCount;
            status["render"] = _engine.RenderState;
            status["error"] = _engine.AttachError;
            status["paused"] = _engine.UserPaused;
            status["current"] = _engine.CurrentId;
            status["title"] = current == null ? null : current.Title;
            status["fps"] = _engine.Fps;
            status["maximized"] = WindowState == WindowState.Maximized;
            return status;
        }

        private Dictionary<string, object> BuildState()
        {
            List<object> items = new List<object>();
            foreach (WallpaperItem item in _engine.Items)
            {
                Dictionary<string, object> o = new Dictionary<string, object>();
                o["id"] = item.Id;
                o["title"] = item.Title;
                o["kind"] = item.Kind.ToString().ToLowerInvariant();
                o["kindLabel"] = item.KindLabel;
                o["ext"] = item.Extension;
                o["origin"] = item.Origin;
                o["w"] = item.Width;
                o["h"] = item.Height;
                o["size"] = item.SizeBytes / (1024.0 * 1024.0);
                o["thumb"] = item.Thumb;
                o["src"] = PathToUri(item.MediaPath);
                o["folder"] = item.Folder;
                items.Add(o);
            }

            List<object> folders = new List<object>();
            foreach (LibraryFolder folder in _engine.Folders)
            {
                Dictionary<string, object> f = new Dictionary<string, object>();
                f["path"] = folder.Path;
                f["origin"] = folder.Origin;
                folders.Add(f);
            }

            Dictionary<string, object> playlist = new Dictionary<string, object>();
            playlist["enabled"] = _engine.Playlist.Enabled;
            playlist["shuffle"] = _engine.Playlist.Shuffle;
            playlist["interval"] = _engine.Playlist.IntervalSeconds;
            playlist["ids"] = _engine.Playlist.Ids.ToArray();

            Dictionary<string, object> settings = new Dictionary<string, object>();
            settings["fps"] = _engine.Fps;
            settings["pauseFullscreen"] = _engine.PauseOnFullscreen;
            settings["pauseMaximized"] = _engine.PauseOnMaximized;
            settings["autostart"] = Settings.AutostartEnabled();

            Dictionary<string, object> state = new Dictionary<string, object>();
            state["type"] = "state";
            state["current"] = _engine.CurrentId;
            state["paused"] = _engine.UserPaused;
            state["items"] = items.ToArray();
            state["folders"] = folders.ToArray();
            state["playlist"] = playlist;
            state["settings"] = settings;
            state["status"] = BuildStatus();
            return state;
        }

        private static string PathToUri(string path)
        {
            try
            {
                return new Uri(path).AbsoluteUri;
            }
            catch (Exception) { return null; }
        }

        // ---------------------------------------------------------------- helpers

        private static string Str(Dictionary<string, object> message, string key)
        {
            object value;
            if (!message.TryGetValue(key, out value) || value == null) return null;
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }

        private static bool Bool(Dictionary<string, object> message, string key)
        {
            object value;
            if (!message.TryGetValue(key, out value) || value == null) return false;
            if (value is bool) return (bool)value;
            string text = Convert.ToString(value, CultureInfo.InvariantCulture);
            return text == "1" || text.Equals("true", StringComparison.OrdinalIgnoreCase);
        }

        private static int Int(Dictionary<string, object> message, string key)
        {
            object value;
            if (!message.TryGetValue(key, out value) || value == null) return 0;
            int parsed;
            if (value is int) return (int)value;
            return int.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture),
                NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) ? parsed : 0;
        }

        protected override void OnSourceInitialized(EventArgs e)
        {
            base.OnSourceInitialized(e);
            IntPtr handle = new WindowInteropHelper(this).Handle;
            int dark = 1;
            Native.DwmSetWindowAttribute(handle, Native.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4);
            Native.DwmSetWindowAttribute(handle, Native.DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref dark, 4);
        }

        /// <summary>Grabs the panel as it is on screen - the WebView2 surface is invisible to WPF rendering.</summary>
        public bool CaptureWindow(string path)
        {
            try
            {
                IntPtr handle = new WindowInteropHelper(this).Handle;
                // The screen copy needs the panel on top: raise it, give DWM a moment to
                // compose, then grab the very same rectangle.
                Native.SetWindowPos(handle, Native.HWND_TOPMOST, 0, 0, 0, 0,
                    Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_SHOWWINDOW);
                Native.SetForegroundWindow(handle);
                System.Threading.Thread.Sleep(450);

                RECT rect;
                if (!Native.GetWindowRect(handle, out rect)) return false;
                int width = rect.Width;
                int height = rect.Height;
                if (width <= 0 || height <= 0) return false;

                using (Bitmap bitmap = new Bitmap(width, height))
                {
                    using (Graphics g = Graphics.FromImage(bitmap))
                        g.CopyFromScreen(rect.Left, rect.Top, 0, 0, new System.Drawing.Size(width, height));
                    bitmap.Save(path, System.Drawing.Imaging.ImageFormat.Png);
                }

                Native.SetWindowPos(handle, Native.HWND_NOTOPMOST, 0, 0, 0, 0,
                    Native.SWP_NOMOVE | Native.SWP_NOSIZE);
                Log.Write("ui: window captured -> " + path + " (" + width + "x" + height + ")");
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("ui: capture failed: " + ex.Message);
                return false;
            }
        }
    }
}

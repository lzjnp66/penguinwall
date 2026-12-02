using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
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
    internal sealed partial class MainWindow : Window
    {
        private readonly Engine _engine;
        private readonly Options _options;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private IWebView2 _web;
        private UIElement _webElement;
        private readonly bool _windowTransparent;
        private readonly string _windowAcrylicMode;
        private readonly bool _useLayered;
        private readonly bool _windowRound;
        private readonly bool _windowInset;
        private readonly string _windowRgnMode;
        private System.Windows.Controls.Border _frame;
        private bool _dwmFrameExtended;
        private string _lastBackdropLog;
        private string _lastShapeLog;
        private Microsoft.Win32.SessionSwitchEventHandler _sessionSwitchHandler;
        private IntPtr _ciceroHook;
        private Native.WinEventDelegate _ciceroHookProc;
        private const double WindowCornerDip = 20.0;
        private bool _uiReady;
        private bool _reallyClosing;
        private bool _panelDormant;
        private bool _panelWebSuspended;
        private int _panelSuspendGen;
        private bool _dirtyState;
        private bool _dirtyStatus;
        private bool _dirtyMusic;
        private bool _dirtyLyric;
        private int _suppressedPushes;
        private System.Windows.Threading.DispatcherTimer _panelSuspendTimer;
        private System.Windows.Threading.DispatcherTimer _boundsTimer;

        // The music page's own state. The queue lives here (not in the page) so a track keeps
        // starting the next one after the panel is closed; the page only draws what it is told.
        private List<Dictionary<string, object>> _queue = new List<Dictionary<string, object>>();
        private int _queueIndex = -1;
        private Dictionary<string, object> _now;
        private int _playGen;

        /// <summary>面板「正在播放」页那份歌词（桌面歌词关掉时也照样给它，页面上总得有字）。</summary>
        private Dictionary<string, object> _panelLyric;

        /// <summary>现在顺序播放的是哪一份列表（搜索结果 / 某张歌单 / 我的喜欢 / 某个榜单）。</summary>
        private string _queueLabel = "";
        private System.Windows.Threading.DispatcherTimer _musicTimer;
        private Hotkeys _hotkeys;
        private System.Windows.Interop.HwndSource _hotkeySource;

        // 歌词动画库（M17）：哪首歌用哪份动画，真相在 lyric\library.json。
        private LyricLibrary _library;
        private string _libraryMatchedBy = "builtin";
        private string _libraryCurrentId = "";
        // M20：动画库预览缩略图（隐藏 WebView2 + 沙盒页 + CDP 截图 -> lyric\thumbs\<id>.png）。
        private LayerPreview _preview;
        // M23：分析驱动自动风格。只影响 Resolve 的「默认/内置」档，绑定与歌名绝不抢（D11）。
        private string _autoStyleKey = "";        // 已为哪首歌做过决定（换歌清空，避免重复挑）
        private Dictionary<string, object> _autoStyle;   // 面板要看的判断依据（null=还没决定/关着）
        // 这次生成是为哪首歌（M19）：落盘时定文件名与绑定，回来时判断"要不要立刻换上"。
        private Dictionary<string, object> _generatingTrack;
        // M29 C1：这次生成要随库条目落定的情绪画像（null=这次没有画像：llm_mood_pass=0、
        // Pass 1 没给出可用形状、或库关着）。只是元数据，不参与匹配/去重/D11 优先级。
        private Dictionary<string, object> _pendingMood;
        private long _pendingMoodAt;

        // 「AI 写动画」：一次只跑一单，状态就一行字，推回页面。
        private bool _llmBusy;
        private string _llmStatus = "";
        private Dictionary<string, object> _llmLastUsage;

        // 用哪个接口、哪个模型、哪个密钥（M16）。密钥在 DPAPI 库里，页面只拿得到「有没有」
        // 和末四位；_llmNote 是「刷新模型列表 / 测试连接」那一行的结果。
        private LlmConfig _llm;
        private string _llmNote = "";
        // 边车自己换过模型（M16.5 的重试）就 +1：面板拿它跟自己的草稿比，对不上就把模型格改成新的。
        private int _llmModelEpoch;

        /// <summary>Width of the invisible grip left around the WebView2 for edge resizing.</summary>
        private const int Grip = 6;

        /// <summary>The flattened panel document in %TEMP%; deleted on exit.</summary>
        public string RuntimeFile { get; private set; }

        /// <summary>
        /// Workaround for MicrosoftEdge/WebView2Feedback #5099 (WebView2.Wpf 1.0.3179.45 on .NET 4.8):
        /// On ClickCount==2, UIElement.OnMouseDownThunk calls OnMouseDown (0x201 LeftButtonDown) BEFORE
        /// Control.HandleDoubleClick calls OnMouseDoubleClick (0x203 LeftButtonDoubleClick). Sending
        /// 0x201 + 0x203 back-to-back without an intervening Up corrupts Chromium's click_count so DOM
        /// dblclick never fires. Suppressing the redundant OnMouseDoubleClick lets Chromium receive
        /// clean Down->Up->Down->Up pairs and synthesize native click(detail=2) + dblclick everywhere.
        /// </summary>
        private sealed class PanelWebView2 : WebView2CompositionControl
        {
            protected override void OnMouseDoubleClick(System.Windows.Input.MouseButtonEventArgs e)
            {
                Log.Write("ui: web-dblclick suppressed-dup btn="
                          + (e == null ? "?" : e.ChangedButton.ToString())
                          + " count=" + (e == null ? 0 : e.ClickCount));
            }
        }

        public MainWindow(Engine engine, Options options)
        {
            _engine = engine;
            _options = options;

            // AI 接口 / 模型 / 密钥（M16）：读 data\llm.json；第一次启动时顺手把老 ini 里的
            // llm_base / llm_model / llm_key 迁进来（key 进 DPAPI 库，ini 里那份删掉）。
            _llm = LlmConfig.Load(_engine.Config);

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
            _windowTransparent = _engine.Config.GetBool("window_transparent", true);
            _windowAcrylicMode = _windowTransparent
                ? ParseWindowAcrylicMode(_engine.Config.Get("window_acrylic", "1"))
                : "off";
            _useLayered = ResolveWindowLayered(
                _engine.Config.Get("window_layered", "auto"), _windowTransparent, _windowAcrylicMode);
            _windowRound = _engine.Config.GetBool("window_round", true);
            _windowInset = _engine.Config.GetBool("window_inset", true);
            _windowRgnMode = ParseWindowRgnMode(_engine.Config.Get("window_rgn", "auto"));

            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.CanResize;
            if (_windowTransparent)
            {
                if (_useLayered) AllowsTransparency = true;
                Background = System.Windows.Media.Brushes.Transparent;
            }
            else
            {
                Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(13, 16, 20));
            }
            try { Icon = Imaging.CreateBitmapSourceFromHIcon(Icons.App.Handle, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions()); }
            catch (Exception) { }

            System.Windows.Shell.WindowChrome chrome = new System.Windows.Shell.WindowChrome();
            chrome.CaptionHeight = 0;
            chrome.ResizeBorderThickness = new Thickness(_windowTransparent || _windowInset ? 8 : Grip);
            chrome.GlassFrameThickness = (_windowTransparent && !_useLayered) ? new Thickness(-1) : new Thickness(0);
            chrome.UseAeroCaptionButtons = false;
            System.Windows.Shell.WindowChrome.SetWindowChrome(this, chrome);

            // 动画库要在建任何页面之前读好：Engine.Start() 之后立刻就会注入渲染器。
            if (options.NoLyricLibrary)
            {
                Log.Write("library: off (--no-lyric-library)");
            }
            else
            {
                string layer = string.IsNullOrEmpty(options.LyricLayer)
                    ? _engine.Config.Get("lyric_layer", "") : options.LyricLayer;
                _library = new LyricLibrary(CoreSidecar.LyricFolder, _engine.Config);
                _library.Load(layer);
                // M23：分析就绪是异步的（换歌那一刻往往还没算完）。就绪事件回来再挑一次默认档。
                _engine.Audio.AnalysisReady += OnAudioReadyForAutoStyle;
                // M20：预览缩略图。ini lyric_thumbs=0 整套关掉（回滚开关），列表退回文件名首字。
                if (_engine.Config.GetBool("lyric_thumbs", true))
                {
                    _preview = new LayerPreview(_library);
                    _preview.Ready += OnLyricThumbReady;
                }
                else Log.Write("thumb: off (lyric_thumbs=0)");
            }

            if (_windowTransparent)
            {
                // M30 proved standard windowed WebView2 (child HWND) ignores AllowsTransparency;
                // WebView2CompositionControl composites into WPF visual tree with true per-pixel alpha.
                WebView2CompositionControl comp = new PanelWebView2();
                comp.DefaultBackgroundColor = Color.Transparent;
                _web = comp;
                _webElement = comp;
            }
            else
            {
                WebView2 host = new WebView2();
                host.DefaultBackgroundColor = Color.FromArgb(13, 16, 20);
                _web = host;
                _webElement = host;
            }

            // The WebView2 is a native child window covering the whole client area, so mouse
            // messages (including WM_NCHITTEST) go straight to it and the WindowChrome resize
            // borders never get a chance to answer: the window was impossible to resize. Leaving
            // a few pixels of WPF around it gives the edges something to hit.
            System.Windows.Controls.Border frame = new System.Windows.Controls.Border();
            _frame = frame;
            if (!_windowTransparent)
            {
                frame.Background = Background;
            }
            else if (_useLayered)
            {
                frame.Background = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromArgb(1, 13, 16, 20));
            }
            else
            {
                frame.Background = System.Windows.Media.Brushes.Transparent;
            }
            if (_windowTransparent && _useLayered)
            {
                frame.BorderThickness = new Thickness(1);
                frame.BorderBrush = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromArgb(56, 255, 255, 255));
                frame.CornerRadius = _windowRound ? new CornerRadius(WindowCornerDip) : new CornerRadius(0);
            }
            else
            {
                frame.BorderThickness = new Thickness(0);
                frame.CornerRadius = new CornerRadius(0);
            }
            // Transparent WebView2CompositionControl has no child HWND, so ResizeBorderThickness
            // handles edge resizing without exposing a dark 8px ring around the web layer.
            frame.Padding = new Thickness(_windowTransparent ? 0 : Grip);
            frame.SnapsToDevicePixels = true;
            frame.SizeChanged += delegate { ApplyWindowShape("frame-size"); };
            frame.Child = _webElement;
            Content = frame;

            AllowDrop = true;
            frame.AllowDrop = true;
            _webElement.AllowDrop = true;
            PreviewDragEnter += OnWindowDragEnter;
            PreviewDragOver += OnWindowDragOver;
            PreviewDragLeave += OnWindowDragLeave;
            PreviewDrop += OnWindowDrop;

            Loaded += delegate
            {
                if (_engine.Config.GetBool("window_maximized", false)) WindowState = WindowState.Maximized;
                InitializeWebView();
                // M20：启动扫一遍库（后台排队拍图，不挡面板也不挡音乐）。
                if (_preview != null) _preview.Ensure();
            };
            Closing += OnClosing;
            Closed += delegate
            {
                _panelSuspendGen++;
                if (_panelSuspendTimer != null) _panelSuspendTimer.Stop();
                if (_musicTimer != null) _musicTimer.Stop();
                if (_preview != null) _preview.Dispose();
                if (_hotkeys != null) _hotkeys.Dispose();
                if (_sessionSwitchHandler != null)
                {
                    Microsoft.Win32.SystemEvents.SessionSwitch -= _sessionSwitchHandler;
                    _sessionSwitchHandler = null;
                }
                if (_ciceroHook != IntPtr.Zero)
                {
                    Native.UnhookWinEvent(_ciceroHook);
                    _ciceroHook = IntPtr.Zero;
                    _ciceroHookProc = null;
                }
            };
            // M30: the topmost lyric layer hides while the panel is in the foreground.
            Activated += delegate { _engine.SetPanelActive(true); HideGhostCiceroFrames("activated"); };
            Deactivated += delegate { _engine.SetPanelActive(false); };
            IsVisibleChanged += delegate
            {
                SyncPanelActivity();
                if (IsVisible)
                {
                    ApplyWindowBackdrop("visible");
                    HideGhostCiceroFrames("visible");
                }
            };
            LocationChanged += delegate { HideGhostCiceroFrames("moved"); };
            if (_windowTransparent)
            {
                _sessionSwitchHandler = delegate(object s, Microsoft.Win32.SessionSwitchEventArgs e)
                {
                    if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionUnlock)
                    {
                        Dispatcher.BeginInvoke(new Action(delegate { ApplyWindowBackdrop("unlock"); }));
                    }
                };
                Microsoft.Win32.SystemEvents.SessionSwitch += _sessionSwitchHandler;
            }
            SizeChanged += delegate
            {
                ScheduleSaveBounds();
                ApplyWindowShape("size");
            };
            StateChanged += delegate
            {
                ScheduleSaveBounds();
                SyncPanelActivity();
                if (WindowState != WindowState.Minimized)
                {
                    ApplyWindowBackdrop("state");
                    HideGhostCiceroFrames("state");
                }
                ApplyWindowShape("state");
                if (WindowState != WindowState.Minimized)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (WindowState != WindowState.Minimized) ApplyWindowShape("state-post");
                    }));
                }
            };

            _engine.Changed += OnEngineChanged;
            _engine.StatusChanged += OnStatusChanged;
            _engine.ThumbReady += OnThumbReady;
            _engine.LyricDocChanged += OnEngineLyricDocChanged;

            // A finished track advances the queue even when nobody is looking at the panel.
            _engine.Music.Ended += delegate { AdvanceQueue(1, true); };

            // What the panel already knows before the user clicks anything: a track started from
            // the command line (--music / --music-lx) is a one-item queue.
            SeedQueueFromOptions();
        }

        private void SeedQueueFromOptions()
        {
            Dictionary<string, object> track = null;
            if (!string.IsNullOrEmpty(_options.MusicLx))
                track = Track(_options.LxSource, _options.LxId, null, null, null, 0);
            else if (!string.IsNullOrEmpty(_options.Music))
                track = Track("file", _options.Music, Path.GetFileNameWithoutExtension(_options.Music), null, null, 0);

            if (track == null) return;
            _queue = new List<Dictionary<string, object>> { track };
            _queueIndex = 0;
            _now = track;
            _lyricQs = null;            // 换歌 = 换源选择作废
            // M29 修复：命令行启动的歌也是「换歌」——绑定动画必须在启动时就挑好（M17 语义）。
            // 以前只有面板播放（PlayTrack）走 SyncLyricLibrary，--music-lx/--music 自动播放时
            // 库里明明有这首歌的绑定档却永远不应用，桌面一直停在内置渲染器（第五步截图失真根因）。
            // 构造期调用是安全的：表面还没建（ApplyAll 空转），ini 先记下正确的那份，
            // Engine.Start() 建页面时 BuildSource 读到的就是它；--lyric-layer 钉住时照旧不抢。
            SyncLyricLibrary(track);
        }

        private void OnClosing(object sender, System.ComponentModel.CancelEventArgs e)
        {
            if (_reallyClosing) return;
            // Closing the panel keeps the wallpaper alive in the tray - same as WE.
            e.Cancel = true;
            SaveBounds();
            Hide();
            _engine.SetPanelActive(false);
            SyncPanelActivity();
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
            CancelAudioDownload();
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
            _panelSuspendGen++;
            if (_panelSuspendTimer != null && _panelSuspendTimer.IsEnabled) _panelSuspendTimer.Stop();
            ResumePanelWebView();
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
            SyncPanelActivity();
        }

        private bool PanelAutomationActive()
        {
            return !string.IsNullOrEmpty(_options.EvalFile)
                || !string.IsNullOrEmpty(_options.UiShot)
                || !string.IsNullOrEmpty(_options.Shot);
        }

        private void SyncPanelActivity()
        {
            if (_reallyClosing) return;
            bool hidden = !IsVisible || WindowState == WindowState.Minimized;
            bool wantDormant = hidden && !PanelAutomationActive() && _engine.Config.GetBool("panel_suspend", true);

            if (wantDormant)
            {
                if (!_panelDormant)
                {
                    _panelDormant = true;
                    _suppressedPushes = 0;
                    if (_musicTimer != null && _musicTimer.IsEnabled) _musicTimer.Stop();
                    Log.Write("ui: panel dormant (musicTick & pushes paused)");
                }
                if (_uiReady && !_panelWebSuspended && _engine.WebViewSuspend)
                {
                    if (_panelSuspendTimer == null)
                    {
                        _panelSuspendTimer = new System.Windows.Threading.DispatcherTimer(
                            System.Windows.Threading.DispatcherPriority.Background, Dispatcher);
                        _panelSuspendTimer.Interval = TimeSpan.FromSeconds(2);
                        _panelSuspendTimer.Tick += delegate
                        {
                            _panelSuspendTimer.Stop();
                            SuspendPanelWebViewAsync(++_panelSuspendGen);
                        };
                    }
                    if (!_panelSuspendTimer.IsEnabled) _panelSuspendTimer.Start();
                }
                return;
            }

            _panelSuspendGen++;
            if (_panelSuspendTimer != null && _panelSuspendTimer.IsEnabled) _panelSuspendTimer.Stop();
            ResumePanelWebView();

            if (_panelDormant)
            {
                _panelDormant = false;
                Log.Write("ui: panel active (suppressed=" + _suppressedPushes + ")");
                _suppressedPushes = 0;
                if (_uiReady)
                {
                    if (_musicTimer == null) StartMusicTimer();
                    else if (!_musicTimer.IsEnabled) _musicTimer.Start();

                    if (_dirtyState)
                    {
                        _dirtyState = false;
                        _dirtyStatus = false;
                        _dirtyMusic = false;
                        SendState();
                    }
                    else
                    {
                        if (_dirtyStatus) { _dirtyStatus = false; SendStatus(); }
                        if (_dirtyMusic) { _dirtyMusic = false; SendMusicState(); }
                    }
                    if (_dirtyLyric)
                    {
                        _dirtyLyric = false;
                        SendLyricDoc();
                    }
                    SendMusicTick();
                }
            }
        }

        private static string ParseWindowAcrylicMode(string raw)
        {
            string s = (raw ?? "1").Trim().ToLowerInvariant();
            if (s == "0" || s == "false" || s == "no" || s == "off") return "off";
            if (s == "blur") return "blur";
            if (s == "dwm") return "dwm";
            return "acrylic";
        }

        private static bool ResolveWindowLayered(string raw, bool transparent, string acrylicMode)
        {
            if (!transparent) return false;
            string s = (raw ?? "auto").Trim().ToLowerInvariant();
            if (s == "1" || s == "true" || s == "yes") return true;
            if (s == "0" || s == "false" || s == "no") return false;
            return acrylicMode == "off";
        }

        private static string ParseWindowRgnMode(string raw)
        {
            string s = (raw ?? "auto").Trim().ToLowerInvariant();
            if (s == "1" || s == "true" || s == "yes" || s == "on") return "on";
            if (s == "0" || s == "false" || s == "no" || s == "off") return "off";
            return "auto";
        }

        private static AccentPolicy BuildWindowAccentPolicy(string mode)
        {
            AccentPolicy policy = new AccentPolicy();
            if (mode == "off" || mode == "dwm")
            {
                policy.AccentState = AccentState.ACCENT_DISABLED;
                policy.AccentFlags = 0;
                policy.GradientColor = 0u;
                return policy;
            }
            policy.AccentFlags = 2;
            if (mode == "blur")
            {
                policy.AccentState = AccentState.ACCENT_ENABLE_BLURBEHIND;
                policy.GradientColor = 0x5214100Du;
            }
            else
            {
                policy.AccentState = AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND;
                policy.GradientColor = 0x6614100Du;
            }
            return policy;
        }

        private void ApplyWindowBackdrop(string reason)
        {
            if (!_windowTransparent)
            {
                if (_lastBackdropLog != "opaque")
                {
                    _lastBackdropLog = "opaque";
                    Log.Write("ui: window transparent=0 layered=0 acrylic=off (" + reason + ")");
                }
                return;
            }
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;

            if (!_useLayered && !_dwmFrameExtended)
                _dwmFrameExtended = Native.TryExtendFrameIntoClientArea(hwnd);
            if (!_useLayered)
                Native.TrySetCaptionColor(hwnd, 0x0014100D);

            bool wcaOk;
            bool sbtOk;
            if (_windowAcrylicMode == "dwm")
            {
                wcaOk = Native.TrySetWindowCompositionAttribute(hwnd, BuildWindowAccentPolicy("off"));
                sbtOk = Native.TrySetSystemBackdropType(hwnd, Native.DWMSBT_TRANSIENTWINDOW);
            }
            else
            {
                sbtOk = Native.TrySetSystemBackdropType(hwnd, Native.DWMSBT_NONE);
                wcaOk = Native.TrySetWindowCompositionAttribute(hwnd, BuildWindowAccentPolicy(_windowAcrylicMode));
            }

            string key = _windowAcrylicMode + "|" + (_useLayered ? "1" : "0") + "|"
                + (_dwmFrameExtended ? "1" : "0") + "|" + (wcaOk ? "1" : "0") + "|" + (sbtOk ? "1" : "0");
            if (reason == "init" || key != _lastBackdropLog)
            {
                _lastBackdropLog = key;
                Log.Write("ui: window transparent=1 layered=" + (_useLayered ? "1" : "0")
                          + " acrylic=" + _windowAcrylicMode
                          + " dwmExt=" + (_useLayered ? "skip" : (_dwmFrameExtended ? "ok" : "fail"))
                          + " wca=" + (wcaOk ? "ok" : "failed")
                          + " sbt=" + (_windowAcrylicMode == "dwm" ? (sbtOk ? "ok" : "fail") : "none")
                          + " (" + reason + ")");
            }
        }

        private void ApplyWindowShape(string reason)
        {
            bool max = WindowState == WindowState.Maximized;
            bool wantRound = _windowRound && !max;
            bool wantInset = _windowInset && !max;
            int pad = _windowTransparent ? 0 : (max ? 0 : Grip);
            // On Win11, SetWindowRgn on a non-layered DwmExtendFrameIntoClientArea(-1) window forces DWM
            // out of Acrylic blur into a solid Accent-Color frame. Default to native DWMWCP_ROUND when
            // non-layered, and keep SetWindowRgn for layered mode (or explicit window_rgn=1).
            bool useRgn = wantRound && (_windowRgnMode == "on" || (_windowRgnMode == "auto" && _useLayered));
            double cornerDip = !wantRound ? 0.0 : (useRgn ? WindowCornerDip : 8.0);

            if (_frame != null)
            {
                _frame.Padding = new Thickness(pad);
                if (wantRound && useRgn)
                {
                    _frame.CornerRadius = new CornerRadius(WindowCornerDip);
                    _frame.BorderThickness = _windowTransparent ? new Thickness(1) : new Thickness(0);
                    double w = _frame.ActualWidth > 0 ? _frame.ActualWidth : ActualWidth;
                    double h = _frame.ActualHeight > 0 ? _frame.ActualHeight : ActualHeight;
                    if (w > 0 && h > 0)
                        _frame.Clip = new System.Windows.Media.RectangleGeometry(
                            new Rect(0, 0, w, h), WindowCornerDip, WindowCornerDip);
                    else
                        _frame.Clip = null;
                }
                else
                {
                    // Non-layered Win11 DWMWCP_ROUND (or unrounded/maximized): let DWM clip the outer
                    // edge cleanly without drawing an extra inner white WPF corner curve or RectangleGeometry.
                    _frame.CornerRadius = new CornerRadius(0);
                    _frame.BorderThickness = new Thickness(0);
                    _frame.Clip = null;
                }
            }

            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;

            HwndSource src = PresentationSource.FromVisual(this) as HwndSource;
            double dpi = src != null && src.CompositionTarget != null && src.CompositionTarget.TransformToDevice.M11 > 0
                ? src.CompositionTarget.TransformToDevice.M11 : 1.0;

            bool dwmOk;
            int radPx;
            bool rgnOk;
            if (useRgn)
            {
                // Avoid fighting Win11 native 8px DWM corner against custom WindowCornerDip SetWindowRgn.
                dwmOk = Native.TrySetWindowCornerPreference(hwnd, Native.DWMWCP_DONOTROUND);
                radPx = Math.Max(8, (int)Math.Round(WindowCornerDip * dpi));
                rgnOk = Native.TrySetRoundedRegion(hwnd, radPx);
            }
            else if (wantRound)
            {
                radPx = 0;
                rgnOk = Native.TrySetRoundedRegion(hwnd, 0);
                dwmOk = Native.TrySetWindowCornerPreference(hwnd, Native.DWMWCP_ROUND);
            }
            else
            {
                radPx = 0;
                rgnOk = Native.TrySetRoundedRegion(hwnd, 0);
                dwmOk = Native.TrySetWindowCornerPreference(hwnd, Native.DWMWCP_DONOTROUND);
            }

            string key = (wantRound ? "1" : "0") + "|" + (wantInset ? "1" : "0") + "|" + pad + "|"
                + cornerDip + "|" + (useRgn ? "1" : "0") + "|" + radPx + "|" + (dwmOk ? "1" : "0") + "|" + (rgnOk ? "1" : "0");
            if (reason == "init" || key != _lastShapeLog)
            {
                _lastShapeLog = key;
                Log.Write("ui: window shape round=" + (wantRound ? "1" : "0")
                          + " inset=" + (wantInset ? "1" : "0")
                          + " pad=" + pad
                          + " cornerDip=" + cornerDip
                          + " useRgn=" + (useRgn ? "1" : "0")
                          + " radPx=" + radPx
                          + " dwm=" + (dwmOk ? "ok" : "skip")
                          + " rgn=" + (rgnOk ? "ok" : "fail")
                          + " (" + reason + ")");
            }
        }

        private static bool RectOverlaps(RECT a, int left, int top, int right, int bottom)
        {
            return a.Left < right && a.Right > left && a.Top < bottom && a.Bottom > top;
        }

        private void LogCornerOverlap(string reason)
        {
            try
            {
                IntPtr self = new WindowInteropHelper(this).Handle;
                if (self == IntPtr.Zero) return;
                RECT winRect;
                if (!Native.GetWindowRect(self, out winRect)) return;

                uint webPid = 0;
                try
                {
                    if (_web != null && _web.CoreWebView2 != null)
                        webPid = _web.CoreWebView2.BrowserProcessId;
                }
                catch (Exception) { }

                int logged = 0;
                Native.EnumWindows(delegate(IntPtr h, IntPtr lParam)
                {
                    if (h == self || !Native.IsWindowVisible(h)) return true;
                    RECT r;
                    if (!Native.GetWindowRect(h, out r) || r.Width <= 0 || r.Height <= 0) return true;

                    uint pid = 0;
                    Native.GetWindowThreadProcessId(h, out pid);
                    string cls = Native.ClassOf(h);
                    bool hitScreenCorner = RectOverlaps(r, 0, 0, 260, 260);
                    bool hitWinCorner = RectOverlaps(r, winRect.Left - 20, winRect.Top - 20, winRect.Left + 240, winRect.Top + 240);
                    bool isWebHost = webPid != 0 && pid == webPid && cls.StartsWith("Chrome_WidgetWin", StringComparison.Ordinal);
                    if (!hitScreenCorner && !hitWinCorner && !isWebHost) return true;

                    System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
                    Native.GetWindowTextW(h, sb, sb.Capacity);
                    int style = Native.GetWindowLong(h, Native.GWL_STYLE);
                    int ex = Native.GetWindowLong(h, Native.GWL_EXSTYLE);
                    Log.Write("ui: corner-diag (" + reason + ") hwnd=0x" + h.ToString("X")
                              + " pid=" + pid + " webPid=" + webPid
                              + " cls=" + cls + " title=\"" + sb.ToString() + "\""
                              + " rect=" + r.Left + "," + r.Top + "," + r.Right + "," + r.Bottom
                              + " (" + r.Width + "x" + r.Height + ")"
                              + " style=0x" + style.ToString("X8", CultureInfo.InvariantCulture)
                              + " ex=0x" + ex.ToString("X8", CultureInfo.InvariantCulture));
                    logged++;
                    return logged < 8;
                }, IntPtr.Zero);

                if (logged == 0)
                {
                    Log.Write("ui: corner-diag (" + reason + ") none (win="
                              + winRect.Left + "," + winRect.Top + " webPid=" + webPid + ")");
                }
            }
            catch (Exception ex)
            {
                Log.Write("ui: corner-diag (" + reason + ") failed: " + ex.Message);
            }
        }

        private void InstallCiceroGuard()
        {
            if (_ciceroHook != IntPtr.Zero) return;
            try
            {
                uint selfPid = Native.GetCurrentProcessId();
                _ciceroHookProc = delegate(IntPtr hHook, uint eventType, IntPtr hwnd,
                    int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
                {
                    if (idObject == Native.OBJID_WINDOW && hwnd != IntPtr.Zero)
                        TrySuppressGhostCicero(hwnd, "show-hook");
                };
                _ciceroHook = Native.SetWinEventHook(
                    Native.EVENT_OBJECT_SHOW, Native.EVENT_OBJECT_SHOW,
                    IntPtr.Zero, _ciceroHookProc, selfPid, 0, Native.WINEVENT_OUTOFCONTEXT);
                Log.Write("ui: cicero-guard installed (pid=" + selfPid
                          + " hook=0x" + _ciceroHook.ToString("X") + ")");
            }
            catch (Exception ex)
            {
                Log.Write("ui: cicero-guard failed: " + ex.Message);
            }
        }

        private void HideGhostCiceroFrames(string reason)
        {
            try
            {
                uint selfPid = Native.GetCurrentProcessId();
                Native.EnumWindows(delegate(IntPtr h, IntPtr lParam)
                {
                    uint pid = 0;
                    Native.GetWindowThreadProcessId(h, out pid);
                    if (pid == selfPid) TrySuppressGhostCicero(h, reason);
                    return true;
                }, IntPtr.Zero);
            }
            catch (Exception) { }
        }

        private void TrySuppressGhostCicero(IntPtr h, string reason)
        {
            try
            {
                IntPtr self = new WindowInteropHelper(this).Handle;
                if (h == IntPtr.Zero || h == self || !Native.IsWindow(h) || !Native.IsWindowVisible(h)) return;
                uint pid = 0;
                Native.GetWindowThreadProcessId(h, out pid);
                if (pid != Native.GetCurrentProcessId()) return;
                if (Native.ClassOf(h) != "CiceroUIWndFrame") return;

                int style = Native.GetWindowLong(h, Native.GWL_STYLE);
                int ex = Native.GetWindowLong(h, Native.GWL_EXSTYLE);
                if ((style & Native.WS_DISABLED) == 0 || (ex & Native.WS_EX_LAYERED) == 0) return;

                RECT r;
                Native.GetWindowRect(h, out r);
                Native.ShowWindow(h, Native.SW_HIDE);
                Native.PostMessage(h, Native.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                Log.Write("ui: cicero-ghost suppressed hwnd=0x" + h.ToString("X")
                          + " rect=" + r.Left + "," + r.Top + " (" + r.Width + "x" + r.Height + ")"
                          + " style=0x" + style.ToString("X8", CultureInfo.InvariantCulture)
                          + " ex=0x" + ex.ToString("X8", CultureInfo.InvariantCulture)
                          + " (" + reason + ")");
            }
            catch (Exception) { }
        }

        private void SetPanelWebVisible(bool visible)
        {
            WebView2 host = _web as WebView2;
            if (host != null)
            {
                WebViewSuspendHelper.SetVisible(host, visible);
                return;
            }
            if (_webElement != null)
                _webElement.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
            if (_web == null) return;
            try
            {
                FieldInfo baseField = typeof(WebView2CompositionControl).GetField("m_webview2Base",
                    BindingFlags.Instance | BindingFlags.NonPublic)
                    ?? _web.GetType().GetField("m_webview2Base",
                    BindingFlags.Instance | BindingFlags.NonPublic);
                object webBase = baseField == null ? null : baseField.GetValue(_web);
                if (webBase == null) return;
                PropertyInfo ctrlProp = webBase.GetType().GetProperty("CoreWebView2Controller",
                    BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);
                CoreWebView2Controller ctrl = ctrlProp == null
                    ? null : ctrlProp.GetValue(webBase, null) as CoreWebView2Controller;
                if (ctrl != null && ctrl.IsVisible != visible) ctrl.IsVisible = visible;
            }
            catch (Exception) { }
        }

        private async void SuspendPanelWebViewAsync(int gen)
        {
            if (!_panelDormant || _reallyClosing || !_uiReady || !_engine.WebViewSuspend) return;
            CoreWebView2 core = _web == null ? null : _web.CoreWebView2;
            if (core == null) return;
            try
            {
                SetPanelWebVisible(false);
                try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; }
                catch (Exception) { }

                bool ok = await core.TrySuspendAsync();
                if (!ok && _panelDormant && !_reallyClosing && _engine.WebViewSuspend && gen == _panelSuspendGen)
                {
                    await Task.Delay(150);
                    if (!_panelDormant || _reallyClosing || !_engine.WebViewSuspend || gen != _panelSuspendGen) return;
                    SetPanelWebVisible(false);
                    ok = await core.TrySuspendAsync();
                }
                if (!_panelDormant || _reallyClosing || !_engine.WebViewSuspend || gen != _panelSuspendGen)
                {
                    SetPanelWebVisible(true);
                    if (ok)
                    {
                        try { core.Resume(); } catch (Exception) { }
                        try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; } catch (Exception) { }
                    }
                    return;
                }
                _panelWebSuspended = ok;
                Log.Write("ui: panel suspended (trySuspend=" + ok + ")");
            }
            catch (Exception ex)
            {
                SetPanelWebVisible(true);
                Log.Write("ui: panel suspend failed: " + ex.Message);
            }
        }

        private void ResumePanelWebView()
        {
            if (_web == null) return;
            CoreWebView2 core = _web.CoreWebView2;
            bool wasSuspended = _panelWebSuspended || (core != null && core.IsSuspended);
            _panelWebSuspended = false;
            if (core != null && wasSuspended)
            {
                try { core.Resume(); }
                catch (Exception ex) { Log.Write("ui: panel resume failed: " + ex.Message); }
                try { core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; }
                catch (Exception) { }
                Log.Write("ui: panel resumed");
            }
            SetPanelWebVisible(true);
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
                HideGhostCiceroFrames("web-ready");
                LogCornerOverlap("web-ready");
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

            folder = CoreSidecar.TempFolder;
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
            string text = null;
            try { text = e.TryGetWebMessageAsString(); }
            catch (Exception) { }
            if (string.IsNullOrEmpty(text))
            {
                try { text = e.WebMessageAsJson; }
                catch (Exception) { return; }
            }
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
                if (cmd == "dropImport")
                {
                    List<string> droppedPaths = new List<string>();
                    try
                    {
                        if (e.AdditionalObjects != null)
                        {
                            foreach (object obj in e.AdditionalObjects)
                            {
                                CoreWebView2File file = obj as CoreWebView2File;
                                if (file != null && !string.IsNullOrEmpty(file.Path))
                                    droppedPaths.Add(file.Path);
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Log.Write("library: drop AdditionalObjects read failed: " + ex.Message);
                    }
                    HandleDropImport(message, droppedPaths);
                    return;
                }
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
                    SendMusicState();
                    SendLyricDoc();
                    StartMusicTimer();
                    _engine.EnsureThumbnails();
                    NotifySceneFallback();
                    LogPanelGeometry();
                    PushLyricThumbs();   // M20：已拍好的缩略图补推给刚就绪的面板
                    SyncPanelActivity();
                    break;

                case "log":
                    Log.Write("ui: " + Str(message, "text"));
                    break;

                case "apply":
                    _engine.Apply(Str(message, "id"), true);
                    break;

                case "probe":
                {
                    // The panel asked what this video actually is (M28). One ffprobe run per file,
                    // cached in the kernel; the answer also fills the size fields the scan left at 0.
                    WallpaperItem target = _engine.Find(Str(message, "id"));
                    if (target == null || target.Kind != WallpaperKind.Video) break;
                    MediaFacts facts = MediaProbe.Get(target.MediaPath, _engine.Config);
                    if (facts != null && facts.Known)
                    {
                        target.Width = facts.Width;
                        target.Height = facts.Height;
                    }
                    Dictionary<string, object> reply = new Dictionary<string, object>();
                    reply["type"] = "probe";
                    reply["id"] = target.Id;
                    reply["w"] = target.Width;
                    reply["h"] = target.Height;
                    reply["known"] = facts != null && facts.Known;
                    reply["codec"] = facts == null ? null : facts.Codec;
                    reply["codecLabel"] = facts == null ? null : facts.Short;
                    reply["durationMs"] = facts == null ? 0 : (int)facts.DurationMs;
                    reply["audio"] = facts == null ? null : facts.AudioCodec;
                    reply["container"] = facts == null ? null : facts.Container;
                    reply["damage"] = facts == null ? null : facts.Damage;
                    Send(reply);
                    break;
                }

                case "setProperty":
                {
                    string key = Str(message, "key");
                    object value;
                    if (!message.TryGetValue("value", out value)) value = null;
                    if (_engine.SetProperty(key, value)) SendPropertyState(key);
                    else Toast("这个参数不收这个值：" + key, "warn");
                    break;
                }

                case "setWallpaperPlayback":
                    SetWallpaperPlaybackCommand(message);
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

                case "desktopIconsToggle":
                    ToggleDesktopIcons("panel");
                    break;

                case "iconSnapshotSave":
                {
                    IconSnapshot created;
                    string msg;
                    bool ok = _engine.DesktopIcons.SaveSnapshot(Str(message, "name"), out created, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    SendState();
                    break;
                }

                case "iconSnapshotRestore":
                {
                    int moved, total;
                    string msg;
                    bool ok = _engine.DesktopIcons.RestoreSnapshot(Str(message, "id"), out moved, out total, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    SendState();
                    break;
                }

                case "iconSnapshotDelete":
                {
                    string msg;
                    bool ok = _engine.DesktopIcons.DeleteSnapshot(Str(message, "id"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    SendState();
                    break;
                }

                case "setting":
                    Setting(Str(message, "key"), message);
                    break;

                case "autostartRepair":
                {
                    string autoErr;
                    if (Settings.SetAutostart(true, out autoErr))
                        Toast("开机自启路径已修复并指向当前程序", "info");
                    else
                        Toast("修复开机自启失败：" + (autoErr ?? "注册表写入被拒绝"), "warn");
                    SendState();
                    break;
                }

                case "playlist":
                    Playlist(message);
                    break;

                case "music":
                    MusicCommand(message);
                    break;

                case "addFolder":
                    AddFolder();
                    break;

                case "lx":
                    LxCommand(message);
                    break;

                // 歌词换源：value 为空=按默认，"off"=只平台，"auto"=要求走汽水，其它=汽水 id/链接。
                case "lyricSource": {
                    _lyricQs = (Str(message, "value") ?? "").Trim();
                    if (_lyricQs.Length == 0) _lyricQs = null;
                    string src = Str(_now, "source"), tid = Str(_now, "id");
                    Log.Write("lyric: source -> " + (_lyricQs ?? "default"));
                    SendState();               // 芯片的高亮要跟着变，否则点了像没反应
                    if (!string.IsNullOrEmpty(src) && !string.IsNullOrEmpty(tid)) ResolveLyrics(src, tid);
                    break;
                }

                // 默认歌词源：auto = 平台优先（有网易云逐字就用）；lrc = 只平台；qs = 总是试汽水。
                case "lyricSourceDefault": {
                    string mode = (Str(message, "value") ?? "auto").Trim().ToLowerInvariant();
                    if (mode != "lrc" && mode != "qs") mode = "auto";
                    _engine.Config.Set("lyric_source", mode);
                    _engine.Config.Save();
                    _lyricQs = null;               // 单曲选择让位给新的默认值
                    Log.Write("lyric: default source -> " + mode);
                    SendState();
                    ResolveLyricsForCurrent();
                    break;
                }

                // 手动指定用哪个平台放这首歌（同名同歌手才切）。
                case "playSource":
                    ManualSwitchSource((Str(message, "value") ?? "").Trim());
                    break;

                case "lyricPick":
                    PickLyricLayer(Str(message, "path"));
                    break;

                case "lyricTemplate":
                    NewLyricLayerFromTemplate();
                    break;

                case "lyricExport":
                    ExportCurrentLyric(Str(message, "format"));
                    break;

                case "lyricManualImport":
                    ImportManualLyric(Str(message, "path"));
                    break;

                case "lyricManualReset":
                    ResetManualLyric();
                    break;

                case "musicDownload":
                    StartAudioDownload(message);
                    break;

                case "musicDownloadCancel":
                    CancelAudioDownload();
                    break;

                // 动画库视图（M18）：绑定 / 解绑 / 设默认 / 改名 / 移除 / 导入 / 整理 / 打开文件夹。
                case "libraryBind":
                    BindLibraryEntry(Str(message, "id"), Str(message, "trackKey"));
                    break;

                case "libraryUnbind":
                    UnbindLibraryEntry(Str(message, "id"), Str(message, "trackKey"));
                    break;

                case "libraryDefault":
                    SetLibraryDefault(Str(message, "id"));
                    break;

                case "libraryRename":
                    RenameLibraryEntry(Str(message, "id"), Str(message, "name"));
                    break;

                case "libraryRemove":
                    RemoveLibraryEntry(Str(message, "id"));
                    break;

                case "libraryImport":
                    ImportLibraryEntry(Str(message, "path"));
                    break;

                case "libraryRebuild":
                    RebuildLibrary();
                    break;

                case "libraryOpenFolder":
                    Native.OpenPath(LyricFolder());
                    break;

                case "libraryRegenerate":
                    // 和「生成并应用」一样：按下去这一刻格子里的接口/模型/密钥就是想要的（M19）。
                    if (message.ContainsKey("provider") || message.ContainsKey("base")
                        || message.ContainsKey("model") || message.ContainsKey("key")
                        || message.ContainsKey("hint"))
                        SaveLlmConfig(message, false);
                    RegenerateForEntry(Str(message, "id"));
                    break;

                // M29 C1 · 画像三件事里的两件：手改（只改元数据，不重写动画）与重新分析（重跑 Pass 1）。
                case "libraryMoodSet":
                    SetLibraryMood(Str(message, "id"),
                        message.ContainsKey("mood") ? message["mood"] as Dictionary<string, object> : null);
                    break;

                case "libraryMoodReanalyse":
                    ReanalyseLibraryMood(Str(message, "id"));
                    break;

                case "llmConfig":
                    SaveLlmConfig(message, false);
                    break;

                case "lyricAi":
                    SaveLlmConfig(message, true);
                    break;

                case "lyricMoodTemplate":
                    GenerateMoodTemplateAnimation(Str(message, "songName"), Str(message, "songSinger"));
                    break;

                // 面板上每一格各自落盘（M16）：服务商 / 模型 / 接口 / 密钥 / 额外要求。
                case "llmProvider":
                case "llmModel":
                case "llmMoodModel":
                case "llmBase":
                case "llmKey":
                case "llmHint":
                    SaveLlmConfig(message, false);
                    break;

                case "llmKeyClear":
                    if (_llm.ClearKey(_llm.Active))
                    {
                        _llmNote = "密钥已清除（" + _llm.Describe() + "），下次生成前要重新填";
                        Log.Write("llm: key cleared for " + _llm.Active);
                        Toast(_llmNote, "info");
                    }
                    else
                    {
                        // m33：密钥库写失败时不许假装「已清除」——密钥其实还在盘上。
                        _llmNote = "密钥没删掉：密钥库写不进去（原因见日志），密钥还在";
                        Log.Write("llm: key clear failed for " + _llm.Active + " (vault write failed)");
                        Toast(_llmNote, "warn");
                    }
                    SendState();
                    break;

                case "llmModels":
                    if (message.ContainsKey("provider") || message.ContainsKey("base")
                        || message.ContainsKey("model") || message.ContainsKey("moodModel")
                        || message.ContainsKey("key"))
                        SaveLlmConfig(message, false);
                    RefreshLlmModels();
                    break;

                case "llmTest":
                    if (message.ContainsKey("provider") || message.ContainsKey("base")
                        || message.ContainsKey("model") || message.ContainsKey("moodModel")
                        || message.ContainsKey("key"))
                        SaveLlmConfig(message, false);
                    TestLlmConnection();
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
                    Log.Write("ui: panel hidden to tray; music and wallpaper keep running");
                    Toast("窗口已收进托盘，壁纸继续在桌面上运行。要完全退出请右键托盘图标。", "info");
                    SyncPanelActivity();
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
            ResumePanelWebView();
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
            ResumePanelWebView();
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
                    "css:getComputedStyle(document.querySelector('.titlebar')||document.body).height," +
                    "app:(function(){var a=document.getElementById('app');if(!a)return null;var r=a.getBoundingClientRect();return{t:Math.round(r.top),b:Math.round(r.bottom),h:Math.round(r.height)};})()," +
                    "mini:(function(){var m=document.getElementById('miniPlayer');if(!m)return null;var r=m.getBoundingClientRect();return{hidden:m.hidden,t:Math.round(r.top),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height),inView:r.height>=60&&r.bottom<=innerHeight+1&&r.top>=0};})()})");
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

                // M25: ini-only knobs (no settings-page UI, plan §8.2); the protocol exists for
                // diagnostics and for a runtime change without a restart.
                case "clockHz":
                    _engine.SetClockHz(Int(message, "value"));
                    break;

                case "musicTickMs":
                    SetMusicTickMs(Int(message, "value"));
                    break;

                case "pauseFullscreen":
                    _engine.SetPauseRules(Bool(message, "value"), _engine.PauseOnMaximized);
                    break;

                case "pauseMaximized":
                    _engine.SetPauseRules(_engine.PauseOnFullscreen, Bool(message, "value"));
                    break;

                case "pauseStopsMusic":
                {
                    bool stop = Bool(message, "value");
                    _engine.SetPauseStopsMusic(stop);
                    Toast(stop ? "暂停壁纸时会同步暂停音乐" : "暂停壁纸时不再影响音乐播放", "info");
                    break;
                }

                case "taskbarMode":
                    _engine.SetTaskbarMode(Str(message, "value"));
                    break;

                case "taskbarDynamic":
                    _engine.SetTaskbarDynamic(Bool(message, "value"));
                    break;

                case "taskbarMaxMode":
                    _engine.SetTaskbarMaxMode(Str(message, "value"));
                    break;

                case "taskbarTint":
                    _engine.SetTaskbarTint(Str(message, "value"));
                    break;

                case "desktopDblClick":
                    _engine.SetDesktopDblClick(Bool(message, "value"));
                    break;

                case "desktopIconsHotkey":
                {
                    string raw = (Str(message, "value") ?? "").Trim();
                    string normalized = (raw.Length == 0 || raw.Equals("off", StringComparison.OrdinalIgnoreCase))
                        ? "off" : raw;
                    if (normalized != "off")
                    {
                        uint mod, vk;
                        if (!Hotkeys.ParseCombo(normalized, out mod, out vk))
                        {
                            Toast("快捷键格式无效（示例 Ctrl+Alt+H，或留空/off 关闭）", "warn");
                            break;
                        }
                    }
                    _engine.Config.Set("desktop_icons_hotkey", normalized);
                    _engine.Config.Save();
                    bool ok = _hotkeys == null || _hotkeys.SetDesktopIconsHotkey(normalized);
                    if (!ok) Toast("全局快捷键注册失败（可能被其他程序占用）：" + normalized, "warn");
                    else Toast(normalized == "off" ? "已关闭桌面图标快捷键" : "桌面图标快捷键已设为 " + normalized, "info");
                    break;
                }

                case "iconLayoutAutoRestore":
                    _engine.SetIconLayoutAutoRestore(Bool(message, "value"));
                    break;

                case "autostart":
                {
                    bool want = Bool(message, "value");
                    string autoErr;
                    bool ok = Settings.SetAutostart(want, out autoErr);
                    if (ok)
                        Toast(want ? "已设为开机自启" : "已取消开机自启", "info");
                    else
                        Toast((want ? "设置开机自启失败：" : "取消开机自启失败：") + (autoErr ?? "注册表写入失败"), "warn");
                    break;
                }

                case "mediaKeys":
                    bool keys = Bool(message, "value");
                    _engine.Config.Set("media_keys", keys);
                    _engine.Config.Save();
                    if (_hotkeys != null) _hotkeys.SetEnabled(keys);
                    Toast(keys ? "媒体键现在由企鹅壁纸接" : "媒体键已还给系统和别的播放器", "info");
                    break;

                case "lyrics":
                    _engine.SetLyrics(Bool(message, "value"));
                    if (_engine.LyricsEnabled) ResolveLyricsForCurrent();
                    Toast(_engine.LyricsEnabled
                        ? "桌面歌词：开（正在放的歌会马上补上歌词）"
                        : "桌面歌词：关（壁纸页面不再注入歌词层）", "info");
                    break;

                case "lyricTopmost":
                    _engine.SetLyricTopmost(Bool(message, "value"));
                    NotifyLyricTopmost();
                    break;

                // M34: the visible "pause animations" button (WCAG 2.2.2). Writes ini ui_motion,
                // separate from audio_reactive (that one kills the whole audio reaction).
                case "uiMotion":
                    bool motion = Bool(message, "value");
                    _engine.SetUiMotion(motion);
                    Toast(motion
                        ? "动画已恢复（系统「减弱动态效果」开着时仍保持静止）"
                        : "动画已暂停（桌面歌词动效与面板动画；音乐播放不受影响）", "info");
                    break;

                // 歌词阴影：开关 + 强度（0–100）。改完重挂一次歌词层，立刻生效。
                case "lyricShadow": {
                    if (message.ContainsKey("on")) _engine.Config.Set("lyric_shadow", Bool(message, "on"));
                    if (message.ContainsKey("strength"))
                    {
                        int strength = Math.Max(0, Math.Min(100, (int)Num(message, "strength")));
                        _engine.Config.Set("lyric_shadow_strength", strength);
                    }
                    _engine.Config.Save();
                    _engine.SetLyricLayer(_engine.Config.Get("lyric_layer", null));
                    Log.Write("lyric: shadow on=" + _engine.Config.GetBool("lyric_shadow", true)
                              + " strength=" + _engine.Config.GetInt("lyric_shadow_strength", 70));
                    break;
                }

                case "lyricRenderer":
                    // "builtin" 之外的都要求先选文件，走 lyricPick。
                    if ((Str(message, "value") ?? "") == "builtin")
                    {
                        // 内置 = 没有默认动画：库里的 defaultId 一起清掉，不然下一首歌又会挑回它。
                        UseDefaultRenderer("", "builtin");
                        Toast("歌词渲染器：内置（默认动画已清掉）", "info");
                    }
                    break;

                case "llmCompactRef":
                    _engine.Config.Set("llm_compact_ref", Bool(message, "value"));
                    _engine.Config.Save();
                    break;

                case "lyricKeepVersions":
                    _engine.Config.Set("lyric_keep_versions", Bool(message, "value"));
                    _engine.Config.Save();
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

        // ---------------------------------------------------------------- music page

        /// <summary>
        /// Everything the music page sends. Search and play both go through the sidecar: the LX
        /// script turns the id into an address, and the platform search finds that id in the first
        /// place (LX scripts never do).
        /// </summary>
        private void MusicCommand(Dictionary<string, object> message)
        {
            string action = Str(message, "action") ?? "";
            MusicEngine music = _engine.Music;

            switch (action)
            {
                case "search":
                    SearchMusic(message);
                    return;

                case "play":
                    PlayFromPanel(message);
                    return;

                case "platforms":
                    LoadMusicPlatforms();
                    return;

                case "playlistUrl":
                    ResolvePlaylist(Str(message, "url"));
                    return;

                case "playlistImport":
                    ImportPlaylist(Str(message, "path"));
                    return;

                case "playlists":
                    LoadSavedPlaylists();
                    return;

                case "playlistOpen":
                    OpenSavedPlaylist(Str(message, "id"));
                    return;

                case "playlistRemove":
                    RemoveSavedPlaylist(Str(message, "id"));
                    return;

                case "playlistRename":
                    RenameSavedPlaylist(Str(message, "id"), Str(message, "name"));
                    return;

                case "favorites":
                    LoadFavorites();
                    return;

                case "charts":
                    LoadCharts();
                    return;

                case "chart":
                    PlayChart(Str(message, "source"), Str(message, "id"), Str(message, "name"));
                    return;

                case "favoriteToggle":
                    ToggleFavorite(message);
                    return;

                case "next":
                    AdvanceQueue(1, false);
                    return;

                case "prev":
                    AdvanceQueue(-1, false);
                    return;

                case "toggle":
                    ToggleMusic("panel");
                    return;

                case "seek":
                    double target = Num(message, "positionMs");
                    music.Seek(target);
                    Log.Write("music: panel seek " + ((int)Math.Round(target)) + "ms");
                    SendMusicState();
                    return;

                case "volume":
                    int volume = Math.Max(0, Math.Min(100, Int(message, "value")));
                    music.SetVolume(volume);
                    _engine.Config.Set("music_volume", volume);
                    _engine.Config.Save();
                    SendMusicState();
                    return;

                case "openLocal":
                    OpenLocalAudioFile(Str(message, "path"));
                    return;

                default:
                    Log.Write("ui: unknown music action '" + action + "'");
                    return;
            }
        }

        private void SearchMusic(Dictionary<string, object> message)
        {
            string query = Str(message, "query") ?? "";
            string source = Str(message, "source") ?? "wy";
            int limit = Int(message, "limit");
            if (limit <= 0) limit = 20;

            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Log.Write("music: search needs the sidecar (node); it is off");
                SendSearchResult(query, null, "边车没在跑：搜索要用 node");
                return;
            }

            Log.Write("music: search \"" + query + "\" via " + source);
            core.Search(source, query, limit,
                delegate(List<Dictionary<string, object>> tracks, string error)
                {
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        Log.Write("music: search \"" + query + "\" -> "
                                  + (tracks == null ? "failed: " + error : tracks.Count + " track(s)"));
                        SendSearchResult(query, tracks, error);
                    });
                });
        }

        /// <summary>Every knob the current wallpaper declares (wallpaper.json), plus what it is set to.</summary>
        private Dictionary<string, object> PropertiesPayload()
        {
            WallpaperProperties set = _engine.Properties;
            List<object> items = new List<object>();
            foreach (WallpaperProperty property in set.Items) items.Add(property.ToPayload());

            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["id"] = _engine.CurrentId;
            payload["items"] = items.ToArray();
            payload["values"] = _engine.PropertyValues;
            return payload;
        }

        /// <summary>One knob moved: the page already has it, the panel only needs the new value.</summary>
        private void SendPropertyState(string key)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "propertyState";
            message["key"] = key;
            message["values"] = _engine.PropertyValues;
            Send(message);
        }

        private void SendSearchResult(string query, List<Dictionary<string, object>> tracks, string error)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicSearch";
            message["query"] = query;
            message["tracks"] = tracks == null ? new object[0] : tracks.ToArray();
            message["error"] = error;
            Send(message);
        }

        /// <summary>The panel's platform picker asks once when the music page opens.</summary>
        private void LoadMusicPlatforms()
        {
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                SendMusicPlatforms(null, "边车没在跑：平台列表要问边车");
                return;
            }

            core.SearchPlatforms(delegate(List<Dictionary<string, object>> platforms, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null) Log.Write("music: platform list failed: " + error);
                    else Log.Write("music: platforms = "
                                   + string.Join(",", PlatformsText(platforms)));
                    SendMusicPlatforms(platforms, error);
                });
            });
        }

        private static string[] PlatformsText(List<Dictionary<string, object>> platforms)
        {
            if (platforms == null) return new string[0];
            List<string> text = new List<string>();
            foreach (Dictionary<string, object> platform in platforms)
                text.Add(Str(platform, "source") ?? "?");
            return text.ToArray();
        }

        private void SendMusicPlatforms(List<Dictionary<string, object>> platforms, string error)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicPlatforms";
            message["platforms"] = platforms == null ? new object[0] : platforms.ToArray();
            message["error"] = error;
            Send(message);
        }

        // ---------------------------------------------------------------- 歌单 / 我的喜欢

        /// <summary>解析/导入一个歌单要等平台，60 秒够用。</summary>
        private const int PlaylistTimeoutMs = 60000;

        private void ResolvePlaylist(string link)
        {
            if (string.IsNullOrEmpty(link))
            {
                SendPlaylist(null, "把歌单链接粘进来");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                SendPlaylist(null, "边车没在跑：解析歌单要用 node");
                return;
            }

            Log.Write("playlist: resolve " + link);
            core.GetJson("/v1/playlist/resolve?url=" + Uri.EscapeDataString(link),
                delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    Dictionary<string, object> playlist = PlaylistOf(json);
                    if (playlist == null)
                    {
                        Log.Write("playlist: resolve failed: " + error);
                        SendPlaylist(null, error ?? "没解析出歌单");
                        return;
                    }
                    Log.Write("playlist: \"" + (Str(playlist, "name") ?? "?") + "\" -> "
                              + TrackCount(playlist) + " track(s)");
                    SendPlaylist(playlist, null);
                    LoadSavedPlaylists();
                });
            });
        }

        /// <summary>导入 .lxmc / .json：文件在这儿读，边车只负责解（gzip 要在 node 里解）。</summary>
        private void ImportPlaylist(string path)
        {
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                SendPlaylist(null, "边车没在跑：解析歌单要用 node");
                return;
            }

            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入歌单（LX 导出的 .lxmc，或同样的 JSON）";
                    dialog.Filter = "LX 歌单 (*.lxmc)|*.lxmc|JSON (*.json)|*.json|所有文件 (*.*)|*.*";
                    try
                    {
                        string music = Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
                        if (Directory.Exists(music)) dialog.InitialDirectory = music;
                    }
                    catch (Exception) { }
                    if (dialog.ShowDialog() != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }

            if (!File.Exists(picked))
            {
                SendPlaylist(null, "这个文件不在了：" + picked);
                return;
            }

            byte[] bytes;
            try { bytes = File.ReadAllBytes(picked); }
            catch (Exception ex)
            {
                SendPlaylist(null, "读不了这个文件：" + ex.Message);
                return;
            }

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["name"] = Path.GetFileName(picked);
            body["data"] = Convert.ToBase64String(bytes);
            Log.Write("playlist: import " + picked + " (" + bytes.Length + " bytes)");

            core.PostJson("/v1/playlist/import", body, PlaylistTimeoutMs,
                delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    Dictionary<string, object> playlist = PlaylistOf(json);
                    if (playlist == null)
                    {
                        Log.Write("playlist: import failed: " + error);
                        SendPlaylist(null, error ?? "这个文件里没有能认出来的歌");
                        return;
                    }
                    Log.Write("playlist: imported \"" + (Str(playlist, "name") ?? "?") + "\" -> "
                              + TrackCount(playlist) + " track(s)");
                    SendPlaylist(playlist, null);
                    LoadSavedPlaylists();
                });
            });
        }

        private void OpenSavedPlaylist(string id)
        {
            if (string.IsNullOrEmpty(id) || _engine.Core == null) return;
            _engine.Core.GetJson("/v1/playlists?id=" + Uri.EscapeDataString(id),
                delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    Dictionary<string, object> playlist = PlaylistOf(json);
                    if (playlist == null)
                    {
                        Log.Write("playlist: open " + id + " failed: " + error);
                        SendPlaylist(null, error ?? "这个歌单不在了");
                        return;
                    }
                    Log.Write("playlist: open \"" + (Str(playlist, "name") ?? "?") + "\" -> "
                              + TrackCount(playlist) + " track(s)");
                    SendPlaylist(playlist, null);
                });
            });
        }

        private void RemoveSavedPlaylist(string id)
        {
            if (string.IsNullOrEmpty(id) || _engine.Core == null) return;
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["action"] = "remove";
            body["id"] = id;
            _engine.Core.PostJson("/v1/playlists", body, 15000,
                delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null)
                    {
                        Log.Write("playlist: remove " + id + " failed: " + error);
                        Toast("移不掉这个歌单：" + error, "warn");
                        return;
                    }
                    Log.Write("playlist: removed " + id);
                    SendPlaylists(ItemsOf(json, "playlists"));
                });
            });
        }

        /// <summary>只改名字：歌单 id 是「从哪来的」那个键，换了名字照样能重开、能放。</summary>
        private void RenameSavedPlaylist(string id, string name)
        {
            string trimmed = (name ?? "").Trim();
            if (string.IsNullOrEmpty(id)) return;
            if (trimmed.Length == 0)
            {
                Toast("歌单名不能是空的", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("改名要边车（node）才能存", "warn");
                return;
            }

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["action"] = "rename";
            body["id"] = id;
            body["name"] = trimmed;
            core.PostJson("/v1/playlists", body, 15000,
                delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null)
                    {
                        Log.Write("playlist: rename " + id + " failed: " + error);
                        Toast("改不了名：" + error, "warn");
                        return;
                    }
                    Log.Write("playlist: renamed " + id + " -> \"" + trimmed + "\"");
                    Toast("已改名为「" + trimmed + "」", "info");
                    SendPlaylists(ItemsOf(json, "playlists"));
                });
            });
        }

        private void LoadSavedPlaylists()
        {
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                SendPlaylists(null);
                return;
            }
            core.GetJson("/v1/playlists", delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null) Log.Write("playlist: list failed: " + error);
                    else Log.Write("playlist: saved " + ItemsOf(json, "playlists").Length);
                    SendPlaylists(ItemsOf(json, "playlists"));
                });
            });
        }

        private void LoadFavorites()
        {
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                SendFavorites(null);
                return;
            }
            core.GetJson("/v1/favorites", delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null) Log.Write("favorites: list failed: " + error);
                    else Log.Write("favorites: " + ItemsOf(json, "favorites").Length);
                    SendFavorites(ItemsOf(json, "favorites"));
                });
            });
        }

        /// <summary>行上的那颗心：有就删，没有就加。回来的永远是整份列表。</summary>
        private void ToggleFavorite(Dictionary<string, object> message)
        {
            string source = Str(message, "source") ?? "";
            string id = Str(message, "id") ?? "";
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return;

            Dictionary<string, object> track = Track(source, id, Str(message, "name"),
                Str(message, "singer"), Str(message, "album"), Num(message, "durationMs"));
            bool remove = Bool(message, "remove");

            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("「我的喜欢」要边车（node）才能存", "warn");
                return;
            }

            Dictionary<string, object> body = new Dictionary<string, object>();
            body["action"] = remove ? "remove" : "add";
            body["track"] = track;
            core.PostJson("/v1/favorites", body, 15000, delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null)
                    {
                        Log.Write("favorites: toggle " + source + ":" + id + " failed: " + error);
                        Toast("存不了：" + error, "warn");
                        return;
                    }
                    Log.Write("favorites: " + (remove ? "removed " : "added ") + source + ":" + id);
                    SendFavorites(ItemsOf(json, "favorites"));
                });
            });
        }

        private static Dictionary<string, object> PlaylistOf(Dictionary<string, object> json)
        {
            object raw;
            if (json == null || !json.TryGetValue("playlist", out raw) || raw == null) return null;
            return raw as Dictionary<string, object>;
        }

        private static int TrackCount(Dictionary<string, object> playlist)
        {
            object raw;
            if (playlist == null || !playlist.TryGetValue("tracks", out raw) || raw == null) return 0;
            System.Collections.IList list = raw as System.Collections.IList;
            return list == null ? 0 : list.Count;
        }

        /// <summary>JSON arrays may be ArrayLists here too: always go through IList.</summary>
        private static object[] ItemsOf(Dictionary<string, object> json, string key)
        {
            object raw;
            if (json == null || !json.TryGetValue(key, out raw) || raw == null) return new object[0];
            System.Collections.IList list = raw as System.Collections.IList;
            if (list == null) return new object[0];
            object[] copy = new object[list.Count];
            list.CopyTo(copy, 0);
            return copy;
        }

        /// <summary>
        /// 面板「正在播放」页要歌词：整份文档发过去，页面按 musicTick 的位置自己挑当前行。
        /// 和桌面那层是同一个 LyraDoc，所以两边的高亮永远对得上。
        /// </summary>
        private void SendLyricDoc()
        {
            if (!_uiReady) return;
            if (_panelDormant) { _dirtyLyric = true; _suppressedPushes++; return; }
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "lyricDoc";
            message["doc"] = _panelLyric ?? _engine.LyricDoc ?? Engine.EmptyLyric();
            Send(message);
        }

        private void SendPlaylist(Dictionary<string, object> playlist, string error)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicPlaylist";
            message["playlist"] = playlist;
            message["error"] = error;
            Send(message);
        }

        private void SendPlaylists(object[] rows)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicPlaylists";
            message["playlists"] = rows ?? new object[0];
            Send(message);
        }

        private void SendFavorites(object[] rows)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicFavorites";
            message["tracks"] = rows ?? new object[0];
            Send(message);
        }

        /// <summary>面板上那排「排行榜」按钮要的列表（哪个平台、哪个榜、叫什么）。</summary>
        private void LoadCharts()
        {
            CoreSidecar core = _engine.Core;
            if (core == null) { SendCharts(null); return; }
            core.GetJson("/v1/charts", delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (error != null) Log.Write("chart: list failed: " + error);
                    SendCharts(ItemsOf(json, "charts"));
                });
            });
        }

        /// <summary>
        /// 点一个榜单：整份曲子直接换掉当前队列，从第一首开始放。
        /// 队列换成它自己，所以「下一首」永远在这个榜里走，不会串到上一次的搜索或歌单。
        /// </summary>
        private void PlayChart(string source, string id, string name)
        {
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("排行榜要边车（node）才能取", "warn");
                SendChartFailed("边车没在跑");
                return;
            }
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return;

            string route = "/v1/chart?source=" + Uri.EscapeDataString(source)
                           + "&id=" + Uri.EscapeDataString(id);
            Log.Write("chart: load " + source + ":" + id + (name != null ? " (" + name + ")" : ""));
            core.GetJson(route, delegate(Dictionary<string, object> json, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    object rawChart;
                    Dictionary<string, object> chart = json != null
                        && json.TryGetValue("chart", out rawChart) ? rawChart as Dictionary<string, object> : null;
                    List<Dictionary<string, object>> tracks = TracksOf(chart, "tracks");
                    if (error != null || chart == null || tracks == null || tracks.Count == 0)
                    {
                        string reason = error ?? "空榜单";
                        Log.Write("chart: load failed: " + reason);
                        Toast("这个榜单没拿到歌：" + reason, "warn");
                        SendChartFailed(reason);
                        return;
                    }

                    string title = Str(chart, "name") ?? (name ?? "排行榜");
                    Log.Write("chart: \"" + title + "\" -> " + tracks.Count + " track(s)");
                    _queue = tracks;
                    _queueLabel = title;
                    _queueIndex = 0;
                    SendChart(chart);
                    PlayAt(0);
                });
            });
        }

        private void SendCharts(object[] rows)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicCharts";
            message["charts"] = rows ?? new object[0];
            Send(message);
        }

        private void SendChart(Dictionary<string, object> chart)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicChart";
            message["chart"] = chart;
            Send(message);
        }

        /// <summary>取榜单失败：页面把「正在取…」换成原因，别一直卡在按钮上。</summary>
        private void SendChartFailed(string error)
        {
            if (!_uiReady) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "musicChart";
            message["error"] = error ?? "取不到";
            Send(message);
        }

        /// <summary>panel "play": the page sends the whole result list as the queue, and an index.</summary>
        private void PlayFromPanel(Dictionary<string, object> message)
        {
            List<Dictionary<string, object>> queue = TracksOf(message, "queue");
            int index = Int(message, "index");

            if (queue == null || queue.Count == 0)
            {
                // No list (a single click without a search result): one track is the queue.
                string source = Str(message, "source");
                string id = Str(message, "id");
                if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return;
                queue = new List<Dictionary<string, object>> { Track(source, id, Str(message, "name"),
                    Str(message, "singer"), Str(message, "album"), Num(message, "durationMs")) };
                index = 0;
            }

            _queue = queue;
            if (index < 0 || index >= _queue.Count) index = 0;
            _queueLabel = Str(message, "label") ?? "";
            if (_queueLabel.Length == 0) _queueLabel = "搜索结果";
            PlayAt(index);
        }

        private void PlayAt(int index)
        {
            if (index < 0 || index >= _queue.Count) return;
            _queueIndex = index;
            PlayTrack(_queue[index], index, 0);
        }

        /// <summary>
        /// 放一首歌。`attempt` 是「换源」已经试过几个平台：0 表示还没试（正常播放），
        /// 大于 0 表示这次放的是换来的那一份。
        /// </summary>
        private void PlayTrack(Dictionary<string, object> track, int index, int attempt)
        {
            int gen = ++_playGen;
            _now = track;
            _lyricQs = null;                        // 换歌 = 换源选择作废
            _panelLyric = Engine.EmptyLyric();      // 上一首的词先撤掉，面板别停在旧歌上
            _engine.Music.StopForSwitch();          // 立刻停掉上一首并归零位置，防止异步取流期间继续推旧歌进度
            SendLyricDoc();
            SendMusicState();
            SyncLyricLibrary(track);                // 换歌换动画（M17）：只在渲染器真的变了时重建页面

            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            string name = Str(track, "name") ?? id;
            string singer = Str(track, "singer") ?? "";

            // 这首歌以前手动选过平台？先按那个平台放（同一首歌不同平台确实不一样）。
            // 目标平台没有这首、或者已经就是它，就照原样放，绝不因为"记住的偏好"卡住播放。
            string preferred = PreferredSource(track);
            if (preferred.Length > 0 && preferred != source && !track.ContainsKey("switchFrom"))
            {
                Log.Write("music: preferred source " + preferred + " for \"" + name + "\" (was " + source + ")");
                Dictionary<string, object> original = track;
                int at = index, tries = attempt;
                ManualSwitchSource(preferred, delegate
                {
                    if (gen != _playGen) return;
                    PlayTrack(original, at, tries);
                });
                return;
            }

            if (source == "file")
            {
                Log.Write("music: panel play file " + id);
                _engine.Music.Open(id, true);
                // M22: analyse the local file too (the sidecar fingerprints sha256+mtime).
                _engine.Audio.Request(SongKey.TrackKey(track), id, Num(track, "durationMs"));
                SendMusicState();
                if (_engine.Core != null) ResolveLyrics(source, id);
                return;
            }

            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Log.Write("music: panel play " + source + ":" + id + " needs the sidecar (node); it is off");
                Toast("播放要靠边车：请确认 node 可用", "warn");
                return;
            }

            Log.Write("music: panel play " + source + ":" + id + " " + name
                      + (singer.Length > 0 ? " - " + singer : "") + " (index " + index
                      + " in \"" + _queueLabel + "\")");

            core.ResolveLx(source, id, "320k", delegate(string url, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (gen != _playGen) return;
                    if (error != null)
                    {
                        Log.Write("music: panel play " + source + ":" + id + " failed: " + error);
                        if (TrySwitchSource(track, index, source, error, attempt, gen)) return;
                        Toast("取不到地址：" + error, "warn");
                        return;
                    }
                    Log.Write("music: lx " + source + ":" + id + " -> " + url);
                    _engine.Music.Open(url, true);
                    // M22: the sidecar analyses the original remote url through its own proxy.
                    _engine.Audio.Request(SongKey.TrackKey(source, id), url, Num(track, "durationMs"));
                    SendMusicState();

                    // The desktop's lyric layer follows whatever the panel plays.
                    // 桌面歌词关着也照取：面板的「正在播放」页要显示，桌面那层由 ResolveLyrics 里决定推不推。
                    ResolveLyrics(source, id);
                });
            }, track);
        }

        /// <summary>
        /// 这个源取不到地址时，按「歌名 + 歌手」在别的平台找一份来放 —— 用户看到的就是
        /// 「换源播放」。LX 的星海后端对 QQ 被上游人机验证挡住的时候，它自己也是这么干的
        /// （见 PLAN.md 的 M14 一节），所以我们照做。一个平台只试一次，最多两轮。
        /// </summary>
        private bool TrySwitchSource(Dictionary<string, object> track, int index, string failedSource,
                                     string failed, int attempt, int gen)
        {
            if (gen != _playGen) return false;
            if (!_engine.Config.GetBool("auto_switch_source", true)) return false;
            if (attempt >= 2) return false;

            string name = Str(track, "name") ?? "";
            string singer = Str(track, "singer") ?? "";
            if (name.Length == 0) return false;
            CoreSidecar core = _engine.Core;
            if (core == null) return false;

            string[] order = new string[] { "wy", "kw", "kg", "tx" };
            string candidate = null;
            int tried = 0;
            for (int i = 0; i < order.Length; i++)
            {
                if (order[i] == failedSource) continue;
                if (tried++ < attempt) continue;
                candidate = order[i];
                break;
            }
            if (candidate == null) return false;

            string query = (name + " " + singer).Trim();
            Log.Write("music: switch source " + failedSource + " -> try " + candidate + " for \"" + query + "\"");
            core.Search(candidate, query, 5, delegate(List<Dictionary<string, object>> hits, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (gen != _playGen) return;
                    Dictionary<string, object> hit = SameSong(hits, name);
                    if (hit == null && hits != null && hits.Count > 0)
                        Log.Write("music: switch source " + failedSource + " -> " + candidate
                                  + " skipped: 没有同一首歌（第一个是 \"" + (Str(hits[0], "name") ?? "?")
                                  + "\", 要的是 \"" + name + "\"）");
                    if (hit != null)
                    {
                        Dictionary<string, object> merged = new Dictionary<string, object>();
                        // 名字、歌手还用原来那首的，地址换成找到的这一份。
                        merged["source"] = Str(hit, "source") ?? candidate;
                        merged["id"] = Str(hit, "id") ?? "";
                        merged["songmid"] = Str(hit, "id") ?? "";
                        merged["hash"] = Str(hit, "id") ?? "";
                        merged["name"] = name;
                        merged["singer"] = singer.Length > 0 ? singer : (Str(hit, "singer") ?? "");
                        merged["album"] = Str(hit, "album") ?? "";
                        merged["durationMs"] = Num(hit, "durationMs");
                        merged["switchFrom"] = failedSource;
                        merged["origSource"] = Str(track, "origSource") ?? failedSource;
                        merged["origId"] = Str(track, "origId") ?? (Str(track, "id") ?? "");
                        Log.Write("music: switch source " + failedSource + " -> " + merged["source"] + ":"
                                  + merged["id"] + " (\"" + Str(hit, "name") + "\")");
                        Toast("换了个源：" + failedSource + " 取不到，改用 " + merged["source"], "info");
                        PlayTrack(merged, index, attempt + 1);
                        return;
                    }
                    if (attempt + 1 >= 2)
                    {
                        Toast("取不到地址：" + failed, "warn");
                        return;
                    }
                    if (!TrySwitchSource(track, index, failedSource, failed, attempt + 1, gen))
                        Toast("取不到地址：" + failed, "warn");
                });
            });
            return true;
        }

        /// <summary>
        /// 换源要的是「同一首歌」，不是「搜到的第一首」：名字归一化后必须完全一样（去掉空格、
        /// 标点、括号里的尾巴），歌手只要有一个对得上就行。都不对就宁可不放，也不偷偷换一首。
        /// </summary>
        /// <summary>
        /// 手动换平台播放：拿当前这首的「歌名 + 歌手」去目标平台搜，认准同一首歌才切。
        /// 与失败自动换源共用 SameSong 的判定，避免"换到一首同名的别的歌"。
        /// </summary>
        private void ManualSwitchSource(string want)
        {
            ManualSwitchSource(want, null);
        }

        private void ManualSwitchSource(string want, Action onMissing)
        {
            int gen = _playGen;
            Dictionary<string, object> track = _now;
            if (track == null) { Toast("还没在放歌", "warn"); return; }
            string name = Str(track, "name") ?? "";
            string singer = Str(track, "singer") ?? "";
            // CLI 自动播放那种只有 id 的曲目，歌名就是 id —— 拿它去搜只会搜到空气。
            if (name.Length == 0 || System.Text.RegularExpressions.Regex.IsMatch(name, "^[0-9]+$"))
            {
                Toast("这首歌没有歌名，没法去别的平台找", "warn");
                Log.Write("music: switch to " + want + " by hand -> no title");
                return;
            }
            if (want.Length == 0 || want == (Str(track, "source") ?? "")) return;
            CoreSidecar core = _engine.Core;
            if (core == null) return;

            string query = (name + " " + singer).Trim();
            Log.Write("music: switch to " + want + " by hand for \"" + query + "\"");
            Toast("正在 " + want + " 上找这首歌…", "info");
            core.Search(want, query, 5, delegate(List<Dictionary<string, object>> hits, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (gen != _playGen) return;
                    Dictionary<string, object> hit = SameSong(hits, name);
                    if (hit == null)
                    {
                        Log.Write("music: switch to " + want + " by hand -> not found ("
                                  + ((hits == null) ? (error ?? "空") : hits.Count + " hit(s)") + ")");
                        Toast(want + " 上没有同一首歌", "warn");
                        if (onMissing != null) onMissing();
                        return;
                    }
                    Dictionary<string, object> merged = new Dictionary<string, object>();
                    merged["source"] = Str(hit, "source") ?? want;
                    merged["id"] = Str(hit, "id") ?? "";
                    merged["songmid"] = Str(hit, "id") ?? "";
                    merged["hash"] = Str(hit, "id") ?? "";
                    merged["name"] = name;
                    merged["singer"] = singer.Length > 0 ? singer : (Str(hit, "singer") ?? "");
                    merged["album"] = Str(hit, "album") ?? "";
                    merged["durationMs"] = Num(hit, "durationMs");
                    merged["switchFrom"] = Str(track, "source") ?? "";
                    merged["origSource"] = Str(track, "origSource") ?? (Str(track, "source") ?? "");
                    merged["origId"] = Str(track, "origId") ?? (Str(track, "id") ?? "");
                    Log.Write("music: switch to " + merged["source"] + ":" + merged["id"] + " by hand");
                    RememberSource(track, Str(merged, "source") ?? want);
                    PlayTrack(merged, _queueIndex, 0);
                });
            });
        }

        // ---------------------------------------------------------------- 播放源偏好
        // 同一首歌在不同平台是不同版本（时长、编曲、甚至歌词都不一样），所以"这首歌我要从哪家听"
        // 得记住。按 歌名+歌手 做键，存在 data\source_prefs.json 里，跟着数据目录走。

        private Dictionary<string, string> _sourcePrefs;

        private static string SourcePrefsPath()
        {
            string dir = Path.GetDirectoryName(CoreSidecar.DatabaseFile);
            return Path.Combine(dir, "source_prefs.json");
        }

        private static string PrefKey(Dictionary<string, object> track)
        {
            string name = SongKey.TitleKey(Str(track, "name") ?? "");
            if (name.Length == 0) return "";
            return name + "|" + SongKey.TitleKey(Str(track, "singer") ?? "");
        }

        private void LoadSourcePrefs()
        {
            if (_sourcePrefs != null) return;
            _sourcePrefs = new Dictionary<string, string>();
            try
            {
                string path = SourcePrefsPath();
                if (!File.Exists(path)) return;
                Dictionary<string, object> raw =
                    new System.Web.Script.Serialization.JavaScriptSerializer()
                        .DeserializeObject(File.ReadAllText(path, System.Text.Encoding.UTF8)) as Dictionary<string, object>;
                if (raw == null) return;
                foreach (KeyValuePair<string, object> pair in raw)
                    if (pair.Value != null) _sourcePrefs[pair.Key] = Convert.ToString(pair.Value, CultureInfo.InvariantCulture);
                Log.Write("music: " + _sourcePrefs.Count + " source preference(s) loaded");
            }
            catch (Exception ex) { Log.Write("music: source prefs unreadable: " + ex.Message); }
        }

        private void SaveSourcePrefs()
        {
            try
            {
                string path = SourcePrefsPath();
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                System.Text.StringBuilder json = new System.Text.StringBuilder("{");
                bool first = true;
                foreach (KeyValuePair<string, string> pair in _sourcePrefs)
                {
                    if (!first) json.Append(',');
                    first = false;
                    json.Append('"').Append(pair.Key.Replace("\\", "\\\\").Replace("\"", "\\\"")).Append("\":\"")
                        .Append(pair.Value.Replace("\\", "\\\\").Replace("\"", "\\\"")).Append('"');
                }
                json.Append('}');
                File.WriteAllText(path, json.ToString(), System.Text.Encoding.UTF8);
            }
            catch (Exception ex) { Log.Write("music: source prefs not saved: " + ex.Message); }
        }

        private string PreferredSource(Dictionary<string, object> track)
        {
            LoadSourcePrefs();
            string key = PrefKey(track);
            if (key.Length == 0) return "";
            string value;
            return _sourcePrefs.TryGetValue(key, out value) ? (value ?? "") : "";
        }

        private void RememberSource(Dictionary<string, object> track, string source)
        {
            LoadSourcePrefs();
            string key = PrefKey(track);
            if (key.Length == 0 || string.IsNullOrEmpty(source)) return;
            _sourcePrefs[key] = source;
            SaveSourcePrefs();
            Log.Write("music: remember source " + source + " for \"" + (Str(track, "name") ?? key) + "\"");
        }

        private static Dictionary<string, object> SameSong(List<Dictionary<string, object>> hits, string name)
        {
            if (hits == null) return null;
            string wanted = SongKey.TitleKey(name);
            if (wanted.Length == 0) return null;
            for (int i = 0; i < hits.Count; i++)
            {
                if (SongKey.TitleKey(Str(hits[i], "name") ?? "") != wanted) continue;
                return hits[i];
            }
            return null;
        }

        /// <summary>
        /// 换歌换动画（M17）：库按「来源绑定 → 同歌名 → 默认 → 内置」挑一份，引擎只在渲染器真的
        /// 变了时重建页面。桌面歌词关着也照样挑：ini 里记下正确的那份，用户一开歌词就是对的。
        /// </summary>
        private void SyncLyricLibrary(Dictionary<string, object> track)
        {
            if (_library == null) return;
            if (!_library.Enabled)
            {
                Log.Write("library: off (lyric_library=0), keeping the one lyric_layer");
                return;
            }

            string matchedBy;
            LyricEntry entry;
            string layer = _library.Resolve(track, out matchedBy, out entry);
            _libraryMatchedBy = matchedBy;
            _libraryCurrentId = layer == null || entry == null ? "" : entry.Id;
            Log.Write(_library.Describe(track));

            // M23：换歌先清掉上一首的自动风格决定；分析已就绪（缓存命中）就当场挑，
            // 没就绪走原默认逻辑，等 AnalysisReady 事件回来再挑（OnAudioReadyForAutoStyle）。
            _autoStyleKey = "";
            _autoStyle = null;
            if (TryAutoStyle(track)) return;

            string why = layer == null ? "builtin"
                : (matchedBy == "bound" ? "bound " + SongKey.TrackKey(track) : matchedBy);
            _engine.SelectLyricLayer(layer, why);
            SyncTaskbarMoodColor();
            SendState();                            // 面板显示"这首歌匹配到了哪份"
        }

        private void SyncTaskbarMoodColor()
        {
            string hex = "";
            if (_library != null && !string.IsNullOrEmpty(_libraryCurrentId))
            {
                LyricEntry entry = _library.FindById(_libraryCurrentId);
                if (entry != null && entry.Mood != null)
                {
                    List<string> palette = StringList(entry.Mood, "palette");
                    if (palette.Count >= 2 && !string.IsNullOrEmpty(palette[1])) hex = palette[1];
                    else if (palette.Count >= 1 && !string.IsNullOrEmpty(palette[0])) hex = palette[0];
                }
            }
            _engine.SetTaskbarMoodColor(hex);
        }

        /// <summary>
        /// M23（v1 §5.10）：没有专属动画（Resolve 落到默认/内置档）时，用分析结果挑一份更合适的
        /// 默认——打了 tier 标记的条目里挑与档位匹配的那份；没有候选就保留用户的默认（或内置），
        /// 只把强度写进条目 audioReactive。判断依据（BPM/能量/亮度实际值 + 挑中哪份 + 为什么）进日志。
        /// 红线：bound/title 两档在这里直接返回 false，自动风格永远不抢它们（D11 优先级）。
        /// 分析未就绪 / auto_style=0 / 老边车没有 autoStyle 时同样返回 false，走原有默认逻辑。
        /// 返回 true = 已挑好并 SelectLyricLayer + SendState，调用方不要再选一遍。
        /// </summary>
        private bool TryAutoStyle(Dictionary<string, object> track)
        {
            if (_library == null || !_library.Enabled || track == null) return false;
            string key = SongKey.TrackKey(track);
            if (key.Length == 0 || _autoStyleKey == key) return false;
            Audio audio = _engine.Audio;
            if (!audio.Ready || audio.TrackKey != key) return false;

            if (!_engine.Config.GetBool("auto_style", true))
            {
                _autoStyleKey = key;
                Log.Write("autostyle: off (auto_style=0), keeping the default for " + key);
                return false;
            }
            AudioStyle style = audio.Style;
            if (style == null) return false;   // 没就绪/边车关着/老边车：不乱挑

            string matchedBy;
            LyricEntry entry;
            string layer = _library.Resolve(track, out matchedBy, out entry);
            if (matchedBy == "bound" || matchedBy == "title")
            {
                _autoStyleKey = key;
                audio.SetStyleApplied(false);   // M23：边车建议不许漏进绑定/歌名档的 tick（D11 优先级保护）
                Log.Write("autostyle: " + key + " skipped (matched by " + matchedBy
                          + ", binding/title priority protected)");
                return false;
            }

            LyricEntry pick = _library.FindAutoStyleCandidate(style.Tier);
            LyricEntry used = pick ?? entry;
            string why = pick != null ? "picked " + pick.File + " (tier " + style.Tier + " match)"
                : (entry != null ? "kept default " + entry.File + " (no tier candidate)"
                                 : "builtin (no tier candidate)");
            if (used != null && Math.Abs(used.AudioReactive - style.Intensity) > 0.005)
            {
                used.AudioReactive = style.Intensity;
                _library.Save();
            }
            Log.Write("autostyle: " + key + " bpm=" + style.Bpm.ToString(CultureInfo.InvariantCulture)
                      + " energy=" + style.Energy.ToString("0.0", CultureInfo.InvariantCulture)
                      + " brightness=" + style.Brightness.ToString("0.000", CultureInfo.InvariantCulture)
                      + " -> " + style.Tier + " intensity=" + style.Intensity.ToString("0.00", CultureInfo.InvariantCulture)
                      + " (" + why + "); " + style.Reason);

            _autoStyleKey = key;
            _libraryCurrentId = used == null ? "" : used.Id;
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["tier"] = style.Tier;
            payload["intensity"] = style.Intensity;
            payload["bpm"] = style.Bpm;
            payload["energy"] = style.Energy;
            payload["brightness"] = style.Brightness;
            payload["reason"] = style.Reason;
            payload["entryId"] = _libraryCurrentId;
            payload["file"] = used == null ? null : used.File;
            payload["matchedBy"] = matchedBy;
            _autoStyle = payload;

            audio.SetStyleApplied(true);   // M23：默认/内置档真用上了这份强度，tick 才发 styleIntensity
            _engine.SelectLyricLayer(used == null ? null : _library.PathOf(used), "auto-style " + style.Tier);
            SyncTaskbarMoodColor();
            SendState();
            return true;
        }

        /// <summary>M23：分析就绪事件（dispatcher 线程）。只为正在放的这首歌重挑默认档。</summary>
        private void OnAudioReadyForAutoStyle()
        {
            if (_now == null) return;
            TryAutoStyle(_now);
        }

        /// <summary>
        /// 手动选一份渲染器 = "设为默认动画"（M17）：登记进库、设为默认，然后立刻换上。
        /// 以前这个操作是全局换一份，现在它只影响"没有专属动画的歌"。
        /// </summary>
        private void UseDefaultRenderer(string path, string source)
        {
            if (_library != null && _library.Enabled)
            {
                if (string.IsNullOrEmpty(path))
                {
                    if (_library.SetDefault("")) Log.Write("library: default cleared (built-in)");
                }
                else
                {
                    LyricEntry entry = _library.Register(path, source, _now);
                    if (entry != null && _library.SetDefault(entry.Id))
                        Log.Write("library: default -> " + entry.File + " (" + source + ")");
                }
            }
            _engine.SetLyricLayer(path);
        }

        /// <summary>
        /// source + id -> the parsed lyric document -> every surface. Called when a track starts and
        /// again when the user turns the desktop lyrics back on while something is already playing.
        /// </summary>
        /// <summary>_now 正好是这首歌时返回它（带 name/singer/interval），否则 null。</summary>
        /// <summary>「歌词换源」的单曲选择：null=按默认，off=不用汽水，auto=要求走汽水，
        /// 其它=指定的汽水 id / 分享链接。换歌时清空。</summary>
        private string _lyricQs;

        /// <summary>默认歌词源（ini lyric_source：auto / lrc / qs）。每首歌都可以被单曲选择覆盖。
        /// 每次都从 ini 现读，改设置立刻生效，不用重启边车。</summary>
        private string LyricSourceMode()
        {
            string mode = (_engine.Config.Get("lyric_source", "auto") ?? "auto").Trim().ToLowerInvariant();
            return (mode == "lrc" || mode == "qs") ? mode : "auto";
        }

        private string LyricQsParam()
        {
            if (!string.IsNullOrEmpty(_lyricQs)) return _lyricQs;
            string mode = LyricSourceMode();
            if (mode == "lrc") return "off";      // 只画平台那份
            if (mode == "qs") return "auto";      // 明确要求走汽水
            return "";                            // 自动：交给边车的 ini lyric_qs
        }

        private Dictionary<string, object> TrackIfCurrent(string source, string id)
        {
            if (_now == null) return null;
            if ((Str(_now, "id") ?? "") != (id ?? "")) return null;
            if ((Str(_now, "source") ?? "") != (source ?? "")) return null;
            return _now;
        }

        private void ResolveLyrics(string source, string id)
        {
            CoreSidecar core = _engine.Core;
            if (core == null || string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id)) return;
            Log.Write("lyric: asking " + source + ":" + id);
            bool fromDefault = string.IsNullOrEmpty(_lyricQs);
            core.ResolveLyric(source, id, TrackIfCurrent(source, id), LyricQsParam(), fromDefault, delegate(Dictionary<string, object> doc, string error)
            {
                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (TrackIfCurrent(source, id) == null) return;
                    if (doc == null)
                    {
                        if (source == "file" && _engine.Config.GetBool("local_sibling_lyrics", true))
                        {
                            LocalLyrics.TryLoadSibling(core, id, delegate(Dictionary<string, object> sibDoc, string sibPath, string sibErr)
                            {
                                Dispatcher.BeginInvoke((Action)delegate
                                {
                                    if (TrackIfCurrent(source, id) == null) return;
                                    if (sibDoc != null)
                                    {
                                        Log.Write("lyric: local sibling loaded " + sibPath);
                                        _panelLyric = sibDoc;
                                        if (_engine.LyricsEnabled || _engine.LyricTopmost) _engine.ApplyLyricDoc(sibDoc);
                                        SendLyricDoc();
                                        SendState();
                                        return;
                                    }
                                    Log.Write("lyric: no doc for " + source + ":" + id + ": " + (sibErr ?? error));
                                    _panelLyric = Engine.EmptyLyric();
                                    if (_engine.LyricsEnabled || _engine.LyricTopmost) _engine.ApplyLyricDoc(_panelLyric);
                                    SendLyricDoc();
                                });
                            });
                            return;
                        }
                        Log.Write("lyric: no doc for " + source + ":" + id + ": " + error);
                        _panelLyric = Engine.EmptyLyric();
                        if (_engine.LyricsEnabled || _engine.LyricTopmost) _engine.ApplyLyricDoc(_panelLyric);
                        SendLyricDoc();
                        return;
                    }
                    _panelLyric = doc;
                    if (_engine.LyricsEnabled || _engine.LyricTopmost) _engine.ApplyLyricDoc(doc);
                    SendLyricDoc();
                });
            });
        }

        private void OnEngineLyricDocChanged()
        {
            Dictionary<string, object> doc = _engine.LyricDoc;
            if (doc == null || LineCount(doc) <= 0) return;
            if (_panelLyric != null && LineCount(_panelLyric) > 0) return;
            _panelLyric = doc;
            SendLyricDoc();
        }

        /// <summary>The same for whatever the queue is on right now (used when lyrics are switched on).</summary>
        private void ResolveLyricsForCurrent()
        {
            if (_now == null) return;
            ResolveLyrics(Str(_now, "source"), Str(_now, "id"));
        }

        private void AdvanceQueue(int delta, bool automatic)
        {
            AdvanceQueue(delta, automatic, "panel");
        }

        private void AdvanceQueue(int delta, bool automatic, string origin)
        {
            if (_queue.Count == 0)
            {
                if (automatic) Log.Write("music: ended, the queue is empty");
                else Toast("队列里还没有歌", "info");
                SendMusicState();
                return;
            }

            int next = _queueIndex + delta;
            if (next < 0 || next >= _queue.Count)
            {
                if (automatic)
                {
                    Log.Write("music: queue finished at index " + _queueIndex);
                    SendMusicState();
                    return;
                }
                next = (next + _queue.Count) % _queue.Count;   // wrap for a manual next/prev
            }

            Log.Write("music: " + (automatic ? "auto" : origin) + " "
                      + (delta > 0 ? "next" : "prev") + " -> index " + next);
            PlayAt(next);
        }

        /// <summary>Reads an array of track objects (the page's JSON arrays may be ArrayLists).</summary>
        private static List<Dictionary<string, object>> TracksOf(Dictionary<string, object> message, string key)
        {
            object raw;
            if (!message.TryGetValue(key, out raw) || raw == null) return null;
            System.Collections.IList list = raw as System.Collections.IList;
            if (list == null) return null;
            List<Dictionary<string, object>> tracks = new List<Dictionary<string, object>>();
            foreach (object entry in list)
            {
                Dictionary<string, object> row = entry as Dictionary<string, object>;
                if (row != null) tracks.Add(row);
            }
            return tracks;
        }

        private static Dictionary<string, object> Track(string source, string id, string name,
                                                        string singer, string album, double durationMs)
        {
            Dictionary<string, object> track = new Dictionary<string, object>();
            track["source"] = source ?? "";
            track["id"] = id ?? "";
            track["name"] = name ?? (id ?? "");
            track["singer"] = singer ?? "";
            track["album"] = album ?? "";
            track["durationMs"] = durationMs;
            return track;
        }

        /// <summary>What the music page draws: now-playing, queue, transport state.</summary>
        private Dictionary<string, object> MusicPayload()
        {
            MusicEngine music = _engine.Music;
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["playing"] = music.Playing;
            payload["paused"] = music.IsPausedByUser;
            payload["open"] = music.IsOpen;
            payload["positionMs"] = music.PositionMs;
            payload["durationMs"] = music.DurationMs;
            payload["volume"] = music.VolumePercent;
            payload["track"] = _now;
            payload["queue"] = _queue.ToArray();
            payload["queueLabel"] = _queueLabel ?? "";
            payload["index"] = _queueIndex;
            payload["core"] = _engine.Core != null;
            return payload;
        }

        private void SendMusicState()
        {
            Action changed = MusicStateChanged;
            if (changed != null) changed();

            if (!_uiReady) return;
            if (_panelDormant) { _dirtyMusic = true; _suppressedPushes++; return; }
            Dictionary<string, object> payload = MusicPayload();
            payload["type"] = "musicState";
            Send(payload);
        }

        /// <summary>Every music_tick_ms (default 250 ms) while the page is up: position and play
        /// state only, never a full redraw. The panel interpolates between ticks (M25 C2).</summary>
        private void SendMusicTick()
        {
            if (!_uiReady || _panelDormant) return;
            MusicEngine music = _engine.Music;
            Dictionary<string, object> tick = new Dictionary<string, object>();
            tick["type"] = "musicTick";
            tick["positionMs"] = music.PositionMs;
            tick["durationMs"] = music.DurationMs;
            tick["playing"] = music.Playing;
            tick["clockHz"] = _engine.ClockHz;   // M25: diagnostics only; the panel never derives its rate from it
            // M22 (§2.4 同源): the panel reads the SAME cached frames through the SAME
            // FrameAt as the desktop layers - one analysis, one audioIndex rule everywhere.
            _engine.Audio.AddFields(tick, music.PositionMs);
            Send(tick);
        }

        /// <summary>M25 (§8.3): ini music_tick_ms, default 250, clamped to 100..1000 (1000 = the old 1 Hz).</summary>
        private int PanelTickMs()
        {
            int ms = _engine.Config.GetInt("music_tick_ms", 250);
            if (ms < 100) ms = 100;
            if (ms > 1000) ms = 1000;
            return ms;
        }

        private void SetMusicTickMs(int ms)
        {
            if (ms < 100) ms = 100;
            if (ms > 1000) ms = 1000;
            _engine.Config.Set("music_tick_ms", ms);
            _engine.Config.Save();
            if (_musicTimer != null) _musicTimer.Interval = TimeSpan.FromMilliseconds(ms);
            Log.Write("music: panel tick_ms=" + ms);
        }

        private void StartMusicTimer()
        {
            if (_musicTimer != null) return;
            int ms = PanelTickMs();
            // M25: Normal priority. DispatcherTimer (WM_TIMER) is quantised to the 15.625 ms
            // system interrupt on Win11 24H2: the default 250 ms and the rollback 1000 ms are
            // exact multiples, so they stay honest; only the 100 ms tuning end rounds to
            // 109.4 ms (~9 Hz, measured 90 ticks/10 s). The high-rate clock lives in MusicEngine
            // on a high-resolution waitable timer instead.
            _musicTimer = new System.Windows.Threading.DispatcherTimer(
                System.Windows.Threading.DispatcherPriority.Normal, Dispatcher);
            _musicTimer.Interval = TimeSpan.FromMilliseconds(ms);
            _musicTimer.Tick += delegate { SendMusicTick(); };
            if (!_panelDormant) _musicTimer.Start();
            Log.Write("music: panel tick_ms=" + ms);
        }

        private void AddFolder()
        {
            using (WF.FolderBrowserDialog dialog = new WF.FolderBrowserDialog())
            {
                dialog.Description = "选一个放壁纸的文件夹（里面可以是图片、视频、HTML 或 WE 工程）";
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog() != WF.DialogResult.OK) return;

                string path = dialog.SelectedPath;
                AddFolderPath(path);
                _engine.RefreshFolders();
                _engine.EnsureThumbnails();
                SendState();
                Toast("已加入文件夹：" + path, "info");
            }
        }

        // ---------------------------------------------------------------- lx source scripts

        /// <summary>
        /// The panel's 音源脚本 block. Every change is a file operation plus a sidecar restart: the
        /// scripts are read once when node starts, so nothing is live until it comes back up.
        /// </summary>
        private void LxCommand(Dictionary<string, object> message)
        {
            string action = Str(message, "action") ?? "list";
            switch (action)
            {
                case "add":
                    AddLxScript(Str(message, "path"));
                    return;

                case "addUrl":
                    AddLxScriptFromUrl(Str(message, "url"));
                    return;

                case "toggle":
                    SetLxScript(Str(message, "file"), Bool(message, "value"));
                    return;

                case "remove":
                    RemoveLxScript(Str(message, "file"));
                    return;

                case "openFolder":
                    Native.OpenPath(LxScripts.Folder);
                    return;

                default:
                    SendLxState(0);
                    return;
            }
        }

        /// <summary>Copies the picked script(s) into our lx folder; a given `path` skips the dialog (tests).</summary>
        private void AddLxScript(string path)
        {
            List<string> picked = new List<string>();
            if (!string.IsNullOrEmpty(path)) picked.Add(path);
            else
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "选一个 LX 音源脚本";
                    dialog.Filter = "音源脚本 (*.js)|*.js|所有文件 (*.*)|*.*";
                    dialog.Multiselect = true;
                    try
                    {
                        Directory.CreateDirectory(LxScripts.Folder);
                        dialog.InitialDirectory = LxScripts.Folder;
                    }
                    catch (Exception) { }
                    if (dialog.ShowDialog() != WF.DialogResult.OK) return;
                    picked.AddRange(dialog.FileNames);
                }
            }

            int added = 0;
            string last = null;
            foreach (string file in picked)
            {
                string error;
                string installed = LxScripts.Add(file, out error);
                if (installed == null) Toast(error, "warn");
                else { added++; last = installed; }
            }
            if (added == 0) return;

            RestartCore();
            SendState();
            Toast(added == 1
                ? "已装音源脚本：" + last + "（边车正在重载）"
                : "已装 " + added + " 个音源脚本（边车正在重载）", "info");
            SendLxState(3000);
        }

        private void SetLxScript(string file, bool enabled)
        {
            if (string.IsNullOrEmpty(file)) return;
            string error;
            if (!LxScripts.SetEnabled(file, enabled, out error))
            {
                Toast(error, "warn");
                return;
            }
            RestartCore();
            SendState();
            Toast((enabled ? "已启用 " : "已停用 ") + file + "（边车正在重载）", "info");
            SendLxState(2500);
        }

        private void RemoveLxScript(string file)
        {
            if (string.IsNullOrEmpty(file)) return;
            string error;
            if (!LxScripts.Remove(file, out error))
            {
                Toast(error, "warn");
                return;
            }
            RestartCore();
            SendState();
            Toast("已移到 lx\\removed（没有删掉，能拿回来）：" + file, "info");
            SendLxState(2500);
        }

        private void RestartCore()
        {
            if (_engine.Core != null) _engine.Core.Restart();
        }

        /// <summary>
        /// Asks the sidecar what it actually loaded and pushes it to the page. `delayMs` gives a
        /// restarted node time to announce its sources before the answer is worth anything.
        /// </summary>
        private void SendLxState(int delayMs)
        {
            if (_engine.Core == null) return;
            if (delayMs > 0)
            {
                System.Windows.Threading.DispatcherTimer timer = new System.Windows.Threading.DispatcherTimer();
                timer.Interval = TimeSpan.FromMilliseconds(delayMs);
                timer.Tick += delegate
                {
                    timer.Stop();
                    SendLxState(0);
                };
                timer.Start();
                return;
            }

            _engine.Core.LxSources(delegate(List<Dictionary<string, object>> scripts, string error)
            {
                // The callback runs on a pool thread; the WebView2 lives on the UI thread.
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    Dictionary<string, object> message = new Dictionary<string, object>();
                    message["type"] = "lxState";
                    message["loaded"] = scripts == null ? (object)new object[0] : scripts.ToArray();
                    message["error"] = error;
                    Send(message);
                }));
            });
        }

        private Dictionary<string, object> LxPayload()
        {
            Dictionary<string, object> lx = new Dictionary<string, object>();
            lx["folder"] = LxScripts.Folder;
            lx["parked"] = LxScripts.ParkedFolder;
            lx["scripts"] = LxScripts.List().ToArray();
            lx["core"] = _engine.Core != null && _engine.Core.Ready;
            lx["urlImportEnabled"] = _engine.Config.GetBool("lx_url_import", true);
            lx["importingUrl"] = _lxUrlBusy;
            return lx;
        }

        // ---------------------------------------------------------------- lyric renderer

        private static string LyricFolder()
        {
            return CoreSidecar.LyricFolder;
        }

        private Dictionary<string, object> LyricPayload()
        {
            string layer = _engine.Config.Get("lyric_layer", "") ?? "";
            string resolved = Lyrics.Resolve(layer);
            Dictionary<string, object> lyric = new Dictionary<string, object>();
            lyric["layer"] = layer;
            lyric["path"] = resolved;
            lyric["name"] = string.IsNullOrEmpty(resolved) ? null : Path.GetFileName(resolved);
            lyric["custom"] = layer.Length > 0;
            lyric["exists"] = layer.Length == 0 || (resolved != null && File.Exists(resolved));
            lyric["commandLine"] = _options.LyricLayer;   // --lyric-layer 压过 ini
            lyric["builtIn"] = Lyrics.BuiltInPath();
            lyric["template"] = File.Exists(Lyrics.TemplatePath());
            lyric["folder"] = LyricFolder();
            lyric["ai"] = LlmPayload();
            lyric["matchedBy"] = _libraryMatchedBy;
            lyric["currentId"] = _libraryCurrentId;
            Dictionary<string, object> libraryPayload = _library == null
                ? null : _library.PayloadForPanel(_now, _libraryMatchedBy, _libraryCurrentId);
            // M20：行上附缩略图状态（ok/failed/pending + 失败原因）。图片本体走单独的
            // lyricThumb 消息（data URI 很大，不塞进每次 SendState 的整包状态里）。
            if (libraryPayload != null && _preview != null)
            {
                System.Collections.IList rows = libraryPayload["entries"] as System.Collections.IList;
                if (rows != null)
                {
                    foreach (object item in rows)
                    {
                        Dictionary<string, object> row = item as Dictionary<string, object>;
                        if (row == null) continue;
                        string id = Convert.ToString(row["id"], CultureInfo.InvariantCulture);
                        Dictionary<string, object> state = _preview.StateOf(id);
                        row["thumbState"] = state["state"];
                        row["thumbError"] = state["error"];
                        row["thumbSha256"] = state["sha256"];
                    }
                }
            }
            lyric["library"] = libraryPayload;
            lyric["autoStyle"] = _autoStyle;   // M23：判断依据（tier/强度/BPM/能量/亮度/为什么），null=没决定
            return lyric;
        }

        // ---------------------------------------------------------------- AI 写动画

        /// <summary>
        /// 面板要的整块 AI 配置：服务商列表 + 当前选中那一份 + 两行状态。密钥只有「有没有」
        /// 和末四位，永远不回明码：页面是一个 file:// 的网页，没有理由让它拿着 key。
        /// </summary>
        private Dictionary<string, object> LlmPayload()
        {
            Dictionary<string, object> ai = _llm.PayloadForPanel();
            ai["hint"] = _engine.Config.Get("llm_hint", "");
            ai["busy"] = _llmBusy;
            ai["status"] = _llmStatus;
            ai["note"] = _llmNote;
            ai["lastFile"] = _engine.Config.Get("llm_last", "");
            ai["modelEpoch"] = _llmModelEpoch;
            ai["folder"] = LyricFolder();
            ai["compactRef"] = _engine.Config.GetBool("llm_compact_ref", true);
            ai["keepVersions"] = _engine.Config.GetBool("lyric_keep_versions", true);
            ai["moodTemplateEnabled"] = _engine.Config.GetBool("llm_mood_template_enabled", true);
            ai["lastUsage"] = _llmLastUsage;
            ai["estimate"] = BuildLlmEstimate(_llm.Current);
            return ai;
        }

        /// <summary>
        /// 那几格先落盘（空值表示"不改"）。命令可以只带一格（llmModel / llmBase / llmKey /
        /// llmHint / llmProvider / llmMoodModel），也可以像老版本那样一次带全（llmConfig / lyricAi）。
        /// </summary>
        private void SaveLlmConfig(Dictionary<string, object> message, bool generate)
        {
            string provider = (Str(message, "provider") ?? "").Trim();
            if (provider.Length > 0) _llm.Use(provider);

            string id = _llm.Active;
            string baseUrl = (Str(message, "base") ?? "").Trim();
            string model = (Str(message, "model") ?? "").Trim();
            string key = (Str(message, "key") ?? "").Trim();
            string hint = (Str(message, "hint") ?? "").Trim();

            if (baseUrl.Length > 0) _llm.SetBase(id, baseUrl);
            if (model.Length > 0) _llm.SetModel(id, model);
            if (message.ContainsKey("moodModel")) _llm.SetMoodModel(id, (Str(message, "moodModel") ?? "").Trim());
            // m33：密钥库写失败要当面说清（此前 Save 吞失败，面板照样显示「已保存」）。
            if (key.Length > 0 && !_llm.SetKey(id, key))
            {
                _llmNote = "密钥没保存上：data\\llm-keys.dat 写不进去（磁盘满 / 文件被占用 / 权限，原因见日志）。"
                    + "这次输入没有被记住，修好后再存一次";
                Toast(_llmNote, "warn");
            }
            // 音乐页那个按钮只发 {cmd:"lyricAi"}：没有 hint 键就保留 ini 里原来那句。
            if (message.ContainsKey("hint"))
            {
                _engine.Config.Set("llm_hint", hint);
                _engine.Config.Save();
            }

            SendState();
            if (generate) GenerateLyricAnimation(Str(message, "songName"), Str(message, "songSinger"));
        }

        /// <summary>
        /// 「AI 写一版」：把**正在放的这首歌**的歌词交给边车，让模型照它写一份动画（M13/M19）。
        /// 身份用 `_now`（有 source:id），生成出来的文件才绑得上这首歌；没在放就只带歌名。
        /// </summary>
        private void GenerateLyricAnimation(string songName, string songSinger)
        {
            Dictionary<string, object> track = _now;
            if (track == null)
            {
                track = new Dictionary<string, object>();
                track["name"] = songName;
                track["singer"] = songSinger;
            }
            StartGeneration(track, _engine.LyricDoc);
        }

        /// <summary>
        /// 为**某一首歌**生成（M19）：`track` 决定文件名（歌名）、绑定（source:id）与"生成完要不要立刻换上"；
        /// `doc` 是那首歌的歌词文档（正在放的那首用内存里的，别的歌先问边车取词）。
        /// </summary>
        private void StartGeneration(Dictionary<string, object> track, Dictionary<string, object> doc)
        {
            if (_llmBusy)
            {
                Toast("上一版还在写，等它回来", "info");
                return;
            }

            // 哪个接口、哪个模型、哪个密钥全看现在选中的那份档案（M16），不再读 ini。
            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            string baseUrl = profile.Base ?? "";
            string model = profile.Model ?? "";
            bool keyRequired = _llm.KeyRequired(profile.Id);
            if (baseUrl.Length == 0)
            {
                Toast(profile.Id == "magpie"
                    ? "还没填 Magpie 的地址，长这样：http://127.0.0.1:3425/v1（示例，以你网关实际端口为准；设置 → 歌词 → AI 写动画 → 接口）"
                    : "还没填接口地址：设置 → 歌词 → AI 写动画 → 接口", "warn");
                return;
            }
            if (model.Length == 0)
            {
                Toast("还没填模型名：设置 → 歌词 → AI 写动画 → 模型", "warn");
                return;
            }
            if (key.Length == 0 && keyRequired)
            {
                Toast("先填密钥（DPAPI 加密存在 data\\llm-keys.dat，不进日志，也不回页面）", "warn");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型调用是边车发出去的", "warn");
                return;
            }

            int lines = LineCount(doc);
            if (lines == 0)
            {
                Toast("还没有歌词：先在音乐页放一首歌，再来让它写动画", "warn");
                return;
            }

            // 参考脚本：现在生效的那份（模型可以照着改）；没有自己的就用带注释的模板。
            string layer = _engine.Config.Get("lyric_layer", "") ?? "";
            string referencePath = Lyrics.Resolve(layer);
            if (string.IsNullOrEmpty(referencePath) || !File.Exists(referencePath))
                referencePath = File.Exists(Lyrics.TemplatePath()) ? Lyrics.TemplatePath() : Lyrics.BuiltInPath();

            string reference = "";
            try { reference = File.ReadAllText(referencePath); }
            catch (Exception ex) { Log.Write("llm: cannot read " + referencePath + ": " + ex.Message); }
            if (reference.Length == 0)
            {
                Toast("读不到参考渲染器：" + referencePath, "warn");
                return;
            }

            // 模型要知道写给谁：歌名歌手从 track 来（正在放的、或者库里那一条绑定的那首）。
            string songName = track == null ? null : Str(track, "name");
            string songSinger = track == null ? null : Str(track, "singer");
            Dictionary<string, object> song = new Dictionary<string, object>();
            song["name"] = songName;
            song["singer"] = songSinger;

            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = baseUrl;
            if (key.Length > 0) request["key"] = key;   // 本地接口没有密钥：不发 Authorization
            request["keyRequired"] = keyRequired;
            request["model"] = model;
            // 聚合中转（Magpie）背后的上游很多：整份模型列表交给边车，某个模型这会儿不可用时
            // 它换下一个再试一次（M16.5，ini 里 llm_magpie_retry=0 可关）。
            request["models"] = _llm.ModelChoices(profile.Id).ToArray();
            request["retry"] = _engine.Config.GetInt("llm_magpie_retry", 1) != 0;
            request["provider"] = profile.Id;
            request["hint"] = _engine.Config.Get("llm_hint", "");
            request["song"] = song;
            request["lyrics"] = doc;
            request["reference"] = reference;
            request["referenceName"] = Path.GetFileName(referencePath);
            request["compactRef"] = _engine.Config.GetBool("llm_compact_ref", true);
            request["referenceIsBuiltin"] = IsBuiltinReferencePath(referencePath);
            // M29 收尾第三步（HANDOFF §4.5 第 13 条）：默认 8000→16000，与 core/llm.mjs
            // 同步——带画像 Pass 2 的完整脚本 ~22k chars 撞 8000 正文 token 上限被截断
            // （定性证据 pass2 diag）。内核每次都显式发 maxTokens，只改边车默认不生效。
            // M29 收尾第四步（HANDOFF §4.5 第 17 条）：16000→32000，与 core/llm.mjs 同步。
            // flash 上游把 max_tokens 记在 reasoning+正文合计上，16000 被思考吃光返回
            // HTTP 502 空回复；32000 档实测 68.5s 产出 8423 chars 完整合格脚本。
            request["maxTokens"] = _engine.Config.GetInt("llm_tokens", 32000);
            request["temperature"] = _engine.Config.GetInt("llm_temperature100", 80) / 100.0;
            // M31 定档：默认 180→300 秒。qwen3.8-flash 实测单次 174.6s（reasoning 9710 tokens，
            // 2026-11-19），180 贴线；300 约 1.7 倍余量。边车钳制 5..600 秒（core/llm.mjs 同步）。
            // M29 收尾第三步起内核等待 = 这个值 × 最坏尝试数 + 60 秒宽限（Core.cs LlmPost，
            // 质量重试/换模型重试都要有窗口跑完），不会先于边车挂断。
            request["timeoutMs"] = _engine.Config.GetInt("llm_timeout", 300) * 1000;
            // M24: 提示词外置——频率给真值（边车渲染 {{clockHz}}，还掉「每 25 Hz」硬编码债务），
            // trackKey 让边车从 M22 分析缓存取音频摘要（没就绪就不编数字）；
            // ini llm_prompt=animation-v1 是回滚开关，回到内置旧提示词。
            request["clockHz"] = _engine.ClockHz;
            request["trackKey"] = SongKey.TrackKey(track);
            request["prompt"] = _engine.Config.Get("llm_prompt", "");

            // M29 C1 · Pass 1 情绪画像：ini llm_mood_pass=0 回单段（M24 行为，只发一次请求）。
            // 开着时：这首歌已有画像（绑定/歌名档条目）就默认复用——「重新分析情绪」按钮才重跑
            // Pass 1（v1 §6.6 缓存语义）；没有画像先问边车要 Pass 1（坏 JSON 在那边退启发式，
            // 不重试烧 token），拿到再发 Pass 2。Pass 2 带画像写渲染器（C2）：BeginAnimation
            // 把 _pendingMood 随请求交给边车注入 user message，画像同时随条目落库。
            _pendingMood = null;
            _pendingMoodAt = 0;
            bool moodPass = _engine.Config.GetBool("llm_mood_pass", true);
            if (moodPass && _library != null && _library.Enabled)
            {
                LyricEntry cached = FindSongEntry(track);
                if (cached != null && cached.Mood != null)
                {
                    _pendingMood = cached.Mood;
                    _pendingMoodAt = cached.MoodAt;
                    Log.Write("mood: reuse cached profile for \"" + cached.SongTitle
                              + "\" (label=" + MoodLabelOf(cached.Mood) + ")");
                    BeginAnimation(request, track, model, profile.Id, lines, referencePath);
                    return;
                }
                string moodModel = ResolveMoodModel(profile, model);
                int moodMaxTokens = _engine.Config.GetInt("llm_mood_tokens", 0);
                Dictionary<string, object> moodRequest = new Dictionary<string, object>();
                moodRequest["base"] = baseUrl;
                if (key.Length > 0) moodRequest["key"] = key;   // 本地接口没有密钥：不发 Authorization
                moodRequest["keyRequired"] = keyRequired;
                moodRequest["model"] = moodModel;
                if (moodMaxTokens > 0) moodRequest["maxTokens"] = moodMaxTokens;
                moodRequest["song"] = song;
                moodRequest["lyrics"] = doc;
                moodRequest["trackKey"] = SongKey.TrackKey(track);
                moodRequest["timeoutMs"] = request["timeoutMs"];
                _llmBusy = true;
                _llmStatus = "正在分析情绪…（Pass 1，" + moodModel + "）";
                Log.Write("mood: pass1 asking " + moodModel + " (no cached profile for this song)");
                SendState();
                _engine.Core.GenerateMood(moodRequest, delegate(Dictionary<string, object> result, string error)
                {
                    Dispatcher.BeginInvoke(new Action(delegate
                    {
                        Dictionary<string, object> mood = null;
                        if (error == null && result != null)
                        {
                            object moodRaw;
                            if (result.TryGetValue("mood", out moodRaw))
                                mood = LyricLibrary.SanitizeMood(moodRaw as Dictionary<string, object>);
                            if (mood != null)
                            {
                                string source = Str(result, "source");
                                if (!string.IsNullOrEmpty(source)) mood["source"] = source;
                            }
                        }
                        if (mood != null)
                        {
                            _pendingMood = mood;
                            _pendingMoodAt = NowMs();
                            Log.Write("mood: pass1 done source=" + (Str(result, "source") ?? "?")
                                      + " label=" + MoodLabelOf(mood));
                        }
                        else
                        {
                            Log.Write("mood: pass1 no usable profile (" + (error ?? "bad shape")
                                      + "), generating without one");
                        }
                        BeginAnimation(request, track, model, profile.Id, lines, referencePath);
                    }));
                });
                return;
            }
            BeginAnimation(request, track, model, profile.Id, lines, referencePath);
        }

        /// <summary>把拼好的生成请求发出去（M29 起 Pass 1 之后也走这儿；单段时就是原来的尾段）。</summary>
        private void BeginAnimation(Dictionary<string, object> request, Dictionary<string, object> track,
            string model, string profileId, int lines, string referencePath)
        {
            // M29 C2 · Pass 2 带画像：确认过的画像（Pass 1 新分析 / 缓存复用 / 手改）随请求
            // 原样交给边车，注入 user message 的「已确认的情绪设定」段（palette/sections/
            // motifs/label 四样 + 首行 // MOOD: 要求，v1 §6.6 第 3 步）。null = 单段或这次
            // 没有画像——不注入，M24 行为原样。
            if (_pendingMood != null)
            {
                request["mood"] = _pendingMood;
                Log.Write("mood: pass2 with profile (label=" + MoodLabelOf(_pendingMood) + ")");
            }
            _generatingTrack = track;
            _llmBusy = true;
            _llmStatus = "正在生成…（" + model + "，一般 20–90 秒）";
            Log.Write("llm: provider " + profileId + " keyRequired=" + _llm.KeyRequired(profileId)
                      + " key=" + ((_llm.Key(profileId) ?? "").Length > 0 ? "stored" : "none"));
            Log.Write("llm: asking " + model + " at " + (_llm.Current.Base ?? "") + " ref=" + Path.GetFileName(referencePath)
                      + " lyrics=" + lines + " lines clockHz=" + _engine.ClockHz);
            SendState();
            Toast("已发给 " + model + "，写回来会自动保存并换上", "info");

            _engine.Core.GenerateAnimation(request, delegate(Dictionary<string, object> result, string error)
            {
                // The sidecar answers on a pool thread; the panel lives on the UI thread.
                Dispatcher.BeginInvoke(new Action(delegate { OnAnimationResult(result, error, model, profileId); }));
            });
        }

        /// <summary>
        /// M29：这首歌的专属条目（绑定优先，其次歌名；**绝不拿默认档**——默认动画的画像属于
        /// 它自己那首歌）。画像缓存按歌走，不碰 Resolve 的 D11 优先级。
        /// </summary>
        private LyricEntry FindSongEntry(Dictionary<string, object> track)
        {
            if (_library == null || !_library.Enabled || track == null) return null;
            string trackKey = SongKey.TrackKey(track);
            if (trackKey.Length > 0)
            {
                LyricEntry bound = _library.FindByTrackKey(trackKey);
                if (bound != null && _library.Exists(bound)) return bound;
            }
            string titleKey = SongKey.TitleKey(Str(track, "name"));
            return titleKey.Length > 0 ? _library.FindByTitleKey(titleKey) : null;
        }

        private static string MoodLabelOf(Dictionary<string, object> mood)
        {
            if (mood == null) return "?";
            object label;
            return mood.TryGetValue("label", out label) && label != null
                ? Convert.ToString(label, CultureInfo.InvariantCulture) : "?";
        }

        private static long NowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        // ---------------------------------------------------------------- 动画库视图（M18）

        /// <summary>管理库之前的两条前提：库起来了、并且开着（ini lyric_library=0 时整块只读）。</summary>
        private bool LibraryUsable()
        {
            if (_library == null)
            {
                Toast("动画库没有起来", "warn");
                return false;
            }
            if (!_library.Enabled)
            {
                Toast("动画库关着（ini 里 lyric_library=0）：打开它才能管理", "warn");
                return false;
            }
            return true;
        }

        /// <summary>条目变了之后重挑一次渲染器：正在放的歌立刻跟上，别的歌不动。</summary>
        private void AfterLibraryChange(string why)
        {
            Log.Write("library: " + why);
            if (_now != null) SyncLyricLibrary(_now);
            if (_preview != null) _preview.Ensure();   // M20：导入/改名/移除/生成后补拍或清图
            SendState();
        }

        private LyricEntry FindByFile(string file)
        {
            if (_library == null || string.IsNullOrEmpty(file)) return null;
            foreach (LyricEntry entry in _library.Entries)
                if (string.Equals(entry.File, file, StringComparison.OrdinalIgnoreCase)) return entry;
            return null;
        }

        private string FileOfEntry(string entryId)
        {
            if (_library == null || string.IsNullOrEmpty(entryId)) return null;
            LyricEntry entry = _library.FindById(entryId);
            return entry == null ? null : entry.File;
        }

        /// <summary>绑定（M18）：不带 trackKey 就是「正在放的这首歌」。</summary>
        private void BindLibraryEntry(string entryId, string trackKey)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendState();
                return;
            }
            string key = string.IsNullOrEmpty(trackKey) ? SongKey.TrackKey(_now) : trackKey;
            if (string.IsNullOrEmpty(key))
            {
                Toast("先放一首歌，再从面板上按「绑到这首歌」", "warn");
                return;
            }
            _library.Bind(entryId, key);
            Toast("已绑定：" + entry.File + " ← " + key + "（放到这首歌时自动用上）", "info");
            AfterLibraryChange("bound " + entry.File + " to " + key);
        }

        private void UnbindLibraryEntry(string entryId, string trackKey)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendState();
                return;
            }
            string key = string.IsNullOrEmpty(trackKey) ? SongKey.TrackKey(_now) : trackKey;
            if (string.IsNullOrEmpty(key) || !SongKey.SameKey(entry.TrackKeys, key))
            {
                Toast("这一份没绑着 " + (string.IsNullOrEmpty(key) ? "这首歌" : key), "warn");
                return;
            }
            _library.Unbind(entryId, key);
            Toast("已解绑：" + entry.File + " ✕ " + key, "info");
            AfterLibraryChange("unbound " + entry.File + " from " + key);
        }

        /// <summary>设默认（M18）：没有专属动画的歌都用它；传空 id = 清掉默认，回到内置。</summary>
        private void SetLibraryDefault(string entryId)
        {
            if (!LibraryUsable()) return;
            if (string.IsNullOrEmpty(entryId))
            {
                _library.SetDefault("");
                Toast("默认动画清掉了：没有专属动画的歌回到内置", "info");
                AfterLibraryChange("default cleared (built-in)");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendState();
                return;
            }
            _library.SetDefault(entryId);
            Toast("默认动画：" + entry.File + "（没有专属动画的歌都用它）", "info");
            AfterLibraryChange("default -> " + entry.File);
        }

        private void RenameLibraryEntry(string entryId, string name)
        {
            if (!LibraryUsable()) return;
            if (string.IsNullOrEmpty(name) || name.Trim().Length == 0)
            {
                Toast("名字不能是空的", "warn");
                return;
            }
            string before = FileOfEntry(entryId);
            LyricEntry entry = _library.Rename(entryId, name);
            if (entry == null)
            {
                Toast("改不了：文件不在了，或者这个名字里没有能用的字", "warn");
                SendState();
                return;
            }
            Toast("改名：" + (before ?? "?") + " → " + entry.File, "info");
            AfterLibraryChange("renamed " + (before ?? "?") + " -> " + entry.File);
        }

        private void RemoveLibraryEntry(string entryId)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了", "warn");
                SendState();
                return;
            }
            string file = entry.File;
            if (!_library.Remove(entryId))
            {
                Toast("移不走 " + file + "（可能在别的程序里开着）", "warn");
                SendState();
                return;
            }
            Toast("已移除：lyric\\removed\\" + file + "（文件没删，随时能捞回来）", "info");
            AfterLibraryChange("removed " + file);
        }

        private void ImportLibraryEntry(string path)
        {
            if (!LibraryUsable()) return;
            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "导入一份歌词动画";
                    dialog.Filter = "歌词渲染器 (*.js)|*.js|所有文件 (*.*)|*.*";
                    try { dialog.InitialDirectory = LyricFolder(); } catch (Exception) { }
                    if (dialog.ShowDialog() != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }
            if (!File.Exists(picked))
            {
                Toast("这个文件不在了：" + picked, "warn");
                return;
            }
            LyricEntry entry = _library.Import(picked);
            if (entry == null)
            {
                Toast("导入失败：" + Path.GetFileName(picked), "warn");
                SendState();
                return;
            }
            Toast("已导入：" + entry.File + "（挑一首歌按「绑到这首歌」，或者设为默认）", "info");
            AfterLibraryChange("imported " + entry.File + " from " + Path.GetFileName(picked));
        }

        /// <summary>
        /// 整理索引：按 lyric 文件夹里的 *.js 重扫。条目 id 会重排，所以默认动画按文件名找回来；
        /// 带 track= 头的文件能把绑定带回来，老的（没头）文件本来就没有绑定。
        /// </summary>
        private void RebuildLibrary()
        {
            if (!LibraryUsable()) return;
            int before = _library.Entries.Count;
            string defaultFile = FileOfEntry(_library.DefaultId);
            _library.Rebuild();
            bool restored = false;
            if (!string.IsNullOrEmpty(defaultFile))
            {
                LyricEntry def = FindByFile(defaultFile);
                if (def != null) restored = _library.SetDefault(def.Id);
            }
            _library.Save();
            Log.Write("library: rebuilt " + before + " -> " + _library.Entries.Count + " entries"
                      + (string.IsNullOrEmpty(defaultFile) ? " (no default)"
                         : restored ? " (default " + defaultFile + ")"
                         : " (default " + defaultFile + " is gone)"));
            Toast("整理完了：" + _library.Entries.Count + " 份动画"
                  + (!string.IsNullOrEmpty(defaultFile) && !restored ? "（默认动画那份文件不在了）" : ""), "info");
            if (_preview != null) _preview.Ensure();   // M20：重建换了 id，旧图清掉、按新 id 补拍
            if (_now != null) SyncLyricLibrary(_now); else SendState();
        }

        /// <summary>
        /// 「重新生成」库里的一条（M19）：正在放的就是它 → 直接用内存里的词；否则问边车取词
        /// （`/v1/lyric`，有缓存就直接回）。生成完不打断正在放的歌，见 OnAnimationResult。
        /// </summary>
        private void RegenerateForEntry(string entryId)
        {
            if (_library == null || !_library.Enabled)
            {
                Toast("动画库没启用（lyric_library=0），先把它打开", "warn");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("库里没有这一条（可能刚被移走）", "warn");
                return;
            }

            Dictionary<string, object> track = TrackOfEntry(entry);
            if (track == null)
            {
                Toast("这一条没有绑定任何歌：先放一遍那首歌，再让它写", "warn");
                return;
            }
            if (IsSameSong(track, _now))
            {
                StartGeneration(track, _engine.LyricDoc);     // 正在放的就是它，词就在手边
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：取歌词要它", "warn");
                return;
            }

            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            string title = Str(track, "name") ?? id;
            _llmStatus = "正在取《" + title + "》的歌词…";
            SendState();
            Log.Write("library: regenerate \"" + entry.SongTitle + "\" needs its own lyrics ("
                      + source + ":" + id + ")");
            _engine.Core.ResolveLyric(source, id, TrackIfCurrent(source, id), LyricQsParam(), delegate(Dictionary<string, object> lyric, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (lyric == null || LineCount(lyric) == 0)
                    {
                        _llmStatus = "这首歌还没有歌词，先放一遍再生成"
                                   + (string.IsNullOrEmpty(error) ? "" : "（" + error + "）");
                        Log.Write("library: no lyrics for \"" + entry.SongTitle + "\": " + (error ?? "empty doc"));
                        Toast(_llmStatus, "warn");
                        SendState();
                        return;
                    }
                    StartGeneration(track, lyric);
                }));
            });
        }

        /// <summary>
        /// M29 C1 · 手改画像：面板把整份 mood 发过来，SanitizeMood 收口（越界钳制、缺四样拒收），
        /// 标 source=manual 落库。只改元数据——不重写动画、不动绑定（Pass 2 带画像属 C2）。
        /// </summary>
        private void SetLibraryMood(string entryId, Dictionary<string, object> raw)
        {
            if (!LibraryUsable()) return;
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendState();
                return;
            }
            Dictionary<string, object> mood = LyricLibrary.SanitizeMood(raw);
            if (mood == null)
            {
                Toast("画像没保存：字段不完整（要有情绪词、三个 #rrggbb 色、段落、母题）", "warn");
                return;
            }
            mood["source"] = "manual";
            entry.Mood = mood;
            entry.MoodAt = NowMs();
            _library.Save();
            AfterLibraryChange("mood edited for " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
            Toast("情绪画像已保存：" + MoodLabelOf(mood), "info");
        }

        /// <summary>
        /// M29 C1 · 「重新分析情绪」：对库里一条重跑 Pass 1（v1 §6.6——再生成默认复用画像，
        /// 只有这个按钮重跑）。正在放的就是它 → 用内存里的词；否则问边车取词。手动动作，
        /// 不受 llm_mood_pass=0 限制（那个开关管的是生成时要不要自动带 Pass 1）。
        /// </summary>
        private void ReanalyseLibraryMood(string entryId)
        {
            if (!LibraryUsable()) return;
            if (_llmBusy)
            {
                Toast("上一版还在写，等它回来", "info");
                return;
            }
            LyricEntry entry = _library.FindById(entryId);
            if (entry == null)
            {
                Toast("这一条不在了：按「整理索引」重扫一遍", "warn");
                SendState();
                return;
            }
            Dictionary<string, object> track = TrackOfEntry(entry);
            if (track == null)
            {
                Toast("这一条没有绑定任何歌：先放一遍那首歌，再来重新分析", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            string key = _llm.Key(profile.Id) ?? "";
            if ((profile.Base ?? "").Length == 0)
            {
                Toast("还没填接口地址：设置 → 歌词 → AI 写动画 → 接口", "warn");
                return;
            }
            if ((profile.Model ?? "").Length == 0)
            {
                Toast("还没填模型名：设置 → 歌词 → AI 写动画 → 模型", "warn");
                return;
            }
            if (key.Length == 0 && _llm.KeyRequired(profile.Id))
            {
                Toast("先填密钥（DPAPI 加密存在 data\\llm-keys.dat，不进日志，也不回页面）", "warn");
                return;
            }
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型调用是边车发出去的", "warn");
                return;
            }

            if (IsSameSong(track, _now) && LineCount(_engine.LyricDoc) > 0)
            {
                AskMood(entry, track, _engine.LyricDoc, profile, key);
                return;
            }
            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            _llmStatus = "正在取《" + (Str(track, "name") ?? id) + "》的歌词…";
            SendState();
            Log.Write("mood: reanalyse \"" + entry.SongTitle + "\" needs its own lyrics (" + source + ":" + id + ")");
            _engine.Core.ResolveLyric(source, id, delegate(Dictionary<string, object> lyric, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    if (lyric == null || LineCount(lyric) == 0)
                    {
                        _llmStatus = "这首歌还没有歌词，先放一遍再分析"
                                   + (string.IsNullOrEmpty(error) ? "" : "（" + error + "）");
                        Log.Write("mood: no lyrics for \"" + entry.SongTitle + "\": " + (error ?? "empty doc"));
                        Toast(_llmStatus, "warn");
                        SendState();
                        return;
                    }
                    AskMood(entry, track, lyric, profile, key);
                }));
            });
        }

        /// <summary>发一次 Pass 1 并把画像写回那条库条目（重新分析专用；生成链路走 StartGeneration）。</summary>
        private void AskMood(LyricEntry entry, Dictionary<string, object> track,
            Dictionary<string, object> doc, LlmProfile profile, string key)
        {
            Dictionary<string, object> song = new Dictionary<string, object>();
            song["name"] = Str(track, "name");
            song["singer"] = Str(track, "singer");
            string moodModel = ResolveMoodModel(profile, profile.Model);
            int moodMaxTokens = _engine.Config.GetInt("llm_mood_tokens", 0);
            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = profile.Base ?? "";
            if (key.Length > 0) request["key"] = key;
            request["keyRequired"] = _llm.KeyRequired(profile.Id);
            request["model"] = moodModel;
            if (moodMaxTokens > 0) request["maxTokens"] = moodMaxTokens;
            request["song"] = song;
            request["lyrics"] = doc;
            request["trackKey"] = SongKey.TrackKey(track);
            request["timeoutMs"] = _engine.Config.GetInt("llm_timeout", 300) * 1000;
            _llmBusy = true;
            _llmStatus = "正在重新分析情绪…（Pass 1，" + moodModel + "）";
            Log.Write("mood: reanalyse asking " + moodModel + " for \"" + entry.SongTitle + "\"");
            SendState();
            _engine.Core.GenerateMood(request, delegate(Dictionary<string, object> result, string error)
            {
                Dispatcher.BeginInvoke(new Action(delegate
                {
                    _llmBusy = false;
                    Dictionary<string, object> mood = null;
                    if (error == null && result != null)
                    {
                        object moodRaw;
                        if (result.TryGetValue("mood", out moodRaw))
                            mood = LyricLibrary.SanitizeMood(moodRaw as Dictionary<string, object>);
                        if (mood != null)
                        {
                            string source = Str(result, "source");
                            if (!string.IsNullOrEmpty(source)) mood["source"] = source;
                        }
                    }
                    if (mood == null)
                    {
                        _llmStatus = "没成功：" + (error ?? "边车没有给出可用的画像");
                        Log.Write("mood: reanalyse failed: " + (error ?? "bad shape"));
                        Toast(_llmStatus, "warn");
                        SendState();
                        return;
                    }
                    entry.Mood = mood;
                    entry.MoodAt = NowMs();
                    _library.Save();
                    _llmStatus = "情绪画像已更新：" + MoodLabelOf(mood)
                        + (Str(result, "source") == "heuristic" ? "（启发式回落）" : "（模型分析）");
                    AfterLibraryChange("mood reanalysed for " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
                    Toast(_llmStatus, "info");
                }));
            });
        }

        /// <summary>库条目 -> 一首歌的身份（trackKeys 里第一个 source:id）。</summary>
        private static Dictionary<string, object> TrackOfEntry(LyricEntry entry)
        {
            if (entry == null || entry.TrackKeys == null || entry.TrackKeys.Count == 0) return null;
            string key = entry.TrackKeys[0] ?? "";
            int at = key.IndexOf(':');
            if (at <= 0 || at >= key.Length - 1) return null;
            Dictionary<string, object> track = new Dictionary<string, object>();
            track["source"] = key.Substring(0, at);
            track["id"] = key.Substring(at + 1);
            track["name"] = entry.SongTitle;
            track["singer"] = entry.SongArtist;
            return track;
        }

        /// <summary>两首歌是不是同一首：先比 source:id，没有 id 的（本地/未命名）再看归一化歌名。</summary>
        private static bool IsSameSong(Dictionary<string, object> a, Dictionary<string, object> b)
        {
            if (a == null || b == null) return false;
            string ka = SongKey.TrackKey(a);
            string kb = SongKey.TrackKey(b);
            if (ka.Length > 0 && kb.Length > 0) return string.Equals(ka, kb, StringComparison.OrdinalIgnoreCase);
            string ta = SongKey.TitleKey(Str(a, "name"));
            string tb = SongKey.TitleKey(Str(b, "name"));
            return ta.Length > 0 && string.Equals(ta, tb, StringComparison.Ordinal);
        }

        /// <summary>边车回来了：成功就存文件、换渲染器、把状态推回页面；失败就只留一行原因。</summary>
        private void OnAnimationResult(Dictionary<string, object> result, string error, string model,
            string profileId)
        {
            _llmBusy = false;
            Dictionary<string, object> track = _generatingTrack;
            _generatingTrack = null;
            // M29 C1：Pass 1 画像（或复用的缓存）在这儿随条目落定；失败/单段时是 null。
            Dictionary<string, object> mood = _pendingMood;
            long moodAt = _pendingMoodAt;
            _pendingMood = null;
            _pendingMoodAt = 0;

            if (error != null)
            {
                _llmStatus = "没成功：" + error;
                Log.Write("llm: failed: " + error);
                Toast(_llmStatus, "warn");
                SendState();
                return;
            }

            string script = Str(result, "script");
            if (string.IsNullOrEmpty(script))
            {
                _llmStatus = "没成功：边车没有给出脚本";
                Log.Write("llm: empty script");
                Toast(_llmStatus, "warn");
                SendState();
                return;
            }

            // 边车换过模型（M16.5）：这次用的是另一个名字，档案跟着改，下次直接用它。
            bool retried = false;
            object retriedRaw;
            if (result != null && result.TryGetValue("retried", out retriedRaw) && retriedRaw is bool)
                retried = (bool)retriedRaw;
            string usedModel = Str(result, "usedModel");
            if (retried && !string.IsNullOrEmpty(usedModel)
                && !string.Equals(usedModel, model, StringComparison.Ordinal))
            {
                _llm.SetModel(profileId, usedModel);
                _llmModelEpoch++;
                Log.Write("llm: model now " + usedModel + " (was " + model + ", after retry)");
                model = usedModel;
            }

            List<string> warnings = BuildWarnings(result);
            int ms = Int(result, "ms");
            object usageRaw;
            if (result != null && result.TryGetValue("usage", out usageRaw) && usageRaw is Dictionary<string, object>)
                _llmLastUsage = usageRaw as Dictionary<string, object>;
            else
                _llmLastUsage = null;

            // 这首歌是谁（M19）：文件名、绑定、要不要立刻换上，全看它。
            string songTitle = track == null ? "" : (Str(track, "name") ?? "");
            string songKey = SongKey.TrackKey(track);
            bool live = IsSameSong(track, _now);

            string folder = LyricFolder();
            string file = null;
            LyricEntry entry = null;
            bool libraryOn = _library != null && _library.Enabled;

            if (libraryOn)
            {
                // 同内容不写第二份（M19）：库里已经有一模一样的正文，就把它绑到这首歌上。
                LyricEntry same = _library.FindByScriptHash(LyricLibrary.Sha256OfText(script));
                if (same != null)
                {
                    file = _library.PathOf(same);
                    entry = same;
                    // 同一份脚本两首歌用（M19）：把这首歌也绑上去，下次放它就直接命中。
                    if (songKey.Length > 0) _library.Bind(same.Id, songKey);
                    Log.Write("library: same content, reusing " + same.File
                              + (songKey.Length > 0 ? " (bound " + songKey + ")" : ""));
                }
            }
            if (file == null)
            {
                if (libraryOn)
                {
                    // 文件名就是歌名（`lyric\海阔天空.js`，同名 (2)(3)）；§13.10 默认保留历史版本（lyric_keep_versions=1）。
                    // M24: 提示词版本跟着边车实际用的走（外置 animation-v3 / 归档 animation-v2 / 内置 animation-v1 / mood-template-v1），
                    // 库条目 prompt= 字段存它，方便以后比较同一首歌不同提示词的产出。
                    bool keepVersions = _engine.Config.GetBool("lyric_keep_versions", true);
                    entry = _library.GenerateFile(songTitle, track, script,
                        _engine.Config.Get("llm_hint", ""), _llm.Current.Base ?? "", model,
                        Str(result, "promptVersion") ?? "animation-v1", keepVersions);
                    if (entry == null)
                    {
                        _llmStatus = "没成功：写不进 " + folder;
                        Log.Write("llm: cannot write the generated script into " + folder);
                        Toast(_llmStatus, "warn");
                        SendState();
                        return;
                    }
                    file = _library.PathOf(entry);
                }
                else
                {
                    // 库关着（lyric_library=0）：回到老行为，时间戳文件名，谁也别管。
                    file = Path.Combine(folder, "ai-lyric-"
                        + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".js");
                    try
                    {
                        Directory.CreateDirectory(folder);
                        File.WriteAllText(file, script, new System.Text.UTF8Encoding(false));
                    }
                    catch (Exception ex)
                    {
                        _llmStatus = "写不了 " + file + "：" + ex.Message;
                        Log.Write("llm: cannot write " + file + ": " + ex.Message);
                        Toast(_llmStatus, "warn");
                        SendState();
                        return;
                    }
                }
                if (entry != null)
                {
                    Log.Write("library: generated " + entry.File + " for \"" + entry.SongTitle + "\""
                              + (songKey.Length > 0 ? " (bound " + songKey + ")" : " (not bound: nothing is playing)"));
                }
            }

            // M29 C1：画像进库条目（可显示、可手改、可重新分析）。只是元数据：不改匹配、
            // 不改去重、不碰 D11 优先级；库关着（entry=null）时画像丢弃，老行为不变。
            if (entry != null && mood != null)
            {
                entry.Mood = mood;
                entry.MoodAt = moodAt;
                _library.Save();
                Log.Write("mood: profile attached to " + entry.File + " (label=" + MoodLabelOf(mood) + ")");
            }

            long bytes = new FileInfo(file).Length;
            _engine.Config.Set("llm_last", file);
            _engine.Config.Save();

            string size = (bytes / 1024.0).ToString("F1", CultureInfo.InvariantCulture)
                          + " KB，" + (ms / 1000.0).ToString("F1", CultureInfo.InvariantCulture) + " s";
            if (live)
            {
                if (entry != null)
                {
                    _libraryCurrentId = entry.Id;
                    _libraryMatchedBy = songKey.Length > 0 ? "bound" : "default";
                }
                SyncTaskbarMoodColor();
                _engine.SetLyricLayer(file);   // 写 ini lyric_layer= + 立刻重建表面，页面马上换脚本
                _llmStatus = (retried ? "换了 " + model + " 重试成功；" : "") + "已换上 "
                             + Path.GetFileName(file) + "（" + size + "）";
                Log.Write("llm: applied " + file + " (" + script.Length + " chars, " + bytes + " bytes, "
                          + ms + "ms, model=" + model + ")");
            }
            else
            {
                // 正在放的还是别的歌（M19）：只入库，不打断桌面上的动画。
                _llmStatus = "已存进动画库：" + Path.GetFileName(file)
                             + (songTitle.Length > 0 ? "（放到《" + songTitle + "》时自动用上）" : "");
                Log.Write("llm: stored " + file + " (" + script.Length + " chars, " + bytes + " bytes, "
                          + ms + "ms, model=" + model + ", not playing)");
            }
            if (warnings.Count > 0) Log.Write("llm: warnings " + string.Join("; ", warnings.ToArray()));

            Toast(warnings.Count > 0 ? _llmStatus + "；" + warnings[0] : _llmStatus,
                warnings.Count > 0 ? "warn" : "info");
            if (!string.IsNullOrEmpty(_options.LyricLayer))
                Toast("注意：这次是命令行 --lyric-layer 指定的渲染器，面板换上的要下次启动才生效", "warn");
            if (_preview != null) _preview.Ensure();   // M20：新生成/重写的脚本要重拍缩略图
            SendState();
        }

        // ---------------------------------------------------------------- 模型列表 / 测试连接

        /// <summary>问边车这个接口有哪些模型（GET /models），回来换掉面板里的模型下拉。</summary>
        private void RefreshLlmModels()
        {
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：模型列表是边车去问的", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            if (string.IsNullOrEmpty(profile.Base))
            {
                Toast("先填接口地址，再刷新模型列表", "warn");
                return;
            }
            _llmNote = "正在问 " + profile.Base + " 有哪些模型…";
            SendState();
            string id = profile.Id;
            _engine.Core.PostJson("/v1/llm/models", LlmRequest(profile, null), 40000,
                delegate(Dictionary<string, object> result, string error)
                {
                    // 边车回在池线程上；面板在 UI 线程上。
                    Dispatcher.BeginInvoke(new Action(delegate { OnLlmModels(id, result, error); }));
                });
        }

        private void OnLlmModels(string id, Dictionary<string, object> result, string error)
        {
            if (error != null)
            {
                _llmNote = "没拿到模型列表：" + error;
                Log.Write("llm: models failed: " + error);
                Toast(_llmNote, "warn");
                SendState();
                return;
            }
            List<string> models = StringList(result, "models");
            string warning = Str(result, "warning");
            if (models.Count == 0)
            {
                _llmNote = string.IsNullOrEmpty(warning) ? "接口没有给模型列表，模型名可以手填" : warning;
                Log.Write("llm: no model list for " + id + ": " + _llmNote);
                Toast(_llmNote, "warn");
                SendState();
                return;
            }
            _llm.SetModels(id, models);
            if (string.IsNullOrEmpty(_llm.Profile(id).Model)) _llm.SetModel(id, models[0]);
            _llmNote = "拿到 " + models.Count + " 个模型"
                       + (string.IsNullOrEmpty(warning) ? "" : "（" + warning + "）");
            Log.Write("llm: " + models.Count + " model(s) for " + id
                      + " (" + string.Join(", ", models.GetRange(0, Math.Min(5, models.Count)).ToArray()) + ")");
            Toast(_llmNote, "info");
            SendState();
        }

        /// <summary>测试连接：先 /models 看通不通，再发一次 max_tokens:1 的小请求验证模型名。</summary>
        private void TestLlmConnection()
        {
            if (_engine.Core == null || !_engine.Core.Ready)
            {
                Toast("边车没在跑（要 node.exe）：这个测试是边车去问的", "warn");
                return;
            }
            LlmProfile profile = _llm.Current;
            if (string.IsNullOrEmpty(profile.Base) || string.IsNullOrEmpty(profile.Model))
            {
                Toast("先填接口地址和模型名，再测试连接", "warn");
                return;
            }
            if (_llm.KeyRequired(profile.Id) && string.IsNullOrEmpty(_llm.Key(profile.Id)))
            {
                Toast("这个服务商要密钥：先填一次，再测试连接", "warn");
                return;
            }
            _llmNote = "正在测试 " + profile.Model + "…";
            SendState();
            _engine.Core.PostJson("/v1/llm/test", LlmRequest(profile, profile.Model), 60000,
                delegate(Dictionary<string, object> result, string error)
                {
                    Dispatcher.BeginInvoke(new Action(delegate { OnLlmTest(result, error); }));
                });
        }

        private void OnLlmTest(Dictionary<string, object> result, string error)
        {
            if (error != null)
            {
                _llmNote = "不可用：" + error;
                Log.Write("llm: test failed: " + error);
                Toast(_llmNote, "warn");
                SendState();
                return;
            }
            int ms = Int(result, "ms");
            string model = Str(result, "model") ?? "";
            string warning = Str(result, "warning");
            object verifiedRaw;
            bool verified = !(result != null && result.TryGetValue("verified", out verifiedRaw)
                              && verifiedRaw is bool && !(bool)verifiedRaw);
            _llmNote = verified
                ? "可用（" + ms + " ms）：" + model
                : (string.IsNullOrEmpty(warning) ? "接口可达，模型名未验证" : warning);
            Log.Write("llm: test " + model + " " + (verified ? "ok" : "unverified") + " in " + ms + "ms");
            Toast(_llmNote, verified ? "info" : "warn");
            SendState();
        }

        /// <summary>发给边车的那点东西：base + keyRequired，有 key 才带 key（本地接口没有）。</summary>
        private Dictionary<string, object> LlmRequest(LlmProfile profile, string model)
        {
            Dictionary<string, object> request = new Dictionary<string, object>();
            request["base"] = profile.Base ?? "";
            request["keyRequired"] = _llm.KeyRequired(profile.Id);
            string key = _llm.Key(profile.Id);
            if (!string.IsNullOrEmpty(key)) request["key"] = key;
            if (!string.IsNullOrEmpty(model)) request["model"] = model;
            return request;
        }

        private static List<string> StringList(Dictionary<string, object> data, string key)
        {
            List<string> list = new List<string>();
            object raw;
            if (data == null || !data.TryGetValue(key, out raw) || raw == null) return list;
            if (raw is string) { list.Add((string)raw); return list; }
            System.Collections.IEnumerable sequence = raw as System.Collections.IEnumerable;
            if (sequence == null) return list;
            foreach (object entry in sequence)
            {
                string text = Convert.ToString(entry, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(text)) list.Add(text);
            }
            return list;
        }

        private static int LineCount(Dictionary<string, object> doc)
        {
            object raw;
            if (doc == null || !doc.TryGetValue("lines", out raw) || raw == null) return 0;
            System.Collections.IList list = raw as System.Collections.IList;
            return list == null ? 0 : list.Count;
        }

        private static List<string> BuildWarnings(Dictionary<string, object> result)
        {
            List<string> warnings = new List<string>();
            object raw;
            if (result == null || !result.TryGetValue("warnings", out raw) || raw == null) return warnings;
            if (raw is string) { warnings.Add((string)raw); return warnings; }
            System.Collections.IEnumerable sequence = raw as System.Collections.IEnumerable;
            if (sequence == null) return warnings;
            foreach (object entry in sequence)
            {
                string text = Convert.ToString(entry, CultureInfo.InvariantCulture);
                if (!string.IsNullOrEmpty(text)) warnings.Add(text);
            }
            return warnings;
        }

        /// <summary>Chooses the renderer file; a given `path` skips the dialog (tests).</summary>
        private void PickLyricLayer(string path)
        {
            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "选一个歌词渲染器";
                    dialog.Filter = "歌词渲染器 (*.js)|*.js|所有文件 (*.*)|*.*";
                    try
                    {
                        string folder = LyricFolder();
                        Directory.CreateDirectory(folder);
                        string current = Lyrics.Resolve(_engine.Config.Get("lyric_layer", ""));
                        string currentFolder = string.IsNullOrEmpty(current) ? null : Path.GetDirectoryName(current);
                        dialog.InitialDirectory = currentFolder != null && Directory.Exists(currentFolder)
                            ? currentFolder : folder;
                    }
                    catch (Exception) { }
                    if (dialog.ShowDialog() != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }

            if (!File.Exists(picked))
            {
                Toast("这个文件不在了：" + picked, "warn");
                return;
            }
            UseDefaultRenderer(picked, "import");
            Toast("默认动画：" + Path.GetFileName(picked) + "（没有专属动画的歌都用它）", "info");
            SendState();
        }

        /// <summary>
        /// 用模板做一份: copies the commented template into a folder of the user's own, makes it the
        /// renderer and opens it - so "自定义" starts from something that already works.
        /// </summary>
        private void NewLyricLayerFromTemplate()
        {
            string template = Lyrics.TemplatePath();
            if (!File.Exists(template))
            {
                Toast("找不到模板：" + template, "warn");
                return;
            }
            string folder = LyricFolder();
            string file = Path.Combine(folder, "my-lyric-layer.js");
            try
            {
                Directory.CreateDirectory(folder);
                if (!File.Exists(file)) File.Copy(template, file);
            }
            catch (Exception ex)
            {
                Toast("写不了 " + file + "：" + ex.Message, "warn");
                return;
            }
            UseDefaultRenderer(file, "template");
            // Opening an editor is a visible side effect; --no-dialog means "do not surprise me".
            if (!_options.NoDialog) Native.OpenPath(file);
            Toast("已生成 " + Path.GetFileName(file) + " 并设为渲染器，改完保存就生效", "info");
            SendState();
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
            if (_panelDormant) { _dirtyState = true; _suppressedPushes++; return; }
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "thumb";
            message["id"] = item.Id;
            message["thumb"] = item.Thumb;
            Send(message);
        }

        // M20：一张动画缩略图拍完（成功或失败）——推图 + 让行上的 thumbState 跟上。
        private void OnLyricThumbReady(string id)
        {
            if (!_uiReady) return;
            if (_panelDormant) { _dirtyState = true; _suppressedPushes++; return; }
            SendLyricThumb(id);
            SendState();
        }

        private void SendLyricThumb(string id)
        {
            if (_preview == null) return;
            Dictionary<string, object> state = _preview.StateOf(id);
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "lyricThumb";
            message["id"] = id;
            message["state"] = state["state"];
            message["sha256"] = state["sha256"];
            message["error"] = state["error"];
            message["thumb"] = string.Equals(Convert.ToString(state["state"], CultureInfo.InvariantCulture),
                "ok", StringComparison.Ordinal) ? _preview.DataUriOf(id) : null;
            Send(message);
        }

        /// <summary>面板刚就绪：把已经拍好（或已失败）的缩略图都补推一遍。</summary>
        private void PushLyricThumbs()
        {
            if (_preview == null || _library == null) return;
            foreach (LyricEntry entry in _library.Entries)
            {
                Dictionary<string, object> state = _preview.StateOf(entry.Id);
                string status = Convert.ToString(state["state"], CultureInfo.InvariantCulture);
                if (status == "ok" || status == "failed") SendLyricThumb(entry.Id);
            }
        }

        public void SendState()
        {
            if (!_uiReady) return;
            if (_panelDormant) { _dirtyState = true; _suppressedPushes++; return; }
            Send(BuildState());
        }

        public void SendStatus()
        {
            if (!_uiReady) return;
            if (_panelDormant) { _dirtyStatus = true; _suppressedPushes++; return; }
            Send(BuildStatus());
        }

        private void Toast(string text, string level)
        {
            if (!_uiReady || _panelDormant) return;
            Dictionary<string, object> message = new Dictionary<string, object>();
            message["type"] = "toast";
            message["text"] = text;
            message["level"] = level;
            Send(message);
        }

        /// <summary>Wallpaper Engine scenes were listed as "preview" wallpapers until M27; the
        /// saved one is not in the library any more, so the engine picked a playable replacement.
        /// Say so once - a silent jump to another wallpaper looks like a bug.</summary>
        private void NotifySceneFallback()
        {
            if (string.IsNullOrEmpty(_engine.SceneSwitchedFrom)) return;
            Log.Write("ui: scene fallback notice " + _engine.SceneSwitchedFrom);
            _engine.SceneSwitchedFrom = null;
            string now = _engine.Current == null ? "内置渐变" : "「" + _engine.Current.Title + "」";
            Toast("场景壁纸已不支持，已切换到" + now, "warn");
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
            status["wallpaperAudioMuteReason"] = _engine.WallpaperAudioMuteReason;
            return status;
        }

        private Dictionary<string, object> BuildState()
        {
            List<object> items = new List<object>();
            foreach (WallpaperItem item in _engine.Items)
            {
                WallpaperPlayback pb = _engine.GetWallpaperPlayback(item.Id);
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
                o["speed"] = pb.Speed;
                o["audioOn"] = pb.AudioOn;
                o["volume"] = pb.Volume;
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
            settings["clockHz"] = _engine.ClockHz;       // M25: diagnostics, not on the settings page (§8.2)
            settings["musicTickMs"] = PanelTickMs();
            settings["pauseFullscreen"] = _engine.PauseOnFullscreen;
            settings["pauseMaximized"] = _engine.PauseOnMaximized;
            settings["pauseStopsMusic"] = _engine.PauseStopsMusic;
            string autoPath;
            string autoStatus = Settings.AutostartStatus(out autoPath);
            settings["autostart"] = (autoStatus == "ok");
            settings["autostartStatus"] = autoStatus;
            settings["autostartPath"] = autoPath ?? "";
            settings["mediaKeys"] = _hotkeys != null
                ? _hotkeys.Enabled
                : (!_options.NoMediaKeys && _engine.Config.GetBool("media_keys", true));
            settings["lyrics"] = _engine.LyricsEnabled;
            settings["lyricTopmost"] = _engine.LyricTopmost;
            settings["uiMotion"] = _engine.UiMotion;   // M34: the pause button's state (ini ui_motion)
            settings["windowTransparent"] = _windowTransparent;
            settings["windowAcrylic"] = _windowTransparent ? _windowAcrylicMode : "off";
            settings["windowLayered"] = _useLayered;
            settings["windowRound"] = _windowRound;
            settings["windowInset"] = _windowInset;
            settings["uiWallAccent"] = _engine.Config.GetBool("ui_wall_accent", true);
            settings["lyric"] = LyricPayload();
            settings["lyricQs"] = _lyricQs ?? "";
            settings["lyricSource"] = LyricSourceMode();
            settings["lyricManualIo"] = _engine.Config.GetBool("lyric_manual_io", true);
            settings["downloadEnabled"] = _engine.Config.GetBool("download_enabled", true);
            settings["localSiblingLyrics"] = _engine.Config.GetBool("local_sibling_lyrics", true);
            settings["lyricShadow"] = _engine.Config.GetBool("lyric_shadow", true);
            settings["lyricShadowStrength"] = _engine.Config.GetInt("lyric_shadow_strength", 70);
            settings["taskbarMode"] = _engine.Taskbar.Mode;
            settings["taskbarDynamic"] = _engine.Taskbar.Dynamic;
            settings["taskbarMaxMode"] = _engine.Taskbar.MaxMode;
            settings["taskbarTint"] = _engine.Taskbar.Tint;
            settings["desktopDblClick"] = _engine.DesktopIcons.DoubleClickHide;
            settings["desktopIconsHotkey"] = _hotkeys != null
                ? _hotkeys.DesktopIconsHotkey
                : (_engine.Config.Get("desktop_icons_hotkey", "off") ?? "off");
            settings["desktopIconsVisible"] = _engine.DesktopIcons.IconsVisible;
            settings["desktopIconsAvailable"] = _engine.DesktopIcons.Available;
            settings["iconLayoutAutoRestore"] = _engine.DesktopIcons.AutoRestoreOnTopologyChange;
            settings["iconSnapshots"] = _engine.DesktopIcons.PanelSnapshotsPayload();
            settings["wallpaperAudioEnabled"] = _engine.WallpaperAudioEnabled;
            settings["wallpaperAudioMuteReason"] = _engine.WallpaperAudioMuteReason;
            settings["videoThumbs"] = _engine.VideoThumbsEnabled;
            settings["libraryWatch"] = _engine.LibraryWatchEnabled;
            settings["dragDropImport"] = _engine.Config.GetBool("drag_drop_import", true);

            Dictionary<string, object> state = new Dictionary<string, object>();
            state["type"] = "state";
            state["current"] = _engine.CurrentId;
            state["paused"] = _engine.UserPaused;
            state["items"] = items.ToArray();
            state["folders"] = folders.ToArray();
            state["playlist"] = playlist;
            state["settings"] = settings;
            state["status"] = BuildStatus();
            state["music"] = MusicPayload();
            state["properties"] = PropertiesPayload();
            state["lx"] = LxPayload();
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

        private static double Num(Dictionary<string, object> message, string key)
        {
            object value;
            if (!message.TryGetValue(key, out value) || value == null) return 0;
            if (value is double) return (double)value;
            if (value is int) return (int)value;
            double parsed;
            return double.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture),
                NumberStyles.Float, CultureInfo.InvariantCulture, out parsed) ? parsed : 0;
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

            if (_windowTransparent && !_useLayered)
            {
                HwndSource src = PresentationSource.FromVisual(this) as HwndSource;
                if (src != null && src.CompositionTarget != null)
                    src.CompositionTarget.BackgroundColor = System.Windows.Media.Colors.Transparent;
                Native.TrySetCaptionColor(handle, 0x0014100D);
                _dwmFrameExtended = Native.TryExtendFrameIntoClientArea(handle);
            }
            ApplyWindowBackdrop("init");
            ApplyWindowShape("init");
            InstallCiceroGuard();
            HideGhostCiceroFrames("init");

            // Media keys need a window to post WM_HOTKEY to. The panel window lives for the whole
            // session (closing it only hides), so it is the right home for them.
            string origin = _options.NoMediaKeys ? "--no-media-keys"
                : (_engine.Config.GetBool("media_keys", true) ? null : "media_keys=0 in the ini");
            bool enabled = !_options.NoMediaKeys && _engine.Config.GetBool("media_keys", true);
            _hotkeys = new Hotkeys(enabled, origin);
            _hotkeys.SetDesktopIconsHotkey(_engine.Config.Get("desktop_icons_hotkey", "off"));

            _hotkeySource = System.Windows.Interop.HwndSource.FromHwnd(handle) as System.Windows.Interop.HwndSource;
            if (_hotkeySource != null) _hotkeySource.AddHook(WindowProc);
            _hotkeys.Attach(handle);
        }

        private IntPtr WindowProc(IntPtr hwnd, int message, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            if (message != Hotkeys.WM_HOTKEY) return IntPtr.Zero;

            int id = wParam.ToInt32();
            Log.Write("hotkey: " + Hotkeys.NameOf(id));
            switch (id)
            {
                case Hotkeys.IdPlayPause: ToggleMusic("hotkey"); break;
                case Hotkeys.IdNext: NextTrack("hotkey"); break;
                case Hotkeys.IdPrevious: PreviousTrack("hotkey"); break;
                case Hotkeys.IdDesktopIcons: ToggleDesktopIcons("hotkey"); break;
            }
            handled = true;
            return IntPtr.Zero;
        }

        // ---------------------------------------------------------------- called by the tray too

        public bool DesktopIconsVisible { get { return _engine.DesktopIcons.IconsVisible; } }

        public void ToggleDesktopIcons(string origin)
        {
            bool ok = _engine.DesktopIcons.Toggle(origin);
            if (!ok)
            {
                Toast("找不到桌面图标列表（Explorer 桌面未挂载）", "warn");
                return;
            }
            Toast(_engine.DesktopIcons.IconsVisible ? "桌面图标已显示" : "桌面图标已隐藏", "info");
            SendState();
        }

        /// <summary>Play/pause from anywhere (panel, tray, a media key).</summary>
        public void ToggleMusic(string origin)
        {
            MusicEngine music = _engine.Music;
            music.Toggle();
            Log.Write("music: " + origin + " " + (music.Playing ? "resume" : "pause"));
            SendMusicState();
        }

        /// <summary>The topmost lyric switch from the tray; the panel's setting goes through
        /// the same Engine method, so all entries always agree.</summary>
        public void ToggleLyricTopmost(string from)
        {
            bool on = !_engine.LyricTopmost;
            Log.Write("ui: lyricTopmost " + from + " -> " + on);
            _engine.SetLyricTopmost(on);
            NotifyLyricTopmost();
            SendState();
            SendStatus();
        }

        /// <summary>Turning it on must say the layer hides while the panel is in front,
        /// or the user clicks the switch and thinks nothing happened.</summary>
        private void NotifyLyricTopmost()
        {
            Toast(_engine.LyricTopmost
                ? "歌词置顶：开（悬浮在所有窗口之上；面板在前台时不显示，切到别的窗口才看得到）"
                : "歌词置顶：关（歌词回到桌面壁纸层）", "info");
        }

        public void NextTrack(string origin)
        {
            AdvanceQueue(1, false, origin);
        }

        public void PreviousTrack(string origin)
        {
            AdvanceQueue(-1, false, origin);
        }

        /// <summary>"歌名 - 歌手", or null when nothing is queued.</summary>
        public string MusicTitle
        {
            get
            {
                if (_now == null) return null;
                string name = Str(_now, "name");
                string singer = Str(_now, "singer");
                if (string.IsNullOrEmpty(name)) return singer;
                return string.IsNullOrEmpty(singer) ? name : name + " - " + singer;
            }
        }

        public bool MusicPlaying { get { return _engine.Music.Playing; } }

        /// <summary>Raised whenever the music page's state changes, whatever the panel is showing.</summary>
        public event Action MusicStateChanged;

        /// <summary>Grabs the panel as it is on screen - the WebView2 surface is invisible to WPF rendering.</summary>
        public bool CaptureWindow(string path)
        {
            ResumePanelWebView();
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

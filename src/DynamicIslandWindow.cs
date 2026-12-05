using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace PenguinWall
{
    internal sealed class IslandMusicSnapshot
    {
        public string Title = "";
        public string Subtitle = "";
        public string CoverUrl = "";
        public string FallbackCoverPath = "";
        public bool Playing;
        public bool HasTrack;
        public double PositionMs;
        public double DurationMs;
    }

    internal sealed class IslandQuickGroup
    {
        public string Id = "";
        public string Name = "";
        public int Count;
    }

    /// <summary>
    /// §3.4B Single pre-allocated transparent GPU window for the top Dynamic Island.
    /// Hosts three visual shells (Sliver / Compact / Expanded) inside a fixed 540x324 canvas,
    /// animating exclusively via RenderTransform and Opacity at 60fps (never animating Window Width/Height).
    /// </summary>
    internal sealed class DynamicIslandWindow : Window
    {
        private readonly Grid _root;
        private readonly Border _sliverShell;
        private readonly Border _sliverAccentBar;
        private readonly ScaleTransform _sliverScale;
        private readonly TranslateTransform _sliverTranslate;

        private readonly Border _compactShell;
        private readonly ScaleTransform _compactScale;
        private readonly TranslateTransform _compactTranslate;
        private readonly Border _compactCoverBox;
        private readonly TextBlock _compactCoverFallback;
        private readonly TextBlock _compactPrimaryText;
        private readonly TextBlock _compactSecondaryText;
        private readonly Border[] _compactBars = new Border[4];
        private readonly ScaleTransform[] _compactBarScales = new ScaleTransform[4];

        private readonly Border _expandedShell;
        private readonly ScaleTransform _expandedScale;
        private readonly TranslateTransform _expandedTranslate;
        private readonly Border _expandedCoverBox;
        private readonly TextBlock _expandedCoverFallback;
        private readonly TextBlock _expandedTitleText;
        private readonly TextBlock _expandedSubtitleText;
        private readonly TextBlock _expandedClockText;
        private readonly Border _expandedProgressFill;
        private readonly ScaleTransform _expandedProgressScale;
        private readonly Button _btnPrev;
        private readonly Button _btnPlayPause;
        private readonly Button _btnNext;
        private readonly Button _btnPin;
        private readonly Button _btnClose;
        private readonly Button _btnIconsToggle;
        private readonly Button _btnPanel;
        private readonly StackPanel _quickGroupsPanel;
        private readonly TextBlock _stashHeaderText;
        private readonly Border _dragAllPill;
        private readonly Button _btnClearStash;
        private readonly Border _stashDropZone;
        private readonly ScrollViewer _stashScroll;
        private readonly StackPanel _stashRow;
        private readonly TextBlock _stashEmptyHint;

        private readonly DispatcherTimer _hoverExpandTimer;
        private readonly DispatcherTimer _collapseDelayTimer;
        private readonly DispatcherTimer _dragLeaveGraceTimer;

        private Color _accent = Color.FromRgb(92, 225, 230);
        private int _opacityPct = 78;
        private bool _motion = true;
        private bool _hoverExpand = true;
        private bool _iconsVisible = true;
        private bool _pinned;
        private bool _expandedRequested;
        private IslandVisualMode _visualMode = IslandVisualMode.Hidden;
        private IslandVisualMode _baseMode = IslandVisualMode.Compact;

        private string _clockText = DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture);
        private string _dateText = DateTime.Now.ToString("MM/dd", CultureInfo.InvariantCulture);
        private IslandMusicSnapshot _music = new IslandMusicSnapshot();
        private List<IslandQuickGroup> _groups = new List<IslandQuickGroup>();
        private List<string> _stash = new List<string>();
        private string _loadedCoverKey = "";
        private ImageBrush _loadedCoverBrush;

        private int _animGen;
        private Storyboard _activeStoryboard;
        private bool _draggingOut;
        private bool _menuOpen;
        private bool _dragOverActive;
        private bool _tilePressed;
        private bool _dragAllPressed;
        private string _dragTilePath = "";
        private Border _dragTileEl;
        private POINT _pressPx;

        public event Action ExpandStateChanged;
        public event Action<string[]> FilesDropped;
        public event Action<string> RemoveStashRequested;
        public event Action ClearStashRequested;
        public event Action PlayPauseRequested;
        public event Action PrevTrackRequested;
        public event Action NextTrackRequested;
        public event Action ToggleIconsRequested;
        public event Action<string> OpenShelfGroupRequested;
        public event Action<string> OpenPanelRequested;
        public event Action<string, string> Notice;

        public DynamicIslandWindow()
        {
            Title = "PenguinWallDynamicIsland";
            Width = DynamicIslandPolicy.StageWidth;
            Height = DynamicIslandPolicy.StageHeight;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ShowInTaskbar = false;
            ShowActivated = false;
            ResizeMode = ResizeMode.NoResize;
            Topmost = true;
            AllowDrop = true;
            WindowStartupLocation = WindowStartupLocation.Manual;

            _hoverExpandTimer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher);
            _hoverExpandTimer.Interval = TimeSpan.FromMilliseconds(160);
            _hoverExpandTimer.Tick += delegate
            {
                _hoverExpandTimer.Stop();
                if (_hoverExpand && _visualMode != IslandVisualMode.Expanded && _visualMode != IslandVisualMode.Hidden)
                {
                    RequestExpand(false);
                }
            };

            _collapseDelayTimer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher);
            _collapseDelayTimer.Interval = TimeSpan.FromMilliseconds(420);
            _collapseDelayTimer.Tick += delegate
            {
                _collapseDelayTimer.Stop();
                TryAutoCollapse();
            };

            _dragLeaveGraceTimer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher);
            _dragLeaveGraceTimer.Interval = TimeSpan.FromMilliseconds(220);
            _dragLeaveGraceTimer.Tick += delegate
            {
                _dragLeaveGraceTimer.Stop();
                _dragOverActive = false;
                UpdateDropZoneHighlight(false);
                ScheduleCollapseCheck();
            };

            _root = new Grid();
            _root.Width = DynamicIslandPolicy.StageWidth;
            _root.Height = DynamicIslandPolicy.StageHeight;
            _root.Background = null;

            // 1) Sliver shell (8..12px貼顶微光胶囊，最大化窗口防遮挡标签页)
            _sliverScale = new ScaleTransform(1.0, 1.0);
            _sliverTranslate = new TranslateTransform(0.0, 0.0);
            TransformGroup sliverTg = new TransformGroup();
            sliverTg.Children.Add(_sliverScale);
            sliverTg.Children.Add(_sliverTranslate);

            _sliverShell = new Border();
            _sliverShell.Width = DynamicIslandPolicy.SliverWidth;
            _sliverShell.Height = DynamicIslandPolicy.SliverHeight;
            _sliverShell.HorizontalAlignment = HorizontalAlignment.Center;
            _sliverShell.VerticalAlignment = VerticalAlignment.Top;
            _sliverShell.Margin = new Thickness(0, 0, 0, 0);
            _sliverShell.CornerRadius = new CornerRadius(0, 0, 7, 7);
            _sliverShell.BorderThickness = new Thickness(1, 0, 1, 1);
            _sliverShell.RenderTransformOrigin = new Point(0.5, 0.0);
            _sliverShell.RenderTransform = sliverTg;
            _sliverShell.Cursor = Cursors.Hand;
            _sliverShell.AllowDrop = true;
            _sliverShell.Visibility = Visibility.Collapsed;
            _sliverShell.Opacity = 0.0;
            _sliverShell.ToolTip = "点击或悬停展开企鹅灵动岛";

            _sliverAccentBar = new Border();
            _sliverAccentBar.Width = 62;
            _sliverAccentBar.Height = 3;
            _sliverAccentBar.CornerRadius = new CornerRadius(1.5);
            _sliverAccentBar.HorizontalAlignment = HorizontalAlignment.Center;
            _sliverAccentBar.VerticalAlignment = VerticalAlignment.Center;
            _sliverShell.Child = _sliverAccentBar;

            // 2) Compact shell (280x38 常态灵动岛：迷你封面 + 时钟 + 歌名/日期 + 4 柱律动)
            _compactScale = new ScaleTransform(1.0, 1.0);
            _compactTranslate = new TranslateTransform(0.0, 0.0);
            TransformGroup compactTg = new TransformGroup();
            compactTg.Children.Add(_compactScale);
            compactTg.Children.Add(_compactTranslate);

            _compactShell = new Border();
            _compactShell.Width = DynamicIslandPolicy.CompactWidth;
            _compactShell.Height = DynamicIslandPolicy.CompactHeight;
            _compactShell.HorizontalAlignment = HorizontalAlignment.Center;
            _compactShell.VerticalAlignment = VerticalAlignment.Top;
            _compactShell.Margin = new Thickness(0, 6, 0, 0);
            _compactShell.CornerRadius = new CornerRadius(19);
            _compactShell.BorderThickness = new Thickness(1.1);
            _compactShell.Padding = new Thickness(8, 5, 10, 5);
            _compactShell.RenderTransformOrigin = new Point(0.5, 0.0);
            _compactShell.RenderTransform = compactTg;
            _compactShell.Cursor = Cursors.Hand;
            _compactShell.AllowDrop = true;
            _compactShell.Visibility = Visibility.Collapsed;
            _compactShell.Opacity = 0.0;

            Grid compactGrid = new Grid();
            compactGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            compactGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            compactGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _compactCoverBox = new Border();
            _compactCoverBox.Width = 24;
            _compactCoverBox.Height = 24;
            _compactCoverBox.CornerRadius = new CornerRadius(12);
            _compactCoverBox.BorderThickness = new Thickness(1);
            _compactCoverBox.VerticalAlignment = VerticalAlignment.Center;
            _compactCoverFallback = new TextBlock
            {
                Text = "♪",
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            _compactCoverBox.Child = _compactCoverFallback;
            Grid.SetColumn(_compactCoverBox, 0);
            compactGrid.Children.Add(_compactCoverBox);

            StackPanel compactMid = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(9, 0, 8, 0)
            };
            _compactPrimaryText = new TextBlock
            {
                Text = _clockText,
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                VerticalAlignment = VerticalAlignment.Center,
                Effect = ShelfTheme.CreateTextShadow()
            };
            _compactSecondaryText = new TextBlock
            {
                Text = " · " + _dateText,
                FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.FromRgb(205, 216, 228)),
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 148
            };
            compactMid.Children.Add(_compactPrimaryText);
            compactMid.Children.Add(_compactSecondaryText);
            Grid.SetColumn(compactMid, 1);
            compactGrid.Children.Add(compactMid);

            StackPanel barsHost = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center,
                Height = 16
            };
            for (int i = 0; i < 4; i++)
            {
                ScaleTransform bst = new ScaleTransform(1.0, 0.22);
                _compactBarScales[i] = bst;
                Border bar = new Border
                {
                    Width = 3,
                    Height = 16,
                    CornerRadius = new CornerRadius(1.5),
                    Margin = new Thickness(i == 0 ? 0 : 2.5, 0, 0, 0),
                    VerticalAlignment = VerticalAlignment.Bottom,
                    RenderTransformOrigin = new Point(0.5, 1.0),
                    RenderTransform = bst
                };
                _compactBars[i] = bar;
                barsHost.Children.Add(bar);
            }
            Grid.SetColumn(barsHost, 2);
            compactGrid.Children.Add(barsHost);
            _compactShell.Child = compactGrid;

            // 3) Expanded shell (512x278 展开大岛：音乐控台 + 快捷入口 + 文件临时中转搁板)
            _expandedScale = new ScaleTransform(1.0, 1.0);
            _expandedTranslate = new TranslateTransform(0.0, 0.0);
            TransformGroup expandedTg = new TransformGroup();
            expandedTg.Children.Add(_expandedScale);
            expandedTg.Children.Add(_expandedTranslate);

            _expandedShell = new Border();
            _expandedShell.Width = DynamicIslandPolicy.ExpandedWidth;
            _expandedShell.Height = DynamicIslandPolicy.ExpandedHeight;
            _expandedShell.HorizontalAlignment = HorizontalAlignment.Center;
            _expandedShell.VerticalAlignment = VerticalAlignment.Top;
            _expandedShell.Margin = new Thickness(0, 6, 0, 0);
            _expandedShell.CornerRadius = new CornerRadius(22);
            _expandedShell.BorderThickness = new Thickness(1.2);
            _expandedShell.Padding = new Thickness(14, 12, 14, 12);
            _expandedShell.RenderTransformOrigin = new Point(0.5, 0.0);
            _expandedShell.RenderTransform = expandedTg;
            _expandedShell.AllowDrop = true;
            _expandedShell.Visibility = Visibility.Collapsed;
            _expandedShell.Opacity = 0.0;

            Grid expLayout = new Grid();
            expLayout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            expLayout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            expLayout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            // Top Row: Cover + Title/Progress + Transport + Clock/Pin/Close
            Grid topRow = new Grid { Margin = new Thickness(0, 0, 0, 9) };
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            topRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _expandedCoverBox = new Border
            {
                Width = 46,
                Height = 46,
                CornerRadius = new CornerRadius(12),
                BorderThickness = new Thickness(1),
                VerticalAlignment = VerticalAlignment.Center
            };
            _expandedCoverFallback = new TextBlock
            {
                Text = "♫",
                FontSize = 18,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            _expandedCoverBox.Child = _expandedCoverFallback;
            Grid.SetColumn(_expandedCoverBox, 0);
            topRow.Children.Add(_expandedCoverBox);

            StackPanel trackInfo = new StackPanel
            {
                Orientation = Orientation.Vertical,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(10, 0, 10, 0)
            };
            _expandedTitleText = new TextBlock
            {
                Text = "企鹅灵动岛 · 就绪",
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                TextTrimming = TextTrimming.CharacterEllipsis,
                Effect = ShelfTheme.CreateTextShadow()
            };
            _expandedSubtitleText = new TextBlock
            {
                Text = "未播放歌曲 · 可直接拖入暂存文件",
                FontSize = 11.2,
                Foreground = new SolidColorBrush(Color.FromRgb(186, 200, 214)),
                TextTrimming = TextTrimming.CharacterEllipsis,
                Margin = new Thickness(0, 2, 0, 5)
            };
            Border progTrack = new Border
            {
                Height = 3,
                CornerRadius = new CornerRadius(1.5),
                Background = new SolidColorBrush(Color.FromArgb(48, 255, 255, 255)),
                ClipToBounds = true
            };
            _expandedProgressScale = new ScaleTransform(0.0, 1.0);
            _expandedProgressFill = new Border
            {
                Height = 3,
                CornerRadius = new CornerRadius(1.5),
                RenderTransformOrigin = new Point(0.0, 0.5),
                RenderTransform = _expandedProgressScale
            };
            progTrack.Child = _expandedProgressFill;
            trackInfo.Children.Add(_expandedTitleText);
            trackInfo.Children.Add(_expandedSubtitleText);
            trackInfo.Children.Add(progTrack);
            Grid.SetColumn(trackInfo, 1);
            topRow.Children.Add(trackInfo);

            StackPanel topRight = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };
            _btnPrev = MakeChipButton("◄◄", "上一首", delegate { if (PrevTrackRequested != null) PrevTrackRequested(); });
            _btnPlayPause = MakeChipButton("▶", "播放 / 暂停", delegate { if (PlayPauseRequested != null) PlayPauseRequested(); });
            _btnNext = MakeChipButton("►►", "下一首", delegate { if (NextTrackRequested != null) NextTrackRequested(); });
            _expandedClockText = new TextBlock
            {
                Text = _clockText,
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(226, 234, 244)),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(7, 0, 6, 0)
            };
            _btnPin = MakeChipButton("钉", "固定展开大岛", delegate
            {
                _pinned = !_pinned;
                UpdatePinVisual();
            });
            _btnClose = MakeChipButton("×", "收起灵动岛", delegate
            {
                _pinned = false;
                UpdatePinVisual();
                CollapseNow();
            });
            topRight.Children.Add(_btnPrev);
            topRight.Children.Add(_btnPlayPause);
            topRight.Children.Add(_btnNext);
            topRight.Children.Add(_expandedClockText);
            topRight.Children.Add(_btnPin);
            topRight.Children.Add(_btnClose);
            Grid.SetColumn(topRight, 2);
            topRow.Children.Add(topRight);
            Grid.SetRow(topRow, 0);
            expLayout.Children.Add(topRow);

            // Middle Row: Quick Shelf Chips + Desktop Icons Toggle + Panel Shortcut
            ScrollViewer quickScroll = new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden,
                VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                Margin = new Thickness(0, 0, 0, 9)
            };
            StackPanel quickRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            _btnIconsToggle = MakeChipButton("隐藏图标", "显隐桌面原生图标", delegate
            {
                if (ToggleIconsRequested != null) ToggleIconsRequested();
            });
            _btnPanel = MakeChipButton("控制面板", "打开企鹅壁纸控制面板", delegate
            {
                if (OpenPanelRequested != null) OpenPanelRequested("panel");
            });
            quickRow.Children.Add(_btnIconsToggle);
            quickRow.Children.Add(_btnPanel);
            Border divider = new Border
            {
                Width = 1,
                Height = 16,
                Margin = new Thickness(4, 0, 6, 0),
                Background = new SolidColorBrush(Color.FromArgb(60, 255, 255, 255))
            };
            quickRow.Children.Add(divider);
            _quickGroupsPanel = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            quickRow.Children.Add(_quickGroupsPanel);
            quickScroll.Content = quickRow;
            Grid.SetRow(quickScroll, 1);
            expLayout.Children.Add(quickScroll);

            // Bottom Zone: Temporary File Stash Shelf (CF_HDROP drag-in & drag-out)
            _stashDropZone = new Border
            {
                CornerRadius = new CornerRadius(14),
                BorderThickness = new Thickness(1),
                Padding = new Thickness(10, 8, 10, 8),
                AllowDrop = true
            };

            Grid stashGrid = new Grid();
            stashGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            stashGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            DockPanel stashBar = new DockPanel { Margin = new Thickness(0, 0, 0, 6) };
            StackPanel stashOps = new StackPanel { Orientation = Orientation.Horizontal };
            DockPanel.SetDock(stashOps, Dock.Right);

            _dragAllPill = new Border
            {
                CornerRadius = new CornerRadius(8),
                BorderThickness = new Thickness(1),
                Padding = new Thickness(8, 2, 8, 2),
                Margin = new Thickness(0, 0, 5, 0),
                Cursor = Cursors.Hand,
                ToolTip = "按住并拖动到外部软件 / 桌面 / 文件夹，一次性拖出全部暂存文件"
            };
            _dragAllPill.Child = new TextBlock
            {
                Text = "拖出全部",
                FontSize = 11,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White
            };
            HookDragAllHandlers();

            _btnClearStash = MakeChipButton("清空", "清空中转搁板引用（不删磁盘原文件）", delegate
            {
                if (ClearStashRequested != null) ClearStashRequested();
            });
            _btnClearStash.Margin = new Thickness(0);

            stashOps.Children.Add(_dragAllPill);
            stashOps.Children.Add(_btnClearStash);
            stashBar.Children.Add(stashOps);

            _stashHeaderText = new TextBlock
            {
                Text = "文件中转搁板 · 0 项（仅引用，不删原文件）",
                FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.FromRgb(205, 218, 232)),
                VerticalAlignment = VerticalAlignment.Center
            };
            stashBar.Children.Add(_stashHeaderText);
            Grid.SetRow(stashBar, 0);
            stashGrid.Children.Add(stashBar);

            Grid stashBody = new Grid();
            _stashEmptyHint = new TextBlock
            {
                Text = "把任意文件/文件夹拖到这里临时中转，再直接拖给微信、浏览器、剪映或任意文件夹",
                FontSize = 11.5,
                Foreground = new SolidColorBrush(Color.FromRgb(176, 192, 210)),
                TextWrapping = TextWrapping.Wrap,
                TextAlignment = TextAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(14, 0, 14, 0)
            };
            _stashScroll = new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                Visibility = Visibility.Collapsed
            };
            _stashScroll.PreviewMouseWheel += delegate(object s, MouseWheelEventArgs we)
            {
                _stashScroll.ScrollToHorizontalOffset(_stashScroll.HorizontalOffset - we.Delta * 0.5);
                we.Handled = true;
            };
            _stashRow = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center
            };
            _stashScroll.Content = _stashRow;
            stashBody.Children.Add(_stashEmptyHint);
            stashBody.Children.Add(_stashScroll);
            Grid.SetRow(stashBody, 1);
            stashGrid.Children.Add(stashBody);

            _stashDropZone.Child = stashGrid;
            Grid.SetRow(_stashDropZone, 2);
            expLayout.Children.Add(_stashDropZone);

            _expandedShell.Child = expLayout;

            _root.Children.Add(_sliverShell);
            _root.Children.Add(_compactShell);
            _root.Children.Add(_expandedShell);
            Content = _root;

            BuildContextMenus();
            WireInteractionHandlers();
            RefreshVisualTheme();
            RebuildQuickGroups();
            RebuildStashTiles();
        }

        public IslandVisualMode VisualMode
        {
            get { return _visualMode; }
        }

        public bool ExpandedRequested
        {
            get { return _expandedRequested; }
        }

        public void SyncWorkArea(Rect workArea)
        {
            Point pt = DynamicIslandPolicy.ComputeStageTopLeft(workArea, Width, Height);
            if (Math.Abs(Left - pt.X) > 0.5) Left = pt.X;
            if (Math.Abs(Top - pt.Y) > 0.5) Top = pt.Y;
        }

        public void ApplyAppearance(Color accent, int opacityPct, bool motion, bool hoverExpand)
        {
            _accent = accent;
            _opacityPct = DynamicIslandPolicy.ClampOpacity(opacityPct);
            _motion = motion;
            _hoverExpand = hoverExpand;
            RefreshVisualTheme();
            RebuildQuickGroups();
            RebuildStashTiles();
        }

        public void UpdateClock(string hhmm, string mmdd)
        {
            _clockText = hhmm ?? _clockText;
            _dateText = mmdd ?? _dateText;
            _expandedClockText.Text = _clockText;
            RefreshCompactLabels();
        }

        public void UpdateMusic(IslandMusicSnapshot music)
        {
            _music = music ?? new IslandMusicSnapshot();
            _expandedTitleText.Text = _music.HasTrack && !string.IsNullOrEmpty(_music.Title)
                ? _music.Title
                : "企鹅灵动岛 · 就绪";
            _expandedSubtitleText.Text = _music.HasTrack
                ? (string.IsNullOrEmpty(_music.Subtitle) ? (_music.Playing ? "正在播放" : "已暂停") : _music.Subtitle)
                : (_stash.Count > 0 ? "中转搁板暂存 " + _stash.Count + " 项 · 拖出即可使用" : "未播放歌曲 · 可拖入任意文件临时中转");
            _btnPlayPause.Content = _music.Playing ? "❚❚" : "▶";
            UpdateProgressBar(_music.PositionMs, _music.DurationMs);
            RefreshCompactLabels();
            UpdateCoverArt();
        }

        public void UpdateProgressAndBars(double positionMs, double durationMs, double[] bars4, bool playing)
        {
            UpdateProgressBar(positionMs, durationMs);
            if (_visualMode != IslandVisualMode.Compact) return;
            for (int i = 0; i < 4; i++)
            {
                double v = (!playing || !_motion || bars4 == null || i >= bars4.Length) ? 0.22 : bars4[i];
                if (v < 0.16) v = 0.16;
                if (v > 1.0) v = 1.0;
                _compactBarScales[i].ScaleY = v;
            }
        }

        public void UpdateDesktopIconsVisible(bool visible)
        {
            _iconsVisible = visible;
            _btnIconsToggle.Content = visible ? "隐藏图标" : "显示图标";
        }

        public void UpdateQuickGroups(List<IslandQuickGroup> groups)
        {
            _groups = groups ?? new List<IslandQuickGroup>();
            RebuildQuickGroups();
        }

        public void UpdateStash(List<string> stash)
        {
            _stash = stash != null ? new List<string>(stash) : new List<string>();
            RebuildStashTiles();
            UpdateMusic(_music);
        }

        public void SetModes(IslandVisualMode baseMode, IslandVisualMode targetMode)
        {
            _baseMode = baseMode;
            if (targetMode == IslandVisualMode.Hidden)
            {
                _expandedRequested = false;
                _pinned = false;
                UpdatePinVisual();
                HideAllImmediate();
                return;
            }
            if (targetMode != IslandVisualMode.Expanded)
            {
                _expandedRequested = false;
            }
            if (!IsVisible) Show();
            TransitionTo(targetMode, !_motion);
        }

        public void RequestExpand(bool pin)
        {
            if (pin) _pinned = true;
            UpdatePinVisual();
            if (!_expandedRequested)
            {
                _expandedRequested = true;
                if (ExpandStateChanged != null) ExpandStateChanged();
            }
            if (!IsVisible) Show();
            TransitionTo(IslandVisualMode.Expanded, !_motion);
        }

        public void CollapseNow()
        {
            _hoverExpandTimer.Stop();
            _collapseDelayTimer.Stop();
            _pinned = false;
            UpdatePinVisual();
            if (_expandedRequested)
            {
                _expandedRequested = false;
                if (ExpandStateChanged != null) ExpandStateChanged();
            }
            if (_baseMode == IslandVisualMode.Hidden)
            {
                HideAllImmediate();
            }
            else
            {
                TransitionTo(_baseMode, !_motion);
            }
        }

        private void HideAllImmediate()
        {
            _animGen++;
            if (_activeStoryboard != null)
            {
                _activeStoryboard.Stop();
                _activeStoryboard = null;
            }
            _hoverExpandTimer.Stop();
            _collapseDelayTimer.Stop();
            _visualMode = IslandVisualMode.Hidden;
            _sliverShell.Visibility = Visibility.Collapsed;
            _compactShell.Visibility = Visibility.Collapsed;
            _expandedShell.Visibility = Visibility.Collapsed;
            if (IsVisible) Hide();
        }

        private void TransitionTo(IslandVisualMode target, bool immediate)
        {
            if (target == IslandVisualMode.Hidden)
            {
                HideAllImmediate();
                return;
            }
            if (_visualMode == target && IsShellVisible(target)) return;

            _animGen++;
            int gen = _animGen;
            if (_activeStoryboard != null)
            {
                _activeStoryboard.Stop();
                _activeStoryboard = null;
            }

            IslandVisualMode prev = _visualMode;
            _visualMode = target;

            if (immediate)
            {
                ApplyShellImmediate(target);
                return;
            }

            Storyboard sb = new Storyboard();
            Timeline.SetDesiredFrameRate(sb, 60);

            // Hide any non-target, non-previous shell immediately
            if (prev != IslandVisualMode.Sliver && target != IslandVisualMode.Sliver)
            {
                _sliverShell.Visibility = Visibility.Collapsed;
                _sliverShell.Opacity = 0.0;
            }
            if (prev != IslandVisualMode.Compact && target != IslandVisualMode.Compact)
            {
                _compactShell.Visibility = Visibility.Collapsed;
                _compactShell.Opacity = 0.0;
            }
            if (prev != IslandVisualMode.Expanded && target != IslandVisualMode.Expanded)
            {
                _expandedShell.Visibility = Visibility.Collapsed;
                _expandedShell.Opacity = 0.0;
            }

            Duration outDur = new Duration(TimeSpan.FromMilliseconds(150));
            CubicEase outEase = new CubicEase { EasingMode = EasingMode.EaseIn };
            if (prev != IslandVisualMode.Hidden && prev != target)
            {
                FrameworkElement oldShell = ShellOf(prev);
                ScaleTransform oldScale = ScaleOf(prev);
                AddAnim(sb, oldShell, "Opacity", oldShell.Opacity, 0.0, outDur, outEase, 0);
                AddAnim(sb, oldScale, ScaleTransform.ScaleXProperty, oldScale.ScaleX, prev == IslandVisualMode.Expanded ? 0.72 : 0.88, outDur, outEase, 0);
                AddAnim(sb, oldScale, ScaleTransform.ScaleYProperty, oldScale.ScaleY, prev == IslandVisualMode.Expanded ? 0.65 : 0.88, outDur, outEase, 0);
            }

            FrameworkElement nextShell = ShellOf(target);
            ScaleTransform nextScale = ScaleOf(target);
            TranslateTransform nextTrans = TranslateOf(target);
            nextShell.Visibility = Visibility.Visible;

            double startSx = target == IslandVisualMode.Expanded ? 0.68 : 0.88;
            double startSy = target == IslandVisualMode.Expanded ? 0.42 : 0.82;
            double startDy = target == IslandVisualMode.Expanded ? -8.0 : -4.0;
            nextShell.Opacity = 0.0;
            nextScale.ScaleX = startSx;
            nextScale.ScaleY = startSy;
            nextTrans.Y = startDy;

            Duration inDur = new Duration(TimeSpan.FromMilliseconds(target == IslandVisualMode.Expanded ? 240 : 190));
            BackEase inEase = new BackEase
            {
                Amplitude = target == IslandVisualMode.Expanded ? 0.20 : 0.14,
                EasingMode = EasingMode.EaseOut
            };
            AddAnim(sb, nextShell, "Opacity", 0.0, 1.0, inDur, new CubicEase { EasingMode = EasingMode.EaseOut }, 20);
            AddAnim(sb, nextScale, ScaleTransform.ScaleXProperty, startSx, 1.0, inDur, inEase, 20);
            AddAnim(sb, nextScale, ScaleTransform.ScaleYProperty, startSy, 1.0, inDur, inEase, 20);
            AddAnim(sb, nextTrans, TranslateTransform.YProperty, startDy, 0.0, inDur, inEase, 20);

            sb.Completed += delegate
            {
                if (gen != _animGen) return;
                ApplyShellImmediate(target);
            };
            _activeStoryboard = sb;
            sb.Begin();
        }

        private void ApplyShellImmediate(IslandVisualMode target)
        {
            _sliverShell.Visibility = target == IslandVisualMode.Sliver ? Visibility.Visible : Visibility.Collapsed;
            _compactShell.Visibility = target == IslandVisualMode.Compact ? Visibility.Visible : Visibility.Collapsed;
            _expandedShell.Visibility = target == IslandVisualMode.Expanded ? Visibility.Visible : Visibility.Collapsed;

            ResetShellTransform(_sliverShell, _sliverScale, _sliverTranslate, target == IslandVisualMode.Sliver);
            ResetShellTransform(_compactShell, _compactScale, _compactTranslate, target == IslandVisualMode.Compact);
            ResetShellTransform(_expandedShell, _expandedScale, _expandedTranslate, target == IslandVisualMode.Expanded);
        }

        private static void ResetShellTransform(Border shell, ScaleTransform st, TranslateTransform tt, bool active)
        {
            shell.BeginAnimation(OpacityProperty, null);
            st.BeginAnimation(ScaleTransform.ScaleXProperty, null);
            st.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            tt.BeginAnimation(TranslateTransform.YProperty, null);
            shell.Opacity = active ? 1.0 : 0.0;
            st.ScaleX = 1.0;
            st.ScaleY = 1.0;
            tt.Y = 0.0;
        }

        private bool IsShellVisible(IslandVisualMode mode)
        {
            FrameworkElement el = ShellOf(mode);
            return el != null && el.Visibility == Visibility.Visible && IsVisible;
        }

        private FrameworkElement ShellOf(IslandVisualMode mode)
        {
            if (mode == IslandVisualMode.Sliver) return _sliverShell;
            if (mode == IslandVisualMode.Compact) return _compactShell;
            return _expandedShell;
        }

        private ScaleTransform ScaleOf(IslandVisualMode mode)
        {
            if (mode == IslandVisualMode.Sliver) return _sliverScale;
            if (mode == IslandVisualMode.Compact) return _compactScale;
            return _expandedScale;
        }

        private TranslateTransform TranslateOf(IslandVisualMode mode)
        {
            if (mode == IslandVisualMode.Sliver) return _sliverTranslate;
            if (mode == IslandVisualMode.Compact) return _compactTranslate;
            return _expandedTranslate;
        }

        protected override void OnSourceInitialized(EventArgs e)
        {
            base.OnSourceInitialized(e);
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            int ex = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
            Native.SetWindowLong(hwnd, Native.GWL_EXSTYLE, ex | Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE);
            HwndSource src = HwndSource.FromHwnd(hwnd);
            if (src != null) src.AddHook(WndProc);
        }

        private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            if (msg == Native.WM_MOUSEACTIVATE)
            {
                handled = true;
                return new IntPtr(Native.MA_NOACTIVATE);
            }
            return IntPtr.Zero;
        }

        private void WireInteractionHandlers()
        {
            // Sliver & Compact hover / click / drop expand
            HookCollapsedShell(_sliverShell);
            HookCollapsedShell(_compactShell);

            // Expanded shell keep-alive on hover / drop
            _expandedShell.MouseEnter += delegate
            {
                _collapseDelayTimer.Stop();
            };
            _expandedShell.MouseLeave += delegate
            {
                ScheduleCollapseCheck();
            };
            _expandedShell.DragEnter += OnShellDragEnter;
            _expandedShell.DragOver += OnShellDragOver;
            _expandedShell.DragLeave += OnShellDragLeave;
            _expandedShell.Drop += OnShellDrop;

            _stashDropZone.DragEnter += OnShellDragEnter;
            _stashDropZone.DragOver += OnShellDragOver;
            _stashDropZone.DragLeave += OnShellDragLeave;
            _stashDropZone.Drop += OnShellDrop;
        }

        private void HookCollapsedShell(Border shell)
        {
            shell.MouseEnter += delegate
            {
                _collapseDelayTimer.Stop();
                if (_hoverExpand && _visualMode != IslandVisualMode.Expanded)
                {
                    _hoverExpandTimer.Stop();
                    _hoverExpandTimer.Start();
                }
            };
            shell.MouseLeave += delegate
            {
                _hoverExpandTimer.Stop();
            };
            shell.MouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
            {
                _hoverExpandTimer.Stop();
                RequestExpand(false);
                e.Handled = true;
            };
            shell.DragEnter += delegate(object s, DragEventArgs e)
            {
                if (e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop))
                {
                    _dragOverActive = true;
                    _dragLeaveGraceTimer.Stop();
                    RequestExpand(false);
                    e.Effects = DragDropEffects.Copy;
                    e.Handled = true;
                }
            };
            shell.DragOver += OnShellDragOver;
        }

        private void OnShellDragEnter(object sender, DragEventArgs e)
        {
            if (e.Data == null || !e.Data.GetDataPresent(DataFormats.FileDrop))
            {
                e.Effects = DragDropEffects.None;
                e.Handled = true;
                return;
            }
            _dragOverActive = true;
            _dragLeaveGraceTimer.Stop();
            _collapseDelayTimer.Stop();
            UpdateDropZoneHighlight(true);
            e.Effects = DragDropEffects.Copy;
            e.Handled = true;
        }

        private void OnShellDragOver(object sender, DragEventArgs e)
        {
            if (e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop))
            {
                _dragLeaveGraceTimer.Stop();
                _dragOverActive = true;
                e.Effects = DragDropEffects.Copy;
            }
            else
            {
                e.Effects = DragDropEffects.None;
            }
            e.Handled = true;
        }

        private void OnShellDragLeave(object sender, DragEventArgs e)
        {
            _dragLeaveGraceTimer.Stop();
            _dragLeaveGraceTimer.Start();
        }

        private void OnShellDrop(object sender, DragEventArgs e)
        {
            _dragLeaveGraceTimer.Stop();
            _dragOverActive = false;
            UpdateDropZoneHighlight(false);
            if (e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop))
            {
                string[] paths = e.Data.GetData(DataFormats.FileDrop) as string[];
                if (paths != null && paths.Length > 0 && FilesDropped != null)
                {
                    FilesDropped(paths);
                }
            }
            e.Handled = true;
        }

        private void ScheduleCollapseCheck()
        {
            if (_visualMode != IslandVisualMode.Expanded) return;
            if (_pinned || _draggingOut || _menuOpen || _dragOverActive) return;
            _collapseDelayTimer.Stop();
            _collapseDelayTimer.Start();
        }

        private void TryAutoCollapse()
        {
            if (_visualMode != IslandVisualMode.Expanded) return;
            if (_pinned || _draggingOut || _menuOpen || _dragOverActive) return;
            if (_expandedShell.IsMouseOver || _compactShell.IsMouseOver || _sliverShell.IsMouseOver) return;
            CollapseNow();
        }

        private void BuildContextMenus()
        {
            ContextMenu menu = new ContextMenu();
            menu.Opened += delegate { _menuOpen = true; _collapseDelayTimer.Stop(); };
            menu.Closed += delegate { _menuOpen = false; ScheduleCollapseCheck(); };

            MenuItem expandMi = new MenuItem { Header = "展开 / 收起灵动岛" };
            expandMi.Click += delegate
            {
                if (_visualMode == IslandVisualMode.Expanded) CollapseNow();
                else RequestExpand(false);
            };
            menu.Items.Add(expandMi);

            MenuItem pinMi = new MenuItem { Header = "固定保持展开大岛", Name = "IslandPinMi" };
            pinMi.Click += delegate
            {
                if (_visualMode == IslandVisualMode.Expanded)
                {
                    _pinned = !_pinned;
                    UpdatePinVisual();
                }
                else
                {
                    RequestExpand(true);
                }
            };
            menu.Items.Add(pinMi);

            MenuItem iconsMi = new MenuItem { Header = "显示 / 隐藏桌面图标" };
            iconsMi.Click += delegate { if (ToggleIconsRequested != null) ToggleIconsRequested(); };
            menu.Items.Add(iconsMi);

            menu.Items.Add(new Separator());

            MenuItem settingsMi = new MenuItem { Header = "打开顶部灵动岛设置..." };
            settingsMi.Click += delegate { if (OpenPanelRequested != null) OpenPanelRequested("island"); };
            menu.Items.Add(settingsMi);

            menu.Opened += delegate
            {
                pinMi.IsChecked = _pinned;
            };

            _sliverShell.ContextMenu = menu;
            _compactShell.ContextMenu = menu;
        }

        private void RefreshVisualTheme()
        {
            _sliverShell.Background = ShelfTheme.CreateGlassBrush(_accent, Math.Max(45, _opacityPct), 1.05);
            _sliverShell.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.72);
            _sliverAccentBar.Background = new SolidColorBrush(Color.FromArgb(220, _accent.R, _accent.G, _accent.B));

            _compactShell.Background = ShelfTheme.CreateGlassBrush(_accent, _opacityPct, 1.08);
            _compactShell.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.84);
            _compactShell.Effect = ShelfTheme.CreatePanelGlow(_accent);

            _compactCoverBox.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.78);
            if (_loadedCoverBrush == null)
                _compactCoverBox.Background = new SolidColorBrush(Color.FromArgb(72, _accent.R, _accent.G, _accent.B));

            Brush barBrush = new SolidColorBrush(Color.FromArgb(235, _accent.R, _accent.G, _accent.B));
            for (int i = 0; i < 4; i++) _compactBars[i].Background = barBrush;

            _expandedShell.Background = ShelfTheme.CreateGlassBrush(_accent, _opacityPct, 1.12);
            _expandedShell.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.92);
            _expandedShell.Effect = ShelfTheme.CreatePanelGlow(_accent);

            _expandedCoverBox.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.85);
            if (_loadedCoverBrush == null)
                _expandedCoverBox.Background = new SolidColorBrush(Color.FromArgb(72, _accent.R, _accent.G, _accent.B));

            _expandedProgressFill.Background = new SolidColorBrush(Color.FromArgb(235, _accent.R, _accent.G, _accent.B));

            StyleChipButton(_btnPrev, false);
            StyleChipButton(_btnPlayPause, true);
            StyleChipButton(_btnNext, false);
            StyleChipButton(_btnClose, false);
            StyleChipButton(_btnIconsToggle, false);
            StyleChipButton(_btnPanel, false);
            StyleChipButton(_btnClearStash, false);
            UpdatePinVisual();
            UpdateDropZoneHighlight(_dragOverActive);
        }

        private void UpdatePinVisual()
        {
            _btnPin.Content = _pinned ? "已钉" : "钉";
            StyleChipButton(_btnPin, _pinned);
        }

        private void UpdateDropZoneHighlight(bool active)
        {
            _stashDropZone.Background = active
                ? new SolidColorBrush(Color.FromArgb(52, _accent.R, _accent.G, _accent.B))
                : new SolidColorBrush(Color.FromArgb(34, 12, 16, 24));
            _stashDropZone.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, active ? 0.95 : 0.38);

            _dragAllPill.Background = new SolidColorBrush(Color.FromArgb(110, _accent.R, _accent.G, _accent.B));
            _dragAllPill.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.82);
        }

        private void RefreshCompactLabels()
        {
            _compactPrimaryText.Text = _clockText;
            if (_music != null && _music.HasTrack && !string.IsNullOrEmpty(_music.Title))
            {
                _compactSecondaryText.Text = " · " + _music.Title;
            }
            else if (_stash.Count > 0)
            {
                _compactSecondaryText.Text = " · 暂存 " + _stash.Count + " 项";
            }
            else
            {
                _compactSecondaryText.Text = " · " + _dateText;
            }
        }

        private void UpdateProgressBar(double positionMs, double durationMs)
        {
            double ratio = (durationMs > 1.0 && positionMs >= 0.0) ? (positionMs / durationMs) : 0.0;
            if (ratio < 0.0) ratio = 0.0;
            if (ratio > 1.0) ratio = 1.0;
            _expandedProgressScale.ScaleX = ratio;
        }

        private void UpdateCoverArt()
        {
            string source = "";
            if (_music != null && _music.HasTrack && !string.IsNullOrEmpty(_music.CoverUrl))
                source = _music.CoverUrl.Trim();
            else if (_music != null && !string.IsNullOrEmpty(_music.FallbackCoverPath) && File.Exists(_music.FallbackCoverPath))
                source = _music.FallbackCoverPath;

            if (string.Equals(source, _loadedCoverKey, StringComparison.OrdinalIgnoreCase)) return;
            _loadedCoverKey = source;
            _loadedCoverBrush = null;

            if (string.IsNullOrEmpty(source))
            {
                ApplyFallbackCover();
                return;
            }

            try
            {
                Uri uri;
                if (!Uri.TryCreate(source, UriKind.Absolute, out uri))
                {
                    ApplyFallbackCover();
                    return;
                }
                BitmapImage bmp = new BitmapImage();
                bmp.BeginInit();
                if (uri.IsFile) bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.DecodePixelWidth = 96;
                bmp.UriSource = uri;
                bmp.EndInit();

                if (bmp.IsDownloading)
                {
                    string expectedKey = source;
                    bmp.DownloadCompleted += delegate
                    {
                        if (!string.Equals(_loadedCoverKey, expectedKey, StringComparison.OrdinalIgnoreCase)) return;
                        ApplyCoverBitmap(bmp);
                    };
                    bmp.DownloadFailed += delegate
                    {
                        if (!string.Equals(_loadedCoverKey, expectedKey, StringComparison.OrdinalIgnoreCase)) return;
                        ApplyFallbackCover();
                    };
                    bmp.DecodeFailed += delegate
                    {
                        if (!string.Equals(_loadedCoverKey, expectedKey, StringComparison.OrdinalIgnoreCase)) return;
                        ApplyFallbackCover();
                    };
                    ApplyFallbackCover();
                }
                else
                {
                    bmp.Freeze();
                    ApplyCoverBitmap(bmp);
                }
            }
            catch (Exception)
            {
                ApplyFallbackCover();
            }
        }

        private void ApplyCoverBitmap(BitmapSource bmp)
        {
            ImageBrush br = new ImageBrush(bmp);
            br.Stretch = Stretch.UniformToFill;
            br.Freeze();
            _loadedCoverBrush = br;
            _compactCoverBox.Background = br;
            _expandedCoverBox.Background = br;
            _compactCoverFallback.Visibility = Visibility.Collapsed;
            _expandedCoverFallback.Visibility = Visibility.Collapsed;
        }

        private void ApplyFallbackCover()
        {
            _loadedCoverBrush = null;
            Brush bg = new SolidColorBrush(Color.FromArgb(72, _accent.R, _accent.G, _accent.B));
            _compactCoverBox.Background = bg;
            _expandedCoverBox.Background = bg;
            _compactCoverFallback.Visibility = Visibility.Visible;
            _expandedCoverFallback.Visibility = Visibility.Visible;
        }

        private void RebuildQuickGroups()
        {
            _quickGroupsPanel.Children.Clear();
            if (_groups == null || _groups.Count == 0)
            {
                Button shelfBtn = MakeChipButton("分类收纳…", "打开玻璃分类收纳设置", delegate
                {
                    if (OpenPanelRequested != null) OpenPanelRequested("shelf");
                });
                _quickGroupsPanel.Children.Add(shelfBtn);
                return;
            }

            foreach (IslandQuickGroup g in _groups)
            {
                IslandQuickGroup localGroup = g;
                string label = (localGroup.Name ?? "分组") + " " + localGroup.Count;
                Button chip = MakeChipButton(label, "从灵动岛快速展开「" + (localGroup.Name ?? "分组") + "」", delegate
                {
                    CollapseNow();
                    if (OpenShelfGroupRequested != null) OpenShelfGroupRequested(localGroup.Id);
                });
                _quickGroupsPanel.Children.Add(chip);
            }
        }

        private void RebuildStashTiles()
        {
            _stashRow.Children.Clear();
            int count = _stash.Count;
            _stashHeaderText.Text = "文件中转搁板 · " + count + " 项（仅引用，不删原文件）";
            _dragAllPill.Visibility = count > 0 ? Visibility.Visible : Visibility.Collapsed;
            _btnClearStash.Visibility = count > 0 ? Visibility.Visible : Visibility.Collapsed;

            if (count == 0)
            {
                _stashEmptyHint.Visibility = Visibility.Visible;
                _stashScroll.Visibility = Visibility.Collapsed;
                return;
            }

            _stashEmptyHint.Visibility = Visibility.Collapsed;
            _stashScroll.Visibility = Visibility.Visible;

            foreach (string path in _stash)
            {
                _stashRow.Children.Add(BuildStashTile(path));
            }
        }

        private Border BuildStashTile(string path)
        {
            bool exists = File.Exists(path) || Directory.Exists(path);
            Border tile = new Border
            {
                Width = 70,
                Height = 78,
                Margin = new Thickness(0, 0, 6, 0),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(4, 5, 4, 4),
                Background = new SolidColorBrush(Color.FromArgb(30, 255, 255, 255)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(44, 255, 255, 255)),
                BorderThickness = new Thickness(1),
                Cursor = Cursors.Hand,
                Opacity = exists ? 1.0 : 0.55,
                ToolTip = exists ? (path + "\n点击打开 · 拖出可直接交给外部软件") : ("原文件当前不存在（只保留引用）：" + path)
            };

            Brush normalBg = tile.Background;
            Brush hoverBg = ShelfTheme.CreateTileBrush(_accent);

            Grid inner = new Grid();
            StackPanel stack = new StackPanel
            {
                Orientation = Orientation.Vertical,
                VerticalAlignment = VerticalAlignment.Center
            };
            FrameworkElement icon = ShelfTheme.BuildItemIcon(path, 28);
            icon.HorizontalAlignment = HorizontalAlignment.Center;
            icon.Margin = new Thickness(0, 2, 0, 3);
            stack.Children.Add(icon);

            TextBlock lbl = new TextBlock
            {
                Text = ShelfTheme.ShortLabel(path),
                FontSize = 10.5,
                Foreground = new SolidColorBrush(Color.FromRgb(240, 244, 248)),
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                MaxHeight = 28,
                TextTrimming = TextTrimming.CharacterEllipsis,
                Effect = ShelfTheme.CreateTextShadow()
            };
            stack.Children.Add(lbl);
            inner.Children.Add(stack);

            Button removeBtn = new Button
            {
                Content = "×",
                Width = 16,
                Height = 16,
                Padding = new Thickness(0),
                FontSize = 10,
                Foreground = Brushes.White,
                Background = new SolidColorBrush(Color.FromArgb(180, 20, 26, 36)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(140, 255, 255, 255)),
                BorderThickness = new Thickness(0.8),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Top,
                Visibility = Visibility.Collapsed,
                Cursor = Cursors.Hand,
                ToolTip = "移出中转搁板（不删原文件）"
            };
            removeBtn.Click += delegate(object s, RoutedEventArgs e)
            {
                e.Handled = true;
                if (RemoveStashRequested != null) RemoveStashRequested(path);
            };
            inner.Children.Add(removeBtn);
            tile.Child = inner;

            tile.MouseEnter += delegate
            {
                tile.Background = hoverBg;
                removeBtn.Visibility = Visibility.Visible;
            };
            tile.MouseLeave += delegate
            {
                tile.Background = normalBg;
                removeBtn.Visibility = Visibility.Collapsed;
            };

            tile.PreviewMouseLeftButtonDown += delegate(object s, MouseButtonEventArgs e)
            {
                if (e.OriginalSource == removeBtn || IsDescendantOf(e.OriginalSource as DependencyObject, removeBtn))
                    return;
                _dragTileEl = tile;
                _dragTilePath = path;
                _tilePressed = true;
                Native.GetCursorPos(out _pressPx);
            };
            tile.PreviewMouseMove += delegate(object s, MouseEventArgs e)
            {
                if (!_tilePressed || _dragTileEl != tile || e.LeftButton != MouseButtonState.Pressed) return;
                POINT curPx;
                if (!Native.GetCursorPos(out curPx)) return;
                double dx = curPx.X - _pressPx.X;
                double dy = curPx.Y - _pressPx.Y;
                if (dx * dx + dy * dy >= 36.0)
                {
                    _tilePressed = false;
                    if (!File.Exists(_dragTilePath) && !Directory.Exists(_dragTilePath))
                    {
                        if (Notice != null) Notice("该暂存原文件当前不存在，无法拖出", "warn");
                        return;
                    }
                    _draggingOut = true;
                    _collapseDelayTimer.Stop();
                    try
                    {
                        DataObject data = new DataObject(DataFormats.FileDrop, new string[] { _dragTilePath });
                        DragDrop.DoDragDrop(tile, data, DragDropEffects.Copy | DragDropEffects.Link);
                    }
                    catch (Exception ex)
                    {
                        Log.Write("island: drag out failed: " + ex.Message);
                    }
                    finally
                    {
                        _draggingOut = false;
                        ScheduleCollapseCheck();
                    }
                }
            };
            tile.PreviewMouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
            {
                if (_tilePressed && _dragTileEl == tile)
                {
                    _tilePressed = false;
                    if (File.Exists(path) || Directory.Exists(path))
                    {
                        Native.OpenPath(path);
                    }
                    else if (Notice != null)
                    {
                        Notice("原文件已不存在或已移动：" + ShelfTheme.ShortLabel(path), "warn");
                    }
                    e.Handled = true;
                }
            };

            ContextMenu menu = new ContextMenu();
            menu.Opened += delegate { _menuOpen = true; _collapseDelayTimer.Stop(); };
            menu.Closed += delegate { _menuOpen = false; ScheduleCollapseCheck(); };

            MenuItem openMi = new MenuItem { Header = "打开" };
            openMi.Click += delegate { Native.OpenPath(path); };
            menu.Items.Add(openMi);

            MenuItem revealMi = new MenuItem { Header = "在资源管理器中定位" };
            revealMi.Click += delegate { Native.RevealInExplorer(path); };
            menu.Items.Add(revealMi);

            menu.Items.Add(new Separator());

            MenuItem removeMi = new MenuItem { Header = "移出中转搁板（不删原文件）" };
            removeMi.Click += delegate { if (RemoveStashRequested != null) RemoveStashRequested(path); };
            menu.Items.Add(removeMi);

            tile.ContextMenu = menu;
            return tile;
        }

        private void HookDragAllHandlers()
        {
            _dragAllPill.PreviewMouseLeftButtonDown += delegate(object s, MouseButtonEventArgs e)
            {
                _dragAllPressed = true;
                Native.GetCursorPos(out _pressPx);
                e.Handled = true;
            };
            _dragAllPill.PreviewMouseMove += delegate(object s, MouseEventArgs e)
            {
                if (!_dragAllPressed || e.LeftButton != MouseButtonState.Pressed) return;
                POINT curPx;
                if (!Native.GetCursorPos(out curPx)) return;
                double dx = curPx.X - _pressPx.X;
                double dy = curPx.Y - _pressPx.Y;
                if (dx * dx + dy * dy >= 36.0)
                {
                    _dragAllPressed = false;
                    string[] existing = DynamicIslandStore.FilterExistingPaths(_stash);
                    if (existing.Length == 0)
                    {
                        if (Notice != null) Notice("中转搁板暂无可拖出的有效文件", "warn");
                        return;
                    }
                    _draggingOut = true;
                    _collapseDelayTimer.Stop();
                    try
                    {
                        DataObject data = new DataObject(DataFormats.FileDrop, existing);
                        DragDrop.DoDragDrop(_dragAllPill, data, DragDropEffects.Copy | DragDropEffects.Link);
                    }
                    catch (Exception ex)
                    {
                        Log.Write("island: drag all out failed: " + ex.Message);
                    }
                    finally
                    {
                        _draggingOut = false;
                        ScheduleCollapseCheck();
                    }
                }
            };
            _dragAllPill.PreviewMouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
            {
                if (_dragAllPressed)
                {
                    _dragAllPressed = false;
                    if (Notice != null) Notice("请按住「拖出全部」并拖动到目标软件或文件夹", "info");
                    e.Handled = true;
                }
            };
        }

        private static bool IsDescendantOf(DependencyObject node, DependencyObject ancestor)
        {
            while (node != null)
            {
                if (node == ancestor) return true;
                node = VisualTreeHelper.GetParent(node);
            }
            return false;
        }

        private Button MakeChipButton(string text, string tooltip, Action onClick)
        {
            Button btn = new Button();
            btn.Content = text;
            btn.ToolTip = tooltip;
            btn.FontSize = 11;
            btn.Padding = new Thickness(8, 3, 8, 3);
            btn.Margin = new Thickness(0, 0, 4, 0);
            btn.Foreground = Brushes.White;
            btn.BorderThickness = new Thickness(1);
            btn.Cursor = Cursors.Hand;
            StyleChipButton(btn, false);
            btn.Click += delegate(object s, RoutedEventArgs e)
            {
                e.Handled = true;
                if (onClick != null) onClick();
            };
            return btn;
        }

        private void StyleChipButton(Button btn, bool active)
        {
            if (btn == null) return;
            btn.Background = active
                ? new SolidColorBrush(Color.FromArgb(128, _accent.R, _accent.G, _accent.B))
                : new SolidColorBrush(Color.FromArgb(72, 24, 30, 42));
            btn.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, active ? 0.96 : 0.64);
        }

        private static void AddAnim(Storyboard sb, DependencyObject target, object prop, double from, double to,
            Duration dur, IEasingFunction ease, int beginMs)
        {
            DoubleAnimation anim = new DoubleAnimation(from, to, dur);
            anim.EasingFunction = ease;
            if (beginMs > 0) anim.BeginTime = TimeSpan.FromMilliseconds(beginMs);
            Timeline.SetDesiredFrameRate(anim, 60);
            Storyboard.SetTarget(anim, target);
            Storyboard.SetTargetProperty(anim, prop is string ? new PropertyPath((string)prop) : new PropertyPath(prop));
            sb.Children.Add(anim);
        }
    }
}

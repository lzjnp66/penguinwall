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
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;

namespace PenguinWall
{
    internal static class ShelfTheme
    {
        public static Color ParseAccent(string hex)
        {
            string s = (hex ?? "").Trim();
            if (s.Length == 7 && s[0] == '#')
            {
                try
                {
                    byte r = byte.Parse(s.Substring(1, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte g = byte.Parse(s.Substring(3, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    byte b = byte.Parse(s.Substring(5, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                    return Color.FromRgb(r, g, b);
                }
                catch (Exception) { }
            }
            return Color.FromRgb(92, 225, 230);
        }

        public static byte MapOpacityAlpha(int opacityPct, double boost)
        {
            int clamped = Math.Max(25, Math.Min(95, opacityPct));
            double t = (clamped - 25) / 70.0;
            double a = (0.28 + 0.62 * t) * boost;
            if (a < 0.16) a = 0.16;
            if (a > 0.95) a = 0.95;
            return (byte)Math.Round(a * 255.0);
        }

        public static Brush CreateGlassBrush(Color accent, int opacityPct, double boost)
        {
            byte aMain = MapOpacityAlpha(opacityPct, boost);
            byte aTint = (byte)Math.Min(255, Math.Max(20, (int)Math.Round(aMain * 0.42)));
            Color top = Color.FromArgb(aMain,
                (byte)Math.Min(255, 16 + accent.R / 10),
                (byte)Math.Min(255, 20 + accent.G / 10),
                (byte)Math.Min(255, 28 + accent.B / 10));
            Color bottom = Color.FromArgb(aMain, 11, 14, 20);
            Color glow = Color.FromArgb(aTint, accent.R, accent.G, accent.B);

            LinearGradientBrush br = new LinearGradientBrush();
            br.StartPoint = new Point(0, 0);
            br.EndPoint = new Point(1, 1);
            br.GradientStops.Add(new GradientStop(Blend(top, glow, 0.24), 0.0));
            br.GradientStops.Add(new GradientStop(bottom, 1.0));
            br.Freeze();
            return br;
        }

        public static Brush CreateBorderBrush(Color accent, double strength)
        {
            byte aHi = (byte)Math.Round(210 * strength);
            byte aLo = (byte)Math.Round(105 * strength);
            Color cHi = Color.FromArgb(aHi,
                (byte)Math.Min(255, accent.R + (255 - accent.R) / 3),
                (byte)Math.Min(255, accent.G + (255 - accent.G) / 3),
                (byte)Math.Min(255, accent.B + (255 - accent.B) / 3));
            Color cLo = Color.FromArgb(aLo, accent.R, accent.G, accent.B);
            LinearGradientBrush br = new LinearGradientBrush(cHi, cLo, new Point(0, 0), new Point(1, 1));
            br.Freeze();
            return br;
        }

        public static Brush CreateTileBrush(Color accent)
        {
            LinearGradientBrush br = new LinearGradientBrush(
                Color.FromArgb(44, accent.R, accent.G, accent.B),
                Color.FromArgb(64, 18, 22, 30),
                new Point(0, 0),
                new Point(0, 1));
            br.Freeze();
            return br;
        }

        public static DropShadowEffect CreateTextShadow()
        {
            DropShadowEffect fx = new DropShadowEffect();
            fx.Color = Colors.Black;
            fx.BlurRadius = 6;
            fx.ShadowDepth = 1;
            fx.Opacity = 0.92;
            fx.Freeze();
            return fx;
        }

        public static DropShadowEffect CreatePanelGlow(Color accent)
        {
            DropShadowEffect fx = new DropShadowEffect();
            fx.Color = Color.FromArgb(140, accent.R, accent.G, accent.B);
            fx.BlurRadius = 18;
            fx.ShadowDepth = 2;
            fx.Opacity = 0.45;
            fx.Freeze();
            return fx;
        }

        public static string ShortLabel(string path)
        {
            if (string.IsNullOrEmpty(path)) return "";
            string clean = path.TrimEnd('\\', '/');
            if (clean.Length == 0) return path;
            string name = System.IO.Path.GetFileName(clean);
            if (string.IsNullOrEmpty(name)) return clean;
            if (name.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase)
                || name.EndsWith(".url", StringComparison.OrdinalIgnoreCase))
            {
                string stem = System.IO.Path.GetFileNameWithoutExtension(name);
                if (!string.IsNullOrEmpty(stem)) return stem;
            }
            return name;
        }

        public static FrameworkElement BuildItemIcon(string path, double size)
        {
            BitmapSource bmp = ShelfIconCache.GetIcon(path);
            if (bmp != null)
            {
                Image img = new Image();
                img.Source = bmp;
                img.Width = size;
                img.Height = size;
                img.Stretch = Stretch.Uniform;
                RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.HighQuality);
                return img;
            }

            string label = ShortLabel(path);
            string ch = label.Length > 0 ? label.Substring(0, 1).ToUpperInvariant() : "?";
            Border badge = new Border();
            badge.Width = size;
            badge.Height = size;
            badge.CornerRadius = new CornerRadius(Math.Max(4, size * 0.22));
            badge.Background = new SolidColorBrush(Color.FromArgb(110, 48, 62, 84));
            badge.BorderBrush = new SolidColorBrush(Color.FromArgb(120, 255, 255, 255));
            badge.BorderThickness = new Thickness(1);
            TextBlock tb = new TextBlock();
            tb.Text = ch;
            tb.Foreground = Brushes.White;
            tb.FontSize = Math.Max(10, size * 0.46);
            tb.FontWeight = FontWeights.SemiBold;
            tb.HorizontalAlignment = HorizontalAlignment.Center;
            tb.VerticalAlignment = VerticalAlignment.Center;
            badge.Child = tb;
            return badge;
        }

        private static Color Blend(Color a, Color b, double t)
        {
            return Color.FromArgb(
                a.A,
                (byte)Math.Round(a.R + (b.R - a.R) * t),
                (byte)Math.Round(a.G + (b.G - a.G) * t),
                (byte)Math.Round(a.B + (b.B - a.B) * t));
        }
    }

    internal sealed class ShelfDockWindow : Window
    {
        private readonly bool _skipDesktopBind;
        private ShelfGroup _group;
        private Color _accent = Color.FromRgb(92, 225, 230);
        private int _opacityPct = 72;
        private bool _locked;
        private bool _motion = true;
        private bool _active;

        private Border _card;
        private ScaleTransform _hoverScale;
        private UniformGrid _miniGrid;
        private TextBlock _titleBlock;
        private Border _pinBadge;
        private TextBlock _countText;

        private bool _pressed;
        private bool _dragging;
        private POINT _pressCursorPx;
        private double _pressLeft;
        private double _pressTop;

        public event Action<string> Clicked;
        public event Action<string, double, double> Moved;
        public event Action<string, string[]> FilesDropped;
        public event Action<string, string> AnimationRequested;
        public event Action<string, bool> PinRequested;
        public event Action<string> DeleteRequested;
        public event Action LockToggleRequested;
        public event Action OpenPanelRequested;

        public ShelfDockWindow(ShelfGroup group, bool skipDesktopBind)
        {
            _group = group;
            _skipDesktopBind = skipDesktopBind;

            Title = "PenguinWallShelfDock-" + (group != null ? group.Id : "");
            Width = ShelfLayout.DockWidth;
            Height = ShelfLayout.DockHeight;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ShowInTaskbar = false;
            ShowActivated = false;
            ResizeMode = ResizeMode.NoResize;
            Topmost = false;
            AllowDrop = true;
            WindowStartupLocation = WindowStartupLocation.Manual;
            Cursor = Cursors.Hand;

            BuildVisual();
            SourceInitialized += OnSourceInitialized;
            MouseEnter += delegate { AnimateHover(1.05); };
            MouseLeave += delegate { AnimateHover(1.0); };
            MouseLeftButtonDown += OnMouseDown;
            MouseMove += OnMouseMove;
            MouseLeftButtonUp += OnMouseUp;
            LostMouseCapture += delegate { _pressed = false; _dragging = false; };
            DragOver += OnDragOver;
            Drop += OnDrop;
            ContextMenuOpening += OnContextMenuOpening;
        }

        public string GroupId
        {
            get { return _group != null ? _group.Id : ""; }
        }

        public Rect AnchorRect
        {
            get { return new Rect(Left, Top, Width, Height); }
        }

        private void BuildVisual()
        {
            StackPanel root = new StackPanel();
            root.Orientation = Orientation.Vertical;
            root.Width = ShelfLayout.DockWidth;
            root.Height = ShelfLayout.DockHeight;
            root.Background = Brushes.Transparent;

            Grid cardWrap = new Grid();
            cardWrap.Width = 68;
            cardWrap.Height = 68;
            cardWrap.HorizontalAlignment = HorizontalAlignment.Center;
            cardWrap.Margin = new Thickness(0, 4, 0, 4);

            _hoverScale = new ScaleTransform(1.0, 1.0);
            _card = new Border();
            _card.Width = 68;
            _card.Height = 68;
            _card.CornerRadius = new CornerRadius(15);
            _card.BorderThickness = new Thickness(1.2);
            _card.Padding = new Thickness(7);
            _card.RenderTransformOrigin = new Point(0.5, 0.5);
            _card.RenderTransform = _hoverScale;

            _miniGrid = new UniformGrid();
            _miniGrid.Rows = 2;
            _miniGrid.Columns = 2;
            _card.Child = _miniGrid;
            cardWrap.Children.Add(_card);

            _pinBadge = new Border();
            _pinBadge.HorizontalAlignment = HorizontalAlignment.Right;
            _pinBadge.VerticalAlignment = VerticalAlignment.Top;
            _pinBadge.Margin = new Thickness(0, -3, -3, 0);
            _pinBadge.Padding = new Thickness(5, 1, 5, 1);
            _pinBadge.CornerRadius = new CornerRadius(8);
            _pinBadge.BorderThickness = new Thickness(1);
            _countText = new TextBlock();
            _countText.FontSize = 10;
            _countText.FontWeight = FontWeights.SemiBold;
            _countText.Foreground = Brushes.White;
            _pinBadge.Child = _countText;
            cardWrap.Children.Add(_pinBadge);

            _titleBlock = new TextBlock();
            _titleBlock.Width = ShelfLayout.DockWidth - 4;
            _titleBlock.TextAlignment = TextAlignment.Center;
            _titleBlock.TextTrimming = TextTrimming.CharacterEllipsis;
            _titleBlock.FontSize = 11.5;
            _titleBlock.FontWeight = FontWeights.Medium;
            _titleBlock.Foreground = new SolidColorBrush(Color.FromRgb(242, 246, 250));
            _titleBlock.Effect = ShelfTheme.CreateTextShadow();

            root.Children.Add(cardWrap);
            root.Children.Add(_titleBlock);
            Content = root;
            BuildContextMenu();
        }

        private void BuildContextMenu()
        {
            ContextMenu menu = new ContextMenu();
            MenuItem openItem = new MenuItem { Header = "展开 / 收起分组" };
            openItem.Click += delegate { if (Clicked != null && _group != null) Clicked(_group.Id); };
            menu.Items.Add(openItem);

            MenuItem pinItem = new MenuItem { Header = "固定在桌面（图钉常开）", Name = "PinMenuItem" };
            pinItem.Click += delegate
            {
                if (_group != null && PinRequested != null) PinRequested(_group.Id, !_group.Pinned);
            };
            menu.Items.Add(pinItem);

            MenuItem animMenu = new MenuItem { Header = "切换展开动画" };
            AddAnimMenuItem(animMenu, "card", "就地玻璃面板");
            AddAnimMenuItem(animMenu, "center", "居中玻璃展台");
            AddAnimMenuItem(animMenu, "strip", "条状抽屉拉伸");
            AddAnimMenuItem(animMenu, "radial", "径向扇形弹出");
            menu.Items.Add(animMenu);

            menu.Items.Add(new Separator());

            MenuItem lockItem = new MenuItem { Header = "锁定全部入口位置", Name = "LockMenuItem" };
            lockItem.Click += delegate { if (LockToggleRequested != null) LockToggleRequested(); };
            menu.Items.Add(lockItem);

            MenuItem panelItem = new MenuItem { Header = "打开桌面收纳设置..." };
            panelItem.Click += delegate { if (OpenPanelRequested != null) OpenPanelRequested(); };
            menu.Items.Add(panelItem);

            menu.Items.Add(new Separator());

            MenuItem delItem = new MenuItem { Header = "移除此分组（不删文件）" };
            delItem.Click += delegate { if (_group != null && DeleteRequested != null) DeleteRequested(_group.Id); };
            menu.Items.Add(delItem);

            ContextMenu = menu;
        }

        private void AddAnimMenuItem(MenuItem parent, string anim, string label)
        {
            MenuItem mi = new MenuItem { Header = label, Tag = anim };
            mi.Click += delegate
            {
                if (_group != null && AnimationRequested != null) AnimationRequested(_group.Id, anim);
            };
            parent.Items.Add(mi);
        }

        private void OnContextMenuOpening(object sender, ContextMenuEventArgs e)
        {
            if (ContextMenu == null || _group == null) return;
            foreach (object obj in ContextMenu.Items)
            {
                MenuItem mi = obj as MenuItem;
                if (mi == null) continue;
                if (mi.Name == "PinMenuItem") mi.IsChecked = _group.Pinned;
                else if (mi.Name == "LockMenuItem") mi.IsChecked = _locked;
                else if (mi.HasItems)
                {
                    foreach (object subObj in mi.Items)
                    {
                        MenuItem sub = subObj as MenuItem;
                        if (sub != null && sub.Tag is string)
                            sub.IsChecked = string.Equals((string)sub.Tag, _group.Animation, StringComparison.OrdinalIgnoreCase);
                    }
                }
            }
        }

        private void OnSourceInitialized(object sender, EventArgs e)
        {
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            int ex = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
            Native.SetWindowLong(hwnd, Native.GWL_EXSTYLE, ex | Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE);
            BindDesktopOwner();
        }

        public void BindDesktopOwner()
        {
            if (_skipDesktopBind) return;
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            IntPtr owner = DesktopHost.FindDefView();
            if (owner == IntPtr.Zero) owner = DesktopHost.Progman;
            if (owner != IntPtr.Zero)
            {
                Native.SetWindowLongPtr(hwnd, Native.GWL_HWNDPARENT, owner);
            }
        }

        public void ApplyState(ShelfGroup group, Color accent, int opacityPct, bool locked, bool motion, bool active, Rect workArea)
        {
            _group = group;
            _accent = accent;
            _opacityPct = opacityPct;
            _locked = locked;
            _motion = motion;
            _active = active;

            Point clamped = ShelfLayout.ClampDockPosition(group.X, group.Y, Width, Height, workArea);
            group.X = clamped.X;
            group.Y = clamped.Y;
            if (!_dragging)
            {
                Left = clamped.X;
                Top = clamped.Y;
            }

            _card.Background = ShelfTheme.CreateGlassBrush(_accent, _opacityPct, _active ? 1.12 : 0.96);
            _card.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, _active ? 1.0 : 0.68);
            _card.Effect = _active ? ShelfTheme.CreatePanelGlow(_accent) : null;

            List<string> items = DesktopShelfStore.GetEffectiveItems(group, 64);
            _miniGrid.Children.Clear();
            int show = Math.Min(4, items.Count);
            for (int i = 0; i < 4; i++)
            {
                Border slot = new Border();
                slot.Margin = new Thickness(1.5);
                slot.CornerRadius = new CornerRadius(5);
                slot.Background = i < show
                    ? new SolidColorBrush(Color.FromArgb(46, 255, 255, 255))
                    : new SolidColorBrush(Color.FromArgb(16, 255, 255, 255));
                if (i < show)
                {
                    FrameworkElement iconEl = ShelfTheme.BuildItemIcon(items[i], 20);
                    iconEl.HorizontalAlignment = HorizontalAlignment.Center;
                    iconEl.VerticalAlignment = VerticalAlignment.Center;
                    slot.Child = iconEl;
                }
                _miniGrid.Children.Add(slot);
            }

            _titleBlock.Text = group.Name ?? "分组";
            _pinBadge.Background = new SolidColorBrush(Color.FromArgb(215, 16, 22, 32));
            _pinBadge.BorderBrush = ShelfTheme.CreateBorderBrush(_accent, 0.85);
            _countText.Text = group.Pinned ? ("*" + items.Count) : items.Count.ToString(CultureInfo.InvariantCulture);
            _pinBadge.Visibility = (items.Count > 0 || group.Pinned) ? Visibility.Visible : Visibility.Collapsed;
        }

        private void AnimateHover(double targetScale)
        {
            if (_hoverScale == null) return;
            if (!_motion)
            {
                _hoverScale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
                _hoverScale.BeginAnimation(ScaleTransform.ScaleYProperty, null);
                _hoverScale.ScaleX = targetScale;
                _hoverScale.ScaleY = targetScale;
                return;
            }
            Duration dur = new Duration(TimeSpan.FromMilliseconds(140));
            DoubleAnimation ax = new DoubleAnimation(targetScale, dur);
            ax.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut };
            DoubleAnimation ay = new DoubleAnimation(targetScale, dur);
            ay.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut };
            Timeline.SetDesiredFrameRate(ax, 60);
            Timeline.SetDesiredFrameRate(ay, 60);
            _hoverScale.BeginAnimation(ScaleTransform.ScaleXProperty, ax);
            _hoverScale.BeginAnimation(ScaleTransform.ScaleYProperty, ay);
        }

        private void OnMouseDown(object sender, MouseButtonEventArgs e)
        {
            if (e.ChangedButton != MouseButton.Left) return;
            _pressed = true;
            _dragging = false;
            Native.GetCursorPos(out _pressCursorPx);
            _pressLeft = Left;
            _pressTop = Top;
            CaptureMouse();
            e.Handled = true;
        }

        private void OnMouseMove(object sender, MouseEventArgs e)
        {
            if (!_pressed || e.LeftButton != MouseButtonState.Pressed) return;
            POINT curPx;
            if (!Native.GetCursorPos(out curPx)) return;
            Matrix m = Matrix.Identity;
            PresentationSource ps = PresentationSource.FromVisual(this);
            if (ps != null && ps.CompositionTarget != null) m = ps.CompositionTarget.TransformFromDevice;
            Vector d = m.Transform(new Vector(curPx.X - _pressCursorPx.X, curPx.Y - _pressCursorPx.Y));

            if (!_dragging && !_locked && (d.X * d.X + d.Y * d.Y) >= 36.0)
            {
                _dragging = true;
            }
            if (_dragging && !_locked)
            {
                Point clamped = ShelfLayout.ClampDockPosition(
                    _pressLeft + d.X, _pressTop + d.Y, Width, Height, SystemParameters.WorkArea);
                Left = clamped.X;
                Top = clamped.Y;
            }
        }

        private void OnMouseUp(object sender, MouseButtonEventArgs e)
        {
            if (!_pressed) return;
            bool wasDragging = _dragging;
            _pressed = false;
            _dragging = false;
            if (IsMouseCaptured) ReleaseMouseCapture();

            if (wasDragging)
            {
                Point clamped = ShelfLayout.ClampDockPosition(Left, Top, Width, Height, SystemParameters.WorkArea);
                Left = clamped.X;
                Top = clamped.Y;
                if (_group != null && Moved != null) Moved(_group.Id, Left, Top);
            }
            else
            {
                if (_group != null && Clicked != null) Clicked(_group.Id);
            }
            e.Handled = true;
        }

        private void OnDragOver(object sender, DragEventArgs e)
        {
            if (!e.Data.GetDataPresent(DataFormats.FileDrop))
            {
                e.Effects = DragDropEffects.None;
                e.Handled = true;
                return;
            }
            bool isGroup = _group != null && DesktopShelfStore.NormalizeKind(_group.Kind) == "group";
            e.Effects = isGroup ? DragDropEffects.Link : DragDropEffects.None;
            e.Handled = true;
        }

        private void OnDrop(object sender, DragEventArgs e)
        {
            if (e.Data.GetDataPresent(DataFormats.FileDrop))
            {
                string[] paths = e.Data.GetData(DataFormats.FileDrop) as string[];
                if (paths != null && paths.Length > 0 && _group != null && FilesDropped != null)
                {
                    FilesDropped(_group.Id, paths);
                }
            }
            e.Handled = true;
        }
    }

    internal sealed class ShelfStageWindow : Window
    {
        private readonly bool _skipDesktopBind;
        private readonly Border _backdrop;
        private readonly Canvas _canvas;

        private Rect _workArea;
        private string _activeGroupId;
        private bool _pinned;
        private bool _motion = true;
        private bool _animatingClose;
        private bool _draggingOut;
        private bool _menuOpen;
        private int _animGen;
        private Storyboard _activeStoryboard;

        private Border _dragTile;
        private string _dragPath;
        private POINT _tilePressPx;
        private bool _tilePressed;

        public event Action ClosedByUser;
        public event Action<string, bool> PinRequested;
        public event Action<string, string> AnimationRequested;
        public event Action<string, string> RemoveItemRequested;
        public event Action<string> OpenFolderRequested;

        public ShelfStageWindow(Rect workArea, bool skipDesktopBind)
        {
            _workArea = workArea;
            _skipDesktopBind = skipDesktopBind;

            Title = "PenguinWallShelfStage";
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ShowInTaskbar = false;
            ShowActivated = true;
            ResizeMode = ResizeMode.NoResize;
            Topmost = false;
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = workArea.Left;
            Top = workArea.Top;
            Width = workArea.Width;
            Height = workArea.Height;

            Grid root = new Grid();
            root.Background = Brushes.Transparent;

            _backdrop = new Border();
            _backdrop.Background = new SolidColorBrush(Color.FromArgb(1, 0, 0, 0));
            _backdrop.MouseLeftButtonDown += delegate
            {
                if (!_pinned) CloseAnimated("backdrop");
            };

            _canvas = new Canvas();
            _canvas.Background = null;

            root.Children.Add(_backdrop);
            root.Children.Add(_canvas);
            Content = root;

            SourceInitialized += OnSourceInitialized;
            KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.Key == Key.Escape && !_pinned) CloseAnimated("escape");
            };
            Deactivated += delegate
            {
                if (IsVisible && !_pinned && !_animatingClose && !_draggingOut && !_menuOpen)
                    CloseAnimated("deactivated");
            };
        }

        public string ActiveGroupId
        {
            get { return _activeGroupId; }
        }

        public void SyncWorkArea(Rect workArea)
        {
            _workArea = workArea;
            if (Math.Abs(Left - workArea.Left) > 0.5) Left = workArea.Left;
            if (Math.Abs(Top - workArea.Top) > 0.5) Top = workArea.Top;
            if (Math.Abs(Width - workArea.Width) > 0.5) Width = workArea.Width;
            if (Math.Abs(Height - workArea.Height) > 0.5) Height = workArea.Height;
        }

        private void OnSourceInitialized(object sender, EventArgs e)
        {
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            int ex = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
            Native.SetWindowLong(hwnd, Native.GWL_EXSTYLE, ex | Native.WS_EX_TOOLWINDOW);
            BindDesktopOwner(_pinned);
        }

        public void BindDesktopOwner(bool bindToDesktop)
        {
            if (_skipDesktopBind) return;
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            IntPtr owner = IntPtr.Zero;
            if (bindToDesktop)
            {
                owner = DesktopHost.FindDefView();
                if (owner == IntPtr.Zero) owner = DesktopHost.Progman;
            }
            Native.SetWindowLongPtr(hwnd, Native.GWL_HWNDPARENT, owner);
        }

        public void ShowGroup(ShelfGroup group, Rect dockRect, Color accent, int opacityPct, bool motion, Rect workArea)
        {
            if (group == null) return;
            SyncWorkArea(workArea);
            _animGen++;
            int gen = _animGen;
            _animatingClose = false;
            _activeGroupId = group.Id;
            _pinned = group.Pinned;
            _motion = motion;

            if (_activeStoryboard != null)
            {
                _activeStoryboard.Stop();
                _activeStoryboard = null;
            }
            _canvas.Children.Clear();

            string anim = DesktopShelfStore.NormalizeAnimation(group.Animation);
            bool isCenter = anim == "center";
            ShowActivated = !_pinned;
            if (_pinned)
            {
                _backdrop.Background = null;
                _backdrop.IsHitTestVisible = false;
            }
            else
            {
                _backdrop.IsHitTestVisible = true;
                _backdrop.Background = isCenter
                    ? new SolidColorBrush(Color.FromArgb(46, 8, 12, 18))
                    : new SolidColorBrush(Color.FromArgb(1, 0, 0, 0));
            }

            List<string> items = DesktopShelfStore.GetEffectiveItems(group, 64);
            Rect localDock = new Rect(
                dockRect.Left - _workArea.Left,
                dockRect.Top - _workArea.Top,
                dockRect.Width,
                dockRect.Height);
            Rect localArea = new Rect(0, 0, _workArea.Width, _workArea.Height);

            if (!IsVisible) Show();
            BindDesktopOwner(_pinned);
            if (!_pinned) Activate();

            if (anim == "center") RenderCenter(group, items, accent, opacityPct, localArea, gen);
            else if (anim == "strip") RenderStrip(group, items, localDock, accent, opacityPct, localArea, gen);
            else if (anim == "radial") RenderRadial(group, items, localDock, accent, opacityPct, localArea, gen);
            else RenderCard(group, items, localDock, accent, opacityPct, localArea, gen);
        }

        public void CloseAnimated(string reason)
        {
            if (!IsVisible || _animatingClose) return;
            _animatingClose = true;
            _activeGroupId = null;
            int gen = ++_animGen;

            if (!_motion || _canvas.Children.Count == 0)
            {
                FinishClose(gen);
                return;
            }

            Storyboard sb = new Storyboard();
            Timeline.SetDesiredFrameRate(sb, 60);
            Duration dur = new Duration(TimeSpan.FromMilliseconds(150));

            DoubleAnimation fade = new DoubleAnimation(0.0, dur);
            fade.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseIn };
            Storyboard.SetTarget(fade, _canvas);
            Storyboard.SetTargetProperty(fade, new PropertyPath("Opacity"));
            sb.Children.Add(fade);

            sb.Completed += delegate { FinishClose(gen); };
            _activeStoryboard = sb;
            sb.Begin();
        }

        public void HideImmediately()
        {
            _animGen++;
            _animatingClose = false;
            _activeGroupId = null;
            if (_activeStoryboard != null)
            {
                _activeStoryboard.Stop();
                _activeStoryboard = null;
            }
            _canvas.Children.Clear();
            _canvas.Opacity = 1.0;
            if (IsVisible) Hide();
        }

        private void FinishClose(int gen)
        {
            if (gen != _animGen) return;
            _animatingClose = false;
            _canvas.Children.Clear();
            _canvas.Opacity = 1.0;
            if (IsVisible) Hide();
            if (ClosedByUser != null) ClosedByUser();
        }

        private void RenderCard(ShelfGroup group, List<string> items, Rect localDock, Color accent, int opacityPct, Rect localArea, int gen)
        {
            Point origin;
            Rect box = ShelfLayout.ComputeCardRect(localDock, new Size(364, 336), localArea, out origin);
            Border panel = CreateGlassPanel(box.Width, box.Height, accent, opacityPct, 16);
            panel.Child = BuildGridPanelContent(group, items, accent, 4);
            Canvas.SetLeft(panel, box.Left);
            Canvas.SetTop(panel, box.Top);

            ScaleTransform st = new ScaleTransform(_motion ? 0.86 : 1.0, _motion ? 0.86 : 1.0);
            panel.RenderTransformOrigin = origin;
            panel.RenderTransform = st;
            panel.Opacity = _motion ? 0.0 : 1.0;
            _canvas.Opacity = 1.0;
            _canvas.Children.Add(panel);

            if (!_motion) return;
            Storyboard sb = new Storyboard();
            Timeline.SetDesiredFrameRate(sb, 60);
            Duration dur = new Duration(TimeSpan.FromMilliseconds(220));
            CubicEase ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            AddAnim(sb, panel, "Opacity", 0.0, 1.0, dur, ease, 0);
            AddAnim(sb, st, ScaleTransform.ScaleXProperty, 0.86, 1.0, dur, ease, 0);
            AddAnim(sb, st, ScaleTransform.ScaleYProperty, 0.86, 1.0, dur, ease, 0);
            _activeStoryboard = sb;
            sb.Begin();
        }

        private void RenderCenter(ShelfGroup group, List<string> items, Color accent, int opacityPct, Rect localArea, int gen)
        {
            Rect box = ShelfLayout.ComputeCenterRect(new Size(590, 430), localArea);
            Border panel = CreateGlassPanel(box.Width, box.Height, accent, opacityPct, 18);
            panel.Child = BuildGridPanelContent(group, items, accent, 6);
            Canvas.SetLeft(panel, box.Left);
            Canvas.SetTop(panel, box.Top);

            ScaleTransform st = new ScaleTransform(_motion ? 0.90 : 1.0, _motion ? 0.90 : 1.0);
            TranslateTransform tt = new TranslateTransform(0, _motion ? 20.0 : 0.0);
            TransformGroup tg = new TransformGroup();
            tg.Children.Add(st);
            tg.Children.Add(tt);
            panel.RenderTransformOrigin = new Point(0.5, 0.5);
            panel.RenderTransform = tg;
            panel.Opacity = _motion ? 0.0 : 1.0;
            _canvas.Opacity = 1.0;
            _canvas.Children.Add(panel);

            if (!_motion) return;
            Storyboard sb = new Storyboard();
            Timeline.SetDesiredFrameRate(sb, 60);
            Duration dur = new Duration(TimeSpan.FromMilliseconds(250));
            BackEase ease = new BackEase { Amplitude = 0.18, EasingMode = EasingMode.EaseOut };
            AddAnim(sb, panel, "Opacity", 0.0, 1.0, dur, ease, 0);
            AddAnim(sb, st, ScaleTransform.ScaleXProperty, 0.90, 1.0, dur, ease, 0);
            AddAnim(sb, st, ScaleTransform.ScaleYProperty, 0.90, 1.0, dur, ease, 0);
            AddAnim(sb, tt, TranslateTransform.YProperty, 20.0, 0.0, dur, ease, 0);
            _activeStoryboard = sb;
            sb.Begin();
        }

        private void RenderStrip(ShelfGroup group, List<string> items, Rect localDock, Color accent, int opacityPct, Rect localArea, int gen)
        {
            double desiredW = Math.Max(260, Math.Min(740, 152 + Math.Max(1, items.Count) * 78));
            Point origin;
            bool expandLeft;
            Rect box = ShelfLayout.ComputeStripRect(localDock, new Size(desiredW, 112), localArea, out origin, out expandLeft);
            Border panel = CreateGlassPanel(box.Width, box.Height, accent, opacityPct, 16);
            panel.Padding = new Thickness(12, 10, 12, 10);

            Grid layout = new Grid();
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(116) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            StackPanel side = new StackPanel();
            side.VerticalAlignment = VerticalAlignment.Center;
            side.Margin = new Thickness(0, 0, 10, 0);
            TextBlock title = new TextBlock();
            title.Text = group.Name ?? "分组";
            title.Foreground = Brushes.White;
            title.FontSize = 13;
            title.FontWeight = FontWeights.SemiBold;
            title.TextTrimming = TextTrimming.CharacterEllipsis;
            title.Effect = ShelfTheme.CreateTextShadow();
            side.Children.Add(title);

            TextBlock sub = new TextBlock();
            sub.Text = items.Count + " 项" + (DesktopShelfStore.NormalizeKind(group.Kind) == "folder" ? " · 直连" : "");
            sub.Foreground = new SolidColorBrush(Color.FromRgb(186, 198, 212));
            sub.FontSize = 11;
            sub.Margin = new Thickness(0, 2, 0, 6);
            side.Children.Add(sub);

            StackPanel ops = new StackPanel { Orientation = Orientation.Horizontal };
            ops.Children.Add(MakeHeaderButton(group.Pinned ? "解钉" : "图钉", accent, delegate
            {
                if (PinRequested != null) PinRequested(group.Id, !group.Pinned);
            }));
            ops.Children.Add(MakeHeaderButton("×", accent, delegate
            {
                if (group.Pinned && PinRequested != null) PinRequested(group.Id, false);
                else CloseAnimated("close-btn");
            }));
            side.Children.Add(ops);
            Grid.SetColumn(side, 0);
            layout.Children.Add(side);

            ScrollViewer sv = new ScrollViewer();
            sv.HorizontalScrollBarVisibility = ScrollBarVisibility.Auto;
            sv.VerticalScrollBarVisibility = ScrollBarVisibility.Disabled;
            sv.PreviewMouseWheel += delegate(object s, MouseWheelEventArgs we)
            {
                sv.ScrollToHorizontalOffset(sv.HorizontalOffset - we.Delta * 0.5);
                we.Handled = true;
            };

            StackPanel row = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            List<Border> tiles = new List<Border>();
            if (items.Count == 0)
            {
                row.Children.Add(MakeEmptyHint("空分组 · 拖入桌面文件添加引用"));
            }
            else
            {
                foreach (string path in items)
                {
                    Border tile = BuildItemTile(group, path, accent, 72, 84);
                    tile.Margin = new Thickness(0, 0, 6, 0);
                    if (_motion) tile.Opacity = 0.0;
                    tiles.Add(tile);
                    row.Children.Add(tile);
                }
            }
            sv.Content = row;
            Grid.SetColumn(sv, 1);
            layout.Children.Add(sv);
            panel.Child = layout;

            Canvas.SetLeft(panel, box.Left);
            Canvas.SetTop(panel, box.Top);
            ScaleTransform st = new ScaleTransform(_motion ? 0.18 : 1.0, 1.0);
            panel.RenderTransformOrigin = origin;
            panel.RenderTransform = st;
            panel.Opacity = _motion ? 0.0 : 1.0;
            _canvas.Opacity = 1.0;
            _canvas.Children.Add(panel);

            if (!_motion) return;
            Storyboard sb = new Storyboard();
            Timeline.SetDesiredFrameRate(sb, 60);
            Duration dur = new Duration(TimeSpan.FromMilliseconds(220));
            CubicEase ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            AddAnim(sb, panel, "Opacity", 0.0, 1.0, dur, ease, 0);
            AddAnim(sb, st, ScaleTransform.ScaleXProperty, 0.18, 1.0, dur, ease, 0);
            for (int i = 0; i < tiles.Count && i < 16; i++)
            {
                AddAnim(sb, tiles[i], "Opacity", 0.0, 1.0, new Duration(TimeSpan.FromMilliseconds(160)), ease, 40 + i * 18);
            }
            _activeStoryboard = sb;
            sb.Begin();
        }

        private void RenderRadial(ShelfGroup group, List<string> items, Rect localDock, Color accent, int opacityPct, Rect localArea, int gen)
        {
            Point center = new Point(localDock.Left + localDock.Width * 0.5, localDock.Top + localDock.Height * 0.5);
            Border hub = CreateGlassPanel(64, 64, accent, opacityPct, 32);
            hub.Padding = new Thickness(6);
            hub.Cursor = Cursors.Hand;
            StackPanel hubInner = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
            TextBlock hubTitle = new TextBlock
            {
                Text = group.Name ?? "收起",
                FontSize = 11,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                TextAlignment = TextAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 50
            };
            TextBlock hubHint = new TextBlock
            {
                Text = group.Pinned ? "已钉" : "收起",
                FontSize = 10,
                Foreground = new SolidColorBrush(accent),
                TextAlignment = TextAlignment.Center
            };
            hubInner.Children.Add(hubTitle);
            hubInner.Children.Add(hubHint);
            hub.Child = hubInner;
            hub.MouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
            {
                if (group.Pinned && PinRequested != null) PinRequested(group.Id, false);
                else CloseAnimated("radial-hub");
                e.Handled = true;
            };
            Canvas.SetLeft(hub, center.X - 32);
            Canvas.SetTop(hub, center.Y - 32);
            _canvas.Opacity = 1.0;
            _canvas.Children.Add(hub);

            if (items.Count == 0)
            {
                Border emptyPill = CreateGlassPanel(210, 44, accent, opacityPct, 12);
                emptyPill.Padding = new Thickness(12, 8, 12, 8);
                emptyPill.Child = MakeEmptyHint("空分组 · 拖文件到入口图标");
                Canvas.SetLeft(emptyPill, Math.Max(12, Math.Min(localArea.Width - 222, center.X + 44)));
                Canvas.SetTop(emptyPill, Math.Max(12, Math.Min(localArea.Height - 56, center.Y - 22)));
                _canvas.Children.Add(emptyPill);
                return;
            }

            bool hasOverflow = items.Count > 12;
            int nodeCount = hasOverflow ? 12 : items.Count;
            double nodeSize = 74;
            List<ShelfNodePos> nodes = ShelfLayout.ComputeRadialNodes(center, nodeCount, nodeSize, localArea);

            Storyboard sb = _motion ? new Storyboard() : null;
            if (sb != null) Timeline.SetDesiredFrameRate(sb, 60);
            Duration dur = new Duration(TimeSpan.FromMilliseconds(260));
            BackEase ease = new BackEase { Amplitude = 0.28, EasingMode = EasingMode.EaseOut };

            for (int i = 0; i < nodes.Count; i++)
            {
                ShelfNodePos pos = nodes[i];
                Border nodeEl;
                if (hasOverflow && i == nodes.Count - 1)
                {
                    nodeEl = CreateGlassPanel(nodeSize, nodeSize, accent, opacityPct, 20);
                    nodeEl.Padding = new Thickness(6);
                    nodeEl.Cursor = Cursors.Hand;
                    StackPanel sp = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
                    sp.Children.Add(new TextBlock
                    {
                        Text = "+" + (items.Count - 11),
                        FontSize = 16,
                        FontWeight = FontWeights.Bold,
                        Foreground = new SolidColorBrush(accent),
                        HorizontalAlignment = HorizontalAlignment.Center
                    });
                    sp.Children.Add(new TextBlock
                    {
                        Text = "展开全部",
                        FontSize = 10.5,
                        Foreground = Brushes.White,
                        HorizontalAlignment = HorizontalAlignment.Center
                    });
                    nodeEl.Child = sp;
                    nodeEl.MouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
                    {
                        if (AnimationRequested != null) AnimationRequested(group.Id, "card");
                        e.Handled = true;
                    };
                }
                else
                {
                    nodeEl = BuildItemTile(group, items[i], accent, nodeSize, nodeSize);
                    nodeEl.CornerRadius = new CornerRadius(16);
                    nodeEl.Background = ShelfTheme.CreateGlassBrush(accent, opacityPct, 1.04);
                    nodeEl.BorderBrush = ShelfTheme.CreateBorderBrush(accent, 0.78);
                    nodeEl.BorderThickness = new Thickness(1);
                }

                Canvas.SetLeft(nodeEl, pos.X);
                Canvas.SetTop(nodeEl, pos.Y);

                double startDx = center.X - (pos.X + nodeSize * 0.5);
                double startDy = center.Y - (pos.Y + nodeSize * 0.5);
                ScaleTransform st = new ScaleTransform(_motion ? 0.35 : 1.0, _motion ? 0.35 : 1.0);
                TranslateTransform tt = new TranslateTransform(_motion ? startDx : 0.0, _motion ? startDy : 0.0);
                TransformGroup tg = new TransformGroup();
                tg.Children.Add(st);
                tg.Children.Add(tt);
                nodeEl.RenderTransformOrigin = new Point(0.5, 0.5);
                nodeEl.RenderTransform = tg;
                if (_motion) nodeEl.Opacity = 0.0;
                _canvas.Children.Add(nodeEl);

                if (sb != null)
                {
                    int delay = i * 16;
                    AddAnim(sb, nodeEl, "Opacity", 0.0, 1.0, dur, ease, delay);
                    AddAnim(sb, st, ScaleTransform.ScaleXProperty, 0.35, 1.0, dur, ease, delay);
                    AddAnim(sb, st, ScaleTransform.ScaleYProperty, 0.35, 1.0, dur, ease, delay);
                    AddAnim(sb, tt, TranslateTransform.XProperty, startDx, 0.0, dur, ease, delay);
                    AddAnim(sb, tt, TranslateTransform.YProperty, startDy, 0.0, dur, ease, delay);
                }
            }
            if (sb != null)
            {
                _activeStoryboard = sb;
                sb.Begin();
            }
        }

        private Border CreateGlassPanel(double width, double height, Color accent, int opacityPct, double radius)
        {
            Border panel = new Border();
            panel.Width = width;
            panel.Height = height;
            panel.CornerRadius = new CornerRadius(radius);
            panel.Background = ShelfTheme.CreateGlassBrush(accent, opacityPct, 1.08);
            panel.BorderBrush = ShelfTheme.CreateBorderBrush(accent, 0.88);
            panel.BorderThickness = new Thickness(1.2);
            panel.Padding = new Thickness(14);
            panel.Effect = ShelfTheme.CreatePanelGlow(accent);
            return panel;
        }

        private UIElement BuildGridPanelContent(ShelfGroup group, List<string> items, Color accent, int cols)
        {
            Grid root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            DockPanel header = new DockPanel { Margin = new Thickness(0, 0, 0, 10) };
            StackPanel rightBtns = new StackPanel { Orientation = Orientation.Horizontal };
            DockPanel.SetDock(rightBtns, Dock.Right);

            if (DesktopShelfStore.NormalizeKind(group.Kind) == "folder" && !string.IsNullOrEmpty(group.FolderPath))
            {
                rightBtns.Children.Add(MakeHeaderButton("打开目录", accent, delegate
                {
                    if (OpenFolderRequested != null) OpenFolderRequested(group.FolderPath);
                    else Native.OpenPath(group.FolderPath);
                }));
            }
            rightBtns.Children.Add(MakeHeaderButton(group.Pinned ? "已钉常开" : "图钉", accent, delegate
            {
                if (PinRequested != null) PinRequested(group.Id, !group.Pinned);
            }));
            rightBtns.Children.Add(MakeHeaderButton("切动画", accent, delegate
            {
                string next = NextAnimation(group.Animation);
                if (AnimationRequested != null) AnimationRequested(group.Id, next);
            }));
            rightBtns.Children.Add(MakeHeaderButton("×", accent, delegate
            {
                if (group.Pinned && PinRequested != null) PinRequested(group.Id, false);
                else CloseAnimated("close-btn");
            }));
            header.Children.Add(rightBtns);

            StackPanel titleStack = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            TextBlock title = new TextBlock
            {
                Text = group.Name ?? "分组",
                FontSize = 14.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = Brushes.White,
                Effect = ShelfTheme.CreateTextShadow()
            };
            TextBlock count = new TextBlock
            {
                Text = " · " + items.Count + " 项" + (DesktopShelfStore.NormalizeKind(group.Kind) == "folder" ? "（文件夹直连）" : ""),
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(190, 204, 218)),
                VerticalAlignment = VerticalAlignment.Center
            };
            titleStack.Children.Add(title);
            titleStack.Children.Add(count);
            header.Children.Add(titleStack);
            Grid.SetRow(header, 0);
            root.Children.Add(header);

            ScrollViewer sv = new ScrollViewer();
            sv.VerticalScrollBarVisibility = ScrollBarVisibility.Auto;
            sv.HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled;
            if (items.Count == 0)
            {
                sv.Content = MakeEmptyHint("暂无项目 · 把桌面文件拖到入口卡片即可添加引用");
            }
            else
            {
                WrapPanel wrap = new WrapPanel { Orientation = Orientation.Horizontal };
                foreach (string path in items)
                {
                    Border tile = BuildItemTile(group, path, accent, 78, 84);
                    tile.Margin = new Thickness(3);
                    wrap.Children.Add(tile);
                }
                sv.Content = wrap;
            }
            Grid.SetRow(sv, 1);
            root.Children.Add(sv);
            return root;
        }

        private Border BuildItemTile(ShelfGroup group, string path, Color accent, double w, double h)
        {
            Border tile = new Border();
            tile.Width = w;
            tile.Height = h;
            tile.CornerRadius = new CornerRadius(10);
            tile.Padding = new Thickness(5, 6, 5, 5);
            tile.Background = new SolidColorBrush(Color.FromArgb(26, 255, 255, 255));
            tile.BorderBrush = new SolidColorBrush(Color.FromArgb(40, 255, 255, 255));
            tile.BorderThickness = new Thickness(1);
            tile.Cursor = Cursors.Hand;
            tile.ToolTip = path;

            Brush normalBg = tile.Background;
            Brush hoverBg = ShelfTheme.CreateTileBrush(accent);
            tile.MouseEnter += delegate { tile.Background = hoverBg; };
            tile.MouseLeave += delegate { tile.Background = normalBg; };

            StackPanel stack = new StackPanel { Orientation = Orientation.Vertical, VerticalAlignment = VerticalAlignment.Center };
            FrameworkElement icon = ShelfTheme.BuildItemIcon(path, 32);
            icon.HorizontalAlignment = HorizontalAlignment.Center;
            icon.Margin = new Thickness(0, 1, 0, 4);
            stack.Children.Add(icon);

            TextBlock lbl = new TextBlock
            {
                Text = ShelfTheme.ShortLabel(path),
                FontSize = 11,
                Foreground = new SolidColorBrush(Color.FromRgb(240, 244, 248)),
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                MaxHeight = 29,
                TextTrimming = TextTrimming.CharacterEllipsis,
                Effect = ShelfTheme.CreateTextShadow()
            };
            stack.Children.Add(lbl);
            tile.Child = stack;

            tile.PreviewMouseLeftButtonDown += delegate(object s, MouseButtonEventArgs e)
            {
                _dragTile = tile;
                _dragPath = path;
                _tilePressed = true;
                Native.GetCursorPos(out _tilePressPx);
            };
            tile.PreviewMouseMove += delegate(object s, MouseEventArgs e)
            {
                if (!_tilePressed || _dragTile != tile || e.LeftButton != MouseButtonState.Pressed) return;
                POINT curPx;
                if (!Native.GetCursorPos(out curPx)) return;
                double dx = curPx.X - _tilePressPx.X;
                double dy = curPx.Y - _tilePressPx.Y;
                if (dx * dx + dy * dy >= 36.0)
                {
                    _tilePressed = false;
                    _draggingOut = true;
                    try
                    {
                        DataObject data = new DataObject(DataFormats.FileDrop, new string[] { _dragPath });
                        DragDrop.DoDragDrop(tile, data, DragDropEffects.Copy | DragDropEffects.Link);
                    }
                    catch (Exception ex)
                    {
                        Log.Write("shelf: drag out failed: " + ex.Message);
                    }
                    finally
                    {
                        _draggingOut = false;
                    }
                }
            };
            tile.PreviewMouseLeftButtonUp += delegate(object s, MouseButtonEventArgs e)
            {
                if (_tilePressed && _dragTile == tile)
                {
                    _tilePressed = false;
                    Native.OpenPath(path);
                    if (!_pinned) CloseAnimated("launch");
                    e.Handled = true;
                }
            };

            ContextMenu menu = new ContextMenu();
            menu.Opened += delegate { _menuOpen = true; };
            menu.Closed += delegate { _menuOpen = false; };
            MenuItem openMi = new MenuItem { Header = "打开" };
            openMi.Click += delegate
            {
                Native.OpenPath(path);
                if (!_pinned) CloseAnimated("ctx-open");
            };
            menu.Items.Add(openMi);

            MenuItem revealMi = new MenuItem { Header = "在资源管理器中定位" };
            revealMi.Click += delegate { Native.RevealInExplorer(path); };
            menu.Items.Add(revealMi);

            if (group != null && DesktopShelfStore.NormalizeKind(group.Kind) == "group")
            {
                menu.Items.Add(new Separator());
                MenuItem remMi = new MenuItem { Header = "从分组移除引用（不删磁盘文件）" };
                remMi.Click += delegate
                {
                    if (RemoveItemRequested != null) RemoveItemRequested(group.Id, path);
                };
                menu.Items.Add(remMi);
            }
            tile.ContextMenu = menu;
            return tile;
        }

        private Button MakeHeaderButton(string text, Color accent, Action onClick)
        {
            Button btn = new Button();
            btn.Content = text;
            btn.FontSize = 11;
            btn.Padding = new Thickness(8, 3, 8, 3);
            btn.Margin = new Thickness(4, 0, 0, 0);
            btn.Foreground = Brushes.White;
            btn.Background = new SolidColorBrush(Color.FromArgb(64, 24, 30, 42));
            btn.BorderBrush = ShelfTheme.CreateBorderBrush(accent, 0.7);
            btn.BorderThickness = new Thickness(1);
            btn.Cursor = Cursors.Hand;
            btn.Click += delegate { if (onClick != null) onClick(); };
            return btn;
        }

        private static TextBlock MakeEmptyHint(string text)
        {
            return new TextBlock
            {
                Text = text,
                FontSize = 12,
                Foreground = new SolidColorBrush(Color.FromRgb(186, 198, 212)),
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(10)
            };
        }

        private static string NextAnimation(string cur)
        {
            string norm = DesktopShelfStore.NormalizeAnimation(cur);
            if (norm == "card") return "center";
            if (norm == "center") return "strip";
            if (norm == "strip") return "radial";
            return "card";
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

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;

namespace PenguinWall
{
    /// <summary>
    /// The wallpaper window sits behind the desktop icon layer, so its page never sees a real
    /// mouse message. Wallpaper Engine solves that with a global input hook; this polls the
    /// cursor (25 Hz, one GetCursorPos + three key checks - cheap) and pushes positions and
    /// button edges into the page, where the bridge script re-dispatches them as DOM events.
    /// </summary>
    internal static class Pointer
    {
        private sealed class Feed
        {
            public CoreWebView2 View;
            public double DipWidth;
            public double DipHeight;
            public System.Drawing.Rectangle Bounds;
        }

        private static readonly List<Feed> _feeds = new List<Feed>();
        private static DispatcherTimer _timer;
        private static int _lastX = int.MinValue;
        private static int _lastY = int.MinValue;
        private static int _lastButtons = -1;

        public static void Attach(CoreWebView2 view, double dipWidth, double dipHeight,
                                  System.Drawing.Rectangle bounds)
        {
            if (view == null || dipWidth <= 0 || dipHeight <= 0) return;
            RemoveFeed(view);
            Feed feed = new Feed();
            feed.View = view;
            feed.DipWidth = dipWidth;
            feed.DipHeight = dipHeight;
            feed.Bounds = bounds;
            _feeds.Add(feed);
            EnsureTimer();
            Log.Write("pointer: forwarding mouse to " + bounds.Width + "x" + bounds.Height
                      + " surface (" + (int)dipWidth + "x" + (int)dipHeight + " dip)");
        }

        public static void Detach(CoreWebView2 view)
        {
            int before = _feeds.Count;
            RemoveFeed(view);
            if (before > 0 && _feeds.Count == 0 && _timer != null && _timer.IsEnabled)
            {
                _timer.Stop();
                Log.Write("pointer: timer stopped (no active feeds)");
            }
        }

        private static void RemoveFeed(CoreWebView2 view)
        {
            for (int i = _feeds.Count - 1; i >= 0; i--)
                if (_feeds[i].View == view) _feeds.RemoveAt(i);
        }

        public static void Reset()
        {
            _lastX = int.MinValue;
            _lastY = int.MinValue;
            _lastButtons = -1;
        }

        private static void EnsureTimer()
        {
            if (_timer == null)
            {
                _timer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher.CurrentDispatcher);
                _timer.Interval = TimeSpan.FromMilliseconds(40);
                _timer.Tick += delegate { Pump(); };
            }
            if (!_timer.IsEnabled) _timer.Start();
        }

        private static void Pump()
        {
            if (_feeds.Count == 0) return;

            POINT point;
            if (!Native.GetCursorPos(out point)) return;

            int buttons = 0;
            if ((Native.GetAsyncKeyState(Native.VK_LBUTTON) & 0x8000) != 0) buttons |= 1;
            if ((Native.GetAsyncKeyState(Native.VK_RBUTTON) & 0x8000) != 0) buttons |= 2;
            if ((Native.GetAsyncKeyState(Native.VK_MBUTTON) & 0x8000) != 0) buttons |= 4;

            if (point.X == _lastX && point.Y == _lastY && buttons == _lastButtons) return;
            _lastX = point.X;
            _lastY = point.Y;
            _lastButtons = buttons;

            for (int i = 0; i < _feeds.Count; i++)
            {
                Feed feed = _feeds[i];
                System.Drawing.Rectangle bounds = feed.Bounds;
                if (point.X < bounds.Left || point.X >= bounds.Right) continue;
                if (point.Y < bounds.Top || point.Y >= bounds.Bottom) continue;

                // Screen pixels -> the page's CSS pixels: the surface is exactly one monitor.
                double x = (point.X - bounds.Left) * (feed.DipWidth / bounds.Width);
                double y = (point.Y - bounds.Top) * (feed.DipHeight / bounds.Height);
                string json = "{\"type\":\"penguin-mouse\",\"x\":" + Num(x) + ",\"y\":" + Num(y)
                              + ",\"buttons\":" + buttons + "}";
                try { feed.View.PostWebMessageAsJson(json); }
                catch (Exception) { }
            }
        }

        private static string Num(double value)
        {
            return Math.Round(value, 1).ToString(CultureInfo.InvariantCulture);
        }
    }
}

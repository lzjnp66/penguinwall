using System;
using System.Runtime.InteropServices;

namespace PenguinWall
{
    /// <summary>
    /// The media keys, grabbed with RegisterHotKey so the wallpaper can be driven from the keyboard
    /// while the panel is closed. This is a real global grab: while it is on, other players
    /// (网易云, Spotify, 浏览器) never see those keys. That is why it is a setting with a warning
    /// next to it, and why turning it off gives the keys straight back to Windows.
    /// </summary>
    internal sealed class Hotkeys : IDisposable
    {
        public const int WM_HOTKEY = 0x0312;

        /// <summary>WM_HOTKEY carries these back in wParam.</summary>
        public const int IdPlayPause = 11;
        public const int IdNext = 12;
        public const int IdPrevious = 13;

        private const uint MOD_NOREPEAT = 0x4000;   // hold the key, get one press
        private const uint VK_MEDIA_NEXT_TRACK = 0xB0;
        private const uint VK_MEDIA_PREV_TRACK = 0xB1;
        private const uint VK_MEDIA_PLAY_PAUSE = 0xB3;

        private IntPtr _hwnd = IntPtr.Zero;
        private bool _enabled;
        private bool _registered;
        private readonly string _origin;

        public Hotkeys(bool enabled, string origin)
        {
            _enabled = enabled;
            _origin = origin;   // why they are off, when they are off
        }

        public bool Enabled { get { return _enabled; } }

        /// <summary>Registration needs an HWND to post WM_HOTKEY to: call once the panel exists.</summary>
        public void Attach(IntPtr hwnd)
        {
            _hwnd = hwnd;
            if (!_enabled)
            {
                Log.Write("hotkey: media keys off (" + (_origin ?? "setting") + ")"
                          + " - Windows and other players keep them");
                return;
            }
            Apply();
        }

        public void SetEnabled(bool enabled)
        {
            _enabled = enabled;
            Apply();
        }

        /// <summary>wParam of a WM_HOTKEY -> a name for the log.</summary>
        public static string NameOf(int id)
        {
            if (id == IdPlayPause) return "play/pause";
            if (id == IdNext) return "next";
            if (id == IdPrevious) return "previous";
            return "hotkey " + id;
        }

        private void Apply()
        {
            if (_hwnd == IntPtr.Zero) return;
            if (_enabled && !_registered) Register();
            else if (!_enabled && _registered) Unregister();
        }

        private void Register()
        {
            int failed = 0;
            if (!Bind(IdPlayPause, VK_MEDIA_PLAY_PAUSE)) failed++;
            if (!Bind(IdNext, VK_MEDIA_NEXT_TRACK)) failed++;
            if (!Bind(IdPrevious, VK_MEDIA_PREV_TRACK)) failed++;
            _registered = failed < 3;

            Log.Write("hotkey: media keys " + (_registered ? "on" : "off")
                      + " (play/pause, next, previous)"
                      + (failed > 0 ? ", " + failed + " could not be registered" : "")
                      + (failed > 0 ? " - another program probably has them" : ""));
        }

        private bool Bind(int id, uint vk)
        {
            if (RegisterHotKey(_hwnd, id, MOD_NOREPEAT, vk)) return true;
            Log.Write("hotkey: RegisterHotKey failed for 0x" + vk.ToString("X2")
                      + " (error " + Marshal.GetLastWin32Error() + ")");
            return false;
        }

        private void Unregister()
        {
            Unbind(IdPlayPause, VK_MEDIA_PLAY_PAUSE);
            Unbind(IdNext, VK_MEDIA_NEXT_TRACK);
            Unbind(IdPrevious, VK_MEDIA_PREV_TRACK);
            _registered = false;
            Log.Write("hotkey: media keys off (" + (_origin ?? "setting")
                      + ") - Windows and other players get them back");
        }

        private void Unbind(int id, uint vk)
        {
            try { UnregisterHotKey(_hwnd, id); }
            catch (Exception ex) { Log.Write("hotkey: UnregisterHotKey 0x" + vk.ToString("X2") + " failed: " + ex.Message); }
        }

        public void Dispose()
        {
            if (_registered) Unregister();
            _hwnd = IntPtr.Zero;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    }
}

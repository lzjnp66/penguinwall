using System;
using System.Collections.Generic;
using System.IO;

namespace PenguinWall
{
    /// <summary>§3.4C 桌面组件插件宿主命令处理。</summary>
    internal sealed partial class MainWindow
    {
        private void HookDesktopWidgetEvents()
        {
            if (_engine == null || _engine.DesktopWidgets == null) return;
            _engine.DesktopWidgets.RequestOpenPanel += delegate
            {
                Raise();
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "openDesktopWidgetsTab";
                Send(msg);
            };
            _engine.DesktopWidgets.RequestPlayPause += delegate { ToggleMusic("widget"); };
            _engine.DesktopWidgets.RequestPrevTrack += delegate { PreviousTrack("widget"); };
            _engine.DesktopWidgets.RequestNextTrack += delegate { NextTrack("widget"); };
            _engine.DesktopWidgets.RequestSeek += delegate(double posMs)
            {
                _engine.Music.Seek(posMs);
                SendMusicState();
            };
            _engine.DesktopWidgets.RequestReaderAction += delegate(string action)
            {
                HandleReaderWidgetAction(action);
            };
            _engine.DesktopWidgets.Notice += delegate(string text, string level)
            {
                Toast(text, level);
            };
            MusicStateChanged += SyncDesktopWidgetsMusic;
            SyncDesktopWidgetsMusic();
        }

        private void SyncDesktopWidgetsMusic()
        {
            if (_engine == null || _engine.DesktopWidgets == null) return;
            bool hasTrack = _now != null || _engine.Music.IsOpen;
            string title = _now != null ? (Str(_now, "name") ?? "") : "";
            string singer = _now != null ? (Str(_now, "singer") ?? "") : "";
            string coverUrl = _now != null ? (Str(_now, "pic") ?? "") : "";
            double dur = _engine.Music.DurationMs > 0
                ? _engine.Music.DurationMs
                : (_now != null ? Num(_now, "durationMs") : 0.0);
            _engine.DesktopWidgets.SetMusicSnapshot(
                title, singer, coverUrl, _engine.Music.Playing, hasTrack, _engine.Music.PositionMs, dur);
        }

        private void WidgetsCommand(Dictionary<string, object> message)
        {
            if (_engine == null || _engine.DesktopWidgets == null) return;
            string action = (Str(message, "action") ?? "").Trim();
            string msg = "";
            bool ok = false;

            switch (action)
            {
                case "rescan":
                {
                    int count;
                    ok = _engine.DesktopWidgets.Rescan(out count, out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "toggleWidget":
                {
                    ok = _engine.DesktopWidgets.SetWidgetEnabled(Str(message, "id"), Bool(message, "enabled"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "setScale":
                {
                    ok = _engine.DesktopWidgets.SetWidgetScale(Str(message, "id"), Int(message, "scale"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "togglePin":
                {
                    ok = _engine.DesktopWidgets.SetWidgetPinned(Str(message, "id"), Bool(message, "pinned"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "resetPosition":
                {
                    ok = _engine.DesktopWidgets.ResetWidgetPosition(Str(message, "id"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "reload":
                {
                    ok = _engine.DesktopWidgets.ReloadWidget(Str(message, "id"), out msg);
                    Toast(msg, ok ? "info" : "warn");
                    break;
                }
                case "openFolder":
                {
                    string dir = _engine.DesktopWidgets.WidgetsDir;
                    if (!string.IsNullOrEmpty(dir))
                    {
                        try
                        {
                            if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                            Native.OpenPath(dir);
                        }
                        catch (Exception ex)
                        {
                            Toast("无法打开组件目录：" + ex.Message, "warn");
                        }
                    }
                    return;
                }
                default:
                    Log.Write("widgets: unknown action " + action);
                    return;
            }
            SendSettingsPatch();
        }
    }
}

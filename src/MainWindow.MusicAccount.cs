using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;

namespace PenguinWall
{
    /// <summary>
    /// §3.4.5 音乐平台官方账号接入（阶段 1 · 网易云音乐闭环）：
    /// DPAPI 凭证加解密、边车进程重建自愈同步、懒验证、扫码状态机、只读歌单(前30首)/日推、播放直链解析。
    /// 严禁明文落盘、严禁日志打印 Cookie、严禁下发 Cookie 到前端 DOM。
    /// </summary>
    internal sealed partial class MainWindow
    {
        private MusicAccountVault _musicAccounts;
        private readonly object _wySyncLock = new object();
        private int _wySyncedPid;
        private bool _wyVerifiedThisSession;
        private bool _wyVerifying;

        private bool MusicAccountEnabled()
        {
            return _engine.Config.GetBool("music_account_enabled", true);
        }

        private string MusicAccountPriority()
        {
            string raw = (_engine.Config.Get("music_account_priority", "account_first") ?? "account_first").Trim().ToLowerInvariant();
            if (raw == "lx_first" || raw == "account_only") return raw;
            return "account_first";
        }

        private string MusicAccountQuality()
        {
            string raw = (_engine.Config.Get("music_account_quality", "exhigh") ?? "exhigh").Trim().ToLowerInvariant();
            if (raw == "standard" || raw == "exhigh" || raw == "lossless" || raw == "hires") return raw;
            return "exhigh";
        }

        private Dictionary<string, object> MusicAccountPayload()
        {
            Dictionary<string, object> payload = new Dictionary<string, object>();
            bool enabled = MusicAccountEnabled();
            payload["enabled"] = enabled;
            payload["priority"] = MusicAccountPriority();
            payload["quality"] = MusicAccountQuality();

            if (!enabled || _musicAccounts == null)
            {
                Dictionary<string, object> off = new Dictionary<string, object>();
                off["loggedIn"] = false;
                off["verified"] = false;
                off["state"] = enabled ? "logged_out" : "disabled";
                off["needsReentry"] = false;
                off["uid"] = "";
                off["nickname"] = "";
                off["avatarUrl"] = "";
                off["vipType"] = 0;
                off["vipLabel"] = "";
                off["updatedAt"] = 0L;
                payload["wy"] = off;
            }
            else
            {
                string label = _wyVerifying ? "verifying" : null;
                payload["wy"] = _musicAccounts.PublicPayload("wy", _wyVerifiedThisSession, label);
            }
            return payload;
        }

        private void SendMusicAccountState()
        {
            if (!_uiReady || _panelDormant) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "musicAccountState";
            msg["account"] = MusicAccountPayload();
            Send(msg);
        }

        private bool EnsureWySessionSyncedSync(CoreSidecar core, out string error)
        {
            error = null;
            if (!MusicAccountEnabled())
            {
                error = "网易云账号功能已关闭";
                return false;
            }
            if (_musicAccounts == null)
            {
                error = "账号凭证库未初始化";
                return false;
            }
            string cookie = _musicAccounts.GetCookie("wy");
            if (string.IsNullOrEmpty(cookie))
            {
                error = "尚未登录网易云账号";
                return false;
            }
            if (core == null || !core.Ready)
            {
                error = "边车服务未就绪";
                return false;
            }

            lock (_wySyncLock)
            {
                if (core.Pid > 0 && _wySyncedPid == core.Pid) return true;
                Dictionary<string, object> req = new Dictionary<string, object>();
                req["cookie"] = cookie;
                MusicAccountRecord rec = _musicAccounts.GetRecord("wy");
                if (rec != null && !string.IsNullOrEmpty(rec.Uid))
                {
                    Dictionary<string, object> prof = new Dictionary<string, object>();
                    prof["uid"] = rec.Uid;
                    prof["nickname"] = rec.Nickname ?? "";
                    prof["avatarUrl"] = rec.AvatarUrl ?? "";
                    prof["vipType"] = rec.VipType;
                    prof["vipLabel"] = rec.VipLabel ?? "";
                    req["profile"] = prof;
                }

                int status;
                string postErr;
                Dictionary<string, object> res = core.PostJsonSync("/v1/account/wy/session", req, 5000, out status, out postErr);
                if (res == null || status != 200 || !Bool(res, "ok"))
                {
                    error = postErr ?? "边车会话同步失败";
                    return false;
                }
                _wySyncedPid = core.Pid;
                return true;
            }
        }

        private void ClearSidecarWySessionAsync(CoreSidecar core)
        {
            if (core == null) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> req = new Dictionary<string, object>();
                req["clear"] = true;
                int status;
                string err;
                core.PostJsonSync("/v1/account/wy/session", req, 3000, out status, out err);
            });
        }

        private void HandleWyAccountExpired(CoreSidecar core, string reason)
        {
            lock (_wySyncLock)
            {
                _wySyncedPid = 0;
                _wyVerifiedThisSession = false;
                _wyVerifying = false;
                if (_musicAccounts != null) _musicAccounts.Clear("wy");
            }
            ClearSidecarWySessionAsync(core);
            Log.Write("music-account: wy session expired (" + (reason ?? "301") + ")");
            Dispatcher.BeginInvoke((Action)delegate
            {
                Toast("网易云登录已过期，已自动回退到音源脚本，请重新扫码", "warn");
                SendMusicAccountState();
                SendSettingsPatch();
            });
        }

        private void MusicAccountCommand(Dictionary<string, object> message)
        {
            string action = (Str(message, "action") ?? "").Trim();
            CoreSidecar core = _engine.Core;

            switch (action)
            {
                case "lazyVerify":
                {
                    if (!MusicAccountEnabled() || _musicAccounts == null || !_musicAccounts.Has("wy"))
                        return; // 未登录零外部网络请求
                    if (_wyVerifiedThisSession || _wyVerifying)
                        return;
                    if (core == null || !core.Ready)
                        return;
                    VerifyWyAccountAsync(core, true);
                    return;
                }

                case "status":
                {
                    if (!MusicAccountEnabled())
                    {
                        SendMusicAccountState();
                        return;
                    }
                    bool verify = Bool(message, "verify");
                    if (verify && _musicAccounts != null && _musicAccounts.Has("wy"))
                    {
                        if (core == null || !core.Ready)
                        {
                            Toast("边车未就绪，稍后再试", "warn");
                            SendMusicAccountState();
                            return;
                        }
                        VerifyWyAccountAsync(core, false);
                    }
                    else
                    {
                        SendMusicAccountState();
                    }
                    return;
                }

                case "qrCreate":
                {
                    if (!MusicAccountEnabled())
                    {
                        SendQrError("created", "网易云账号功能已关闭");
                        return;
                    }
                    if (core == null || !core.Ready)
                    {
                        SendQrError("created", "边车服务尚未就绪");
                        return;
                    }
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        int status;
                        string err;
                        Dictionary<string, object> res = core.PostJsonSync("/v1/account/wy/qr/create", null, 15000, out status, out err);
                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            Dictionary<string, object> reply = new Dictionary<string, object>();
                            reply["type"] = "musicAccountQr";
                            reply["action"] = "created";
                            if (res != null && Bool(res, "ok"))
                            {
                                reply["ok"] = true;
                                reply["key"] = Str(res, "key") ?? "";
                                reply["svg"] = Str(res, "svg") ?? "";
                            }
                            else
                            {
                                reply["ok"] = false;
                                reply["error"] = err ?? Str(res, "error") ?? "生成登录二维码失败";
                            }
                            Send(reply);
                        });
                    });
                    return;
                }

                case "qrCheck":
                {
                    string key = (Str(message, "key") ?? "").Trim();
                    if (key.Length == 0 || core == null || !core.Ready) return;
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        int status;
                        string err;
                        Dictionary<string, object> res = core.GetJsonSync(
                            "/v1/account/wy/qr/check?key=" + Uri.EscapeDataString(key), 15000, out status, out err);
                        int code = res != null ? Int(res, "code") : 0;
                        if (res != null && Bool(res, "ok") && code == 803)
                        {
                            // C# 内核拦截 cookie 写入 DPAPI，绝不转发到前端 DOM
                            string cookie = Str(res, "cookie") ?? "";
                            Dictionary<string, object> profile = MapOf(res, "profile");
                            if (!string.IsNullOrEmpty(cookie) && _musicAccounts != null)
                            {
                                _musicAccounts.Save("wy", cookie,
                                    Str(profile, "uid") ?? "",
                                    Str(profile, "nickname") ?? "",
                                    Str(profile, "avatarUrl") ?? "",
                                    profile != null ? Int(profile, "vipType") : 0,
                                    Str(profile, "vipLabel") ?? "");
                                lock (_wySyncLock)
                                {
                                    _wySyncedPid = core.Pid;
                                    _wyVerifiedThisSession = true;
                                    _wyVerifying = false;
                                }
                            }
                            Dispatcher.BeginInvoke((Action)delegate
                            {
                                Dictionary<string, object> reply = new Dictionary<string, object>();
                                reply["type"] = "musicAccountQr";
                                reply["action"] = "check";
                                reply["ok"] = true;
                                reply["code"] = 803;
                                reply["status"] = "authorized";
                                reply["account"] = MusicAccountPayload();
                                Send(reply);
                                SendMusicAccountState();
                                SendSettingsPatch();
                                Toast("网易云账号登录成功", "info");
                            });
                            return;
                        }

                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            Dictionary<string, object> reply = new Dictionary<string, object>();
                            reply["type"] = "musicAccountQr";
                            reply["action"] = "check";
                            reply["ok"] = res != null && Bool(res, "ok");
                            reply["code"] = code;
                            reply["status"] = res != null ? (Str(res, "status") ?? "") : "error";
                            reply["message"] = res != null ? (Str(res, "message") ?? "") : "";
                            if (code == 802 && res != null)
                            {
                                reply["nickname"] = Str(res, "nickname") ?? "";
                                reply["avatarUrl"] = Str(res, "avatarUrl") ?? "";
                            }
                            if (!Bool(reply, "ok"))
                                reply["error"] = err ?? (res != null ? Str(res, "error") : null) ?? "检查扫码状态失败";
                            Send(reply);
                        });
                    });
                    return;
                }

                case "cookieLogin":
                {
                    string rawCookie = (Str(message, "cookie") ?? "").Trim();
                    if (rawCookie.Length == 0)
                    {
                        Toast("请先粘贴网易云 Cookie（含 MUSIC_U）", "warn");
                        return;
                    }
                    if (core == null || !core.Ready)
                    {
                        Toast("边车服务尚未就绪", "warn");
                        return;
                    }
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        Dictionary<string, object> req = new Dictionary<string, object>();
                        req["cookie"] = rawCookie;
                        int s1;
                        string e1;
                        Dictionary<string, object> setRes = core.PostJsonSync("/v1/account/wy/session", req, 5000, out s1, out e1);
                        if (setRes == null || s1 != 200 || !Bool(setRes, "hasCookie"))
                        {
                            Dispatcher.BeginInvoke((Action)delegate { Toast("Cookie 格式无效", "warn"); });
                            return;
                        }

                        int s2;
                        string e2;
                        Dictionary<string, object> st = core.GetJsonSync("/v1/account/wy/status?verify=1", 15000, out s2, out e2);
                        if (st == null || s2 != 200 || !Bool(st, "ok"))
                        {
                            ClearSidecarWySessionAsync(core);
                            string msg = e2 ?? (st != null ? Str(st, "error") : null) ?? "Cookie 已失效或校验失败";
                            Dispatcher.BeginInvoke((Action)delegate { Toast("登录失败：" + msg, "warn"); });
                            return;
                        }

                        Dictionary<string, object> profile = MapOf(st, "profile");
                        if (_musicAccounts != null)
                        {
                            _musicAccounts.Save("wy", rawCookie,
                                Str(profile, "uid") ?? "",
                                Str(profile, "nickname") ?? "",
                                Str(profile, "avatarUrl") ?? "",
                                profile != null ? Int(profile, "vipType") : 0,
                                Str(profile, "vipLabel") ?? "");
                        }
                        lock (_wySyncLock)
                        {
                            _wySyncedPid = core.Pid;
                            _wyVerifiedThisSession = true;
                            _wyVerifying = false;
                        }
                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            SendMusicAccountState();
                            SendSettingsPatch();
                            Toast("网易云 Cookie 验证成功，已加密保存", "info");
                        });
                    });
                    return;
                }

                case "logout":
                {
                    lock (_wySyncLock)
                    {
                        _wySyncedPid = 0;
                        _wyVerifiedThisSession = false;
                        _wyVerifying = false;
                        if (_musicAccounts != null) _musicAccounts.Clear("wy");
                    }
                    ClearSidecarWySessionAsync(core);
                    Toast("已退出网易云账号", "info");
                    SendMusicAccountState();
                    SendSettingsPatch();
                    return;
                }

                case "playlists":
                {
                    bool refresh = Bool(message, "refresh");
                    FetchWyLibraryJson(core, "/v1/account/wy/playlists" + (refresh ? "?refresh=1" : ""),
                        "musicAccountPlaylists", null);
                    return;
                }

                case "playlist":
                {
                    string id = (Str(message, "id") ?? "").Trim();
                    if (id.Length == 0) return;
                    bool refresh = Bool(message, "refresh");
                    string path = "/v1/account/wy/playlist?id=" + Uri.EscapeDataString(id)
                        + "&limit=30" + (refresh ? "&refresh=1" : "");
                    FetchWyLibraryJson(core, path, "musicAccountPlaylist", id);
                    return;
                }

                case "daily":
                {
                    bool refresh = Bool(message, "refresh");
                    FetchWyLibraryJson(core, "/v1/account/wy/daily" + (refresh ? "?refresh=1" : ""),
                        "musicAccountDaily", null);
                    return;
                }
            }
        }

        private void SendQrError(string action, string error)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "musicAccountQr";
            reply["action"] = action;
            reply["ok"] = false;
            reply["error"] = error;
            Send(reply);
        }

        private void VerifyWyAccountAsync(CoreSidecar core, bool silent)
        {
            lock (_wySyncLock)
            {
                if (_wyVerifying) return;
                _wyVerifying = true;
            }
            if (!silent) SendMusicAccountState();

            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureWySessionSyncedSync(core, out syncErr))
                {
                    lock (_wySyncLock) { _wyVerifying = false; }
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        if (!silent) Toast("账号同步失败：" + (syncErr ?? "边车未就绪"), "warn");
                        SendMusicAccountState();
                    });
                    return;
                }

                int status;
                string err;
                Dictionary<string, object> res = core.GetJsonSync("/v1/account/wy/status?verify=1", 15000, out status, out err);
                lock (_wySyncLock) { _wyVerifying = false; }

                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleWyAccountExpired(core, err);
                    return;
                }

                if (res != null && status == 200 && Bool(res, "ok"))
                {
                    Dictionary<string, object> profile = MapOf(res, "profile");
                    if (_musicAccounts != null && profile != null)
                    {
                        _musicAccounts.UpdateProfile("wy",
                            Str(profile, "uid") ?? "",
                            Str(profile, "nickname") ?? "",
                            Str(profile, "avatarUrl") ?? "",
                            Int(profile, "vipType"),
                            Str(profile, "vipLabel") ?? "");
                    }
                    lock (_wySyncLock) { _wyVerifiedThisSession = true; }
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        SendMusicAccountState();
                        SendSettingsPatch();
                        if (!silent) Toast("网易云账号状态正常", "info");
                    });
                    return;
                }

                Dispatcher.BeginInvoke((Action)delegate
                {
                    if (!silent) Toast("刷新账号状态失败：" + (err ?? "网络错误"), "warn");
                    SendMusicAccountState();
                });
            });
        }

        private void FetchWyLibraryJson(CoreSidecar core, string path, string replyType, string playlistId)
        {
            if (core == null || !core.Ready)
            {
                Dictionary<string, object> fail = new Dictionary<string, object>();
                fail["type"] = replyType;
                fail["ok"] = false;
                if (playlistId != null) fail["playlistId"] = playlistId;
                fail["error"] = "边车服务尚未就绪";
                Send(fail);
                return;
            }

            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureWySessionSyncedSync(core, out syncErr))
                {
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        Dictionary<string, object> fail = new Dictionary<string, object>();
                        fail["type"] = replyType;
                        fail["ok"] = false;
                        if (playlistId != null) fail["playlistId"] = playlistId;
                        fail["error"] = syncErr ?? "请先登录网易云账号";
                        Send(fail);
                    });
                    return;
                }

                int status;
                string err;
                Dictionary<string, object> res = core.GetJsonSync(path, 20000, out status, out err);
                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleWyAccountExpired(core, err);
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        Dictionary<string, object> fail = new Dictionary<string, object>();
                        fail["type"] = replyType;
                        fail["ok"] = false;
                        if (playlistId != null) fail["playlistId"] = playlistId;
                        fail["error"] = "登录已过期，请重新扫码";
                        Send(fail);
                    });
                    return;
                }

                Dispatcher.BeginInvoke((Action)delegate
                {
                    Dictionary<string, object> reply = res != null
                        ? new Dictionary<string, object>(res)
                        : new Dictionary<string, object>();
                    reply["type"] = replyType;
                    if (playlistId != null && !reply.ContainsKey("playlistId")) reply["playlistId"] = playlistId;
                    if (status != 200 || !Bool(reply, "ok"))
                    {
                        reply["ok"] = false;
                        if (!reply.ContainsKey("error") || reply["error"] == null)
                            reply["error"] = err ?? "获取网易云数据失败";
                    }
                    Send(reply);
                });
            });
        }

        private void ResolveWyAccountUrl(CoreSidecar core, string songId,
            Action<string, bool, bool, string, string> done)
        {
            string level = MusicAccountQuality();
            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureWySessionSyncedSync(core, out syncErr))
                {
                    if (done != null) done(null, false, false, level, syncErr ?? "账号未登录");
                    return;
                }

                int status;
                string err;
                string path = "/v1/account/wy/url?id=" + Uri.EscapeDataString(songId)
                    + "&level=" + Uri.EscapeDataString(level);
                Dictionary<string, object> res = core.GetJsonSync(path, 15000, out status, out err);
                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleWyAccountExpired(core, err);
                    if (done != null) done(null, false, true, level, err ?? "登录已过期");
                    return;
                }

                if (res != null && status == 200 && Bool(res, "ok"))
                {
                    string url = Str(res, "url");
                    bool isTrial = Bool(res, "isTrial");
                    string actualLevel = Str(res, "level") ?? level;
                    if (!string.IsNullOrEmpty(url))
                    {
                        if (done != null) done(url, isTrial, false, actualLevel, null);
                        return;
                    }
                }

                string failMsg = err ?? (res != null ? Str(res, "error") : null) ?? "网易云直链不可用";
                if (done != null) done(null, false, false, level, failMsg);
            });
        }

        private static Dictionary<string, object> MapOf(Dictionary<string, object> parent, string key)
        {
            if (parent == null || string.IsNullOrEmpty(key)) return null;
            object raw;
            if (!parent.TryGetValue(key, out raw) || raw == null) return null;
            return raw as Dictionary<string, object>;
        }
    }
}

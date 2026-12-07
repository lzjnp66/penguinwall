using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;

namespace PenguinWall
{
    /// <summary>
    /// §3.4.5 音乐平台官方账号接入（网易云音乐 + QQ 音乐双平台闭环）：
    /// DPAPI 凭证加解密、边车进程重建自愈同步、懒验证、扫码状态机、只读歌单(前30首)/日推、播放直链解析。
    /// 严禁明文落盘、严禁日志打印 Cookie、严禁下发 Cookie 到前端 DOM。
    /// </summary>
    internal sealed partial class MainWindow
    {
        private static readonly string[] AccountPlatforms = new string[] { "wy", "tx" };

        private MusicAccountVault _musicAccounts;
        private readonly object _accountSyncLock = new object();
        private readonly Dictionary<string, int> _accountSyncedPid = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, bool> _accountVerified = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, bool> _accountVerifying = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);

        private static string NormalizeAccountPlatform(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            if (s == "tx") return "tx";
            return "wy";
        }

        private static string PlatformDisplayName(string platform)
        {
            return NormalizeAccountPlatform(platform) == "tx" ? "QQ 音乐" : "网易云";
        }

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

            for (int i = 0; i < AccountPlatforms.Length; i++)
            {
                string plat = AccountPlatforms[i];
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
                    payload[plat] = off;
                }
                else
                {
                    bool verified;
                    bool verifying;
                    lock (_accountSyncLock)
                    {
                        _accountVerified.TryGetValue(plat, out verified);
                        _accountVerifying.TryGetValue(plat, out verifying);
                    }
                    string label = verifying ? "verifying" : null;
                    payload[plat] = _musicAccounts.PublicPayload(plat, verified, label);
                }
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

        private void ResetAllAccountSyncStates()
        {
            lock (_accountSyncLock)
            {
                _accountSyncedPid.Clear();
                _accountVerified.Clear();
                _accountVerifying.Clear();
            }
        }

        private void ClearAllSidecarAccountSessionsAsync(CoreSidecar core)
        {
            if (core == null) return;
            for (int i = 0; i < AccountPlatforms.Length; i++)
            {
                ClearSidecarAccountSessionAsync(core, AccountPlatforms[i]);
            }
        }

        private bool EnsureAccountSessionSyncedSync(CoreSidecar core, string platform, out string error)
        {
            platform = NormalizeAccountPlatform(platform);
            string displayName = PlatformDisplayName(platform);
            error = null;
            if (!MusicAccountEnabled())
            {
                error = displayName + "账号功能已关闭";
                return false;
            }
            if (_musicAccounts == null)
            {
                error = "账号凭证库未初始化";
                return false;
            }
            string cookie = _musicAccounts.GetCookie(platform);
            if (string.IsNullOrEmpty(cookie))
            {
                error = "尚未登录" + displayName + "账号";
                return false;
            }
            if (core == null || !core.Ready)
            {
                error = "边车服务未就绪";
                return false;
            }

            lock (_accountSyncLock)
            {
                int syncedPid;
                if (core.Pid > 0 && _accountSyncedPid.TryGetValue(platform, out syncedPid) && syncedPid == core.Pid)
                    return true;

                Dictionary<string, object> req = new Dictionary<string, object>();
                req["cookie"] = cookie;
                MusicAccountRecord rec = _musicAccounts.GetRecord(platform);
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
                string path = "/v1/account/" + platform + "/session";
                Dictionary<string, object> res = core.PostJsonSync(path, req, 5000, out status, out postErr);
                if (res == null || status != 200 || !Bool(res, "ok"))
                {
                    error = postErr ?? "边车会话同步失败";
                    return false;
                }
                _accountSyncedPid[platform] = core.Pid;
                return true;
            }
        }

        private void ClearSidecarAccountSessionAsync(CoreSidecar core, string platform)
        {
            if (core == null) return;
            string plat = NormalizeAccountPlatform(platform);
            ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> req = new Dictionary<string, object>();
                req["clear"] = true;
                int status;
                string err;
                core.PostJsonSync("/v1/account/" + plat + "/session", req, 3000, out status, out err);
            });
        }

        private void HandleAccountExpired(CoreSidecar core, string platform, string reason)
        {
            platform = NormalizeAccountPlatform(platform);
            string displayName = PlatformDisplayName(platform);
            lock (_accountSyncLock)
            {
                _accountSyncedPid.Remove(platform);
                _accountVerified[platform] = false;
                _accountVerifying[platform] = false;
                if (_musicAccounts != null) _musicAccounts.Clear(platform);
            }
            ClearSidecarAccountSessionAsync(core, platform);
            Log.Write("music-account: " + platform + " session expired (" + (reason ?? "expired") + ")");
            Dispatcher.BeginInvoke((Action)delegate
            {
                Toast(displayName + "登录已过期，已自动回退到音源脚本，请重新扫码", "warn");
                SendMusicAccountState();
                SendSettingsPatch();
            });
        }

        private void MusicAccountCommand(Dictionary<string, object> message)
        {
            string action = (Str(message, "action") ?? "").Trim();
            string rawPlatform = Str(message, "platform");
            string platform = NormalizeAccountPlatform(rawPlatform);
            string displayName = PlatformDisplayName(platform);
            CoreSidecar core = _engine.Core;

            switch (action)
            {
                case "lazyVerify":
                {
                    if (!MusicAccountEnabled() || _musicAccounts == null || core == null || !core.Ready)
                        return;
                    if (!string.IsNullOrEmpty(rawPlatform))
                    {
                        if (!_musicAccounts.Has(platform)) return;
                        bool verified;
                        bool verifying;
                        lock (_accountSyncLock)
                        {
                            _accountVerified.TryGetValue(platform, out verified);
                            _accountVerifying.TryGetValue(platform, out verifying);
                        }
                        if (!verified && !verifying) VerifyAccountAsync(core, platform, true);
                        return;
                    }
                    for (int i = 0; i < AccountPlatforms.Length; i++)
                    {
                        string plat = AccountPlatforms[i];
                        if (!_musicAccounts.Has(plat)) continue; // 未登录零外部网络请求
                        bool verified;
                        bool verifying;
                        lock (_accountSyncLock)
                        {
                            _accountVerified.TryGetValue(plat, out verified);
                            _accountVerifying.TryGetValue(plat, out verifying);
                        }
                        if (!verified && !verifying) VerifyAccountAsync(core, plat, true);
                    }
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
                    if (verify && _musicAccounts != null && _musicAccounts.Has(platform))
                    {
                        if (core == null || !core.Ready)
                        {
                            Toast("边车未就绪，稍后再试", "warn");
                            SendMusicAccountState();
                            return;
                        }
                        VerifyAccountAsync(core, platform, false);
                    }
                    else
                    {
                        SendMusicAccountState();
                    }
                    return;
                }

                case "qrCreate":
                {
                    string loginType = (Str(message, "loginType") ?? "").Trim().ToLowerInvariant();
                    if (loginType != "wx") loginType = "qq";
                    if (!MusicAccountEnabled())
                    {
                        SendQrError(platform, "created", displayName + "账号功能已关闭");
                        return;
                    }
                    if (core == null || !core.Ready)
                    {
                        SendQrError(platform, "created", "边车服务尚未就绪");
                        return;
                    }
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        int status;
                        string err;
                        Dictionary<string, object> reqBody = null;
                        if (platform == "tx")
                        {
                            reqBody = new Dictionary<string, object>();
                            reqBody["type"] = loginType;
                        }
                        Dictionary<string, object> res = core.PostJsonSync("/v1/account/" + platform + "/qr/create", reqBody, 15000, out status, out err);
                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            Dictionary<string, object> reply = new Dictionary<string, object>();
                            reply["type"] = "musicAccountQr";
                            reply["platform"] = platform;
                            reply["action"] = "created";
                            if (res != null && Bool(res, "ok"))
                            {
                                reply["ok"] = true;
                                reply["key"] = Str(res, "key") ?? "";
                                reply["svg"] = Str(res, "svg") ?? "";
                                reply["imageDataUrl"] = Str(res, "imageDataUrl") ?? "";
                                reply["loginType"] = Str(res, "loginType") ?? (platform == "tx" ? loginType : "");
                            }
                            else
                            {
                                string failMsg = err ?? Str(res, "error") ?? "生成登录二维码失败";
                                reply["ok"] = false;
                                reply["error"] = failMsg;
                                Log.Write("music-account: " + platform + " qrCreate failed (http=" + status + "): " + failMsg);
                            }
                            Send(reply);
                        });
                    });
                    return;
                }

                case "qrCheck":
                {
                    string key = (Str(message, "key") ?? "").Trim();
                    if (key.Length == 0) return;
                    if (core == null || !core.Ready)
                    {
                        Dictionary<string, object> notReady = new Dictionary<string, object>();
                        notReady["type"] = "musicAccountQr";
                        notReady["platform"] = platform;
                        notReady["action"] = "check";
                        notReady["key"] = key;
                        notReady["ok"] = false;
                        notReady["code"] = 0;
                        notReady["status"] = "error";
                        notReady["error"] = "边车服务尚未就绪";
                        Send(notReady);
                        return;
                    }
                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        int status;
                        string err;
                        Dictionary<string, object> res = core.GetJsonSync(
                            "/v1/account/" + platform + "/qr/check?key=" + Uri.EscapeDataString(key), 25000, out status, out err);
                        int code = res != null ? Int(res, "code") : 0;
                        if (res != null && Bool(res, "ok") && code == 803)
                        {
                            // C# 内核拦截 cookie 写入 DPAPI，绝不转发到前端 DOM
                            string cookie = Str(res, "cookie") ?? "";
                            Dictionary<string, object> profile = MapOf(res, "profile");
                            if (string.IsNullOrEmpty(cookie))
                            {
                                Log.Write("music-account: " + platform + " qrCheck 803 empty cookie (http=" + status + ")");
                                Dispatcher.BeginInvoke((Action)delegate
                                {
                                    Dictionary<string, object> failReply = new Dictionary<string, object>();
                                    failReply["type"] = "musicAccountQr";
                                    failReply["platform"] = platform;
                                    failReply["action"] = "check";
                                    failReply["key"] = key;
                                    failReply["ok"] = false;
                                    failReply["code"] = 803;
                                    failReply["status"] = "error";
                                    failReply["error"] = "扫码已确认但未收到有效登录凭证";
                                    Send(failReply);
                                });
                                return;
                            }
                            if (_musicAccounts != null)
                            {
                                _musicAccounts.Save(platform, cookie,
                                    Str(profile, "uid") ?? "",
                                    Str(profile, "nickname") ?? "",
                                    Str(profile, "avatarUrl") ?? "",
                                    profile != null ? Int(profile, "vipType") : 0,
                                    Str(profile, "vipLabel") ?? "");
                                lock (_accountSyncLock)
                                {
                                    _accountSyncedPid[platform] = core.Pid;
                                    _accountVerified[platform] = true;
                                    _accountVerifying[platform] = false;
                                }
                            }
                            Log.Write("music-account: " + platform + " qrCheck authorized (uid=" + (Str(profile, "uid") ?? "") + ")");
                            Dispatcher.BeginInvoke((Action)delegate
                            {
                                Dictionary<string, object> reply = new Dictionary<string, object>();
                                reply["type"] = "musicAccountQr";
                                reply["platform"] = platform;
                                reply["action"] = "check";
                                reply["key"] = key;
                                reply["ok"] = true;
                                reply["code"] = 803;
                                reply["status"] = "authorized";
                                reply["account"] = MusicAccountPayload();
                                Send(reply);
                                SendMusicAccountState();
                                SendSettingsPatch();
                                Toast(displayName + "账号登录成功", "info");
                            });
                            return;
                        }

                        bool ok = res != null && Bool(res, "ok");
                        string replyStatus = res != null ? (Str(res, "status") ?? "") : "error";
                        string replyErr = !ok ? (err ?? (res != null ? Str(res, "error") : null) ?? "检查扫码状态失败") : null;
                        if (code == 800 || !ok)
                        {
                            Log.Write("music-account: " + platform + " qrCheck http=" + status + " code=" + code
                                + " ok=" + ok + (string.IsNullOrEmpty(replyErr) ? "" : " err=" + replyErr));
                        }
                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            Dictionary<string, object> reply = new Dictionary<string, object>();
                            reply["type"] = "musicAccountQr";
                            reply["platform"] = platform;
                            reply["action"] = "check";
                            reply["key"] = key;
                            reply["ok"] = ok;
                            reply["code"] = code;
                            reply["status"] = replyStatus;
                            reply["message"] = res != null ? (Str(res, "message") ?? "") : "";
                            if (code == 802 && res != null)
                            {
                                reply["nickname"] = Str(res, "nickname") ?? "";
                                reply["avatarUrl"] = Str(res, "avatarUrl") ?? "";
                            }
                            if (!ok)
                                reply["error"] = replyErr;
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
                        Toast(platform == "tx"
                            ? "请先粘贴 QQ 音乐 Cookie（含 uin 与 qm_keyst）"
                            : "请先粘贴网易云 Cookie（含 MUSIC_U）", "warn");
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
                        Dictionary<string, object> setRes = core.PostJsonSync("/v1/account/" + platform + "/session", req, 5000, out s1, out e1);
                        if (setRes == null || s1 != 200 || !Bool(setRes, "hasCookie"))
                        {
                            Dispatcher.BeginInvoke((Action)delegate { Toast("Cookie 格式无效", "warn"); });
                            return;
                        }

                        int s2;
                        string e2;
                        Dictionary<string, object> st = core.GetJsonSync("/v1/account/" + platform + "/status?verify=1", 15000, out s2, out e2);
                        if (st == null || s2 != 200 || !Bool(st, "ok"))
                        {
                            ClearSidecarAccountSessionAsync(core, platform);
                            string msg = e2 ?? (st != null ? Str(st, "error") : null) ?? "Cookie 已失效或校验失败";
                            Dispatcher.BeginInvoke((Action)delegate { Toast("登录失败：" + msg, "warn"); });
                            return;
                        }

                        Dictionary<string, object> profile = MapOf(st, "profile");
                        if (_musicAccounts != null)
                        {
                            _musicAccounts.Save(platform, rawCookie,
                                Str(profile, "uid") ?? "",
                                Str(profile, "nickname") ?? "",
                                Str(profile, "avatarUrl") ?? "",
                                profile != null ? Int(profile, "vipType") : 0,
                                Str(profile, "vipLabel") ?? "");
                        }
                        lock (_accountSyncLock)
                        {
                            _accountSyncedPid[platform] = core.Pid;
                            _accountVerified[platform] = true;
                            _accountVerifying[platform] = false;
                        }
                        Dispatcher.BeginInvoke((Action)delegate
                        {
                            SendMusicAccountState();
                            SendSettingsPatch();
                            Toast(displayName + " Cookie 验证成功，已加密保存", "info");
                        });
                    });
                    return;
                }

                case "logout":
                {
                    lock (_accountSyncLock)
                    {
                        _accountSyncedPid.Remove(platform);
                        _accountVerified[platform] = false;
                        _accountVerifying[platform] = false;
                        if (_musicAccounts != null) _musicAccounts.Clear(platform);
                    }
                    ClearSidecarAccountSessionAsync(core, platform);
                    Toast("已退出" + displayName + "账号", "info");
                    SendMusicAccountState();
                    SendSettingsPatch();
                    return;
                }

                case "playlists":
                {
                    bool refresh = Bool(message, "refresh");
                    FetchAccountLibraryJson(core, platform,
                        "/v1/account/" + platform + "/playlists" + (refresh ? "?refresh=1" : ""),
                        "musicAccountPlaylists", null);
                    return;
                }

                case "playlist":
                {
                    string id = (Str(message, "id") ?? "").Trim();
                    if (id.Length == 0) return;
                    bool refresh = Bool(message, "refresh");
                    string path = "/v1/account/" + platform + "/playlist?id=" + Uri.EscapeDataString(id)
                        + "&limit=1000" + (refresh ? "&refresh=1" : "");
                    FetchAccountLibraryJson(core, platform, path, "musicAccountPlaylist", id);
                    return;
                }

                case "daily":
                {
                    bool refresh = Bool(message, "refresh");
                    FetchAccountLibraryJson(core, platform,
                        "/v1/account/" + platform + "/daily" + (refresh ? "?refresh=1" : ""),
                        "musicAccountDaily", null);
                    return;
                }
            }
        }

        private void SendQrError(string platform, string action, string error)
        {
            Dictionary<string, object> reply = new Dictionary<string, object>();
            reply["type"] = "musicAccountQr";
            reply["platform"] = NormalizeAccountPlatform(platform);
            reply["action"] = action;
            reply["ok"] = false;
            reply["error"] = error;
            Send(reply);
        }

        private void VerifyAccountAsync(CoreSidecar core, string platform, bool silent)
        {
            platform = NormalizeAccountPlatform(platform);
            string displayName = PlatformDisplayName(platform);
            lock (_accountSyncLock)
            {
                bool already;
                if (_accountVerifying.TryGetValue(platform, out already) && already) return;
                _accountVerifying[platform] = true;
            }
            if (!silent) SendMusicAccountState();

            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureAccountSessionSyncedSync(core, platform, out syncErr))
                {
                    lock (_accountSyncLock) { _accountVerifying[platform] = false; }
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        if (!silent) Toast("账号同步失败：" + (syncErr ?? "边车未就绪"), "warn");
                        SendMusicAccountState();
                    });
                    return;
                }

                int status;
                string err;
                Dictionary<string, object> res = core.GetJsonSync("/v1/account/" + platform + "/status?verify=1", 15000, out status, out err);
                lock (_accountSyncLock) { _accountVerifying[platform] = false; }

                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleAccountExpired(core, platform, err);
                    return;
                }

                if (res != null && status == 200 && Bool(res, "ok"))
                {
                    Dictionary<string, object> profile = MapOf(res, "profile");
                    if (_musicAccounts != null && profile != null)
                    {
                        _musicAccounts.UpdateProfile(platform,
                            Str(profile, "uid") ?? "",
                            Str(profile, "nickname") ?? "",
                            Str(profile, "avatarUrl") ?? "",
                            Int(profile, "vipType"),
                            Str(profile, "vipLabel") ?? "");
                    }
                    lock (_accountSyncLock) { _accountVerified[platform] = true; }
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        SendMusicAccountState();
                        SendSettingsPatch();
                        if (!silent) Toast(displayName + "账号状态正常", "info");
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

        private void FetchAccountLibraryJson(CoreSidecar core, string platform, string path, string replyType, string playlistId)
        {
            platform = NormalizeAccountPlatform(platform);
            string displayName = PlatformDisplayName(platform);
            if (core == null || !core.Ready)
            {
                Dictionary<string, object> fail = new Dictionary<string, object>();
                fail["type"] = replyType;
                fail["platform"] = platform;
                fail["ok"] = false;
                if (playlistId != null) fail["playlistId"] = playlistId;
                fail["error"] = "边车服务尚未就绪";
                Send(fail);
                return;
            }

            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureAccountSessionSyncedSync(core, platform, out syncErr))
                {
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        Dictionary<string, object> fail = new Dictionary<string, object>();
                        fail["type"] = replyType;
                        fail["platform"] = platform;
                        fail["ok"] = false;
                        if (playlistId != null) fail["playlistId"] = playlistId;
                        fail["error"] = syncErr ?? ("请先登录" + displayName + "账号");
                        Send(fail);
                    });
                    return;
                }

                int status;
                string err;
                int timeoutMs = replyType == "musicAccountPlaylist" ? 45000 : 20000;
                Dictionary<string, object> res = core.GetJsonSync(path, timeoutMs, out status, out err);
                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleAccountExpired(core, platform, err);
                    Dispatcher.BeginInvoke((Action)delegate
                    {
                        Dictionary<string, object> fail = new Dictionary<string, object>();
                        fail["type"] = replyType;
                        fail["platform"] = platform;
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
                    reply["platform"] = platform;
                    if (playlistId != null && !reply.ContainsKey("playlistId")) reply["playlistId"] = playlistId;
                    if (status != 200 || !Bool(reply, "ok"))
                    {
                        reply["ok"] = false;
                        if (!reply.ContainsKey("error") || reply["error"] == null)
                            reply["error"] = err ?? ("获取" + displayName + "数据失败");
                    }
                    Send(reply);
                });
            });
        }

        private void ResolveAccountUrl(CoreSidecar core, string platform, string songId, string mediaMid,
            Action<string, bool, bool, string, string> done)
        {
            platform = NormalizeAccountPlatform(platform);
            string displayName = PlatformDisplayName(platform);
            string level = MusicAccountQuality();
            ThreadPool.QueueUserWorkItem(delegate
            {
                string syncErr;
                if (!EnsureAccountSessionSyncedSync(core, platform, out syncErr))
                {
                    if (done != null) done(null, false, false, level, syncErr ?? "账号未登录");
                    return;
                }

                int status;
                string err;
                string path = "/v1/account/" + platform + "/url?id=" + Uri.EscapeDataString(songId)
                    + "&level=" + Uri.EscapeDataString(level);
                if (platform == "tx" && !string.IsNullOrEmpty(mediaMid))
                    path += "&mediaMid=" + Uri.EscapeDataString(mediaMid);

                Dictionary<string, object> res = core.GetJsonSync(path, 15000, out status, out err);
                bool expired = (status == 401) || (res != null && Bool(res, "expired"));
                if (expired)
                {
                    HandleAccountExpired(core, platform, err);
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

                string failMsg = err ?? (res != null ? Str(res, "error") : null) ?? (displayName + "直链不可用");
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

using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace PenguinWall
{
    internal sealed class VideoSniffRequest
    {
        public string ReqId = "";
        public string SourceId = "";
        public string PageUrl = "";
        public string Match = "";
        public int TimeoutMs = 15000;
        public List<string> AllowedHosts = new List<string>();
        public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    }

    internal sealed class VideoSniffResult
    {
        public string ReqId = "";
        public bool Ok;
        public string Url = "";
        public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public string Error = "";
        public string BlockedHost = "";
    }

    /// <summary>
    /// §3.5 V2 隐藏 WebView2 嗅探器：
    /// 复用 WebWallpaper.Environment() 在离屏隐藏窗口内加载目标页，
    /// 对主导航与全部子资源执行与 Node 边车同构的纯严格静态 allowedHosts 白名单，
    /// 命中媒体直链或超时后立即销毁窗口与控制器释放内存，不在后台常驻。
    /// </summary>
    internal sealed class VideoSniffer : IDisposable
    {
        private static readonly string[] ForwardHeaderNames = new string[]
        {
            "Referer", "User-Agent", "Origin", "Cookie", "Authorization"
        };

        private static readonly Regex DefaultMediaUrlRegex = new Regex(
            @"(?:\.(?:m3u8|mp4|flv)(?:$|[?#]))|(?:/hls/.*\.m3u8)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private readonly Dispatcher _dispatcher;
        private bool _disposed;
        private int _activeGen;
        private Window _window;
        private WebView2 _web;
        private DispatcherTimer _timer;
        private TaskCompletionSource<VideoSniffResult> _tcs;

        public VideoSniffer(Dispatcher dispatcher)
        {
            _dispatcher = dispatcher;
        }

        // ---------------------------------------------------------------- 纯静态白名单与匹配工具

        public static string NormalizeHost(string raw)
        {
            string h = (raw ?? "").Trim().ToLowerInvariant();
            if (h.Length == 0) return "";
            if (h.StartsWith("[", StringComparison.Ordinal) && h.EndsWith("]", StringComparison.Ordinal) && h.Length > 2)
                h = h.Substring(1, h.Length - 2);
            int colon = h.IndexOf(':');
            if (colon > 0 && h.IndexOf(':', colon + 1) < 0)
                h = h.Substring(0, colon);
            return h.TrimEnd('.');
        }

        public static bool IsPrivateOrLoopbackHost(string rawHost)
        {
            string host = NormalizeHost(rawHost);
            if (host.Length == 0) return true;
            if (host == "localhost" || host.EndsWith(".localhost", StringComparison.Ordinal)) return true;

            IPAddress ip;
            if (!IPAddress.TryParse(host, out ip)) return false;

            if (ip.AddressFamily == AddressFamily.InterNetwork)
                return IsPrivateIPv4Bytes(ip.GetAddressBytes());

            if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            {
                if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.IPv6None)) return true;
                byte[] b = ip.GetAddressBytes();
                // IPv4-mapped ::ffff:a.b.c.d
                bool isMapped = true;
                for (int i = 0; i < 10; i++)
                {
                    if (b[i] != 0) { isMapped = false; break; }
                }
                if (isMapped && b[10] == 0xff && b[11] == 0xff)
                {
                    byte[] v4 = new byte[] { b[12], b[13], b[14], b[15] };
                    return IsPrivateIPv4Bytes(v4);
                }
                // fc00::/7 (ULA)
                if ((b[0] & 0xfe) == 0xfc) return true;
                // fe80::/10 (link-local)
                if (b[0] == 0xfe && (b[1] & 0xc0) == 0x80) return true;
                // :: unspecified
                bool allZero = true;
                for (int i = 0; i < b.Length; i++)
                {
                    if (b[i] != 0) { allZero = false; break; }
                }
                if (allZero) return true;
            }
            return false;
        }

        private static bool IsPrivateIPv4Bytes(byte[] b)
        {
            if (b == null || b.Length != 4) return true;
            byte a = b[0];
            byte c = b[1];
            if (a == 0) return true;                               // 0.0.0.0/8
            if (a == 10) return true;                              // 10.0.0.0/8
            if (a == 127) return true;                             // 127.0.0.0/8
            if (a == 169 && c == 254) return true;                 // 169.254.0.0/16
            if (a == 172 && c >= 16 && c <= 31) return true;       // 172.16.0.0/12
            if (a == 192 && c == 168) return true;                 // 192.168.0.0/16
            if (a == 100 && c >= 64 && c <= 127) return true;      // 100.64.0.0/10
            return false;
        }

        public static List<string> BuildAllowedHosts(string pageUrl, IList<string> rawHosts)
        {
            List<string> outList = new List<string>();
            if (rawHosts != null)
            {
                for (int i = 0; i < rawHosts.Count; i++)
                {
                    string h = NormalizeHost(rawHosts[i]);
                    if (h.Length > 0 && !outList.Contains(h)) outList.Add(h);
                }
            }
            Uri pageUri;
            if (!string.IsNullOrEmpty(pageUrl) && Uri.TryCreate(pageUrl, UriKind.Absolute, out pageUri))
            {
                string ph = NormalizeHost(pageUri.Host);
                if (ph.Length > 0 && !outList.Contains(ph)) outList.Add(ph);
            }
            return outList;
        }

        public static bool IsHostAllowed(string rawHost, IList<string> allowedHosts)
        {
            string host = NormalizeHost(rawHost);
            if (host.Length == 0 || allowedHosts == null || allowedHosts.Count == 0) return false;
            bool isPriv = IsPrivateOrLoopbackHost(host);
            for (int i = 0; i < allowedHosts.Count; i++)
            {
                string pat = NormalizeHost(allowedHosts[i]);
                if (pat.Length == 0) continue;
                if (pat == host) return true;
                if (pat.StartsWith("*.", StringComparison.Ordinal) && pat.Length > 2)
                {
                    if (isPriv) continue; // 通配符禁止匹配私网/回环 IP
                    string suffix = pat.Substring(1); // ".domain.com"
                    if (host.EndsWith(suffix, StringComparison.Ordinal) && host.Length > suffix.Length)
                        return true;
                }
            }
            return false;
        }

        public static bool MatchesMediaUrl(string url, string contentType, string matchPattern)
        {
            string ct = (contentType ?? "").ToLowerInvariant();
            if (ct.Contains("mpegurl") || ct.Contains("video/mp4") || ct.Contains("video/x-flv"))
                return true;

            string u = (url ?? "").Trim();
            if (u.Length == 0) return false;
            if (!string.IsNullOrEmpty(matchPattern))
            {
                try
                {
                    if (Regex.IsMatch(u, matchPattern, RegexOptions.IgnoreCase)) return true;
                }
                catch (Exception) { }
            }
            return DefaultMediaUrlRegex.IsMatch(u);
        }

        private static bool IsNetworkScheme(Uri uri)
        {
            if (uri == null) return false;
            string s = (uri.Scheme ?? "").ToLowerInvariant();
            return s == "http" || s == "https" || s == "ws" || s == "wss";
        }

        // ---------------------------------------------------------------- 嗅探执行

        public Task<VideoSniffResult> SniffAsync(VideoSniffRequest req)
        {
            if (_disposed || req == null)
            {
                TaskCompletionSource<VideoSniffResult> empty = new TaskCompletionSource<VideoSniffResult>();
                empty.SetResult(new VideoSniffResult
                {
                    ReqId = req != null ? req.ReqId : "",
                    Ok = false,
                    Error = "嗅探器已关闭"
                });
                return empty.Task;
            }

            TaskCompletionSource<VideoSniffResult> outer = new TaskCompletionSource<VideoSniffResult>();
            _dispatcher.BeginInvoke(new Action(delegate
            {
                StartOnUiAsync(req, outer);
            }));
            return outer.Task;
        }

        public void CancelCurrent()
        {
            if (_dispatcher != null && !_dispatcher.CheckAccess())
            {
                _dispatcher.BeginInvoke(new Action(CancelCurrentOnUi));
                return;
            }
            CancelCurrentOnUi();
        }

        private void CancelCurrentOnUi()
        {
            _activeGen++;
            if (_timer != null)
            {
                try { _timer.Stop(); } catch (Exception) { }
                _timer = null;
            }
            if (_tcs != null && !_tcs.Task.IsCompleted)
            {
                _tcs.TrySetResult(new VideoSniffResult
                {
                    ReqId = "",
                    Ok = false,
                    Error = "已取消嗅探"
                });
            }
            _tcs = null;
            DisposeWindowAndWebView();
        }

        private async void StartOnUiAsync(VideoSniffRequest req, TaskCompletionSource<VideoSniffResult> outer)
        {
            CancelCurrentOnUi();
            int gen = ++_activeGen;
            _tcs = outer;

            string reqId = req.ReqId ?? "";
            string sourceId = req.SourceId ?? "";
            string pageUrl = (req.PageUrl ?? "").Trim();
            string matchPattern = (req.Match ?? "").Trim();
            int timeoutMs = Math.Min(30000, Math.Max(3000, req.TimeoutMs > 0 ? req.TimeoutMs : 15000));
            List<string> allowedHosts = BuildAllowedHosts(pageUrl, req.AllowedHosts);

            Uri startUri;
            if (!Uri.TryCreate(pageUrl, UriKind.Absolute, out startUri) ||
                (startUri.Scheme != "http" && startUri.Scheme != "https"))
            {
                Complete(gen, new VideoSniffResult
                {
                    ReqId = reqId,
                    Ok = false,
                    Error = "无效的嗅探页面地址"
                });
                return;
            }

            string startHost = NormalizeHost(startUri.Host);
            if (!IsHostAllowed(startHost, allowedHosts))
            {
                Log.Write("video: sniff blocked host " + startHost + " (source " + sourceId + ")");
                Complete(gen, new VideoSniffResult
                {
                    ReqId = reqId,
                    Ok = false,
                    BlockedHost = startHost,
                    Error = "白名单拦截嗅探入口域名：" + startHost
                });
                return;
            }

            string firstBlockedHost = "";
            try
            {
                CoreWebView2Environment env = await WebWallpaper.Environment();
                if (_disposed || gen != _activeGen) return;

                Window win = new Window();
                win.Width = 640;
                win.Height = 360;
                win.WindowStyle = WindowStyle.None;
                win.ResizeMode = ResizeMode.NoResize;
                win.ShowInTaskbar = false;
                win.ShowActivated = false;
                win.Left = -4000;
                win.Top = 0;
                win.Title = "penguin-video-sniffer";

                WebView2 web = new WebView2();
                win.Content = web;
                _window = win;
                _web = web;
                win.Show();

                await web.EnsureCoreWebView2Async(env);
                if (_disposed || gen != _activeGen)
                {
                    DisposeWindowAndWebView();
                    return;
                }

                CoreWebView2 core = web.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                try { core.IsMuted = true; } catch (Exception) { }

                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);

                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
                {
                    e.Handled = true;
                };

                core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
                {
                    if (gen != _activeGen) return;
                    Uri navUri;
                    if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out navUri) || !IsNetworkScheme(navUri)) return;
                    string host = NormalizeHost(navUri.Host);
                    if (!IsHostAllowed(host, allowedHosts))
                    {
                        e.Cancel = true;
                        if (string.IsNullOrEmpty(firstBlockedHost)) firstBlockedHost = host;
                        Log.Write("video: sniff blocked host " + host + " (source " + sourceId + ")");
                        Complete(gen, new VideoSniffResult
                        {
                            ReqId = reqId,
                            Ok = false,
                            BlockedHost = host,
                            Error = "白名单拦截嗅探导航域名：" + host
                        });
                    }
                };

                core.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs e)
                {
                    if (gen != _activeGen) return;
                    string url = e.Request != null ? e.Request.Uri : "";
                    Uri resUri;
                    if (!Uri.TryCreate(url, UriKind.Absolute, out resUri) || !IsNetworkScheme(resUri)) return;

                    string host = NormalizeHost(resUri.Host);
                    if (!IsHostAllowed(host, allowedHosts))
                    {
                        e.Response = env.CreateWebResourceResponse(null, 403, "Blocked", "");
                        if (string.IsNullOrEmpty(firstBlockedHost)) firstBlockedHost = host;
                        Log.Write("video: sniff blocked host " + host + " (source " + sourceId + ")");
                        if (MatchesMediaUrl(url, "", matchPattern))
                        {
                            Complete(gen, new VideoSniffResult
                            {
                                ReqId = reqId,
                                Ok = false,
                                BlockedHost = host,
                                Error = "白名单拦截媒体直链域名：" + host
                            });
                        }
                        return;
                    }

                    if (MatchesMediaUrl(url, "", matchPattern))
                    {
                        Dictionary<string, string> captured = ExtractCapturedHeaders(e.Request.Headers, req.Headers);
                        Log.Write("video: sniff hit " + url + " (source " + sourceId + ")");
                        Complete(gen, new VideoSniffResult
                        {
                            ReqId = reqId,
                            Ok = true,
                            Url = url,
                            Headers = captured
                        });
                    }
                };

                core.WebResourceResponseReceived += delegate(object sender, CoreWebView2WebResourceResponseReceivedEventArgs e)
                {
                    if (gen != _activeGen) return;
                    string url = e.Request != null ? e.Request.Uri : "";
                    Uri resUri;
                    if (!Uri.TryCreate(url, UriKind.Absolute, out resUri) || !IsNetworkScheme(resUri)) return;
                    string host = NormalizeHost(resUri.Host);
                    if (!IsHostAllowed(host, allowedHosts)) return;

                    string ct = "";
                    try
                    {
                        if (e.Response != null && e.Response.Headers != null && e.Response.Headers.Contains("Content-Type"))
                            ct = e.Response.Headers.GetHeader("Content-Type") ?? "";
                    }
                    catch (Exception) { }

                    if (MatchesMediaUrl(url, ct, matchPattern))
                    {
                        Dictionary<string, string> captured = ExtractCapturedHeaders(e.Request.Headers, req.Headers);
                        Log.Write("video: sniff hit response " + url + " (ct=" + ct + ")");
                        Complete(gen, new VideoSniffResult
                        {
                            ReqId = reqId,
                            Ok = true,
                            Url = url,
                            Headers = captured
                        });
                    }
                };

                DispatcherTimer timer = new DispatcherTimer(DispatcherPriority.Normal, _dispatcher);
                timer.Interval = TimeSpan.FromMilliseconds(timeoutMs);
                timer.Tick += delegate
                {
                    timer.Stop();
                    if (gen != _activeGen) return;
                    string err = string.IsNullOrEmpty(firstBlockedHost)
                        ? "网页嗅探超时（" + (timeoutMs / 1000) + " 秒内未捕获到媒体流）"
                        : "网页嗅探超时，且已拦截越界域名：" + firstBlockedHost;
                    Complete(gen, new VideoSniffResult
                    {
                        ReqId = reqId,
                        Ok = false,
                        BlockedHost = firstBlockedHost,
                        Error = err
                    });
                };
                _timer = timer;
                timer.Start();

                if (req.Headers != null && req.Headers.Count > 0)
                {
                    List<string> hdrLines = new List<string>();
                    foreach (KeyValuePair<string, string> kv in req.Headers)
                    {
                        if (!string.IsNullOrEmpty(kv.Key) && kv.Value != null)
                            hdrLines.Add(kv.Key + ": " + kv.Value);
                    }
                    CoreWebView2WebResourceRequest navReq = env.CreateWebResourceRequest(
                        startUri.ToString(), "GET", null, string.Join("\r\n", hdrLines.ToArray()));
                    core.NavigateWithWebResourceRequest(navReq);
                }
                else
                {
                    core.Navigate(startUri.ToString());
                }
            }
            catch (Exception ex)
            {
                Complete(gen, new VideoSniffResult
                {
                    ReqId = reqId,
                    Ok = false,
                    BlockedHost = firstBlockedHost,
                    Error = "嗅探初始化失败：" + ex.Message
                });
            }
        }

        private static Dictionary<string, string> ExtractCapturedHeaders(
            CoreWebView2HttpRequestHeaders reqHeaders,
            Dictionary<string, string> defaults)
        {
            Dictionary<string, string> outMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (defaults != null)
            {
                foreach (KeyValuePair<string, string> kv in defaults)
                {
                    if (!string.IsNullOrEmpty(kv.Key) && !string.IsNullOrEmpty(kv.Value))
                        outMap[kv.Key] = kv.Value;
                }
            }
            if (reqHeaders != null)
            {
                for (int i = 0; i < ForwardHeaderNames.Length; i++)
                {
                    string name = ForwardHeaderNames[i];
                    try
                    {
                        if (reqHeaders.Contains(name))
                        {
                            string val = reqHeaders.GetHeader(name);
                            if (!string.IsNullOrEmpty(val)) outMap[name] = val;
                        }
                    }
                    catch (Exception) { }
                }
            }
            return outMap;
        }

        private void Complete(int gen, VideoSniffResult result)
        {
            if (gen != _activeGen) return;
            _activeGen++;
            if (_timer != null)
            {
                try { _timer.Stop(); } catch (Exception) { }
                _timer = null;
            }
            TaskCompletionSource<VideoSniffResult> tcs = _tcs;
            _tcs = null;
            DisposeWindowAndWebView();
            if (tcs != null && !tcs.Task.IsCompleted) tcs.TrySetResult(result);
        }

        private void DisposeWindowAndWebView()
        {
            WebView2 web = _web;
            _web = null;
            Window win = _window;
            _window = null;
            if (web != null)
            {
                try { web.Dispose(); } catch (Exception) { }
            }
            if (win != null)
            {
                try { win.Close(); } catch (Exception) { }
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            CancelCurrent();
        }
    }
}

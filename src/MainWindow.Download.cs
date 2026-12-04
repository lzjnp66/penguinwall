using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Threading;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    internal sealed partial class MainWindow
    {
        private const long MaxAudioDownloadBytes = 500L * 1024L * 1024L;

        private int _downloadActive;
        private volatile bool _downloadCancel;
        private string _lastDownloadedPath;

        private bool DownloadEnabled()
        {
            return _engine != null && _engine.Config.GetBool("download_enabled", true);
        }

        private void CancelAudioDownload()
        {
            if (Interlocked.CompareExchange(ref _downloadActive, 0, 0) != 0)
            {
                _downloadCancel = true;
                Log.Write("download: cancel requested");
            }
        }

        private void StartAudioDownload(Dictionary<string, object> message)
        {
            if (!DownloadEnabled())
            {
                Toast("单曲音频下载已关闭（download_enabled=0）", "warn");
                return;
            }
            CoreSidecar core = _engine.Core;
            if (core == null)
            {
                Toast("下载音频要靠边车（node），请确认它已就绪", "warn");
                return;
            }

            Dictionary<string, object> track = ResolveDownloadTrack(message);
            if (track == null)
            {
                Toast("先选一首在线歌曲再下载", "warn");
                return;
            }
            string source = Str(track, "source") ?? "";
            string id = Str(track, "id") ?? "";
            string name = Str(track, "name") ?? id;
            if (source == "file")
            {
                Toast("这首已经是本地文件了", "info");
                return;
            }
            if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(id))
            {
                Toast("当前曲目缺少平台或 ID，无法下载", "warn");
                return;
            }

            string quality = NormalizeDownloadQuality(message == null ? null : Str(message, "quality"));
            if (Interlocked.CompareExchange(ref _downloadActive, 1, 0) != 0)
            {
                Toast("已有单曲正在下载，请等当前下载完成或取消", "warn");
                return;
            }

            _downloadCancel = false;
            string trackKey = source + ":" + id;

            // Only reuse Music.Target when it is an HTTP(S) URL for the exact currently playing track
            // at the default 320k quality; otherwise fetch a fresh URL for the requested quality.
            string cachedRemote = null;
            if (quality == "320k" && _now != null
                && (Str(_now, "source") ?? "") == source
                && (Str(_now, "id") ?? "") == id)
            {
                string currentTarget = _engine.Music.Target;
                if (!string.IsNullOrEmpty(currentTarget)
                    && (currentTarget.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                        || currentTarget.StartsWith("https://", StringComparison.OrdinalIgnoreCase)))
                {
                    cachedRemote = currentTarget;
                }
            }

            Log.Write("download: start " + trackKey + " quality=" + quality + " name=\"" + name + "\"");
            SendDownloadState(true, trackKey, name, quality, 0, 0, 0, "解析地址…", null);

            ThreadPool.QueueUserWorkItem(delegate
            {
                DownloadWorker(core, track, source, id, name, trackKey, quality, cachedRemote);
            });
        }

        private void DownloadWorker(CoreSidecar core, Dictionary<string, object> track,
            string source, string id, string name, string trackKey, string quality, string cachedRemote)
        {
            string partPath = null;
            string ext = null;
            long bytesWritten = 0;
            string failReason = null;

            try
            {
                string firstUrl = cachedRemote;
                bool usedCached = !string.IsNullOrEmpty(firstUrl);
                if (!usedCached)
                {
                    string resolveErr;
                    firstUrl = core.ResolveLxSync(source, id, quality, track, out resolveErr);
                    if (string.IsNullOrEmpty(firstUrl))
                    {
                        failReason = "取不到下载地址：" + (resolveErr ?? "未知错误");
                    }
                }

                bool ok = false;
                if (!string.IsNullOrEmpty(firstUrl) && !_downloadCancel)
                {
                    ok = TryStreamToPart(core, firstUrl, trackKey, name, quality,
                        out partPath, out ext, out bytesWritten, out failReason);
                }

                // Risk #1: expired CDN links or invalid cached Music.Target -> re-ask /v1/lx/url once.
                if (!ok && !_downloadCancel)
                {
                    Log.Write("download: attempt 1 failed (" + (failReason ?? "?") + "), retrying /v1/lx/url");
                    SendDownloadState(true, trackKey, name, quality, 0, 0, 0, "链接可能已过期，重新获取地址…", null);

                    string retryErr;
                    string freshUrl = core.ResolveLxSync(source, id, quality, track, out retryErr);
                    if (!string.IsNullOrEmpty(freshUrl) && (usedCached || freshUrl != firstUrl))
                    {
                        ok = TryStreamToPart(core, freshUrl, trackKey, name, quality,
                            out partPath, out ext, out bytesWritten, out failReason);
                    }
                    else if (string.IsNullOrEmpty(freshUrl) && !string.IsNullOrEmpty(retryErr))
                    {
                        failReason = "重试取址失败：" + retryErr;
                    }
                }

                if (_downloadCancel)
                {
                    DeleteQuietly(partPath);
                    partPath = null;
                    failReason = "cancelled";
                }
                else if (!ok)
                {
                    DeleteQuietly(partPath);
                    partPath = null;
                }
            }
            catch (Exception ex)
            {
                DeleteQuietly(partPath);
                partPath = null;
                failReason = ex.Message;
            }

            string finalPart = partPath;
            string finalExt = ext;
            long finalBytes = bytesWritten;
            string finalError = failReason;
            bool wasCancelled = _downloadCancel;

            Dispatcher.BeginInvoke((Action)delegate
            {
                FinishAudioDownloadOnUi(track, trackKey, name, quality, finalPart, finalExt, finalBytes, finalError, wasCancelled);
            });
        }

        private void FinishAudioDownloadOnUi(Dictionary<string, object> track, string trackKey,
            string name, string quality, string partPath, string ext, long bytesWritten, string failReason, bool wasCancelled)
        {
            string savedPath = null;
            try
            {
                if (wasCancelled)
                {
                    DeleteQuietly(partPath);
                    SendDownloadState(false, trackKey, name, quality, 0, 0, -1, "", _lastDownloadedPath);
                    Toast("已取消下载", "info");
                    return;
                }
                if (string.IsNullOrEmpty(partPath) || !File.Exists(partPath) || string.IsNullOrEmpty(ext))
                {
                    DeleteQuietly(partPath);
                    string msg = string.IsNullOrEmpty(failReason) ? "未知错误" : failReason;
                    Log.Write("download: failed " + trackKey + ": " + msg);
                    SendDownloadState(false, trackKey, name, quality, 0, 0, -1, "", _lastDownloadedPath);
                    Toast("下载失败：" + msg, "warn");
                    return;
                }

                string baseName = DefaultExportFileName(track);
                string saveMode = (_engine.Config.Get("download_save_mode", "dialog") ?? "dialog").Trim().ToLowerInvariant();
                string destPath = null;

                if (saveMode == "auto")
                {
                    string dir = ResolveAutoDownloadDir();
                    Directory.CreateDirectory(dir);
                    destPath = AudioFormat.UniqueFilePath(dir, baseName, ext);
                }
                else
                {
                    using (WF.SaveFileDialog dialog = new WF.SaveFileDialog())
                    {
                        dialog.Title = "保存单曲音频（已探测真实格式：" + ext.TrimStart('.').ToUpperInvariant() + "）";
                        dialog.Filter = AudioFormat.FilterForExtension(ext);
                        dialog.DefaultExt = ext.TrimStart('.');
                        dialog.AddExtension = true;
                        dialog.FileName = baseName + ext;
                        string initialDir = InitialDownloadDir();
                        if (!string.IsNullOrEmpty(initialDir)) dialog.InitialDirectory = initialDir;
                        if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK)
                        {
                            DeleteQuietly(partPath);
                            SendDownloadState(false, trackKey, name, quality, 0, 0, -1, "", _lastDownloadedPath);
                            Toast("已取消保存", "info");
                            return;
                        }
                        destPath = dialog.FileName;
                        if (string.IsNullOrEmpty(Path.GetExtension(destPath))) destPath = destPath + ext;
                        RememberLyricDir("download_dir", Path.GetDirectoryName(destPath));
                    }
                }

                AtomicMovePart(partPath, destPath);
                savedPath = destPath;
                _lastDownloadedPath = destPath;
                Log.Write("download: saved " + ext + " (" + bytesWritten.ToString(CultureInfo.InvariantCulture) + " B) -> " + destPath);
                SendDownloadState(false, trackKey, name, quality, bytesWritten, bytesWritten, 100, "", destPath);
                Toast("已下载音频：" + Path.GetFileName(destPath), "info");
            }
            catch (Exception ex)
            {
                DeleteQuietly(partPath);
                Log.Write("download: save failed: " + ex.Message);
                SendDownloadState(false, trackKey, name, quality, 0, 0, -1, "", _lastDownloadedPath);
                Toast("保存音频失败：" + ex.Message, "warn");
            }
            finally
            {
                Interlocked.Exchange(ref _downloadActive, 0);
                if (savedPath == null && _reallyClosing) DeleteQuietly(partPath);
            }
        }

        private bool TryStreamToPart(CoreSidecar core, string remoteUrl, string trackKey,
            string trackName, string quality, out string partPath, out string ext,
            out long bytesWritten, out string failReason)
        {
            partPath = null;
            ext = null;
            bytesWritten = 0;
            failReason = null;

            string proxyUrl = core.ProxyUrl(remoteUrl);
            if (string.IsNullOrEmpty(proxyUrl))
            {
                failReason = "边车代理尚未就绪";
                return false;
            }

            HttpWebResponse response = null;
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(proxyUrl);
                request.Method = "GET";
                request.Proxy = null;
                request.KeepAlive = false;
                request.Timeout = 20000;
                request.ReadWriteTimeout = 30000;
                request.AllowAutoRedirect = true;

                response = (HttpWebResponse)request.GetResponse();
                int status = (int)response.StatusCode;
                if (status != 200 && status != 206)
                {
                    failReason = "上游返回 HTTP " + status;
                    return false;
                }

                string contentType = response.ContentType ?? "";
                long contentLength = response.ContentLength;
                if (AudioFormat.IsRejectedContentType(contentType))
                {
                    Log.Write("download: rejected content-type=" + contentType);
                    failReason = "响应不是音频（" + contentType + "）";
                    return false;
                }

                using (Stream stream = response.GetResponseStream())
                {
                    if (stream == null)
                    {
                        failReason = "空响应流";
                        return false;
                    }

                    // Read up to 64 KB, looping until at least 16 bytes or EOF so magic bytes are complete.
                    byte[] headBuf = new byte[65536];
                    int headRead = 0;
                    while (headRead < 16)
                    {
                        if (_downloadCancel)
                        {
                            failReason = "cancelled";
                            return false;
                        }
                        int n = stream.Read(headBuf, headRead, headBuf.Length - headRead);
                        if (n <= 0) break;
                        headRead += n;
                    }
                    if (headRead <= 0)
                    {
                        failReason = "服务端返回空内容";
                        return false;
                    }

                    ext = AudioFormat.ResolveExtension(headBuf, headRead, contentType, remoteUrl);
                    if (ext == null)
                    {
                        Log.Write("download: rejected payload ct=" + contentType
                                  + " head=" + AudioFormat.HeadHexPreview(headBuf, headRead));
                        failReason = "返回内容不是有效音频格式（可能链接已失效或受风控拦截）";
                        return false;
                    }

                    Directory.CreateDirectory(CoreSidecar.TempFolder);
                    partPath = Path.Combine(CoreSidecar.TempFolder, "dl-" + Guid.NewGuid().ToString("N") + ".part");

                    DateTime lastUiPush = DateTime.UtcNow;
                    using (FileStream fs = new FileStream(partPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        fs.Write(headBuf, 0, headRead);
                        bytesWritten = headRead;
                        if (bytesWritten > MaxAudioDownloadBytes)
                        {
                            failReason = "音频文件超过 500 MB 上限";
                            return false;
                        }

                        byte[] buf = new byte[32768];
                        while (true)
                        {
                            if (_downloadCancel)
                            {
                                failReason = "cancelled";
                                return false;
                            }
                            int n = stream.Read(buf, 0, buf.Length);
                            if (n <= 0) break;
                            bytesWritten += n;
                            if (bytesWritten > MaxAudioDownloadBytes)
                            {
                                failReason = "音频文件超过 500 MB 上限";
                                return false;
                            }
                            fs.Write(buf, 0, n);

                            DateTime now = DateTime.UtcNow;
                            if ((now - lastUiPush).TotalMilliseconds >= 250)
                            {
                                lastUiPush = now;
                                int pct = contentLength > 0
                                    ? (int)Math.Min(99, Math.Max(0, (bytesWritten * 100L) / contentLength))
                                    : -1;
                                string statusText = pct >= 0
                                    ? ("下载中 " + pct.ToString(CultureInfo.InvariantCulture) + "%")
                                    : ("已下载 " + (bytesWritten / 1024L).ToString(CultureInfo.InvariantCulture) + " KB");
                                SendDownloadState(true, trackKey, trackName, quality, bytesWritten, contentLength, pct, statusText, null);
                            }
                        }
                    }

                    if (contentLength > 0 && bytesWritten < contentLength)
                    {
                        failReason = "下载中断（仅收到 " + bytesWritten.ToString(CultureInfo.InvariantCulture)
                                   + " / " + contentLength.ToString(CultureInfo.InvariantCulture) + " 字节）";
                        DeleteQuietly(partPath);
                        partPath = null;
                        return false;
                    }
                    return true;
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse errResp = ex.Response as HttpWebResponse;
                int code = errResp != null ? (int)errResp.StatusCode : 0;
                if (errResp != null)
                {
                    try { errResp.Close(); } catch (Exception) { }
                }
                DeleteQuietly(partPath);
                partPath = null;
                failReason = code > 0 ? ("代理返回 HTTP " + code) : ex.Message;
                return false;
            }
            catch (Exception ex)
            {
                DeleteQuietly(partPath);
                partPath = null;
                failReason = ex.Message;
                return false;
            }
            finally
            {
                if (response != null)
                {
                    try { response.Close(); } catch (Exception) { }
                }
            }
        }

        private void OpenLocalAudioFile(string path)
        {
            string picked = path;
            if (string.IsNullOrEmpty(picked))
            {
                using (WF.OpenFileDialog dialog = new WF.OpenFileDialog())
                {
                    dialog.Title = "选择本地音频文件播放";
                    dialog.Filter = "音频文件 (*.mp3;*.flac;*.m4a;*.aac;*.ogg;*.opus;*.wav;*.wma;*.ape)|*.mp3;*.flac;*.m4a;*.aac;*.ogg;*.opus;*.wav;*.wma;*.ape|所有文件 (*.*)|*.*";
                    string initialDir = InitialLocalAudioDir();
                    if (!string.IsNullOrEmpty(initialDir)) dialog.InitialDirectory = initialDir;
                    if (Dialogs.ShowCommonDialog(dialog, this) != WF.DialogResult.OK) return;
                    picked = dialog.FileName;
                }
            }

            if (string.IsNullOrEmpty(picked) || !File.Exists(picked))
            {
                Toast("这个本地音频文件不存在：" + (picked ?? ""), "warn");
                return;
            }

            RememberLyricDir("local_audio_dir", Path.GetDirectoryName(picked));
            string title = Path.GetFileNameWithoutExtension(picked);
            string folderName = Path.GetFileName(Path.GetDirectoryName(picked) ?? "");
            Dictionary<string, object> track = Track("file", picked, title, "本地音频", folderName, 0);
            _queue = new List<Dictionary<string, object>> { track };
            _queueLabel = "本地音频";
            _queueIndex = 0;
            Log.Write("music: open local audio " + picked);
            PlayAt(0);
            SendState();
        }

        private Dictionary<string, object> ResolveDownloadTrack(Dictionary<string, object> message)
        {
            if (message != null)
            {
                string src = Str(message, "source");
                string id = Str(message, "id");
                if (!string.IsNullOrEmpty(src) && !string.IsNullOrEmpty(id))
                {
                    return Track(src, id, Str(message, "name"), Str(message, "singer"),
                        Str(message, "album"), Num(message, "durationMs"));
                }
            }
            return _now;
        }

        private static string NormalizeDownloadQuality(string raw)
        {
            string q = (raw ?? "320k").Trim().ToLowerInvariant();
            if (q == "128k" || q == "320k" || q == "flac" || q == "flac24bit") return q;
            return "320k";
        }

        private string ResolveAutoDownloadDir()
        {
            string saved = _engine.Config.Get("download_dir", null);
            if (!string.IsNullOrEmpty(saved)) return saved;
            return Path.Combine(CoreSidecar.Root, "downloads");
        }

        private string InitialDownloadDir()
        {
            try
            {
                string saved = _engine.Config.Get("download_dir", null);
                if (!string.IsNullOrEmpty(saved) && Directory.Exists(saved)) return saved;
                string music = Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
                if (Directory.Exists(music)) return music;
            }
            catch (Exception) { }
            return null;
        }

        private string InitialLocalAudioDir()
        {
            try
            {
                string saved = _engine.Config.Get("local_audio_dir", null);
                if (!string.IsNullOrEmpty(saved) && Directory.Exists(saved)) return saved;
                string dl = _engine.Config.Get("download_dir", null);
                if (!string.IsNullOrEmpty(dl) && Directory.Exists(dl)) return dl;
                string music = Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
                if (Directory.Exists(music)) return music;
            }
            catch (Exception) { }
            return null;
        }

        private static void AtomicMovePart(string partPath, string destPath)
        {
            string dir = Path.GetDirectoryName(destPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            if (File.Exists(destPath)) File.Delete(destPath);

            string srcRoot = Path.GetPathRoot(Path.GetFullPath(partPath)) ?? "";
            string dstRoot = Path.GetPathRoot(Path.GetFullPath(destPath)) ?? "";
            if (string.Equals(srcRoot, dstRoot, StringComparison.OrdinalIgnoreCase))
            {
                File.Move(partPath, destPath);
                return;
            }

            string stage = destPath + ".part";
            DeleteQuietly(stage);
            try
            {
                File.Copy(partPath, stage, true);
                File.Move(stage, destPath);
                DeleteQuietly(partPath);
            }
            catch (Exception)
            {
                DeleteQuietly(stage);
                throw;
            }
        }

        private static void DeleteQuietly(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            try { if (File.Exists(path)) File.Delete(path); }
            catch (Exception) { }
        }

        private void SendDownloadState(bool active, string trackKey, string name, string quality,
            long bytes, long total, int percent, string status, string lastPath)
        {
            Action push = delegate
            {
                if (!_uiReady) return;
                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["type"] = "downloadState";
                payload["active"] = active;
                payload["trackKey"] = trackKey ?? "";
                payload["name"] = name ?? "";
                payload["quality"] = quality ?? "320k";
                payload["bytes"] = bytes;
                payload["total"] = total;
                payload["percent"] = percent;
                payload["status"] = status ?? "";
                payload["lastPath"] = lastPath ?? "";
                payload["lastName"] = string.IsNullOrEmpty(lastPath) ? "" : Path.GetFileName(lastPath);
                Send(payload);
            };
            if (Dispatcher.CheckAccess()) push();
            else Dispatcher.BeginInvoke(push);
        }
    }
}

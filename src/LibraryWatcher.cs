using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Threading;

namespace PenguinWall
{
    /// <summary>
    /// §3.1 壁纸目录热加载：监听已配置壁纸目录的增删改，防抖合并事件并过滤临时文件；
    /// 关闭（ini library_watch=0）或退出时完整释放全部 FileSystemWatcher。
    /// </summary>
    internal sealed class LibraryWatcher : IDisposable
    {
        private readonly Dispatcher _dispatcher;
        private readonly Action<HashSet<string>> _onChanged;
        private readonly List<FileSystemWatcher> _watchers = new List<FileSystemWatcher>();
        private readonly object _gate = new object();
        private readonly HashSet<string> _pending = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private readonly DispatcherTimer _debounce;
        private bool _disposed;

        public LibraryWatcher(Dispatcher dispatcher, Action<HashSet<string>> onChanged)
        {
            _dispatcher = dispatcher;
            _onChanged = onChanged;
            _debounce = new DispatcherTimer(DispatcherPriority.Background, dispatcher);
            _debounce.Interval = TimeSpan.FromMilliseconds(450);
            _debounce.Tick += delegate { Flush(); };
        }

        public void Configure(IEnumerable<LibraryFolder> folders, bool enabled)
        {
            ClearWatchers();
            _debounce.Stop();
            lock (_gate) { _pending.Clear(); }
            if (_disposed || !enabled || folders == null) return;

            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (LibraryFolder folder in folders)
            {
                if (folder == null || string.IsNullOrEmpty(folder.Path)) continue;
                string normalized = folder.Path.Trim().TrimEnd('\\');
                if (normalized.Length == 0 || !Directory.Exists(normalized)) continue;
                if (!seen.Add(normalized)) continue;
                try
                {
                    FileSystemWatcher watcher = new FileSystemWatcher(normalized);
                    watcher.IncludeSubdirectories = true;
                    watcher.InternalBufferSize = 32768;
                    watcher.NotifyFilter = NotifyFilters.FileName
                        | NotifyFilters.DirectoryName
                        | NotifyFilters.LastWrite
                        | NotifyFilters.Size;
                    watcher.Created += OnEvent;
                    watcher.Changed += OnEvent;
                    watcher.Deleted += OnEvent;
                    watcher.Renamed += OnRenamed;
                    watcher.Error += OnError;
                    watcher.EnableRaisingEvents = true;
                    _watchers.Add(watcher);
                }
                catch (Exception ex)
                {
                    Log.Write("watcher: cannot watch " + normalized + ": " + ex.Message);
                }
            }
            if (_watchers.Count > 0)
                Log.Write("watcher: watching " + _watchers.Count + " folder(s)");
        }

        private void ClearWatchers()
        {
            foreach (FileSystemWatcher watcher in _watchers)
            {
                try
                {
                    watcher.EnableRaisingEvents = false;
                    watcher.Dispose();
                }
                catch (Exception) { }
            }
            _watchers.Clear();
        }

        private void OnEvent(object sender, FileSystemEventArgs e)
        {
            if (_disposed || e == null || IsIgnoredPath(e.FullPath)) return;
            Enqueue(e.FullPath);
        }

        private void OnRenamed(object sender, RenamedEventArgs e)
        {
            if (_disposed || e == null) return;
            bool any = false;
            if (!IsIgnoredPath(e.OldFullPath)) { Enqueue(e.OldFullPath); any = true; }
            if (!IsIgnoredPath(e.FullPath)) { Enqueue(e.FullPath); any = true; }
            if (!any) return;
        }

        private void OnError(object sender, ErrorEventArgs e)
        {
            if (_disposed) return;
            Log.Write("watcher: error " + (e != null && e.GetException() != null ? e.GetException().Message : "unknown"));
            Enqueue("__rescan__");
        }

        private void Enqueue(string path)
        {
            if (_disposed || string.IsNullOrEmpty(path)) return;
            lock (_gate)
            {
                _pending.Add(path);
            }
            _dispatcher.BeginInvoke((Action)delegate
            {
                if (_disposed) return;
                _debounce.Stop();
                _debounce.Start();
            });
        }

        private void Flush()
        {
            _debounce.Stop();
            if (_disposed) return;
            HashSet<string> batch;
            lock (_gate)
            {
                if (_pending.Count == 0) return;
                batch = new HashSet<string>(_pending, StringComparer.OrdinalIgnoreCase);
                _pending.Clear();
            }
            if (_onChanged != null) _onChanged(batch);
        }

        public static bool IsIgnoredPath(string fullPath)
        {
            if (string.IsNullOrEmpty(fullPath)) return true;
            string name = Path.GetFileName(fullPath);
            if (string.IsNullOrEmpty(name)) return true;
            if (name[0] == '.' || name[0] == '~') return true;
            string lower = name.ToLowerInvariant();
            if (lower == "thumbs.db" || lower == "desktop.ini" || lower == "说明.txt") return true;
            if (lower.EndsWith(".tmp") || lower.EndsWith(".part")
                || lower.EndsWith(".crdownload") || lower.EndsWith(".download")
                || lower.EndsWith(".partial") || lower.EndsWith(".bak")
                || lower.EndsWith(".swp") || lower.EndsWith(".lock"))
                return true;
            return false;
        }

        public void Dispose()
        {
            _disposed = true;
            _debounce.Stop();
            ClearWatchers();
            lock (_gate) { _pending.Clear(); }
        }
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;

namespace PenguinWall
{
    /// <summary>
    /// Rotation order for a set of wallpapers. Kept in the ini as a pipe separated list of
    /// media paths, so it survives restarts and dropped library folders.
    /// </summary>
    internal sealed class Playlist
    {
        private readonly List<string> _ids = new List<string>();
        private readonly Random _random = new Random();

        public bool Enabled { get; private set; }
        public bool Shuffle { get; private set; }
        public int IntervalSeconds { get; private set; }

        public List<string> Ids
        {
            get { return _ids; }
        }

        public Playlist(Settings config)
        {
            Enabled = config.GetBool("playlist_enabled", false);
            Shuffle = config.GetBool("playlist_shuffle", false);
            IntervalSeconds = config.GetInt("playlist_interval", 600);
            if (IntervalSeconds < 30) IntervalSeconds = 30;

            string raw = config.Get("playlist", "");
            foreach (string part in raw.Split('|'))
            {
                string id = part.Trim();
                if (id.Length > 0) _ids.Add(id);
            }
        }

        public void Set(List<string> ids, bool enabled, bool shuffle, int intervalSeconds)
        {
            _ids.Clear();
            if (ids != null)
                foreach (string id in ids)
                    if (!string.IsNullOrEmpty(id)) _ids.Add(id);
            Enabled = enabled;
            Shuffle = shuffle;
            IntervalSeconds = intervalSeconds < 30 ? 30 : intervalSeconds;
        }

        public void Save(Settings config)
        {
            config.Set("playlist", string.Join("|", _ids.ToArray()));
            config.Set("playlist_enabled", Enabled);
            config.Set("playlist_shuffle", Shuffle);
            config.Set("playlist_interval", IntervalSeconds);
            config.Save();
        }

        public void Prune(Predicate<string> exists)
        {
            int removed = 0;
            for (int i = _ids.Count - 1; i >= 0; i--)
            {
                if (exists(_ids[i])) continue;
                _ids.RemoveAt(i);
                removed++;
            }
            if (removed > 0) Log.Write("playlist: dropped " + removed + " missing wallpaper(s)");
        }

        public WallpaperItem Next(WallpaperItem current, List<WallpaperItem> library)
        {
            List<WallpaperItem> candidates = Candidates(library);
            if (candidates.Count == 0) return null;
            if (Shuffle) return candidates[_random.Next(candidates.Count)];

            int index = IndexOf(candidates, current);
            return candidates[(index + 1) % candidates.Count];
        }

        public WallpaperItem Previous(WallpaperItem current, List<WallpaperItem> library)
        {
            List<WallpaperItem> candidates = Candidates(library);
            if (candidates.Count == 0) return null;
            if (Shuffle) return candidates[_random.Next(candidates.Count)];

            int index = IndexOf(candidates, current);
            if (index < 0) index = 0;
            return candidates[(index - 1 + candidates.Count) % candidates.Count];
        }

        /// <summary>The playlist if it has anything in it, otherwise the whole library.</summary>
        private List<WallpaperItem> Candidates(List<WallpaperItem> library)
        {
            List<WallpaperItem> result = new List<WallpaperItem>();
            if (_ids.Count == 0)
            {
                result.AddRange(library);
                return result;
            }
            foreach (string id in _ids)
            {
                foreach (WallpaperItem item in library)
                {
                    if (!string.Equals(item.Id, id, StringComparison.OrdinalIgnoreCase)) continue;
                    result.Add(item);
                    break;
                }
            }
            if (result.Count == 0) result.AddRange(library);
            return result;
        }

        private static int IndexOf(List<WallpaperItem> items, WallpaperItem item)
        {
            if (item == null) return -1;
            for (int i = 0; i < items.Count; i++)
                if (string.Equals(items[i].Id, item.Id, StringComparison.OrdinalIgnoreCase)) return i;
            return -1;
        }

        public string IntervalLabel
        {
            get
            {
                if (IntervalSeconds % 60 == 0)
                    return (IntervalSeconds / 60).ToString(CultureInfo.InvariantCulture) + " 分钟";
                return IntervalSeconds.ToString(CultureInfo.InvariantCulture) + " 秒";
            }
        }
    }
}

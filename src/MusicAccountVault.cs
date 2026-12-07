using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace PenguinWall
{
    internal sealed class MusicAccountRecord
    {
        public string Cookie;
        public string Uid;
        public string Nickname;
        public string AvatarUrl;
        public int VipType;
        public string VipLabel;
        public long UpdatedAt;
    }

    /// <summary>
    /// Music platform account credentials encrypted via Windows DPAPI (CurrentUser):
    /// [5 bytes "PWMA1"][ProtectedData(UTF-8 JSON {platform: record})].
    /// Plaintext cookies never touch disk, logs, or the panel DOM.
    /// </summary>
    internal sealed class MusicAccountVault
    {
        private const string Magic = "PWMA1";
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("penguin-wall/music-accounts/v1");

        private readonly object _gate = new object();
        private readonly string _file;
        private Dictionary<string, MusicAccountRecord> _records;
        private bool _loaded;

        public bool NeedsReentry { get; private set; }
        public string File { get { return _file; } }

        public MusicAccountVault(string folder)
        {
            _file = Path.Combine(folder, "music-accounts.dat");
        }

        public bool Has(string platform)
        {
            return GetCookie(platform) != null;
        }

        public string GetCookie(string platform)
        {
            MusicAccountRecord rec = GetRecord(platform);
            return rec != null && !string.IsNullOrEmpty(rec.Cookie) ? rec.Cookie : null;
        }

        public MusicAccountRecord GetRecord(string platform)
        {
            if (string.IsNullOrEmpty(platform)) return null;
            lock (_gate)
            {
                EnsureLoadedLocked();
                MusicAccountRecord rec;
                if (!_records.TryGetValue(platform, out rec) || rec == null) return null;
                return new MusicAccountRecord
                {
                    Cookie = rec.Cookie,
                    Uid = rec.Uid,
                    Nickname = rec.Nickname,
                    AvatarUrl = rec.AvatarUrl,
                    VipType = rec.VipType,
                    VipLabel = rec.VipLabel,
                    UpdatedAt = rec.UpdatedAt
                };
            }
        }

        public bool Save(string platform, string cookie, string uid, string nickname, string avatarUrl, int vipType, string vipLabel)
        {
            if (string.IsNullOrEmpty(platform) || string.IsNullOrEmpty(cookie)) return false;
            lock (_gate)
            {
                EnsureLoadedLocked();
                MusicAccountRecord prev;
                bool had = _records.TryGetValue(platform, out prev);
                bool reentryBefore = NeedsReentry;

                MusicAccountRecord next = new MusicAccountRecord();
                next.Cookie = cookie.Trim();
                next.Uid = uid ?? "";
                next.Nickname = nickname ?? "";
                next.AvatarUrl = avatarUrl ?? "";
                next.VipType = vipType;
                next.VipLabel = vipLabel ?? "";
                next.UpdatedAt = UnixMsNow();

                _records[platform] = next;
                NeedsReentry = false;
                if (SaveLocked()) return true;

                if (had) _records[platform] = prev; else _records.Remove(platform);
                NeedsReentry = reentryBefore;
                return false;
            }
        }

        public bool UpdateProfile(string platform, string uid, string nickname, string avatarUrl, int vipType, string vipLabel)
        {
            if (string.IsNullOrEmpty(platform)) return false;
            lock (_gate)
            {
                EnsureLoadedLocked();
                MusicAccountRecord cur;
                if (!_records.TryGetValue(platform, out cur) || cur == null || string.IsNullOrEmpty(cur.Cookie))
                    return false;

                bool changed = (cur.Uid ?? "") != (uid ?? "")
                    || (cur.Nickname ?? "") != (nickname ?? "")
                    || (cur.AvatarUrl ?? "") != (avatarUrl ?? "")
                    || cur.VipType != vipType
                    || (cur.VipLabel ?? "") != (vipLabel ?? "");
                if (!changed) return true;

                MusicAccountRecord backup = new MusicAccountRecord
                {
                    Cookie = cur.Cookie,
                    Uid = cur.Uid,
                    Nickname = cur.Nickname,
                    AvatarUrl = cur.AvatarUrl,
                    VipType = cur.VipType,
                    VipLabel = cur.VipLabel,
                    UpdatedAt = cur.UpdatedAt
                };

                cur.Uid = uid ?? "";
                cur.Nickname = nickname ?? "";
                cur.AvatarUrl = avatarUrl ?? "";
                cur.VipType = vipType;
                cur.VipLabel = vipLabel ?? "";
                cur.UpdatedAt = UnixMsNow();

                if (SaveLocked()) return true;
                _records[platform] = backup;
                return false;
            }
        }

        public bool Clear(string platform)
        {
            if (string.IsNullOrEmpty(platform)) return false;
            lock (_gate)
            {
                EnsureLoadedLocked();
                MusicAccountRecord prev;
                if (!_records.TryGetValue(platform, out prev))
                {
                    NeedsReentry = false;
                    return true;
                }
                _records.Remove(platform);
                NeedsReentry = false;
                if (SaveLocked()) return true;
                _records[platform] = prev;
                return false;
            }
        }

        /// <summary>Redacted summary for UI/settings: never exposes cookie bytes.</summary>
        public Dictionary<string, object> PublicPayload(string platform, bool verified, string stateLabel)
        {
            MusicAccountRecord rec = GetRecord(platform);
            Dictionary<string, object> payload = new Dictionary<string, object>();
            bool loggedIn = rec != null && !string.IsNullOrEmpty(rec.Cookie);
            payload["loggedIn"] = loggedIn;
            payload["verified"] = loggedIn && verified;
            payload["state"] = stateLabel ?? (loggedIn ? (verified ? "ready" : "saved") : "logged_out");
            payload["needsReentry"] = NeedsReentry;
            payload["uid"] = loggedIn ? (rec.Uid ?? "") : "";
            payload["nickname"] = loggedIn ? (rec.Nickname ?? "") : "";
            payload["avatarUrl"] = loggedIn ? (rec.AvatarUrl ?? "") : "";
            payload["vipType"] = loggedIn ? rec.VipType : 0;
            payload["vipLabel"] = loggedIn ? (rec.VipLabel ?? "") : "";
            payload["updatedAt"] = loggedIn ? rec.UpdatedAt : 0L;
            return payload;
        }

        // ---------------------------------------------------------------- disk

        private void EnsureLoadedLocked()
        {
            if (_loaded) return;
            _loaded = true;
            _records = new Dictionary<string, MusicAccountRecord>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (!System.IO.File.Exists(_file)) return;
                byte[] raw = System.IO.File.ReadAllBytes(_file);
                if (raw.Length < Magic.Length + 8)
                {
                    Log.Write("music-account: " + _file + " is too short to be an account vault - ignored");
                    NeedsReentry = true;
                    return;
                }
                string head = Encoding.ASCII.GetString(raw, 0, Magic.Length);
                if (head != Magic)
                {
                    Log.Write("music-account: " + _file + " is not a penguin account vault - ignored");
                    NeedsReentry = true;
                    return;
                }
                byte[] plain = new byte[raw.Length - Magic.Length];
                Array.Copy(raw, Magic.Length, plain, 0, plain.Length);
                byte[] clear = ProtectedData.Unprotect(plain, Entropy, DataProtectionScope.CurrentUser);
                string text = Encoding.UTF8.GetString(clear);
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                Dictionary<string, object> map = serializer.Deserialize<Dictionary<string, object>>(text);
                if (map == null) return;
                foreach (KeyValuePair<string, object> pair in map)
                {
                    Dictionary<string, object> row = pair.Value as Dictionary<string, object>;
                    if (row == null) continue;
                    string cookie = ReadString(row, "cookie");
                    if (string.IsNullOrEmpty(cookie)) continue;
                    MusicAccountRecord rec = new MusicAccountRecord();
                    rec.Cookie = cookie;
                    rec.Uid = ReadString(row, "uid");
                    rec.Nickname = ReadString(row, "nickname");
                    rec.AvatarUrl = ReadString(row, "avatarUrl");
                    rec.VipType = ReadInt(row, "vipType");
                    rec.VipLabel = ReadString(row, "vipLabel");
                    rec.UpdatedAt = ReadLong(row, "updatedAt");
                    _records[pair.Key] = rec;
                }
                Log.Write("music-account: " + _records.Count + " account(s) unlocked from " + _file);
            }
            catch (Exception ex)
            {
                NeedsReentry = true;
                _records.Clear();
                Log.Write("music-account: cannot decrypt " + _file + " (" + ex.GetType().Name
                          + ") - login required again");
            }
        }

        private bool SaveLocked()
        {
            string temp = _file + ".tmp";
            try
            {
                string folder = Path.GetDirectoryName(_file);
                if (!string.IsNullOrEmpty(folder) && !Directory.Exists(folder)) Directory.CreateDirectory(folder);

                Dictionary<string, object> map = new Dictionary<string, object>();
                foreach (KeyValuePair<string, MusicAccountRecord> pair in _records)
                {
                    MusicAccountRecord rec = pair.Value;
                    if (rec == null || string.IsNullOrEmpty(rec.Cookie)) continue;
                    Dictionary<string, object> row = new Dictionary<string, object>();
                    row["cookie"] = rec.Cookie;
                    row["uid"] = rec.Uid ?? "";
                    row["nickname"] = rec.Nickname ?? "";
                    row["avatarUrl"] = rec.AvatarUrl ?? "";
                    row["vipType"] = rec.VipType;
                    row["vipLabel"] = rec.VipLabel ?? "";
                    row["updatedAt"] = rec.UpdatedAt;
                    map[pair.Key] = row;
                }

                JavaScriptSerializer serializer = new JavaScriptSerializer();
                byte[] clear = Encoding.UTF8.GetBytes(serializer.Serialize(map));
                byte[] cipher = ProtectedData.Protect(clear, Entropy, DataProtectionScope.CurrentUser);

                byte[] magic = Encoding.ASCII.GetBytes(Magic);
                byte[] output = new byte[magic.Length + cipher.Length];
                Array.Copy(magic, 0, output, 0, magic.Length);
                Array.Copy(cipher, 0, output, magic.Length, cipher.Length);

                System.IO.File.WriteAllBytes(temp, output);
                if (System.IO.File.Exists(_file))
                    System.IO.File.Replace(temp, _file, null);
                else
                    System.IO.File.Move(temp, _file);

                try
                {
                    System.IO.File.SetAttributes(_file, System.IO.File.GetAttributes(_file) | FileAttributes.Hidden);
                }
                catch (Exception) { }

                Log.Write("music-account: " + _records.Count + " account(s) saved to " + _file);
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("music-account: cannot write " + _file + ": " + ex.Message);
                try { if (System.IO.File.Exists(temp)) System.IO.File.Delete(temp); }
                catch (Exception) { }
                return false;
            }
        }

        private static string ReadString(Dictionary<string, object> row, string key)
        {
            object val;
            if (!row.TryGetValue(key, out val) || val == null) return "";
            return Convert.ToString(val, CultureInfo.InvariantCulture) ?? "";
        }

        private static int ReadInt(Dictionary<string, object> row, string key)
        {
            object val;
            if (!row.TryGetValue(key, out val) || val == null) return 0;
            try { return Convert.ToInt32(val, CultureInfo.InvariantCulture); }
            catch (Exception) { return 0; }
        }

        private static long ReadLong(Dictionary<string, object> row, string key)
        {
            object val;
            if (!row.TryGetValue(key, out val) || val == null) return 0L;
            try { return Convert.ToInt64(val, CultureInfo.InvariantCulture); }
            catch (Exception) { return 0L; }
        }

        private static long UnixMsNow()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }
    }
}

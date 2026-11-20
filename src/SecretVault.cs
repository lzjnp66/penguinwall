using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace PenguinWall
{
    /// <summary>
    /// The API keys, and nothing else. One DPAPI blob for the current Windows account:
    /// [6 bytes "PWKEY1"][ProtectedData(UTF-8 JSON {profileId: key})].
    ///
    /// The point is that a key never sits in a plain file and never travels to the panel: the
    /// panel is a file:// page, so it only ever learns "there is one, ending in abcd". Losing the
    /// key on another machine or another Windows account is the intended trade (the user can
    /// paste it again); we never fall back to plain text.
    /// </summary>
    internal sealed class SecretVault
    {
        private const string Magic = "PWKEY1";
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("penguin-wall/llm-keys/v1");
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        private readonly string _file;
        private Dictionary<string, string> _keys;
        private bool _loaded;

        /// <summary>True when the file exists but cannot be decrypted here (another account /
        /// another machine / damaged): the panel says "paste it again" instead of silently
        /// behaving as if nothing was ever saved.</summary>
        public bool NeedsReentry { get; private set; }

        public string File { get { return _file; } }

        public SecretVault(string folder)
        {
            _file = Path.Combine(folder, "llm-keys.dat");
        }

        public string Get(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            EnsureLoaded();
            string key;
            return _keys.TryGetValue(id, out key) && key.Length > 0 ? key : null;
        }

        public bool Has(string id)
        {
            return Get(id) != null;
        }

        /// <summary>The last four characters, for "已保存 sk-…abcd". Never more than that.</summary>
        public string Mask(string id)
        {
            string key = Get(id);
            if (key == null) return null;
            if (key.Length <= 4) return "已保存";
            return "…" + key.Substring(key.Length - 4);
        }

        /// <summary>Store (or drop, when key is empty) one key. Returns whether the vault was
        /// actually written to disk: callers that would delete another copy of the key (the ini
        /// migration) MUST check this, or a failed write loses the key for good (m33, HANDOFF
        /// §4.5 item 9). On failure the in-memory map is rolled back so the panel never claims
        /// "saved" for something that is not on disk.</summary>
        public bool Set(string id, string key)
        {
            if (string.IsNullOrEmpty(id)) return false;
            EnsureLoaded();
            string previous;
            bool had = _keys.TryGetValue(id, out previous);
            bool reentryBefore = NeedsReentry;
            if (string.IsNullOrEmpty(key))
            {
                _keys.Remove(id);
            }
            else
            {
                _keys[id] = key.Trim();
            }
            NeedsReentry = false;
            if (Save()) return true;
            if (had) _keys[id] = previous; else _keys.Remove(id);
            NeedsReentry = reentryBefore;
            return false;
        }

        /// <summary>Drop one key. Returns whether the change reached the disk (see Set).</summary>
        public bool Clear(string id)
        {
            if (string.IsNullOrEmpty(id)) return false;
            EnsureLoaded();
            string previous;
            if (!_keys.TryGetValue(id, out previous)) return true;   // nothing to drop
            _keys.Remove(id);
            if (Save()) return true;
            _keys[id] = previous;
            return false;
        }

        // ---------------------------------------------------------------- disk

        private void EnsureLoaded()
        {
            if (_loaded) return;
            _loaded = true;
            _keys = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (!System.IO.File.Exists(_file)) return;
                byte[] raw = System.IO.File.ReadAllBytes(_file);
                if (raw.Length < Magic.Length + 8)
                {
                    Log.Write("llm: " + _file + " is too short to be a key vault - ignored");
                    NeedsReentry = true;
                    return;
                }
                string head = Encoding.ASCII.GetString(raw, 0, Magic.Length);
                if (head != Magic)
                {
                    Log.Write("llm: " + _file + " is not a penguin key vault - ignored");
                    NeedsReentry = true;
                    return;
                }
                byte[] plain = new byte[raw.Length - Magic.Length];
                Array.Copy(raw, Magic.Length, plain, 0, plain.Length);
                byte[] clear = ProtectedData.Unprotect(plain, Entropy, DataProtectionScope.CurrentUser);
                string text = Encoding.UTF8.GetString(clear);
                Dictionary<string, object> map = Json.Deserialize<Dictionary<string, object>>(text);
                if (map == null) return;
                foreach (KeyValuePair<string, object> pair in map)
                {
                    string value = pair.Value as string;
                    if (!string.IsNullOrEmpty(value)) _keys[pair.Key] = value;
                }
                Log.Write("llm: " + _keys.Count + " key(s) unlocked from " + _file);
            }
            catch (Exception ex)
            {
                // Expected on another machine / another Windows account. Never log the content.
                NeedsReentry = true;
                _keys.Clear();
                Log.Write("llm: cannot decrypt " + _file + " (" + ex.GetType().Name
                          + ") - the keys have to be entered again");
            }
        }

        /// <summary>Write the whole vault. Returns false when the disk write failed (disk full,
        /// file in use, permissions...) - never swallow it: the caller may be about to delete the
        /// only other copy of the key. The log says the result and the reason, never the key.</summary>
        private bool Save()
        {
            string temp = _file + ".tmp";
            try
            {
                string folder = Path.GetDirectoryName(_file);
                if (!string.IsNullOrEmpty(folder) && !Directory.Exists(folder)) Directory.CreateDirectory(folder);

                Dictionary<string, object> map = new Dictionary<string, object>();
                foreach (KeyValuePair<string, string> pair in _keys) map[pair.Key] = pair.Value;
                byte[] clear = Encoding.UTF8.GetBytes(Json.Serialize(map));
                byte[] cipher = ProtectedData.Protect(clear, Entropy, DataProtectionScope.CurrentUser);

                byte[] magic = Encoding.ASCII.GetBytes(Magic);
                byte[] output = new byte[magic.Length + cipher.Length];
                Array.Copy(magic, 0, output, 0, magic.Length);
                Array.Copy(cipher, 0, output, magic.Length, cipher.Length);

                System.IO.File.WriteAllBytes(temp, output);
                if (System.IO.File.Exists(_file))
                {
                    System.IO.File.Replace(temp, _file, null);
                }
                else
                {
                    System.IO.File.Move(temp, _file);
                }
                try
                {
                    // Hidden stops a curious eye, not an attacker: DPAPI is the real lock.
                    System.IO.File.SetAttributes(_file, System.IO.File.GetAttributes(_file) | FileAttributes.Hidden);
                }
                catch (Exception) { }
                Log.Write("llm: " + _keys.Count + " key(s) saved to " + _file);
                return true;
            }
            catch (Exception ex)
            {
                // Result + reason only, never the key content. The caller decides what to keep.
                Log.Write("llm: cannot write " + _file + ": " + ex.Message);
                try { if (System.IO.File.Exists(temp)) System.IO.File.Delete(temp); }
                catch (Exception) { }   // leftover temp is cosmetic; the failure is already reported
                return false;
            }
        }
    }
}

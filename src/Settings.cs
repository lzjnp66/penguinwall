using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Microsoft.Win32;

namespace PenguinWall
{
    /// <summary>Key=value file next to the exe. No registry for state, no dependencies.</summary>
    internal sealed class Settings
    {
        private readonly Dictionary<string, string> _map =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        public string Path { get; private set; }

        public static Settings Load(string path)
        {
            Settings s = new Settings();
            s.Path = path;
            try
            {
                if (File.Exists(path))
                {
                    foreach (string line in File.ReadAllLines(path))
                    {
                        int eq = line.IndexOf('=');
                        if (eq <= 0) continue;
                        s._map[line.Substring(0, eq).Trim()] = line.Substring(eq + 1).Trim();
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Write("settings: load failed " + ex.Message);
            }
            return s;
        }

        public string Get(string key, string fallback)
        {
            string v;
            return _map.TryGetValue(key, out v) ? v : fallback;
        }

        public int GetInt(string key, int fallback)
        {
            int v;
            string raw = Get(key, null);
            if (raw != null && int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out v)) return v;
            return fallback;
        }

        public bool GetBool(string key, bool fallback)
        {
            string raw = Get(key, null);
            if (raw == null) return fallback;
            return raw == "1" || raw.Equals("true", StringComparison.OrdinalIgnoreCase);
        }

        public void Set(string key, string value)
        {
            _map[key] = value ?? "";
        }

        public void Set(string key, bool value)
        {
            _map[key] = value ? "1" : "0";
        }

        public void Set(string key, int value)
        {
            _map[key] = value.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>Drop a key entirely (the old ini llm_key is deleted once it lives in the vault).</summary>
        public void Remove(string key)
        {
            _map.Remove(key);
        }

        public void Save()
        {
            try
            {
                string dir = System.IO.Path.GetDirectoryName(Path);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                List<string> lines = new List<string>();
                foreach (KeyValuePair<string, string> kv in _map) lines.Add(kv.Key + "=" + kv.Value);
                File.WriteAllLines(Path, lines.ToArray());
            }
            catch (Exception ex)
            {
                Log.Write("settings: save failed " + ex.Message);
            }
        }

        // ---------------------------------------------------------------- autostart

        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunValue = "PenguinWall";

        public static bool AutostartEnabled()
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey))
                {
                    if (k == null) return false;
                    string v = k.GetValue(RunValue) as string;
                    return !string.IsNullOrEmpty(v);
                }
            }
            catch (Exception) { return false; }
        }

        public static void SetAutostart(bool on)
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (k == null) return;
                    if (on)
                    {
                        string exe = System.Reflection.Assembly.GetEntryAssembly().Location;
                        k.SetValue(RunValue, "\"" + exe + "\" --tray", RegistryValueKind.String);
                    }
                    else
                    {
                        k.DeleteValue(RunValue, false);
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Write("autostart: failed " + ex.Message);
            }
        }
    }
}

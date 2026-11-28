using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace PenguinWall
{
    internal static class M40SelfTest
    {
        public static int Run()
        {
            int checks = 0;
            int failures = 0;
            Action<bool, string> check = delegate(bool ok, string label)
            {
                checks++;
                if (!ok) failures++;
                Console.WriteLine((ok ? "PASS " : "FAIL ") + label);
            };

            // 1. x64 Win32 struct sizes & offsets
            int lvSize = Marshal.SizeOf(typeof(LVITEMW));
            int lvTextOffset = Marshal.OffsetOf(typeof(LVITEMW), "pszText").ToInt32();
            int htSize = Marshal.SizeOf(typeof(LVHITTESTINFO));
            check(lvSize == 88, "LVITEMW size == 88 on x64 (got " + lvSize + ")");
            check(lvTextOffset == 24, "LVITEMW pszText offset == 24 (got " + lvTextOffset + ")");
            check(htSize == 24, "LVHITTESTINFO size == 24 on x64 (got " + htSize + ")");

            // 2. Real SetWindowCompositionAttribute call on a temporary hidden dummy HWND
            NativeWindow dummy = new NativeWindow();
            bool created = false;
            try
            {
                CreateParams cp = new CreateParams();
                cp.Caption = "penguin-m40-probe";
                cp.Width = 40;
                cp.Height = 20;
                dummy.CreateHandle(cp);
                created = dummy.Handle != IntPtr.Zero;
                check(created, "Created temporary hidden dummy HWND");
                if (created)
                {
                    bool cOk = Native.TrySetWindowCompositionAttribute(dummy.Handle, TaskbarStyle.BuildPolicy("clear", ""));
                    bool bOk = Native.TrySetWindowCompositionAttribute(dummy.Handle, TaskbarStyle.BuildPolicy("blur", ""));
                    bool aOk = Native.TrySetWindowCompositionAttribute(dummy.Handle, TaskbarStyle.BuildPolicy("acrylic", "#6f8fa8"));
                    bool dOk = Native.TrySetWindowCompositionAttribute(dummy.Handle, TaskbarStyle.BuildPolicy("off", ""));
                    check(cOk && bOk && aOk && dOk,
                        "SetWindowCompositionAttribute succeeded across clear/blur/acrylic/disabled");
                }
            }
            finally
            {
                if (created)
                {
                    try { dummy.DestroyHandle(); }
                    catch (Exception) { }
                }
            }

            // 3. Taskbar normalizers & color policy math
            check(TaskbarStyle.NormalizeMode("clear") == "clear"
                  && TaskbarStyle.NormalizeMode("invalid") == "off",
                "TaskbarStyle.NormalizeMode whitelist & fallback");
            check(TaskbarStyle.NormalizeMaxMode("default") == "default"
                  && TaskbarStyle.NormalizeMaxMode("keep") == "keep"
                  && TaskbarStyle.NormalizeMaxMode("bogus") == "acrylic",
                "TaskbarStyle.NormalizeMaxMode whitelist & fallback");
            check(TaskbarStyle.NormalizeTint("mood") == "mood"
                  && TaskbarStyle.NormalizeTint("wallpaper") == "wallpaper"
                  && TaskbarStyle.NormalizeTint("bad") == "off",
                "TaskbarStyle.NormalizeTint whitelist & fallback");
            check(TaskbarStyle.EffectiveMode("clear", true, "acrylic", true) == "acrylic"
                  && TaskbarStyle.EffectiveMode("clear", true, "default", true) == "default"
                  && TaskbarStyle.EffectiveMode("clear", true, "keep", true) == "clear"
                  && TaskbarStyle.EffectiveMode("blur", false, "default", true) == "blur",
                "TaskbarStyle.EffectiveMode dynamic obstruction matrix");

            AccentPolicy acrylicNoTint = TaskbarStyle.BuildPolicy("acrylic", "");
            AccentPolicy acrylicTinted = TaskbarStyle.BuildPolicy("acrylic", "#ff8040");
            check(acrylicNoTint.AccentState == AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND
                  && ((acrylicNoTint.GradientColor >> 24) & 0xFF) == 0x78
                  && acrylicTinted.GradientColor != acrylicNoTint.GradientColor
                  && ((acrylicTinted.GradientColor >> 24) & 0xFF) == 0x78,
                "Acrylic builds non-zero alpha (0x78) ABGR policy with tint blend");

            // 4. Hotkeys.ParseCombo
            uint mod, vk;
            check(Hotkeys.ParseCombo("Ctrl+Alt+H", out mod, out vk) && mod == 0x0003 && vk == (uint)'H',
                "Hotkeys.ParseCombo Ctrl+Alt+H");
            check(Hotkeys.ParseCombo("shift+win+F12", out mod, out vk) && mod == 0x000C && vk == 0x7B,
                "Hotkeys.ParseCombo shift+win+F12");
            check(Hotkeys.ParseCombo("Alt+0", out mod, out vk) && mod == 0x0001 && vk == (uint)'0',
                "Hotkeys.ParseCombo Alt+0");
            check(!Hotkeys.ParseCombo("", out mod, out vk)
                  && !Hotkeys.ParseCombo("off", out mod, out vk)
                  && !Hotkeys.ParseCombo("H", out mod, out vk)
                  && !Hotkeys.ParseCombo("Ctrl+", out mod, out vk)
                  && !Hotkeys.ParseCombo("Ctrl+Unknown", out mod, out vk),
                "Hotkeys.ParseCombo rejects empty/off/modifier-less/invalid");

            // 5. Topology key stability & IconLayoutStore atomic IO + duplicate match
            string k1 = IconLayoutStore.ComputeTopologyKey(new Rectangle[] {
                new Rectangle(1920, 0, 1280, 720),
                new Rectangle(0, 0, 1920, 1080)
            });
            string k2 = IconLayoutStore.ComputeTopologyKey(new Rectangle[] {
                new Rectangle(0, 0, 1920, 1080),
                new Rectangle(1920, 0, 1280, 720)
            });
            check(k1 == k2 && k1 == "1920x1080@0,0|1280x720@1920,0",
                "ComputeTopologyKey is sorted & deterministic (" + k1 + ")");

            List<IconPos> live = new List<IconPos>();
            live.Add(new IconPos("Dup", 99, 99));
            live.Add(new IconPos("Solo", 99, 99));
            live.Add(new IconPos("Dup", 99, 99));
            List<IconPos> saved = new List<IconPos>();
            saved.Add(new IconPos("Dup", 10, 20));
            saved.Add(new IconPos("Dup", 30, 40));
            saved.Add(new IconPos("Solo", 50, 60));
            List<IconRestoreMove> plan = IconLayoutStore.MatchRestorePlan(live, saved);
            check(plan.Count == 3
                  && plan[0].Index == 0 && plan[0].X == 10 && plan[0].Y == 20
                  && plan[1].Index == 1 && plan[1].X == 50 && plan[1].Y == 60
                  && plan[2].Index == 2 && plan[2].X == 30 && plan[2].Y == 40,
                "MatchRestorePlan disambiguates duplicate icon names by order");

            string tempDir = Path.Combine(Path.GetTempPath(), "penguin-m40-selftest-" + Guid.NewGuid().ToString("N"));
            try
            {
                string storeFile = Path.Combine(tempDir, "icon-layouts.json");
                check(IconLayoutStore.Load(storeFile).Count == 0 && !File.Exists(storeFile),
                    "IconLayoutStore.Load missing file returns empty without creating file");

                IconSnapshot snap = new IconSnapshot();
                snap.Id = "snap-test-1";
                snap.Name = "Test Snap";
                snap.TopologyKey = k1;
                snap.ScreenCount = 2;
                snap.SavedAt = "2026-11-28 20:00:00";
                snap.Items = saved;

                List<IconSnapshot> list = new List<IconSnapshot>();
                list.Add(snap);
                bool savedOk = IconLayoutStore.Save(storeFile, list);
                List<IconSnapshot> loaded = IconLayoutStore.Load(storeFile);
                check(savedOk && !File.Exists(storeFile + ".tmp")
                      && loaded.Count == 1 && loaded[0].Items.Count == 3 && loaded[0].Name == "Test Snap",
                    "IconLayoutStore atomic save & roundtrip load");

                list.Clear();
                IconLayoutStore.Save(storeFile, list);
                check(IconLayoutStore.Load(storeFile).Count == 0,
                    "IconLayoutStore save empty list removes snapshot cleanly");
            }
            finally
            {
                try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true); }
                catch (Exception) { }
            }

            Console.WriteLine("M40 SELFTEST " + (failures == 0 ? "ALL PASS" : failures + " FAILURE(S)")
                              + " (" + (checks - failures) + "/" + checks + ")");
            return failures == 0 ? 0 : 1;
        }
    }
}

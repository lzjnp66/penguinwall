using System;
using System.Windows;
using WF = System.Windows.Forms;

namespace PenguinWall
{
    /// <summary>Tray presence: the wallpaper keeps running when the panel is closed.</summary>
    internal sealed class TrayIcon : IDisposable
    {
        private readonly WF.NotifyIcon _icon;

        public TrayIcon(Engine engine, MainWindow window, Action quit)
        {
            _icon = new WF.NotifyIcon();
            _icon.Icon = Icons.App;
            _icon.Text = "企鹅壁纸";

            WF.ContextMenuStrip menu = new WF.ContextMenuStrip();
            WF.ToolStripMenuItem panel = new WF.ToolStripMenuItem("打开控制面板");
            panel.Click += delegate
            {
                window.Show();
                if (window.WindowState == WindowState.Minimized) window.WindowState = WindowState.Normal;
                window.Activate();
            };
            menu.Items.Add(panel);

            WF.ToolStripMenuItem pause = new WF.ToolStripMenuItem("暂停渲染");
            pause.Click += delegate
            {
                engine.SetPaused(!engine.UserPaused);
                pause.Text = engine.UserPaused ? "继续渲染" : "暂停渲染";
            };
            menu.Items.Add(pause);

            WF.ToolStripMenuItem next = new WF.ToolStripMenuItem("下一张");
            next.Click += delegate { engine.Next(); };
            menu.Items.Add(next);

            menu.Items.Add(new WF.ToolStripSeparator());

            WF.ToolStripMenuItem folder = new WF.ToolStripMenuItem("打开壁纸文件夹");
            folder.Click += delegate { Native.OpenPath(Library.DefaultFolder()); };
            menu.Items.Add(folder);

            WF.ToolStripMenuItem exit = new WF.ToolStripMenuItem("退出");
            exit.Click += delegate { quit(); };
            menu.Items.Add(exit);

            _icon.ContextMenuStrip = menu;
            _icon.DoubleClick += delegate
            {
                window.Show();
                window.Activate();
            };
            _icon.Visible = true;

            engine.StatusChanged += delegate
            {
                string state = engine.Attached ? engine.RenderState : "未挂载";
                string text = "企鹅壁纸 · " + state;
                _icon.Text = text.Length > 63 ? text.Substring(0, 63) : text;
            };
        }

        public void Dispose()
        {
            try
            {
                _icon.Visible = false;
                _icon.Dispose();
            }
            catch (Exception) { }
        }
    }
}

// M30 全屏让路的等效手段：最小 D3D9 独占全屏设备（不是真游戏，但走的是同一条
// SHQueryUserNotificationState -> QUNS_RUNNING_D3D_FULL_SCREEN(3) 的路）。
// 由 run.mjs 在验收时用系统 csc 编译（C#5 语法：无 $"…"、无 ?.、无 out var）。
//   fullscreen.exe <秒数> <日志文件>
// 自己每秒把 NotificationState 写进日志：state=3 才说明等效条件真的成立了；
// 若本机 fullscreen optimizations 把它变成 composed flip（state=2 之类），run.mjs 会如实标「未验证」。
// 到点自己释放设备、关窗、退出；Esc 也能提前退。绝不改显示模式以外的任何系统设置。
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace M30Fullscreen
{
    internal static class Native
    {
        [DllImport("d3d9.dll")]
        public static extern IntPtr Direct3DCreate9(uint sdkVersion);

        [DllImport("shell32.dll")]
        public static extern int SHQueryUserNotificationState(out int state);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct DisplayMode
    {
        public uint Width;
        public uint Height;
        public uint RefreshRate;
        public int Format;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PresentParameters
    {
        public uint BackBufferWidth;
        public uint BackBufferHeight;
        public int BackBufferFormat;
        public uint BackBufferCount;
        public int MultiSampleType;
        public uint MultiSampleQuality;
        public int SwapEffect;
        public IntPtr hDeviceWindow;
        public int Windowed;
        public int EnableAutoDepthStencil;
        public int AutoDepthStencilFormat;
        public uint Flags;
        public uint FullScreen_RefreshRateInHz;
        public uint PresentationInterval;
    }

    internal delegate int GetAdapterDisplayModeFn(IntPtr self, uint adapter, out DisplayMode mode);
    internal delegate int CreateDeviceFn(IntPtr self, uint adapter, int deviceType, IntPtr focus,
        uint behavior, ref PresentParameters pp, out IntPtr device);
    internal delegate int PresentFn(IntPtr self, IntPtr src, IntPtr dst, IntPtr hwnd, IntPtr dirty);
    internal delegate int ClearFn(IntPtr self, uint count, IntPtr rects, uint flags, uint color, float z, uint stencil);

    internal static class Com
    {
        public static T Slot<T>(IntPtr obj, int index)
        {
            IntPtr vtable = Marshal.ReadIntPtr(obj);
            IntPtr fn = Marshal.ReadIntPtr(vtable, index * IntPtr.Size);
            return (T)(object)Marshal.GetDelegateForFunctionPointer(fn, typeof(T));
        }
    }

    internal sealed class Harness : Form
    {
        private readonly int _seconds;
        private readonly string _logPath;
        private IntPtr _d3d;
        private IntPtr _device;
        private PresentFn _present;
        private ClearFn _clear;
        private Timer _pump;
        private Timer _watch;
        private DateTime _started;
        private bool _deviceUp;
        private int _lastState = -1;

        public Harness(int seconds, string logPath)
        {
            _seconds = seconds;
            _logPath = logPath;
            FormBorderStyle = FormBorderStyle.None;
            BackColor = Color.Black;
            WindowState = FormWindowState.Maximized;
            TopMost = true;
            ShowInTaskbar = false;
            KeyPreview = true;
        }

        private void Log(string text)
        {
            try { File.AppendAllText(_logPath, DateTime.Now.ToString("HH:mm:ss.fff") + "  fullscreen: " + text + Environment.NewLine); }
            catch { }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            _started = DateTime.Now;
            try
            {
                _d3d = Native.Direct3DCreate9(32);
                if (_d3d == IntPtr.Zero) { Log("Direct3DCreate9 returned null"); Finish(2); return; }
                DisplayMode mode;
                int hr = Com.Slot<GetAdapterDisplayModeFn>(_d3d, 8)( _d3d, 0, out mode);
                if (hr < 0) { Log("GetAdapterDisplayMode hr=0x" + hr.ToString("X8")); Finish(2); return; }
                Log("adapter mode " + mode.Width + "x" + mode.Height + "@" + mode.RefreshRate + " fmt=" + mode.Format);

                PresentParameters pp = new PresentParameters();
                pp.BackBufferWidth = mode.Width;
                pp.BackBufferHeight = mode.Height;
                pp.BackBufferFormat = mode.Format;
                pp.BackBufferCount = 1;
                pp.MultiSampleType = 0;
                pp.MultiSampleQuality = 0;
                pp.SwapEffect = 1;                 // D3DSWAPEFFECT_DISCARD
                pp.hDeviceWindow = Handle;
                pp.Windowed = 0;                   // 独占全屏
                pp.EnableAutoDepthStencil = 0;
                pp.AutoDepthStencilFormat = 0;
                pp.Flags = 0;
                pp.FullScreen_RefreshRateInHz = mode.RefreshRate;
                pp.PresentationInterval = 0;       // D3DPRESENT_INTERVAL_DEFAULT

                // D3DCREATE_SOFTWARE_VERTEXPROCESSING：不挑显卡，任何 HAL 都能建。
                hr = Com.Slot<CreateDeviceFn>(_d3d, 16)(_d3d, 0, 1, Handle, 0x20, ref pp, out _device);
                if (hr < 0 || _device == IntPtr.Zero)
                {
                    Log("CreateDevice(exclusive) hr=0x" + hr.ToString("X8"));
                    Finish(2);
                    return;
                }
                _present = Com.Slot<PresentFn>(_device, 17);
                _clear = Com.Slot<ClearFn>(_device, 32);
                _deviceUp = true;
                Log("device created (exclusive fullscreen)");
            }
            catch (Exception ex)
            {
                Log("exception: " + ex.Message);
                Finish(2);
                return;
            }

            _pump = new Timer();
            _pump.Interval = 100;
            _pump.Tick += delegate
            {
                if (!_deviceUp) return;
                try
                {
                    _clear(_device, 0, IntPtr.Zero, 1, 0xFF101010, 1.0f, 0);
                    _present(_device, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
                }
                catch (Exception ex) { Log("present failed: " + ex.Message); }
                if ((DateTime.Now - _started).TotalSeconds >= _seconds) Finish(0);
            };
            _pump.Start();

            _watch = new Timer();
            _watch.Interval = 1000;
            _watch.Tick += delegate
            {
                int state;
                Native.SHQueryUserNotificationState(out state);
                if (state != _lastState) { Log("NotificationState=" + state); _lastState = state; }
                // 保险丝：比约定时间多 5 秒还没退就强制退（绝不把用户锁在全屏里）。
                if ((DateTime.Now - _started).TotalSeconds >= _seconds + 5) Finish(3);
            };
            _watch.Start();
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Escape) Finish(0);
        }

        private void Finish(int code)
        {
            if (_pump != null) { _pump.Stop(); _pump = null; }
            if (_watch != null) { _watch.Stop(); _watch = null; }
            if (_device != IntPtr.Zero) { Marshal.Release(_device); _device = IntPtr.Zero; }
            if (_d3d != IntPtr.Zero) { Marshal.Release(_d3d); _d3d = IntPtr.Zero; }
            _deviceUp = false;
            Log("released, exit=" + code);
            Environment.ExitCode = code;
            Close();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            int seconds = args.Length > 0 ? int.Parse(args[0]) : 6;
            string log = args.Length > 1 ? args[1] : "fullscreen.log";
            Application.EnableVisualStyles();
            Application.Run(new Harness(seconds, log));
        }
    }
}
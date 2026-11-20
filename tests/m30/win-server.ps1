# M30 验收的窗口自动化服务：stdin 一行一个 JSON 请求 {id,op,args}，stdout 一行一个 {id,ok,data|error}。
# 只做验收需要的动作：起自己的记事本、置前/最大化、命中测试（点击穿透）、真点开始按钮、读前台窗口。
# 不碰任何不是本次测试起的进程。Add-Type 里的 C# 保持 C#5 语法（这台机器的 CodeDom 编译器老）。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
# node 侧 stdin 写的是 UTF-8；不声明 InputEncoding 时 PowerShell 按 OEM 码页解，
# 「企鹅壁纸」会变乱码 → FindWindow 永远 0（上一轮 E5/F 整段就是这个坑）。
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase   # System.Windows.Point：AutomationElement.FromPoint 紧邻核验要用

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class W32
{
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int L; public int T; public int R; public int B; }

    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int idx);
    [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] inputs, int size);

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)]
    public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public INPUTUNION u; }
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr wp, IntPtr lp);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);

    delegate bool EnumProc(IntPtr h, IntPtr lp);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lp);

    public static string Title(IntPtr h)
    {
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(h, sb, sb.Capacity);
        return sb.ToString();
    }
    public static string Class(IntPtr h)
    {
        StringBuilder sb = new StringBuilder(256);
        GetClassName(h, sb, sb.Capacity);
        return sb.ToString();
    }
    public static uint Pid(IntPtr h)
    {
        uint pid; GetWindowThreadProcessId(h, out pid); return pid;
    }

    // ALT 轻点一下再 SetForegroundWindow：绕开前台锁（调用进程不是前台时 SetForegroundWindow 会失败）。
    // 前台抢夺照 smoke/backdrop.cs 的实证写法：ALT 轻点 + AttachThreadInput 到当前前台线程，
    // 再 SetForegroundWindow。纯 ALT-tap 从后台进程链抢 Alma 的前台会静默失败（实测）。
    public static bool Front(IntPtr h)
    {
        for (int i = 0; i < 4; i++)
        {
            keybd_event(0x12, 0, 0, UIntPtr.Zero);
            keybd_event(0x12, 0, 2, UIntPtr.Zero);
            IntPtr fg = GetForegroundWindow();
            uint pid;
            uint fgThread = GetWindowThreadProcessId(fg, out pid);
            uint me = GetCurrentThreadId();
            bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
            BringWindowToTop(h);
            SetForegroundWindow(h);
            if (attached) AttachThreadInput(me, fgThread, false);
            System.Threading.Thread.Sleep(160);
            if (GetForegroundWindow() == h) return true;
        }
        return GetForegroundWindow() == h;
    }

    // 命中测试：鼠标移到 (x,y)，WindowFromPoint 会跳过 WS_EX_TRANSPARENT 的窗口。
    // 返回根窗口 hwnd —— 置顶层若没做穿透，这里拿到的就会是置顶层而不是下面的记事本。
    public static long Hit(int x, int y)
    {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(70);
        POINT p; p.X = x; p.Y = y;
        IntPtr h = WindowFromPoint(p);
        IntPtr root = GetAncestor(h, 2); // GA_ROOT
        return root.ToInt64();
    }

    // 原子落点真点：MOVE|ABSOLUTE|LEFTDOWN 合成一条 mouse_event——SetCursorPos 与 down 之间
    // 隔 90ms 的话，用户正在动鼠标就会把 down 带偏（probe-e2 里 rect 没过期却点进搜索的嫌疑）。
    public static void Click(int x, int y)
    {
        int w = GetSystemMetrics(0), h = GetSystemMetrics(1); // SM_CXSCREEN / SM_CYSCREEN（主屏）
        uint ax = (uint)(x * 65535 / (w - 1)), ay = (uint)(y * 65535 / (h - 1));
        mouse_event(0x8003, ax, ay, 0, UIntPtr.Zero); // MOVE(1)|LEFTDOWN(2)|ABSOLUTE(0x8000)
        System.Threading.Thread.Sleep(60);
        mouse_event(0x8005, ax, ay, 0, UIntPtr.Zero); // MOVE(1)|LEFTUP(4)|ABSOLUTE(0x8000)
    }

    public static void Key(byte vk)
    {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(40);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    // 真键盘逐字敲：SendInput + KEYEVENTF_UNICODE（仍走系统输入队列，不是 SetWindowText/
    // WM_SETTEXT 那种绕过输入的假货）。不用 keybd_event 的 VK 字符键：用户默认微软拼音，
    // VK 字符会进 IME 合成被吃掉（probe-e2type 第一轮：Enter 成了行、字符全没了）。
    // UNICODE 注入直接落 WM_CHAR，绕开 IME 与键盘布局；控制键（Enter/Home/End）仍走 VK。
    public static void TypeText(string s)
    {
        int size = Marshal.SizeOf(typeof(INPUT));
        foreach (char c in s)
        {
            if (c == '\n') { Key(0x0D); System.Threading.Thread.Sleep(12); continue; }
            INPUT[] arr = new INPUT[2];
            arr[0].type = 1; arr[0].u.ki.wScan = c; arr[0].u.ki.dwFlags = 4;     // KEYEVENTF_UNICODE
            arr[1].type = 1; arr[1].u.ki.wScan = c; arr[1].u.ki.dwFlags = 4 | 2; // | KEYUP
            SendInput(2, arr, size);
            System.Threading.Thread.Sleep(6);
        }
    }

    // 带修饰键的单键（Ctrl+Home / Shift+End 这类）。
    public static void ModKey(byte vk, bool ctrl, bool shift)
    {
        if (ctrl) keybd_event(0x11, 0, 0, UIntPtr.Zero);
        if (shift) keybd_event(0x10, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(30);
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(40);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
        System.Threading.Thread.Sleep(30);
        if (shift) keybd_event(0x10, 0, 2, UIntPtr.Zero);
        if (ctrl) keybd_event(0x11, 0, 2, UIntPtr.Zero);
    }

    public static string[] Enum()
    {
        List<string> list = new List<string>();
        EnumWindows(delegate(IntPtr h, IntPtr lp)
        {
            if (!IsWindowVisible(h)) return true;
            list.Add(h.ToInt64() + "|" + Pid(h) + "|" + Class(h) + "|" + Title(h));
            return true;
        }, IntPtr.Zero);
        return list.ToArray();
    }

    public static string Rect(IntPtr h)
    {
        RECT r;
        if (!GetWindowRect(h, out r)) return "";
        return r.L + "," + r.T + "," + r.R + "," + r.B;
    }
}
'@

# DPI 感知：本机 125% 缩放。不声明的话 Screen/SetCursorPos 拿的是 1536x864 虚拟坐标，
# 而 UIA 给的是 1920x1080 物理坐标——上一轮真点开始按钮点进了搜索框就是这个坑。
# 声明后全链路（Screen/Hit/SetCursorPos/UIA/gdigrab 截图）统一物理像素。
[W32]::SetProcessDPIAware() | Out-Null

# UIA 跨进程通道焐热：冷启动直接 FindAll 任务栏会间歇性空手（probe-taskbar/probe-startpane3
# 实测 0 个按钮；先对记事本这种真 UIA 提供者做过调用后就正常）。启动时先对桌面根做一次
# FindAll，逼 COM 跨进程通道先建立。
try {
  $null = [System.Windows.Automation.AutomationElement]::RootElement.FindAll(
    [System.Windows.Automation.TreeScope]::Children,
    [System.Windows.Automation.Condition]::TrueCondition)
} catch { }

function ProcName([uint32]$pid2) {
  try { return (Get-Process -Id $pid2 -ErrorAction Stop).ProcessName } catch { return '?' }
}
function WindowInfo([IntPtr]$h) {
  $p = [W32]::Pid($h)
  return @{ hwnd = $h.ToInt64(); pid = $p; proc = (ProcName $p); title = [W32]::Title($h); class = [W32]::Class($h) }
}

# RawView 遍历收集节点（id/name/ctl/rect）。实测这台 26H2 的 XAML 岛上带条件 FindAll
# 间歇性空手（任务栏按钮 0 个、面板签名查不到），而 RawViewWalker 逐节点导航稳定拿得到
# （probe-startpane3 的 panedump 就是这么拿到签名的）。取证一律走遍历，不再赌 FindAll。
function WalkNodes($root, [int]$maxDepth, [int]$cap) {
  $list = New-Object System.Collections.ArrayList
  $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
  function WalkN($el, [int]$d) {
    if ($list.Count -ge $cap -or $d -gt $maxDepth) { return }
    try {
      $c = $el.Current
      $r = $c.BoundingRectangle
      $cp = $null
      try { $p0 = $el.GetClickablePoint(); $cp = @{ x = [int]$p0.X; y = [int]$p0.Y } } catch { }
      [void]$list.Add(@{
        id = $c.AutomationId; name = $c.Name; ctl = $c.ControlType.ProgrammaticName
        x = [int]$r.X; y = [int]$r.Y; w = [int]$r.Width; h = [int]$r.Height; cp = $cp
      })
    } catch { }
    $ch = $walker.GetFirstChild($el)
    while ($null -ne $ch -and $list.Count -lt $cap) {
      WalkN $ch ($d + 1)
      $ch = $walker.GetNextSibling($ch)
    }
  }
  WalkN $root 0
  return ,@($list)
}

# 「开始菜单真开了」的内容证明。Win11 26H2（build 26300）开始菜单并进 SearchHost，
# 与搜索页同进程同窗口（probe-startpane3 实测）：光看进程名会把搜索误当菜单、也会把
# 真菜单误判失败。开始菜单面板独有 StartMenuVirtualPrevTabStop/NextTabStop 两个 UIA 按钮，
# 搜索页没有（对照实测）。老构建仍由 StartMenuExperienceHost 承载，进程名本身即证明。
function PaneProof([IntPtr]$h, [string]$proc) {
  $rect = [W32]::Rect($h)
  if ($proc -eq 'StartMenuExperienceHost') { return @{ open = $true; sig = 'legacy-host'; rect = $rect; dbg = 'legacy' } }
  $dbg = ''
  try {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
    $nodes = WalkNodes $root 5 300
    $dbg = 'nodes=' + $nodes.Count + ' ids=' + (($nodes | ForEach-Object { $_.id } | Where-Object { $_ }) -join ',')
    foreach ($n in $nodes) {
      if ($n.id -eq 'StartMenuVirtualPrevTabStop' -or $n.id -eq 'StartMenuVirtualNextTabStop') {
        return @{ open = $true; sig = $n.id; rect = $rect; dbg = $dbg }
      }
    }
  } catch { $dbg = 'EX ' + [string]$_ }
  return @{ open = $false; sig = ''; rect = $rect; dbg = $dbg }
}

function Invoke-Op([string]$op, $a) {
  switch ($op) {
    'screen' {
      $s = [System.Windows.Forms.Screen]::PrimaryScreen
      return @{
        bounds = @{ x = $s.Bounds.X; y = $s.Bounds.Y; width = $s.Bounds.Width; height = $s.Bounds.Height }
        workingArea = @{ x = $s.WorkingArea.X; y = $s.WorkingArea.Y; width = $s.WorkingArea.Width; height = $s.WorkingArea.Height }
        screens = [System.Windows.Forms.Screen]::AllScreens.Count
      }
    }
    'notepad' {
      # 只认「这次新出现的」Notepad 进程；用户自己开着的绝不认领、绝不关。
      $before = @(Get-Process -Name Notepad -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
      Start-Process -FilePath 'notepad.exe' | Out-Null
      $deadline = (Get-Date).AddSeconds(9)
      while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 300
        $fresh = @(Get-Process -Name Notepad -ErrorAction SilentlyContinue |
          Where-Object { $before -notcontains $_.Id -and $_.MainWindowHandle -ne 0 })
        if ($fresh.Count -gt 0) {
          $h = $fresh[0].MainWindowHandle
          [W32]::ShowWindow($h, 3) | Out-Null   # SW_MAXIMIZE
          Start-Sleep -Milliseconds 250
          return @{ owned = $true; hwnd = $h.ToInt64(); pid = $fresh[0].Id; title = [W32]::Title($h) }
        }
      }
      return @{ owned = $false; existing = $before }
    }
    'front' { return @{ ok = [W32]::Front([IntPtr][int64]$a.hwnd); fg = (WindowInfo ([W32]::GetForegroundWindow())) } }
    'maximize' { [W32]::ShowWindow([IntPtr][int64]$a.hwnd, 3) | Out-Null; return @{ ok = $true } }
    'rect' { return @{ rect = [W32]::Rect([IntPtr][int64]$a.hwnd) } }
    'fg' { return WindowInfo ([W32]::GetForegroundWindow()) }
    'find' {
      $h = [W32]::FindWindow($null, [string]$a.title)
      return @{ hwnd = $h.ToInt64() }
    }
    'findproc' {
      # 按进程名找「面板」可见主窗口。注意：置顶层也是同进程的可见窗口，而且 Topmost
      # 在 Z 序最前、EnumWindows 先枚举到它——不排掉就会把覆盖层当面板（NOACTIVATE，
      # 置前永远失败，上一轮 E6 就是这个坑）。优先认标题「企鹅壁纸」，否则取第一个
      # 非覆盖层、尺寸正常的窗口。
      $want = [string]$a.proc
      $best = [IntPtr]::Zero
      $titled = [IntPtr]::Zero
      foreach ($line in [W32]::Enum()) {
        $parts = $line.Split('|')
        if ($parts.Count -ge 4) {
          $p = 0; [void][uint32]::TryParse($parts[1], [ref]$p)
          if ((ProcName $p) -eq $want) {
            $h = [IntPtr][int64]$parts[0]
            $title = $parts[3]
            if ($title -eq 'PenguinWallLyricOverlay') { continue }
            $r = [W32]::Rect($h)
            if ($r) {
              $wh = $r.Split(',')
              if (([int]$wh[2] - [int]$wh[0]) -gt 200 -and ([int]$wh[3] - [int]$wh[1]) -gt 150) {
                if ($title -eq '企鹅壁纸') { $titled = $h }
                if ($best -eq [IntPtr]::Zero) { $best = $h }
              }
            }
          }
        }
      }
      if ($titled -ne [IntPtr]::Zero) { $best = $titled }
      return @{ hwnd = $best.ToInt64() }
    }
    'clickat' {
      # 诊断：真点一个坐标，1.2s 后报前台窗口（进程+标题）。
      [W32]::Click([int]$a.x, [int]$a.y)
      Start-Sleep -Milliseconds 1200
      return @{ fg = (WindowInfo ([W32]::GetForegroundWindow())) }
    }
    'dblclickat' {
      # 真双击（两次原子落点单击，间隔 80ms < 系统双击阈值）：选中点击坐标下的词。
      # 比 Shift+End 更硬：选中的词就是坐标下的词，位置敏感性内置。
      [W32]::Click([int]$a.x, [int]$a.y)
      Start-Sleep -Milliseconds 80
      [W32]::Click([int]$a.x, [int]$a.y)
      Start-Sleep -Milliseconds 1200
      return @{ fg = (WindowInfo ([W32]::GetForegroundWindow())) }
    }
    'type' { [W32]::TypeText([string]$a.text); return @{ ok = $true } }
    'key' {
      $ctrl = $false; $shift = $false
      if ($a.PSObject.Properties['ctrl']) { $ctrl = [bool]$a.ctrl }
      if ($a.PSObject.Properties['shift']) { $shift = [bool]$a.shift }
      [W32]::ModKey([byte]$a.vk, $ctrl, $shift)
      return @{ ok = $true }
    }
    'tabs' {
      # 记事本 TabItem 数：Ctrl+N 之后必须 +1 才允许敲字——万一加速键没生效，
      # 敲进用户恢复的会话标签就是污染用户文档，宁可前提失败也不敲。
      $h = [IntPtr][int64]$a.hwnd
      $n = 0; $names = @()
      try {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
        $cond = New-Object System.Windows.Automation.PropertyCondition(
          [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
          [System.Windows.Automation.ControlType]::TabItem)
        $els = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
        $n = $els.Count
        foreach ($el in $els) { $names += $el.Current.Name }
      } catch { }
      return @{ count = $n; names = $names }
    }
    'tabrect' {
      # 找名字含给定子串的 TabItem 矩形（清理时定位「自己的标签」用）。
      $h = [IntPtr][int64]$a.hwnd
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
      $cond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::TabItem)
      foreach ($el in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) {
        if ($el.Current.Name -like ('*' + [string]$a.name + '*')) {
          $r = $el.Current.BoundingRectangle
          return @{ rect = ('{0},{1},{2},{3}' -f [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height); name = $el.Current.Name }
        }
      }
      return @{ rect = ''; name = '' }
    }
    'edittext' {
      # 从给定窗口找支持 TextPattern 的编辑区（Win11 记事本 RichEditBox=Document；
      # 备用白底窗的 WinForms TextBox=Edit），读「当前选区」或全文 + 选区屏幕矩形。
      # 这是 UIA 官方文本读回（Win11 记事本不支持 ValuePattern/WM_GETTEXT，TextPattern 是正路）。
      $h = [IntPtr][int64]$a.hwnd
      $mode = 'selection'
      if ($a.PSObject.Properties['mode']) { $mode = [string]$a.mode }
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
      $editor = $null; $tp = $null
      foreach ($ct in @([System.Windows.Automation.ControlType]::Document, [System.Windows.Automation.ControlType]::Edit)) {
        $cond = New-Object System.Windows.Automation.PropertyCondition(
          [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $ct)
        $els = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
        foreach ($el in $els) {
          # 记事本多标签时可能有隐藏的编辑区副本：只认屏幕上真可见的那个。
          try { if ($el.Current.IsOffscreen) { continue } } catch { }
          $p = $null
          try { $p = $el.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern) } catch { }
          if ($null -ne $p) { $editor = $el; $tp = [System.Windows.Automation.TextPattern]$p; break }
        }
        if ($null -ne $tp) { break }
      }
      if ($null -eq $tp) { throw 'edittext: 找不到支持 TextPattern 的编辑区' }
      $text = ''; $rects = @()
      if ($mode -eq 'all') {
        $text = $tp.DocumentRange.GetText(-1)
        foreach ($rc in $tp.DocumentRange.GetBoundingRectangles()) {
          $rects += @{ x = [int]$rc.X; y = [int]$rc.Y; w = [int]$rc.Width; h = [int]$rc.Height }
        }
      } else {
        $sel = $tp.GetSelection()
        if ($sel.Length -gt 0) {
          $text = $sel[0].GetText(-1)
          foreach ($rc in $sel[0].GetBoundingRectangles()) {
            $rects += @{ x = [int]$rc.X; y = [int]$rc.Y; w = [int]$rc.Width; h = [int]$rc.Height }
          }
        }
      }
      return @{
        text = $text; rects = $rects
        ctl = $editor.Current.ControlType.ProgrammaticName
        aid = $editor.Current.AutomationId
      }
    }
    'editors' {
      # 诊断：窗口里所有 Document/Edit 后代（IsOffscreen/矩形/TextPattern 有无），看读回到底读了谁。
      $h = [IntPtr][int64]$a.hwnd
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
      $list = @()
      foreach ($ct in @([System.Windows.Automation.ControlType]::Document, [System.Windows.Automation.ControlType]::Edit)) {
        $cond = New-Object System.Windows.Automation.PropertyCondition(
          [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $ct)
        foreach ($el in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) {
          $hasTp = $false
          try { $p = $el.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern); if ($null -ne $p) { $hasTp = $true } } catch { }
          $r = $el.Current.BoundingRectangle
          $list += ('{0} off={1} tp={2} rect={3},{4},{5},{6} aid={7}' -f $ct.ProgrammaticName,
            $el.Current.IsOffscreen, $hasTp, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, $el.Current.AutomationId)
        }
      }
      return @{ editors = $list }
    }
    'panedump' {
      # 开面板后【服务端内】立刻读签名：node 往返的几百毫秒里 Alma 会抢前台把面板 light-dismiss。
      # via=ctrl-esc（开始菜单）/ win-s（搜索页），只用于签名发现与对照，验收真点走 startmenu。
      $via = 'ctrl-esc'
      if ($a.PSObject.Properties['via']) { $via = [string]$a.via }
      if ($via -eq 'win-s') {
        [W32]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)  # LWin
        [W32]::Key(0x53)                                 # S
        [W32]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
      } else {
        [W32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
        [W32]::Key(0x1B)
        [W32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
      }
      $fg = $null
      $deadline = (Get-Date).AddSeconds(3)
      while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 150
        $fg = WindowInfo ([W32]::GetForegroundWindow())
        if ($fg.proc -eq 'SearchHost' -or $fg.proc -eq 'StartMenuExperienceHost') { break }
      }
      $tree = @(); $rect = ''
      if ($null -ne $fg -and ($fg.proc -eq 'SearchHost' -or $fg.proc -eq 'StartMenuExperienceHost')) {
        $rect = [W32]::Rect([IntPtr][int64]$fg.hwnd)
        try {
          $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][int64]$fg.hwnd)
          $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
          $list = New-Object System.Collections.ArrayList
          function WalkP($el, $d) {
            if ($list.Count -ge 400 -or $d -gt 5) { return }
            $c = $el.Current
            [void]$list.Add(('{0}|{1}|{2}|{3}' -f $d, $c.ControlType.ProgrammaticName, $c.AutomationId, $c.Name))
            $ch = $walker.GetFirstChild($el)
            while ($null -ne $ch -and $list.Count -lt 400) { WalkP $ch ($d + 1); $ch = $walker.GetNextSibling($ch) }
          }
          WalkP $root 0
          $tree = @($list)
        } catch { $tree = @('EX: ' + [string]$_) }
      }
      return @{ fg = $fg; rect = $rect; tree = $tree }
    }
    'uitree' {
      # 诊断：窗口 UIA 树（限深/限量），找开始菜单 vs 搜索页的内容签名。
      $h = [IntPtr][int64]$a.hwnd
      $maxDepth = 3; $cap = 250
      if ($a.PSObject.Properties['depth']) { $maxDepth = [int]$a.depth }
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
      $list = New-Object System.Collections.ArrayList
      $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
      if ($a.PSObject.Properties['raw'] -and [bool]$a.raw) { $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker }
      function Walk($el, $d) {
        if ($list.Count -ge $cap -or $d -gt $maxDepth) { return }
        $c = $el.Current
        [void]$list.Add(('{0}|{1}|{2}|{3}' -f $d, $c.ControlType.ProgrammaticName, $c.AutomationId, $c.Name))
        $ch = $walker.GetFirstChild($el)
        while ($null -ne $ch -and $list.Count -lt $cap) {
          Walk $ch ($d + 1)
          $ch = $walker.GetNextSibling($ch)
        }
      }
      Walk $root 0
      return @{ tree = @($list) }
    }
    'frompoint' {
      # 诊断：某屏幕坐标的 UIA 元素父链（id/name/class），看 FromPoint 到底命中什么。
      $chain = @()
      try {
        $pt = New-Object System.Windows.Point([double]$a.x, [double]$a.y)
        $at = [System.Windows.Automation.AutomationElement]::FromPoint($pt)
        $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
        for ($up = 0; $up -lt 8 -and $null -ne $at; $up++) {
          $chain += ('{0}|{1}|{2}' -f $at.Current.AutomationId, $at.Current.Name, $at.Current.ClassName)
          $at = $walker.GetParent($at)
        }
      } catch { $chain += ('EX: ' + [string]$_) }
      return @{ chain = $chain }
    }
    'overlayrect' {
      # 置顶层窗口矩形（penguin-wall 进程的 PenguinWallLyricOverlay）：E2 的点击点必须真落在它上面。
      foreach ($line in [W32]::Enum()) {
        $parts = $line.Split('|')
        if ($parts.Count -ge 4) {
          $p = 0; [void][uint32]::TryParse($parts[1], [ref]$p)
          if ((ProcName $p) -eq 'penguin-wall' -and $parts[3] -eq 'PenguinWallLyricOverlay') {
            return @{ rect = [W32]::Rect([IntPtr][int64]$parts[0]); hwnd = [int64]$parts[0] }
          }
        }
      }
      return @{ rect = ''; hwnd = 0 }
    }
    'trays' {
      # 诊断：所有 Shell_TrayWnd 实例（含隐藏）+ 各自 UIA 遍历节点数——查 FindWindow 拿错窗。
      $out = @()
      $h = [IntPtr]::Zero
      while ($true) {
        $h = [W32]::FindWindowEx([IntPtr]::Zero, $h, 'Shell_TrayWnd', $null)
        if ($h -eq [IntPtr]::Zero) { break }
        $n = 0
        try {
          $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
          $n = (WalkNodes $root 3 50).Count
        } catch { }
        $out += @{ hwnd = $h.ToInt64(); rect = [W32]::Rect($h); vis = [W32]::IsWindowVisible($h); nodes = $n }
      }
      return @{ trays = $out }
    }
    'taskbar' {
      # 诊断：任务栏里所有 Button 的 Name/AutomationId/矩形，看「开始」到底在哪个坐标。
      $tray = [W32]::FindWindow('Shell_TrayWnd', $null)
      $list = @()
      if ($tray -ne [IntPtr]::Zero) {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($tray)
        foreach ($n in (WalkNodes $root 8 600)) {
          if ($n.ctl -eq 'ControlType.Button') {
            $list += ('{0} | {1} | {2},{3},{4},{5}' -f $n.name, $n.id, $n.x, $n.y, $n.w, $n.h)
          }
        }
      }
      return @{ buttons = $list; tray = $tray.ToInt64(); trayRect = [W32]::Rect($tray) }
    }
    'quns' {
      # 从第三个进程查 SHQueryUserNotificationState：对照 harness 与主程序谁看到了什么。
      $s = -1
      try { [void][W32]::SHQueryUserNotificationState([ref]$s) } catch { }
      return @{ state = $s; fg = (WindowInfo ([W32]::GetForegroundWindow())) }
    }
    'hit' {
      $root = [W32]::Hit([int]$a.x, [int]$a.y)
      return (WindowInfo ([IntPtr]$root))
    }
    'move' { [W32]::SetCursorPos([int]$a.x, [int]$a.y) | Out-Null; return @{ ok = $true } }
    'cursor' { $p = New-Object W32+POINT; [void][W32]::GetCursorPos([ref]$p); return @{ x = $p.X; y = $p.Y } }
    'esc' { [W32]::Key(0x1B); return @{ ok = $true } }
    'close' {
      # WM_CLOSE 给「自己认领的」窗口；空文档记事本不会弹保存框。
      $h = [IntPtr][int64]$a.hwnd
      [W32]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
      $deadline = (Get-Date).AddSeconds(4)
      $exited = $false
      while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 200
        if (-not (Get-Process -Id $a.pid -ErrorAction SilentlyContinue)) { $exited = $true; break }
      }
      return @{ exited = $exited }
    }
    'startmenu' {
      # 真点任务栏开始按钮。两道防线：
      # 1) 坐标新鲜：Win11 任务栏随运行中程序数量重新居中（probe-e2 实测 600↔627），每轮点击前
      #    紧邻重读 StartButton rect，避开 SearchButton 横向范围（8px 余量），原子落点点击。
      # 2) 结果核验：Win11 26H2 开始菜单宿 SearchHost（与搜索同窗口），前台到 shell 宿主后
      #    还要 PaneProof 内容签名（StartMenuVirtual*TabStop）确认开的是菜单不是搜索；
      #    不对就 Esc 归零重读重试。老构建 StartMenuExperienceHost 进程名即证明。
      $tray = [W32]::FindWindow('Shell_TrayWnd', $null)
      $method = 'uia-click'; $cx = -1; $cy = -1
      $cands = @(); $attempts = @()
      $fg = $null
      $proof = @{ open = $false; sig = ''; rect = '' }
      if ($tray -eq [IntPtr]::Zero) {
        $method = 'ctrl-esc'
      } else {
        for ($try = 0; $try -lt 3; $try++) {
          $cx = -1; $cy = -1
          $trayRect = $null
          $tr = [W32]::Rect($tray)
          if ($tr) { $trayRect = $tr.Split(',') | ForEach-Object { [int]$_ } }
          $root = [System.Windows.Automation.AutomationElement]::FromHandle($tray)
          # 遍历拿全部节点（FindAll 在这台机器的 XAML 岛上不稳，见 WalkNodes 注释）。
          # 冷提供者上首次深遍历会空手：先浅遍历焐热再深读（probe-trays/probe-taskbar 对照实测）。
          $nodes = @()
          for ($wi = 0; $wi -lt 5; $wi++) {
            [void](WalkNodes $root 2 30)
            [void](WalkNodes $root 3 60)
            $nodes = WalkNodes $root 8 600
            if ($nodes.Count -gt 1) { break }
            Start-Sleep -Milliseconds 900
          }
          # 搜索框的横向禁区（每轮都重读——它跟着任务栏一起挪）
          $searchRanges = @()
          foreach ($n in $nodes) {
            if ($n.id -eq 'SearchButton' -and $n.w -gt 10) { $searchRanges += ,@($n.x, ($n.x + $n.w)) }
          }
          foreach ($n in $nodes) {
            $isStart = ($n.id -eq 'StartButton') -or ($n.id -eq '' -and $n.name -eq '开始' -and $n.ctl -eq 'ControlType.Button')
            if (-not $isStart) { continue }
            $cands += ('{0},{1},{2},{3} cp={4}' -f $n.x, $n.y, $n.w, $n.h, $(if ($null -ne $n.cp) { '' + $n.cp.x + ',' + $n.cp.y } else { 'none' }))
            if ($n.w -lt 10 -or $n.h -lt 10) { continue }
            # 26H2 任务栏 StartButton 的 rect 中心会点进搜索（可点区域偏移，probe-taskbar4 实测）：
            # 优先用 UIA GetClickablePoint（WalkNodes 已采集 cp），拿不到才退回 rect 中心。
            if ($null -ne $n.cp) { $mx = [int]$n.cp.x; $my = [int]$n.cp.y }
            else { $mx = [int]($n.x + $n.w / 2); $my = [int]($n.y + $n.h / 2) }
            if ($null -ne $trayRect) {
              if ($mx -lt $trayRect[0] -or $mx -gt $trayRect[2] -or $my -lt $trayRect[1] -or $my -gt $trayRect[3]) { continue }
            }
            $inSearch = $false
            foreach ($rg in $searchRanges) { if ($mx -ge ($rg[0] - 8) -and $mx -le ($rg[1] + 8)) { $inSearch = $true } }
            if ($inSearch) { continue }
            if ($cx -lt 0) { $cx = $mx; $cy = $my }
          }
          if ($cx -lt 0) {
            $attempts += ('try' + $try + ': no candidate (nodes=' + $nodes.Count + ')')
            Start-Sleep -Milliseconds 500; continue  # 这轮没候选：重读再试
          }
          # FromPoint 穿不透任务栏的 XAML 岛（实测父链只到 Shell_TrayWnd），只作诊断记录，
          # 不当闸门。硬防线是：本轮紧邻重读的 rect + search 横向禁区 + 原子落点点击
          # （MOVE|ABSOLUTE|LEFTDOWN 一条事件，用户动鼠标带不偏）+ 点完前台核验 + 重试。
          $hitId = ''
          try {
            $pt = New-Object System.Windows.Point([double]$cx, [double]$cy)
            $at = [System.Windows.Automation.AutomationElement]::FromPoint($pt)
            $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
            for ($up = 0; $up -lt 8 -and $null -ne $at; $up++) {
              $id = $at.Current.AutomationId
              if ($id -eq 'StartButton' -or $id -eq 'SearchButton') { $hitId = $id; break }
              $at = $walker.GetParent($at)
            }
          } catch { }
          [W32]::Click($cx, $cy)
          $deadline = (Get-Date).AddSeconds(6)
          while ((Get-Date) -lt $deadline) {
            Start-Sleep -Milliseconds 200
            $fg = WindowInfo ([W32]::GetForegroundWindow())
            if ($fg.proc -eq 'SearchHost' -or $fg.proc -eq 'StartMenuExperienceHost') {
              # 前台到了 shell 宿主还不够：26H2 上搜索页也长这样，必须内容签名确认是开始菜单。
              # 面板内容加载要一点时间：签名在 2s 内重试（probe-taskbar2 实测首读可能空）。
              $proofDeadline = (Get-Date).AddSeconds(2)
              while ((Get-Date) -lt $proofDeadline) {
                $proof = PaneProof ([IntPtr][int64]$fg.hwnd) $fg.proc
                if ($proof.open) { break }
                Start-Sleep -Milliseconds 250
              }
              if ($proof.open) { break }
            }
          }
          $attempts += ('try' + $try + ': clicked ' + $cx + ',' + $cy + ' frompoint=' + $hitId + ' fg=' + $fg.proc + ' sig=' + $proof.sig + ' dbg=' + $proof.dbg)
          if ($proof.open) { break }
          # 点空/点进搜索/把已开的菜单点关了：Esc 归零，下一轮全部重读。
          [W32]::Key(0x1B); Start-Sleep -Milliseconds 600
        }
        if (-not $proof.open -and $cx -lt 0) { $method = 'ctrl-esc' }  # UIA 始终找不到按钮：如实降级并标 SKIP
      }
      if ($method -eq 'ctrl-esc') {
        [W32]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
        [W32]::Key(0x1B)
        [W32]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
        $deadline = (Get-Date).AddSeconds(5)
        while ((Get-Date) -lt $deadline) {
          Start-Sleep -Milliseconds 200
          $fg = WindowInfo ([W32]::GetForegroundWindow())
          if ($fg.proc -eq 'SearchHost' -or $fg.proc -eq 'StartMenuExperienceHost') {
            $proofDeadline = (Get-Date).AddSeconds(2)
            while ((Get-Date) -lt $proofDeadline) {
              $proof = PaneProof ([IntPtr][int64]$fg.hwnd) $fg.proc
              if ($proof.open) { break }
              Start-Sleep -Milliseconds 250
            }
            if ($proof.open) { break }
          }
        }
      }
      return @{
        method = $method; x = $cx; y = $cy; fg = $fg; cands = $cands; attempts = $attempts
        open = $proof.open; sig = $proof.sig; paneRect = $proof.rect
      }
    }
    'menurect' {
      # 开始菜单面板窗口矩形（老构建 StartMenuExperienceHost；26H2 起 SearchHost）。
      foreach ($line in [W32]::Enum()) {
        $parts = $line.Split('|')
        if ($parts.Count -ge 4) {
          $p = 0; [void][uint32]::TryParse($parts[1], [ref]$p)
          $pn = ProcName $p
          if ($pn -eq 'StartMenuExperienceHost' -or $pn -eq 'SearchHost') {
            $r = [W32]::Rect([IntPtr][int64]$parts[0])
            if ($r) { return @{ rect = $r; hwnd = [int64]$parts[0] } }
          }
        }
      }
      return @{ rect = '' }
    }
    'enum' { return @{ windows = [W32]::Enum() } }
    default { throw ('unknown op: ' + $op) }
  }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  $id = 0
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    $data = Invoke-Op ([string]$req.op) $req.args
    $resp = @{ id = $id; ok = $true; data = $data }
  } catch {
    $resp = @{ id = $id; ok = $false; error = [string]$_ }
  }
  [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 8))
}
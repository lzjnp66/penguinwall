# 交接单 · Win11 XAML TAP 任务栏透明（诊断结论）

> 生成：2026-11-29 20:44（Alma）
> 基线提交：`af8784e`
> 状态：**TAP 方案未打通，已从构建链摘除止血。产品代码已回退到 af8784e；本轮只交诊断证据。**

---

## 0. 一句话结论

`af8784e` 提交的 TAP 能正常挂载、能找到 `BackgroundFill` / `BackgroundStroke`，
但**属性写入链路有三道墙没翻过去，且我们的 TAP 会让 explorer.exe 崩溃（= 用户桌面重启）**。
方案方向没错（TranslucentTB 就是这么干的），但**手写 COM/WinRT ABI 在 mingw(zig) 下做不稳**。

---

## 1. 已搬走的拦路石（下次别再撞）

| # | 现象 | 真相 | 证据 |
| --- | --- | --- | --- |
| 1 | `lastHr=0x80070057`（E_INVALIDARG） | `GetPropertyIndex(h, L"Opacity")` **必须用全限定名** `L"UIElement.Opacity"`；裸名一律 E_INVALIDARG | 回调内实测：`op=0x80070057/none`、`q=0x00000000/453`（全限定名取到索引 **453**） |
| 2 | worker 线程上 `GetProperty` 返回 `0x8001010E` | **RPC_E_WRONG_THREAD**：XAML 对象只能在 XAML UI 线程访问 | `back(get=0x8001010E set=0x00000000)` |
| 3 | `CoMarshalInterThreadInterfaceInStream` 解封后仍然 WRONG_THREAD | 该接口对象是 **agile** 的，封送拿到的是直连指针，内部仍校验线程 | `msh=0x00000000` 但 `get` 仍 `0x8001010E` |
| 4 | `DispatcherQueue::TryEnqueue` 返回 `0x8000001C` | **RO_E_MUST_BE_AGILE**：回调对象必须在 QI 里认 `IAgileObject` `{94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90}` | `enq=0x8000001C/0` → 加 IAgileObject 后 `enq=0x00000000/1` |
| 5 | `TryEnqueue` 参数顺序 | **ABI 是 `(callback, BOOL* result)`，out 参数在后**（与 C++/WinRT 一致）。反了会让 XAML 把对象指针当 out 指针写，直接崩 | 隔离探针：mode0(result 在前) 崩；mode1(callback 在前) `hr=0x0 ok=1` |
| 6 | `OnVisualTreeChange` 回调里调 `GetPropertyIndex` | **必崩 explorer**（视觉树变更回调里同步调诊断接口会重入） | 删掉该诊断代码后崩溃频率不变（另有他因），但这条本身也是雷，别再加回去 |

## 2. 已验证可用的 ABI 参数（照抄即可）

```
IID_IDispatcherQueueStatics        {A96D83D7-9371-4517-9245-D0824AC12C74}
IID_IDispatcherQueue               {603E88E4-A338-4FFE-A457-A5CFB9CEB899}
IID_IDispatcherQueueHandler        {DFA2DC9C-1A2D-4917-98F2-939AF1D6E0C8}   // delegate
IID_IDispatcherQueueControllerStatics {0A6C98E0-5198-49A2-A313-3F70D1F13C27}
IID_IAgileObject                   {94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90}
IID_IInspectable                   {AF86E2E0-B12D-4C6A-9C5A-D7AA65101E90}

IDispatcherQueue 的 vtable 槽（0-based，IInspectable 占 0..5）：
  6 = CreateTimer(void** result)                      ← 已实测返回有效 timer
  7 = TryEnqueue(IUnknown* cb, BOOL* result)          ← 已实测 hr=0x0 ok=1
  8 = TryEnqueueWithPriority(BOOL* result? , int, IUnknown*)   ← 未验
```

`IDispatcherQueueHandler` 的 `Invoke` 在槽 **6**（IInspectable 6 槽之后第 1 个）。

## 3. 卡住的最后一道墙（需要你接手）

**现象**：隔离探针里 `TryEnqueue` 返回 `S_OK / ok=1`，调用序列也正常
（`addref → qi → addref → addref → release → release`），
**但 XAML 的专用调度线程随后崩 0xc0000005，我们的 `Invoke` 一次都没被调用。**

- 崩溃模块确认是本 DLL（Application Error 事件 1000，故障模块 `PenguinTaskbarTap-*.dll`，异常 `0xc0000005`）
- 试过：`IAgileObject` 已认、`IInspectable` IID 已认、`GetIids`/`GetRuntimeClassName` 已返回真值、
  vtable 补 stub 防越界、引用计数不释放（防 use-after-free）——**均未解决**
- 判断：**手工实现的 WinRT delegate 与 XAML 调度器 ABI 不完全兼容**，
  zig/mingw 的虚表与异常模型跟 MSVC C++/WinRT 投影有差异

## 4. ✅ 工具链已就绪（2026-11-29 21:10 装完，可直接开工）

```
MSVC    E:\BuildTools\VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64\cl.exe
SDK     C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0
        ├─ um\xamlOM.h                  ← 官方 IVisualTreeService2/3、IXamlDiagnostics 定义
        └─ cppwinrt\winrt\*.h           ← 346 个投影头（含 Windows.System.h）
构建    src\tap\build-tap.cmd（已改为 MSVC，取代原来的 zig）
```

**已验证能编出可用 DLL**（DLL 156KB，导出 `DllGetClassObject` / `DllCanUnloadNow` 正确）。
可参考的完整骨架：`tests/m40/out/probe/tap-skeleton-cppwinrt.cpp`（能编过的版本）。

### 关键：不要再手写 interface，SDK 已经全给了

```cpp
#include <windows.h>
#include <xamlOM.h>                       // IVisualTreeServiceCallback2 / IXamlDiagnostics
#include <winrt/base.h>
#include <winrt/Windows.System.h>         // DispatcherQueue + 官方 delegate
#include <winrt/Windows.UI.Xaml.h>        // UIElement

struct TapSite : winrt::implements<TapSite, IObjectWithSite, IVisualTreeServiceCallback2>
{
    // SetSite 里 QI IXamlDiagnostics + IVisualTreeService3，然后 AdviseVisualTreeChange(this)

    HRESULT __stdcall OnVisualTreeChange(...) override
    {
        // 回调跑在 XAML UI 线程 —— 在这里拿队列，之后就能投递回来
        if (!m_queue) {
            m_queue = winrt::Windows::System::DispatcherQueue::GetForCurrentThread();
            if (m_queue)
                m_queue.TryEnqueue([weak = get_weak(), h = element.Handle]() {
                    if (auto self = weak.get()) self->ApplyOnUiThread(h);
                });
        }
        return S_OK;
    }

    void ApplyOnUiThread(InstanceHandle h)
    {
        ::IInspectable* raw = nullptr;
        if (FAILED(m_diag->GetIInspectableFromHandle(h, &raw)) || !raw) return;
        winrt::com_ptr<::IInspectable> holder;
        holder.attach(raw);
        if (auto fe = holder.try_as<winrt::Windows::UI::Xaml::UIElement>())
            fe.Opacity(0.0);          // 官方属性 setter，不用 SetProperty、不用属性索引
    }
};
```

**这套写法自动绕开了之前三道墙**：不用 `GetPropertyIndex`（无全限定名问题）、
不用管跨线程（delegate 由投影封送）、不用手写 `IAgileObject` / 参数顺序（投影代劳）。

### build-tap.cmd 有一道安全闸门

```
findstr /c:"winrt/base.h" PenguinTaskbarTap.cpp || goto notmigrated
```
源码没迁移到 C++/WinRT 就拒绝编译 —— 防止再把会崩 explorer 的老版本编出来。
`--optional` 下是静默跳过，`build.cmd` 因此会正常输出 `BUILD OK` 但**不产出 TAP**，
程序走 WCA-only 降级。迁移完成后闸门自动放行。

---

## 4.1 备选：绕开 DispatcherQueue 直接改画刷

### B. 完全绕开 DispatcherQueue，改用 IXamlDiagnostics 直接改对象
TranslucentTB 的真实做法：不设 `Opacity`，而是拿 `IInspectable` → 转 `Rectangle` → 设 `Fill` 为透明画刷。

```
IID_IXamlDiagnostics {18C461D4-F428-4FBF-BD31-A4A3D5D5EA3C}   // Windows.UI.Xaml.Diagnostics
IXamlDiagnostics::GetIInspectableFromHandle(InstanceHandle, IInspectable**)
```
这条路同样需要 WinRT 对象操作，**仍然绕不开 SDK**，所以 A 是前提。

### C. 保底：承认 Win11 26H2 限制
回退到纯 WCA（M40 原方案），任务栏透明在 26H2 上做不到，如实写进文档。

## 5. 当前仓库状态（未提交，等你接手后一起提交）

- `lib/PenguinTaskbarTap.dll` 已移走（编译产物本就不该入库），改由构建时生成
- `src/tap/build-tap.cmd` **已重写为 MSVC 版**，带 C++/WinRT 安全闸门
- `src/tap/built/PenguinTaskbarTap.dll`：本次有问题的产物，仅供比对，不要部署
- 部署目录 `E:\penguin-wall2\` 的 TAP DLL 已删，程序优雅降级：
  `taskbar: Win11 XAML TAP dll missing (...), using WCA only`
- 探针与参考骨架保留在 `tests/m40/out/probe/`（gitignored）：
  `dq-probe.c`、`dq-probe.cpp`、`dq-slot.c`（ABI 归因）、
  `tap-skeleton-cppwinrt.cpp`（**能编过的 C++/WinRT 骨架，照它改**）

## 5.1 交接前的验证清单（Alma 已做）

- [x] `cl.exe` 存在且版本 14.44.35207
- [x] `xamlOM.h` 在 SDK um 目录
- [x] `winrt/Windows.System.h`、`winrt/Windows.UI.Xaml.h` 存在（346 个头文件）
- [x] 用 `cl /std:c++17 /EHsc /LD /MT` + `WindowsApp.lib` 成功编出 DLL
- [x] `dumpbin /exports` 确认 `DllGetClassObject` / `DllCanUnloadNow` 导出
- [x] `winrt::Windows::System::DispatcherQueue::GetForCurrentThread()` 在 MTA 返回 null（预期行为）
- [x] 安全闸门：源码未含 `winrt/base.h` 时 `build-tap.cmd` 拒绝编译

**未做**：C++/WinRT 版 TAP 的实际运行验证（要 Explorer 真机，等你写完再用探针 → 真机两步走）。

## 6. 复跑探针的方法

```bash
cd E:/workspace/penguin-wall2
export PATH="/e/tools/zig:$PATH"
zig cc -target x86_64-windows-gnu -O1 tests/m40/out/probe/dq-slot.c \
  -o tests/m40/out/dq-slot.exe -lole32 -loleaut32 -luuid
cd tests/m40/out && cmd //c "dq-slot.exe 7 1 2> out.log"    # 槽7、ABI mode1
```
探针崩只崩自己，不影响 explorer —— **后续调试务必先在探针里过，再上 explorer**。

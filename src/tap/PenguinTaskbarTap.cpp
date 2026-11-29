#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <unknwn.h>
#include <ocidl.h>
#include <xamlOM.h>

#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.System.h>
#include <winrt/Windows.UI.Core.h>
#include <winrt/Windows.UI.Xaml.h>

#include <stdint.h>
#include <string.h>
#include <stdio.h>
#include <mutex>
#include <vector>

// Must match TaskbarStyle.TapClsid in src/TaskbarStyle.cs:
// {9D84B2C1-5E7A-4F13-9B22-714E8AC35619}
static const CLSID CLSID_PenguinTaskbarTap = {
    0x9D84B2C1u, 0x5E7A, 0x4F13, { 0x9B, 0x22, 0x71, 0x4E, 0x8A, 0xC3, 0x56, 0x19 }
};

static const uint32_t TAP_MAGIC = 0x50575431u; // "PWT1"
static const uint32_t TAP_VERSION = 1u;

static const wchar_t* SHM_NAME = L"Local\\PenguinWall2.TaskbarTap.State.v1";
static const wchar_t* WAKE_NAME = L"Local\\PenguinWall2.TaskbarTap.Wake.v1";

// Byte-for-byte identical layout to TaskbarStyle.cs Read/Write offsets.
#pragma pack(push, 1)
struct TapSharedState {
    uint32_t magic;                  // offset 0
    uint32_t version;                // offset 4
    volatile uint32_t hostPid;       // offset 8
    volatile uint32_t desiredActive; // offset 12 (1=hide background, 0=restore)
    volatile uint32_t seq;           // offset 16
    volatile uint32_t tapPid;        // offset 20
    volatile uint32_t tapReady;      // offset 24
    volatile uint32_t appliedActive; // offset 28
    volatile uint32_t matchedCount;  // offset 32
    volatile int32_t lastHr;         // offset 36
    char matchedNames[256];          // offset 40..295
    uint8_t reserved[216];           // offset 296..511
};
#pragma pack(pop)

static_assert(sizeof(TapSharedState) == 512, "TapSharedState must be 512 bytes");

namespace {

bool WideEqualsAsciiNoCase(LPCWSTR ws, const char* ascii) noexcept {
    if (!ws || !ascii) return false;
    while (*ws && *ascii) {
        wchar_t wc = *ws;
        char ac = *ascii;
        if (wc >= L'A' && wc <= L'Z') wc = (wchar_t)(wc + (L'a' - L'A'));
        if (ac >= 'A' && ac <= 'Z') ac = (char)(ac + ('a' - 'A'));
        if (wc != (wchar_t)(unsigned char)ac) return false;
        ++ws;
        ++ascii;
    }
    return *ws == 0 && *ascii == 0;
}

bool WideContainsAsciiNoCase(LPCWSTR ws, const char* sub) noexcept {
    if (!ws || !sub || !*sub) return false;
    for (; *ws; ++ws) {
        LPCWSTR w = ws;
        const char* s = sub;
        while (*w && *s) {
            wchar_t wc = *w;
            char sc = *s;
            if (wc >= L'A' && wc <= L'Z') wc = (wchar_t)(wc + (L'a' - L'A'));
            if (sc >= 'A' && sc <= 'Z') sc = (char)(sc + ('a' - 'A'));
            if (wc != (wchar_t)(unsigned char)sc) break;
            ++w;
            ++s;
        }
        if (*s == 0) return true;
    }
    return false;
}

bool IsTargetBackgroundName(LPCWSTR name) noexcept {
    return WideEqualsAsciiNoCase(name, "BackgroundFill")
        || WideEqualsAsciiNoCase(name, "BackgroundStroke")
        || WideEqualsAsciiNoCase(name, "TaskbarBackground");
}

void CopyAsciiTruncated(char* dst, size_t cap, const char* src) noexcept {
    if (!dst || cap == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    size_t i = 0;
    while (i + 1 < cap && src[i] != '\0') {
        dst[i] = src[i];
        ++i;
    }
    dst[i] = '\0';
}

void AppendAsciiTag(char* buf, size_t cap, const char* tag) noexcept {
    if (!buf || cap == 0 || !tag || !*tag) return;
    size_t len = 0;
    while (len < cap && buf[len] != '\0') ++len;
    size_t tagLen = strlen(tag);
    const char* p = buf;
    while (*p) {
        if (strncmp(p, tag, tagLen) == 0 && (p[tagLen] == '\0' || p[tagLen] == ',')) return;
        const char* comma = strchr(p, ',');
        if (!comma) break;
        p = comma + 1;
    }
    if (len + 2 >= cap) return;
    if (len > 0) buf[len++] = ',';
    for (size_t i = 0; i < tagLen && len + 1 < cap; ++i) buf[len++] = tag[i];
    buf[len] = '\0';
}

void AppendWideNameAsAscii(char* buf, size_t cap, LPCWSTR ws) noexcept {
    if (!ws || !*ws) return;
    char tmp[64];
    size_t n = 0;
    while (ws[n] && n + 1 < sizeof(tmp)) {
        wchar_t c = ws[n];
        tmp[n] = (c >= 0x20 && c <= 0x7E) ? (char)c : '?';
        ++n;
    }
    tmp[n] = '\0';
    AppendAsciiTag(buf, cap, tmp);
}

} // namespace

struct TapSite : winrt::implements<TapSite, IObjectWithSite, IVisualTreeServiceCallback2> {
    TapSite() noexcept {
        memset(m_targetNames, 0, sizeof(m_targetNames));
        memset(m_frameChildNames, 0, sizeof(m_frameChildNames));
    }

    ~TapSite() noexcept {
        Cleanup();
    }

    // IObjectWithSite
    HRESULT __stdcall SetSite(IUnknown* site) noexcept override {
        try {
            Cleanup();
            if (!site) return S_OK;

            winrt::com_ptr<IUnknown> siteRef;
            siteRef.copy_from(site);

            winrt::com_ptr<IXamlDiagnostics> diag;
            HRESULT hr = site->QueryInterface(__uuidof(IXamlDiagnostics), diag.put_void());
            if (FAILED(hr) || !diag) return FAILED(hr) ? hr : E_NOINTERFACE;

            winrt::com_ptr<IVisualTreeService3> tree;
            hr = site->QueryInterface(__uuidof(IVisualTreeService3), tree.put_void());
            if (FAILED(hr) || !tree) return FAILED(hr) ? hr : E_NOINTERFACE;

            winrt::Windows::UI::Core::CoreDispatcher coreDisp{ nullptr };
            try {
                winrt::com_ptr<::IInspectable> rawDisp;
                if (SUCCEEDED(diag->GetDispatcher(rawDisp.put())) && rawDisp) {
                    coreDisp = rawDisp.try_as<winrt::Windows::UI::Core::CoreDispatcher>();
                }
            } catch (...) {
                coreDisp = nullptr;
            }

            {
                std::lock_guard<std::mutex> lock(m_lock);
                m_site = siteRef;
                m_diag = diag;
                m_tree = tree;
                m_coreDisp = coreDisp;
                m_dirty = true;
            }

            OpenIpc();
            if (!m_stopEvent) m_stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
            if (!m_worker) m_worker = CreateThread(nullptr, 0, WorkerProc, this, 0, nullptr);

            hr = tree->AdviseVisualTreeChange(this);
            if (m_state) {
                m_state->tapPid = GetCurrentProcessId();
                m_state->lastHr = (int32_t)hr;
                m_state->tapReady = SUCCEEDED(hr) ? 1u : 0u;
            }
            if (m_wakeEvent) SetEvent(m_wakeEvent);
            return hr;
        } catch (...) {
            return E_FAIL;
        }
    }

    HRESULT __stdcall GetSite(REFIID riid, void** ppv) noexcept override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        winrt::com_ptr<IUnknown> site;
        {
            std::lock_guard<std::mutex> lock(m_lock);
            site = m_site;
        }
        if (!site) return E_FAIL;
        return site->QueryInterface(riid, ppv);
    }

    // IVisualTreeServiceCallback — runs synchronously on the XAML UI thread.
    // Never invoke IXamlDiagnostics / IVisualTreeService methods from inside here.
    HRESULT __stdcall OnVisualTreeChange(
        ParentChildRelation relation,
        VisualElement element,
        VisualMutationType mutation) noexcept override {
        try {
            bool wake = false;
            {
                std::lock_guard<std::mutex> lock(m_lock);
                if (!m_queue) {
                    try {
                        m_queue = winrt::Windows::System::DispatcherQueue::GetForCurrentThread();
                    } catch (...) {
                        m_queue = nullptr;
                    }
                    if (m_queue) wake = true;
                }

                if (mutation == Add) {
                    if (WideContainsAsciiNoCase(element.Type, "TaskbarFrame")
                        || WideContainsAsciiNoCase(element.Name, "TaskbarFrame")) {
                        AddFrameLocked(element.Handle);
                    }

                    if (IsTargetBackgroundName(element.Name)) {
                        AddTargetLocked(element.Handle, element.Name);
                        m_dirty = true;
                        wake = true;
                    } else if (IsTrackedFrameLocked(relation.Parent) && element.Name && element.Name[0]) {
                        AppendWideNameAsAscii(m_frameChildNames, sizeof(m_frameChildNames), element.Name);
                        if (m_state && m_handles.empty()) {
                            CopyAsciiTruncated((char*)m_state->matchedNames,
                                               sizeof(m_state->matchedNames),
                                               m_frameChildNames);
                        }
                    }
                } else if (mutation == Remove) {
                    if (RemoveTargetLocked(element.Handle)) m_dirty = true;
                    RemoveFrameLocked(element.Handle);
                }
            }
            if (wake && m_wakeEvent) SetEvent(m_wakeEvent);
        } catch (...) {
        }
        return S_OK;
    }

    // IVisualTreeServiceCallback2
    HRESULT __stdcall OnElementStateChanged(InstanceHandle, VisualElementState, LPCWSTR) noexcept override {
        return S_OK;
    }

private:
    static constexpr size_t MAX_TARGETS = 64;
    static constexpr size_t MAX_FRAMES = 32;

    static DWORD WINAPI WorkerProc(LPVOID param) noexcept {
        TapSite* self = reinterpret_cast<TapSite*>(param);
        HRESULT comHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        try {
            self->WorkerLoop();
        } catch (...) {
        }
        if (SUCCEEDED(comHr)) CoUninitialize();
        return 0;
    }

    void WorkerLoop() noexcept {
        HANDLE hHost = nullptr;
        uint32_t trackedHostPid = 0;
        uint32_t lastHostSeq = 0;
        bool lastWantActive = false;

        for (;;) {
            if (m_stopEvent && WaitForSingleObject(m_stopEvent, 0) == WAIT_OBJECT_0) break;

            OpenIpc();

            uint32_t wantActive = 0;
            uint32_t hostPid = 0;
            uint32_t hostSeq = 0;
            if (m_state && m_state->magic == TAP_MAGIC && m_state->version == TAP_VERSION) {
                hostPid = m_state->hostPid;
                wantActive = m_state->desiredActive;
                hostSeq = m_state->seq;
            }

            if (hostPid != trackedHostPid) {
                if (hHost) {
                    CloseHandle(hHost);
                    hHost = nullptr;
                }
                trackedHostPid = hostPid;
                if (trackedHostPid != 0) {
                    hHost = OpenProcess(SYNCHRONIZE, FALSE, trackedHostPid);
                }
            }

            if (hHost && WaitForSingleObject(hHost, 0) == WAIT_OBJECT_0) {
                // Host process exited/crashed: fail-safe restore native Win11 taskbar background.
                CloseHandle(hHost);
                hHost = nullptr;
                trackedHostPid = 0;
                wantActive = 0;
                if (m_state) {
                    m_state->hostPid = 0;
                    m_state->desiredActive = 0;
                    hostSeq = ++m_state->seq;
                }
            }

            bool hasTargets = false;
            bool dirty = false;
            {
                std::lock_guard<std::mutex> lock(m_lock);
                hasTargets = !m_handles.empty();
                dirty = m_dirty;
                m_dirty = false;
            }

            bool hide = (wantActive != 0);
            bool stateMismatch = (m_state && m_state->appliedActive != (hide ? 1u : 0u));
            if (hasTargets && (hide || lastWantActive || stateMismatch || dirty || hostSeq != lastHostSeq)) {
                if (DispatchApply(hide)) {
                    lastWantActive = hide;
                    lastHostSeq = hostSeq;
                }
            }

            HANDLE waits[3];
            DWORD count = 0;
            if (m_stopEvent) waits[count++] = m_stopEvent;
            if (m_wakeEvent) waits[count++] = m_wakeEvent;
            if (hHost) waits[count++] = hHost;
            if (count == 0) {
                Sleep(250);
            } else {
                DWORD w = WaitForMultipleObjects(count, waits, FALSE, 1500);
                if (m_stopEvent && w == WAIT_OBJECT_0) break;
            }
        }

        DispatchApply(false);
        if (hHost) CloseHandle(hHost);
    }

    bool DispatchApply(bool hide) noexcept {
        winrt::Windows::System::DispatcherQueue dq{ nullptr };
        winrt::Windows::UI::Core::CoreDispatcher cd{ nullptr };
        {
            std::lock_guard<std::mutex> lock(m_lock);
            dq = m_queue;
            cd = m_coreDisp;
        }

        if (dq) {
            try {
                bool ok = dq.TryEnqueue([weak = get_weak(), hide]() {
                    try {
                        if (auto self = weak.get()) self->ApplyOnUiThread(hide, true);
                    } catch (...) {
                    }
                });
                if (!ok && m_state) m_state->lastHr = (int32_t)E_FAIL;
                return ok;
            } catch (winrt::hresult_error const& e) {
                if (m_state) m_state->lastHr = (int32_t)e.code();
            } catch (...) {
                if (m_state) m_state->lastHr = (int32_t)E_FAIL;
            }
        }

        if (cd) {
            try {
                cd.RunAsync(winrt::Windows::UI::Core::CoreDispatcherPriority::Normal,
                    [weak = get_weak(), hide]() {
                        try {
                            if (auto self = weak.get()) self->ApplyOnUiThread(hide, false);
                        } catch (...) {
                        }
                    });
                return true;
            } catch (winrt::hresult_error const& e) {
                if (m_state) m_state->lastHr = (int32_t)e.code();
            } catch (...) {
                if (m_state) m_state->lastHr = (int32_t)E_FAIL;
            }
        }
        return false;
    }

    void ApplyOnUiThread(bool hide, bool viaDispatcherQueue) noexcept {
        winrt::com_ptr<IXamlDiagnostics> diag;
        std::vector<InstanceHandle> handles;
        char diagNames[256];
        char fallbackNames[256];
        {
            std::lock_guard<std::mutex> lock(m_lock);
            diag = m_diag;
            handles = m_handles;
            CopyAsciiTruncated(diagNames, sizeof(diagNames), m_targetNames);
            CopyAsciiTruncated(fallbackNames, sizeof(fallbackNames), m_frameChildNames);
        }

        if (!diag) return;

        uint32_t count = (uint32_t)handles.size();
        if (m_state) {
            m_state->matchedCount = count;
        }

        if (count == 0) {
            if (m_state) {
                m_state->appliedActive = 0u;
                CopyAsciiTruncated((char*)m_state->matchedNames, sizeof(m_state->matchedNames), fallbackNames);
            }
            return;
        }

        int32_t lastHr = S_OK;
        for (InstanceHandle h : handles) {
            try {
                ::IInspectable* raw = nullptr;
                HRESULT hr = diag->GetIInspectableFromHandle(h, &raw);
                if (FAILED(hr) || !raw) {
                    if (FAILED(hr)) lastHr = (int32_t)hr;
                    continue;
                }
                winrt::com_ptr<::IInspectable> holder;
                holder.attach(raw);
                auto obj = holder.as<::IInspectable>();
                if (auto ui = obj.try_as<winrt::Windows::UI::Xaml::UIElement>()) {
                    if (hide) {
                        if (ui.Opacity() != 0.0) ui.Opacity(0.0);
                    } else {
                        try {
                            ui.ClearValue(winrt::Windows::UI::Xaml::UIElement::OpacityProperty());
                        } catch (...) {
                            ui.Opacity(1.0);
                        }
                    }
                }
            } catch (winrt::hresult_error const& e) {
                lastHr = (int32_t)e.code();
            } catch (...) {
                lastHr = (int32_t)E_FAIL;
            }
        }

        if (m_state) {
            char summary[256];
            CopyAsciiTruncated(summary, sizeof(summary), diagNames[0] ? diagNames : fallbackNames);
            AppendAsciiTag(summary, sizeof(summary), viaDispatcherQueue ? "dq=1" : "cd=1");
            CopyAsciiTruncated((char*)m_state->matchedNames, sizeof(m_state->matchedNames), summary);
            m_state->lastHr = lastHr;
            m_state->appliedActive = hide ? 1u : 0u;
        }
    }

    void OpenIpc() noexcept {
        if (!m_shm) {
            m_shm = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0,
                                       sizeof(TapSharedState), SHM_NAME);
            if (m_shm) {
                m_state = (TapSharedState*)MapViewOfFile(m_shm, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(TapSharedState));
                if (m_state && m_state->magic != TAP_MAGIC) {
                    memset(m_state, 0, sizeof(TapSharedState));
                    m_state->magic = TAP_MAGIC;
                    m_state->version = TAP_VERSION;
                }
                if (m_state) m_state->tapPid = GetCurrentProcessId();
            }
        }
        if (!m_wakeEvent) {
            m_wakeEvent = CreateEventW(nullptr, FALSE, FALSE, WAKE_NAME);
        }
    }

    void CloseIpc() noexcept {
        if (m_state) {
            m_state->tapReady = 0;
            m_state->appliedActive = 0;
            UnmapViewOfFile(m_state);
            m_state = nullptr;
        }
        if (m_shm) {
            CloseHandle(m_shm);
            m_shm = nullptr;
        }
        if (m_wakeEvent) {
            CloseHandle(m_wakeEvent);
            m_wakeEvent = nullptr;
        }
    }

    void Cleanup() noexcept {
        winrt::com_ptr<IVisualTreeService3> tree;
        {
            std::lock_guard<std::mutex> lock(m_lock);
            tree = m_tree;
        }
        if (tree) {
            try { tree->UnadviseVisualTreeChange(this); } catch (...) {}
        }

        if (m_stopEvent) SetEvent(m_stopEvent);
        if (m_wakeEvent) SetEvent(m_wakeEvent);
        if (m_worker) {
            WaitForSingleObject(m_worker, 2000);
            CloseHandle(m_worker);
            m_worker = nullptr;
        }
        if (m_stopEvent) {
            CloseHandle(m_stopEvent);
            m_stopEvent = nullptr;
        }

        try {
            std::lock_guard<std::mutex> lock(m_lock);
            m_handles.clear();
            m_frames.clear();
            m_queue = nullptr;
            m_coreDisp = nullptr;
            m_tree = nullptr;
            m_diag = nullptr;
            m_site = nullptr;
            m_dirty = false;
        } catch (...) {
        }

        CloseIpc();
    }

    void AddTargetLocked(InstanceHandle h, LPCWSTR name) {
        if (h == 0 || m_handles.size() >= MAX_TARGETS) return;
        for (InstanceHandle cur : m_handles) {
            if (cur == h) return;
        }
        m_handles.push_back(h);
        AppendWideNameAsAscii(m_targetNames, sizeof(m_targetNames), name);
    }

    bool RemoveTargetLocked(InstanceHandle h) noexcept {
        for (size_t i = 0; i < m_handles.size(); ++i) {
            if (m_handles[i] == h) {
                m_handles[i] = m_handles.back();
                m_handles.pop_back();
                return true;
            }
        }
        return false;
    }

    void AddFrameLocked(InstanceHandle h) {
        if (h == 0 || m_frames.size() >= MAX_FRAMES) return;
        for (InstanceHandle cur : m_frames) {
            if (cur == h) return;
        }
        m_frames.push_back(h);
    }

    bool IsTrackedFrameLocked(InstanceHandle h) const noexcept {
        if (h == 0) return false;
        for (InstanceHandle cur : m_frames) {
            if (cur == h) return true;
        }
        return false;
    }

    void RemoveFrameLocked(InstanceHandle h) noexcept {
        for (size_t i = 0; i < m_frames.size(); ++i) {
            if (m_frames[i] == h) {
                m_frames[i] = m_frames.back();
                m_frames.pop_back();
                return;
            }
        }
    }

    std::mutex m_lock;
    winrt::com_ptr<IUnknown> m_site;
    winrt::com_ptr<IXamlDiagnostics> m_diag;
    winrt::com_ptr<IVisualTreeService3> m_tree;
    winrt::Windows::System::DispatcherQueue m_queue{ nullptr };
    winrt::Windows::UI::Core::CoreDispatcher m_coreDisp{ nullptr };
    std::vector<InstanceHandle> m_handles;
    std::vector<InstanceHandle> m_frames;
    bool m_dirty = false;
    char m_targetNames[256];
    char m_frameChildNames[256];

    HANDLE m_shm = nullptr;
    TapSharedState* m_state = nullptr;
    HANDLE m_wakeEvent = nullptr;
    HANDLE m_stopEvent = nullptr;
    HANDLE m_worker = nullptr;
};

struct TapClassFactory : winrt::implements<TapClassFactory, IClassFactory> {
    HRESULT __stdcall CreateInstance(IUnknown* outer, REFIID riid, void** ppv) noexcept override {
        if (outer) return CLASS_E_NOAGGREGATION;
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        try {
            auto obj = winrt::make_self<TapSite>();
            return obj->QueryInterface(riid, ppv);
        } catch (...) {
            return E_OUTOFMEMORY;
        }
    }

    HRESULT __stdcall LockServer(BOOL) noexcept override {
        return S_OK;
    }
};

extern "C" HRESULT __stdcall DllGetClassObject(REFCLSID rclsid, REFIID riid, void** ppv) {
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (!IsEqualCLSID(rclsid, CLSID_PenguinTaskbarTap)) return CLASS_E_CLASSNOTAVAILABLE;
    try {
        auto factory = winrt::make_self<TapClassFactory>();
        return factory->QueryInterface(riid, ppv);
    } catch (...) {
        return E_OUTOFMEMORY;
    }
}

extern "C" HRESULT __stdcall DllCanUnloadNow(void) {
    return S_FALSE;
}

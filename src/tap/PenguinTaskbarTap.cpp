#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <unknwn.h>
#include <ocidl.h>
#include <oleauto.h>
#include <stdint.h>
#include <string.h>

// Must match TaskbarStyle.TapClsid in src/TaskbarStyle.cs:
// {9D84B2C1-5E7A-4F13-9B22-714E8AC35619}
static const CLSID CLSID_PenguinTaskbarTap = {
    0x9D84B2C1u, 0x5E7A, 0x4F13, { 0x9B, 0x22, 0x71, 0x4E, 0x8A, 0xC3, 0x56, 0x19 }
};

static const IID IID_IVisualTreeServiceCallback_Local = {
    0xAA7A8931u, 0x80E4, 0x4FEC, { 0x8F, 0x3B, 0x55, 0x3F, 0x87, 0xB4, 0x96, 0x6E }
};

static const IID IID_IVisualTreeServiceCallback2_Local = {
    0xBAD9EB88u, 0xAE77, 0x4397, { 0xB9, 0x48, 0x5F, 0xA2, 0xDB, 0x0A, 0x19, 0xEA }
};

static const IID IID_IVisualTreeService_Local = {
    0xA593B11Au, 0xD17F, 0x48BB, { 0x8F, 0x66, 0x83, 0x91, 0x07, 0x31, 0xC8, 0xA5 }
};

static const IID IID_IVisualTreeService2_Local = {
    0x130F5136u, 0xEC43, 0x4F61, { 0x89, 0xC7, 0x98, 0x01, 0xA3, 0x6D, 0x2E, 0x95 }
};

// ------------------------------------------------------------------ xamlOM ABI definitions

typedef unsigned long long InstanceHandle;

enum VisualMutationType {
    VisualMutationType_Add = 0,
    VisualMutationType_Remove = 1
};

enum VisualElementState {
    ErrorResolved = 0,
    ErrorResourceNotFound = 1,
    ErrorInvalidResource = 2
};

struct ParentChildRelation {
    InstanceHandle Parent;
    InstanceHandle Child;
    unsigned int ChildIndex;
};

struct SourceInfo {
    BSTR FileName;
    unsigned int LineNumber;
    unsigned int ColumnNumber;
    unsigned int CharPosition;
    BSTR Hash;
};

struct VisualElement {
    InstanceHandle Handle;
    SourceInfo SrcInfo;
    BSTR Type;
    BSTR Name;
    unsigned int NumChildren;
};

struct IVisualTreeServiceCallback : public IUnknown {
    virtual HRESULT STDMETHODCALLTYPE OnVisualTreeChange(
        ParentChildRelation relation,
        VisualElement element,
        VisualMutationType mutationType) = 0;
};

struct IVisualTreeServiceCallback2 : public IVisualTreeServiceCallback {
    virtual HRESULT STDMETHODCALLTYPE OnElementStateChanged(
        InstanceHandle element,
        VisualElementState elementState,
        LPCWSTR context) = 0;
};

struct IVisualTreeService : public IUnknown {
    virtual HRESULT STDMETHODCALLTYPE AdviseVisualTreeChange(IVisualTreeServiceCallback* pCallback) = 0;
    virtual HRESULT STDMETHODCALLTYPE UnadviseVisualTreeChange(IVisualTreeServiceCallback* pCallback) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetEnums(DWORD* pCount, void** ppEnums) = 0;
    virtual HRESULT STDMETHODCALLTYPE CreateInstance(BSTR typeName, BSTR value, InstanceHandle* pInstanceHandle) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPropertyValuesChain(
        InstanceHandle instanceHandle, DWORD* pSourceCount, void** ppPropertySources,
        DWORD* pPropertyCount, void** ppPropertyValues) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetProperty(InstanceHandle instanceHandle, InstanceHandle value, unsigned int propertyIndex) = 0;
    virtual HRESULT STDMETHODCALLTYPE ClearProperty(InstanceHandle instanceHandle, unsigned int propertyIndex) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetCollectionCount(InstanceHandle instanceHandle, unsigned int* pCollectionSize) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetCollectionElements(
        InstanceHandle instanceHandle, unsigned int startIndex, unsigned int* pElementCount, void** ppCollectionElements) = 0;
    virtual HRESULT STDMETHODCALLTYPE AddChild(InstanceHandle parent, InstanceHandle child, unsigned int index) = 0;
    virtual HRESULT STDMETHODCALLTYPE RemoveChild(InstanceHandle parent, unsigned int index) = 0;
    virtual HRESULT STDMETHODCALLTYPE ClearChildren(InstanceHandle instanceHandle) = 0;
};

struct IVisualTreeService2 : public IVisualTreeService {
    virtual HRESULT STDMETHODCALLTYPE GetPropertyIndex(InstanceHandle object, LPCWSTR propertyName, unsigned int* pPropertyIndex) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetProperty(InstanceHandle object, unsigned int propertyIndex, InstanceHandle* pValue) = 0;
    virtual HRESULT STDMETHODCALLTYPE ReplaceResource(InstanceHandle resourceDictionary, InstanceHandle key, InstanceHandle newValue) = 0;
    virtual HRESULT STDMETHODCALLTYPE RenderTargetBitmap(
        InstanceHandle handle, int options, unsigned int maxPixelWidth, unsigned int maxPixelHeight, void** ppBitmapData) = 0;
};

// ------------------------------------------------------------------ Shared IPC layout (512 bytes)

static const uint32_t TAP_MAGIC = 0x50575431u; // "PWT1"
static const uint32_t TAP_VERSION = 1u;

#pragma pack(push, 1)
struct TapSharedState {
    uint32_t magic;            // offset 0
    uint32_t version;          // offset 4
    volatile uint32_t hostPid; // offset 8
    volatile uint32_t desiredActive; // offset 12 (1=transparent, 0=restore)
    volatile uint32_t seq;     // offset 16
    volatile uint32_t tapPid;  // offset 20
    volatile uint32_t tapReady;// offset 24
    volatile uint32_t appliedActive; // offset 28
    volatile uint32_t matchedCount;  // offset 32
    volatile int32_t lastHr;   // offset 36
    char matchedNames[256];    // offset 40
    uint8_t reserved[216];     // offset 296..511
};
#pragma pack(pop)

// ------------------------------------------------------------------ Module & IPC globals

static volatile LONG g_dllRefs = 0;
static const wchar_t* SHM_NAME = L"Local\\PenguinWall2.TaskbarTap.State.v1";
static const wchar_t* WAKE_NAME = L"Local\\PenguinWall2.TaskbarTap.Wake.v1";

static bool WideEqualsAsciiNoCase(LPCWSTR ws, const char* ascii) {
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

static bool WideContainsAsciiNoCase(LPCWSTR ws, const char* sub) {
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

static bool IsTargetBackgroundName(LPCWSTR name) {
    return WideEqualsAsciiNoCase(name, "BackgroundFill")
        || WideEqualsAsciiNoCase(name, "BackgroundStroke")
        || WideEqualsAsciiNoCase(name, "TaskbarBackground");
}

static void AppendAsciiTag(char* buf, size_t cap, const char* tag) {
    if (!buf || cap == 0 || !tag || !*tag) return;
    size_t len = 0;
    while (len < cap && buf[len] != '\0') ++len;
    if (len + 2 >= cap) return;
    // Avoid duplicates when tag already exists in comma-separated list
    const char* p = buf;
    size_t tagLen = strlen(tag);
    while (*p) {
        if (strncmp(p, tag, tagLen) == 0 && (p[tagLen] == '\0' || p[tagLen] == ',')) return;
        const char* comma = strchr(p, ',');
        if (!comma) break;
        p = comma + 1;
    }
    if (len > 0) buf[len++] = ',';
    for (size_t i = 0; i < tagLen && len + 1 < cap; ++i) buf[len++] = tag[i];
    buf[len] = '\0';
}

static void AppendWideNameAsAscii(char* buf, size_t cap, LPCWSTR ws) {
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

// ------------------------------------------------------------------ Taskbar TAP COM object

class TaskbarTap : public IObjectWithSite, public IVisualTreeServiceCallback2 {
public:
    TaskbarTap()
        : _refCount(1),
          _site(NULL),
          _tree2(NULL),
          _shm(NULL),
          _state(NULL),
          _wakeEvent(NULL),
          _stopEvent(NULL),
          _worker(NULL),
          _zeroHandle(0),
          _oneHandle(0),
          _zeroReady(false),
          _oneReady(false),
          _lastAppliedState(-1),
          _lastAppliedCount(0),
          _handleCount(0),
          _taskbarFrameCount(0) {
        InitializeCriticalSection(&_lock);
        memset(_handles, 0, sizeof(_handles));
        memset(_taskbarFrames, 0, sizeof(_taskbarFrames));
        memset(_diagNames, 0, sizeof(_diagNames));
        InterlockedIncrement(&g_dllRefs);
    }

    ~TaskbarTap() {
        Cleanup();
        DeleteCriticalSection(&_lock);
        InterlockedDecrement(&g_dllRefs);
    }

    // IUnknown
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = NULL;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_IObjectWithSite)) {
            *ppv = static_cast<IObjectWithSite*>(this);
        } else if (IsEqualIID(riid, IID_IVisualTreeServiceCallback_Local)) {
            *ppv = static_cast<IVisualTreeServiceCallback*>(this);
        } else if (IsEqualIID(riid, IID_IVisualTreeServiceCallback2_Local)) {
            *ppv = static_cast<IVisualTreeServiceCallback2*>(this);
        } else {
            return E_NOINTERFACE;
        }
        AddRef();
        return S_OK;
    }

    ULONG STDMETHODCALLTYPE AddRef() override {
        return (ULONG)InterlockedIncrement(&_refCount);
    }

    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = InterlockedDecrement(&_refCount);
        if (r == 0) delete this;
        return (ULONG)r;
    }

    // IObjectWithSite
    HRESULT STDMETHODCALLTYPE SetSite(IUnknown* pUnkSite) override {
        Cleanup();

        if (!pUnkSite) {
            return S_OK;
        }

        _site = pUnkSite;
        _site->AddRef();

        HRESULT hr = pUnkSite->QueryInterface(IID_IVisualTreeService2_Local, (void**)&_tree2);
        if (FAILED(hr) || !_tree2) {
            Cleanup();
            return FAILED(hr) ? hr : E_NOINTERFACE;
        }

        OpenIpc();

        if (!_stopEvent) _stopEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
        if (!_worker) _worker = CreateThread(NULL, 0, WorkerProc, this, 0, NULL);

        hr = _tree2->AdviseVisualTreeChange(static_cast<IVisualTreeServiceCallback*>(this));
        if (_state) {
            _state->tapPid = GetCurrentProcessId();
            _state->lastHr = (int32_t)hr;
            _state->tapReady = SUCCEEDED(hr) ? 1u : 0u;
        }
        if (_wakeEvent) SetEvent(_wakeEvent);
        return hr;
    }

    HRESULT STDMETHODCALLTYPE GetSite(REFIID riid, void** ppvSite) override {
        if (!ppvSite) return E_POINTER;
        *ppvSite = NULL;
        if (!_site) return E_FAIL;
        return _site->QueryInterface(riid, ppvSite);
    }

    // IVisualTreeServiceCallback
    HRESULT STDMETHODCALLTYPE OnVisualTreeChange(
        ParentChildRelation relation,
        VisualElement element,
        VisualMutationType mutationType) override {
        if (mutationType == VisualMutationType_Add) {
            if (WideContainsAsciiNoCase(element.Type, "TaskbarFrame")
                || WideContainsAsciiNoCase(element.Name, "TaskbarFrame")) {
                AddFrame(element.Handle);
            }

            if (IsTargetBackgroundName(element.Name)) {
                AddTarget(element.Handle, element.Name);
                if (_wakeEvent) SetEvent(_wakeEvent);
            } else if (IsTrackedFrame(relation.Parent) && element.Name && element.Name[0]) {
                EnterCriticalSection(&_lock);
                AppendWideNameAsAscii(_diagNames, sizeof(_diagNames), element.Name);
                if (_state && _handleCount == 0) {
                    lstrcpynA((char*)_state->matchedNames, _diagNames, sizeof(_state->matchedNames));
                }
                LeaveCriticalSection(&_lock);
            }
        } else if (mutationType == VisualMutationType_Remove) {
            RemoveTarget(element.Handle);
            RemoveFrame(element.Handle);
        }
        return S_OK;
    }

    // IVisualTreeServiceCallback2
    HRESULT STDMETHODCALLTYPE OnElementStateChanged(
        InstanceHandle,
        VisualElementState,
        LPCWSTR) override {
        return S_OK;
    }

private:
    enum { MAX_TARGETS = 64, MAX_FRAMES = 32 };

    static DWORD WINAPI WorkerProc(LPVOID param) {
        TaskbarTap* self = reinterpret_cast<TaskbarTap*>(param);
        HRESULT comHr = CoInitializeEx(NULL, COINIT_MULTITHREADED);
        self->WorkerLoop();
        if (SUCCEEDED(comHr)) CoUninitialize();
        return 0;
    }

    void WorkerLoop() {
        HANDLE hHost = NULL;
        uint32_t trackedHostPid = 0;

        for (;;) {
            if (_stopEvent && WaitForSingleObject(_stopEvent, 0) == WAIT_OBJECT_0) break;

            OpenIpc();

            uint32_t wantActive = 0;
            uint32_t hostPid = 0;
            if (_state && _state->magic == TAP_MAGIC && _state->version == TAP_VERSION) {
                hostPid = _state->hostPid;
                wantActive = _state->desiredActive;
            }

            if (hostPid != trackedHostPid) {
                if (hHost) {
                    CloseHandle(hHost);
                    hHost = NULL;
                }
                trackedHostPid = hostPid;
                if (trackedHostPid != 0) {
                    hHost = OpenProcess(SYNCHRONIZE, FALSE, trackedHostPid);
                }
            }

            if (hHost && WaitForSingleObject(hHost, 0) == WAIT_OBJECT_0) {
                // Host process exited/crashed: fail-safe restore taskbar background.
                CloseHandle(hHost);
                hHost = NULL;
                trackedHostPid = 0;
                wantActive = 0;
                if (_state) {
                    _state->hostPid = 0;
                    _state->desiredActive = 0;
                }
            }

            ApplyDesired(wantActive != 0);

            HANDLE waits[3];
            DWORD count = 0;
            if (_stopEvent) waits[count++] = _stopEvent;
            if (_wakeEvent) waits[count++] = _wakeEvent;
            if (hHost) waits[count++] = hHost;
            if (count == 0) {
                Sleep(250);
            } else {
                DWORD w = WaitForMultipleObjects(count, waits, FALSE, 1500);
                if (_stopEvent && w == WAIT_OBJECT_0) break;
            }
        }

        ApplyDesired(false);
        if (hHost) CloseHandle(hHost);
    }

    void ApplyDesired(bool hide) {
        if (!_tree2) return;

        InstanceHandle snapshot[MAX_TARGETS];
        uint32_t count = 0;
        EnterCriticalSection(&_lock);
        count = _handleCount;
        if (count > MAX_TARGETS) count = MAX_TARGETS;
        for (uint32_t i = 0; i < count; ++i) snapshot[i] = _handles[i];
        LeaveCriticalSection(&_lock);

        if (_state) {
            _state->matchedCount = count;
            if (count > 0) {
                lstrcpynA((char*)_state->matchedNames, _diagNames, sizeof(_state->matchedNames));
            }
        }
        if (count == 0) {
            if (_state) _state->appliedActive = 0u;
            return;
        }
        int wantState = hide ? 1 : 0;
        if (!hide && _lastAppliedState == 0 && _lastAppliedCount == count) {
            return;
        }

        if (hide && !_zeroReady) {
            BSTR t = SysAllocString(L"Windows.Foundation.Double");
            BSTR v = SysAllocString(L"0");
            if (t && v) {
                HRESULT hr = _tree2->CreateInstance(t, v, &_zeroHandle);
                if (SUCCEEDED(hr) && _zeroHandle != 0) _zeroReady = true;
                else if (_state) _state->lastHr = (int32_t)hr;
            }
            if (t) SysFreeString(t);
            if (v) SysFreeString(v);
        }

        int32_t lastHr = S_OK;
        for (uint32_t i = 0; i < count; ++i) {
            InstanceHandle h = snapshot[i];
            unsigned int propIdx = 0;
            HRESULT hr = _tree2->GetPropertyIndex(h, L"Opacity", &propIdx);
            if (FAILED(hr)) {
                lastHr = (int32_t)hr;
                continue;
            }
            if (hide) {
                if (_zeroReady) {
                    hr = _tree2->SetProperty(h, _zeroHandle, propIdx);
                    if (FAILED(hr)) lastHr = (int32_t)hr;
                }
            } else {
                hr = _tree2->ClearProperty(h, propIdx);
                if (FAILED(hr)) {
                    if (!_oneReady) {
                        BSTR t = SysAllocString(L"Windows.Foundation.Double");
                        BSTR v = SysAllocString(L"1");
                        if (t && v) {
                            if (SUCCEEDED(_tree2->CreateInstance(t, v, &_oneHandle)) && _oneHandle != 0) {
                                _oneReady = true;
                            }
                        }
                        if (t) SysFreeString(t);
                        if (v) SysFreeString(v);
                    }
                    if (_oneReady) hr = _tree2->SetProperty(h, _oneHandle, propIdx);
                    if (FAILED(hr)) lastHr = (int32_t)hr;
                }
            }
        }

        if (_state) {
            _state->lastHr = lastHr;
            _state->appliedActive = hide ? 1u : 0u;
        }
        _lastAppliedState = wantState;
        _lastAppliedCount = count;
    }

    void OpenIpc() {
        if (!_shm) {
            _shm = CreateFileMappingW(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0,
                                      sizeof(TapSharedState), SHM_NAME);
            if (_shm) {
                _state = (TapSharedState*)MapViewOfFile(_shm, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(TapSharedState));
                if (_state && _state->magic != TAP_MAGIC) {
                    memset(_state, 0, sizeof(TapSharedState));
                    _state->magic = TAP_MAGIC;
                    _state->version = TAP_VERSION;
                }
                if (_state) _state->tapPid = GetCurrentProcessId();
            }
        }
        if (!_wakeEvent) {
            _wakeEvent = CreateEventW(NULL, FALSE, FALSE, WAKE_NAME);
        }
    }

    void CloseIpc() {
        if (_state) {
            _state->tapReady = 0;
            _state->appliedActive = 0;
            UnmapViewOfFile(_state);
            _state = NULL;
        }
        if (_shm) {
            CloseHandle(_shm);
            _shm = NULL;
        }
        if (_wakeEvent) {
            CloseHandle(_wakeEvent);
            _wakeEvent = NULL;
        }
    }

    void Cleanup() {
        if (_tree2) {
            _tree2->UnadviseVisualTreeChange(static_cast<IVisualTreeServiceCallback*>(this));
        }
        if (_stopEvent) SetEvent(_stopEvent);
        if (_wakeEvent) SetEvent(_wakeEvent);
        if (_worker) {
            WaitForSingleObject(_worker, 2000);
            CloseHandle(_worker);
            _worker = NULL;
        }
        if (_stopEvent) {
            CloseHandle(_stopEvent);
            _stopEvent = NULL;
        }
        if (_tree2) {
            _tree2->Release();
            _tree2 = NULL;
        }
        if (_site) {
            _site->Release();
            _site = NULL;
        }
        CloseIpc();
        EnterCriticalSection(&_lock);
        _handleCount = 0;
        _taskbarFrameCount = 0;
        LeaveCriticalSection(&_lock);
        _zeroReady = false;
        _oneReady = false;
        _lastAppliedState = -1;
        _lastAppliedCount = 0;
        _zeroHandle = 0;
        _oneHandle = 0;
    }

    void AddTarget(InstanceHandle h, LPCWSTR name) {
        if (h == 0) return;
        EnterCriticalSection(&_lock);
        bool exists = false;
        for (uint32_t i = 0; i < _handleCount; ++i) {
            if (_handles[i] == h) { exists = true; break; }
        }
        if (!exists && _handleCount < MAX_TARGETS) {
            _handles[_handleCount++] = h;
            AppendWideNameAsAscii(_diagNames, sizeof(_diagNames), name);
        }
        LeaveCriticalSection(&_lock);
    }

    void RemoveTarget(InstanceHandle h) {
        EnterCriticalSection(&_lock);
        for (uint32_t i = 0; i < _handleCount; ++i) {
            if (_handles[i] == h) {
                _handles[i] = _handles[--_handleCount];
                break;
            }
        }
        LeaveCriticalSection(&_lock);
    }

    void AddFrame(InstanceHandle h) {
        if (h == 0) return;
        EnterCriticalSection(&_lock);
        bool exists = false;
        for (uint32_t i = 0; i < _taskbarFrameCount; ++i) {
            if (_taskbarFrames[i] == h) { exists = true; break; }
        }
        if (!exists && _taskbarFrameCount < MAX_FRAMES) {
            _taskbarFrames[_taskbarFrameCount++] = h;
        }
        LeaveCriticalSection(&_lock);
    }

    bool IsTrackedFrame(InstanceHandle h) {
        if (h == 0) return false;
        bool found = false;
        EnterCriticalSection(&_lock);
        for (uint32_t i = 0; i < _taskbarFrameCount; ++i) {
            if (_taskbarFrames[i] == h) { found = true; break; }
        }
        LeaveCriticalSection(&_lock);
        return found;
    }

    void RemoveFrame(InstanceHandle h) {
        EnterCriticalSection(&_lock);
        for (uint32_t i = 0; i < _taskbarFrameCount; ++i) {
            if (_taskbarFrames[i] == h) {
                _taskbarFrames[i] = _taskbarFrames[--_taskbarFrameCount];
                break;
            }
        }
        LeaveCriticalSection(&_lock);
    }

    volatile LONG _refCount;
    IUnknown* _site;
    IVisualTreeService2* _tree2;
    HANDLE _shm;
    TapSharedState* _state;
    HANDLE _wakeEvent;
    HANDLE _stopEvent;
    HANDLE _worker;
    CRITICAL_SECTION _lock;
    InstanceHandle _zeroHandle;
    InstanceHandle _oneHandle;
    bool _zeroReady;
    bool _oneReady;
    int _lastAppliedState;
    uint32_t _lastAppliedCount;
    InstanceHandle _handles[MAX_TARGETS];
    uint32_t _handleCount;
    InstanceHandle _taskbarFrames[MAX_FRAMES];
    uint32_t _taskbarFrameCount;
    char _diagNames[256];
};

// ------------------------------------------------------------------ Class factory & COM exports

class TapClassFactory : public IClassFactory {
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = NULL;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_IClassFactory)) {
            *ppv = static_cast<IClassFactory*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }

    ULONG STDMETHODCALLTYPE AddRef() override { return 2; }
    ULONG STDMETHODCALLTYPE Release() override { return 1; }

    HRESULT STDMETHODCALLTYPE CreateInstance(IUnknown* pUnkOuter, REFIID riid, void** ppv) override {
        if (pUnkOuter) return CLASS_E_NOAGGREGATION;
        if (!ppv) return E_POINTER;
        *ppv = NULL;
        TaskbarTap* tap = new TaskbarTap();
        if (!tap) return E_OUTOFMEMORY;
        HRESULT hr = tap->QueryInterface(riid, ppv);
        tap->Release();
        return hr;
    }

    HRESULT STDMETHODCALLTYPE LockServer(BOOL fLock) override {
        if (fLock) InterlockedIncrement(&g_dllRefs);
        else InterlockedDecrement(&g_dllRefs);
        return S_OK;
    }
};

static TapClassFactory g_factory;

extern "C" HRESULT STDAPICALLTYPE DllGetClassObject(REFCLSID rclsid, REFIID riid, void** ppv) {
    if (!ppv) return E_POINTER;
    *ppv = NULL;
    if (!IsEqualCLSID(rclsid, CLSID_PenguinTaskbarTap)) return CLASS_E_CLASSNOTAVAILABLE;
    return g_factory.QueryInterface(riid, ppv);
}

extern "C" HRESULT STDAPICALLTYPE DllCanUnloadNow(void) {
    return g_dllRefs == 0 ? S_OK : S_FALSE;
}

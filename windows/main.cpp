// PlaneToPart CAD for Windows. One STA owns the top-level window and WebView.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shellapi.h>
#include <wrl/client.h>
#include <WebView2.h>
#include <algorithm>
#include "policy.h"
#include "menu_policy.h"
namespace {
using namespace app;
using Microsoft::WRL::ComPtr;
constexpr wchar_t ClassName[] = L"PlaneToPart.Local.CAD.Desktop";
constexpr wchar_t Title[] = L"PlaneToPart CAD (Local)";
constexpr wchar_t WebViewPage[] = L"https://developer.microsoft.com/microsoft-edge/webview2/#download";
enum : UINT { SaveAs = WM_APP + 12, ShowCredits, SaveError, FatalError, MenuUnavailable };
enum Fault { Runtime, Files, Profile, Load, Renderer, Unsupported, TooLong };
HWND window;
wstring editorFolder;
ComPtr<ICoreWebView2Environment> environment;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2_22> web;
ComPtr<ICoreWebView2DownloadStartingEventArgs> pending;
ComPtr<ICoreWebView2Deferral> decision;
ComPtr<ICoreWebView2DownloadOperation> active;
EventRegistrationToken progressToken{};
bool showingDialog = false;
bool closing = false;

struct Text {
    LPWSTR ptr = nullptr;
    ~Text() { CoTaskMemFree(ptr); }
    wstring_view read() const { return ptr ? ptr : L""; }
};

// The SDK supplies interface IDs directly. This small adapter handles COM
// ownership for stateless handlers without relying on MSVC-only WRL helpers.
template<class Interface, const IID* id, class Method = decltype(&Interface::Invoke)> struct Handler;
template<class T, const IID* id, class... Args>
struct Handler<T,id,HRESULT (STDMETHODCALLTYPE T::*)(Args...)> final : T {
    using Callback = HRESULT(*)(Args...);
    Callback callback;
    LONG refs = 1;
    explicit Handler(Callback fn) : callback(fn) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID requested, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (!IsEqualIID(requested,IID_IUnknown) && !IsEqualIID(requested,*id)) return E_NOINTERFACE;
        *out = static_cast<T*>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&refs); }
    ULONG STDMETHODCALLTYPE Release() override {
        auto count = InterlockedDecrement(&refs);
        if (!count) delete this;
        return count;
    }
    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override { return callback(args...); }
};
template<class T, const IID* id>
ComPtr<T> handler(typename Handler<T,id>::Callback fn) {
    ComPtr<T> result;
    result.Attach(new Handler<T,id>(fn));
    return result;
}
#define HANDLE_EVENT(type, fn) handler<type, &IID_##type>(fn).Get()
#define CHECK(call) do { const HRESULT status_ = (call); if (FAILED(status_)) return status_; } while(false)

// Never open a nested message loop inside a WebView2 callback.
HRESULT fail(Fault why, HRESULT error = E_FAIL) {
    if (!closing && window) PostMessageW(window, FatalError, why, error);
    return S_OK;
}
void showFailure(HWND owner, WPARAM why, HRESULT error) {
    if (closing) return;
    closing = true;
    const wchar_t* help = L"PlaneToPart could not open its editor. Extract the full ZIP into a local folder and reopen PlaneToPart.exe.";
    if (why == Profile) help = L"PlaneToPart needs a writable folder under your Windows profile. Check that Local AppData is available and there is enough free space.";
    if (why == Files) help = L"The editor or its WebView2 loader is missing. Choose Extract All on the ZIP, then open PlaneToPart.exe in the extracted folder.";
    if (why == TooLong) help = L"The folder path is too long. Extract the ZIP to a shorter path and reopen PlaneToPart.exe.";
    if (why == Renderer) help = L"The editor stopped unexpectedly. Reopen PlaneToPart to check your designs. If this happens again, update WebView2 and your graphics driver.";
    if (why == Runtime || why == Unsupported) {
        wstring message = why == Unsupported ? L"PlaneToPart needs a newer version of Microsoft Edge WebView2." :
            L"PlaneToPart could not start Microsoft Edge WebView2. Check that the Evergreen Runtime is installed and your Windows profile is writable.";
        wchar_t code[40]{};
        swprintf_s(code, L"\n\nError 0x%08X", static_cast<unsigned>(error));
        message += code;
        message += L"\n\nOpen Microsoft’s WebView2 download page in your browser?";
        if (MessageBoxW(owner,message.c_str(),Title,MB_ICONWARNING|MB_YESNO|MB_DEFBUTTON2) == IDYES)
            ShellExecuteW(owner,L"open",WebViewPage,nullptr,nullptr,SW_SHOWNORMAL);
    } else MessageBoxW(owner,help,Title,MB_ICONWARNING|MB_OK);
    DestroyWindow(owner);
}

// Create an optional link in this user's Start menu only. Writing a unique
// staging file and moving without replacement preserves any existing link.
HRESULT createShortcut() {
    Text programs;
    CHECK(SHGetKnownFolderPath(FOLDERID_Programs, KF_FLAG_CREATE, nullptr, &programs.ptr));
    const auto folder = wstring(programs.read()) + L"\\";
    const auto destination = folder + L"PlaneToPart CAD (Local).lnk";
    wchar_t path[MAX_PATH]{};
    auto length = GetModuleFileNameW(nullptr, path, MAX_PATH);
    if (!length || length >= MAX_PATH) return E_FAIL;
    ComPtr<IShellLinkW> link;
    CHECK(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW,
                          reinterpret_cast<void**>(link.GetAddressOf())));
    CHECK(link->SetPath(path));
    CHECK(link->SetWorkingDirectory(wstring(path).substr(0, wstring_view(path).rfind(L'\\')).c_str()));
    CHECK(link->SetDescription(L"Build and practice in PlaneToPart CAD"));
    ComPtr<IPersistFile> file;
    CHECK(link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(file.GetAddressOf())));
    GUID unique{};
    wchar_t tempName[40]{};
    CHECK(CoCreateGuid(&unique));
    if (!StringFromGUID2(unique, tempName, 40)) return E_FAIL;
    const auto temp = folder + tempName + L".lnk";
    CHECK(file->Save(temp.c_str(), TRUE));
    if (!MoveFileW(temp.c_str(), destination.c_str())) {
        auto error = GetLastError();
        DeleteFileW(temp.c_str());
        return HRESULT_FROM_WIN32(error);
    }
    SHChangeNotify(SHCNE_CREATE, SHCNF_PATHW, destination.c_str(), nullptr);
    return S_OK;
}

void offerShortcut() {
    if (MessageBoxW(window,
        L"Create a shortcut to this copy of PlaneToPart in your Start menu?\n\n"
        L"Keep the extracted folder in its current location so the shortcut continues to work.",
        Title, MB_ICONQUESTION | MB_YESNO | MB_DEFBUTTON2) != IDYES) return;
    auto hr = createShortcut();
    if (hr == HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS) || hr == HRESULT_FROM_WIN32(ERROR_FILE_EXISTS))
        MessageBoxW(window, L"The Start menu already has a shortcut with this name. It was left unchanged.",
                    Title, MB_OK | MB_ICONINFORMATION);
    else if (FAILED(hr))
        MessageBoxW(window, L"Windows could not create the shortcut. You can still open PlaneToPart.exe directly.",
                    Title, MB_OK | MB_ICONWARNING);
    else MessageBoxW(window, L"Search Start for PlaneToPart CAD (Local).", Title, MB_OK | MB_ICONINFORMATION);
}

// Use one-way UI events. No host objects, filesystem commands or script
// bridge are available to the page. The editor cancels recognized events.
HRESULT menuResult(HRESULT status, LPCWSTR result) {
    if (!closing && window && (FAILED(status) || !result || wstring_view(result) != L"true"))
        PostMessageW(window, MenuUnavailable, 0, 0);
    return S_OK;
}
void menuCommand(UINT id) {
    if (closing || showingDialog) return;
    switch (id) {
    case MENU_EXIT: PostMessageW(window, WM_CLOSE, 0, 0); return;
    case MENU_CREDITS: PostMessageW(window, ShowCredits, 0, 0); return;
    case MENU_ABOUT:
        MessageBoxW(window, L"PlaneToPart CAD for Windows\nLocal build\n\n"
                    L"Designs and progress save locally. "
                    L"Use Export to save a separate .planetopart copy.", Title, MB_OK | MB_ICONINFORMATION);
        return;
    case MENU_SHORTCUT: offerShortcut(); return;
    }
    auto action = menuAction(id);
    if (action.empty()) return;
    Text source;
    const auto script = L"!window.dispatchEvent(new CustomEvent('planetopart-menu',"
                        L"{cancelable:true,detail:'" + wstring(action) + L"'}))";
    if (!web || FAILED(web->get_Source(&source.ptr)) || source.read() != Page ||
        FAILED(web->ExecuteScript(script.c_str(),
             HANDLE_EVENT(ICoreWebView2ExecuteScriptCompletedHandler,menuResult))))
        PostMessageW(window, MenuUnavailable, 0, 0);
}

void resize() {
    if (!controller || !window) return;
    RECT rect{};
    GetClientRect(window, &rect);
    if (rect.right && rect.bottom) controller->put_Bounds(rect);
    controller->put_IsVisible(!IsIconic(window));
}

HRESULT onDownloadChanged(ICoreWebView2DownloadOperation* op, IUnknown*) {
    COREWEBVIEW2_DOWNLOAD_STATE state;
    if (active.Get() != op || FAILED(op->get_State(&state)) || state == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS)
        return S_OK;
    op->remove_StateChanged(progressToken);
    active.Reset();
    if (state == COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED)
        PostMessageW(window, SaveError, 0, 0);
    return S_OK;
}

HRESULT chooseFile() {
    Text target;
    CHECK(pending->get_ResultFilePath(&target.ptr));
    auto name = safeName(target.read());
    if (name.empty()) return E_INVALIDARG;
    auto ext = extension(name);
    wstring filter = L"*." + ext;
    COMDLG_FILTERSPEC format[] = {{filter.c_str(), filter.c_str()}};
    ComPtr<IFileSaveDialog> dialog;
    CHECK(CoCreateInstance(CLSID_FileSaveDialog, nullptr, CLSCTX_INPROC_SERVER,
            IID_IFileSaveDialog, reinterpret_cast<void**>(dialog.GetAddressOf())));
    CHECK(dialog->SetOptions(FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_STRICTFILETYPES |
                             FOS_NOCHANGEDIR | FOS_OVERWRITEPROMPT | FOS_NOREADONLYRETURN));
    CHECK(dialog->SetTitle(L"Save from PlaneToPart"));
    CHECK(dialog->SetFileTypes(1, format));
    CHECK(dialog->SetDefaultExtension(ext.c_str()));
    CHECK(dialog->SetFileName(name.c_str()));
    CHECK(dialog->Show(window));
    ComPtr<IShellItem> chosen;
    CHECK(dialog->GetResult(&chosen));
    Text path;
    CHECK(chosen->GetDisplayName(SIGDN_FILESYSPATH, &path.ptr));
    if (extension(path.read()) != ext) return E_INVALIDARG;
    CHECK(pending->put_ResultFilePath(path.ptr));
    ComPtr<ICoreWebView2DownloadOperation> op;
    CHECK(pending->get_DownloadOperation(&op));
    CHECK(op->add_StateChanged(HANDLE_EVENT(ICoreWebView2StateChangedEventHandler,onDownloadChanged), &progressToken));
    active = op;
    return S_OK;
}

void completeDownload(bool cancel) {
    if (!pending || showingDialog) return;
    showingDialog = true;
    constexpr HRESULT cancelled = HRESULT_FROM_WIN32(ERROR_CANCELLED);
    HRESULT result = cancel ? cancelled : chooseFile();
    if (FAILED(result)) pending->put_Cancel(TRUE);
    pending.Reset();
    auto deferral = std::move(decision);
    if (FAILED(deferral->Complete())) {
        active.Reset();
        result = E_FAIL;
    }
    showingDialog = false;
    if (FAILED(result) && result != cancelled) PostMessageW(window, SaveError, 0, 0);
}

HRESULT download(ICoreWebView2* view, ICoreWebView2DownloadStartingEventArgs* args) {
    Text source, uri, path;
    ComPtr<ICoreWebView2DownloadOperation> op;
    if (closing || pending || active ||
        FAILED(args->get_DownloadOperation(&op)) || !op ||
        FAILED(view->get_Source(&source.ptr)) || FAILED(op->get_Uri(&uri.ptr)) ||
        !isExport(source.read(),uri.read()) || FAILED(args->get_ResultFilePath(&path.ptr)) ||
        extension(path.read()).empty() || FAILED(args->put_Handled(TRUE)) ||
        FAILED(args->GetDeferral(&decision))) {
        if (!closing) PostMessageW(window, SaveError, 0, 0);
        return args->put_Cancel(TRUE);
    }
    pending = args;
    if (!PostMessageW(window, SaveAs, 0, 0)) completeDownload(true);
    return S_OK;
}

HRESULT navigate(ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
    Text uri;
    if (FAILED(args->get_Uri(&uri.ptr))) return args->put_Cancel(TRUE);
    if (uri.read() != Page) return args->put_Cancel(TRUE);
    return S_OK;
}
HRESULT noFrame(ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
    return args->put_Cancel(TRUE);
}
HRESULT noLaunch(ICoreWebView2*, ICoreWebView2LaunchingExternalUriSchemeEventArgs* args) {
    return args->put_Cancel(TRUE);
}
HRESULT noPopup(ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) {
    CHECK(args->put_Handled(TRUE));
    Text uri;
    BOOL user = FALSE;
    if (SUCCEEDED(args->get_IsUserInitiated(&user)) && user &&
        SUCCEEDED(args->get_Uri(&uri.ptr))) {
        if (uri.read() == Credits) PostMessageW(window, ShowCredits, 0, 0);
    }
    return S_OK;
}
HRESULT permission(ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) {
    COREWEBVIEW2_PERMISSION_KIND kind{};
    Text uri;
    // Even subsequent exports require a new, explicit path selection.
    const bool exports = SUCCEEDED(args->get_PermissionKind(&kind)) &&
        kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS &&
        SUCCEEDED(args->get_Uri(&uri.ptr)) && uri.read() == Page;
    return args->put_State(exports ? COREWEBVIEW2_PERMISSION_STATE_ALLOW : COREWEBVIEW2_PERMISSION_STATE_DENY);
}
HRESULT filterNetwork(ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
    ComPtr<ICoreWebView2WebResourceRequest> request;
    Text uri, method, source;
    web->get_Source(&source.ptr);
    if (SUCCEEDED(args->get_Request(&request)) && request &&
        SUCCEEDED(request->get_Uri(&uri.ptr)) && SUCCEEDED(request->get_Method(&method.ptr)) &&
        allowRequest(source.read(),uri.read(),method.read())) return S_OK;
    ComPtr<ICoreWebView2WebResourceResponse> blocked;
    CHECK(environment->CreateWebResourceResponse(nullptr,403,L"Offline",L"Cache-Control: no-store",&blocked));
    return args->put_Response(blocked.Get());
}
HRESULT navigationDone(ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) {
    BOOL ok = FALSE;
    COREWEBVIEW2_WEB_ERROR_STATUS error{};
    args->get_WebErrorStatus(&error);
    if ((FAILED(args->get_IsSuccess(&ok)) || !ok) && error != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED)
        return fail(Load);
    return S_OK;
}
HRESULT processFailed(ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs* args) {
    COREWEBVIEW2_PROCESS_FAILED_KIND kind;
    if (SUCCEEDED(args->get_ProcessFailedKind(&kind)) &&
        (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED ||
         kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED)) return fail(Renderer);
    return S_OK;
}
HRESULT titleChanged(ICoreWebView2* view, IUnknown*) {
    Text title;
    if (SUCCEEDED(view->get_DocumentTitle(&title.ptr)) && !title.read().empty())
        SetWindowTextW(window,title.ptr);
    return S_OK;
}

HRESULT configure() {
    ComPtr<ICoreWebView2> view;
    CHECK(controller->get_CoreWebView2(&view));
    CHECK(view->QueryInterface(IID_ICoreWebView2_22,reinterpret_cast<void**>(web.GetAddressOf())));
    ComPtr<ICoreWebView2Settings> base;
    ComPtr<ICoreWebView2Settings6> settings;
    CHECK(web->get_Settings(&base));
    CHECK(base->QueryInterface(IID_ICoreWebView2Settings6,reinterpret_cast<void**>(settings.GetAddressOf())));
    CHECK(settings->put_AreHostObjectsAllowed(FALSE));
    CHECK(settings->put_IsWebMessageEnabled(FALSE));
    CHECK(settings->put_AreDevToolsEnabled(FALSE));
    CHECK(settings->put_AreDefaultContextMenusEnabled(FALSE));
    CHECK(settings->put_IsStatusBarEnabled(FALSE));
    CHECK(settings->put_IsZoomControlEnabled(FALSE));
    CHECK(settings->put_IsPinchZoomEnabled(FALSE));
    CHECK(settings->put_IsSwipeNavigationEnabled(FALSE));
    CHECK(settings->put_IsPasswordAutosaveEnabled(FALSE));
    CHECK(settings->put_IsGeneralAutofillEnabled(FALSE));
    CHECK(settings->put_AreBrowserAcceleratorKeysEnabled(FALSE));
    ComPtr<ICoreWebView2Controller4> drop;
    CHECK(controller->QueryInterface(IID_ICoreWebView2Controller4,reinterpret_cast<void**>(drop.GetAddressOf())));
    CHECK(drop->put_AllowExternalDrop(TRUE));
    CHECK(web->SetVirtualHostNameToFolderMapping(Host,editorFolder.c_str(),COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY));
    // All registrations share the controller lifetime and go away on Close().
    EventRegistrationToken token{};
    CHECK(web->add_NavigationStarting(HANDLE_EVENT(ICoreWebView2NavigationStartingEventHandler,navigate), &token));
    CHECK(web->add_FrameNavigationStarting(HANDLE_EVENT(ICoreWebView2NavigationStartingEventHandler,noFrame), &token));
    CHECK(web->add_LaunchingExternalUriScheme(HANDLE_EVENT(ICoreWebView2LaunchingExternalUriSchemeEventHandler,noLaunch), &token));
    CHECK(web->add_PermissionRequested(HANDLE_EVENT(ICoreWebView2PermissionRequestedEventHandler,permission), &token));
    CHECK(web->add_NewWindowRequested(HANDLE_EVENT(ICoreWebView2NewWindowRequestedEventHandler,noPopup), &token));
    CHECK(web->add_DownloadStarting(HANDLE_EVENT(ICoreWebView2DownloadStartingEventHandler,download), &token));
    CHECK(web->add_ProcessFailed(HANDLE_EVENT(ICoreWebView2ProcessFailedEventHandler,processFailed), &token));
    CHECK(web->add_NavigationCompleted(HANDLE_EVENT(ICoreWebView2NavigationCompletedEventHandler,navigationDone), &token));
    CHECK(web->add_DocumentTitleChanged(HANDLE_EVENT(ICoreWebView2DocumentTitleChangedEventHandler,titleChanged), &token));
    CHECK(web->add_WebResourceRequested(HANDLE_EVENT(ICoreWebView2WebResourceRequestedEventHandler,filterNetwork), &token));
    for (auto pattern : {L"http://*", L"https://*"})
        CHECK(web->AddWebResourceRequestedFilterWithRequestSourceKinds(pattern,
              COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL));
    resize();
    if (GetFocus() == window) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return web->Navigate(Page);
}

HRESULT controllerReady(HRESULT status, ICoreWebView2Controller* created) {
    if (closing) return S_OK;
    if (FAILED(status) || !created) return fail(Runtime,status);
    controller = created;
    auto result = configure();
    if (FAILED(result)) return fail(result == E_NOINTERFACE ? Unsupported : Load,result);
    return S_OK;
}
HRESULT environmentReady(HRESULT status, ICoreWebView2Environment* created) {
    if (closing) return S_OK;
    if (FAILED(status) || !created) return fail(Runtime,status);
    environment = created;
    auto result = environment->CreateCoreWebView2Controller(window,
        HANDLE_EVENT(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,controllerReady));
    return FAILED(result) ? fail(Runtime,result) : S_OK;
}

void launch() {
    wchar_t exe[MAX_PATH]{};
    auto length = GetModuleFileNameW(nullptr,exe,MAX_PATH);
    if (!length || length >= MAX_PATH) { fail(TooLong); return; }
    auto base = wstring(exe).substr(0,wstring(exe).rfind(L'\\'));
    editorFolder = base + L"\\editor";
    auto entry = editorFolder + L"\\index.html";
    auto loaderPath = base + L"\\WebView2Loader.dll";
    if (std::max(loaderPath.size(),entry.size()) >= MAX_PATH) { fail(TooLong); return; }
    auto attrs = GetFileAttributesW(entry.c_str());
    if (attrs == INVALID_FILE_ATTRIBUTES || (attrs & FILE_ATTRIBUTE_DIRECTORY)) { fail(Files); return; }
    // Restrict loader dependency lookup to Windows. Keep it loaded until process exit.
    auto loader = LoadLibraryExW(loaderPath.c_str(),nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!loader) { fail(Files); return; }
    auto create = reinterpret_cast<decltype(&CreateCoreWebView2EnvironmentWithOptions)>(
        GetProcAddress(loader,"CreateCoreWebView2EnvironmentWithOptions"));
    auto version = reinterpret_cast<decltype(&GetAvailableCoreWebView2BrowserVersionString)>(
        GetProcAddress(loader,"GetAvailableCoreWebView2BrowserVersionString"));
    if (!create || !version) { fail(Files); return; }
    Text installed;
    auto result = version(nullptr,&installed.ptr);
    if (FAILED(result) || installed.read().empty()) { fail(Runtime,result); return; }
    Text local;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData,KF_FLAG_CREATE,nullptr,&local.ptr))) { fail(Profile); return; }
    auto profile = wstring(local.read()) + L"\\PlaneToPartLocal";
    if (!CreateDirectoryW(profile.c_str(),nullptr) && GetLastError()!=ERROR_ALREADY_EXISTS) { fail(Profile); return; }
    profile += L"\\WebView2";
    if (!CreateDirectoryW(profile.c_str(),nullptr) && GetLastError()!=ERROR_ALREADY_EXISTS) { fail(Profile); return; }
    result = create(nullptr,profile.c_str(),nullptr,
        HANDLE_EVENT(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,environmentReady));
    if (FAILED(result)) fail(Runtime,result);
}

LRESULT CALLBACK procedure(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
    switch (msg) {
    case WM_COMMAND:
        if (!l && HIWORD(w) == 0) menuCommand(LOWORD(w));
        return 0;
    case MenuUnavailable:
        MessageBoxW(hwnd, L"This command is unavailable right now. Open a design or finish the current action first.",
                    Title, MB_OK | MB_ICONINFORMATION);
        return 0;
    case WM_SIZE: resize(); return 0;
    case WM_MOVE:
        if (controller) controller->NotifyParentWindowPositionChanged();
        return 0;
    case WM_DPICHANGED: {
        auto r = reinterpret_cast<RECT*>(l);
        SetWindowPos(hwnd,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        return 0;
    }
    case WM_GETMINMAXINFO: {
        auto bounds = reinterpret_cast<MINMAXINFO*>(l);
        // Reserve enough logical space for the header and dialogs on
        // high-DPI screens. At 200%, 560 physical pixels give only 280 DIPs.
        const auto dpi = std::max<UINT>(96, GetDpiForWindow(hwnd));
        LONG width = std::max(560, MulDiv(380, dpi, 96));
        LONG height = std::max(440, MulDiv(350, dpi, 96));
        MONITORINFO monitor{};
        monitor.cbSize = sizeof(monitor);
        if (GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &monitor)) {
            width = std::min(width, monitor.rcWork.right - monitor.rcWork.left);
            height = std::min(height, monitor.rcWork.bottom - monitor.rcWork.top);
        }
        bounds->ptMinTrackSize = {width, height};
        return 0;
    }
    case WM_SETFOCUS:
        if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
    case WM_PAINT: {
        PAINTSTRUCT paint{};
        auto dc = BeginPaint(hwnd,&paint);
        if (!controller) {
            RECT area{};
            GetClientRect(hwnd,&area);
            SetBkMode(dc,TRANSPARENT);
            SetTextColor(dc,RGB(34,80,176));
            SelectObject(dc,GetStockObject(DEFAULT_GUI_FONT));
            DrawTextW(dc,L"Opening PlaneToPart CAD…",-1,&area,DT_SINGLELINE|DT_VCENTER|DT_CENTER);
        }
        EndPaint(hwnd,&paint);
        return 0;
    }
    case SaveAs: completeDownload(false); return 0;
    case ShowCredits:
        MessageBoxW(hwnd,L"Open CASCADE Technology\n\nEditor notices are in the editor folder beside PlaneToPart.exe. See the source checkout for library build instructions.",Title,MB_OK|MB_ICONINFORMATION);
        return 0;
    case SaveError:
        MessageBoxW(hwnd,L"PlaneToPart could not save this file. Let any previous export finish, then try again in a writable folder using the suggested file extension.",Title,MB_OK|MB_ICONWARNING);
        return 0;
    case FatalError: showFailure(hwnd,w,static_cast<HRESULT>(l)); return 0;
    case WM_CLOSE:
        if (showingDialog || closing) return 0;
        if ((active || pending) && MessageBoxW(hwnd,L"An export is still saving. Close PlaneToPart and cancel the export?",Title,
                                  MB_YESNO|MB_ICONWARNING|MB_DEFBUTTON2) != IDYES) return 0;
        DestroyWindow(hwnd);
        return 0;
    case WM_DESTROY:
        closing = true;
        completeDownload(true);
        if (active) {
            active->remove_StateChanged(progressToken);
            active->Cancel();
            active.Reset();
        }
        if (controller) controller->Close();
        web.Reset();
        controller.Reset();
        environment.Reset();
        window = nullptr;
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd,msg,w,l);
}

int run(HINSTANCE instance,int show) {
    WNDCLASSEXW cls{};
    cls.cbSize = sizeof(cls);
    cls.lpfnWndProc = procedure;
    cls.hInstance = instance;
    cls.hIcon = LoadIconW(nullptr,IDI_APPLICATION);
    cls.hIconSm = cls.hIcon;
    cls.hCursor = LoadCursorW(nullptr,IDC_ARROW);
    cls.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW+1);
    cls.lpszClassName = ClassName;
    cls.lpszMenuName = MAKEINTRESOURCEW(MAIN_MENU);
    if (!RegisterClassExW(&cls)) return 1;
    RECT work{};
    SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
    HDC screen = GetDC(nullptr);
    const auto dpi = screen ? GetDeviceCaps(screen,LOGPIXELSX) : 96;
    if (screen) ReleaseDC(nullptr,screen);
    const LONG width = std::min<LONG>(work.right-work.left,MulDiv(1360,dpi,96));
    const LONG height = std::min<LONG>(work.bottom-work.top,MulDiv(900,dpi,96));
    window = CreateWindowExW(0,ClassName,Title,WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        (work.left+work.right-width)/2,(work.top+work.bottom-height)/2,width,height,nullptr,nullptr,instance,nullptr);
    if (!window) return 1;
    if ((show == SW_SHOWNORMAL || show == SW_SHOW) && height == work.bottom-work.top) show = SW_SHOWMAXIMIZED;
    ShowWindow(window,show);
    UpdateWindow(window);
    launch();
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return 0;
}
}

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show) {
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    // One writer to the local design library per Windows session.
    HANDLE mutex = CreateMutexW(nullptr,FALSE,L"Local\\PlaneToPart.Local.CAD.Desktop");
    if (!mutex || GetLastError() == ERROR_ALREADY_EXISTS) {
        HWND previous = FindWindowW(ClassName,nullptr);
        if (previous) {
            if (IsIconic(previous)) ShowWindow(previous,SW_RESTORE);
            SetForegroundWindow(previous);
        } else MessageBoxW(nullptr,L"Please finish opening or closing the current PlaneToPart window first.",Title,MB_OK);
        if (mutex) CloseHandle(mutex);
        return 0;
    }
    auto com = OleInitialize(nullptr);
    int result = SUCCEEDED(com) ? run(instance,show) : 1;
    if (result) MessageBoxW(nullptr,L"Windows could not open the PlaneToPart window. Sign out and try again.",Title,MB_OK|MB_ICONWARNING);
    if (SUCCEEDED(com)) OleUninitialize();
    CloseHandle(mutex);
    return result;
}

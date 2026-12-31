#pragma once
#include <string>
#include <string_view>

namespace app {
using std::wstring;
using std::wstring_view;
inline constexpr wchar_t Host[] = L"editor.planetopart.invalid";
inline constexpr wchar_t Page[] = L"https://editor.planetopart.invalid/index.html";
inline constexpr wchar_t Credits[] = L"https://editor.planetopart.invalid/licenses/";
inline constexpr wchar_t ObjectURL[] = L"blob:https://editor.planetopart.invalid/";

// The editor is a single document mapped from disk by WebView2.
// A GET for that one virtual URL is the only allowed HTTP(S) request.
inline bool allowRequest(wstring_view, wstring_view uri, wstring_view method) {
    return uri == Page && method == L"GET";
}

inline bool isExport(wstring_view page, wstring_view uri) {
    return page == Page && uri.starts_with(ObjectURL) && uri.size() > std::size(ObjectURL)-1;
}

inline wstring lowerAscii(wstring s) {
    for (auto &c : s) if (c >= L'A' && c <= L'Z') c += (L'a'-L'A');
    return s;
}

inline wstring basename(wstring_view path) {
    return wstring(path.substr(path.find_last_of(L"\\/")+1));
}

inline wstring extension(wstring_view path) {
    auto file = basename(path);
    auto dot = file.rfind(L'.');
    if (!dot || dot == wstring::npos || file.find(L':') != wstring::npos) return {};
    auto ext = lowerAscii(file.substr(dot+1));
    for (auto allowed : {L"planetopart", L"step", L"stl", L"3mf", L"glb", L"svg", L"pdf", L"dxf", L"csv", L"json", L"zip"})
        if (ext == allowed) return ext;
    return {};
}

// A suggestion never determines a directory. Remove bidirectional controls,
// device names and characters with special meaning to the Windows file picker.
inline wstring safeName(wstring_view path) {
    auto ext = extension(path);
    if (ext.empty()) return {};
    auto name = basename(path);
    // Only the editor's named recipe and review formats can suggest these
    // extensions. The user may still choose a different basename when saving.
    if (ext == L"json" && !lowerAscii(name).ends_with(L".draft.json")) return {};
    if (ext == L"zip" && !lowerAscii(name).ends_with(L" - review.zip")) return {};
    name.resize(name.rfind(L'.'));
    if (name.size() > 140) {
        name.resize(140);
        if (name.back() >= 0xd800 && name.back() <= 0xdbff) name.pop_back();
    }
    for (auto& c : name)
        if (c < 0x20 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)
                || wstring_view(L"<>:\"/\\|?*%").find(c) != wstring_view::npos) c = L'_';
    name.erase(0, name.find_first_not_of(L". "));
    name.erase(name.find_last_not_of(L". ")+1);
    if (name.empty()) name = L"Design";
    auto stem = lowerAscii(name.substr(0, name.find_first_of(L" .")));
    if (stem == L"con" || stem == L"prn" || stem == L"nul" || stem == L"aux" ||
        stem == L"conin$" || stem == L"conout$" ||
        ((stem.starts_with(L"com") || stem.starts_with(L"lpt")) && stem.size() == 4))
        name.insert(name.begin(), L'_');
    return name + L"." + ext;
}
}

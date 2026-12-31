#pragma once
#include "menu.h"
#include <string_view>

// The host invokes editor commands using only these literal names.
// Never interpolate URLs, files, command-line arguments or page content.
inline constexpr std::wstring_view menuAction(unsigned int id) {
    switch (id) {
    case MENU_START: return L"start";
    case MENU_NEW: return L"new";
    case MENU_LIBRARY: return L"library";
    case MENU_EXAMPLES: return L"examples";
    case MENU_EXPORT: return L"export";
    case MENU_BUILDS: return L"builds";
    case MENU_PRACTICE: return L"practice";
    case MENU_SEARCH: return L"search";
    case MENU_FIT: return L"fit";
    case MENU_HOME_VIEW: return L"home";
    case MENU_HELP: return L"help";
    default: return {};
    }
}

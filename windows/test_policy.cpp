#include "menu_policy.h"
#include "policy.h"
#include <cassert>

static_assert(menuAction(MENU_START) == L"start");
static_assert(menuAction(MENU_NEW) == L"new");
static_assert(menuAction(MENU_LIBRARY) == L"library");
static_assert(menuAction(MENU_EXAMPLES) == L"examples");
static_assert(menuAction(MENU_BUILDS) == L"builds");
static_assert(menuAction(MENU_PRACTICE) == L"practice");
static_assert(menuAction(MENU_HELP) == L"help");
static_assert(menuAction(MENU_EXPORT) == L"export");
static_assert(menuAction(MENU_SEARCH) == L"search");
static_assert(menuAction(MENU_FIT) == L"fit");
static_assert(menuAction(MENU_HOME_VIEW) == L"home");
static_assert(menuAction(MENU_EXIT).empty());
static_assert(menuAction(MENU_SHORTCUT).empty());
static_assert(menuAction(0xffff).empty());

int main() {
    using namespace app;
    assert(allowRequest(L"", Page, L"GET"));
    assert(allowRequest(Page, Page, L"GET"));
    assert(!allowRequest(Page, Page, L"POST"));
    for (auto verb : {L"OPTIONS", L"GET", L"PUT", L"POST", L"DELETE"}) {
        assert(!allowRequest(Page, L"https://example.invalid/api/projects", verb));
        assert(!allowRequest(Page, Credits, verb));
        assert(!allowRequest(Page, wstring(Page) + L"?other=1", verb));
        assert(!allowRequest(Page, L"http://editor.planetopart.invalid/index.html", verb));
    }
    auto url = wstring(ObjectURL) + L"b9108f3d-5ceb-46a8-9e47-7264f9c3f379";
    assert(isExport(Page, url));
    assert(!isExport(Credits, url));
    assert(!isExport(Page, ObjectURL));
    assert(!isExport(Page, L"file:///C:/test.svg"));
    assert(!isExport(Page, L"blob:https://editor.planetopart.invalid.example/test"));
    assert(!isExport(Page, L"blob:null/test"));
    for (auto s : {L"name.exe", L"project.pdf.bat", L"project.lnk", L"image.svg.", L".csv",
                   L"a.txt:stream.3mf", L"a.json", L"raw.zip", L"draft.json.exe", L"note.html", L"abc", L"foo.stl "})
        assert(safeName(s).empty());
    for (auto s : {L"model.glb", L"print.3mf", L"plate.stl", L"tracé.step", L"β.planetopart", L"section.dxf",
                   L"Reports - Fit.csv", L"Dial.draft.json", L"Dial - review.zip", L"Sheet.svg", L"Sheet.pdf"})
        assert(safeName(s) == s);
    assert(safeName(L"C:\\folder\\project.PLANETOPART") == L"project.planetopart");
    assert(safeName(L"../other/AUX.stl") == L"_AUX.stl");
    assert(safeName(L"com1.name.step") == L"_com1.name.step");
    assert(safeName(L"x\u202emodel.STEP") == L"x_model.step");
    assert(safeName(L".. .pdf") == L"Design.pdf");
    assert(safeName(L"  ..File *  .dxf") == L"File _.dxf");
}

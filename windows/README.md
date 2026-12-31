# Local Windows editor

This C++20 WebView2 host loads the self-contained editor from its adjacent editor/ folder. Its virtual editor address uses the reserved .invalid suffix. The HTTP request filter allows only a GET for that mapped document. The host uses a separate local data directory under %LOCALAPPDATA%\PlaneToPartLocal and its own instance name. Export files to move designs from another installation.

## Cross-build

Use a Unix shell with Bash, a native clang++ compiler, Node.js 24 or newer and two separately obtained toolchains.

- Set LLVM_MINGW to an unpacked LLVM-MinGW UCRT toolchain containing bin/x86_64-w64-mingw32-clang++, bin/aarch64-w64-mingw32-clang++ and both matching windres binaries. The default directory is windows/sdk/llvm.
- Set WEBVIEW2_SDK to an unpacked Microsoft.Web.WebView2 SDK with build/native/include/WebView2.h and build/native/{x64,arm64}/WebView2Loader.dll. The host uses ICoreWebView2_22. The default directory is windows/sdk/WebView2.

From the repository root, run the following commands.

    cd app
    npm ci
    npm run standalone
    cd ..
    bash windows/build.sh

The script compiles and runs the portable menu and request-policy tests first. It then builds windows/build/x64/ and windows/build/arm64/. Copy the complete architecture folder to a Windows machine with a compatible Microsoft Edge WebView2 Evergreen Runtime and launch PlaneToPart.exe. Each folder contains the host, matching SDK loader, editor page, root THIRD-PARTY.txt and the three license texts from docs/. The object file app.o is only a build intermediate.

## Scope and checks

This local host includes no account endpoint or agent server. Run the repository's local MCP service separately when needed. The source omits automatic SDK downloads, product artwork, installers, release archives and account tests. The host uses a standard Windows icon. Development output does not collect the toolchain and WebView2 redistribution notices. Review the matching SDK and runtime licenses, notices and library sources before distributing any binaries.

To run the portable checks alone from windows/ with a C++20 compiler, use the following commands.

    mkdir -p build
    clang++ -std=c++20 -Wall -Wextra -Werror test_policy.cpp -o build/policy-test
    ./build/policy-test

On Windows, verify launch without connectivity, menu commands, project reopening and exports with the native save dialog. Check each target architecture on a suitable device.

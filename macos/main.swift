import AppKit
import WebKit
import UniformTypeIdentifiers

private struct HostError: LocalizedError {
    var text: String
    var errorDescription: String? { text }
    init(_ text: String) { self.text = text }
}

private struct Transfer {
    let directory: URL
    let file: URL
    let name: String
}

@MainActor
private final class Studio: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    var window: NSWindow!
    var web: WKWebView!
    private let editor = Bundle.main.resourceURL!.appendingPathComponent("Editor/index.html")
    private var pendingFiles: [URL] = []
    private var ready = false
    private var loadingDocument = false
    private var transfers: [ObjectIdentifier: Transfer] = [:]
    private var observingTitle: NSKeyValueObservation?
    private let projects = ["planetopart","easycad","json"]
    private let models = ["step","stp","stl","glb","dxf","svg"]
    private let pictures = ["png","jpg","jpeg","gif","webp"]
    private let fonts = ["ttf","otf","ttc","woff"]
    private var supported: [String] { projects + models + pictures }
    private var awaitingEditorLoad = true
    private let notices = URL(string:"https://editor.planetopart.invalid/licenses/")!

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        // Keep the release editor byte-for-byte intact. All CAD resources are inline.
        let policy = """
        (() => {
          const observer = new MutationObserver(install)
          function install() {
            if (!document.head) return
            observer.disconnect()
            const meta = document.createElement("meta")
            meta.httpEquiv = "Content-Security-Policy"
            meta.content = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; worker-src data: blob:; style-src 'unsafe-inline' data:; img-src data: blob:; connect-src data: blob:; media-src blob: data:; font-src data: blob:; frame-src 'none'; base-uri 'none'; form-action 'none'"
            document.head.prepend(meta)
          }
          observer.observe(document, { childList: true, subtree: true })
          install()
        })()
        """
        configuration.userContentController.addUserScript(WKUserScript(source:policy, injectionTime:.atDocumentStart,forMainFrameOnly:true))
        configuration.preferences.isFraudulentWebsiteWarningEnabled = true
        configuration.userContentController.add(self, name: "planeToPartReady")
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 800), configuration: configuration)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.allowsMagnification = false
        window = NSWindow(contentRect: web.frame, styleMask: [.titled,.closable,.miniaturizable,.resizable], backing: .buffered, defer: false)
        window.title = "PlaneToPart Local"
        window.contentMinSize = NSSize(width: 560, height: 440)
        window.isReleasedWhenClosed = false
        window.contentView = web
        observingTitle = web.observe(\.title, options: [.new]) { [weak self] view, _ in
            Task { @MainActor [weak self] in self?.window.title = (self?.web.title ?? "PlaneToPart") + " Local" }
        }
        window.center()
        window.setFrameAutosaveName("PlaneToPart Local workspace")
        makeMenu()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        NSApp.activate(ignoringOtherApps: true)
        web.loadFileURL(editor, allowingReadAccessTo: editor)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func application(_ application: NSApplication, open urls: [URL]) {
        pendingFiles.append(contentsOf: urls.filter { $0.isFileURL && ["planetopart","easycad"].contains($0.pathExtension.lowercased()) })
        if ready { openPending() }
    }

    private func openPending() {
        guard !loadingDocument, !pendingFiles.isEmpty else { return }
        // Each Finder document becomes an independent project. Import in order.
        let url = pendingFiles.removeFirst()
        receive([url], insert: false)
    }

    private func message(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "PlaneToPart"
        alert.informativeText = text
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window)
    }

    private func makeMenu() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func section(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            bar.addItem(item)
            let menu = NSMenu(title: title)
            item.submenu = menu
            return menu
        }
        func native(_ menu: NSMenu, _ title: String, _ action: Selector, _ key: String = "") {
            menu.addItem(withTitle: title, action: action, keyEquivalent: key)
        }
        func action(_ menu: NSMenu, _ title: String, _ id: String, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) {
            let item = menu.addItem(withTitle: title, action: #selector(command(_:)), keyEquivalent: key)
            item.representedObject = id
            item.target = self
            item.keyEquivalentModifierMask = mods
        }
        let app = section("PlaneToPart Local")
        native(app,"About PlaneToPart", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        native(app,"Hide PlaneToPart", #selector(NSApplication.hide(_:)), "h")
        native(app,"Quit PlaneToPart", #selector(NSApplication.terminate(_:)), "q")
        let file = section("File")
        action(file,"Home","start","h",[.command,.shift])
        action(file,"New Design","new","n")
        action(file,"Open…","open","o")
        action(file,"Insert into Design…","insert","o",[.command,.shift])
        action(file,"My Designs","library")
        action(file,"Example Projects","examples")
        file.addItem(.separator())
        action(file,"Save Project As…","save","s",[.command,.shift])
        action(file,"Export…","export","s")
        file.addItem(.separator())
        native(file,"Close",#selector(NSWindow.performClose(_:)),"w")
        let edit = section("Edit")
        // Keep Command-Z in the web view, where text fields and geometry
        // have separate undo histories.
        native(edit,"Cut",#selector(NSText.cut(_:)),"x")
        native(edit,"Copy",#selector(NSText.copy(_:)),"c")
        native(edit,"Paste",#selector(NSText.paste(_:)),"v")
        native(edit,"Select All",#selector(NSText.selectAll(_:)),"a")
        let view = section("View")
        action(view,"Fit to Screen","fit")
        action(view,"Reset 3D View","home")
        action(view,"Find Tools and Items…","search","k")
        let full = view.addItem(withTitle:"Enter Full Screen",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f")
        full.keyEquivalentModifierMask = [.command,.control]
        let learn = section("Learn")
        action(learn,"Guided Builds","builds")
        action(learn,"Skill Practice","practice")
        let windows = section("Window")
        NSApp.windowsMenu = windows
        native(windows,"Minimize",#selector(NSWindow.performMiniaturize(_:)),"m")
        native(windows,"Zoom",#selector(NSWindow.performZoom(_:)))
        let help = section("Help")
        action(help, "PlaneToPart Help", "help", "?")
        action(help, "Third-Party Notices", "notices")
    }

    @objc private func command(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        if id == "notices" {
            showNotices()
            return
        }
        guard ready else { NSSound.beep(); return }
        if id == "open" || id == "insert" {
            selectFiles(multiple:true) { [weak self] urls in
                if let files = urls, !files.isEmpty { self?.receive(files, insert:id=="insert") }
            }
        } else {
            run(id)
        }
    }

    private func showNotices() {
            if let file = Bundle.main.url(forResource:"THIRD-PARTY", withExtension:"txt", subdirectory:"Editor") {
                let text = (try? String(contentsOf:file, encoding:.utf8)) ?? ""
                let scroll = NSScrollView(frame:NSRect(x:0,y:0,width:540,height:360))
                scroll.hasVerticalScroller = true
                let body = NSTextView(frame:scroll.bounds)
                body.isEditable = false
                body.isVerticallyResizable = true
                body.string = text
                scroll.documentView = body
                let panel = NSAlert()
                panel.messageText = "Third-party notices"
                panel.accessoryView = scroll
                panel.addButton(withTitle:"Done")
                panel.beginSheetModal(for:window)
            }
    }

    private func selectFiles(multiple: Bool, types: [String]? = nil, completion: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = multiple
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowedContentTypes = (types ?? supported).compactMap { UTType(filenameExtension:$0) }
        panel.beginSheetModal(for: window) { response in
            completion(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, isEditor(webView.url) else { completionHandler(nil); return }
        // Single inputs accept pictures, custom fonts, draft recipes and comparison projects.
        let types = parameters.allowsMultipleSelection ? supported : pictures + fonts + projects
        selectFiles(multiple:parameters.allowsMultipleSelection,types:types,completion:completionHandler)
    }

    private func isEditor(_ url: URL?) -> Bool {
        guard let url = url, url.isFileURL, (url.host ?? "").isEmpty, url.query == nil,
              url.fragment == nil, url.user == nil, url.password == nil, url.port == nil else { return false }
        return url.standardizedFileURL.path == editor.standardizedFileURL.path
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let main = action.sourceFrame.isMainFrame && isEditor(webView.url)
        if action.shouldPerformDownload && action.request.url?.scheme == "blob" && main {
            decisionHandler(.download)
        } else if awaitingEditorLoad, isEditor(action.request.url), action.targetFrame?.isMainFrame == true {
            awaitingEditorLoad = false
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if main && action.navigationType == .linkActivated && action.request.url == notices {
                showNotices()
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        message("The editor could not open. " + error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        awaitingEditorLoad = true
        webView.loadFileURL(editor, allowingReadAccessTo: editor)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let readyName = "planeToPartReady"
        guard message.name == readyName, message.frameInfo.isMainFrame,
              isEditor(message.webView?.url), message.body as? String == "ready" else { return }
        guard !ready else { return }
        ready = true
        openPending()
    }

    private func run(_ id: String) {
        web.callAsyncJavaScript("return await window.planeToPartDesktop.command(id)", arguments: ["id":id], in:nil,in:.page) { [weak self] result in
            self?.checkReply(result)
        }
    }

    private func checkReply(_ result: Result<Any,Error>) {
        switch result {
        case .failure(let error): message(error.localizedDescription)
        case .success(let success):
            if success as? Bool != true { message("Finish the current tool or close its panel first.") }
        }
    }

    // Only the native picker and files explicitly sent by Finder reach this method.
    private func receive(_ urls:[URL], insert:Bool) {
        guard ready, !loadingDocument, urls.count <= 500 else {
            message("Let the previous import finish, then select up to 500 files.")
            return
        }
        loadingDocument = true
        Task {
            defer {
                loadingDocument = false
                openPending()
            }
            do {
                let types = supported
                let projectTypes = projects
                let batch = try await Task.detached(priority: .userInitiated) { () throws -> [[String:String]] in
                    var remaining = 80 * 1024 * 1024
                    var batch = [[String:String]]()
                    for url in urls {
                        let access = url.startAccessingSecurityScopedResource()
                        defer { if access { url.stopAccessingSecurityScopedResource() } }
                        let ext = url.pathExtension.lowercased()
                        guard url.isFileURL, types.contains(ext) else { throw HostError("Choose a project, CAD model, SVG, PNG, JPEG, WebP or GIF file.") }
                        let info = try url.resourceValues(forKeys: [.fileSizeKey,.isRegularFileKey])
                        let limit = projectTypes.contains(ext) ? remaining : min(16*1024*1024, remaining)
                        guard info.isRegularFile == true, let size=info.fileSize, size<=limit else {
                            throw HostError("The file is too large. Choose up to 16 MB per model and 80 MB per project or set.")
                        }
                        let handle = try FileHandle(forReadingFrom: url)
                        defer { try? handle.close() }
                        let data = try handle.read(upToCount:limit+1) ?? Data()
                        guard data.count==size, data.count<=limit else { throw HostError("The file changed. Select it again.") }
                        remaining -= data.count
                        batch.append(["name":url.lastPathComponent,"data":data.base64EncodedString()])
                    }
                    return batch
                }.value
                guard ready, isEditor(web.url) else { throw HostError("Reopen the file after the editor has loaded.") }
                let ok: Bool = try await withCheckedThrowingContinuation { continuation in
                    web.callAsyncJavaScript(
                        "return await window.planeToPartDesktop.receive(batch,insert)",
                        arguments:["batch":batch,"insert":insert],in:nil,in:.page
                    ) { result in
                        switch result {
                        case .success(let value): continuation.resume(returning:value as? Bool == true)
                        case .failure(let error): continuation.resume(throwing:error)
                        }
                    }
                }
                guard ok else { throw HostError("Close the active tool before opening a new file.") }
            } catch {
                message(error.localizedDescription)
            }
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        do {
            let ext = (suggestedFilename as NSString).pathExtension.lowercased()
            let name = suggestedFilename.lowercased()
            let format = ["planetopart","stl","3mf","glb","step","dxf","svg","pdf","csv"].contains(ext)
                || name.hasSuffix(".draft.json") || name.hasSuffix(" - review.zip")
            guard ready, isEditor(web.url), format else {
                throw HostError("Unknown export type.")
            }
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent("PlaneToPart-"+UUID().uuidString, isDirectory:true)
            try FileManager.default.createDirectory(at:directory, withIntermediateDirectories:false, attributes:[.posixPermissions:0o700])
            let file = directory.appendingPathComponent("result")
            let safe = (suggestedFilename as NSString).lastPathComponent.replacingOccurrences(of:":",with:"_")
            let transfer = Transfer(directory:directory, file:file, name:safe.isEmpty || safe.hasPrefix(".") ? "Design." + ext : safe)
            transfers[ObjectIdentifier(download)] = transfer
            completionHandler(file)
        } catch {
            completionHandler(nil)
            message("Could not stage this export. " + error.localizedDescription)
        }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let job = transfers.removeValue(forKey:ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at:job.directory)
        }
        message(error.localizedDescription)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let job = transfers.removeValue(forKey:ObjectIdentifier(download)) else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = job.name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        let ext = (job.name as NSString).pathExtension
        if let type = UTType(filenameExtension:ext) { panel.allowedContentTypes = [type] }
        panel.beginSheetModal(for:window) { [weak self] response in
            defer { try? FileManager.default.removeItem(at:job.directory) }
            if response == .OK, let chosen = panel.url {
                do {
                    let access = chosen.startAccessingSecurityScopedResource()
                    defer { if access { chosen.stopAccessingSecurityScopedResource() } }
                    let bytes = try Data(contentsOf:job.file,options:.mappedIfSafe)
                    try bytes.write(to:chosen,options:.atomic)
                } catch {
                    self?.message("The file could not be saved. " + error.localizedDescription)
                }
            }
        }
    }
}

@main
struct Launcher {
    @MainActor static func main() {
        let application = NSApplication.shared
        let studio = Studio()
        application.delegate = studio
        application.setActivationPolicy(.regular)
        withExtendedLifetime(studio) { application.run() }
    }
}

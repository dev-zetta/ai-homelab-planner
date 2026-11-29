import AppKit
import CoreGraphics

struct SmokeFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }

    init(_ message: String) {
        self.message = message
    }
}

func hasVisibleWindow(for processID: pid_t) -> Bool {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let windows = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] ?? []
    return windows.contains { window in
        guard window[kCGWindowOwnerPID as String] as? Int == Int(processID),
              window[kCGWindowLayer as String] as? Int == 0,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary) else {
            return false
        }
        return frame.width >= 300 && frame.height >= 200
    }
}

@MainActor
func openAndQuit(_ bundle: URL) async throws {
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.allowsRunningApplicationSubstitution = false
    configuration.createsNewApplicationInstance = true
    configuration.addsToRecentItems = false
    configuration.promptsUserIfNeeded = false

    let app = try await NSWorkspace.shared.openApplication(at: bundle, configuration: configuration)
    guard app.bundleURL?.resolvingSymlinksInPath().path == bundle.path else {
        throw SmokeFailure("Launch Services opened a different application bundle.")
    }
    defer {
        if !app.isTerminated {
            app.forceTerminate()
        }
    }

    let clock = ContinuousClock()
    let launchDeadline = clock.now + .seconds(30)
    while !app.isFinishedLaunching || !hasVisibleWindow(for: app.processIdentifier) {
        guard !app.isTerminated, clock.now < launchDeadline else {
            throw SmokeFailure("The installed app did not open a visible window.")
        }
        try await Task.sleep(for: .milliseconds(200))
    }

    guard app.terminate() else {
        throw SmokeFailure("macOS refused to quit the installed app.")
    }
    let quitDeadline = clock.now + .seconds(10)
    while !app.isTerminated {
        guard clock.now < quitDeadline else {
            throw SmokeFailure("The installed app did not quit.")
        }
        try await Task.sleep(for: .milliseconds(200))
    }
}

do {
    guard CommandLine.arguments.count == 2 else {
        throw SmokeFailure("Pass the installed .app bundle to the macOS smoke test.")
    }
    let installed = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        .resolvingSymlinksInPath()
    try await openAndQuit(installed)
    print("The installed macOS app opened a visible window and quit.")
    try await openAndQuit(installed)
    print("The installed macOS app opened a visible window after relaunch.")
} catch {
    fputs("macOS desktop smoke test failed: \(error.localizedDescription)\n", stderr)
    exit(1)
}

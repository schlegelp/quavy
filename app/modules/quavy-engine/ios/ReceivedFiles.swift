import ExpoModulesCore
import os

/** The files that other apps have passed on, until the app has asked for them. All are copies of the app's own, which it can delete. */
enum ReceivedFiles {
  private struct State {
    var waiting: [URL] = []
    var onArrival: (@Sendable () -> Void)?
  }
  private static let state = OSAllocatedUnfairLock(initialState: State())

  private static let copying = DispatchQueue(label: "app.quavy.receiving", qos: .userInitiated)

  /** The Files app only offers to open a file in this app if the app takes the original (LSSupportsOpeningDocumentsInPlace). It may be on a slow drive, so don't hold up the screen. */
  static func addCopy(of original: URL) {
    let isAllowed = original.startAccessingSecurityScopedResource()
    copying.async {
      let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      let copy = folder.appendingPathComponent(original.lastPathComponent)
      // If this fails, the app will find no file and tell the user.
      try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try? FileManager.default.copyItem(at: original, to: copy)
      if isAllowed { original.stopAccessingSecurityScopedResource() }
      add(copy)
    }
  }

  static func add(_ file: URL) {
    let onArrival = state.withLock { state in
      state.waiting.append(file)
      return state.onArrival
    }
    onArrival?()
  }

  static func tellOnArrival(_ onArrival: @escaping @Sendable () -> Void) {
    state.withLock { $0.onArrival = onArrival }
  }

  static func takeAll() -> [[String: Any]] {
    let files = state.withLock { state in
      defer { state.waiting = [] }
      return state.waiting
    }
    return files.map { file in
      let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize
      return ["uri": file.absoluteString, "name": file.lastPathComponent, "size": size ?? -1]
    }
  }
}

/** iOS tells this about every address that the app is opened with, also before the rest of the app has started. */
public final class ReceivingSubscriber: ExpoAppDelegateSubscriber {
  public func application(_: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    guard url.isFileURL else { return false }
    let isCopy = options[.openInPlace] as? Bool == false
    if isCopy { ReceivedFiles.add(url) } else { ReceivedFiles.addCopy(of: url) }
    return true
  }
}

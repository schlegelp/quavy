import ExpoModulesCore
import os

/** The files that other apps have passed on, until the app has asked for them. All are copies of the app's own, which it can delete. */
enum ReceivedFiles {
  private struct State {
    var waiting: [URL] = []
    var onArrival: (@Sendable () -> Void)?
  }
  private static let state = OSAllocatedUnfairLock(initialState: State())

  static func add(_ file: URL, isOriginal: Bool) {
    let file = isOriginal ? copy(file) : file
    let onArrival = state.withLock { state in
      state.waiting.append(file)
      return state.onArrival
    }
    onArrival?()
  }

  /** The original may only be read now. If that fails, the app will find no file and tell the user. */
  private static func copy(_ original: URL) -> URL {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let copy = folder.appendingPathComponent(original.lastPathComponent)
    let isAllowed = original.startAccessingSecurityScopedResource()
    defer { if isAllowed { original.stopAccessingSecurityScopedResource() } }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? FileManager.default.copyItem(at: original, to: copy)
    return copy
  }

  static func tellOnArrival(_ onArrival: (@Sendable () -> Void)?) {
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
    // From the Files app comes the file itself. Other apps mostly give a copy.
    if url.isFileURL { ReceivedFiles.add(url, isOriginal: options[.openInPlace] as? Bool ?? true) }
    return url.isFileURL
  }
}

import ExpoModulesCore
import os

/** The files that other apps have passed on, until the app has asked for them. All are copies of the app's own, which it can delete. */
enum ReceivedFiles {
  private struct File {
    let url: URL
    /** Why it could not be copied. */
    let failure: String?
  }
  private struct State {
    var waiting: [File] = []
    var onArrival: (@Sendable () -> Void)?
  }
  private static let state = OSAllocatedUnfairLock(initialState: State())

  /** Several at the same time, because one may have to be downloaded first. */
  private static let copying = DispatchQueue(label: "app.quavy.receiving", qos: .userInitiated, attributes: .concurrent)

  /** The Files app only offers to open a file in this app if the app takes the original (LSSupportsOpeningDocumentsInPlace). It may be on a slow drive, so don't hold up the screen. */
  static func addCopy(of original: URL) {
    let isAllowed = original.startAccessingSecurityScopedResource()
    copying.async {
      let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      let copy = folder.appendingPathComponent(original.lastPathComponent)
      var notReady: NSError?
      var notCopied: Error?
      // Waits until the file is complete, for example in iCloud Drive. But not for ever, if there is no answer.
      let coordinator = NSFileCoordinator()
      let limit = DispatchWorkItem { coordinator.cancel() }
      DispatchQueue.global().asyncAfter(deadline: .now() + 60, execute: limit)
      coordinator.coordinate(readingItemAt: original, options: .withoutChanges, error: &notReady) { ready in
        do {
          try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
          try FileManager.default.copyItem(at: ready, to: copy)
        } catch {
          notCopied = error
        }
      }
      limit.cancel()
      if isAllowed { original.stopAccessingSecurityScopedResource() }
      let isLate = notReady?.code == NSUserCancelledError
      add(copy, failure: isLate ? "The file did not arrive in time. Please try again." : (notReady ?? notCopied)?.localizedDescription)
    }
  }

  static func add(_ file: URL, failure: String? = nil) {
    let onArrival = state.withLock { state in
      state.waiting.append(File(url: file, failure: failure))
      return state.onArrival
    }
    onArrival?()
  }

  static func tellOnArrival(_ onArrival: @escaping @Sendable () -> Void) {
    state.withLock { $0.onArrival = onArrival }
  }

  static func takeAll() -> [[String: Any?]] {
    let files = state.withLock { state in
      defer { state.waiting = [] }
      return state.waiting
    }
    return files.map { file in
      let size = try? file.url.resourceValues(forKeys: [.fileSizeKey]).fileSize
      return ["uri": file.url.absoluteString, "name": file.url.lastPathComponent, "size": size ?? -1, "failure": file.failure]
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

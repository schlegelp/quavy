import ExpoModulesCore
import ImageIO
import UIKit
import UniformTypeIdentifiers
import os

struct Photo: Record {
  @Field var uri: URL = URL(fileURLWithPath: "/")

  /** Quarter turns clockwise that make the photo upright. */
  @Field var turns: Int = 0
}

final class EngineException: GenericException<String> {
  override var reason: String { param }
}

public final class EngineModule: Module {
  /** Reading needs a lot of memory, so never do it twice at the same time. */
  private let reading = DispatchQueue(label: "app.quavy.reading", qos: .userInitiated)
  private let checking = DispatchQueue(label: "app.quavy.checking", qos: .userInitiated)
  private let copying = DispatchQueue(label: "app.quavy.copying", qos: .userInitiated)
  /** Can be changed while the engine is reading. */
  private let isStopped = OSAllocatedUnfairLock(initialState: false)
  private let work = BackgroundWork()
  /** Where the library is. */
  private let documents = URL.documentsDirectory

  public func definition() -> ModuleDefinition {
    Name("QuavyEngine")
    Events("progress", "heading", "received")

    OnCreate { ReceivedFiles.tellOnArrival { [weak self] in self?.sendEvent("received") } }

    AsyncFunction("takeReceived") { ReceivedFiles.takeAll() }

    AsyncFunction("asJpeg") { (uri: URL) in try asJpeg(uri) }.runOnQueue(checking)

    AsyncFunction("openPdf") { (uri: URL) -> [String: Any] in ["uri": uri.absoluteString, "pages": try Pdf.countPages(uri)] }.runOnQueue(checking)

    AsyncFunction("drawPage") { (pdf: URL, number: Int) in try Pdf.draw(pdf, page: number) }.runOnQueue(checking)

    AsyncFunction("isSideways") { (uri: URL) in
      let size = CGImageSourceCreateWithURL(uri as CFURL, nil).map(longestSide) ?? 0
      return try QuavyReader.isSideways(uri.path, longest: size).boolValue
    }.runOnQueue(checking)

    AsyncFunction("read") { (photos: [Photo], _: String, strings: Bool) -> [String: Any] in
      guard let models = Bundle.main.url(forResource: "models", withExtension: nil) else {
        throw EngineException("The recognition models are missing.")
      }
      isStopped.withLock { $0 = false }
      let start = ContinuousClock.now
      let asleepBefore = work.asleep
      let score = try QuavyReader.readPhotos(
        photos.map(\.uri.path),
        turns: photos.map { NSNumber(value: $0.turns) },
        models: models.path,
        strings: strings,
        progress: { share in
          if self.isStopped.withLock({ $0 }) { return false }
          self.sendEvent("progress", ["share": share])
          return true
        },
        heading: { json in self.sendEvent("heading", ["json": json]) }
      )
      let time = ContinuousClock.now - start - (work.asleep - asleepBefore)
      return ["musicXml": score, "seconds": time / .seconds(1), "peakMemoryMb": peakMemoryMb()]
    }.runOnQueue(reading)

    Function("stop") { isStopped.withLock { $0 = true } }

    Function("startWork") { work.start() }

    Function("endWork") { work.end() }

    AsyncFunction("saveLibrary") { (name: String) async throws -> Bool in
      let files = FileManager.default
      let folder = files.temporaryDirectory.appendingPathComponent("library-copy")
      try? files.removeItem(at: folder)
      // Once the user has chosen a place, iOS moves the file there itself.
      var isMoved = false
      defer { if !isMoved { try? files.removeItem(at: folder) } }
      do {
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        let copy = folder.appendingPathComponent(name)
        try LibraryCopy.write(documents, to: copy)
        isMoved = try await PlacePicker().move(copy, from: appContext?.utilities)
        return isMoved
      } catch {
        throw EngineException("The copy could not be saved. \(error.localizedDescription)")
      }
    }

    AsyncFunction("unpackLibrary") { (uri: URL, folder: String) in
      try LibraryCopy.unpack(uri, into: documents.appendingPathComponent(folder))
    }.runOnQueue(copying)

    Function("setInBackup") { (isIn: Bool) in
      var folder = documents
      var values = URLResourceValues()
      // Holds for everything in the folder, in iCloud Backup and in backups on a computer.
      values.isExcludedFromBackup = !isIn
      try folder.setResourceValues(values)
    }

    OnAppEntersForeground { work.wakeUp() }

    OnDestroy {
      isStopped.withLock { $0 = true }
      work.end()
    }
  }
}

/** iPhones let an app work on for about half a minute after the user has left it. Then it sleeps, and goes on when the user returns. */
private final class BackgroundWork: Sendable {
  private struct State {
    var task = UIBackgroundTaskIdentifier.invalid
    var asleepSince: ContinuousClock.Instant?
    var asleep = Duration.zero
  }
  private let state = OSAllocatedUnfairLock(initialState: State())

  /** How long the app has slept so far, without counting a sleep that has not ended. */
  var asleep: Duration { state.withLock { $0.asleep } }

  func start() {
    end()
    let new = UIApplication.shared.beginBackgroundTask(withName: "Reading music") { [weak self] in self?.fallAsleep() }
    state.withLock { $0.task = new }
  }

  private func fallAsleep() {
    state.withLock { $0.asleepSince = .now }
    end()
  }

  func wakeUp() {
    state.withLock { state in
      if let since = state.asleepSince { state.asleep += .now - since }
      state.asleepSince = nil
    }
  }

  func end() {
    let old = state.withLock { state in
      defer { state.task = .invalid }
      return state.task
    }
    if old != .invalid { UIApplication.shared.endBackgroundTask(old) }
  }
}

/** Lets the user choose where to put a file, for example in the Files app. */
@MainActor
private final class PlacePicker: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var answer: CheckedContinuation<Bool, Error>?

  /** False if the user has changed their mind. The file then stays where it is. */
  func move(_ file: URL, from app: Utilities?) async throws -> Bool {
    guard let screen = app?.currentViewController() else { throw CopyError("The app is not open.") }
    let picker = UIDocumentPickerViewController(forExporting: [file])
    picker.delegate = self
    picker.presentationController?.delegate = self
    return try await withCheckedThrowingContinuation {
      answer = $0
      screen.present(picker, animated: true)
      Task {
        // It opens after a moment. But iOS refuses while another screen is just opening or closing, and then no answer would ever come.
        for _ in 0..<100 where picker.presentingViewController == nil { try? await Task.sleep(for: .milliseconds(50)) }
        if picker.presentingViewController == nil { finish(.failure(CopyError("Please try again."))) }
      }
    }
  }

  private func finish(_ result: Result<Bool, Error>) {
    answer?.resume(with: result)
    answer = nil
  }

  func documentPicker(_: UIDocumentPickerViewController, didPickDocumentsAt _: [URL]) { finish(.success(true)) }
  func documentPickerWasCancelled(_: UIDocumentPickerViewController) { finish(.success(false)) }
  func presentationControllerDidDismiss(_: UIPresentationController) { finish(.success(false)) }
}

private func longestSide(_ photo: CGImageSource) -> Int {
  let facts = CGImageSourceCopyPropertiesAtIndex(photo, 0, nil) as? [CFString: Any]
  return max(facts?[kCGImagePropertyPixelWidth] as? Int ?? 0, facts?[kCGImagePropertyPixelHeight] as? Int ?? 0)
}

/** Neither the engine nor the page that shows photos can open HEIC, so convert everything that is not JPEG or PNG. */
private func asJpeg(_ uri: URL) throws -> String {
  let problem = EngineException("This photo cannot be opened.")
  guard let photo = CGImageSourceCreateWithURL(uri as CFURL, nil), let type = CGImageSourceGetType(photo) as String? else { throw problem }
  if type == UTType.jpeg.identifier || type == UTType.png.identifier { return uri.absoluteString }
  let longest = longestSide(photo)
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    // Turns the photo the way it was taken.
    kCGImageSourceCreateThumbnailWithTransform: true,
    // Some phones take photos of 48 megapixels, far more than reading needs.
    kCGImageSourceThumbnailMaxPixelSize: longest / max(1, longest / 3000)
  ]
  let converted = uri.deletingLastPathComponent().appendingPathComponent("photo-\(UUID().uuidString).jpg")
  guard let picture = CGImageSourceCreateThumbnailAtIndex(photo, 0, options as CFDictionary) else { throw problem }
  return try saveAsJpeg(picture, to: converted)
}

/** Returns the address of the file. */
func saveAsJpeg(_ picture: CGImage, to file: URL) throws -> String {
  let problem = EngineException("There is not enough space on this phone.")
  guard let target = CGImageDestinationCreateWithURL(file as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { throw problem }
  CGImageDestinationAddImage(target, picture, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
  if !CGImageDestinationFinalize(target) { throw problem }
  return file.absoluteString
}

/** The most memory the whole app has used since it started, counted the way iPhones do before they close an app that takes too much. */
private func peakMemoryMb() -> Int {
  var usage = task_vm_info_data_t()
  var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
  let result = withUnsafeMutablePointer(to: &usage) { pointer in
    pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
  }
  return result == KERN_SUCCESS ? Int(usage.ledger_phys_footprint_peak) / 1024 / 1024 : 0
}

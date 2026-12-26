import ExpoModulesCore
import ImageIO
import UIKit
import UniformTypeIdentifiers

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
  private let isStopped = Flag()
  private let work = BackgroundWork()

  public func definition() -> ModuleDefinition {
    Name("QuavyEngine")
    Events("progress", "heading")

    AsyncFunction("asJpeg") { (uri: URL) in try asJpeg(uri) }.runOnQueue(checking)

    AsyncFunction("isSideways") { (uri: URL) in
      let size = CGImageSourceCreateWithURL(uri as CFURL, nil).map(longestSide) ?? 0
      return try passOn { try QuavyReader.isSideways(uri.path, longest: size).boolValue }
    }.runOnQueue(checking)

    AsyncFunction("read") { [weak self] (photos: [Photo], _: String, strings: Bool) -> [String: Any] in
      guard let self, let models = Bundle.main.url(forResource: "models", withExtension: nil) else {
        throw EngineException("The recognition models are missing.")
      }
      isStopped.set(false)
      let start = ContinuousClock.now
      let score = try passOn {
        try QuavyReader.readPhotos(
          photos.map(\.uri.path),
          turns: photos.map { NSNumber(value: $0.turns) },
          models: models.path,
          strings: strings,
          progress: { share in
            if self.isStopped.get() { return false }
            self.sendEvent("progress", ["share": share])
            return true
          },
          heading: { json in self.sendEvent("heading", ["json": json]) }
        )
      }
      return ["musicXml": score, "seconds": (ContinuousClock.now - start) / .seconds(1), "peakMemoryMb": peakMemoryMb()]
    }.runOnQueue(reading)

    Function("stop") { isStopped.set(true) }

    Function("startWork") { work.start() }

    Function("endWork") { work.end() }

    OnDestroy {
      isStopped.set(true)
      work.end()
    }
  }
}

/** Can be changed while the engine is reading. */
private final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var value = false

  func get() -> Bool { lock.withLock { value } }
  func set(_ new: Bool) { lock.withLock { value = new } }
}

/** iPhones let an app work on for about half a minute after the user has left it. Then it sleeps, and goes on when the user returns. */
private final class BackgroundWork: @unchecked Sendable {
  private let lock = NSLock()
  private var task = UIBackgroundTaskIdentifier.invalid

  func start() {
    end()
    let new = UIApplication.shared.beginBackgroundTask(withName: "Reading music") { [weak self] in self?.end() }
    lock.withLock { task = new }
  }

  func end() {
    let old = lock.withLock {
      defer { task = .invalid }
      return task
    }
    if old != .invalid { UIApplication.shared.endBackgroundTask(old) }
  }
}

/** Shows the user the message of the engine. */
private func passOn<T>(_ action: () throws -> T) throws -> T {
  do { return try action() } catch { throw EngineException(error.localizedDescription) }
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
  guard let picture = CGImageSourceCreateThumbnailAtIndex(photo, 0, options as CFDictionary),
    let file = CGImageDestinationCreateWithURL(converted as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
  else { throw problem }
  CGImageDestinationAddImage(file, picture, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
  if !CGImageDestinationFinalize(file) { throw EngineException("There is not enough space on this phone.") }
  return converted.absoluteString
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

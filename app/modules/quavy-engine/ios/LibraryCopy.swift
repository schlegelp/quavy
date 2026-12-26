import Foundation

struct CopyError: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

/**
 * The whole library as one zip file, to keep it somewhere else or to move it to another phone.
 * The Android app writes and reads the same files, see LibraryCopy.kt.
 */
enum LibraryCopy {
  /** Comes first in the file and tells how many others follow. */
  private static let mark = "quavy-library.json"
  private static let largestFile = 200_000_000
  private static let spare = 200_000_000

  private struct Mark: Codable {
    var version: Int
    var files: Int
  }

  /** Nothing else goes in or comes out, so a file from elsewhere cannot write to other places. */
  private static let known = #/library/[A-Za-z0-9_-]{1,64}/(details\.json|(score|original)\.mxl|photo-[0-9]{1,3}\.jpg)|collections\.json|look|repeats|share-reminder-seen|examples-added/#
  private static func isKnown(_ path: String) -> Bool { path.wholeMatch(of: known) != nil }

  static func write(_ root: URL, to target: URL) throws {
    // The app may finish reading a scan meanwhile. With the details from before, it is just read again from the copy. With later ones, its score would be missing.
    // Twice, for a scan that is being added just now.
    var details: [String: Data] = [:]
    var paths: [String] = []
    for _ in 1...2 {
      paths = (FileManager.default.subpaths(atPath: root.path) ?? []).filter(isKnown)
      for path in paths where path.hasSuffix("/details.json") && details[path] == nil { details[path] = try Data(contentsOf: root.appendingPathComponent(path)) }
    }
    try Data().write(to: target)
    let zip = ZipWriter(try FileHandle(forWritingTo: target))
    try zip.add(mark, JSONEncoder().encode(Mark(version: 1, files: paths.count)))
    for path in paths { try autoreleasepool { try zip.add(path, details[path] ?? Data(contentsOf: root.appendingPathComponent(path))) } }
    try zip.finish()
  }

  /** Unpacks a copy into an empty folder. Leaves nothing behind if something is wrong with it. */
  static func unpack(_ copy: URL, into target: URL) throws {
    let files = FileManager.default
    try? files.removeItem(at: target)
    try files.createDirectory(at: target, withIntermediateDirectories: true)
    do {
      let zip = ZipReader(try FileHandle(forReadingFrom: copy))
      guard try zip.next() == mark else { throw CopyError("This is not a copy of a Quavy library.") }
      var text = Data()
      try zip.read(atMost: 1000) { text += $0 }
      guard let mark = try? JSONDecoder().decode(Mark.self, from: text) else { throw ZipReader.damaged }
      if mark.version != 1 { throw CopyError("This copy comes from a newer version of Quavy.") }
      var room = (try target.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage).map { Int($0) - spare } ?? .max
      var count = 0
      while let path = try zip.next() {
        guard isKnown(path), count < mark.files else { throw CopyError("There are unknown files in this copy.") }
        let file = target.appendingPathComponent(path)
        try files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data().write(to: file)
        let out = try FileHandle(forWritingTo: file)
        let isFull = room < largestFile
        try zip.read(atMost: min(largestFile, room), orFail: CopyError(isFull ? "There is not enough space on this phone." : "A file in this copy is too large.")) { part in
          try out.write(contentsOf: part)
          room -= part.count
        }
        try out.close()
        count += 1
      }
      if count != mark.files { throw CopyError("This copy is not complete.") }
    } catch {
      try? files.removeItem(at: target)
      throw error
    }
  }
}

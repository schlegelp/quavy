import Foundation
import zlib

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
  private static func isKnown(_ path: String) -> Bool {
    let known = #/library/[A-Za-z0-9_\-]{1,64}/(?:details\.json|(?:score|original)\.mxl|photo-[0-9]{1,3}\.jpg)|collections\.json|look|repeats|share-reminder-seen|examples-added/#
    return path.wholeMatch(of: known) != nil
  }

  static func write(_ root: URL, to target: URL) throws {
    let paths = (FileManager.default.enumerator(atPath: root.path)?.compactMap { $0 as? String } ?? []).filter(isKnown)
    try Data().write(to: target)
    let zip = ZipWriter(try FileHandle(forWritingTo: target))
    try zip.add(mark, JSONEncoder().encode(Mark(version: 1, files: paths.count)))
    for path in paths { try zip.add(path, contentsOf: root.appendingPathComponent(path)) }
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

private let partSize = 1 << 16

private extension Data {
  mutating func add<T: FixedWidthInteger>(_ numbers: T...) {
    for number in numbers { Swift.withUnsafeBytes(of: number.littleEndian) { append(contentsOf: $0) } }
  }
  func number<T: FixedWidthInteger>(at position: Int, as: T.Type = T.self) -> T {
    (0..<MemoryLayout<T>.size).reduce(0) { $0 | T(truncatingIfNeeded: self[startIndex + position + $1]) << ($1 * 8) }
  }
  func checksum(after earlier: UInt32 = 0) -> UInt32 {
    withUnsafeBytes { UInt32(crc32(uLong(earlier), $0.bindMemory(to: Bytef.self).baseAddress, uInt(count))) }
  }
}

/** Does not compress anything, because photos and scores are compressed already. */
private final class ZipWriter {
  private struct Entry {
    let name: Data
    let start: UInt64
    var checksum: UInt32 = 0
    var size: UInt32 = 0

    /** What both the start of a file and the list at the end say about it. Has no date: 1 January 1980. */
    var facts: Data {
      var facts = Data()
      facts.add(UInt16(0), 0, 0, 0x21)
      facts.add(checksum, size, size)
      facts.add(UInt16(name.count))
      return facts
    }
    var header: Data {
      var header = Data()
      header.add(UInt32(0x0403_4b50))
      header.add(UInt16(20))
      header += facts
      header.add(UInt16(0))
      return header + name
    }
  }
  private let out: FileHandle
  private var entries: [Entry] = []

  init(_ out: FileHandle) { self.out = out }

  func add(_ name: String, _ data: Data) throws {
    var entry = Entry(name: Data(name.utf8), start: try out.offset())
    entry.checksum = data.checksum()
    entry.size = UInt32(data.count)
    try out.write(contentsOf: entry.header + data)
    entries.append(entry)
  }

  func add(_ name: String, contentsOf url: URL) throws {
    let file = try FileHandle(forReadingFrom: url)
    defer { try? file.close() }
    var entry = Entry(name: Data(name.utf8), start: try out.offset())
    try out.write(contentsOf: entry.header)
    while try autoreleasepool(invoking: {
      guard let part = try file.read(upToCount: partSize), !part.isEmpty else { return false }
      entry.checksum = part.checksum(after: entry.checksum)
      entry.size += UInt32(part.count)
      try out.write(contentsOf: part)
      return true
    }) {}
    // Only now are the size and the checksum known.
    let end = try out.offset()
    try out.seek(toOffset: entry.start)
    try out.write(contentsOf: entry.header)
    try out.seek(toOffset: end)
    entries.append(entry)
  }

  /** Writes the list of all files. Beyond 4 GB or 65,535 files, the numbers go into longer fields. */
  func finish() throws {
    let start = try out.offset()
    var list = Data()
    for entry in entries {
      let isFar = entry.start >= UInt32.max
      list.add(UInt32(0x0201_4b50))
      list.add(UInt16(45), isFar ? 45 : 20)
      list += entry.facts
      list.add(UInt16(isFar ? 12 : 0), 0, 0, 0)
      list.add(UInt32(0), UInt32(clamping: entry.start))
      list += entry.name
      if isFar {
        list.add(UInt16(1), 8)
        list.add(entry.start)
      }
    }
    let size = UInt64(list.count)
    let count = UInt64(entries.count)
    if start >= UInt32.max || count >= UInt16.max {
      list.add(UInt32(0x0606_4b50))
      list.add(UInt64(44))
      list.add(UInt16(45), 45)
      list.add(UInt32(0), 0)
      list.add(count, count, size, start)
      list.add(UInt32(0x0706_4b50), 0)
      list.add(start + size)
      list.add(UInt32(1))
    }
    list.add(UInt32(0x0605_4b50))
    list.add(UInt16(0), 0, UInt16(clamping: count), UInt16(clamping: count))
    list.add(UInt32(size), UInt32(clamping: start))
    list.add(UInt16(0))
    try out.write(contentsOf: list)
    try out.close()
  }
}

/** Goes through a zip file from start to end, like Java's ZipInputStream. */
private final class ZipReader {
  static let damaged = CopyError("This copy is damaged or not complete.")

  private let file: FileHandle
  /** Has been read from the file, but not been used yet. */
  private var ahead = Data()
  private var flags: UInt16 = 0
  private var method: UInt16 = 0
  private var checksum: UInt32 = 0
  private var size = 0

  init(_ file: FileHandle) { self.file = file }
  deinit { try? file.close() }

  private func take(_ count: Int) throws -> Data {
    while ahead.count < count {
      guard let more = try file.read(upToCount: partSize), !more.isEmpty else { throw Self.damaged }
      ahead += more
    }
    defer { ahead = Data(ahead.dropFirst(count)) }
    return Data(ahead.prefix(count))
  }

  /** Goes to the next file and returns its name. Null after the last one. */
  func next() throws -> String? {
    guard try take(4).number(at: 0) == UInt32(0x0403_4b50) else { return nil }
    let header = try take(26)
    flags = header.number(at: 2)
    method = header.number(at: 4)
    checksum = header.number(at: 10)
    size = Int(header.number(at: 14, as: UInt32.self))
    let name = try take(Int(header.number(at: 22, as: UInt16.self)))
    _ = try take(Int(header.number(at: 24, as: UInt16.self)))
    return String(decoding: name, as: UTF8.self)
  }

  /** Has to be called once for each file. */
  func read(atMost most: Int, orFail problem: CopyError = damaged, use: (Data) throws -> Void) throws {
    var total = 0
    var found: UInt32 = 0
    func pass(_ part: Data) throws {
      total += part.count
      if total > most { throw problem }
      found = part.checksum(after: found)
      try use(part)
    }
    // Files with a password, or without a size where it is needed.
    let isUnsized = flags & 8 != 0
    if flags & 1 != 0 || (method == 0 && isUnsized) { throw Self.damaged }
    switch method {
    case 0:
      if size > most { throw problem }
      var left = size
      while left > 0 {
        try autoreleasepool {
          let part = try take(min(left, partSize))
          left -= part.count
          try pass(part)
        }
      }
    case 8: try inflate(pass)
    default: throw Self.damaged
    }
    if isUnsized {
      // The checksum and the sizes come after the file, often with a mark in front.
      let first: UInt32 = try take(4).number(at: 0)
      checksum = first == 0x0807_4b50 ? try take(4).number(at: 0) : first
      _ = try take(8)
    }
    if found != checksum { throw Self.damaged }
  }

  private func inflate(_ use: (Data) throws -> Void) throws {
    var stream = z_stream()
    // A negative number means that there is no header of zlib's own.
    guard inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else { throw Self.damaged }
    defer { inflateEnd(&stream) }
    var result = Z_OK
    var unpacked = [UInt8](repeating: 0, count: partSize)
    while result != Z_STREAM_END {
      try autoreleasepool {
        if ahead.isEmpty { ahead = try file.read(upToCount: partSize) ?? Data() }
        if ahead.isEmpty { throw Self.damaged }
        var part = [UInt8](ahead)
        let (used, made) = part.withUnsafeMutableBufferPointer { from in
          unpacked.withUnsafeMutableBufferPointer { to in
            stream.next_in = from.baseAddress
            stream.avail_in = uInt(from.count)
            stream.next_out = to.baseAddress
            stream.avail_out = uInt(to.count)
            result = zlib.inflate(&stream, Z_NO_FLUSH)
            return (from.count - Int(stream.avail_in), to.count - Int(stream.avail_out))
          }
        }
        guard result == Z_OK || result == Z_STREAM_END else { throw Self.damaged }
        ahead = Data(ahead.dropFirst(used))
        if made > 0 { try use(Data(unpacked.prefix(made))) }
      }
    }
  }
}

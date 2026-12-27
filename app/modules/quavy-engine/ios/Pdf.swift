import CoreGraphics
import Foundation

/** Turns the pages of a PDF into pictures, which are then read like photos. */
enum Pdf {
  /** The least number of pixels for the longer and the shorter side of a page. The engine scales pages to a width of 1920. */
  private static let (longer, shorter) = (3000.0, 1500.0)
  /** How many times as long as wide a page may be. Reading one of 8 takes twice as much memory as an ordinary page. */
  private static let longestShape = 8.0

  static func countPages(_ file: URL) throws -> Int { try open(file).numberOfPages }

  /** Counts from 1. */
  static func draw(_ file: URL, page number: Int) throws -> String {
    guard let page = try open(file).page(at: number) else { throw EngineException("This page is missing.") }
    let box = page.getBoxRect(.cropBox)
    let isTurned = page.rotationAngle % 180 != 0
    let size = isTurned ? CGSize(width: box.height, height: box.width) : box.size
    guard size.width > 0, size.height > 0 else { throw EngineException("This page is empty.") }
    let (long, short) = (max(size.width, size.height), min(size.width, size.height))
    if long > short * longestShape { throw EngineException("This page is too long and narrow to be read.") }
    let scale = max(longer / long, shorter / short)
    let (width, height) = (Int((size.width * scale).rounded()), Int((size.height * scale).rounded()))
    guard
      let canvas = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { throw EngineException("This page cannot be drawn.") }
    // The paper itself is not part of a PDF.
    canvas.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    canvas.fill(CGRect(x: 0, y: 0, width: width, height: height))
    canvas.interpolationQuality = .high
    canvas.scaleBy(x: scale, y: scale)
    // Also turns the page the way it is shown. By itself, this only makes pages smaller, never larger.
    canvas.concatenate(page.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: size), rotate: 0, preserveAspectRatio: true))
    canvas.drawPDFPage(page)

    // storage.ts empties it.
    let folder = URL.cachesDirectory.appendingPathComponent("Pdf")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let drawn = folder.appendingPathComponent("page-\(UUID().uuidString).jpg")
    guard let picture = canvas.makeImage() else { throw EngineException("This page cannot be drawn.") }
    return try saveAsJpeg(picture, to: drawn)
  }

  private static func open(_ file: URL) throws -> CGPDFDocument {
    guard let document = CGPDFDocument(file as CFURL) else { throw EngineException("This is not a PDF, or it is damaged.") }
    // Many are encrypted, but open without a password.
    if !document.isUnlocked { throw EngineException("This PDF is protected with a password.") }
    return document
  }
}

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/** Turns the pages of a PDF into pictures, which are then read like photos. */
enum Pdf {
  /** The longer side of a page, in pixels. The engine scales pages to a width of 1920. */
  private static let longest = 3000.0

  static func countPages(_ file: URL) throws -> Int { try open(file).numberOfPages }

  /** Counts from 1. */
  static func draw(_ file: URL, page number: Int) throws -> String {
    guard let page = try open(file).page(at: number) else { throw EngineException("This page is missing.") }
    let box = page.getBoxRect(.cropBox)
    let isTurned = page.rotationAngle % 180 != 0
    let size = isTurned ? CGSize(width: box.height, height: box.width) : box.size
    guard size.width > 0, size.height > 0 else { throw EngineException("This page is empty.") }
    let scale = longest / max(size.width, size.height)
    let (width, height) = (max(1, Int((size.width * scale).rounded())), max(1, Int((size.height * scale).rounded())))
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
    guard let picture = canvas.makeImage(), let target = CGImageDestinationCreateWithURL(drawn as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
    else { throw EngineException("This page cannot be drawn.") }
    CGImageDestinationAddImage(target, picture, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
    if !CGImageDestinationFinalize(target) { throw EngineException("There is not enough space on this phone.") }
    return drawn.absoluteString
  }

  private static func open(_ file: URL) throws -> CGPDFDocument {
    guard let document = CGPDFDocument(file as CFURL) else { throw EngineException("This is not a PDF, or it is damaged.") }
    // Many are encrypted, but open without a password.
    if !document.isUnlocked { throw EngineException("This PDF is protected with a password.") }
    return document
  }
}

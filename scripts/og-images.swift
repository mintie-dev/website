// Link-preview cards for project pages: grabs the first image or video at the top of each
// project's write-up and saves it as a 1200x630 JPEG in public/og/projects/<slug>.jpg.
// Videos give a frame a little way in (the very first frame is often black).
// Portrait media is shown whole over a blurred, zoomed copy of itself instead of being cropped.
//
// Run from the repo root after adding or changing a project's hero media:
//   swift scripts/og-images.swift            (only missing cards)
//   swift scripts/og-images.swift --force    (redo all)
import AVFoundation
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

let W = 1200.0, H = 630.0
let fm = FileManager.default
let root = URL(fileURLWithPath: fm.currentDirectoryPath)
let projects = root.appendingPathComponent("src/content/projects")
let out = root.appendingPathComponent("public/og/projects")
let force = CommandLine.arguments.contains("--force")
try fm.createDirectory(at: out, withIntermediateDirectories: true)

// Seconds into the video to grab, for demos whose default frame is a title card or blurry.
let frameAt: [String: Double] = [
  "rua-pick-and-throw": 6,
]

let ctx = CIContext()
let mediaRe = try NSRegularExpression(pattern: #"<(img|video)\s[^>]*\bsrc="(/[^"]+)""#)

func videoFrame(_ url: URL, at override: Double?) async throws -> CGImage {
  let asset = AVURLAsset(url: url)
  let dur = try await asset.load(.duration).seconds
  let gen = AVAssetImageGenerator(asset: asset)
  gen.appliesPreferredTrackTransform = true  // phone videos are stored rotated
  gen.requestedTimeToleranceBefore = .zero
  gen.requestedTimeToleranceAfter = CMTime(seconds: 0.5, preferredTimescale: 600)
  let t = CMTime(seconds: override ?? min(max(dur * 0.15, 0.5), 4), preferredTimescale: 600)
  return try await gen.image(at: t).image
}

func stillImage(_ url: URL) throws -> CGImage {
  guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
    let img = CGImageSourceCreateThumbnailAtIndex(src, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,  // respect EXIF orientation
      kCGImageSourceThumbnailMaxPixelSize: 2400,
    ] as CFDictionary)
  else { throw NSError(domain: "og", code: 1, userInfo: [NSLocalizedDescriptionKey: "can't read \(url.path)"]) }
  return img
}

// Scale `img` so it covers (fill) or fits inside (fit) the card, centred.
func place(_ img: CIImage, fill: Bool) -> CIImage {
  let e = img.extent
  let s = fill ? max(W / e.width, H / e.height) : min(W / e.width, H / e.height)
  let scaled = img.transformed(by: CGAffineTransform(scaleX: s, y: s))
  let x = (W - scaled.extent.width) / 2 - scaled.extent.minX
  let y = (H - scaled.extent.height) / 2 - scaled.extent.minY
  return scaled.transformed(by: CGAffineTransform(translationX: x, y: y))
}

func card(_ cg: CGImage) -> CIImage {
  let img = CIImage(cgImage: cg)
  let aspect = img.extent.width / img.extent.height
  let box = CGRect(x: 0, y: 0, width: W, height: H)
  if aspect >= 1.3 { return place(img, fill: true).cropped(to: box) }
  let bg = place(img, fill: true).clampedToExtent()
    .applyingGaussianBlur(sigma: 40)
    .applyingFilter("CIColorControls", parameters: [kCIInputBrightnessKey: -0.12, kCIInputSaturationKey: 0.9])
  return place(img, fill: false).composited(over: bg).cropped(to: box)
}

for file in try fm.contentsOfDirectory(atPath: projects.path).sorted() where file.hasSuffix(".md") {
  let slug = String(file.dropLast(3))
  let dest = out.appendingPathComponent("\(slug).jpg")
  if !force && fm.fileExists(atPath: dest.path) { continue }
  let text = try String(contentsOf: projects.appendingPathComponent(file), encoding: .utf8)
  guard let m = mediaRe.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
    let kindR = Range(m.range(at: 1), in: text), let srcR = Range(m.range(at: 2), in: text)
  else { print("skip  \(slug): no image or video"); continue }
  let src = root.appendingPathComponent("public").appendingPathComponent(String(text[srcR]))
  guard fm.fileExists(atPath: src.path) else { print("skip  \(slug): missing \(text[srcR])"); continue }
  do {
    let cg = text[kindR] == "video" ? try await videoFrame(src, at: frameAt[slug]) : try stillImage(src)
    try ctx.writeJPEGRepresentation(
      of: card(cg), to: dest, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
      options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.82])
    print("wrote \(slug) <- \(text[srcR])")
  } catch { print("fail  \(slug): \(error.localizedDescription)") }
}

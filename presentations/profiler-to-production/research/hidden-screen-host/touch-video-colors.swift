import Foundation
import AVFoundation
import CoreVideo
let asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let track = asset.tracks(withMediaType: .video).first!
let reader = try AVAssetReader(asset: asset)
let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
reader.add(output)
reader.startReading()
var previousRed = false, previousGreen = false
while let sample = output.copyNextSampleBuffer() {
  guard let pixel = CMSampleBufferGetImageBuffer(sample) else { continue }
  CVPixelBufferLockBaseAddress(pixel, .readOnly)
  let width = CVPixelBufferGetWidth(pixel), height = CVPixelBufferGetHeight(pixel), stride = CVPixelBufferGetBytesPerRow(pixel)
  let base = CVPixelBufferGetBaseAddress(pixel)!.assumingMemoryBound(to: UInt8.self)
  var red = 0, green = 0
  for y in Swift.stride(from: 0, to: height, by: 10) {
    for x in Swift.stride(from: 0, to: width, by: 10) {
      let i = y * stride + x * 4
      let b = base[i], g = base[i+1], r = base[i+2]
      if r > 225 && g < 35 && b < 35 { red += 1 }
      if g > 225 && r < 35 && b < 35 { green += 1 }
    }
  }
  CVPixelBufferUnlockBaseAddress(pixel, .readOnly)
  let hasRed = red > 12, hasGreen = green > 12
  if hasRed != previousRed || hasGreen != previousGreen {
    print(String(format: "%.4f red=%@ green=%@ redPixels=%d greenPixels=%d", CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample)), hasRed.description, hasGreen.description, red, green))
    previousRed = hasRed; previousGreen = hasGreen
  }
}

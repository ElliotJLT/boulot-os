// Cut the subject out of a photo with macOS's own Vision framework (the same
// model as "Copy Subject" in Photos). Local, free, nothing uploaded.
// usage: swift cutout.swift <in> <out.png>
import Foundation
import Vision
import CoreImage
import AppKit

let args = CommandLine.arguments
guard args.count == 3, let src = CIImage(contentsOf: URL(fileURLWithPath: args[1])) else {
  FileHandle.standardError.write("usage: cutout <in> <out.png>\n".data(using: .utf8)!); exit(1)
}
let req = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(ciImage: src)
try handler.perform([req])
guard let obs = req.results?.first, !obs.allInstances.isEmpty else {
  FileHandle.standardError.write("no subject found\n".data(using: .utf8)!); exit(2)
}
let buf = try obs.generateMaskedImage(ofInstances: obs.allInstances, from: handler, croppedToInstancesExtent: true)
let out = CIImage(cvPixelBuffer: buf)
let ctx = CIContext()
guard let cg = ctx.createCGImage(out, from: out.extent) else { exit(3) }
let rep = NSBitmapImageRep(cgImage: cg)
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
print("cut out \(Int(out.extent.width))x\(Int(out.extent.height)) -> \(args[2])")

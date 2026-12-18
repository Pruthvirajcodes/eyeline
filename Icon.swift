import CoreGraphics
import Foundation
import ImageIO

// Draws the Eyeline icon with Quartz: a camera with its green light on, and the script hanging
// right below it with the line to say next lit and underlined.
//
//   swift Icon.swift <out.iconset>      every size macOS asks for
//   swift Icon.swift --png <icon.png>   one 512 px PNG for the README

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
}

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

/// The macOS icon shape: a rounded rectangle whose corners ease into the edges the way Apple draws them.
func squircle(_ rect: CGRect, radius r: CGFloat) -> CGPath {
    let path = CGMutablePath()
    /// One corner at `c`. `back` points along the edge the path arrives on, `on` along the edge it leaves by.
    func corner(_ c: CGPoint, back: CGVector, on: CGVector) {
        func p(_ a: CGFloat, _ b: CGFloat) -> CGPoint {
            CGPoint(x: c.x + (back.dx * a + on.dx * b) * r, y: c.y + (back.dy * a + on.dy * b) * r)
        }
        path.addLine(to: p(1.52866483, 0))
        path.addCurve(to: p(0.63149379, 0.07491139), control1: p(1.08849296, 0), control2: p(0.86840694, 0))
        path.addCurve(to: p(0.07491139, 0.63149379), control1: p(0.37282383, 0.16905956), control2: p(0.16905956, 0.37282383))
        path.addCurve(to: p(0, 1.52866483), control1: p(0, 0.86840694), control2: p(0, 1.08849296))
    }
    path.move(to: CGPoint(x: rect.midX, y: rect.minY))
    corner(CGPoint(x: rect.maxX, y: rect.minY), back: CGVector(dx: -1, dy: 0), on: CGVector(dx: 0, dy: 1))
    corner(CGPoint(x: rect.maxX, y: rect.maxY), back: CGVector(dx: 0, dy: -1), on: CGVector(dx: -1, dy: 0))
    corner(CGPoint(x: rect.minX, y: rect.maxY), back: CGVector(dx: 1, dy: 0), on: CGVector(dx: 0, dy: -1))
    corner(CGPoint(x: rect.minX, y: rect.minY), back: CGVector(dx: 0, dy: 1), on: CGVector(dx: 1, dy: 0))
    path.closeSubpath()
    return path
}

func pill(_ rect: CGRect, radius: CGFloat) -> CGPath {
    let r = min(radius, rect.width / 2, rect.height / 2)
    return CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil)
}

/// Where everything sits, in units of a 1024 canvas with the origin at the top left.
struct Layout {
    var lens: CGPoint
    /// Radius of the dark camera housing. 0 leaves it out.
    var housing: CGFloat
    var led: CGFloat
    var island: CGRect
    var islandRadius: CGFloat
    var spoken: CGRect
    var current: CGRect
    var underline: CGRect
    var upcoming: CGRect
    /// Bars are pills, except at sizes where they are a pixel or two tall.
    var roundBars = true
    var glows = true
}

/// The three smallest sizes are placed on their own pixel grid, so every bar lands on whole pixels.
/// Larger sizes share one layout.
func layout(pixels: Int) -> Layout {
    let u = 1024 / CGFloat(pixels)
    func r(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
        CGRect(x: x * u, y: y * u, width: w * u, height: h * u)
    }
    switch pixels {
    case 16:
        return Layout(lens: CGPoint(x: 8 * u, y: 3.5 * u), housing: 0, led: 0.8 * u,
                      island: r(3, 5, 10, 8), islandRadius: 2 * u,
                      spoken: r(6, 6, 4, 1), current: r(5, 8, 6, 1), underline: r(6, 9, 4, 1), upcoming: r(6, 11, 4, 1),
                      roundBars: false, glows: false)
    case 32:
        return Layout(lens: CGPoint(x: 16 * u, y: 6 * u), housing: 2 * u, led: 1 * u,
                      island: r(6, 9, 20, 15), islandRadius: 4 * u,
                      spoken: r(11, 11, 10, 2), current: r(9, 15, 14, 2), underline: r(13, 18, 6, 1), upcoming: r(10, 20, 12, 2),
                      roundBars: false, glows: false)
    case 64:
        return Layout(lens: CGPoint(x: 32 * u, y: 11.5 * u), housing: 3.5 * u, led: 1.5 * u,
                      island: r(12, 17, 40, 30), islandRadius: 7 * u,
                      spoken: r(22, 23, 20, 3), current: r(18, 30, 28, 3), underline: r(26, 34, 12, 1), upcoming: r(20, 38, 24, 3))
    default:
        return Layout(lens: CGPoint(x: 512, y: 184), housing: 34, led: 11,
                      island: CGRect(x: 196, y: 264, width: 632, height: 472), islandRadius: 104,
                      spoken: CGRect(x: 362, y: 360, width: 300, height: 48),
                      current: CGRect(x: 296, y: 468, width: 432, height: 48),
                      underline: CGRect(x: 416, y: 536, width: 192, height: 16),
                      upcoming: CGRect(x: 326, y: 592, width: 372, height: 48))
    }
}

func render(pixels: Int) -> CGImage {
    let ctx = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let scale = CGFloat(pixels) / 1024
    // Shadows are set in pixels and ignore the transform below. Positive y is up.
    func shadow(_ c: CGColor?, blur: CGFloat = 0, down: CGFloat = 0) {
        ctx.setShadow(offset: CGSize(width: 0, height: -down * scale), blur: blur * scale, color: c)
    }
    ctx.translateBy(x: 0, y: CGFloat(pixels))
    ctx.scaleBy(x: scale, y: -scale)
    let at = layout(pixels: pixels)
    /// A hairline: three units on the full canvas, never thinner than half a pixel.
    let hairline = max(3, 0.5 / scale)

    func gradient(_ top: CGColor, _ bottom: CGColor, from y0: CGFloat, to y1: CGFloat) {
        let g = CGGradient(colorsSpace: sRGB, colors: [top, bottom] as CFArray, locations: [0, 1])!
        ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: y0), end: CGPoint(x: 0, y: y1), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    }
    /// A rim just inside a shape's edge, lit from above.
    func rim(_ path: CGPath, top: CGFloat, bottom: CGFloat) {
        let box = path.boundingBoxOfPath
        ctx.saveGState()
        ctx.addPath(path)
        ctx.clip()
        ctx.addPath(path)
        ctx.setLineWidth(hairline * 2)
        ctx.replacePathWithStrokedPath()
        ctx.clip()
        gradient(color(0xFFFFFF, top), color(0xFFFFFF, bottom), from: box.minY, to: box.maxY)
        ctx.restoreGState()
    }

    // Matte obsidian body, a little lighter where the light falls.
    let body = squircle(CGRect(x: 100, y: 100, width: 824, height: 824), radius: 185.4)
    ctx.saveGState()
    shadow(color(0x000000, 0.32), blur: 22, down: 10)
    ctx.addPath(body)
    ctx.setFillColor(color(0x111318))
    ctx.fillPath()
    ctx.restoreGState()
    ctx.saveGState()
    ctx.addPath(body)
    ctx.clip()
    gradient(color(0x1A1D26), color(0x111318), from: 100, to: 924)
    ctx.restoreGState()
    rim(body, top: 0.16, bottom: 0.04)

    // The camera: a dark lens with its green light on.
    if at.housing > 0 {
        let housing = CGRect(x: at.lens.x - at.housing, y: at.lens.y - at.housing, width: at.housing * 2, height: at.housing * 2)
        ctx.setFillColor(color(0x06070A))
        ctx.fillEllipse(in: housing)
        ctx.setStrokeColor(color(0xFFFFFF, 0.13))
        ctx.setLineWidth(hairline)
        ctx.strokeEllipse(in: housing.insetBy(dx: hairline / 2, dy: hairline / 2))
    }
    ctx.saveGState()
    if at.glows { shadow(color(0x30D158, 0.9), blur: 26) }
    ctx.setFillColor(color(0x30D158))
    ctx.fillEllipse(in: CGRect(x: at.lens.x - at.led, y: at.lens.y - at.led, width: at.led * 2, height: at.led * 2))
    ctx.restoreGState()

    // The island, floating just under the lens.
    let island = pill(at.island, radius: at.islandRadius)
    ctx.saveGState()
    shadow(color(0x000000, 0.45), blur: 28, down: 12)
    ctx.addPath(island)
    ctx.setFillColor(color(0x08090C))
    ctx.fillPath()
    ctx.restoreGState()
    rim(island, top: 0.14, bottom: 0.07)

    // Three lines of script: said, saying, still to come.
    func bar(_ rect: CGRect, _ fill: CGColor) {
        ctx.addPath(pill(rect, radius: at.roundBars ? rect.height / 2 : 0))
        ctx.setFillColor(fill)
        ctx.fillPath()
    }
    bar(at.spoken, color(0x474D5C))
    bar(at.upcoming, color(0x6F778A))
    bar(at.current, color(0xFFFFFF))
    ctx.saveGState()
    if at.glows { shadow(color(0xF5B731, 0.85), blur: 24) }
    bar(at.underline, color(0xF5B731))
    ctx.restoreGState()

    return ctx.makeImage()!
}

func write(_ image: CGImage, to path: String) {
    guard let destination = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, "public.png" as CFString, 1, nil) else {
        FileHandle.standardError.write(Data("Icon.swift: cannot write \(path)\n".utf8))
        exit(1)
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else {
        FileHandle.standardError.write(Data("Icon.swift: cannot write \(path)\n".utf8))
        exit(1)
    }
}

let arguments = Array(CommandLine.arguments.dropFirst())
if arguments.count == 2, arguments[0] == "--png" {
    write(render(pixels: 512), to: arguments[1])
} else if arguments.count == 1, !arguments[0].hasPrefix("-") {
    for side in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            write(render(pixels: side * scale), to: "\(arguments[0])/icon_\(side)x\(side)\(scale == 2 ? "@2x" : "").png")
        }
    }
} else {
    FileHandle.standardError.write(Data("usage: swift Icon.swift <out.iconset> | --png <icon.png>\n".utf8))
    exit(2)
}
